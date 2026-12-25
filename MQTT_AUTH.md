# Shack MQTT Authentication

**As-built 2026-08-21.** The shack Mosquitto broker (`192.168.1.169:1883`,
also TLS `:8883` and websockets `:9001`) **no longer accepts anonymous
connections.** Every client authenticates with one of the role accounts,
and an ACL scopes each account to the topics it needs.

> Security analysis and the migration story live in the (private)
> `vlan-setup` repo's `SECURITY-AUDIT.md` (finding **H1**). This file is the
> operational reference: what the accounts are, what each client uses, and
> how to onboard or rotate one. **No passwords are stored here** — they live
> in the shack password manager.

---

## Accounts

| Account | Used by | ACL scope |
|---|---|---|
| `iot` | 9 Tasmota power devices (7 connected; powerstrip2/3 are spares, disconnected since 2026-12-07, and keep the `iot` login) + the as3935 lightning bridge + the VUKEYER CW keyer + the mains monitor + the RGO ONE CAT bridge | read `cmnd/#`; write `tele/#`, `stat/#`; read+write `tasmota/#`, `lightning/#`; **write-only** `shack/vukeyer/#` (the keyer's status — one topic tree, no read) `shack/mains-monitor/#` (raw-mains meter state/events/status; added 2026-10-28) and `shack/rgo-spe-cat/#` (RGO ONE CAT bridge status/rig; added 2026-11-14). (The RX antenna switch's `shack/rxswitch` lines, added 2026-11-23, moved to its own account `rxswitch` on 2026-12-02.) **Cannot** read services topics (`rpi/`, `shack/`, `ubersdr/`) or `$SYS`. |
| `svc` | Pi telemetry publishers: `monitor.sh` (rpi metrics), `gpsntp-mqtt-publish.sh` (chrony), `solar_inverter_mqtt.py` (Deye inverter), ubersdr, the NAS's `nas-kuma-push` (retained `shack/nas/state`, since 2026-12-24); the shack health check (on the Mac on demand, and daily on this Pi, which publishes retained `shack/health/summary`) | read+write `rpi/#`, `shack/#`, `ubersdr/#`; **read-only** `lightning/#` (added 2026-09-25 so health checks see the AS3935's own `status`/`hb` — `svc` still cannot publish or command there) |
| `nodered` | Node-RED (the dashboard + automation controller) | read+write `#` (everything except `$SYS`) |
| `ha` | Home Assistant | read+write `#` (everything except `$SYS`) |
| `rxswitch` | The RA0SMS RX antenna switch only (since 2026-12-02; was `iot`) | write `shack/rxswitch/state` + `shack/rxswitch/status`; read `shack/rxswitch/set/#` and the RGO ONE bridge's `shack/rgo-spe-cat/rig` + `shack/rgo-spe-cat/status` (its Radio 2 input). Nothing else. |
| `display` | AetherSDR panadapter status overlay | **read `aether/#` only** — the humanized status tree Node-RED publishes. Nothing else. |
| `telegraf` | Telegraf on manojnuc (192.168.1.211), the monitoring NUC: MQTT metrics → InfluxDB → Grafana (since 2026-12-11) | **read-only** `shack/#`, `rpi/#`, `ubersdr/#`, `lightning/#`. Cannot publish anything. |

The `iot` scoping is the point of the ACL: a compromised IoT device holds
the `iot` credential but still cannot read the rest of the shack or command
other device classes.

`$SYS` is denied to **all** accounts (mosquitto excludes it from `#`). No
flow needs it today; if a broker-stats widget is ever added to Node-RED,
grant `topic read $SYS/#` to `nodered` in the ACL.

---

## Broker configuration (on `192.168.1.169`)

All under `/etc/mosquitto/` — **not** version-controlled, so back it up
(the `passwd` hashes + ACL are the only copies):

- `conf.d/00-auth.conf` — `password_file /etc/mosquitto/passwd` +
  `acl_file /etc/mosquitto/aclfile` (loads before the listener files).
- `passwd` — the accounts, `mosquitto_passwd`-hashed (`$7$` sha512-pbkdf2).
  Owned **`mosquitto:mosquitto`, `chmod 600`** — the same as `aclfile`.
  Mosquitto 2.0 compares the owner with the user the broker *runs as*
  (`mosquitto`), not root: the earlier `root:mosquitto 640` worked but
  logged `File /etc/mosquitto/passwd owner is not mosquitto. Future
  versions will refuse to load this file.` on every reload (fixed
  2026-09-25). **Do not** make it `root:root 600` — the broker can't read
  it and *all new auth fails* (existing persistent connections survive,
  so it looks fine until a device reconnects). Learned 2026-08-21.
  `mosquitto_passwd` rewrites the file, so re-apply the owner after every
  password change (see *Rotating a password*).
- `aclfile` — the per-account `topic` rules above. `mosquitto:mosquitto 600`.
- `conf.d/{lan,tls,websockets}.conf` — the three listeners, each
  `allow_anonymous false`.

Reload after a `passwd`/`aclfile` change: `sudo systemctl reload mosquitto`
(SIGHUP re-reads both files **without** dropping connected clients).
A full `restart` is only needed for listener/`conf.d` changes.

---

## Per-client configuration

| Client | Account | Where the credential is set |
|---|---|---|
| **Tasmota** ×9 (7 connected, powerstrip2/3 spare) | `iot` | Console/web `MqttUser` + `MqttPassword`, or over MQTT: `cmnd/<device>/Backlog MqttUser iot; MqttPassword <pw>` |
| **as3935 bridge** | `iot` | WiFiManager captive-portal fields (firmware ≥ v0.4.0), persisted in NVS. See the `vu2cpl-as3935-bridge` repo. |
| **VUKEYER** (ESP32 CW keyer, `vukeyer.local`; was "ESP32 WinKeyer" until 2026-09-17) | `iot` | `MQTT_USER`/`MQTT_PASS`/`MQTT_HOST` in the firmware's local `secrets.h` (never committed — public repo). Publishes retained `shack/vukeyer/status` + LWT `{"event":"offline"}`. The ACL line must name the **topic** `shack/vukeyer/#`, not the client id `esp32-vukeyer` — the broker accepts the login and silently drops publishes it has no grant for. See the `vukeyer` repo. |
| **mains-monitor** (ESP32 + Selec MFM384 raw-mains meter, `mains-monitor.local`; source in the private `vu2cpl/power-management`) | `iot` | `MQTT_USER`/`MQTT_PASS` in the firmware's local `secrets.h` (never committed). Publishes retained `shack/mains-monitor/state` + `status` (LWT `{"event":"offline"}`) and non-retained `event`. ACL grant `topic write shack/mains-monitor/#` added 2026-10-28 before the first flash. `mains_alert.py` on noderedpi4 reads the tree as `svc` and sends Telegram alerts. |
| **rgo-spe-cat** (ESP32-S3 RGO ONE → SPE CAT bridge, `rgo-spe-cat.local`; source in the private `vu2cpl/rgo-spe-cat`) | `iot` | `MQTT_USER`/`MQTT_PASS` in the firmware's local `secrets.h` (never committed). Publishes retained `shack/rgo-spe-cat/status` (LWT `{"event":"offline"}`, 30 s heartbeat) and `shack/rgo-spe-cat/rig` (`ok`, `freq_hz`, `band`, `mode`, `tx`). ACL grant `topic write shack/rgo-spe-cat/#` added 2026-11-14 (aclfile backup `aclfile.bak-20261114-165440`, applied with `systemctl reload mosquitto` — no client drop). |
| **RA0SMS RX antenna switch** (NodeMCU on VU2PTT's VUCG firmware with MQTT added, `vucgswitch100.local` / `192.168.30.133`; source in the private `vu2cpl/vucg-antenna-switch`) | `rxswitch` (was `iot` until 2026-12-02) | The switch's Settings page (MQTT row: broker, port, user, password, topic `shack/rxswitch`), saved in its own LittleFS; the page and its JSON backup never show the password. Publishes retained `shack/rxswitch/state` and `status` (will `{"event":"offline"}`); takes non-retained `set/port` (1–8), `set/ant` (0–7), `set/auto`, `set/cycle`, since firmware cpl.4 `set/freq`, and since cpl.5 (2026-12-02) `set/radio` (1/2, the radio AUTO follows) and `set/freq/1`, `set/freq/2` (frequency for a radio input set to MQTT). The FlexRadio and Kenwood CAT (cpl.6) inputs talk over TCP, not MQTT. **Own account `rxswitch` since 2026-12-02 (HANDOVER #60):** its Radio 2 reads the RGO ONE bridge's `shack/rgo-spe-cat/rig` + `/status`, which `iot` may only write, and giving `iot` read would have let all its devices read them. Password generated on the Mac by a one-liner Manoj ran (piped into `mosquitto_passwd`, copied to the clipboard, never printed or on a command line); Manoj entered it on the switch's MQTT row. Logged in as `rxswitch` 17:04 IST; R2 read 7.150 MHz from the bridge. The three switch lines under `iot` were then removed (aclfile backups `aclfile.bak-20261202-165544` before the new block, `aclfile.bak-20261202-172022` before the removal). Under `iot`, ACL grants added 2026-11-23 before the first flash (aclfile backup `aclfile.bak-20261123-210411`, `systemctl reload mosquitto`): write `state` + `status`, read `set/#` only, so another `iot` device cannot command the switch. `nodered`, `ha` and `svc` (readwrite `shack/#`) can. Verified the same evening: login as client id `vucgswitch100-9e1a4a`, both retained topics, and a `set/port` sent as `svc`. Since the same night Node-RED (`nodered`, flow tab *RX Antenna Switch*) reads `state` + `status` and sends `set/port` / `set/auto` (and since 2026-12-02 `set/radio`), never retained. |
| **Home Assistant** | `ha` | HA → Settings → Devices → MQTT integration → reconfigure |
| **Node-RED** | `nodered` | The `mqtt-broker` config node's *Security* tab. Stored in the project's `flows_cred.json` (**encrypted** — see below). |
| **`monitor.sh`** (rpi metrics) | `svc` | `MQTT_USER`/`MQTT_PASS` in `/etc/default/vu2cpl-shack` **or** the per-user `~/.config/vu2cpl-shack.env` (no-sudo fallback, `chmod 600`). `rebuild_pi.sh` writes the `/etc/default` one. Since 2026-12-03 also the UberSDR box `.109` (`rpi/ubersdr/*`), which has only the per-user file (copied from noderedpi4's `/etc/default/vu2cpl-shack`, mode 600). |
| **`solar_inverter_mqtt.py`** (Deye inverter → `shack/solar/inverter`; source in the private `vu2cpl/power-management`) | `svc` | Same two credential files as `monitor.sh` (parsed, not sourced — it's Python). |
| **`gpsntp-mqtt-publish.sh`** (chrony) | `svc` | `MQTT_USER`/`MQTT_PASS` env lines in `/etc/cron.d/gpsntp-mqtt` (runs as root). `install.sh` in `pi-gps-ntp-server` writes them. |
| **ubersdr** | `svc` | ubersdr's own web UI |
| **NAS `nas-kuma-push`** (DS710+ .101, every 45 s; source in the private `vu2cpl/shack-health` `deploy/nas/`) | `svc` | `MQTT_BROKER`/`MQTT_USER`/`MQTT_PASS` appended once by shack-health `deploy/deploy.sh` to the NAS's `/etc/default/vu2cpl-shack` (root 600, also holds the Telegram creds). Publishes retained `shack/nas/state` (numbers only), read by Telegraf for Grafana's NAS row. Added 2026-12-24. |
| **`router-usage`** (the Mac; private `vu2cpl/vlan-setup` `scripts/router-usage/`) | `svc` | `MQTT_*` in the Mac's `~/.config/vu2cpl-shack.env`. Publishes retained `shack/router/state`, and `shack/router/metrics` + `shack/router/devices` for Grafana every 30 s for the Router card. Added 2026-12-25. |
| **`router-visitors`** (.109, systemd; private `vu2cpl/ubersdr-box` `visitors/`) | `svc` | `MQTT_*` in `~manoj/.config/vu2cpl-shack.env` on .109. Publishes retained `shack/router/listeners` every 15 s |
| **DXCA** (the .109 container, ≥ v2.24.1) | `svc` | DXCA web UI → Settings › MQTT, destination `shack` (stored in DXCA's own database). Publishes spots to `shack/dxca/spots/{json,cluster}` and, with **Status** ticked, retained `shack/dxca/spots/status` + `status/VU2CPL` once a minute for HA's DXCC card. Added 2026-11-07. |
| **AetherSDR** | `display` | MQTT applet settings (host/user/pass + `aether/*` topics). Reads the humanized status tree only. See [`nodered/aether-display/`](nodered/aether-display/). |
| **Telegraf** (manojnuc `/opt/monitoring`) | `telegraf` | `MQTT_TELEGRAF_PASSWORD` in `/opt/monitoring/.env` on 192.168.1.211 (mode 600), read by `telegraf/telegraf.d/mqtt.conf`. Set by a Mac one-liner that pipes a random password into `mosquitto_passwd` on .169 and appends it to that `.env`; to rotate, delete the `.env` line and run it again. |

### Non-MQTT secrets in the same env files

`~/.config/vu2cpl-shack.env` is not only an MQTT file. Since
2026-08-29 it also carries **`TELEGRAM_TOKEN` / `TELEGRAM_CHAT_ID`**
for the shack bot, read by `stabiliser_watch.py` and `flows_guard.py`
so their alerts survive Node-RED being down (both previously read the
token out of the running Node-RED process, and so went silent exactly
when the shack was least healthy).

Consequences worth keeping in mind:

- The file is **mode 600, user-owned**, in a `700` home. Create it
  `0600` from the outset — do not `chmod` after writing, or the token
  is briefly world-readable.
- It is **not in the repo and not written by `rebuild_pi.sh`**. A
  rebuilt Pi has no token until the file is hand-written; see
  REBUILD_PI.md.
- **This repo is public.** Never paste the token into a commit, an
  issue, or an assistant session — write it Pi-side with a heredoc
  under `umask 077` so it misses shell history too. A token that has
  been echoed anywhere should be rotated via BotFather.
- The Mac-side file of the same name additionally holds `HA_URL` /
  `HA_TOKEN` for the Home Assistant REST API. Same rules.

### Node-RED credential encryption

`flows_cred.json` is now **encrypted** (project `credentialSecret` in
`~/.node-red/.config.projects.json` on the Pi — outside the repo) and is
**gitignored** so no credential blob ships in this public repo. **Back up
that `credentialSecret`** — losing it makes the stored creds undecryptable.

---

## Onboarding a new client

1. Pick the right account (usually `iot` for a device, `svc` for a Pi-side
   publisher). Confirm the ACL already covers its topics — if not, add a
   `topic` line under that account in `/etc/mosquitto/aclfile` and restart
   mosquitto.
2. Configure the client with that account's username + password (from the
   password manager) per the table above.
3. Verify it connects and its topics flow. While anonymous is disabled, a
   missing/wrong credential shows as `not authorised` in
   `/var/log/mosquitto/mosquitto.log`.

## Rotating a password

```bash
# on 192.168.1.169
sudo mosquitto_passwd -b /etc/mosquitto/passwd <account> '<new-password>'
sudo chown mosquitto:mosquitto /etc/mosquitto/passwd && sudo chmod 600 /etc/mosquitto/passwd
sudo systemctl restart mosquitto
```
Then update every client on that account (and the password manager). For
`svc`, that's the env files on each Pi + ubersdr's UI; for `iot`, the
Tasmota `Backlog` push + the as3935 portal.
