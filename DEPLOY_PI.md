# Deploy Pi monitoring to a new host

Step-by-step runbook for adding a new Raspberry Pi to the VU2CPL fleet.
Two components install together: an MQTT telemetry publisher and an HTTP
control agent. Once installed, the new host appears in the Node-RED RPi
Fleet panel automatically and accepts reboot/shutdown commands.

**Estimated time:** ~5 minutes per Pi.

---

## What gets installed

| Component | Path on Pi | Purpose |
|-----------|------------|---------|
| `monitor.sh` | `/home/vu2cpl/monitor.sh` | Reads CPU/mem/temp/disk/uptime/IP, publishes to `rpi/<hostname>/{cpu,mem,temp,disk,uptime,ip,status}` via `mosquitto_pub`. Cron-driven, every minute. CPU % is the busy share of the whole box as btop counts it (`/proc/stat`, averaged since the last run; state in `/dev/shm`), temp is `x86_pkg_temp` when present else thermal zone0 (both since 2026-12-03). |
| `rpi_agent.py` | `/home/vu2cpl/rpi_agent.py` | Tiny stdlib HTTP server on `:7799`. Two routes: `POST /reboot`, `POST /shutdown`. |
| `rpi-agent.service` | `/etc/systemd/system/rpi-agent.service` | systemd unit running `rpi_agent.py` as user `vu2cpl`. |
| sudoers entry | `/etc/sudoers.d/rpi-agent` | NOPASSWD allow for `vu2cpl` to call `/sbin/reboot` and `/sbin/shutdown`. |
| crontab entry | `vu2cpl` user crontab | `* * * * *  /home/vu2cpl/monitor.sh` |

---

## Prerequisites

- Target Pi has SSH access as user `vu2cpl` (key-based auth or password)
- Target Pi has internet (to `apt install` the MQTT client if missing)
- Target Pi's hostname is unique on the LAN (`hostname` command output)
- MQTT broker `192.168.1.169:1883` (Mosquitto on `noderedpi4`) is reachable
- Mac repo at `~/projects/vu2cpl-shack/` is up-to-date (`git pull` first)

For the entire runbook, set the target hostname or IP once and reuse:

```bash
TARGET=<new-pi-hostname-or-ip>      # e.g. raspberrypi5.local
```

---

## Step 1 — Copy files from Mac to the target Pi

From the Mac:

```bash
cd ~/projects/vu2cpl-shack
scp monitor.sh rpi_agent.py rpi-agent.service vu2cpl@$TARGET:/tmp/
```

Three files land in `/tmp/` on the target Pi.

---

## Step 2 — Install the files in canonical locations

SSH to the target Pi:

```bash
ssh vu2cpl@$TARGET
```

Then on the Pi:

```bash
# Move files into place
sudo cp /tmp/monitor.sh        /home/vu2cpl/monitor.sh
sudo cp /tmp/rpi_agent.py      /home/vu2cpl/rpi_agent.py
sudo cp /tmp/rpi-agent.service /etc/systemd/system/rpi-agent.service

# Reset ownership so vu2cpl owns the user-space scripts (not root)
# This is the gotcha that bit us 2026-05-07 — sudo cp leaves files root-owned.
sudo chown vu2cpl:vu2cpl /home/vu2cpl/monitor.sh /home/vu2cpl/rpi_agent.py
sudo chmod +x /home/vu2cpl/monitor.sh

# Clean up
rm /tmp/monitor.sh /tmp/rpi_agent.py /tmp/rpi-agent.service

# Verify ownership
ls -la /home/vu2cpl/monitor.sh /home/vu2cpl/rpi_agent.py
# Expect: -rwxr-xr-x vu2cpl vu2cpl … monitor.sh
#         -rw-r--r-- vu2cpl vu2cpl … rpi_agent.py
```

---

## Step 2b — MQTT credentials (broker auth migration, 2026-08-21+)

The broker at `192.168.1.169` is moving off anonymous access. `monitor.sh`
publishes with the **`svc`** account when `MQTT_USER` / `MQTT_PASS` are set
(empty ⇒ anonymous, backward-compatible). It reads them from either:

- `/etc/default/vu2cpl-shack` (root-owned; also carries `MQTT_BROKER`), **or**
- `~/.config/vu2cpl-shack.env` (per-user, no sudo needed; `chmod 600`) —
  values here win, and it may also set `MQTT_BROKER`.

Set the `svc` password (from the shack password manager) via whichever is
convenient on the host:

```bash
# Option A — root-owned env file (needs sudo):
printf 'MQTT_USER=svc\nMQTT_PASS=<svc-password>\n' | sudo tee -a /etc/default/vu2cpl-shack

# Option B — per-user (no sudo; add MQTT_BROKER here too if /etc file is absent):
mkdir -p ~/.config
printf 'MQTT_BROKER=192.168.1.169\nMQTT_USER=svc\nMQTT_PASS=<svc-password>\n' > ~/.config/vu2cpl-shack.env
chmod 600 ~/.config/vu2cpl-shack.env
```

## Step 3 — Install MQTT client + smoke-test telemetry

```bash
# mosquitto-clients provides mosquitto_pub / mosquitto_sub
which mosquitto_pub || sudo apt update && sudo apt install -y mosquitto-clients

# Run monitor.sh once and watch what arrives on the broker
/home/vu2cpl/monitor.sh
mosquitto_sub -h 192.168.1.169 -t "rpi/$(hostname)/#" -v -C 7
```

You should see 7 lines like:

```
rpi/<hostname>/cpu     12
rpi/<hostname>/mem     34
rpi/<hostname>/temp    45.2
rpi/<hostname>/disk    18
rpi/<hostname>/uptime  up 2 hours, 14 minutes
rpi/<hostname>/ip      192.168.1.x
rpi/<hostname>/status  online
```

If `mosquitto_sub` hangs, check broker reachability: `nc -zv 192.168.1.169 1883`.

---

## Step 4 — Schedule monitor.sh in cron

```bash
# Idempotent append — won't double up on re-run
(crontab -l 2>/dev/null | grep -v 'monitor.sh' ; \
 echo '* * * * *  /home/vu2cpl/monitor.sh') | crontab -

# Verify
crontab -l | grep monitor.sh
# Expect exactly one line: * * * * *  /home/vu2cpl/monitor.sh
```

Wait 60 s, then re-run `mosquitto_sub` — you should see the next batch
arrive automatically.

---

## Step 5 — Sudoers for reboot/shutdown

The agent script does `subprocess.Popen(['sudo', 'reboot'])` from a
non-root user. Without NOPASSWD, the call would prompt and hang.

```bash
echo 'vu2cpl ALL=(ALL) NOPASSWD: /sbin/reboot, /sbin/shutdown' | \
  sudo tee /etc/sudoers.d/rpi-agent
sudo chmod 440 /etc/sudoers.d/rpi-agent

# Syntax check — must print "parsed OK"
sudo visudo -c
```

If `visudo -c` fails, fix the sudoers entry before continuing — a broken
sudoers file can lock you out of `sudo` entirely.

---

## Step 6 — Enable and start rpi-agent

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now rpi-agent
sudo systemctl status rpi-agent --no-pager
# Expect: active (running)
```

Smoke-test the HTTP endpoint without actually rebooting:

```bash
curl -sS -o /dev/null -w "%{http_code}\n" -X POST http://localhost:7799/probe
# Expect: 404
# (Any path that isn't /reboot or /shutdown returns 404 → confirms server is alive)
```

---

## Step 7 — Register the new Pi in Node-RED

Open Node-RED editor at `http://192.168.1.169:1880`, navigate to the
**Fleet Monitor** tab (called "RPi Fleet Monitor" until 2026-12-03), open the function node **Route CMD: HTTP or
MQTT** (id `a0695975fec84e2c`).

Add the new host to the `httpDevices` map:

```javascript
var httpDevices = {
    'noderedpi4':    'http://noderedpi4.local:7799',
    'openwebrxplus': 'http://openwebrxplus.local:7799',
    '<NEW-HOSTNAME>': 'http://<NEW-HOSTNAME>.local:7799'   // ← add this line
};
```

(Use whatever hostname `hostname` returned on the target Pi.)

Click **Done** → **Deploy** (Modified Nodes is fine).

On the Pi (`noderedpi4`), commit the flow change:

```bash
nrsave "Fleet: add <NEW-HOSTNAME> to httpDevices"
git push
```

Then on the Mac, `git pull` to stay in sync.

---

## Step 8 — Verify in the dashboard

Browser → Shack Monitoring tools tab → **Fleet Monitor** panel (or the
**Fleet Monitor** card on `/shack`). Within 60 s the new host
appears with live CPU / temp / mem / disk values.

To test the control side:
1. Click **Reboot** next to the new host → confirm in the modal.
2. Watch the agent service log on the Pi: `sudo journalctl -u rpi-agent -f`.
3. The Pi should reboot. After it comes back, the panel re-populates
   automatically (cron fires within a minute, telemetry resumes).

---

## Special cases

### Home Assistant Pi (HassPi)

HA Pi does **not** use `monitor.sh` or `rpi_agent.py`. Instead, an
HA-side automation publishes the same `rpi/HassPi/*` topics every 30 s
via HA's `mqtt.publish` service. No deployment needed on the HA Pi
itself; just confirm the topics are flowing with `mosquitto_sub -h
192.168.1.169 -t 'rpi/HassPi/#' -v`.

Reboot/shutdown for HassPi can be wired through HA's REST API later
(HANDOVER follow-up #4 — Bearer token).

### Zynq/Alpine SDR appliances — Red Pitaya + Web-888 (telemetry only)

Two SDR appliances share this recipe, both Zynq-based Alpine/BusyBox
boxes running **the same `monitor_redpitaya.sh` unchanged** (the name
is historical — the Red Pitaya was onboarded first):

- **Red Pitaya skimmer** `rp-f02054` (`rp-f02054.local`; Zynq-7010,
  2020-era Alpine 3.12, OpenSSH 8.3 — **key-only SSH** since
  2026-11-08, HANDOVER #57; `mosquitto_pub` already on the image).
  MAC `00:26:32:f0:20:54`
- **Web-888 receiver** `web-888` (`192.168.1.235`; Alpine 3.20,
  OpenSSH 9.7 — patched to `9.7_p1-r6` and **key-only SSH** since
  2026-11-08, HANDOVER #57; needed `apk add mosquitto-clients`). Presents the bogus
  hardwired MAC `64:69:73:74:72:6f` (ASCII "distro")
  **— superseded 2026-12-14:** the Web-888 now runs the official
  Web-888 firmware (`v2026.1106`, WebSDR on `:8073`, new MAC
  `d2:99:75:73:4f:50`, DHCP `.184`) and has none of this: no telemetry
  script, no Mac key, no dhcpcd/avahi edits. The HPSDR card this recipe
  describes is saved on the NAS
  (`/volume1/Backups/web-888/hpsdr-card-2026-12-14/`). Re-applying this
  section needs that card restored. See HANDOVER #62

**Addressing.** Use the mDNS names, `rp-f02054.local` and `web-888.local`,
not the IPs. The Web-888's name used to vanish at every reboot, because
avahi lost a boot-time race with D-Bus. That was fixed 2026-09-25 with
`enable-dbus=no` in `/etc/avahi/avahi-daemon.conf` + `lbu commit -d`, and
reboot-verified. Both boards have UniFi DHCP reservations (`.241` / `.235`),
and since 2026-09-25 each board's dhcpcd fallback (`profile static_eth0`
in `/etc/dhcpcd.conf`) is its own reserved address. Before that, both
fell back to a shared `192.168.1.100/24` with `noarp`, which caused the
2026-09-24 IP conflict. **If you ever re-image either board, the stock
`dhcpcd.conf` brings `.100` back: re-apply the fallback edit and run
`lbu commit -d`.** Full diagnosis, and how to SSH to each board over IPv6
link-local while IPv4 is broken, are in the `RBN_SDR` tile section of
`CLAUDE.md`.

Both needed `crond` enabled (`rc-update add crond default`) and both
persist via `lbu commit -d`. The script replaces `monitor.sh` on this
platform — every probe differs (temp
from the Zynq XADC via IIO sysfs, cpu% from a `/proc/stat` delta, mem%
from `MemAvailable`, `ip route get` instead of `hostname -I`, BusyBox
uptime). Same topics and cadence, so the host auto-appears on the
fleet tab (the flow derives devices from `rpi/#`). No control agent —
reboot/shutdown buttons are unwired for this host, like HassPi.

```sh
# From the Mac: copy the script over (use the mDNS name — the box is on
# DHCP; an IP written here would rot)
scp -O monitor_redpitaya.sh root@rp-f02054.local:/root/

# On the Red Pitaya (as root):
which mosquitto_pub || apk add mosquitto-clients   # the image ships it
chmod +x /root/monitor_redpitaya.sh
mkdir -p /root/.config
cat > /root/.config/vu2cpl-shack.env <<'ENV'
MQTT_BROKER=192.168.1.169
MQTT_USER=svc
MQTT_PASS=<svc password from the shack password manager>
ENV
chmod 600 /root/.config/vu2cpl-shack.env
/root/monitor_redpitaya.sh            # test run — should publish silently
( crontab -l 2>/dev/null | grep -v monitor_redpitaya ; \
  echo '* * * * * /root/monitor_redpitaya.sh' ) | crontab -
rc-update add crond default && rc-service crond start   # if not already running
lbu commit -d                         # CRITICAL — see below
```

**Alpine-diskless gotcha:** these images run from RAM; without
`lbu commit -d` every change above (package, script, creds, crontab)
evaporates on reboot. After the first reboot, verify `mosquitto_pub`
still exists — if the package didn't survive, enable the apk cache on
the boot media (`setup-apkcache`) and `lbu commit -d` again.

### Other Linux hosts — the UberSDR box (`ubersdr`, x86, telemetry only)

Added 2026-12-03. `.109` is a 16-core Intel box on Ubuntu 26.04, not a Pi,
and runs the stock `monitor.sh` unchanged. Two things make that work:

- `monitor.sh` reads the **`x86_pkg_temp`** thermal zone when there is one.
  On this box zone0 is an ACPI board sensor (~17 °C); the package sensor
  reads 50–60 °C, close to UberSDR's own `coretemp` figure.
- `hostname -I` lists the Docker bridges too (`172.17/18/20.0.1`), but
  the LAN address comes first, so `rpi/ubersdr/ip` reads `192.168.1.109`.

Setup used (no sudo, no `/etc/default` file on this host):

```bash
# From the Mac: script + the svc login (piped from the Pi, never printed)
scp monitor.sh vu2cpl@192.168.1.109:/home/vu2cpl/monitor.sh
ssh vu2cpl@192.168.1.169 'cat /etc/default/vu2cpl-shack' | \
  ssh vu2cpl@192.168.1.109 'umask 077; mkdir -p ~/.config; cat > ~/.config/vu2cpl-shack.env'

# On .109:
chmod +x ~/monitor.sh && ~/monitor.sh      # test run, publishes silently
(crontab -l 2>/dev/null; echo "* * * * *  /home/vu2cpl/monitor.sh") | crontab -
```

`mosquitto_pub` was already installed. No `rpi_agent`, so the
Reboot/Shutdown buttons on its row do nothing (like HassPi). Its
`rpi/ubersdr/cpu` also feeds the UberSDR card's **Host CPU** tile.

### Pis without `mosquitto-clients` available in apt

Some minimal RaspiOS images don't have `mosquitto-clients` in their
default repos. Add it with:

```bash
sudo apt update
sudo apt install -y mosquitto-clients
```

If still unavailable, install Mosquitto's official repo first per
https://mosquitto.org/download/ — but this is rare.

---

## Troubleshooting

| Symptom | Likely cause | Fix |
|---------|--------------|-----|
| `cp: cannot create regular file '/home/vu2cpl/...'` | File is root-owned from a previous `sudo` edit (the 2026-05-07 quirk) | `sudo cp + sudo chown vu2cpl:vu2cpl` |
| Telemetry never arrives at broker | Pi can't reach `192.168.1.169:1883` | `nc -zv 192.168.1.169 1883` |
| Telemetry arrives once, then stops | Cron isn't running | `sudo systemctl status cron` |
| `rpi-agent` won't start | sudoers syntax error or wrong path in unit file | `sudo journalctl -u rpi-agent -n 50` |
| `curl http://localhost:7799/probe` connection refused | Service not started, or another process on port 7799 | `sudo ss -tnlp \| grep 7799` |
| Reboot button does nothing | `vu2cpl` not allowed sudo reboot | `sudo -l \| grep reboot` should show NOPASSWD |
| Dashboard shows host once then "offline" | `monitor.sh` only ran during install; cron isn't firing | check `crontab -l` and `sudo systemctl status cron` |

---

## Removing a Pi from the fleet

If a Pi is being decommissioned:

1. On the Pi: stop and disable services
   ```bash
   sudo systemctl disable --now rpi-agent
   sudo rm /etc/systemd/system/rpi-agent.service
   sudo rm /etc/sudoers.d/rpi-agent
   crontab -l | grep -v 'monitor.sh' | crontab -
   rm /home/vu2cpl/monitor.sh /home/vu2cpl/rpi_agent.py
   ```
2. Last `monitor.sh` run already published `status: online` — to mark
   it offline cleanly, publish a final `offline` status (optional):
   ```bash
   mosquitto_pub -h 192.168.1.169 -t "rpi/$(hostname)/status" -m "offline"
   ```
3. In Node-RED, remove the host from `httpDevices` in
   `Route CMD: HTTP or MQTT`. Deploy. `nrsave` and push.
4. The dashboard's `Detect Offline Devices` watchdog will eventually
   age the host out of the panel anyway, but explicit removal is
   cleaner.

---

*See also: [CLAUDE.md](CLAUDE.md) §RPi Fleet Monitor — a shorter
quick-reference of the same install commands.*
