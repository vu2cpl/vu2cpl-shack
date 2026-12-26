# CLAUDE.md — VU2CPL Shack Automation
**Operator:** Manoj (VU2CPL) | MK83TE | Bengaluru, India
**Repo:** github.com/vu2cpl/vu2cpl-shack (**public** — verified 2026-08-25 via `gh repo view`; this line previously said "private", which was wrong. Treat every file here as world-readable: no household names, schedules, tokens, or HA dumps)
**Last updated:** December 2026

---

## RUNTIME ENVIRONMENT

Claude Code runs on **Mac Mini M4 Pro** with a local clone of the repo.

| Detail | Value |
|--------|-------|
| Local repo | `~/projects/vu2cpl-shack/` |
| Mac hostname | `MiniM4-Pro` |
| Pi SSH | `ssh vu2cpl@192.168.1.169` |
| SwiftUI app (shelved 2026-07-31) | `~/projects/vu2cpl-shack-app/` (not scaffolded) |
| Website source | `~/projects/vu2cpl-website/` (vu2cpl.com staging) |
| GitHub Pages site | `~/projects/vu2cpl.github.io/` |

**Claude Code on the Mac can reach the Pi over SSH** (`ssh vu2cpl@192.168.1.169`, key-based, passwordless
`sudo`) — corrected 2026-09-16, when the OpenWebRX listener cards were deployed that way. This line used to
say it couldn't. The repo is still the source of truth, so a `flows.json` change goes:
1. Edited locally on the Mac
2. `git push` from the Mac
3. On the Pi: `git pull` then `sudo systemctl restart nodered`

Do **not** edit `flows.json` directly on the Pi outside the repo checkout, and never skip the push — the Pi's
copy is a git checkout of this repo, so an unpushed local edit diverges the two.

For quick Node-RED flow edits, prefer the browser editor + `nrsave` on Pi directly.

**Live flows file:** `~/.node-red/projects/vu2cpl-shack/flows.json` (Node-RED runs in **projects** mode,
`activeProject: vu2cpl-shack`). A pre-projects `~/.node-red/flows.json` (plus a 30-byte `flows_cred.json`)
sat there unused until 2026-09-16, when it was renamed out of the way — reading it by mistake gives a stale
April picture of the flows — and Manoj then deleted both backups the same day. There is no top-level flows file
any more; don't recreate one.
Use Claude Code on Mac for:
- SwiftUI app development (`~/projects/vu2cpl-shack-app/`)
- Generating function node code to paste into Node-RED
- Documentation, README, analysis
- Flow JSON review and planning

**To apply a flows.json change on Pi after push:**
```bash
ssh vu2cpl@192.168.1.169
cd ~/.node-red/projects/vu2cpl-shack
git pull
sudo systemctl restart nodered
```

---

## CRITICAL RULES — READ FIRST

1. **Never generate or output a Node-RED flow JSON** unless Manoj explicitly confirms he wants it. Always propose changes first, describe what will change, wait for approval.
2. **Node IDs are NOT stable** across import/redeploy. Never hardcode an ID from memory. Match nodes by name, type, or tab label when inspecting flows.
3. ~~**When updating `DXCC.md`**, regenerate `DXCC_Tracker_README.pdf` and commit both together.~~ **Retired 2026-10-15** (Manoj: "md is good enough"). `DXCC.md` is the only DXCC reference; the PDF was deleted from the repo the same day (recover from history with `git log --diff-filter=D -- DXCC_Tracker_README.pdf` if ever wanted).
4. ~~**On every flows.json commit**, extract the DXCC Tracker tab alongside it.~~ **Retired 2026-07-01.** The extract (`clublog_dxcc_tracker_v7.json`) was a filtered copy of the DXCC tab's nodes out of `flows.json` — a fossil from when the DXCC Tracker was developed as its own standalone flow (its first commit is literally titled "v7 clean start", predating the merge into this repo). It added no information not already in `flows.json` and needed active upkeep (the `nrsave` Pi function regenerated it on every commit) purely to avoid going stale. Removed the file and simplified `nrsave` to just stage + commit `flows.json`. If you ever need "just the DXCC tab" (e.g. to share/diff it), regenerate on demand rather than maintaining a standing file:
   ```bash
   python3 -c 'import json; d=json.load(open("flows.json")); v=[n for n in d if n.get("z")=="d110d176c0aad308" or n.get("id")=="d110d176c0aad308"]; json.dump(v,open("/tmp/dxcc_tab.json","w"),indent=2)'
   ```
5. **Never put file upload instructions inside index.html** (vu2cpl.com website). Give them as chat instructions only.
6. ~~**When updating `SHACK_CHANGELOG.md`**, regenerate `SHACK_CHANGELOG.pdf` and commit both together.~~ **Retired 2026-10-15** (Manoj: "md is good enough"). `SHACK_CHANGELOG.md` is the record and there is no PDF to regenerate: it was deleted from the repo the same day. The rule dated from 2026-07-01, when the PDF was found 12 commits stale, and the Mac's `npx md-to-pdf` kept breaking under it (missing puppeteer Chrome, first-run hangs, exit 0 on failure). Don't reintroduce a rendered copy of any repo doc.
7. **Never hand-add cross-tab wires (or non-schema fields) to flows.json — the editor silently strips them on every Deploy.** This was the true root cause of all five 2026 "wipes" (2026-07-13, 2026-07-31, 2026-08-21 ×3): the May Vue migration hand-wrote wires whose endpoints sit on *different flow tabs* (14 builders → `uib_shack_01`, the Vue cmd fan-out, the AS3935 Tuning ↔ Lightning bridge — 30 wires total) plus an editor-unknown `css` field on `ui_base` (not in dashboard 3.6.6's node schema). The **runtime** executes such constructs; the **editor** cannot even represent them, so ANY Deploy from ANY editor — fresh or stale tab, any device — wrote the flows back without them. Wipe dates were simply editor-deploy dates; stale tabs only added field reverts on top in the early incidents, which misdirected diagnosis for weeks (the wiring was also invisible in the editor, so "no wires into Shack Vue" looked normal). **Fixed 2026-08-21 (`9ad16f7`): every cross-tab hop now uses `link in` / `link out` pairs** (the editor-legal mechanism — 28 new link nodes), and the dark-scrollbar CSS moved into a site-`<head>` `ui_template` ("D1 global CSS", on the GPS NTP (card) tab). Editor deploys are round-trip-safe since. **To connect nodes on different tabs, always use link pairs** — a direct cross-tab wire will be caught by the guards. **Three enforcement layers** (`flows_guard.py` + `flows_guard_middleware.js`; invariants: ≥10 Vue feeders counted through link pairs, zero cross-tab/dead wires, sane node count — a deliberate structural change must update the constants in **both** files in the same commit, then restart Node-RED before deploying): **(a)** git pre-commit hook (Pi + Mac clones; `rebuild_pi.sh` Stage 7) — a broken flows.json is uncommittable; **(b)** 1-min Pi cron (`flows_guard.py --cron`) — Telegram ⚠️ within 60 s if the live file breaks; recovery is `git checkout -- flows.json && sudo systemctl restart nodered`; **(c)** server-side deploy rejection — `flows_guard_middleware.js` as `httpAdminMiddleware` in `~/.node-red/settings.js` (backup `settings.js.bak-flowsguard`; `rebuild_pi.sh` Stage 5) 400-rejects a failing `POST /flows` before anything is written, shown in the editor as an error toast.

---

## PROJECT OVERVIEW

Node-RED shack automation running on Raspberry Pi 4B. Controls and monitors:
- FlexRadio FLEX-6600 SDR transceiver
- SPE Expert 1.5 KFA amplifier
- Yaesu rotator (rotates past 360° into an overlap zone; end stop at South) behind an Idiom Press Rotor-EZ / DCU-1 serial interface
- Telepost LP-700 power/SWR meter (via [VU3ESV/LP-700-Server](https://github.com/VU3ESV/LP-700-Server) WebSocket gateway on port 8089)
- 10 Tasmota-controlled power outlets across 3 devices (powerstrip2/3 disconnected 2026-12-07, kept as spares)
- Lightning protection (Open-Meteo + AS3935 sensor)
- DX cluster monitoring and DXCC alerting
- Raspberry Pi fleet monitoring

**Shelved plan:** Native macOS SwiftUI menu-bar app replacing the browser dashboard — see MAC APP section (shelved 2026-07-31, spec kept for later).

---

## INFRASTRUCTURE

| Component | Detail |
|-----------|--------|
| Node-RED host | Raspberry Pi 4B, hostname `noderedpi4` |
| SSH | `ssh vu2cpl@192.168.1.169` |
| Flows file | `~/.node-red/projects/vu2cpl-shack/flows.json` |
| Node-RED dashboard | `http://192.168.1.169:1880/ui`; from the internet `https://vu2cpl.ddns.net:1880` through Caddy on `.109` (since 2026-12-26, `PORTS.md`) |
| Node-RED editor | `http://192.168.1.169:1880` |
| Port list | Every port the shack uses, the UniFi forwards, WireGuard and RustDesk ports: [`PORTS.md`](PORTS.md) (checked 2026-11-20) |
| MQTT broker | Mosquitto @ `192.168.1.169:1883` (LAN only). **Auth required as of 2026-08-21** — anonymous disabled; accounts `iot`/`svc`/`nodered`/`ha` (plus `display`, since 2026-12-02 `rxswitch` for the RX antenna switch, and since 2026-12-11 the read-only `telegraf` for the monitoring NUC 192.168.1.211) with per-account ACL. See [`MQTT_AUTH.md`](MQTT_AUTH.md). Node-RED uses `nodered`; the Pi publishers (`monitor.sh`, chrony) use `svc`. |
| UberSDR metrics | External UberSDR receiver publishing to the shack broker: `ubersdr/metrics/sessions` (session list) + `ubersdr/metrics/voice_activity/<band>` (12 bands). **Read-only** — the `UberSDR` flow tab aggregates + displays, publishes nothing back. |
| Solar inverter | Scripts in the private repo `vu2cpl/power-management` since 2026-10-27. Deye SG0*LP3 LV 3-phase hybrid @ `192.168.30.164:8899` (IoT VLAN; Solarman V5 logger LSW-5, serial `1143876862`, MAC `74:e9:d8:9a:44:c8`, since 2026-12-11; before that LSW-3 at .193, serial `2924751994`, MAC `40:2A:8F:84:C1:E4`). Read **directly** (not via Home Assistant — operator's explicit choice) by `solar_inverter_mqtt.py` on the Pi, 1-min cron → retained JSON on `shack/solar/inverter`. **Also appends every reading to `~/grid_voltage.csv`** (added 2026-08-25) — the shack's only time series of grid voltage, since MQTT retain keeps last-value only. Analyse with [`grid_voltage_report.py`](grid_voltage_report.py). **Measurement caveat:** the inverter's grid input is *downstream* of the servo stabiliser, so the log shows true incoming mains only while the stabiliser is in bypass. **Bypass window (closed): 2026-08-25 13:11 → 2026-08-29 10:09 IST** — rows outside it are the stabiliser's regulated output (~232 V, phases within ~1 V of each other), not the supply. The CSV has no stabiliser-state column, so filter by timestamp before quoting any over-voltage figure. Logger tolerates few concurrent TCP clients and HA polls it too, so the script is quick connect→read→disconnect with a silent-fail retry. Registers: 586-591 battery (temp/V/SOC/power/current; negative power = charging), 598-600 grid **input** phase voltages L1/L2/L3 (×0.1 V; load-side outputs are 644-646, not read). `grid_on` = any phase > 80 V. |
| MQTT broker node ID | `f4785be9863eab08` |
| FlexRadio | `192.168.1.148:4992` (TCP API + UDP discovery) |
| SPE WS gateway | `spe-remote.service` on Pi @ `ws://192.168.1.169:8888/ws` (single FTDI-serial owner, multi-client fan-out). Repo [`vu2cpl/spe-remote`](https://github.com/vu2cpl/spe-remote). Also handles SPE power-on via DTR/RTS on the open port. No `/healthz` — liveness = `curl http://…:8888/` |
| LP-700 WS gateway | `lp700-server.service` on Pi @ `ws://192.168.1.169:8089/ws` (single HID owner, multi-client fan-out) |
| Rotator WS gateway | `rotator-remote.service` on Pi @ `ws://192.168.1.169:8090/ws` (single FTDI-serial owner, multi-client fan-out). Repo [`vu2cpl/rotator-remote`](https://github.com/vu2cpl/rotator-remote). Azimuth/serial only — rotator power stays on Tasmota/MQTT. Also serves a standalone compass web UI at `http://192.168.1.169:8090/` (independent of Node-RED, like spe-remote's `:8888/`) |
| RustDesk server | Self-hosted `hbbs` + `hbbr` (`rustdesk/rustdesk-server:1.1.16`, key-enforced `-k _`) on an **Oracle Cloud Always Free VM** (Hyderabad) since 2026-10-06; setup, address, key and the Mac switch script live in `~/projects/oracle-rustdesk/HANDOVER.md` (not a repo; never commit the address or key here, this repo is public). The earlier `.109` server (`vu2cpl.ddns.net`, 2026-10-02) is retired and its UniFi forward deleted. Clients on it (all 1.5.0): `.164` `meridianpi5` (1252487319), `.169` this Pi (21464059; headless X11 `rpd-x`, HDMI-A-1 forced via `video=HDMI-A-1:1920x1080@60D` in `cmdline.txt`, password via `sudo rustdesk --password`, recipe in REBUILD_PI.md 'Optional — remote desktop'), `.109` `ubersdr` (1733915999), `.170` `DESKTOP-IP8PT88` Win10 (1062710720), and the Mac Mini + MacBook Air. Gotchas (2026-10-09): a public-server login left on a Mac breaks all its outgoing Oracle connections (`Failed to secure tcp`; Log out / `rd-mac-switch.sh oracle`); a host that works on the LAN but not off-LAN has a wrong key, so check `docker logs hbbr` on the VM for `invalid key` |
| Shack health check | `shack-health.timer` (system unit, runs as `vu2cpl`) at **07:15 IST daily** → `~/shack-health/scripts/shack_check.py --telegram --publish`: ~95 read-only checks across the whole shack, Telegram summary, retained `shack/health/summary`, reports in `~/shack-reports/`. Code lives in the private `vu2cpl/shack-health` repo and is deployed from the Mac (`deploy/deploy.sh`). A 07:30 dead-man on .109 alerts if the run is missing. |
| Git function | `nrsave "message"` (bash function in `~/.bashrc` on Pi) → `git add flows.json` → commit. No push (run `git push` after). The DXCC-extract step was retired 2026-07-01 (rule #4) |
| Dashboard theme | Dark, base #097479, bg #111111 |

### Restart Node-RED
```bash
sudo systemctl restart nodered
```

### Save changes
```bash
# After Deploy in Node-RED editor:
nrsave "description of change"
git push
```

---

## FLOW TABS (19 total)

| Tab Label | Tab ID | Nodes | Dashboard Group |
|-----------|--------|-------|-----------------|
| SPE (WS) | `spe_ws_tab_01` | 12 | `vu2cpl_grp_spe_ws` |
| Rotator | `3d26c2c5270bdb37` | 28 | `84143f78d088f01d` |
| FlexRadio | `a0a882f85c89cffc` | 44 | `vu2cpl_grp_flex` |
| LP-700-HID ws | `18fb42443172f33c` | 21 | `vu2cpl_grp_lp700` |
| Solar | `590e889d44815afb` | 37 | `vu2cpl_grp_solar` |
| RBN Skimmer Monitor | `f9a0e3ad0e019052` | 28 | `1bcbc2eb8f2124aa` — 3 skimmers since 2026-10-07: VU2CPL-88, VU2OY-9 (was `VU2OY` until 2026-10-15), VU24DX-1. **Every SSID is a separate receiver — never mix them** (see the rule under the RBN node table) |
| Fleet Monitor (was "RPi Fleet Monitor" until 2026-12-03) | `d5fec2fea3dd37f4` | 30 | `f8d1f7eb7403a442` ("Fleet Monitor") |
| Internet and network monitor | `b05f8c028b368ae9` | 30 | `f10110e00bae2689` |
| Lightning Antenna Protector | `75e2cac8ab96f556` | 92 | `8b723cd03854ac2c` |
| All Power Strips | `b76a5310767803b4` | 55 | `vu2cpl_grp_power` |
| DXCC Tracker | `d110d176c0aad308` | 77 | `grp_dxcc_stats` — **tab `disabled` since 2026-08-27** (operator choice; Vue card hidden via `CARDS.dxcc:false` in the same commit). Clusters, Club Log refresh, `/dxcc/*` endpoints, Telegram alerts, and the HA bridge all stop while disabled; nothing deleted |
| DXCA | `dxca_status_tab` | 4 | — (no Dashboard 1 group). Added 2026-11-07: `mqtt in shack/dxca/spots/status/#` → `Build DXCA state for Vue` (flow ctx `dxca_server`/`dxca_user`; 10 s tick re-emits) → link out `vue_lo_dxca` → Vue topic `dxca` (`DXCACard`, `CARDS.dxca`). Read-only; DXCA itself (.109, ≥ v2.24.1) publishes the topics. Since DXCA v2.27.0 `recent_alerts` holds five *different* alerts, each with a `count` (times sent), which the card shows as `Z81Q (14)` (Vue v72). The type column is spelled out since v73 (`NEW DXCC`, `? BAND`). |
| UberSDR | `ubersdr_tab` | 13 | `ubersdr_grp` (on Shack Monitoring tools) |
| Router | `rtr_tab` | 6 | `/shack` card only: UniFi gateway usage (2026-12-25) |
| Smarteefi Outlets | `smf_tab` | 10 | `smf_grp` (on its own D1 tab **Shack Outlets**). Added 2026-11-17: the 9 shack Smarteefi outlets, kept off the main pages so they are not switched by accident. `mqtt in shack/smarteefi/state` (retained, from HA automation `smarteefi_shack_mqtt_bridge`) → `Smarteefi state` (flow ctx `smf_state`) → `Shack Outlets Panel` + `Build Smarteefi state for Vue` (10 s re-send) → link out `vue_lo_smf` → Vue topic `smarteefi`. `POST /power/smarteefi-toggle` → `Smarteefi Toggle HTTP` (allow = ids in the last state, action on/off only) → `mqtt out shack/smarteefi/set`. See "Smarteefi shack outlets on the dashboards" under HOUSEHOLD HA INTEGRATIONS |
| RX Antenna Switch | `rxsw_tab` | 9 | `rxsw_grp` (VU2CPL Shack tab, order 5, after the Flex). Added 2026-11-23: the RA0SMS 8:1 RX antenna switch (NodeMCU `192.168.30.133`, firmware `vu2cpl/vucg-antenna-switch`). `mqtt in shack/rxswitch/+` (retained state + status; `+` keeps `set/*` out) + 10 s tick → `RX switch state` (flow ctx `rxsw_state`, `rxsw_state_ts`, `rxsw_status`) → `RX Antenna Panel` + link out `vue_lo_rxsw` → Vue topic `rxswitch` (`RxSwitchCard`, `CARDS.rxswitch`). Both draw a **rotary dial** (since v61, Manoj's choice over buttons): names on a 220° arc as on the switch's own Rotary page, pointer on the antenna the switch reports, click a name to select. `POST /rxswitch/set` → `RX switch set HTTP` → `mqtt out` (topic per message, never retained). Port names come from the switch. Firmware **`5.0.2-cpl.14`** (2026-12-05; cpl.14 = Wi-Fi joins the strongest AP with the saved name (scan of every channel, BSSID + channel pinned in RAM; rescan after 20 s without Wi-Fi), `wifi` {bssid, ch, rssi, heard, pinned} in `/state`, the MQTT state and status; next to the radio it joins "2nd Floor" ch 7 at about −73 dBm and works (2026-12-05, after a small move and a power cycle; the first spot there gave "FF Study" ch 3 at −83 dBm); cpl.13 = the FlexRadio link subscribes after the radio's H line and checks the replies; cpl.12 = both HELP pages brought up to date; UDP port/timeout per radio and an "in use" tick per port since cpl.11, TCI since cpl.10, rigctld since cpl.9; radio inputs since cpl.5): Radio 1 / Radio 2 inputs with a protocol each (UDP, MQTT, FlexRadio API, Kenwood CAT over TCP since cpl.6, rigctld, TCI); Radio 1 = the FLEX-6600 (its own API at `.148`; on TCI through AetherSDR only for the 2026-12-02 23:09 test, back on the API since ~23:16, Manoj), so the state carries the Flex's frequency, plus `follow`, `txLock` and `radios[]`. Since 2026-12-02 (Vue v65) both dashboards have an **R1 / R2 row** under AUTO (each radio's name + MHz; the followed one lit green, one not live dimmed, a transmitting one red; click → `{radio}`), and the dial + AUTO grey on `txLock` as well as `ptt` ("TX · locked" pill naming the radio). Since Vue v66 (2026-12-02) both dials draw a port that is unticked **in use** on the switch's Settings page (`state.unused`, 0-based, cpl.11) faint and struck through, and ignore a click on it. Since Vue v68 (2026-12-05) both show the switch's **Wi-Fi signal** (`state.rssi`; `state.wifi` since cpl.14): bars at the right end of the header (D1 also the dBm; the 330 px Vue card has room for bars only), and "Wi-Fi −NN dBm · ch N" kept at the left of the footer; the ESP Dial's rule (4 bars to −65, 3 to −72, 2 to −80; green to −70 dBm, white to −80, red below); the tooltip names the AP's BSSID |
| AetherSDR Display | `aetherdisp_tab_01` | 9 | — (no UI — humanizes shack MQTT topics onto `aether/*` for the external AetherSDR panadapter display; see `nodered/aether-display/README.md`) |

> Node counts drift as flows evolve — treat as approximate; re-count against
> `flows.json` if exact. (Re-counted live 2026-06-27.) The SPE tab is
> `spe_ws_tab_01` ("SPE (WS)"), a WebSocket client of `spe-remote` — the old
> `648eb83c2566c7b6` serial-owning tab is long gone.

### Dashboard tabs

Three `ui_tab`s since 2026-11-17 (Shack Outlets added). The Lightning-detect and DXCC dashboard tabs were
folded into the main **VU2CPL Shack** tab (2026-05-08 and the DXCC merge), so
their old IDs (`dd11372f9c492be8`, `tab_ui_dxcc`) no longer exist.

| Name | ID | Order |
|------|----|-------|
| VU2CPL Shack | `vu2cpl_ui_tab_shack` | 1 |
| Shack Outlets | `smf_ui_tab` | 2 |
| Shack Monitoring tools | `bcce4e07ac31b882` | 4 |

---

## HARDWARE MAP

### Tasmota Power Devices (MQTT broker 192.168.1.169:1883)

| Device | Outlets | Assignment |
|--------|---------|------------|
| `powerstrip1` | POWER1 | 13.8V SMPS |
| | POWER2 | **Rotator** (auto-off timer) |
| | POWER3 | UberSDR box (since 2026-07-31; was spare "Plug 3") |
| | POWER4 | Plug 4 |
| | POWER5 | **Antenna switch** (lightning) |
| `powerstrip2` | — | **Spare, disconnected since 2026-12-07.** Not in the flows or on either dashboard. Tasmota config kept (topic `powerstrip2`, `iot` login, last at `192.168.30.137` on the IoT VLAN) |
| `powerstrip3` | — | **Spare, disconnected since 2026-12-07.** Same as powerstrip2 (last at `192.168.30.242`). It fed the LZ1AQ loop, Single Loop and SDR fan, which now run from another supply |
| `4relayboard` | POWER1 | **Flex Radio ON** (lightning) |
| | POWER2 | Flex PTT |
| | POWER3-4 | Spare relays |
| `16Amasterswitch` | POWER1 | 16A mains (energy monitoring, TelePeriod=30s) |

**Spare strips (powerstrip2/3), removed 2026-12-07 (`d1bb38f`).** Manoj disconnected both. That commit removed
their 12 nodes from the All Power Strips tab (per strip: start + 30 s poll injects, `Poll`, `stat/<dev>/+` and
`tele/<dev>/STATE` mqtt-ins, `Parse`) and their 10 tiles from the D1 Power Control Panel (height 7 → 4) and the
Vue PowerCard (v69). It is one commit on purpose, and the state before it is tagged `pre-ps23-removal-20261207`.
**To bring them back** with their old topics: `git revert d1bb38f` (expect a small conflict on the Vue build stamp and the `?v=` cache-buster; take a new build number. Relabel the tiles in the same edit if the outlets get new
jobs), push, then on the Pi `git pull && sudo systemctl restart nodered`. To use one under a **new topic**,
copy powerstrip1's six nodes from the editor instead and change the topic. The Vue tile labels and the D1 tile labels
are separate lists, so edit both. **HA side (same evening):** the Radio dashboard's "Shack Power" grid lost its three
strip-3 buttons (LZ1AQ, 1 LOOP, SDR Fan; 9 → 6 buttons and columns), and HA's Tasmota devices "Powerstrip 2" and
"Power Strip 3" are **disabled** (`disabled_by: user`; no automation, script or other dashboard used them). To undo:
Enable both devices (Settings → Devices) and restore `dashboard-193-radio-pre-ps23-20261207.json` from the private
backup folder (the `-post-` file is the state after).

**House-load Tasmota circuits** (same broker, `iot` account, IoT VLAN
`192.168.30.x` — the other 4 of the 9 `iot` devices in MQTT_AUTH.md).
These are **Home Assistant's battery-SOC load-shedding relays** with
per-circuit energy monitoring (TelePeriod 60 s, `tele/<dev>/SENSOR`
carries a full `ENERGY` block + `ANALOG.Temperature1`). Shown on the
Power card since 2026-08-25; initially display-only, then made
**toggleable the same day on operator request** (tile = switch, confirm
dialog, `POST /power/house-toggle`). HA's automations still drive them
— a manual toggle can be overridden by the next load-shed/restore rule:

| Device topic | Displayed as | Notes |
|--------------|--------------|-------|
| `FF_LOAD` | FF Load | first-floor load circuit |
| `GF_LOAD` | GF Load | ground-floor load circuit |
| `GF_Dryer_Kit` | Dryer Kit | clothes dryer ~1.9 kW + induction cooker ~2 kW (the whole kitchen circuit; Manoj 2026-10-21); on **R (L1)** since the 2026-10-19 re-landing |
| `GF_UTILITY` | Utility | utility circuit |

**Grid-loss load shedding (added 2026-10-19)** — a second set of HA
automations now also switches `GF_UTILITY` and `GF_Dryer_Kit` (never
`FF_LOAD` / `GF_LOAD`) when the house is off grid and a phase is
overloaded; see "Grid-loss load shedding" under HOUSEHOLD HA
INTEGRATIONS. Same day, `GF_UTILITY` and `GF_Dryer_Kit` were set to
Tasmota **`PowerOnState 0`** (come up OFF after a power cut; was 3 =
restore last state) so an inverter trip-and-restart cannot reapply the
full load by itself. **Reverted 2026-10-21 on Manoj's "all smart plugs to
retain last state after power resume": all nine Tasmotas (4 house + 5 shack)
read back `PowerOnState 3`**; the Tuya plugs (four geysers + clothes dryer; the dryer plug ran hot and was
removed on 2026-12-09; the fault was inside that plug, and a replacement is coming) `power_on_behavior = last`; Raji's plug cannot be set: its firmware offers only on/off and a
countdown (no `relay_status` data point), so its power-on behaviour is fixed. Read/set from HA
without the `iot` password: `mqtt.publish` to `cmnd/<dev>/PowerOnState`
(empty payload reads; the `ha` broker account has write on `#`), reply
on `stat/<dev>/RESULT`.

All 9 devices: `Timezone +05:30` (IST) — the 5 shack devices set
2026-05-14, the 4 house devices set 2026-08-25 (via a temporary
one-shot inject at deploy; all four acked `+05:30` on
`stat/<dev>/RESULT`, closing HANDOVER #37). Required so
`ENERGY.Today` on `16Amasterswitch` rolls over at local midnight (not
00:00 UTC = 05:30 IST). Set per device via web Console
(`Timezone 5:30`) or MQTT
(`mosquitto_pub -h 192.168.1.169 -t cmnd/<device>/Timezone -m "5:30"`);
persists across reboots. Verify with empty-payload read:
`mosquitto_pub … -t cmnd/<device>/Timezone -n` → reply on
`stat/<device>/RESULT`.

### USB Serial Devices (stable /dev/serial/by-id paths)

| Device | Path | Baud |
|--------|------|------|
| SPE Expert 1.5 KFA | `usb-FTDI_FT232R_USB_UART_AI040UZR-if00-port0` | 57600-8N1 |
| SPE (alternate) | `usb-FTDI_FT232R_USB_UART_AI040V80-if00-port0` | 115200-8N1 |
| Rotor-EZ | `usb-FTDI_FT232R_USB_UART_AL05J29R-if00-port0` | 4800-8N1 — owned by `rotator-remote.service`, **not** Node-RED (since 2026-06-06) |

### USB HID

| Device | VID | PID | Group | Owner |
|--------|-----|-----|-------|-------|
| LP-700 / LP-500 | 0x04D8 (1240) | 0x0001 (1) | telepost | `lp700-server.service` (Go, owns `/dev/hidraw*`); Node-RED is a WS client |
| udev rules | `/etc/udev/rules.d/10-telepost.rules` (legacy, still in place); `/etc/udev/rules.d/99-lp700.rules` (installed by lp700-server's `redeploy.sh`) | | | |

### Fleet (HTTP agent port 7799)

Renamed from "RPi Fleet" on 2026-12-03 (the fleet also has the Zynq boards, HassPi and the x86 UberSDR box). The MQTT topics are still `rpi/<host>/…`.

| Hostname | User | Status |
|----------|------|--------|
| `noderedpi4` | `vu2cpl` | Agent running |
| `openwebrxplus` | `vu2cpl` | Agent running |
| `gpsntp`, `meridianpi5` | `vu2cpl` | `monitor.sh` telemetry (`gpsntp` also has the agent) |
| `ubersdr` (`192.168.1.109`, 16-core x86, Ubuntu 26.04) | `vu2cpl` | **Telemetry only since 2026-12-03:** `~/monitor.sh` from the user crontab, `svc` login in `~/.config/vu2cpl-shack.env` (mode 600, copied from noderedpi4's `/etc/default/vu2cpl-shack`). No `rpi_agent`, so its Reboot/Shutdown buttons do nothing (same as HassPi). Its `rpi/ubersdr/cpu` also feeds the UberSDR card's Host CPU tile |
| UniFi gateway (`192.168.1.1`) | — | **Local integration API, read-only use (added 2026-10-21).** `UNIFI_HOST` / `UNIFI_API_KEY` in `~/.config/vu2cpl-shack.env` on the Mac (mode 600, never committed, never pasted into chat — Manoj entered it with `read -rs`). `curl -sk -H "X-API-KEY: $UNIFI_API_KEY" https://$UNIFI_HOST/proxy/network/integration/v1/sites/<site>/clients?limit=200` (site **Default** = `88f7af54-98f8-306a-a1c7-c9349722b1f6`); client fields `name, ipAddress, macAddress, type, connectedAt, uplinkDeviceId`. Use it to map MAC/name → IP/VLAN for IoT devices the Mac can't ARP (it sits on VLAN 1). **Read only** — no UniFi setting is changed from scripts without Manoj asking. |
| Home Assistant Pi (`HassPi`, `192.168.1.36:8123`, HA 2026.12.2) | — | **Telemetry live** (HA's own `Publish RPi stats to MQTT (HassPi)` automation → `rpi/HassPi/*`). **REST API access added 2026-08-25** — long-lived token in `~/.config/vu2cpl-shack.env` as `HA_TOKEN` (mode 600, never committed; **holders: the Mac, and since 2026-10-19 meridianpi5** for `load-monitor.service` — see the scripts table). Full automation CRUD via `/api/config/automation/config/<id>`; no SSH to the box (22/22222 closed). No control agent needed. **HA's Radio dashboard (`/193-radio`) is the Vue-dashboard equivalent (phase 1) since 2026-08-25** — shack entities created by `ha_discovery_publish.py` (see the scripts table); HA's MQTT integration is on the shack broker, which is what makes the whole thing possible. (HA's own Mosquitto add-on, unused, was stopped and set to manual start on 2026-10-02, so `.36:1883` no longer listens.) **Custom components on this box are patched in place** — HACS updates silently undo it; the Smarteefi patch is kept in git at `ha-smarteefi/` (re-apply with its `apply.sh`), see "Household HA integrations" below |
| Red Pitaya `rp-f02054` (`rp-f02054.local` — **address by mDNS name, NOT by IP, since 2026-09-24**; DHCP `192.168.1.241`, sat on the shared fallback `.100` 2026-09-24, back on `.241` after the 2026-09-25 reboot; **the `RBN_SDR` network-monitor tile's target** again since 2026-08-25) | `root` | Telemetry live via `monitor_redpitaya.sh` (Alpine/BusyBox, Zynq XADC temp; no control agent) — see DEPLOY_PI.md special cases. MAC `00:26:32:f0:20:54`. **SSH key-only since 2026-11-08** (password logins off; Alpine 3.12 has no fixed OpenSSH, HANDOVER #57). |
| Web-888 receiver `web-888` (**official Web-888 firmware `v2026.1106` since 2026-12-14**, KiwiSDR-style WebSDR on `http://web-888.local:8073`; DHCP `192.168.1.184` with a new MAC `d2:99:75:73:4f:50`, so the old `.235` reservation (MAC `64:69:73:74:72:6f`) no longer applies; **moving to a neighbour's house (no. 168) as a standalone remote RX**) | `root` | **No telemetry any more:** the official image has no `monitor_redpitaya.sh`/cron, so `rpi/web-888/*` stays silent (not a fault). Remote access = the Web-888 reverse proxy `http://vu2cpl.proxy.rx-888.com:8073` (frp to `proxy.rx-888.com`), **pending: rx-888.com must activate the user key** (frpc: `invalid meta token`), see #62. Admin + Console allow only the board's own subnet until an admin password is set (set 2026-12-14); the Console stays local-only, so from the Mac (Trusted VLAN) use `ssh -N -L 18073:192.168.1.184:8073 vu2cpl@192.168.1.169` → `http://localhost:18073/admin`. SSH: no Mac key on the new image. The previous card (Pavel Demin red-pitaya-notes HPSDR image, key-only SSH from #57, mDNS + dhcpcd fixes from #46) is saved on the NAS: `/volume1/Backups/web-888/hpsdr-card-2026-12-14/` (file tar + sha256; restore = erase card FAT32/MBR, untar). Serial `26030080` |

Agent endpoints: `POST /reboot`, `POST /shutdown`

---

## KEY NODE IDs

> **Warning:** IDs can change on reimport. Verify by name if something breaks.

### Lightning Antenna Protector (`75e2cac8ab96f556`)

| ID | Name | Role |
|----|------|------|
| `ec1fd4dece8c4dc0` | Init Defaults ✏️ EDIT HERE | All config — edit this node |
| `557083037f168b22` | Master Dashboard | Main ui_template |
| `26ddff0cbbfe5fc1` | Parse Strike | Parses lat/lon from payload |
| `86dae31ff50fe297` | Haversine Distance | Calculates distance from home |
| `d62fb0c3c40f03b7` | Trigger Disconnect | Sends MQTT OFF, starts timer |
| `dabc283d78fa8081` | Reconnect Timer | setTimeout, resets on new strike |
| `bfbe99e98a8c6ce8` | Execute Reconnect | Sends MQTT ON after clear |
| `593f22a507b46335` | Parse Open-Meteo → Strike | Sets `flow.om_state` + emits CAPE tile / log msg to Master Dashboard. **No longer emits a strike-shaped payload as of 2026-05-27** (was a synthetic 0-km strike pre-matrix-fix; misleading cosmetically). The name "→ Strike" is now a historical artifact — node title kept for grep stability. |
| `c6d09b384716b54c` | Parse Weather → Header | 2 outputs: Header + Dashboard |
| `eee1a8b8552aa21f` | Header — Clocks + Weather | ui_template on Shack tab |
| `b2e2ed6a2bba24af` | Tasmota Antenna Switch | mqtt out |
| `9b4f3f603a7ab65f` | Tasmota Radio Switch | mqtt out |
| `0a664ba977970e17` | Parse AS3935 | 3 outputs: lightning/disturber/noise |
| `d1dca3df391cdfb8` | Stats → Dashboard | Flow state → dashboard |
| `f2092c6e0d932c7b` | HTTP → Antenna ON | Handles /lightning/ant-on |
| `f5b66018bf5eedd9` | HTTP → Radio ON | Handles /lightning/radio-on |
| `light_jsonl_append_01` | Append Lightning JSONL | Historic event store writer (`nr_lightning_events.jsonl`) |
| `light_bootstrap_inj_01` | Bootstrap Event Log (startup) | One-shot inject, `onceDelay: 2` |
| `light_bootstrap_fn_01` | Bootstrap Event Log from JSONL | Rehydrates `flow.event_log` from JSONL tail on restart |
| `as3935_cmd_mqtt_out` | AS3935 Cmd → bridge | `mqtt out` to `lightning/as3935/cmd`, QoS 0, retain false. Self-heal target wired from `as3935_replay_state` output 2 (auto-requests `republish_status` when `flow.as3935_status` is null, 5-min cooldown). |
| `as3935_last_event_mqtt_in` | AS3935 Last Event (retained) | `mqtt in` `lightning/as3935/last_event`. Published retained by bridge firmware (TODO #15) on every disturber/noise/lightning event. Flows into `as3935_format_state` which emits `{type:'as3935_last_event', ts_epoch_ms, event, distance, energy}` to Master Dashboard, seeding `as3935LastTs` so `LAST SEEN` is correct on Node-RED restart. |
| `tg_lightning_router` | Telegram Alert Router | Function consuming `msg.event_record` from `light_jsonl_append_01` output. Filters event types (allow-list: disconnect, reconnect, bypass_on, bypass_off, sensor_offline, sensor_online), rate-limits 5-per-60s per type, formats HTML message, sets http-request fields. Reads `flow.cfg_tg_token` + `flow.cfg_tg_chat_id` set by Init Defaults from systemd env. |
| `tg_lightning_http` | Telegram → sendMessage | `http request` POST to `api.telegram.org/bot<TOKEN>/sendMessage`. URL blank in node config — set via `msg.url` (per the Telegram HTTP request convention below). |
| `bypass_xition_detector` | Bypass Transition → event_record | Taps Bypass Handler output 1, filters on `payload.type === 'bypass_state'`, detects ON↔OFF transitions, emits `event_record` with type `bypass_on` / `bypass_off`. First sample after flow start suppressed (can't tell if it's a transition). Wires to `light_jsonl_append_01`. |
| `as3935_health_xition` | AS3935 Health Transition → event_record | Taps AS3935 Status (retained) mqtt-in (parallel wire alongside `as3935_format_state`). Detects offline↔ready transitions, emits `event_record` with type `sensor_offline` / `sensor_online`. First sample after flow start suppressed. Wires to `light_jsonl_append_01`. |
| `light_state_tick_01` | Lightning state tick (10s) | inject `repeat:10, onceDelay:2` feeding the HA state bridge (added 2026-08-25). |
| `light_state_fn_01` | Lightning state → MQTT | Read-only tap of flow context (`bypass_active`/`bypass_expires_at`, `antenna_off`, `radio_off`, `manual_off` [file scope], `om_state`, `threshold_km`, `reconnect_min`, `ts`) → single JSON payload. Touches no flow behaviour. |
| `light_state_mqtt_01` | shack/lightning/state (retained) | `mqtt out`, QoS 0, **retained**, broker `f4785be9863eab08`. Consumed by HA's MQTT-discovery entities (`ha_discovery_publish.py` "Lightning Protection" device) for the Radio dashboard's BYPASS/ANTENNA indications. First brick of the phase-2 NR→MQTT bridge (TODO #41). |

### DXCC Tracker (`d110d176c0aad308`)

| ID | Name | Role |
|----|------|------|
| `08dcd5378a79bb18` | ⚙️ Credentials (edit once) | API keys, tokens, paths |
| `38a6451a95a57685` | DXCC Dashboard | Main ui_template |
| `b981643f37259f89` | DXCC Prefix Lookup + Alert Classify | Core classification logic |
| `1a13cd6d9aabaa54` | Bootstrap Worked Table | Loads from file store / seed |
| `aa7434df62b95ebc` | Fetch All Modes + Parse lotw only | Club Log API fetch (LoTW-confirmed slice; replaced the older all-modes `9fd52c02a8486dce` which was deleted 2026-06-04 — see SHACK_CHANGELOG) |
| `6e60f619acad462e` | Build Club Log API Request | Builds API URL |
| `bf47f506a324b481` | Blacklist Manager | Manages blocked callsigns |
| `2286f0a512733e92` | Format Alert for Dashboard Table | Alert HTML formatting |
| `login-parse-dedup-v2` | Login + Parse + Dedup | 3 outputs: login-reply/spot/cluster_status. Login uses `cfg_cl_callsign + cfg_cl_login_ssid` = `VU2CPL-1`. Prompt-detection runs on the last **non-empty** line of the chunk (2026-05-17 fix took the last line so CwSkimmer's concatenated banner+prompt no longer tripped the <40-char safety guard; 2026-07-31 fix skips trailing empties so meridian's `\r\n`-terminated prompt also detects — the literal last element was `''` and login never fired against the aggregator). Output 0 wires to `2a20b140b97c35b0` (`Reply to Cluster (login)`, `beserver:reply`). |
| `2a20b140b97c35b0` | Reply to Cluster (login) | `tcp out` with `beserver:reply`, replies on the same `_session` for all 4 clusters. |
| `c68f81fda8c7f015` | Cluster Watchdog | Monitors cluster last-seen |

### RBN Skimmer Monitor (`f9a0e3ad0e019052`)

| ID | Name | Role |
|----|------|------|
| `df7d1786eab4d5a2` | Telnet VU2CPL :7550 | `tcp in` client to `vu2cpl.ddns.net:7550`. **Since 2026-10-01 the router's WAN `:7550` forward lands on the .109 meridian container (`192.168.1.109:7550`, uploads as VU2CPL-88)** — the only shack meridian left (Pi 5 and .170 retired). Node-RED reaches it by hairpin NAT and shows up there as clients from `192.168.1.1`. **Back on the DDNS name since late 2026-07-31** (operator's choice, deliberate): the router's `:7550` port-forward is now the single switch-point for which server answers — operator is repointing it from UberSDR's Aggregator (`.109`) to meridian, and Node-RED follows automatically via hairpin NAT (verified working from inside the LAN). Briefly `192.168.1.109` LAN-direct earlier the same day. **What answers on `:7550` changed too** (same day's discovery, operator-corrected): it's **UberSDR's RBN-style Aggregator** (banner `Welcome to Aggregator … de SKIMMER via Aggregator`), not CwSkimmer's raw no-login port — and it **requires a login** (`Please enter your callsign:\r\n`). (Initially misattributed to meridian because meridian's `dxcluster/server.rs` matched the wire format — meridian's server is wire-trace *modeled on* this same Aggregator contract, per its own tests, but is not what's listening here.) **The feed is CW/RTTY-only by design** — its help text offers only CW/RTTY filters; UberSDR's FT8/FT4 decoders (visible in its MQTT metrics) do not feed this port, and no separate FT8 telnet port is open on `.109` (checked 7000/7001/7373/7300 — refused; only 8073 web UI). FT8 absence on the *telnet feed* is therefore expected, not a bug — the UberSDR FT8/FT4 decodes are surfaced on the **UberSDR card** instead (via MQTT `digital_modes/#`, 2026-09-09), not on this RBN tab. `Login Handler VU2CPL`'s prompt detection now takes the last **non-empty** line of the chunk (2026-07-31 fix): the Aggregator terminates its prompt with `\r\n`, which made the literal last split element an empty string, so the login was never sent and both VU2CPL connections sat at the prompt forever (root cause of "red tile, no spots"). CwSkimmer's unterminated prompt style still detects too. Host history: `vu2cpl.ddns.net:7300` (auth port) 2026-05-17→2026-07-13, DDNS `:7550` 2026-07-13→2026-07-31, LAN `.109:7550` briefly on 2026-07-31, DDNS `:7550` again since that evening (router forward = switch-point). |
| `57819fd9ea5bbf11` | Telnet VU2OY :7550 | `tcp in` to `vu2oy.ddns.net:7550`, raw chunks (`newline:''`) since 2026-10-15. **Login required since ~2026-10-14 19:00Z**, when VU2OY (Ranjith, Trivandrum MJ88KN) turned the port from an open no-login feed into a **Meridian 0.1.25** cluster server (`Please enter your callsign:`, unterminated). With the old `newline:"\n"` the unterminated prompt was buffered and never emitted, no login went out, and the tile sat offline ~21 h. Mostly FT8/FT4, some WSPR. |
| `fa367f22588d17bc` | Login Handler VU2CPL | 2 outputs. **Tags spots `skimmer: 'VU2CPL-88'` since 2026-10-01** (was `VU2CPL`, which was .170's Aggregator); the `sk1_call` defaults in Parse Calibration CSV / Watchdog Check / RBN State Aggregator / Update Spot Counters match, so `shack/rbn/state` keys the skimmer as `VU2CPL-88`. Splits incoming chunk on `\r?\n`. Trailing **non-empty** line matched against prompt fragments (`login:`, `callsign:`, etc.) → emit `VU2CPL-1\r\n` with `_session` preserved on output 0. (2026-07-31 fix: was the literal last split element, which is an empty string when the prompt is `\r\n`-terminated as meridian's aggregator does — login never fired. Last-non-empty handles both that and CwSkimmer's unterminated style.) Then loops over all lines, emits one msg per `DX de …` to output 1 (so the parser sees clean single-line input). Mirrors `login-parse-dedup-v2` on the DXCC tab (same fix applied there same day). **Hardcoded login = `VU2CPL-1`** (no Credentials node on this tab). **Holds partial lines since 2026-10-15 (#52):** the unterminated tail of each chunk is kept in node context (`tail`, `{sid, text}`) and prepended to the next chunk from the same `_session.id`, and spots are taken only from complete lines. A spot cut at a chunk boundary used to be lost as two fragments (`Parse DX Spot` logged `Unmatched: DX de …`, ~0.06% of spots on the internet feeds). The tail still goes through prompt detection, isn't held once the login is sent, is dropped over 1 KB, and a reconnect discards it. The VU2OY and VU24DX handlers carry the identical code. |
| `rbn_vu2cpl_tcp_reply` | Reply to VU2CPL (login) | `tcp out` with `beserver:reply`. Added 2026-05-17 — there was no tcp-out on this tab before because port 7550 needed no login. |
| `8c890a1e62738c18` | Login Handler VU2OY | Copy of `Login Handler VU24DX` since 2026-10-15 (was a bare spot filter): trailing-non-empty-line prompt detection, logs in as `VU2CPL-1`, 2 outputs. **Tags spots `VU2OY-9`** (operator's call; the feed prints `VU2OY-9-#`), and `sk2_call` defaults to it in the four skimmer-list functions. `VU2OY-9` is its own receiver, not a rename of `VU2OY`: sm7iun rates them separately (VU2OY ≈ +1 ppm, VU2OY-9 ≈ +14 ppm), and VU2OY's row must never be used for it. HA's `rbn_vu2oy_h1` (entity id unchanged) reads `skimmers['VU2OY-9']`. |
| `rbn_vu2oy_tcp_reply` | Reply to VU2OY (login) | `tcp out`, `beserver:reply`, writes the login back on the same `_session`. Added 2026-10-15. |
| `rbn_vu24dx_tcp_in` | Telnet VU24DX :7300 | `tcp in` client to `vu24dx.ddns.net:7300` (added 2026-10-07), raw chunks (`newline:''`) like the VU2CPL node. VU24DX (Adersh, Kozhikode MK71UH) runs a **Meridian 0.1.25** cluster server there; 7550 is refused and 7330 filtered. ~60–70 spots/min, nearly all FT8. Third-party box: when it's off, the Watchdog toast fires like it does for VU2OY. |
| `rbn_vu24dx_login` | Login Handler VU24DX | Copy of `Login Handler VU2CPL` (same trailing-non-empty-line prompt detection; VU24DX's `Please enter your callsign:` is unterminated). Logs in as `VU2CPL-1`. **Tags spots `VU24DX-1`**, not the `VU24DX-#` the feed prints: `VU24DX-1` is the call it uploads to RBN under and its row in sm7iun's `rbnskew.csv`, so the skew lookup matches (same convention as VU2CPL-88). **Same receiver** — VU24DX runs a single RBN skimmer, `VU24DX-1` (operator-confirmed 2026-10-15); its Meridian telnet port just prints the bare call. That makes this the one place the tag legitimately differs from the printed spotter, which is why tags stay per-feed in the login handlers rather than being read off the spot line. `sk3_call` defaults to it in the four skimmer-list functions. |
| `rbn_vu24dx_tcp_reply` | Reply to VU24DX (login) | `tcp out`, `beserver:reply`, writes the login back on the same `_session`. |
| `7d2c70d8935ef86f` | Parse DX Spot | Regex-parses single `DX de …` lines into `msg.spot`. Fed by output 1 of all three Login Handlers. `spot.spotter` keeps the SSID since 2026-10-15 (strips only the trailing `-#` skimmer marker; it used to strip `-<digits>` too, turning `VU2OY-9` into `VU2OY`). Nothing on the RBN tab reads `spot.spotter`; the skimmer identity is `msg.skimmer` from the login handler. **Keeps no spot history since 2026-10-07** (`542b0ff`): the `spots_all` ring (cap 10000, raised from 2000 on 2026-09-16) and the per-skimmer `spots_<call>` rings (500) were removed once nothing read them — the counters moved to buckets, the watchdog to `lastTs`, and the two `Format CW/FT8 Spot Row` consumers (dead ends) went with their `Route CW / FT8` switch. Every spot passed an `unshift` on both rings, plus a full-array copy once a ring was full. If a recent-spots view is ever wanted again, keep a small per-skimmer ring rather than one shared ring: at ~17k spots/h, 10000 entries cover only ~35 min. |
| `4335e42a92abe505` | Update Spot Counters | Per-spot, for `sk1`/`sk2`/`sk3`. **1H sums `minute_buckets`** (memory scope, `{minute:{CALL:{total,cw,ft8}}}`, last 60 minutes; since 2026-10-07, so the window is minute-granular). It used to filter the `spots_all` ring, which undercounted once the feeds passed 10000 spots/h (VU2CPL-88 + VU2OY alone averaged ~13.7k/h). **12H/24H sum `hourly_buckets`** (2026-09-16): per-skimmer `{"YYYY-MM-DDTHH":{CALL:{total,cw,ft8}}}`, **file scope** so the long windows survive restarts, 240-key (10-day) retention, old global-format entries dropped on sight. Also stamps the spot's skimmer with `lastTs`/`lastSpot`/`lastFreq`/`status:'online'`; Watchdog Check reads `lastTs` (>5 min → offline + toast). Don't point any window back at the ring. |
| `713be21e706f5f9c` | RBN State Aggregator | Builds `rbn_dash` (file scope) every 10 s from `skimmer_stats`, `cal_data` and `skew_hist`. Per skimmer since 2026-10-15: `skew` = that **exact SSID's** last value in the stored sm7iun history, `skewDate`, `skewAge` (days behind sm7iun's newest day; 0 = current); the CSV's `skewSpots`/`factor` only when the value is current. Also `skewTable` `{days, newest, rows:[{call, mine, vals, last, lastDate, age}]}` for every local skimmer in the window, ours included even with no sm7iun row. The HA bridge publishes only `skimmers`, so `skewTable` never reaches MQTT. |
| `rbn_skewhist_get` | GET rbnhist.txt | `http request` to `https://sm7iun.se/rbnhist.txt`, on the same `Fetch Cal` inject as the CSV (added 2026-10-15). `Fetch Cal` (`dc09a7afb12f834c`) is a cron, `0 6-7 * * *` in the Pi's IST = **00:30 UTC + a 01:30 UTC retry**, plus once 10 s after start (since 2026-10-18; it was a 6-h interval whose phase came from the last Node-RED start, so it could lag sm7iun by ~6 h). sm7iun's plain-text 10-day skew table, newest day first, recalculated ~00:15 UTC; the same table as the `<pre>` block on `sm7iun.se/rbn/analytics/`. |
| `rbn_skewhist_parse` | Parse Skew History | Parses that table by header column position (values are right-aligned under each MMDD token; December columns read in January get the previous year). Keeps local skimmers (`/^(VU\|A[T-W]\|8[T-Y])\d/`) plus our three, per day, in `flow.skew_hist` (**file scope**, `{days:{date:{call:ppm}}, newest, fetched}`), pruned to 30 days, so the history outgrows sm7iun's 10-day window. Each fetch overwrites its ten days. Idea from VU2PTT's Skimmer Calibration tracker. |
| `1edeb9703cae2fcb` | RBN Skimmer Panel | D1 ui_template (height 16 since 2026-10-15): per-skimmer status cards, then a **Skimmer calibration** `<details open>` grid, one row per local SSID: call (ours blue), sparkline, last value + `Nd old`. Only the grid and summary repaint each 10 s, so the open state survives. Vue `/shack` RBNCard shows the same (v46; open state in `localStorage` `rbnCalOpen`). Sparklines on both: shared ±3 ppm scale (beyond it pinned to the edge, the number shows the real value), solid zero line, dotted ±1.5 ppm guides where amber turns red, gaps on days with no data, 34 px rows. |

**SSIDs are receivers — never mix them (operator rule, 2026-10-15).** `VU2OY` and `VU2OY-9` are two rigs; so are `VU2CPL` and `VU2CPL-88`. Skew, counters and tags are always keyed by the exact call+SSID: no aliasing, no stripping the SSID to find a "base call", no borrowing another SSID's skew when one has none. A skimmer with no sm7iun value shows its own last value with its age, or "no data". The only tag that differs from what a feed prints is `VU24DX-1`, and that's because it's the same receiver (see its row).

### All Power Strips (`b76a5310767803b4`)

| ID | Name | Role |
|----|------|------|
| `780b75182df31634` | Power Control Panel | Main ui_template, fwdInMessages=false |
| `f8c3c072b381bd1c` | Power State → Dashboard | rotatorTimerEnd check BEFORE payload guard |
| `05f0ddeb566a90fc` | Rotator Auto-Off Timer | Auto-off on powerstrip1/POWER2 |
| `f04c617be19bb21d` | stat/powerstrip1/POWER2 (Rotator) | mqtt in for rotator |
| `a1fbb636a745e687` | Power TOGGLE Router | Routes toggle commands |
| `e72813d4b7791246` | Energy Aggregator | 16A energy data + `ctx.solar` (from `energy/solar`) + `ctx.house` (per-device merge from `energy/house`) since 2026-08-25 |
| `solar_inv_mqtt_in` | shack/solar/inverter | mqtt in — retained Deye JSON from `solar_inverter_mqtt.py` cron |
| `solar_phases_mqtt_in` | shack/solar/phases | mqtt in — retained per-phase JSON from `solar_phases_mqtt.py` (5-s daemon) → `solar_phases_parse_fn` (Parse Solar Phases → `energy/phases` into the Energy Aggregator; `Build Power state for Vue` passes it through as `energy.phases`) — added 2026-10-19 for the Phase-loads tile |
| `solar_inv_parse_fn` | Parse Solar Inverter | validates payload → `energy/solar` → Energy Aggregator |
| `house_state_mqtt_in` / `house_sensor_mqtt_in` / `house_lwt_mqtt_in` / `house_stat_mqtt_in` | tele/+/STATE · tele/+/SENSOR · tele/+/LWT · stat/+/POWER | wildcard mqtt ins feeding Parse House Loads (`stat/+/POWER` only matches single-relay devices = exactly the house set) |
| `house_parse_fn` | Parse House Loads | filters to the 4 house devices, emits `energy/house` per-device updates (relay/p/today/v/online/ts) |
| `house_toggle_http_in` / `house_toggle_fn` / `house_toggle_http_resp` | POST /power/house-toggle | house-tile switch path: validate dev → `cmnd/<dev>/POWER TOGGLE` via the dynamic `MQTT Publish` node (`fa472f4b461b6b2b`); 400 on unknown dev |

### FlexRadio (`a0a882f85c89cffc`)

| ID | Name | Role |
|----|------|------|
| `de6b988cbc7182ca` | Flex State Aggregator | Central state manager, flexState context |
| `bf129ed26ea2ca5f` | FlexRadio Panel | ui_template, AngularJS bindings |

### Fleet Monitor (`d5fec2fea3dd37f4`, was "RPi Fleet Monitor")

| ID | Name | Role |
|----|------|------|
| `a0695975fec84e2c` | Route CMD: HTTP or MQTT | Routes reboot/shutdown |
| `9e23f3f53a585119` | RPi CMD to MQTT | MQTT fallback |
| `e272ebba783d8b74` | RPi Fleet Panel | ui_template with confirmation modal |

### AS3935 Tuning (`fe70cfdcdfa19aa4`)

| ID | Name | Role |
|----|------|------|
| `987d699a22e8e608` | AS3935 Status | mqtt in `lightning/as3935/status` |
| `43fb3f2a0132b42b` | AS3935 Heartbeat | mqtt in `lightning/as3935/hb` |
| `60bafe91a9b39c13` | AS3935 Cmd Ack | mqtt in `lightning/as3935/cmd/ack` |
| `as3935_tuning_cache_status` | Cache /status | pass-through; `flow.set('as3935_status', payload)` |
| `as3935_tuning_cache_hb` | Cache /hb | pass-through; `flow.set('as3935_hb', payload)` |
| `as3935_tuning_cache_ack` | Cache /cmd_ack | pass-through; `flow.set('as3935_cmd_ack', payload)` |
| `223cb2ce733c5d3f` *(deleted — see note below)* | AS3935 Control Panel | **Standalone node deleted 2026-05-27 (HANDOVER #26, `38bf3fb`) — absorbed into the Lightning Master Dashboard (`557083037f168b22`) as a `<details>` collapsible. The tunables/actions described here now live there, not on the AS3935 Tuning tab.** ui_template; dispatches on msg.topic via `scope.$watch`. **v0.3.0** (2026-05-17): adds 🔋 battery row (`vbat_mv` from `/hb` + `/status`), Query Battery action button, `vbat_offset_mv` tunable. **Merged with Events panel 2026-05-17:** Events HTML (`<div id="a35ev">…`) appended after the Tunables panel; second IIFE in `<script>` handles event/last_event/counters. One `ui_template` = one dashboard card. Width 12, height 22. **Operator polish 2026-05-17:** Tune Cap button (`#a35tunebtn`) drives a live 30 s countdown via `a35.calibrate()` (label cycles `Tune Cap (Ns)`, button disabled until 0). Query Battery refresh is now truly instant — `cmd/ack` handler regex-extracts `vbat_mv=(\d+)` from the ack `cmd` string and writes to `hb.vbat_mv` so render() picks it up in the same tick instead of waiting for the next 30 s heartbeat. |
| `82f732a0dac14945` | AS3935 Cmd | mqtt out `lightning/as3935/cmd` |
| `as3935_tuning_replay_tick` | Replay every 5s | inject `repeat:5, onceDelay:1`. Fans out to both `as3935_tuning_replay_fn` (Control Panel) and `as3935_evt_replay_fn` (Events panel). |
| `as3935_tuning_replay_fn` | Replay AS3935 state (5s tick) | reads 3 caches, emits to Control Panel with original topics preserved. Worst-case page-open rehydration: 5 s. Substitute for `ui_control`-based instant-on (TODO #16) — `ui_control` is **not shipped in `node-red-dashboard 3.6.6`** (confirmed by `--force` reinstall, files genuinely absent). |

**AS3935 Events section (v0.3.0, 2026-05-17, merged 2026-05-17):** event log + counters + 5 TEST inject buttons. **Merged into the Control Panel** as of 2026-05-17 — same `ui_template` (`223cb2ce733c5d3f`), one card on the dashboard. The `as3935_evt_grp` ui_group was deleted; `as3935_evt_panel` ui_template was deleted; the 3 nodes that fed it (`as3935_evt_in`, `as3935_evt_cache_last`, `as3935_evt_replay_fn`) now wire to `223cb2ce733c5d3f`. **(Superseded 2026-05-27: this whole panel — Tunables + Events — was then absorbed into the Lightning Master Dashboard `557083037f168b22` as a `<details>` collapsible; `223cb2ce733c5d3f` no longer exists as a standalone node — HANDOVER #26, `38bf3fb`.)**

| ID | Name | Role |
|----|------|------|
| `as3935_evt_in` | AS3935 Event | mqtt in `lightning/as3935` (parallel subscriber to the one on Lightning tab; broker fans out) |
| `as3935_evt_last_in` | AS3935 Last Event (retained) | mqtt in `lightning/as3935/last_event` (parallel to `as3935_last_event_mqtt_in` on Lightning tab) |
| `as3935_evt_cache_last` | Cache /last_event | pass-through; `flow.set('as3935_evt_last', payload)` |
| `as3935_evt_replay_fn` | Replay last_event (5s tick) | fires from `as3935_tuning_replay_tick`; re-emits cached last_event to the merged Control Panel |
| `as3935_test_lightning_near` / `_far` / `_oor` | TEST inject buttons | publish synthetic `{event:"lightning", distance:5/25/63, energy:…}` to `lightning/as3935` for end-to-end test without the ESP32 |
| `as3935_test_disturber` / `as3935_test_noise` | TEST inject buttons | publish synthetic `{event:"disturber"\|"noise", …}` |
| `as3935_evt_test_out` | TEST publish → lightning/as3935 | mqtt out target of the 5 TEST injects |
| `as3935_test_comment` | (comment) | header above the test buttons |

---

## HTTP ENDPOINTS

| Method | Path | Tab | Purpose |
|--------|------|-----|---------|
| POST | `/lightning/ant-on` | Lightning | Force antenna ON; clears `manual_off`; emits `manual_on` event_record |
| POST | `/lightning/ant-off` | Lightning | Force antenna OFF; sets `manual_off=true` (sticky, file scope); emits `manual_off` event_record |
| POST | `/lightning/radio-on` | Lightning | Force radio ON |
| POST | `/lightning/threshold` | Lightning | Save disconnect distance |
| POST | `/lightning/reconnect` | Lightning | Save reconnect timer |
| POST | `/lightning/bypass` | Lightning | `{action:'on'\|'off'}` → Bypass Handler (ON forces ant+radio on, cancels reconnect timer; auto-expires 120 min). Was missing from this table until 2026-08-25 — the endpoint itself dates from the bypass feature |
| GET | `/dxcc/stats` | DXCC | Return current stats |
| GET | `/dxcc/blacklist` | DXCC | Return blacklist |
| POST | `/dxcc/filters` | DXCC | Save alert filter settings |
| POST | `/dxcc/refresh` | DXCC | Trigger Club Log re-fetch |
| POST | `/dxcc/clear` | DXCC | Clear alert table |
| POST | `/dxcc/blacklist-add` | DXCC | Add callsign to blacklist |
| POST | `/dxcc/blacklist-remove` | DXCC | Remove from blacklist |
| POST | `/power/house-toggle` | All Power Strips | `{dev}` → toggle a house-load relay (FF_LOAD / GF_LOAD / GF_Dryer_Kit / GF_UTILITY only; 400 otherwise) |
| POST | `/rxswitch/set` | RX Antenna Switch | `{port: 1..n}` → `shack/rxswitch/set/port`, `{auto: true\|false}` → `set/auto`, `{radio: 1\|2}` → `set/radio` (which radio AUTO follows; 409 if the switch firmware has no radio inputs, before cpl.5); not retained. 400 for a bad port/body, 409 for a port not in use (`state.unused`, cpl.11; the switch refuses it too), 409 while the switch is offline (status) or its last state is over 3 min old. No confirm on either dashboard (receive-only switch) |
| POST | `/power/smarteefi-toggle` | Smarteefi Outlets | `{entity, action:'on'\|'off'}` → `shack/smarteefi/set` → HA. Entity must be in HA's last published state (the 9 shack outlets); no `toggle` action, so a double tap can't flip twice; 400 otherwise |

---

## CODING PATTERNS

### Dashboard interactions
Always use `fetch()` + `http-in` — never `send()` or `ng-click`:
```javascript
// In ui_template:
window._myAction = function(val) {
  fetch('/my/endpoint', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({value: val})
  });
};

// http-in node → function node → http response node (200)
```

### Telegram HTTP request node
URL field must be **blank**. Set `msg.url` in the upstream function node.
Newer Node-RED blocks `msg.url` override if URL field is populated.
Every sender goes to one chat (`TELEGRAM_CHAT_ID`). For alerts to several recipients, see
[`TELEGRAM_BROADCAST.md`](TELEGRAM_BROADCAST.md) (design only, HANDOVER #58).

### Power State → Dashboard
The `rotatorTimerEnd` check must come **BEFORE** the payload guard:
```javascript
// CORRECT order in Power State → Dashboard:
if (msg.rotatorTimerEnd !== undefined) { ... }  // FIRST
if (!msg.topic) return null;                     // SECOND
```

### fwdInMessages
Power Control Panel (`780b75182df31634`) must have `fwdInMessages: false`.
Setting it to true causes all-plug flickering via feedback loop.

### Full Deploy
After editing FlexRadio TCP nodes or MQTT broker config nodes, always use
**Full Deploy** (not Modified Flows) to force reconnection.

### Large function nodes
Use the full-screen editor (expand ↗ button) for any function node with 50+
lines. The inline editor silently truncates content.

### Master Dashboard message types
All data to Master Dashboard (`557083037f168b22`) uses typed payloads:
```javascript
{type: 'weather',      wx: wxData}
{type: 'strike',       lat, lon, km, color, ...}
{type: 'stat_ant',     on: bool}
{type: 'stat_radio',   on: bool}
{type: 'as3935_status', event, timestamp}
{type: 'as3935_last_event', event, distance, energy, ts_epoch_ms}
{type: 'cape',         cape: <J/kg>, om_state: 'cold'|'lit'|'severe'}
{type: 'clear'}
{type: 'log',          html: '...'}
// Stats: no type field, has threshold_km
```

Weather data to Header template (`eee1a8b8552aa21f`): plain `wxData` object (no type wrapper).

---

## FLOW-SPECIFIC NOTES

### Lightning Antenna Protector
- **Init Defaults** node is the single config point — edit only this node
- Open-Meteo CAPE→state mapping (2026-05-12): cold / lit / severe — see "Distance-graded disconnect" matrix below. Replaces older `km = (1 - index/100) * 200` lightning_potential synthesis (null in India)
- AS3935 MQTT topic: `lightning/as3935` (published by ESP32 bridge in `vu2cpl-as3935-bridge` since 2026-05-11), payload: `{event, distance, energy, timestamp}`
- AS3935 distance 63 = out of range → treated as 0 km (close zone → always disconnect)
- AS3935 ESP32 bridge cmd channel: `lightning/as3935/cmd` (in), `lightning/as3935/cmd/ack` (out, not retained). `set` keys: nf, wdth, srej, tun_cap, mask_dist, min_num_lightning, afe_gb (`"indoor"`/`"outdoor"`), modem_sleep (`max`/`min`/`none`; `none` since 2026-10-14), evt_interval_s (v0.4.1: disturber/noise publish throttle, default 60 s, events carry `count`). Actions: republish_status, calibrate_tun_cap, query_vbat, reboot, factory_reset_wifi, ota_open (v0.4.1: 10-min HTTP update window, used by the bridge repo's `ota.sh`). Firmware **v0.4.3 since 2026-10-14** (OTA via the bridge repo's `ota.sh`): self-restarts after 5 MQTT reconnects in 10 min; releases a latched IRQ line and re-inits the chip, then restarts (`boot_cause: irq_silence`), if IRQs stop for 5/10 min; `boot_cause` in status; `rate_per_min`, `mqtt_reconnects`, `irq_unlatch`, `as3935_reinit` in hb; `wifi_off_test` action (result retained on `lightning/as3935/test`). Disturbers run a steady ~400/min, source unknown (not the MQTT traffic, not the ESP32's WiFi). NVS-persisted; status republished after each successful set. Controlled from the **AS3935 Control Panel** — since 2026-05-27 a `<details>` collapsible inside the Lightning **Master Dashboard** (`557083037f168b22`), not a standalone node (HANDOVER #26, `38bf3fb`; the `AS3935 Tuning` flow tab `fe70cfdcdfa19aa4` now holds only the mqtt-in / cache / cmd plumbing)
- Weather: Parse Weather has 2 outputs — output 1 → Header (plain wxData), output 2 → Master Dashboard ({type:'weather'})

#### Dashboard ANT toggle drives manual-off (2026-06-03, second pass)

Both dashboards now have a **single bidirectional ANT toggle** in the
Lightning card — collapsed-view chip in Vue, button in D1. Click flips
the antenna state with a confirm dialog. Internally:

- ON click → `POST /lightning/ant-on` → existing handler, now also
  emits `manual_on` event_record (Telegram fires ✅ "ANTENNA ON
  (manual)"). Clears `flow.manual_off`.
- OFF click → `POST /lightning/ant-off` (NEW endpoint, symmetric to
  ant-on). Sets `flow.manual_off=true` (file-scoped, sticky), fires
  Tasmota OFF + TX inhibit, cancels Reconnect Timer, emits
  `manual_off` event_record (Telegram fires 🟣 "ANTENNA OFF
  (manual)").

End state: 2 controls only on the Lightning card — ANT toggle +
BYPASS toggle. The orphan **Manual Override** function node
(`22e5df9713499f53`, unreachable since some prior UI cleanup) was
**deleted** as part of this change. Its incoming wires from Master
Dashboard were also removed.

The `manual_off` plumbing below (Trigger Disconnect early-exit, etc.)
is now reachable via the UI. Before this change, the sticky-off
backend had no trigger path.

#### Manual disconnect = sticky-off (2026-06-03)

Clicking Manual Disconnect on the dashboard now sets a sticky
`flow.manual_off` flag (file-context-scoped so it survives Node-RED
restart) in addition to the existing `flow.antenna_off`. While
`manual_off` is true:

- **`Trigger Disconnect` early-exits** after the bypass guard with a
  red-ring "MANUAL OFF · src km — alert only" status. Skips the
  MQTT OFF re-send, skips the reconnect-timer reset, skips the TX
  inhibit re-fire (already inhibited).
- It still emits an `event_record` of type
  `auto_strike_while_manual_off` on a **new output 2** (Trigger
  Disconnect bumped from 2 → 3 outputs) wired to
  `light_jsonl_append_01`. JSONL → `tg_lightning_router` →
  Telegram: 🟣 **MANUAL HOLD** alert with distance / source / time.

`manual_off` is **set** by `HTTP → Antenna OFF` (`/lightning/ant-off`,
fired by the dashboard ANT toggle when clicked while on). It is
**cleared** by `HTTP → Antenna ON` (`/lightning/ant-on`, fired by
the dashboard ANT toggle when clicked while off), Force Reconnect,
and Execute Reconnect (which is the path Bypass-ON takes, so Bypass
auto-clears manual hold per operator's design choice). The 2026-06-03
"Dashboard ANT toggle drives manual-off" subsection above documents
the full UI wiring.

**Pre-fix bug this closes:** without `manual_off`, an operator who
pre-emptively disconnected before a storm would see their manual
DC silently overridden by the first AS3935 hit — Trigger Disconnect
ran the matrix, fired the disconnect chain, and Reconnect Timer
re-armed itself for 20 min. Antenna auto-reconnected mid-storm.
The 2026-05-26 retrigger-text differentiation masked this because
the Telegram alert *looked* different ("STORM CONTINUES") but the
timer was still being reset.

**Scope-alignment convention** (per HANDOVER #19 lesson): all
`manual_off` reads and writes use the explicit `'file'` scope.
Default memory scope `flow.get('manual_off')` returns `undefined`
on a fresh install which is treated as `false` (safe).

#### FlexRadio TX inhibit chain (2026-05-26)

Lightning disconnect now also sends a FlexRadio TX inhibit so the operator can't accidentally key into a disconnected antenna. Radio stays powered + RX-capable; only TX is blocked.

- **`TX Inhibit Setter`** (`tx_inhibit_setter_01`, function) reads `msg.cmd` from each upstream source:
  - `'DISCONNECT'` → emit `['xmit 0', 'transmit set inhibit=1']` (universal PTT release first, then inhibit future TX)
  - `'RECONNECT'` / `'BYPASS_ON'` → emit `['transmit set inhibit=0']`
  - Anything else → return null (not relevant)
  - Idempotent — re-firing same value is harmless, so DC retriggers during the 20-min reconnect window safely re-send the inhibit command.
  - **Command lineage** (discovered 2026-05-27 via spray-and-pray + `status_code` inspection): the working form is **`transmit set inhibit=N`** in the `transmit` subsystem. `interlock tx1_inhibit=N`, `radio set tx_inhibit=N`, and `interlock tx1_inhibit_value=N` all return error `0x5000002D` ("command not recognised") on FLEX-6600 firmware as of 2026-05-27. If you ever see this stop working after a SmartSDR firmware update, the spray-and-pray scaffolding is preserved in commit history at [`34c1db4`](https://github.com/vu2cpl/vu2cpl-shack/commit/34c1db4) — re-apply that, fire a TEST DISCONNECT, and grep journalctl for `status_code=0` to find the new working form.
- **`FlexRadio TX Inhibit`** (`flexradio_tx_inhibit_01`, flexradio-request) — uses the same `flexradio-radio` config node (`94d0df28ae5cccfc`) the FlexRadio tab uses. Config nodes are cross-tab; no new TCP connection.
- **Sources wired in** (each adds one new wire to its existing output): `Trigger Disconnect` (out 0, cmd:DISCONNECT) · `Execute Reconnect` (out 0, cmd:RECONNECT) · `Force Reconnect` (out 0, cmd:RECONNECT) · `HTTP → Antenna ON` (out 1, cmd:RECONNECT added to Tasmota msg) · `HTTP → Antenna OFF` (`lightning_antoff_fn_01`, out 1, cmd:DISCONNECT added to Tasmota msg) — added 2026-06-03 when the dashboard ANT toggle landed. Bypass ON path routes through `Execute Reconnect` so it picks up `cmd:RECONNECT` automatically — no separate wire from Bypass Handler needed. (`Manual Override` function node was the original 5th source but was deleted 2026-06-03; its trigger path was unreachable because nothing on the dashboard ever emitted `topic:'manual_override'`.)
- **TX inhibit and reconnect timer are decoupled** — the matrix decides DC, that fires `cmd:DISCONNECT` to the Setter, which inhibits TX. The reconnect timer expires → Execute Reconnect fires `cmd:RECONNECT` → Setter clears TX inhibit. If a new strike during the 20-min window re-fires DC, `flow.antenna_off` was already true, so `Trigger Disconnect` passes `retrigger:true` downstream. The TX Inhibit Setter still fires `inhibit=1` (idempotent) and the Telegram alert formatter (below) renders a different "STORM CONTINUES" message instead of duplicating the disconnect notification.

#### Telegram alert — retrigger differentiation (2026-05-26)

`Trigger Disconnect` now sets `msg.retrigger = (flow.antenna_off was already true)`. `Format Log` propagates it to `event_record.retrigger`. `Telegram Alert Router` (`tg_lightning_router`) branches:

- First disconnect (retrigger=false): `⚡ ANTENNA DISCONNECT` with distance, antenna/radio state, "TX inhibited", time
- Subsequent disconnect during reconnect window (retrigger=true): `⚡ STORM CONTINUES` — "Antenna already OFF; TX still inhibited. Reconnect timer reset to NN min from now." NN reads `flow.reconnect_min` live so the user sees the actual current countdown.
- Reconnect: `✅ ANTENNA RECONNECT` now also says "TX allowed again" so it's symmetric.

Stops the "five identical DISCONNECT alerts in a single storm" noise pattern.

#### Distance-graded disconnect (2026-05-12)

`Trigger Disconnect` (`d62fb0c3c40f03b7`) no longer fires unconditionally — it rejects only the `Open-Meteo` source (storm-probability signal, never directly fires DC) and lets every other source (`AS3935 (local)`, `TEST`, future Blitzortung etc.) pass through the 3×3 decision matrix. Only sources whose `source` string contains `AS3935` populate the corroboration window (`flow.recent_as3935`); test injects exercise the matrix without polluting that counter.

| OM state | AS3935 close (<10 km) | AS3935 medium (10–25 km) | AS3935 far (≥25 km) |
|----------|------------------------|---------------------------|----------------------|
| **cold**   | single hit → DC | 2 hits in 5 min → DC, else log only | log only |
| **lit**    | single hit → DC | single hit → DC (corroborated) | log only |
| **severe** | single hit → DC | single hit → DC | single hit → DC |

OM state is derived in `Parse Open-Meteo → Strike` from the 5-min poll and held for 20 min (`cfg_om_lit_window_min`):

| OM state | Condition |
|----------|-----------|
| cold   | CAPE < `cfg_om_cape_thresh` (800) OR wmo ∉ {95, 96, 99} |
| lit    | CAPE ≥ 800 AND wmo ∈ {95, 96, 99} |
| severe | CAPE ≥ `cfg_om_cape_severe_thresh` (2500) AND wmo ∈ {95, 96, 99} |

All seven thresholds live-tunable from `Init Defaults`:

```
cfg_close_km                = 10    // AS3935 close-zone radius (km)
cfg_medium_km               = 25    // AS3935 medium-zone radius (km)
cfg_med_window_min          = 5     // sliding window for strike counting
cfg_med_count               = 2     // hits needed in window for OM-cold medium DC
cfg_om_lit_window_min       = 20    // OM state persistence after each poll
cfg_om_cape_thresh          = 800   // "lit" CAPE threshold (J/kg)
cfg_om_cape_severe_thresh   = 2500  // "severe" CAPE threshold (J/kg)
cfg_sensor_offline_grace_min= 3     // AS3935 sensor-offline alert debounce (min)
```

Sensor-offline alert debounce (added 2026-05-16, `as3935_health_xition`): brief network blips (WiFi reconnect, MQTT keepalive timeout, ESP32 reboot) commonly produce offline→online flaps within 1–2 min. `cfg_sensor_offline_grace_min` is the minimum continuous offline time before a Telegram alert fires. Recovery (`sensor_online`) alert only fires if the matching offline alert was actually sent — silent flaps stay silent. Tune up (5–10 min) if real-world false-positives still slip through; tune down (1–2 min) if you want faster real-outage notification.

Sliding strike history lives in `flow.recent_as3935 = [{ts, km}, …]`. Pushed only when `msg.strike.source` contains `AS3935` (real sensor hits); TEST injects run the matrix without pushing, so they cannot manufacture corroboration. Filtered to the trailing `cfg_med_window_min`-minute window on every call. Persists across deploys only via memory (resets on Init Defaults run / Node-RED restart). Bypass switch still wins over everything (early-exit at top of Trigger Disconnect).

**Behaviour change vs pre-2026-05-12:** Open-Meteo-only "synthetic strike" disconnects (CAPE > 800 alone → DC) stop happening. Only actual AS3935 lightning events drive the chain; OM modulates the corroboration threshold per the matrix. Net effect: fewer false-positive DCs during high-CAPE-no-storm Bengaluru summer afternoons; same protection on real-storm days.

**Behaviour change vs pre-2026-05-27** (HANDOVER #25 closure): Open-Meteo also no longer emits a synthetic strike-shaped payload at all. Previously it sent a strike-shape to Parse Strike with `km = 0` on current-hour thunderstorm, `km = 10..100` on rising CAPE. Trigger Disconnect already early-rejected this (matrix-fix 2026-05-12) so no DC fired — but the strike got recorded in `nr_lightning_events.jsonl` as `type:'strike' source:'Open-Meteo' km:0`, and the event log read as "Open-Meteo: TS NOW → 0 km" which looked like "lightning directly overhead". Now the function only emits `type:'cape'` (CAPE tile) + `type:'log'` (descriptive text) to Master Dashboard; the wire to Parse Strike is removed; the function outputs count drops 2 → 1. Matrix corroboration logic is unaffected — it reads `flow.om_state` directly, which is still set on every OM poll. Log lines now read "Open-Meteo: Severe CAPE 2800 J/kg → SEVERE @ 14:00" (descriptive, no fake distance). Real strikes only come from AS3935 / TEST injects, as semantically correct.

### DXCC Tracker
- **Credentials node** (`08dcd5378a79bb18`): set `cl_apikey`, `cl_email`, `cl_password`, `cl_callsign`, `tg_token`, `tg_chat_id`, `cfg_flows_dir`
- `cfg_flows_dir` = `os.homedir() + '/.node-red/projects/vu2cpl-shack'`
- Confirmed logic: `bands[mk] >= 2` (Club Log value 2=confirmed, 1=worked only, 3=eQSL only=unconfirmed)
- Alert types: NEW_DXCC (red), NEW BAND (blue), NEW MODE (amber), NEW_BAND_UNCONF (blue dim), NEW_MODE_UNCONF (amber dim)
- Dedup window: 60 seconds per callsign+frequency
- Startup sequence: 0.5s Credentials → 2s Bootstrap → 5s cty.xml → 12s Club Log → 90s retry
- Data files (in `cfg_flows_dir`):
  - `nr_dxcc_seed.json` — worked/confirmed data, including per-entity CW/Ph/Data mode data under key `dxccModeWorked` (auto-refreshed daily; `updated` field is the last successful fetch ISO timestamp)
  - `nr_dxcc_blacklist.json` — blocked callsigns
  - (cty.xml — prefix → DXCC entity map; fetched on startup, not persisted as a file)
- Context store must be configured with `file` module in settings.js
- **Entity names from cty.xml are HTML-entity-encoded** (`Saint Kitts &amp; Nevis`, `Trinidad &amp; Tobago`, etc., per XML spec). The dashboard table renders them via innerHTML which auto-decodes — looks correct. But the Telegram formatter (`94b77826079bad57`, Format Telegram Alert Dedup 10 minute) uses Markdown mode which does NOT decode entities, so `a.entity` is run through a local `htmlDecode()` helper before insertion (added 2026-05-17, commit `1dd4587`). seedNames left encoded in memory so both consumers stay happy. If a new Telegram-bound formatter is added, mirror the `htmlDecode()` pattern.
- **Telegram alert icons map** in the formatter functions covers all five alert types: `NEW_DXCC:'🔴'`, `NEW_BAND:'🔵'`, `NEW_BAND_UNCONF:'🔵'`, `NEW_MODE:'🟡'`, `NEW_MODE_UNCONF:'🟡'`, `NEED_QSL:'🟣'`. **Convention:** the `_UNCONF` variant reuses the same emoji as its confirmed sibling — the `? BAND` / `? MODE` text label already signals unconfirmed; emoji's job is just the band/mode/DXCC dimension (added 2026-05-17, commit `4a72223`). Any new alert type with a confirmed/unconfirmed pair should follow the same pattern.
- DX Clusters: N2WQ (`cluster.n2wq.com:8300`), VU2OY (`vu2oy.ddns.net:7550`), VU2CPL (`vu2cpl.ddns.net:7550`), KIEL (`db0sue.de:8000` — was VE7CC `ve7cc.net:23` until 2026-08-27; operator swapped host in the editor, display name is hardcoded in 5 places: `login-parse-dedup-v2` ×3, `Cluster Watchdog`, D1 `DXCC Dashboard` template ×3, plus the Vue `clusterNames` `// FORK:` array — the Vue lookup key must exactly match the name the flows emit) — VU2CPL's host/port history: `vu2cpl.ddns.net` 7550 → 7300 on 2026-05-17 (commit `4b1fabb`, CwSkimmer's auth-required cluster port), reverted 7300 → 7550 on 2026-07-13 (commit `98daacb`, `:7300` `ECONNREFUSED` from outside). On 2026-07-31 the **RBN tab's** node briefly went LAN-direct (`192.168.1.109`) but both nodes ended the day back on the DDNS name — deliberate: the router's `:7550` port-forward is the single switch-point for which server answers (operator repointing it UberSDR → meridian), and Node-RED follows via hairpin NAT. (The DXCC tab's `cf2f9b095d6f1624` never actually left DDNS — an earlier doc claim that both went LAN was wrong.) What answers on `:7550` also changed: it's **UberSDR's RBN-style Aggregator** (CW/RTTY-only feed — FT8/FT4 never appear on it by design), and it **requires a login** — `Please enter your callsign:` terminated with `\r\n`, unlike CwSkimmer's unterminated prompt. That terminator broke both login handlers' trailing-line prompt detection (last split element = `''`, login never sent, connections sat at the prompt with zero spots) — fixed 2026-07-31 in both `login-parse-dedup-v2` and `Login Handler VU2CPL` by taking the last non-empty line. tcp-out reply nodes use `beserver:reply` + `_session` to write back on the same socket regardless of host/port. See SHACK_CHANGELOG.md 2026-05-17 for the original auth-port story, 2026-07-13 for the DDNS revert + first stale-editor-tab incident, and 2026-07-31 for the LAN repoint + aggregator-login fix.

### Rotator
- **The Rotator tab is a WebSocket client of `rotator-remote.service`** (Pi @ `ws://localhost:8090/ws`) **since 2026-06-06** — it no longer owns the Rotor-EZ FTDI serial port. The gateway (repo [`vu2cpl/rotator-remote`](https://github.com/vu2cpl/rotator-remote)) polls the rotor and fans azimuth out to all clients; Node-RED is just one of them. This removed the old "restart Node-RED to free the serial port" friction and unblocks multi-client access (browser + future Mac app).
- **Heading control transport only — power is unchanged.** Rotator mains power stays on Tasmota `cmnd/powerstrip1/POWER2` over MQTT, with the auto-off timer on the *All Power Strips* tab. The gateway never touches power.
- **Key ws-client nodes** (Rotator tab `3d26c2c5270bdb37`): `rotator_ws_client` (websocket-client config → `ws://localhost:8090/ws`), `rotator_ws_in` → `rotator_ws_parse` ("Parse Rotator WS": caches `flow.rotator_heading` from the gateway's `{type:state,heading,…}`, replaces the old Slice heading), `rotator_ws_out` ← `3cfe1d67d0490107` ("Send Rotator → WS": translates the `AP1NNN\r` / `;` strings that `Build Rotator String` + `Click → Heading` still emit into `{type:command,action:goto|stop,heading}` JSON).
- **Unchanged:** `Build Rotator String`, `Click → Heading`, the compass `ui_svg`, all 4 HTTP endpoints (`/rotator/go|lpsp|stop|power-toggle`), and the Vue builder. They were not touched — only the transport under heading control changed.
- **Deploy ordering when rebuilding:** the ws-client flow must deploy (Node-RED restart, no serial nodes) **before** `rotator-remote` starts, or the gateway can't open the port. `rebuild_pi.sh` Stage 13b installs the gateway after the flow is in place; the manual order is git pull → restart nodered → `sudo ./install-service.sh` in `~/rotator-remote`.
- Protocol bytes (`AI1;` query, `AP1NNN\r` set with **CR**, `;` stop, `;`-framed replies) live in `rotator-remote/rotator/protocol.py`, extracted verbatim from the pre-refactor flow. The set/query terminator asymmetry is real DCU-1 — don't "normalise" it.
- **Power state + LP/SP auto-power (2026-09-01):** `rotator_pwr_state_fn` (fed by the tab's own `stat/powerstrip1/POWER2` mqtt-in) now also does `global.set('rotator_power', isOn)` — the single source of truth both the Vue builder and the HA bridge read. A startup inject (`rotator_pwr_boot_inj`, once +3 s) sends an **empty** payload to `cmnd/powerstrip1/POWER2` (empty = query, not toggle) so the true state is known ~3 s after every Node-RED restart — before this, D1's SVG dim and the Vue pill were both blind until the next real toggle, and the Vue pill's fallback (`heading != null`, never cleared) had it stuck ON forever. Unknown now renders as OFF. `rotator_lpsp_fn` mirrors GO's pattern (output 2 → `ON` via `rotator_go_pwr_mqtt`, `toggle_180` after 200 ms) — LP/SP used to write serial into an unpowered rotator. Vue v32 dims compass/manual/presets to 0.25 when off (header pill + aside power button stay bright); the auto-off timer arms off the stat echo, so every power-on path gets it for free.
- **OVERLAP LED (2026-09-08):** the rotor physically rotates past 360° of travel, but DCU-1 only reports azimuth mod 360 — so `rotator-remote` (commit `b24bc32`) **derives** an `overlap` flag: an unwrapped-travel accumulator watches the heading cross the South end stop with direction (2° hysteresis; snapshot file survives service restarts; `tracker:` section in its `config.yaml`, `end_stop_deg: 180`) and the flag rides every WS state frame + `/healthz`. Node-RED side: `rotator_ws_parse` caches `flow.rotator_overlap` and rides `msg.overlap` downstream; `Rotator fmt + SVG update` drives the new `rot-ovl-led`/`rot-ovl-txt` amber LED on the D1 compass SVG (top-left, mirroring the PWR LED top-right); Vue `v35` RotatorCard shows an `⟳ OVL` header chip when lit plus an always-visible `● OVERLAP` LED in the aside (dim when off). `shack/rotator/state` also carries `overlap`, and the **HA half landed the same evening on operator request**: `binary_sensor.rotator_overlap` (discovery config in `ha_discovery_publish.py`, 92 configs now) + a conditional amber `mdi:rotate-360` icon on the Radio dashboard's compass card (shown only while on; WS save, backup `dashboard-193-radio-pre-overlap-20260908.json` in `~/Documents/vu2cpl-ha-backups/`). The `:8090` standalone compass page renders it too (⟳ OVERLAP chip next to SLEWING, rotator-remote `468d12b`) — all four surfaces now show the flag (TODO #45 closed 2026-09-08). **Verified on-air 2026-09-08**: operator swung the rotor across South — LED lit on both dashboards and matched the controller's front-panel OVERLAP LED. Caveat: the flag is derived, so front-panel-knob moves made while the gateway is down can desync it until the rotor next crosses South (remote moves can't — every remote path runs through the gateway, and the snapshot covers restarts).

### All Power Strips (Rotator)
- Rotator timer node (`05f0ddeb566a90fc`): set to `5 * 60 * 1000` (5 min) for production — done 2026-05-10 (`971f4b4`)
- Timer does NOT survive Node-RED restart — acceptable for rotator use
- **A rotator that does not answer is normal, not a fault.** The timer cuts its mains 5 min after it is switched on. After that, `rotator-remote` logs `No reply from the Rotor-EZ (11 s); reopening the serial port` and the rotator shows no heading. Don't report this in health checks (Manoj, 2026-11-22).
- **Rotator health = the USB side is fine** (Manoj, 2026-11-22). Report the rotator OK when all three hold, whether or not the Rotor-EZ answers: `/dev/serial/by-id/usb-FTDI_FT232R_USB_UART_AL05J29R-if00-port0` exists, its tty is bound to the `ftdi_sio` driver, and `rotator-remote.service` is active with the port open. Report a fault only if one of these fails, or the kernel logs the adapter disconnecting. The FTDI `urb stopped: -32` kernel errors on both serial adapters on 2026-11-21 23:10–23:14 came with no fault: amp and rotator both checked fine.
- Rotator **power** (this outlet) is the only rotator concern still in Node-RED; **heading control moved to `rotator-remote.service`** 2026-06-06 (see the Rotator section above).

### All Power Strips (Solar inverter + house loads, 2026-08-25)

Two extra rows under the 16A voltage/current/power/today tiles on
**both** dashboards (D1 card retitled "Energy — 16A Master · Solar ·
House Loads", `height` 2→6; Vue PowerCard build `v25`):

- **Solar row — 2 half-row tiles** (v29, operator's layout call):
  **Grid** = ON/OFF with the inverter's grid-**input** phase voltages
  beneath as `233V 234V 232V` (they ARE L1/L2/L3 in that order —
  verified against regs 598-600; load-side outputs are 644-646 and not
  read; explicit `L1 ·` prefixes were tried and dropped in v26, the
  per-phase `V` restored in v29 once the wider tile had room), and
  **Battery** = SOC % as the headline with charge state + power merged
  onto its sub-line (`⚡ CHG 2022W` green / `▼ DIS` amber / `IDLE` dim;
  wattage shown as a magnitude since CHG/DIS already carries the sign).
  Source:
  retained `shack/solar/inverter` published by `solar_inverter_mqtt.py`
  (1-min cron on the Pi — see the Solar inverter row in INFRASTRUCTURE).
- **Month / year totals row (Vue v56, 2026-11-13):** two half-row tiles under Grid / Battery, "Nov total"
  and "2026 total": solar ☀ kWh, house load, BESCOM import ↓ / export ↑. Source: `solar.totals`
  (`{month:{pv,load,imp,exp}, year:{…}, ts}`), added to `shack/solar/inverter` by `solar_inverter_mqtt.py`,
  which sums meridianpi5's `:8765/api/energy` (HA long-term statistics, Deye history backfilled) every 10 min
  with a disk cache (`~/.cache/solar_totals.json`, dropped after 6 h). Dims when `totals.ts` > 3 h old.
  No flow change: `Parse Solar Inverter` passes the payload whole. D1 has the same row in the 16A Energy Monitor
  template (`#en-totals`, hidden until totals arrive; template height 14 since this change).
- **Phase-loads tile (Vue v47, 2026-10-19, #55):** one full-width tile under the solar row —
  R / Y / B (= inverter L1 / L2 / L3 since the 2026-10-19 input re-landing) over the last ~10 min as an
  SVG sparkline with the solid 5 kW per-phase off-grid limit and the dotted 4.5 kW shedding line (3.3 / 2.8 kW until v48, 2026-10-25),
  the three live watts in the phase colours (`--red` / `--ph-y` yellow `#ffdf2e` since v55, was `--amber` / `--accent`), grid state + SOC in the
  footer; greys to 45 % when `phases.ts` is older than 30 s. Fed by `state.energy.phases` ←
  `shack/solar/phases` (`solar_phases_mqtt.py`, 5 s, direct from the logger — **no HA in the path**, per
  the "read devices directly" rule); the Vue keeps 200 samples client-side (3-s pushes, de-duplicated on
  `ts`). HA's Radio dashboard got the equivalent the same day as a native `history-graph` card
  ("Phase loads — R · Y · B", `sensor.inverter_load_l1/l2/l3_power`, 6 h) in the Solar · Grid · Battery
  section, right after the three grid gauges (backup `dashboard-193-radio-pre-phaseloads-20261019.json`).
- **Mains V dials (2026-11-07, Vue v49 + D1 16A Energy Monitor):** `mains_monitor_mqtt_in`
  (`shack/mains-monitor/state`) → `Parse Mains Monitor` → `energy/mains` → Energy Aggregator →
  `energy.mains`. Three dual-needle SVG dials. Since v50 the stabilised reading is highlighted (Manoj):
  it has a bold status-coloured needle and a big number, from `phases.grid_v` with `solar.grid_v` as fallback.
  Raw (`mains.v`) has a thin light needle and a small "raw NNN" line. The bands are at 0.9 opacity. A 10-min sparkline sits beneath
  (raw and stab histories kept client-side, de-duplicated on `ts`; zoomed to the data, stabilised bold). The tile greys when `mains.ts` is
  more than 60 s old and shows RAW SUPPLY LOST when `supply` is `"lost"`. The D1 template's height
  went from 7 to 10. HA Radio dashboard, same day: Raw R/Y/B gauges (`sensor.mains_monitor_raw_*`),
  the old gauges renamed "Stab R · L1" etc., and a 24 h raw-vs-stab `history-graph`. Backups:
  `dashboard-193-radio-pre/post-mainsvolt-20261107.json`. The flows revert tag is `pre-mainsvolt-20261107`.
  **WiFi RSSI (2026-11-19):** `sensor.mains_monitor_wifi_rssi` (`mains_rssi` in `ha_discovery_publish.py`), from the
  heartbeat on `shack/mains-monitor/status`, diagnostic, expires after 180 s. Only that config was published.
  **Raw kW graph (2026-11-11, v54):** under the sparkline, a 10-min `energy.mains.kw` graph per phase ("Raw kW · BESCOM"),
  scale min(0, lowest)…max(1, highest) kW with a brighter 0 line, because the meter's kW goes negative on export. Negative values
  read "N kW exp" on the header and dials. D1 height 10 → 12. Revert tag `pre-rawkw-20261111`.
  **Window pills (2026-11-15, v57 + D1):** 10 min (live buffer) | 24 h | 3 d | 1 wk | 1 mo | 3 mo for both graphs. Longer
  windows are a browser `fetch` of same-origin `/mains/history?minutes=N`, which three nodes on the All Power Strips tab
  (`mains_hist_http_in` → `mains_hist_http_req` → `mains_hist_http_resp`, since v58 the same day) relay to
  `http://192.168.1.164:8765/api/history` (power-management `load_monitor.py`). v57 fetched `:8765` straight from the
  browser; that worked in a Safari tab but the Shack Dock web app never sent the request. Lines are SVG paths: nulls bridged up to 10 min,
  volts under 150 break the line. `localStorage` `mvWin` is shared by `/ui` and `/shack`. D1 height 14 → 15.
  Revert tag `pre-mvwin-20261115`.
  The default dashboard **Utopia 2.0** (`193-utopia-2`, Power section) got the same Raw R/Y/B gauges ahead of its
  grid gauges, which are now named "Stab R · L1" etc. Backups: `dashboard-193-utopia-2-pre/post-mainsvolt-20261107.json`.
  **Same evening, both dashboards: the six gauges became three two-needle dials** (Manoj), using **Gauge Card Pro
  v2.5.0** (`benjamin-dcs/gauge-card-pro`, Apache-2.0). Each dial has `entity` = stabilised (white arrow) and
  `entity2` = raw (`inner.mode: on_main`, blue bar). The stabilised number sits inside the arc, big and in the status
  colour. Under the dial are "R · L1" (in the phase colour: R `#ff7b72`, Y `#ffdf2e` (was `#e3c93a` until 2026-11-13),
  B `#58a6ff`) and then "raw NNN V" in blue, amber from 255 V and red from 265 V. Manoj tried
  both readings under the dial and preferred this. The `shapes` overrides make both needles big enough to read. Backups:
  `dashboard-193-{utopia-2,radio}-pre-gaugecardpro-20261107.json`.
  The whole row dims when the payload `ts` is >5 min stale (publisher
  dead or logger unreachable); the retained message means the last
  reading survives Node-RED restarts.
- **House-loads row — all 4 across one row**: relay ON (green) / OFF
  (red) with the watts and today's kWh stacked as **two short lines**
  (`1234W` / `12.5kWh`), "offline" + dimmed on LWT Offline or >5 min
  without a SENSOR (TelePeriod is 60 s). Two lines, not one joined
  string, because a quarter-row tile is only ~61 px inside its padding —
  `123 W · 0.25 kWh` clips there at any readable size.
  **Each tile is also the switch** (operator request, same day —
  initially display-only): click → `confirm()` → `POST
  /power/house-toggle {dev}` → `House Toggle HTTP` fn (validates dev
  against the house allow-list, 400 otherwise) → the existing dynamic
  `MQTT Publish` node → `cmnd/<dev>/POWER TOGGLE`. No optimistic flip —
  the device's `stat/<dev>/POWER` echo repaints the tile within ~1 s
  (D1 immediately via the aggregator emit; Vue on the 3-s tick). Note
  HA's load-shedding automations still own these relays and may
  override a manual toggle on their next SOC-threshold rule.
- Plumbing: `solar_inv_mqtt_in`→`solar_inv_parse_fn` and the 4 wildcard
  mqtt-ins→`house_parse_fn` all feed the existing **Energy Aggregator**
  (`ctx.solar` set whole; `ctx.house[dev]` merged per key). The Vue side
  rides the existing `vue_pwr_builder_01` 3-s tick (`energy.solar` /
  `energy.house`); D1 renders in the same `16A Energy Monitor` template.
  Wildcard subs overlap the per-device 16A/powerstrip subs harmlessly
  (broker fans out; `house_parse_fn` filters to the 4 house topics).

**Sizing rule for these tiles — don't hand-tune the font, check the
width.** The Vue masonry uses `column-width: 320px`, so a card is
~330 px wide *whatever the screen*: a half-row tile has ~145 px inside
its padding, a quarter-row tile only ~61 px. Both dashboards size the
tile sub-lines in **container-query units** (`cqw` against the tile,
which sets `container-type: inline-size`) so text fills its own tile
rather than guessing from `vw`, and every such rule carries a plain-px
first declaration as the no-`cqw` fallback. Labels are `nowrap` +
`clamp(10px,12cqw,14px)` so `DRYER KIT` can't wrap and knock one tile
out of alignment. **In the D1 template every rule is scoped to
`.en-card`** — `ui_template` CSS is injected page-wide, so an unscoped
`.gh-box` rule would have applied `container-type` to every card on the
dashboard. Layout changes here were verified by rendering the tiles in
a throwaway browser harness at 330/380/430 px and asserting
`scrollWidth <= clientWidth` — three earlier passes (v25→v28) each
"fixed" the font and missed that the tile width was the real limit.

### FlexRadio
- **The `flexradio-radio` config node is `manual`, `192.168.1.148:4992`, since 2026-11-22. Don't switch it back to `automatic` or `nickname`.** Both of those modes connect to the first discovery announcement and never listen again. After the 2026-11-17 power cut the radio announced a self-assigned `169.254.98.161` before the router served DHCP, and the node retried that dead address for 4.8 days. The FlexRadio tab and the lightning TX Inhibit share this node. See SHACK_CHANGELOG 2026-11-22.
- All slice state in `flexState` flow context
- Split mode coloring (fixed 2026-05-15): both slices report `tx:1` in split mode (RX has `active:1`, actual TX has `active:0`). `Flex State Aggregator` (`de6b988cbc7182ca`) now pre-computes a per-slice `isTx` boolean — counts `tx==1 && in_use==1` slices; if more than one (split), picks the one with `active==0` as the true TX; else the single `tx==1` slice. Both `ng-class` expressions in `FlexRadio Panel` (`bf129ed26ea2ca5f`) consume `isTx` instead of the old `tx==1 && active==1` rule.
- **TX-armed vs actively transmitting (fixed 2026-05-26 during Vue migration):** `slice.isTx` only tells you *which* slice is TX-armed (the slot that would transmit if keyed). It does **not** mean the radio is currently transmitting — that's `flexState.txstate` (`"READY"` while RX, anything else while keyed). The D1 `FlexRadio Panel` happens to render correctly via context cues, but anywhere you need a clean "is the radio transmitting right now?" boolean, use **`txstate !== 'READY'`**. Vue `/shack` FlexCard header uses this; the slice table's per-row `RX`/`TX` chip is now `sliceIsActiveTx(sl) = isTransmitting && sl.isTx` so it only shows `TX` (red) when the radio is genuinely keyed AND it's the TX-armed slice.
- `clientHandleMap` built from discovery message (`gui_client_handles` + `gui_client_stations`)

### SPE Amplifier
- 250ms poll cycle, 76-byte fixed frame, checksum + wraparound validation
- **Power-on path** (as of 2026-05-15): dashboard's `ON_SPE` button sends `power_on` over the WebSocket like every other button. The `spe-remote` Python server on the Pi handles it internally — toggles DTR/RTS on the open serial port via ioctl (`spe/power_control.py` `_power_on_sync()`), which works even with the amp's CPU unpowered because the FTDI hardware lines are controlled at the host end. Earlier design had a Node-RED `exec` node calling `python3 ~/power_spe_on.py` as a side path; removed because it duplicated the same DTR sequence at a layer above. `power_spe_on.py` stays on the Pi as a standalone fallback if `spe-remote.service` is down.
- CSV logging enabled
- **Band sweep is self-managing since 2026-09-02** (spe-remote `a1c1252` → `ddfc449` → `25f6c3e`, TODO #44): the orchestrator auto-switches the amp to STBY at sweep/single start (restoring OPERATE at the end iff it was on — every exit path incl. ABORT); **the radio rules the band** — the sweep runs on the band derived from the Flex slice freq, overriding a mismatched menu pick with a note (the pick is only trusted when the radio's band can't be read; a first-cut mismatch-FAIL lasted about an hour before the operator corrected the intent); and **the tune runs in CW** (slice switched before tuning, restored after — DIGU/DIGL's TX offset pushed band-edge tune carriers out of band, where the Flex refuses to key). New phases `BAND_CHECKED`/`STBY_SET`/`MODE_SET`/`OPER_RESTORED` pass through `ws_format_state`'s tune_event path untouched. Both dashboards' band pickers **auto-follow the radio** via the amp's `band` field (Vue `autoSelectBand` in SPECard, D1 `window.ghSweepAutoBand` called from the `d.band` paint) — don't reintroduce "amp must be in STBY" or "pick the right band" wording, the server handles both.
- **A tune is checked and retried since 2026-12-23** (spe-remote `4749f1d`, released in **v3.4.0** with the band check, input check and OPERATE hand-back; on air 2026-12-23 18:43 IST: 40m 8/8, every step ATU SWR 1.00, 7.188 done in 2 s, the retry and `SUBBAND_FAILED` ran on air at 18:45 on 60m and 10m; a wait past 10 s has not). Four 40m sweeps that evening stopped at 7.188 MHz because the old 10 s limit cut the carrier while the ATU was still searching. Manoj's rules: wait up to **30 s** for the TUNE LED to go off, pass only with **ATU SWR ≤ 1.5** (plus power present, no warning or error, read with the carrier still on), **3 tries** per frequency, then a sweep goes on to the next sub-band. It stops at once if the amp leaves STBY, the radio link or carrier-off fails, the amp sticks in TUNE, or no display frame comes for 3 s with the carrier on. New non-terminal phases `TUNE_CHECKED` / `TUNE_FAILED` / `TUNE_RETRY` / `SUBBAND_FAILED`; a failed run sends one `FAIL`, last, after the VFO and OPERATE are restored. Both dashboards treat `FAIL` as the end and disable Stop, so never send it between tries. Nothing changed in this repo's flows or Vue.
- **Amp not following the radio's band → power-cycle the amp** (2026-12-23). The amp gets its band from the Flex over the Flex's USB CAT cable `FLEXtoSPE` (`usb_cable A50285BI`, type cat, source `tx_slice`, 9600 8N1), amp input 1, CAT = FLEX on its display. Normally it follows within ~15 s with no TX. That day it stopped some time between 08:57 and 18:44: it changed band only on a carrier and usually fell back to 40m ~16 s later, while the Flex still listed the cable as enabled and plugged in. An amp power cycle cured it; the trigger is unknown. Sign: both sweep pickers show the wrong band (they copy the band the amp reports) and `BAND_CHECKED` says "overriding the requested …". The sweep itself follows the radio, so with this fault it keys a band the amp isn't on (10m that evening: `SWR ANTENNA`); spe-remote `ef4fbd6` adds a band check (nothing keyed unless the amp reports the radio's band; `sweep.band_check`, on by default), on the Pi since 2026-12-23 19:02 IST. **Same message, other cause: the amp is on input 2** (it then follows the RGO ONE, not the Flex), so check the input before power-cycling. The band check can't see that when both radios are on one band; spe-remote `f6f98f7` adds an input check that learns the Flex's input from the amp's display (`CAT FLEX`, no setting), on the Pi since 2026-12-23 19:23 IST. The amp also changes input by itself on the other radio's PTT (seen 2026-12-24 with the RGO ONE), so don't transmit on the RGO ONE during a sweep: the sweep stops. Don't sweep until the amp follows.
- **Sweep band plan: India (VU) since 2026-12-16** (spe-remote **v3.3.0**): noderedpi4's `~/spe-remote/config.yaml` has `sweep.region: vu`, so an 80m sweep is 10 sub-bands (3.510–3.690 MHz) and 40m is 8 (7.013–7.188); 160m (1800–2000) and 6m (50–54 MHz) sweep in full. Verified on air the same morning (40m 8/8, 80m 10/10). The plans (`r1`/`r2`/`r3`/`vu`) are tuning ranges for quicker tuning, **not allocations** (Manoj); `./configure.sh` / `install-service.sh --update` asks for one, and `sweep.limits_khz` overrides per band. The plan trims only the sweep: the band check and a single TUNE still use the full edges. The `sweep:` block is a local edit of a tracked file like `tcp:` (update with `git stash && git pull --ff-only && git stash pop`); a change needs `sudo systemctl restart spe-remote`.
- **Output-power bar — auto-ranging ladder** (Vue `/shack` SPECard, 2026-05-26). Replaces the older L/M/H-driven fixed `pwrMax` (500/1000/1500 W) the `ws_format_state` function still emits for D1 compat. The Vue card now ignores `state.pwrMax` and instead computes `pwrBandMax` locally by picking the smallest rung from `PWR_LADDER = [5, 10, 25, 50, 100, 250, 500, 1000, 1500, 2000, 5000]` that contains the current `state.pwr` reading. So a 3 W tune fills ~60 % of a 5 W bar; 700 W fills 70 % of a 1 k W bar; full output sits on the 1.5 k W rung. Scale label renders as `/ 5 W` … `/ 1.5k W` … `/ 5k W`. The amp's L/M/H setting is still surfaced as the `PWR LVL` tile (amber for Middle, red for Maximum) — just no longer drives the bar's full-scale value. Matches legacy `/ui` SPE Panel auto-scale but adds finer low-end rungs (5/10/25/50) so tune carriers are actually readable. Don't reintroduce the L/M/H ↔ pwrMax coupling — operator explicitly clarified that "auto-scale" means detected-power-driven ranging, not amp-cap-driven scaling.
- **Front-panel TUNE-LED indicator** (both dashboards, 2026-06-19). The amp's TUNE LED state is **not in the 76-byte CSV status frame** — it's decoded in `spe-remote` from the **RCU LCD frame** (`serial_handler.py:639`, `(payload[4] & 0x40) == 0`; CLEAR = LED on) and stamped onto every state broadcast as `tune_active` (RCU mode is auto-enabled at connect + kept alive by `_rcu_tick_loop`, so it updates live). Node-RED `ws_format_state` re-emits it as `tune: !!d.tune_active` in the flat panel payload that feeds **both** UIs (D1 `ws_panel_node` directly; Vue via `vue_spe_bridge_01` → `Object.assign`). The **Tune button's fill colour toggles** to mirror the LED (not a glow-only — the first cut left the button permanently amber and only toggled a box-shadow, which read as "no indication"). D1 `#spew-tune-btn`: neutral `gh-btn` when off → `background:var(--gh-amber)` + dark text + glow + `●` when `d.tune`; reset to neutral in the `!d.usb` wipe (heartbeat-down msgs don't carry `tune`, so the explicit reset prevents a stuck LED). Vue: `state.tune` swaps the button class `btn--blue` (off) ↔ `btn--amber` + glow + `●` (on), plus a `⚡ TUNE` chip in the collapsed header. **`tune_active` is only meaningful while RCU is running** — a CSV-only feed leaves it `false`. If the LED never lights, check the gateway is in RCU mode (it is by default).
- **Power meter — RAW / AVG / PEAK** (both dashboards, 2026-06-27). `spe-remote`'s `serial_handler.py` derives two `p_out` companions in `_consume_csv_frame`: `p_out_avg` (EMA, α=0.15, ~1 s settle at the 25 Hz TX poll) and `p_out_peak` (peak-hold — pins the highest sample 2.5 s then decays toward the live reading at a constant 600 W/s; **both reset across an op/tx transition** so a fresh TX isn't dragged by the prior idle reading). `protocol.py` carries them on `AmplifierState` (server commit `f5537ec` on `spe-remote` main). `ws_format_state` re-emits them as `pwr_avg` / `pwr_peak`, **null when the server field is absent** (not 0 — so a pre-feature gateway is distinguishable from a genuine 0 W, and the AVG/PEAK pills hide rather than show a dead button). That one flat payload feeds **both** UIs (D1 `ws_panel_node` directly; Vue via `vue_spe_bridge_01`). A pill toggle by the Output Power bar selects the source; the mode persists in `localStorage` key `speMeterMode` — **shared across `/ui` and `/shack`** (same origin), so switching mode on one dashboard switches both. D1 (`ws_panel_node`): `speRenderPwr()` picks raw/avg/peak with fallback-to-raw, caches the last payload (`speLastD`) so a pill click re-renders without a new message, and `window.speSetMode()` is the global the inline `onclick`s call. Vue: `pwrDisplay` computed is the single source every meter element reads from (bar, %, collapsed-header number); `pwrHasAvg`/`pwrHasPeak` gate the pills; build stamp → `v15`, `index.html` cache-buster → `?v=15`. **`p_out_peak` is a *sampled* peak (25 Hz poll → ~40 ms blind spots), not true envelope PEP** — said so in the field doc-comment, README, and pill tooltip. **Decay-math note:** landed from a contributed package (adersh fork) whose peak decay compounded the elapsed `decay_s` every frame — an accelerating, sample-rate-dependent fall (1500→0 in ~0.46 s) instead of the documented 600 W/s; the version here uses a per-frame `dt`-scaled decrement (verified 2.50 s for 1500→0, frame-rate independent). If that package is ever re-imported, re-apply the fix. See SHACK_CHANGELOG 2026-06-27 + spe-remote handover item 1.

### Fleet Monitor

The flow tab, the D1 group and panel title, and the Vue card are called **Fleet Monitor** since 2026-12-03
(were "RPi Fleet Monitor" / "RPi Fleet"). Only labels changed: topics stay `rpi/<host>/…`, the CARDS key
stays `rpi`, and the internal node names (`RPi State Aggregator`, `RPi Fleet Panel`, …) are unchanged.

**`monitor.sh` measurement (since 2026-12-03, all five hosts that run it: noderedpi4, gpsntp,
openwebrxplus, meridianpi5, ubersdr):**
- **CPU %** = how busy the whole box is, counted like btop: 100 × (1 − (idle + iowait) / total) from
  `/proc/stat`, averaged since the previous minute's run. The last reading is kept in
  `/dev/shm/monitor_cpu.<uid>` (tmpfs, no SD writes); first run after a boot uses a 1-s sample. It was
  the `us` field of one `top -bn1` frame before: user time only (40 % on the UberSDR box while btop
  showed 64 %). `monitor_redpitaya.sh` already used a `/proc/stat` delta (1 s).
- **Temp** = the `x86_pkg_temp` thermal zone when there is one (x86 boxes), else zone0 (the Pi's
  cpu-thermal). Zone0 on the UberSDR box is an ACPI sensor reading ~17 °C.
- Each host keeps its previous copy as `~/monitor.sh.bak-20261203`.

> **Full per-Pi onboarding runbook** with verification + troubleshooting:
> see [`DEPLOY_PI.md`](DEPLOY_PI.md). The notes below are quick-reference.

Per-Pi setup splits into **two independent components** — one for control,
one for telemetry. Both check into this repo (root level).

- **Telemetry topics** (published by `monitor.sh`):
  `rpi/<hostname>/{cpu,temp,mem,disk,uptime,ip,status}`
- **Alerts** (in Node-RED flow): CPU >90%, Temp >75°C, Mem >90%, Disk >90%

#### 1. HTTP control agent — `rpi_agent.py`

Listens on `:7799` for `POST /reboot` and `POST /shutdown`. Pure stdlib;
no telemetry, no MQTT. Runs as systemd service.

```bash
# On the new Pi:
sudo cp rpi_agent.py /home/vu2cpl/
sudo cp rpi-agent.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now rpi-agent
# Sudoers (one-time): allow vu2cpl to reboot/shutdown without password
echo 'vu2cpl ALL=(ALL) NOPASSWD: /sbin/reboot, /sbin/shutdown' | \
  sudo tee /etc/sudoers.d/rpi-agent
sudo chmod 440 /etc/sudoers.d/rpi-agent
```

Then add the host to `httpDevices` in the "Route CMD: HTTP or MQTT"
node (`a0695975fec84e2c`).

#### 2. Telemetry publisher — `monitor.sh`

Reads CPU / mem / temp / disk / uptime / IP and `mosquitto_pub`s each as
a separate topic. Cron-driven, every minute, from the user's crontab.

```bash
# On the new Pi:
sudo cp monitor.sh /home/vu2cpl/
sudo chmod +x /home/vu2cpl/monitor.sh
# Confirm mosquitto-clients is installed for mosquitto_pub:
sudo apt install -y mosquitto-clients
# Append to user crontab (`crontab -e` as vu2cpl):
* * * * *  /home/vu2cpl/monitor.sh
```

#### Home Assistant Pi (special case)

HA Pi (`HassPi`) uses neither script. HA-side automation publishes the
same `rpi/HassPi/*` topics directly via HA's `mqtt.publish` service every
30 s. No Node-RED flow changes needed for HA Pi onboarding.

#### Chrony / GPS Time Server card (gpsntp.local)

Single `ui_template` widget showing live status of `gpsntp.local` —
the stratum-1 GPS-disciplined NTP server. Replaces an earlier
seven-widget version on a dedicated `GPS NTP` flow tab (now an
empty orphan, scheduled for deletion).

**Placement:**
- **Flow tab** (editor view): `GPS NTP (card)` (id `4590ed80de4873b1`)
  contains just `mqtt in shack/gpsntp/chrony` (id `a278b2a1`) +
  `Chrony status card` ui_template (id `38e130c3`).
- **Dashboard tab** (browser view at `/ui`): `Shack Monitoring tools`
  (id `bcce4e07ac31b882`) → group `Network Monitor`
  (id `f10110e00bae2689`, width 6).

| Item | Detail |
|------|--------|
| Topic | `shack/gpsntp/chrony` (retained, JSON, every minute) |
| Broker | `192.168.1.169:1883` — reuses existing `mqttbroker.shack` config node, **do not duplicate** |
| Publisher | `/usr/local/bin/gpsntp-mqtt-publish.sh` on `gpsntp.local` (cron-driven; Pi-side, not in this repo) |
| Source of truth | [`vu2cpl/pi-gps-ntp-server`](https://github.com/vu2cpl/pi-gps-ntp-server) repo, `dashboard/` folder |

**Payload shape** (chrony tracking + GPS fix):

```json
{
  "host": "gpsntp", "ts": 1747032600, "ref_id": "50505300", "ref_name": "PPS",
  "stratum": 1, "system_time_offset_s": -3.5e-08, "last_offset_s": 1.52e-07,
  "rms_offset_s": 2.1e-07, "freq_ppm": 0.142, "skew_ppm": 0.009,
  "root_delay_s": 0.0, "root_dispersion_s": 1.8e-05, "leap": "Normal",
  "fix_mode": 3, "sat_used": 9, "sat_seen": 12
}
```

**Architecture note:** one `mqtt in` → one `ui_template`, no function
node in between. All formatting + threshold logic lives in the
template's `<script>`. As of 2026-05-12 the template uses **vanilla
JS DOM updates** (`getElementById` + `classList`, driven by
`scope.$watch('msg', …)`) — no AngularJS interpolation bindings —
to match the convention used by other custom widgets in this
dashboard. CSS is namespaced under `.gpsntp-card` so it doesn't
bleed into other widgets. The palette uses CSS custom properties
inside `.gpsntp-card` (GitHub-dark: `--bg #0d1117`, `--card #161b22`,
`--border #30363d`, `--green #3fb950`, `--amber #e3b341`,
`--red #f85149`). Hosting `ui_group` runs with `disp: false` (the
template carries its own title) and `width: 10`. UTC-only clock in
the footer (ham-radio convention — never `toLocaleString()`).

**Attention thresholds** (the value text renders amber `#e3b341`
when crossed; status chips also shift their LED + outline colour):
- `|system_time_offset_s|` > 1 ms
- `rms_offset_s` > 1 ms
- `root_dispersion_s` > 5 ms
- `|skew_ppm|` > 1
- `ref_name` ≠ PPS / PPS2
- `fix_mode` ≠ 3

**Updating the widget:** preferred path is in-place edit — open the
existing Chrony status card `ui_template` node, replace the format
box with `dashboard/chrony-card-template.html` from
`pi-gps-ntp-server`, Done → Deploy. Doesn't disturb group / position.
Re-importing the flow is only for replacing the broker / mqtt-in
nodes too — use Import → "Copy" (not Replace) to avoid resetting
position.

**Gotcha:** the core MQTT input node's type string is `"mqtt in"`
(with a space), not `"mqtt-in"`. Only the broker config node uses
the hyphen (`mqtt-broker`). Hand-built flows that get this wrong are
rejected on import as "unknown types".

### Internet and network monitor (`b05f8c028b368ae9`)

Pings a small set of local + internet hosts every ~10s via 5 `ping`
nodes, each wired to its own "stamp X" function that writes into
`flow.net_state.pings[key]`. **Device label, display address, and
LAN latency threshold (`maxMs`) are owned by the stamp function, not
duplicated in either dashboard** (fixed 2026-07-31 — previously these
were hardcoded separately in the D1 `Network Monitor Panel` template
*and* the Vue `NetworkCard`, so one device change meant three edits
across two languages). Both dashboards now render whatever's in
`pings`; the only thing each still needs locally is an `ORDER` array
of keys (display order + which keys to show) — D1's lives in the
panel's own `<script>`, Vue's in `NetworkCard`
(`uibuilder/shack/src/index.js`, `// FORK:`-marked).

**To add or change a monitored device:** add/edit a `ping` node with
the target host, add/edit its matching `stamp X` function (label,
addr, maxMs), then add the key to `ORDER` in both dashboards if it's
a new device — see the "Please Read!!" comment node on this tab.

| key | label | host | maxMs |
|-----|-------|------|-------|
| `Internet`  | Internet   | www.google.com | 100 |
| `Flex`      | FlexRadio  | 192.168.1.148  | 5 |
| `OpenwebRX` | Pi 3B+     | 192.168.1.142  | 5 |
| `RBN_PC`    | RBN PC/PI  | 192.168.1.164  | 5 |
| `RBN_SDR`   | RBN SDR    | rp-f02054.local | 5 |
| `UBERSDR`   | Ubersdr    | 192.168.1.109  | 5 |

The `OpenwebRX` key's tile is now labelled **Pi 3B+** (2026-10-02).
It pinged `192.168.1.158` (`gpsntp`) under an "OpenwebRX+" label until
that day, and was repointed to `192.168.1.142`, the Raspberry Pi 3B+
still named `openwebrxplus`. That Pi no longer runs OpenWebRX+: the
service is disabled, and **OpenWebRX+ runs on `.109`** as the
`openwebrx` container (`slechev/openwebrxplus-softmbe`, compose in the
`ubersdr-box` repo). On operator instruction the 3B+ was then
stripped back to an idle test box. 2026-10-02: an idle
`meridian.service` (no SDR attached) and the nginx `openwebrx` site
were removed, and nginx disabled. 2026-10-03: the site's `:6081`
upstream was **varnish** (a cache in front of the disabled OpenWebRX),
and it was removed together with `varnishncsa`, `codecserver` and the
`sdrplay` API service. **OpenWebRX itself was then purged** with its
190 now-unused dependencies (WSJT-X, JS8Call, direwolf, dump1090/978,
ImageMagick, Qt5 …) and its system user. Last went the rest of the
SDR stack: 43 packages (SoapySDR + modules, rtl-sdr, UHD, LimeSuite,
bladeRF …, two of them unheld first) and ~1,800 hand-built files under
`/usr/local` + `/opt/sdrplay_api` (SDRplay API 3.15, Perseus,
libmirisdr, airspyhf, M17/Blaze, codec2, extra decoders). Standard
`/usr/local` directories were recreated afterwards. Archives on the box:
`~vu2cpl/meridian-nginx-removed-20261002.tar.gz`,
`openwebrx-removed-20261003.tar.gz` (`/etc` + `/var/lib/openwebrx`),
`sdrplay.service.removed-20261003`, `sdr-local-removed-20261003.tar.gz`. It now runs only the fleet agent
(`rpi_agent` on :7799) and `monitor.sh`. The tile was relabelled rather than re-keyed:
the label lives in the stamp, but the key `OpenwebRX` is also in both
dashboards' `ORDER` arrays, so renaming it would mean editing both
plus a Vue build bump.

`RBN_PC` was "Mac RBN", pinging a Mac (`192.168.1.245`) that's no
longer active — repointed 2026-07-31 to the Pi running `meridian`
(`192.168.1.164`). `RBN_SDR` has moved twice: `192.168.1.241` → `.235`
on 2026-08-21, then **back to `.241` on 2026-08-25** (operator-
confirmed) — the tile watches the Red Pitaya skimmer `rp-f02054`, the
SDR feeding the RBN chain. `.235` is the **Web-888 receiver**
(operator-confirmed 2026-08-22); it stays on the RPi fleet
(`rpi/web-888/*`) but no longer has a ping tile.
**Both hops needed two edits — the `ping` node's host AND the matching
`stamp RBN_SDR` function's `addr`.** The stamp owns the *displayed*
address, so changing only the ping node leaves both dashboards showing
the old IP while silently pinging the new one; that is exactly what
happened on 08-25 until the stamp caught up. **Caveat: `.241` is a DHCP
lease** — if it drifts, the tile reds out and the shown addr goes
stale. A static reservation (or pointing the ping node at
`rp-f02054.local`) would be sturdier.

**2026-09-24 — the predicted drift happened, and the tile now uses the
mDNS name.** Both the ping node's `host` and the `stamp RBN_SDR`
function's `addr` are `rp-f02054.local` instead of `192.168.1.241`, so a
future lease change can't red the tile out or stale the displayed
address. Verified the Node-RED Pi can resolve it: `getent hosts
rp-f02054.local` → `192.168.1.100` (avahi-daemon active; note
`avahi-resolve` is NOT installed on `noderedpi4`, use `getent`).

**Root cause — both Zynq boards share one dhcpcd fallback address
(confirmed on the boards, RESOLVED by reboot 2026-09-25 ~00:45 IST).**
The UDM Pro Max logged *"Multiple devices are using the same
192.168.1.100 IP address"* (12:59:59 UTC = 18:30 IST on 2026-09-24).
`.241` and `.235` were both answering nothing, not even ARP; flushing the
ARP cache and re-probing `.100` six times showed the replying MAC
**alternating** between `00:26:32:f0:20:54` (Red Pitaya) and
`64:69:73:74:72:6f` (Web-888), and `tcpdump` showed the UDM
(`1c:6a:1b:17:42:e2`) re-ARPing `.100` without settling.

Logged into both, `/etc/dhcpcd.conf` is **byte-identical** and contains:

```
noarp
profile static_eth0
static ip_address=192.168.1.100/24
static routers=192.168.1.1
interface eth0
fallback static_eth0
```

So whenever DHCP doesn't answer at boot, **both** boards fall back to
`192.168.1.100`, and `noarp` switches off dhcpcd's ARP probe/defend, so
neither ever notices the other and backs off. Both `/var/lib/dhcpcd/`
dirs were empty — neither held a lease — and `ip addr` showed
`192.168.1.100/24` on each. The trigger was almost certainly the
2026-09-24 18:12 IST mains loss: the boards booted before the network
answered DHCP. `/etc/network/interfaces` is empty on both; dhcpcd owns eth0.

**Fix applied:** rebooted each board once, Red Pitaya first, with DHCP
now answering. Each came back with a real lease (`scope global dynamic`,
a fresh `eth0.lease`): Red Pitaya → `.241`, Web-888 → `.235`, i.e. the UDM
still held their old leases. Verified afterwards: `.100` answers nothing,
and 4 flushed-ARP probes of each address return one MAC every time. The
RBN_SDR target went from 50% loss (the conflict) to 0%.

The `"distro"` MAC (`64:69:73:74:72:6f` is ASCII "distro") is a hardwired
placeholder — the Web-888 reads no MAC from EEPROM — but it was **not** the
cause: the two MACs differ, so the boards got separate leases the moment
DHCP answered. It is hygiene only. (An earlier version of this note
claimed the 2026-08-21/25 `.241` → `.235` → `.241` tile moves were the two
boards "trading one lease"; that was wrong, and is retracted — those were
deliberate retargets of the tile between two different boards, as the
note above records.)

**Recurrence fixed 2026-09-25: each board now falls back to its own
address, and both are reserved in UniFi.**
1. **Distinct fallbacks — DONE 2026-09-25.** Line 41 of `/etc/dhcpcd.conf`
   (`profile static_eth0`) changed from `192.168.1.100/24` to
   `192.168.1.241/24` on the Red Pitaya and `192.168.1.235/24` on the
   Web-888, backups `dhcpcd.conf.bak-20260925`. Both were saved with
   `lbu commit -d` (both boards run Alpine diskless, so an uncommitted
   change vanishes at the next reboot), and the new line was confirmed inside each
   board's saved overlay on `mmcblk0p1`. dhcpcd reads this only at start,
   which is exactly when the fallback applies, so no restart was needed. A
   boot with no DHCP now leaves each board on its normal address. `noarp`
   is kept, which is safe once the fallbacks differ. The fallback path itself
   has **not** been exercised live, since that needs DHCP blocked during a boot.
   Line 51 is a second shared fallback, `192.168.1.101/24` for `mvl0`,
   left alone: that interface doesn't exist on either board.
2. **UniFi fixed reservations — DONE** by Manoj (confirmed 2026-09-25):
   `00:26:32:f0:20:54` → `.241`, `64:69:73:74:72:6f` → `.235`. DHCP can't
   hand those addresses to anything else, so a board sitting on its fallback
   can't collide.
3. (Hygiene) a real MAC for the Web-888: **deferred by Manoj 2026-09-25.** It's harmless with one Web-888 on the LAN. Revisit if a second board with the same image joins, since it would present the same MAC. Findings: the
   kernel's `64:69:73:74:72:6f` ("distro") comes neither from the device
   tree (no `*mac-address*` property) nor from the EEPROM. The 24c64 at
   I²C `0-0050` holds a u-boot env at `0x1800` (`fw_printenv` works,
   `/etc/fw_env.config`) whose `ethaddr=02:00:11:22:33:44` is itself a
   placeholder, alongside `hw_rev=Web-888.1`, `serial=26030080`. macb just
   uses whatever the boot loader programmed (`addr_assign_type` 0). The
   Web-888 boots from `boot.bin` alone, with no `uEnv.txt` or `devicetree.dtb`
   on the partition, so there's no editable boot config. Compare the Red
   Pitaya: its EEPROM `ethaddr=00:26:32:F0:20:54` *is* what the kernel uses.
   So editing the Web-888's EEPROM env would likely change nothing. The
   practical route is a Linux-side override in `/etc/dhcpcd.enter-hook`
   (dhcpcd 10.0.6's run-hooks sources it; none exists yet) on
   `reason=PREINIT`: link down, set a locally-administered MAC, link up.
   Changing the MAC changes the Web-888's IPv6 link-local (the access recipe
   below) and needs the UniFi reservation moved to the new MAC.

**`web-888.local` now survives reboots — FIXED 2026-09-25 with
`enable-dbus=no`, reboot-verified.** Until then avahi failed on every boot because of a readiness race with D-Bus, and
the dependency itself is declared correctly. `/etc/init.d/avahi-daemon` declares
`need dbus`, and OpenRC does start dbus first (dbus-daemon PID 1396 <
avahi 1453). But the Web-888's `/etc/init.d/dbus` runs `dbus-daemon
--nofork` with `command_background="yes"`, so OpenRC marks dbus "started"
before the daemon has bound `/var/run/dbus/system_bus_socket`. avahi
starts in the same second, gets `Failed to connect to socket …: No such
file or directory`, exits, and is never retried. `rc-service avahi-daemon
start` by hand works, which is why the name resolved before the 2026-09-25
reboot and not after it.
**Fix (operator-approved, applied 2026-09-25):** line 31 of
`/etc/avahi/avahi-daemon.conf` changed from the commented default
`#enable-dbus=yes` to `enable-dbus=no` (backup
`avahi-daemon.conf.bak-20260925` alongside), then `lbu commit -d`. Confirmed
the saved overlay `/media/mmcblk0p1/web-888.apkovl.tar.gz` contains the new
line. avahi doesn't need D-Bus to publish its own name. D-Bus only serves
on-board clients such as `avahi-browse`, and nothing here uses them.
**Reboot-verified:** after a cold reboot with no manual touch, avahi reached
`Server startup complete. Host name is web-888.local` in the same second
it used to die. All 3 services (SSH, SFTP-SSH, HTTP) were published, and
`noderedpi4` resolves `web-888.local` → `192.168.1.235`. That boot also logs
one `chroot.c: open() failed: No such file or directory` from avahi's
chroot helper. It is **boot-only and not caused by this change**: manual
restarts with both the old and the new config are clean. The likely cause
is a file avahi reads (probably `/etc/resolv.conf`, which dhcpcd rewrites
on lease) not existing yet that early. It's harmless, since the name and
services publish. The Red Pitaya (dbus 1.12 under `supervise-daemon`,
OpenRC 0.42) isn't readiness-aware either, and just happens to win the
race. Its avahi is fine today but not guaranteed; the same one-line fix
applies if it ever fails.
Web-888 log timestamps before chrony's first step read `Apr 8 2024` (no
RTC; the clock is stepped ~18 s into boot), so don't read those as an
old boot.

**Reaching the boards when IPv4 is broken** — this is how the reboot was
done. The Mac's `id_ed25519` is accepted as `root` on both. The Mac is on
VLAN 10, so it can't use link-local; jump via `noderedpi4`, which shares
the L2 segment, and address each board by its **MAC-derived IPv6
link-local**, which stays unique even while both share an IPv4:

```bash
# Red Pitaya fe80::226:32ff:fef0:2054   Web-888 fe80::6669:73ff:fe74:726f
A=fe80::226:32ff:fef0:2054
ssh -o ProxyCommand="ssh vu2cpl@192.168.1.169 nc -w 8 ${A}%%eth0 22" root@$A
```

Two gotchas: `-J`/ProxyJump **drops the `%eth0` zone** ("channel 0: open
failed"), so use ProxyCommand; and inside ProxyCommand the zone must be
written **`%%eth0`** — a bare `%e` is an ssh percent-token and fails with
`unknown key %e`. `.109` can't do this at all: IPv6 is disabled there
(`net.ipv6.conf.eno1.disable_ipv6=1`).
`UBERSDR` is a new tile added the same day, for
the ubersdr box also running `meridian` (`192.168.1.109`).

### Router (2026-12-25, tab `rtr_tab`)

`router-usage` on the Mac (vlan-setup `scripts/router-usage/`, launchd `com.vu2cpl.router-usage`, every 30 s, UniFi key
stays on the Mac) -> retained `shack/router/state` (about 30 KB: status, wan, hist, usage, hosts, events) -> `mqtt in`
`rtr_in` -> `rtr_keep` (`flow.router_state`) -> `GET /router/usage` (`?summary=1` = header only). `RouterCard` polls it every
10 s itself, no uibuilder feeder. All figures are computed in the Mac script; the tab only passes them on. `/shack` only.
Visitors (v71): `router-visitors` on .109 (ubersdr-box `visitors/`) -> retained `shack/router/listeners` every 15 s ->
`rtr_in2` -> `rtr_keep2` (`flow.router_listeners`) -> the `listeners` key of the same GET (null when older than 2 minutes).

### WAN Data (2026-11-07, on the Internet and network monitor tab)

WAN1 (3 TB, cycle 11th → 10th) and WAN2 (903 GB since 2026-11-22, Jio AirFiber's allowance; was 1 TB; cycle 26th → 25th) usage, download + upload. The publisher is
**not** on the Pi: the `wan-usage` launchd job on the Mac (`vu2cpl/vlan-setup` `scripts/wan-usage/`, hourly)
reads the UDM's hourly WAN history (v2 `aggregated-dashboard` `wan_activity`, into its own ledger since 2026-11-13;
the classic `stat/report/daily.site` went empty after the UDM's 2026-11-11 reboot) with the UniFi API key (which
stays on the Mac only), alerts through HA's Telegram, and publishes retained `shack/wan/wan1` and `shack/wan/wan2` (`{wan, ts, cycle_start, cycle_end,
days_elapsed, days_left, used_gb, down_gb, up_gb, today_gb, avg_gb_day, projected_gb, limit_gb, pct, left_gb,
budget_gb_day}`, decimal GB). When the gateway has no data it now publishes nothing (HA sensors expire after 2 h)
and sends a 🔴 Telegram, so a stale tile means "no data", never a false 0.

| Node | id | Notes |
|---|---|---|
| `mqtt in` shack/wan/+ (wan-usage) | `wan_mqtt_in` | retained; Tasmota MQTT Broker config |
| Aggregate WAN usage | `wan_agg` | keeps `flow.wan_state = {wans:{wan1,wan2}}`; drops other topics (the cleared first-version `shack/wan/usage`) |
| WAN Data Panel (`ui_template`) | `wan_panel` | group `wan_grp` "WAN Data", `/ui` tab Shack Monitoring tools, order 22, width 8 |
| Build WAN state for Vue | `wan_vue_bridge` | topic `wanusage` → `vue_lo_wan` → `Builders → Shack Vue` (15th feeder) |
| every 10 s → Vue (`inject`) | `wan_vue_tick` | topic `tick`, once after 5 s; `wan_vue_bridge` re-sends `flow.wan_state` on it, so a `/shack` page opened between the hourly publishes is filled within 10 s (`909631e`, same pattern as the DXCA feed) |

Staleness (no update for 2 h) is judged by the renderers from `ts`, not the function, because a dead publisher
sends nothing that would re-run it. Vue: `WanUsageCard`, `CARDS.wan`, after `NetworkCard`. **HA** reads the same topics
directly: 16 discovery entities (`ha_discovery_publish.py`, device "WAN Data"). They appear in the `193-radio`
dashboard's **Fleet** view: two gauges (green/yellow/red at 0/70/90 %) and a markdown summary per WAN in the
"WAN Data" section, and the 30-day history of % used in "WAN usage history" beside it.

**Fleet view layout (2026-11-07).** Four sections in two columns, so no tall section leaves gaps: left = RPi
Fleet (one markdown HTML table: host · CPU · temp · mem · disk, coloured `ha-icon`s, temp red ≥ 70°, "offline"
for a host whose `_cpu` is unavailable; replaced 7 glance cards), UberSDR, and a one-line "Home" heading that
navigates to `/193-utopia-2`; right = GPS NTP + Network; then WAN Data | WAN usage history. The view sets
`theme: shack-borderless-tables` (`/config/themes/shack-borderless-tables.yaml` on HassPi, via the Samba share):
it only sets `markdown-table-border-color: transparent` and the table padding, so the default dark colours
stay. Those `--markdown-table-*` variables are the only way to restyle a markdown table without card-mod
(not installed; inline `style` is stripped). Backup of the previous layout:
`~/Documents/Tech/vu2cpl-ha-backups/radio-dashboard-2026-11-07-pre-fleet-layout.json`.

### HA state bridges (2026-08-25, operator-approved)

Every subsystem the HA Radio dashboard mirrors gets its state from a
**read-only Node-RED → MQTT bridge**: a per-tab trio (inject tick →
function reading the tab's existing aggregated context → `mqtt out`,
retained, broker `f4785be9863eab08`) publishing JSON on
`shack/<subsystem>/state`. None of them changes flow behaviour; the
SPE one is the only stream tap (SPE keeps no context — its function
`spe_state_pub_01` hangs off `ws_format_state`'s output with a 5 s
internal throttle). HA consumes them via the retained MQTT-discovery
configs in `ha_discovery_publish.py` (113 configs total since 2026-11-07).

| Topic | Nodes | Tab | Source | Tick |
|---|---|---|---|---|
| `shack/lightning/state` | `light_state_{tick,fn,mqtt}_01` | Lightning | flow ctx (bypass/manual/om/threshold) | 10 s |
| `shack/flex/state` | `flex_state_{tick,fn,mqtt}_01` | FlexRadio | `flow.flexState` (trimmed: model/txstate/slices/PA) | 5 s |
| `shack/spe/state` | `spe_state_{pub,mqtt}_01` | SPE (WS) | `ws_format_state` output (whole flat panel payload), gated by the spe-remote heartbeat since 2026-11-17: `ws_format_hb` also feeds the function, which forwards frames only while the last heartbeat said the amp is replying (a replayed cached frame is dropped; nothing is published while the amp is off) | ≥5 s |
| `shack/lp700/state` | `lp700_state_{tick,fn,mqtt}_01` | LP-700-HID ws | `global.lpState` (avg/peak/swr/range) | 5 s |
| `shack/rotator/state` | `rot_state_{tick,fn,mqtt}_01` | Rotator | `flow.rotator_heading` + `flow.target_hdg` + `global.rotator_power` (since 2026-09-01; `null` until first known) + `flow.rotator_overlap` (since 2026-09-08; HA `binary_sensor.rotator_overlap` landed the same evening) | 5 s |
| `shack/dxcc/state` | `dxcc_state_{tick,fn,mqtt}_01` | DXCC Tracker | **Retired for HA 2026-11-07** (tab disabled since 2026-08-27). Was `workedStats` + last-5 `alertList` + `clusterStatus` | 30 s |
| `shack/dxca/spots/status`, `…/status/VU2CPL` | — (published by **DXCA** itself, not Node-RED) | — | DXCA ≥ v2.24.1, MQTT destination `shack` (`svc`) with **Status** ticked: cluster nodes online/total; DXCC + slot totals, award counts, QSO count, last 5 alerts. HA's DXCC Tracker device reads these (`expire_after: 180`) | 60 s |
| `shack/rbn/state` | `rbn_state_{tick,fn,mqtt}_01` | RBN Skimmer | `flow.rbn_dash` (**file scope**, arrays trimmed to 5); `skimmers` only, so per-skimmer `skewDate`/`skewAge` ride along but `skewTable` doesn't | 10 s |

HA sensors carry `expire_after` ≈ 3× the tick, so a dead bridge (or
stopped Node-RED) reads *unavailable* in HA rather than stale.

### UberSDR

**Who-is-listening table + humans-only LISTENERS (2026-09-09).** The
`ubersdr/metrics/sessions` payload carries per-session `client_ip`,
`reverse_dns`, geo, `frequency`, `mode`, `created_at` and a
`user_session_id` pairing a user's audio + waterfall sessions.
`ubersdr_agg` merges non-internal sessions per user into a `who` array
(`{ip, rdns, cc, country, city, region, freq, mode, wf, since, daily}`,
sorted by freq) rendered as a "Who's listening" table on both
dashboards (D1 pane in `UberSDR Panel`; Vue `UberSdrCard`, build v36).
**`listeners` counts human users only**: UberSDR's own docker-network
service clients (cwskimmer, hfdl, lightning, … on 172.16/12, ~24 of
them) report `is_internal:false` and used to inflate the tile to ~26
when 1–2 were real — they're now a separate `services` count via an
IP-range `isDocker()` check. LAN humans (192.168.x, `ip_bypass`) still
count as listeners, deliberately. `countries`/`listenersByBand` count
per user across all humans (byBand was waterfall-sessions-only
before). The Telegram back-online alert and HA's
`sensor.ubersdr_listeners` (`ha_discovery_publish.py`, now
`non_bypassed_users`) follow the human count — the HA field excludes
LAN listeners, the dashboards include them.

**Host load/temp tile (2026-09-09).** New mqtt-in `ubersdr_mqtt_sysload`
(`ubersdr/metrics/system_load`, ~25 s cadence) → `ubersdr_agg` caches
`usdr_sysload` and emits `host:{cores,load1,load5,load15,tempC,tempThr}`
(null when >5 min stale). Renders as a 6th tile on the D1 panel (temp
headline coloured green <65 / amber <75 / red ≥75 °C, load bar =
load1/cores) and a 4th second-row tile on the Vue card. (Until
2026-12-03 this was the box's only shack monitoring; it is now also in
the Fleet Monitor as `ubersdr`, see below.)

**Host CPU tile (2026-12-03, Vue v67).** The tile in the first slot of
the second row was "SDR CPU": the sum of every session's
`thread_cpu_pct`, a one-core-is-100 % figure for UberSDR's session
threads only (~105 % while btop showed the 16-core box ~40 % busy, so it
sat red). It is now **Host CPU**: the whole box, btop-style, from
`rpi/ubersdr/cpu` (published every minute by `monitor.sh` on .109) via
the new mqtt-in `ubersdr_mqtt_hostcpu` → `ubersdr_agg` (flow ctx
`usdr_hostcpu`) → `cpuPct`, `null` after 3 min without a reading (grey
"—" on both dashboards). Same slot, same 60 / 85 % colours. The
session-thread sum is no longer computed; the payload still carries
`thread_cpu_norm_pct` (the same work as a share of the box, ~7 %) if it
is ever wanted.

**FT8/FT4 decode stream (2026-09-09).** `ubersdr_ft8_mqtt_in`
(`ubersdr/metrics/digital_modes/#`, so FT4/WSPR ride along) →
`ubersdr_ft8_parse_fn` keeps `flow.ft8_decodes` (memory ring, cap 300)
and pokes `Aggregate UberSDR`; the aggregator emits
`ft8:{decodes: last 30, h1, h1capped}` in its flat payload. Rendered as
a collapsible on both dashboards — D1 a native `<details>` (closed by
default; only the tbody repaints, so the open state survives) with
UTC/Band/Mode/Call/Country/SNR/Message; Vue a chevron-toggled table
trimmed to UTC/Band/Mode/Call/SNR (message+country in the row tooltip).
**These live on the UberSDR tab, not the RBN tab** — it's UberSDR's own
decoder output, unrelated to the CW/RTTY telnet skimmer feed. Nothing
is written into `rbn_dash`, so no HA-bridge impact.

**Band noise & voice collapsible (2026-09-16, operator request).** The
per-band Noise/Voice/D-M table got the FT8-decodes treatment on both
dashboards, closed by default: D1 a native `<details>` whose summary
shows "`N` active" (bands with `voice > 0`, green when any — only the
tbody + summary span repaint, so the open state survives), Vue a
chevron toggle (`bandsOpen` ref) with the same `voiceActive` hint. Vue
build `v42` — which also resynced the on-screen build stamp: it had
been stuck at `v38` while the `index.html` cache-buster moved to
`?v=41` across the OpenWebRX sessions (the stamp and buster must move
together, per the Vue-card conventions above).

**Telegram offline/back alert (2026-07-31).** `ubersdr_agg` already
computed an `online` flag (`now - sess.ts < 60000`, re-evaluated every
10s via `ubersdr_replay`) for the dashboard cards — 3 new nodes on
`ubersdr_tab` now watch that flag for transitions and alert the shack
Telegram bot:

| ID | Name | Role |
|----|------|------|
| `ubersdr_tg_xition` | Online Transition → Telegram | Compares `msg.payload.online` to the last-seen value (tab-local `context`); first sample after a Node-RED restart is suppressed (mirrors `as3935_health_xition`). Reads `TELEGRAM_TOKEN`/`TELEGRAM_CHAT_ID` directly via `env.get()` — no Credentials node needed since env vars aren't flow-scoped. |
| `ubersdr_tg_http` | UberSDR → Telegram sendMessage | `http request`, URL blank, `msg.url` set upstream — same shape as `tg_lightning_http`. |
| `ubersdr_tg_debug` | Telegram response | debug node, sidebar only — same as `tg_lightning_debug`. |

Wired off `ubersdr_agg`'s existing output (alongside `ubersdr_panel` +
`ubersdr_vue_bridge`), so it fires on every aggregator tick — offline
alert 🔴 within ~60–70s of the last `sessions` publish going stale,
back-online ✅ (with listener count + Host CPU %, the whole box since 2026-12-03) on the next fresh publish.
Manoj-only recipient, same pipeline as Lightning/DXCC alerts — no new
MQTT topic or HA path. CPU/listener-milestone/noise-spike triggers
were considered and deferred; add later if wanted.

---

## HOUSEHOLD HA INTEGRATIONS (patched in place — invisible to git)

`HassPi` (`192.168.1.36`) runs household integrations that are **not**
part of this repo but are edited from this Mac, because the operator
mounts the Samba `config` share (`smb://192.168.1.36/config` →
`/Volumes/config`) and `/config` then behaves like a local path. SSH to
that box is closed (22/22222), so Samba + the REST API
(`HA_TOKEN` in `~/.config/vu2cpl-shack.env`) are the only two ways in.
**Anything changed there is untracked** — record it here or it is lost.

- **Gauge Card Pro v2.5.0 (installed by hand 2026-11-07).** The HACS integration is not loaded on HA 2026.11.0:
  its websocket commands are unknown, and it is missing from `components`. So the release file was copied to
  `config/www/community/gauge-card-pro/gauge-card-pro.js` (sha256 `dd35bbfb…180f0`) and registered as a module
  resource, `/local/community/gauge-card-pro/gauge-card-pro.js?v=2.5.0`. To update it, copy the new release file
  over the old one and bump `?v=`. HACS will not track it.

Reading the box without the share: HA's REST API has no `/api/error_log`
on 2026.8.x, but the **WebSocket** command `system_log/list` works and is
the fastest way to see what an integration is actually complaining about.
`GET /api/config/config_entries/entry` lists entries (and their
`state` / `reason`); `config/entity_registry/list` over WS maps entities
to their owning platform. Config-entry **data** (tokens, discovered
device lists) is never exposed over either API — that needs
`/config/.storage/core.config_entries` via the share.

### Xiaomi Home (custom component, since 2026-12-15)

Xiaomi's official integration, [`XiaoMi/ha_xiaomi_home`](https://github.com/XiaoMi/ha_xiaomi_home) **v0.5.0**,
in `/config/custom_components/xiaomi_home`. Added by Manoj on 2026-12-15 with his Mi account, cloud server
region **India** (config entry title "Manoj: 456457193 [India]"). Control goes through the Xiaomi cloud, so the
devices stop working in HA when the internet or Xiaomi's cloud is down. **HACS is not loaded on HassPi**, so
nothing updates this component: check the GitHub releases and copy a new version over by hand, then restart HA.

| Device | Model | Main entities | Area |
|---|---|---|---|
| Desk lamp | Yeelight `yeelink.light.lamp4` | `light.yeelink_i2_292691954_lamp4_s_2_light` | `193_utopia` |
| Bedside lamp | Yeelight `yeelink.light.bslamp2` | `light.yeelink_i2_361027905_bslamp2_s_2_light` | `193_utopia` |
| mop | Viomi `viomi.vacuum.v10` | `vacuum.viomi_i2_378304040_v10`, `sensor.viomi_i2_378304040_v10_battery_level_p_3_1` | `193_utopia` |

Dashboards (2026-12-15, Manoj): the two lamps are buttons on **Lights & Outlets** (`/193-lights`) after Ext Wall2. The mop is on the new **Housekeeping** dashboard (`/193-housekeeping`, sidebar, `mdi:broom`): Mop section with the vacuum tile (start/pause, stop, return to dock), battery, mode select, "Sweep + mop" / "Mop only" buttons. The home page (`/193-utopia-2`) nav button **Dishwasher → Housekeeping**, so the grid stays 6 buttons on one row (a 7th "Mop" button wrapped it to 2 rows). Backups in `/config/lovelace-backups/`: `*-20261215-pre-xiaomi.json`, `193-utopia-2-20261215-pre-housekeeping.json`, `193-dishwasher-20261215.json`.

Tried and reverted 2026-12-15 (Manoj: "doesn't look good"): slider tiles for the lamps and Bedside lamp colour-flow scripts. If flows are wanted again: they are not an HA effect; Xiaomi Home exposes them only as `notify.yeelink_i2_361027905_bslamp2_start_flicker_mode_a_2_2`, message `[count, action_after, "ms,mode,value,bright,..."]` (Yeelight `start_cf` format); this sent without error.

To add more devices: Settings → Devices & services → Xiaomi Home → Configure (devices are picked per Mi home).

### Smarteefi (custom component, patched; patch in git since 2026-11-17)

`custom_components/smarteefi`, installed via HACS from
[`coreembedded/smarteefi-homeassistant`](https://github.com/coreembedded/smarteefi-homeassistant).
Upstream is **not** dead: `cb9e4c5` (2026-09-26) changed `fan.py` and cut the poll interval from 300 s to
5 s. **HACS installed that update on 2026-10-02 and silently wiped every local patch and every `.bak`
file.** For 6 weeks, all 17 switches read "off" and HA logged about 40 `Device Offline` errors a minute.

The patch now lives in git: **[`ha-smarteefi/`](ha-smarteefi/README.md)** (patch file against `cb9e4c5`,
`smarteefi_hosts.json`, `apply.sh`). **After any HACS action on Smarteefi, mount the share and run
`ha-smarteefi/apply.sh --check`; if it says MISSING, run `apply.sh --restart`.** The script does a dry
run first and stops without changes if upstream moved the same lines. It backs up stock files to
`/config/smarteefi-backups/<date>-stock/`.

What the patch does (detail in the README):

| Change | Why |
|---|---|
| Unicast host map: a serial in `/config/smarteefi_hosts.json` gets the CLI called with the device IP + `255.255.255.255` | The CLI broadcasts to `ip \| ~netmask` of HA's own subnet, which cannot cross to `192.168.30.x`; with a /32 mask it becomes routed unicast (the boards answer it). Polls and switch commands both use it |
| One HA device per board (`DeviceInfo`, name from the host map) | Upstream creates entities only: 0 devices on the integration page, no areas |
| 3 failed polls in a row → that board's entities `unavailable`, one warning | Upstream logged an ERROR every poll and kept a stale state |
| A switch command the board does not answer raises `HomeAssistantError` | The CLI exits 0 even after printing `Device Offline`, so upstream showed a switch change that never happened |
| Poll overlap lock + 15 s CLI timeout | Upstream's 5 s timer is shorter than one sweep |
| Options flow without `__init__`; `async_unload_platforms`; UDP listener as a real `DatagramProtocol`, reuse flags set before `bind()` | HA 2026 breakages: Configure 500s, reload throws, "Address in use" after every reload |

`smarteefi_hosts.json` values are `{"ip": ..., "name": ...}` since 2026-11-17 (a bare IP string still
works). The IPs are **UniFi static reservations** (pinned 2026-09-02). If a board is re-addressed or renamed,
edit the repo copy, run `apply.sh`, then reload the integration (the map is read at setup; only code
changes need a restart), commit.

**Applying any change needs a full HA restart.** A config-entry reload does not re-import the module.
Device push updates (UDP :8890 broadcast) still cannot cross the VLAN; state comes from the 5 s poll.
Only `switch.py` is patched; `fan`/`light`/`cover` have no devices here and still broadcast.

**The 8 light circuits are `light.*` since 2026-11-17** (HA's "Show as → Light", `switch_as_x` helper
entries): `light.foyer_light`, `light.porch`, `light.living`, `light.pooja`, `light.gate1`, `light.gate2`,
`light.ext_wall1`, `light.ext_wall2`. Their `switch.*` are hidden by the helper. The shack boards (shack
power board, shack wall outlet) stay switches. Entity IDs were renamed from the helper's default
`light.<device>_<name>`. Deleting a `switch_as_x` entry un-hides the switch it wraps. Friendly names are
"device + entity" on HA 2026.x (registry 1.24 computes them), so they read e.g. "Foyer Porch" (boards renamed Foyer / Living / Gate 2026-11-17 via the host map).
All 8 are on the **Lights & Outlets dashboard** (`/193-lights`, renamed from "Lights" 2026-11-17; URL kept
so links still work), button cards with short `name:` overrides. The 9 Smarteefi outlets (shack wall outlet
+ shack power board `.112`) are there too, under two sub-headings, and **ask for confirmation** before
toggling (one powers the UniFi router). On the shack power board, `switch.empty_3` / `switch.empty_4` were
`diamond_gsv3000` / `network_sw` until 2026-11-17: nothing is connected to them any more (Manoj); the
registry names "Empty 3" / "Empty 4" override the cloud names. The Utopia home button reads "Lights &
Outlets". Pre-edit configs are in `/config/lovelace-backups/`.

### Smarteefi shack outlets on the dashboards (added 2026-11-17)

The 9 shack outlets (shack wall outlet: Always on, UniFi router, Mini Rack, Monitor; shack power board: USB,
Empty 1–4) are on **their own tab** on both dashboards, not the main pages (Manoj: "to avoid accidental
off/ons"): D1 `/ui` tab **Shack Outlets**, Vue `/shack` **Shack | Outlets** tab bar (v59; Shack is the default
on every load, deliberately not remembered). Every switch asks for confirmation and sends an explicit on/off.
The house lights stay in HA only.

Bridge = **HA automation `smarteefi_shack_mqtt_bridge`** ("Smarteefi shack outlets <-> MQTT", created over
the API, lives in HassPi's `automations.yaml`; source copy `ha-smarteefi/ha-automation-mqtt-bridge.json`):
- publishes retained `shack/smarteefi/state` = `{ts, outlets:[{id, name, group, state}]}` on any change of
  the 9, every minute and at HA start (dashboards grey out after 3 min without one);
- switches on `shack/smarteefi/set` `{entity_id, action: on|off|toggle}`, **only** for the outlets in its
  `variables.outlets` list. The trigger entity list and that list must stay the same.
Node-RED has no HA token; it only talks MQTT. To add or rename an outlet, edit the automation (both lists)
and re-POST it; the dashboards build themselves from the published list.

### TP-Link camera reload automation (added 2026-10-14)

`automation.reload_tp_link_camera_when_unavailable` (config id `tplink_camera_reload`, created through
`POST /api/config/automation/config/tplink_camera_reload`, so it lives in HassPi's `automations.yaml`, not in
git). Why: the 8 Tapo C200s drop out of HA's built-in TP-Link integration with python-kasa error `-40105` (a
stale session) while their video keeps streaming. Rebooting the cameras doesn't help; reloading the camera's
config entry does, at once. Three went down 08:13–09:35 on 2026-10-14, a manual reload fixed them, and South
boundary dropped again at 14:58.

- Triggers: any of the 8 `camera.*_live_view` entities `unavailable` for 5 min (reloads that one), plus a
  half-hourly sweep for cameras already down more than 5 min. Each reload writes a `tplink_camera_reload`
  warning to HA's system log.
- No loop: a reload that doesn't bring a camera back causes no new state change, so only the sweep retries,
  once per 30 min (a camera that's genuinely off just gets a harmless reload each sweep).
- Verified 2026-10-14 18:03: a manual run reloaded only South boundary, which was `idle` again within 5 s.
- Firmware isn't the cause: all 8 report 1.3.17. If `-40105` stops appearing after a python-kasa / HA update,
  the automation can go.

### Grid-loss load shedding (added 2026-10-19)

Moved on 2026-10-27 to [`vu2cpl/power-management`](https://github.com/vu2cpl/power-management) (private) `docs/load-shedding.md`: the HA automations (all four grid-loss ones off since
2026-10-25; the SOC shedding 90/80/70 and restore 95 still run), the voltage alerts, the SmartLoad settings, and
their history. The automations themselves live in Home Assistant.

### Bosch dishwasher via Home Connect (added 2026-10-25)

Bosch **SMS6HVI01I** dishwasher, integrated through HA's built-in **Home Connect** integration (Bosch's
cloud; Manoj created the developer app at developer.home-connect.com, redirect URI
`https://my.home-assistant.io/redirect/oauth`, and did the OAuth login himself). 26 entities, prefix
`dishwasher_`: operation state, door, selected/active program (selects), progress, finish time, delayed
start (`number.dishwasher_start_in_relative`, seconds), stop button, power / half load / VarioSpeed+ /
child lock switches, connectivity / remote control / remote start, and 11 event sensors the integration
ships disabled (salt and rinse aid low/empty, program finished/aborted/blocked by salt, four
machine-care/filter reminders); all 11 enabled 2026-10-25. Starting a program from HA only works while
**Remote Start** is on at the machine. No automations or Telegram alerts yet (not asked for).

**Dashboard (deleted 2026-12-24, see below):** own storage dashboard **`/193-dishwasher`** ("Dishwasher", in the sidebar), built in the
Utopia sub-page style (sections view, title heading, full-width Home button): status markdown, state /
door / progress / finish tiles, program select, delayed start, stop; Options + Connection; Supplies &
Care + Reminders + Program events; 48 h history graph and a 7-day logbook. Utopia 2.0's nav button grid
gained a fifth **Dishwasher** button (grid 4 -> 5 columns). Backups in the private folder:
`dashboard-193-dishwasher-v1-20261025.json`, `dashboard-193-utopia-2-{pre,post}-dishwasher-20261025.json`.
**Not yet eyeballed in a browser.**
**Since 2026-12-15 the dishwasher cards are also on `/193-housekeeping`** (copy, with the Xiaomi mop; see "Xiaomi Home"), and the home-page button goes there. **`/193-dishwasher` deleted 2026-12-24** (Manoj: "delete old dishwasher dashboard"); `/193-housekeeping` is the dishwasher's page now. Copies: HA `/config/lovelace-backups/193-dishwasher-20261215.json` and, taken just before the delete, the Mac's `~/.config/ha-dashboard-backups/193-dishwasher-20261224.json` (dashboard entry + config; restore with `lovelace/dashboards/create` then `lovelace/config/save`).

### Jaguar F-Pace via JLR InControl (added 2026-11-16)

Manoj added the car with the **Jaguar Land Rover InControl** integration (cloud). It is a custom
integration, not a built-in one: domain `jlr_incontrol`,
[willbeeching/ha-jlr-incontrol](https://github.com/willbeeching/ha-jlr-incontrol) by willbeeching, v2.1.3
on 2026-11-16, set up on the **JLR Data Hub** (config entry title "JLR Data Hub"). One device "F Pace",
53 entities, prefix `f_pace_`: vehicle state, fuel level / range, odometer, distance to service, AdBlue
range / to refill, 12 V battery, coolant temp, 4 tyre pressures (kPa), door / boot / bonnet / window /
sunroof binaries, central locking (`binary_sensor.f_pace_central_locking`, device class lock: **on =
unlocked**), alarm, immobiliser, 6 warning binaries plus 4 tyre warnings, climate / timers / fuel-fired
heater, Data Hub stream, `device_tracker.f_pace_location` and `button.f_pace_refresh`. **Read-only:** no
lock or climate controls are exposed, only the refresh button. The car reports through the cloud, so values
can be days old when it is parked; the dashboard shows the last report time.

**Dashboard:** storage dashboard **`/193-car`** ("Jaguar F-Pace", `mdi:car-estate`), **admin-only**
(`require_admin: true`): Manoj is the only admin, so the family and `kindle` users cannot see or open it.
HA has no per-dashboard password; admin-only is the substitute Manoj accepted. Utopia sub-page style: title,
Home button, Refresh button, status markdown (state, lock, open doors/windows, fuel, warnings, last
report), then Fuel & service, Doors & windows, Tyres (psi with kPa, markdown), Warnings, Security & climate,
Location map + 7-day fuel and 12 V history, Connection. Utopia 2.0 gained a sixth **Car** nav button with a
`user` visibility condition (Manoj only) and the nav grid went 5 -> 6 columns, so other users see five
buttons and an empty slot. Backups in the private folder: `dashboard-193-car-v1-20261116.json`,
`dashboard-193-utopia-2-{pre,post}-car-20261116.json`; generator `build_car_dashboard.py` (writes
`car_config.json`, saved with `lovelace/config/save`). **Checked by Manoj on the dashboard 2026-11-16: all OK.**
The car was at the service centre at build time (last report 2026-11-13).

**Location (fixed 2026-11-16 evening).** The map card was empty from the day the car was added:
`device_tracker.f_pace_location` was `unknown` with no coordinates on every update. The "all OK" check
above missed it. Cause: the Data Hub refuses a car's location until the car is *declared* at
data.jlr.com (diagnostics `datahub` -> `location`: `refused: Scope does not permit access to category:
position`). Status data is not affected. The integration has two fixes, and both need Manoj's JLR sign-in:

1. Declare the car at data.jlr.com (vehicle list, sole user or shared user).
2. Integration **Configure** -> **InControl sign-in for location**. The location then comes from JLR's
   owner web portal.

Manoj fixed it himself between 20:30 and 20:49 IST. Afterwards the tracker had coordinates (`not_home`,
`trusted: true`, fix time 15:03 UTC) and the diagnostics showed a portal `trail` (162 points of that
day's drive), while the Data Hub still said `refused` for position. So the fix in use is the owner
portal (2), not the declaration. What follows from that:

- **It is not live tracking.** The portal gives where the last *completed* journey ended, and JLR can
  take hours to process a journey. The tracker's `timestamp` attribute is the time of the fix.
- **`unknown` is deliberate.** When the integration cannot refresh the fix (for example the portal
  session ended), the tracker gives no coordinates instead of an old position, and HA asks for a new
  sign-in. Use the integration's three-dot menu -> **Reconfigure**. Do not delete and re-add the
  integration: that loses the entity ids the dashboard uses.
- **How to check:** download diagnostics for the config entry (`/api/diagnostics/config_entry/<entry_id>`)
  and read `datahub` -> `location` and `vehicles` -> `trail`. HA also raises a Repairs warning
  (`datahub_location_refused`). It was marked *ignored* on 2026-11-16, so Settings -> Repairs does not
  show it unless ignored repairs are shown.
- EV data and journeys are also refused on the Data Hub for this car (`ev`, `journeys`). The car is a
  diesel, so only journeys is a loss, and those need the declaration.

### Synology DiskStation: DSM update entity disabled (2026-10-16)

> **Superseded the same afternoon:** the NAS no longer runs DSM. Since 2026-10-16 it is Debian 13 +
> OpenMediaVault 8 (HANDOVER #51), so HA's `synology_dsm` integration has nothing to talk to and all
> `diskstation_*` entities went unavailable. **Removed 2026-10-16 ~15:30:** config entry `01M0S73Z5FHR673ZS7J7TMDM2R`
> ("DiskStation", 4 devices, 39 entities) deleted via the REST API after checking nothing used it (WS
> `search/related`: no automation/script/scene; no hits in the 5 stored dashboards or the Node-RED flows). HA's SMB backup location (share `Backups` on
> `192.168.1.101`, user `manoj`) is unaffected: it reconnected to OMV's Samba on its own at 14:43.

HA's built-in `synology_dsm` integration watches the DS710+ NAS (`192.168.1.101`, DSM 5.2-5967 Update 9, end of
life). From 2026-10-15 20:39 IST every poll failed on the DSM-update call (`SYNO.Core.Upgrade.Server`, codes
5214 and 105). One API error fails the whole poll, so all 26 `diskstation_*` entities went unavailable while
the NAS and the config entry (`loaded`) were fine. The shack health check flagged it the next morning.

- Fix: `update.diskstation_dsm_update` is **disabled** in the entity registry (`disabled_by: user`). It is the
  only entity on that API, so HA stops calling it. Then a config-entry reload brought all 26 back.
- Nothing is lost: the DS710+ will never get another DSM update.
- Re-enabling the entity brings the failure back. If the `diskstation_*` entities all go unavailable again,
  check that it is still disabled, then read `synology_dsm.coordinator` in WS `system_log/list`.
- `binary_sensor.diskstation_security_status` reads `on` (a problem): that's DSM's Security Advisor on an
  out-of-date DSM, not a new fault.

### Connect AUX-2 + Music Assistant (added 2026-12-04)

**Home Assistant Connect AUX-2** (Nabu Casa, ESPHome, firmware 2026.11.2, source `NabuCasa/aux-2`),
connected by Manoj 2026-12-04. Entities `*.home_assistant_connect_aux_2_17c740_*`. It is an audio
player (PCM5122 analog out, or S/PDIF digital out: select **Audio Output**, set to **Analog**) and also
a Bluetooth proxy (on), Z-Wave/Zigbee/RS-485 USB proxy, 2 × RS-232 serial proxy and a Grove I²C port
(none of those used). Its own ESPHome **Media Player** entity ships disabled and is left disabled:
music goes through Music Assistant.

**Music Assistant add-on** `d5369777_music_assistant` **2.10.15** installed 2026-12-04 on Manoj's
"music in the house, install music assistant": boot auto, watchdog on, sidebar panel on. It paired
with the AUX-2 over **Sendspin** by itself (token from HA) and also found the Chromecast (Dining room
speaker), AirPlay (Apple TV one, MiniM4 Pro) and DLNA (TV, JioSTB) players. HA's `music_assistant`
integration was confirmed from discovery; the player is **`media_player.home_assistant_connect_aux_2_17c740`**.
Duplicate `media_player.*_2/_3` entities are MA's copies of the TV/JioSTB/Dining room players.
Music source: **RadioBrowser** (free worldwide internet-radio directory, no account) added 2026-12-04;
search works ("Vividh Bharati" → 4 stations). Installed through the websocket `supervisor/api`
command with `HA_TOKEN` (the REST `/api/hassio` proxy doesn't allow install). MA itself is driven
through HA ingress: `POST /ingress/session` (supervisor/api) → cookie `ingress_session` →
`ws://192.168.1.36:8123<ingress_url>ws`, commands `{message_id, command, args}`. MA 2.10 adds a provider
only through a setup flow: `config/providers/setup {provider_domain}` (then `config/flows/submit` if it
returns a form); `config/providers/save` refuses new providers.

---

## EXTERNAL APIs

| Service | URL | Rate / Key |
|---------|-----|------------|
| Open-Meteo lightning | `api.open-meteo.com/v1/forecast?hourly=lightning_potential` | 5 min, free |
| Open-Meteo weather | `api.open-meteo.com/v1/forecast` (current + hourly) | 10 min, free |
| NOAA Scales | `services.swpc.noaa.gov/products/noaa-scales.json` | 15 min, free |
| NOAA F10.7 | `services.swpc.noaa.gov/json/f107_cm_flux.json` | 15 min, free |
| NOAA Geomagnetic | `services.swpc.noaa.gov/text/daily-geomagnetic-indices.txt` | 15 min, free |
| GOES X-ray | `services.swpc.noaa.gov/json/goes/primary/xrays-1-day.json` | 5 min, free |
| MUF/foF2 | `prop.kc2g.com/api/point_prediction.json?grid=13.065,77.806` | 15 min, free |
| Club Log DXCC | `clublog.org/json_dxccchart.php` | Daily, requires key |
| RBN calibration | `sm7iun.se/rbnskew.csv` | daily 00:30 UTC + 01:30 retry, free |
| RBN skew history (10 days) | `sm7iun.se/rbnhist.txt` | daily 00:30 UTC + 01:30 retry, free (recalculated daily ~00:15 UTC) |

---

## NODE-RED PALETTE PACKAGES

```
node-red-dashboard           3.6.6      ← Dashboard 1 (legacy /ui)
node-red-contrib-uibuilder   7.6.2      ← Vue 3 SPA at /shack
node-red-node-serialport     2.0.3
node-red-contrib-flexradio   1.2.5
node-red-contrib-ui-svg      2.3.3
node-red-node-ping           0.3.3
node-red-configurable-ping   1.0.1
node-red-node-rbe            latest
node-red-contrib-loop        latest
node-red-contrib-ui-level    latest
```

Both `/ui` and `/shack` coexist on the same Node-RED instance with no
conflict — they share flow context and MQTT subscriptions through
common builder functions.

**Vue `/shack` card visibility (`CARDS` flags, 2026-06-04):** the root
Vue app (`uibuilder/shack/src/index.js`) has a `const CARDS = { flex:
true, lp700:true, … }` block near the top; each of the 12 cards in the
root template is gated with `v-if="CARDS.<key>"`. Flip a flag to
`false` to hide a card (nothing deleted — the component + its
builder/cmd-router nodes stay, just unrendered; flip back to restore).
This is how a forker tailors the dashboard to their hardware.
Since 2026-11-07 `CARDS.dxca` (true) shows the read-only `DXCACard` fed by
DXCA's MQTT status; `CARDS.dxcc` (the Node-RED tracker's control card) stays
`false`. Since 2026-11-23 `CARDS.rxswitch` (true) shows `RxSwitchCard` (RA0SMS RX
antenna switch), placed after the Flex card. Stage 13's inventory still covers only
the original 12 keys: `dxca`, `wan`, `ubersdr`, `openwebrx`, `outlets` and `rxswitch`
stay at their defaults unless edited by hand.
`rebuild_pi.sh` Stage 13 sets these from a "which subsystems do you
have?" Y/n round, with dependency rules (Power forced on if any of
Lightning/Rotator/Flex stay; warn if Flex dropped while Lightning
stays). For the 5 stand-alone subsystems (SPE, LP-700, Solar, DXCC,
RBN) it also sets `"disabled": true` on the flow tab so background
polling stops. Bump `window.__shackBuild` when editing card render
logic so the on-screen build stamp distinguishes "code didn't load"
from "code loaded but signal broken". Since v74 the first word of it
("v74") is always shown in the top bar next to LIVE, so keep it short.

**The Vue app is host-relative — no network hardcodes.** Every `fetch()`
is a relative path (`/lightning/*`, `/dxcc/*`, `/rotator/*`) and all
data/commands use `uibuilder.onTopic`/`send`/`start` (Socket.IO to
`location.host`). So `/shack` always talks to its own Node-RED; nothing
there breaks a fork. The only VU2CPL-specific literals are cosmetic:
Stage 13 brands the TopBar callsign/sub, `index.html` `<title>`,
`manifest.json` name+description, and the `LightningCard` callsign/grid
defaults. Two `// FORK:`-marked spots can't be auto-patched (fork-specific
gear): the `NetworkCard` host list and the DXCC `clusterNames` — they must
match the forker's Node-RED stamp functions / cluster config. Keep the
`index.js` cache-buster (`?v=N` in `index.html`) in step with
`window.__shackBuild` so edits aren't served stale.

**MQTT broker is configured on the `mqtt-broker` *config* nodes, not
on the mqtt in/out nodes or in any function.** There are two config
nodes (`f4785be9863eab08` "Tasmota MQTT Broker" + `mqttbroker.shack`),
both at `192.168.1.169:1883`. The `MQTT_BROKER` const in Init Defaults
is informational only — a function node cannot reconfigure a broker
config node at runtime. When changing the broker IP (e.g. a fork),
patch the `broker` field on **both config nodes**; patching only Init
Defaults leaves all 37 mqtt nodes dialing the old IP. `rebuild_pi.sh`
collects the broker IP in its **mandatory up-front inventory** (default =
the Pi's own LAN IP) and patches both config nodes in **Stage 7 (always
runs)** — so MQTT works on a fork even if the opt-in Stage 13 customize is
skipped. (Before 2026-06-06 the broker was only set inside Stage 13's
opt-in flow; pressing Enter past it left every mqtt node dialing the
upstream `192.168.1.169` — the cause of "MQTT not working on a fresh
fork".)

**Retired packages:**

- `@gdziuba/node-red-usbhid` (LP-700 direct HID): migrated to the
  [`lp700-server`](https://github.com/VU3ESV/LP-700-Server) WebSocket
  gateway on 2026-05-09; uninstalled 2026-05-11. Its build-time `-dev`
  libs (`libudev-dev`, `librtlsdr-dev`, `libusb-1.0-0-dev`) were not
  present at uninstall time either. The runtime counterparts
  (`libudev1`, `libusb-1.0-0`, `librtlsdr0`) remain as transitive deps
  of system packages and are unrelated.
- `@flowfuse/node-red-dashboard` (Dashboard 2 POC): installed
  2026-05-24 alongside D1 to evaluate as a more-responsive successor;
  retired and uninstalled 2026-05-26 in favour of uibuilder + Vue 3.
  Lessons from the POC (D2's fixed-grid widget layout is not actually
  responsive; `ui_control` not present in v3.6.6; cross-tab wires drop
  silently) drove the decision. All `d2_*` nodes stripped from
  flows.json in the same cleanup. See SHACK_CHANGELOG `2026-05-26`.

---

## MAC APP (shelved 2026-07-31)

**Operator decision 2026-07-31: shelved, not proceeding for now.** Never
scaffolded — `~/projects/vu2cpl-shack-app/` doesn't exist. Spec kept
below in case this gets picked back up later; treat everything in this
section as a plan, not current work. See CLAUDE.md TODO #6 / HANDOVER #6.

**Goal:** Native macOS SwiftUI menu-bar app replacing the browser dashboard.

| Detail | Value |
|--------|-------|
| Project folder | `~/projects/vu2cpl-shack-app/` |
| Spec file | `CLAUDE.md` (in project folder) |
| Target | macOS 14.0+ (Sonoma), Apple Silicon |
| MQTT library | CocoaMQTT |
| FlexRadio | `Network.framework` NWConnection (no third-party lib) |

**5 tabs:** Power Control · Radio (FlexRadio) · Solar · Lightning · Settings

**Menu bar:** icon changes colour for TX state / lightning alert, popover for quick status

**Build order:**
1. Xcode scaffold + MQTTManager + Power Control tab
2. NSStatusItem + popover
3. FlexRadioManager + Radio tab
4. NOAAService + OpenMeteoService + Solar tab
5. Lightning tab + auto-disconnect logic
6. UNUserNotificationCenter notifications

**To start:**
```bash
cd ~/projects/vu2cpl-shack-app
claude
# First message: "Read CLAUDE.md and scaffold the Xcode project."
```

**Data sources the app needs (same as Node-RED flows):**
- MQTT `192.168.1.169:1883` — all Tasmota state, RPi telemetry, AS3935
- FlexRadio TCP `192.168.1.148:4992` — slice state, TX, meters
- Open-Meteo — weather + lightning potential
- NOAA APIs — solar indices
- HTTP endpoints above — for control actions

---

## OPEN BUGS / PENDING TODO

Active items only. Closed/Done items moved out 2026-05-15 — full
historical context lives in `SHACK_CHANGELOG.md`, indexed by date.

| # | Item | Status |
|---|------|--------|
| 62 | **Web-888: official firmware + reverse proxy for the remote RX at house 168** (opened 2026-12-14) | Card (same 64 GB card) re-done with the official Web-888 release `web-888-alpine-3.20-armv7-20261106.zip` (rx-888.com downloads, sha256 `e817ae81…e8e75`); old HPSDR card saved to the NAS first. Runs `Web888_v2026.1106`, 12 channels, `:8073`, admin password set by Manoj. Reverse proxy configured (Connect tab: user key made by Manoj with `openssl rand -hex 12`, host `vu2cpl`, Public address = Reverse Proxy, `/root/config/frpc.toml` written) but **frpc login fails: `invalid meta token`**: rx-888.com must add the key; Manoj emailed support@rx-888.com 2026-12-14. **Next:** when they confirm, Admin → Connect → *Click to (re)register* (frpc stops retrying after 5 fails), then test `http://vu2cpl.proxy.rx-888.com:8073` from outside. Then set name/location (still the sample "Tauranga, New Zealand") and move it to house 168. WireGuard was considered and dropped (Manoj): the kernel has no WireGuard, only TUN (`wireguard-go` would work); a Radio VPN peer would also need a Trusted → VPN rule | **Open** |
| 61 | **8-relay Tasmota board + cases for the RX switch and the 8-relay board** (opened 2026-12-02) | Manoj, 2026-12-02: the 8-relay board at `192.168.30.198` (`8RelayBoard`, Tasmota 15.0.1, ESP8266 4 MB, relays on GPIO 5 4 0 15 13 12 14 16) will switch **power / general purpose, not antennas**. The `vucg-antenna-switch` `8relay` build has the same pin map but turns on only one relay at a time, so it does not fit that use. Its Tasmota has never joined the shack broker (default user `DVES_USER`), and its time zone is `+01:00`. Tasmota config, `Status 0` and settings saved to `~/Desktop/PTT /8relay-tasmota-backup-20261202/` (not in any repo: the `.dmp` holds the Wi-Fi password). Firmware choice and setup "later" (Manoj). Cases for both boards: waiting on board size, mounting holes, connector positions (or photos on a ruler) and 3D-printed vs ready-made box | **Open** |
| 60 | **RX antenna switch: radio inputs for AUTO** (opened 2026-11-23) | **Firmware part built 2026-12-02: `5.0.2-cpl.5`** — Radio 1 / Radio 2 inputs (UDP, MQTT, FlexRadio API), follow on the switch's pages + `set/radio`, TX from either radio blocks switching; Radio 1 = the Flex (28.074 and FT8 TX seen on the switch). AUTO on since Manoj's afternoon. **Dashboard part built 2026-12-02 (Vue v65, `5a059af` + `34e1b9b`, Manoj's yes):** R1 / R2 row on both dashboards, `{radio}` branch in `RX switch set HTTP`, dial + AUTO grey on `txLock`. **Own broker account `rxswitch` done 2026-12-02** (ACL write state/status, read `set/#` + the RGO ONE bridge's `rig`/`status`; `iot`'s switch lines removed): Radio 2 = RGO ONE over MQTT reads 7.150 MHz. **Kenwood CAT over TCP built 2026-12-02 (`5.0.2-cpl.6`)**: polls `IF;` every 0.5 s, read 7.150 MHz from the RGO bridge's port 4533 (frequency + TX); **cpl.7** tags the switch's page files with the firmware version (cpl.6 kept `grid.js?v=4`, so Safari showed the old Settings page without Kenwood). **cpl.8** (flashed over USB 17:50): with R2 on Kenwood, cpl.7 ran out of memory (34 → 9 KB, then no web, no ping) because the RGO bridge never drops an idle client and the switch's own reboots had filled its 3 slots; cpl.8 resets dropped links (RST), keeps one `IF;` in flight, backs off, refuses connects below 12 KB and resets links before a restart. R2 on **Kenwood** since 19:47 (Manoj): tested on cpl.8 with the bridge fix, 5 min: link connected throughout, free heap 32.8–33.5 KB (lowest since boot 29 KB), R2 followed Manoj's tuning 14.215 → 10.150 → 7.150 and AUTO moved RX ANT 6 → RX ANT 4, one TX seen; bridge `cat_clients` 1 (the switch). **RGO bridge fixed the same evening** (`rgo-spe-cat` `99c76a2`, OTA on Manoj's OK): TCP keepalive on every CAT client, a vanished client frees its slot within ~25 s (tested), heartbeat `cat_clients`. rigctld built in `5.0.2-cpl.9` (polls `+f` / `+t`, extended replies). **TCI built in `5.0.2-cpl.10`** (flashed OTA 23:08, tag `v5.0.2-cpl.10`): a WebSocket to the TCI server (default port 50001, AetherSDR), reads `vfo:` for the chosen receiver and `trx:`/`tune:` for TX, sends only WebSocket pings/pongs, never a TCI command; tested on the switch against AetherSDR (3.573 MHz, five FT8 TX periods, each within 0.3 s). **rigctld tested on the switch** 22:54–23:01 against Hamlib's dummy rig on the Mac, through a temporary UniFi rule `RX switch to rigctld` that was deleted at 23:10. **All six protocols built and tested.** **cpl.11 (23:29, Manoj):** UDP port + timeout moved into each radio block; an "in use" tick per port (unticked = greyed, skipped by AUTO and NEXT, refused, `unused` in the state); both dashboards grey such ports (Vue v66, `9d3aaae`). Radio 1 was on TCI (AetherSDR on the Mac) only for that test; Manoj put it back on the FlexRadio API at ~23:16 and rebooted the switch (R1 connected at once). TX hold left as it is (Manoj 23:2x). Background: **Manoj 2026-12-02: all in the switch firmware** — Radio 1 / Radio 2 slots, each with its own protocol (UDP, MQTT, FlexRadio, TCI, rigctld, Kenwood TCP); the followed slot chosen on the switch's pages and both dashboards; UniFi pinhole rules for the sources the switch connects to (Flex TCP 4992, AetherSDR TCI on the Mac TCP 50001, RGO ONE bridge TCP 4533; the IoT VLAN may only start MQTT/NTP connections today). **Plan: `vucg-antenna-switch/PLAN-RADIO-INPUTS.md`**; [`RXSWITCH_CAT.md`](RXSWITCH_CAT.md) points to it and lists the Node-RED/dashboard part (built 2026-12-02). The 2026-11-23 Node-RED selector plan is superseded. Decided 2026-12-02: TX from either radio blocks switching; the switch gets its own broker account; the three UniFi rules were added by Claude through the API (vlan-setup HANDOVER 2026-12-02). The Mac's 192.168.10.226 is a UniFi reservation since the same day | **Built 2026-12-02** |
| 57 | ~~**Zynq boards: Alpine OpenSSH password-auth bypass**~~ (opened 2026-11-08) | **Closed 2026-11-08 same day.** Alpine advisory 2026-11-05: non-PAM sshd + musl `crypt()` lets a >256-byte password log in to any `*`-password account. Neither board was exploitable (root the only login account, real hash). Web-888: `openssh` → `9.7_p1-r6` + key-only drop-in; Red Pitaya (Alpine 3.12, no fixed package): key-only via `sshd_config`. Both `lbu commit -d`, reboot-verified. The Web-888 had been on the Trusted VLAN; moved back to `.235`. See HANDOVER #57 | **Closed** |
| 55 | **Load rebalancing across phases + SmartLoad L1 (electrician)** (opened 2026-10-19) | **Electrician done 2026-10-19 15:16 IST** (inputs verified, SmartLoad output re-coloured to N R S T, 3 kW geyser moved to L1; final map in CLAUDE.md "Grid-loss load shedding" + SHACK_CHANGELOG). Remaining: escalation `circuit_phase` Utility → L2 (and GF Load sheddable for L3?) pending Manoj; washing-machine heater phase from the recorder; Raji's plug power-on (Smart Life app); `PowerOnState 0` unverified. Originally: All house circuits and the heavier geyser share sit on inverter L3 (5.5 kW on a ~3.3 kW per-phase off-grid limit tripped the Deye 2026-10-19 09:07). HA now sheds on grid loss (CLAUDE.md "Grid-loss load shedding"), but the fix is electrical: spread FF/GF/Utility/Dryer across L1/L2/L3 and move geysers from L3 to the unused L1 of the SmartLoad port. Also open: the fifth Tuya geyser plug's power-on behaviour (Smart Life app). See HANDOVER #55 | **Mostly done** |
| 52 | ~~**RBN: spot lines split across TCP chunks are dropped**~~ (opened 2026-10-15) | **Closed 2026-10-16.** Fixed 2026-10-15 (`95d9f2a`): the three login handlers hold each chunk's unterminated tail per `_session.id` and prepend it to the next chunk. Confirmed: 0 `Unmatched: DX de` lines in the 9.1 h from the 17:03:27Z deploy to 2026-10-16 02:12Z (the old rate of ~19/h would have given ~175). See HANDOVER #52 | **Closed** |
| 49 | ~~**LP-700: Pi server and Mac app months behind; forks unsynced**~~ (opened 2026-10-14) | **Closed 2026-10-17**; this mirror corrected 2026-12-23. Forks synced, Pi and Mac upgraded 2026-10-13. The two fixes that waited on VU3ESV (LP-700-Server #6, LP-700-App #24) merged 2026-10-29. Checked 2026-12-23: the Pi runs **v0.2.8** and the Mac **v0.1.23**, both the latest releases; both forks level with upstream. App branch `feat/scope-spectrum-views` stays parked on the fork (Manoj). See HANDOVER #49 | **Closed** |
| 48 | ~~**Plan only — Node-RED → container on .109 + movable broker address**~~ (opened 2026-10-02) | Nothing changed yet. Feasible: no serial/GPIO/exec/file nodes left, and the hardware gateways stay on the Pi. Decide the broker's home first, because moving Node-RED alone makes lightning protection depend on two boxes. Broker "redirect" = a UniFi DNS name for all clients (permanent) + DNAT on the Pi (cutover bridge); MQTT 5 redirect is unusable with Tasmota/ESP. HA stays on HassPi and only needs its MQTT host and `rest_command.shack_*` URLs repointed. Full step list in HANDOVER #48 | **Dropped 2026-10-03** |
| 46 | ~~**Zynq boards: `.100` fallback collision + Web-888 mDNS**~~ (opened 2026-09-25) | **Closed 2026-10-02.** Distinct dhcpcd fallbacks (`.241`/`.235`) + UniFi reservations + Web-888 `enable-dbus=no`, all done 2026-09-25. The Web-888 MAC hygiene item is untracked until a second board with the same image joins (plan in the `RBN_SDR` note). See HANDOVER #46 | **Closed** |
| 45 | ~~**Rotator overlap — HA entity + :8090 compass page**~~ (opened 2026-09-08) | **Closed 2026-09-08 same evening, both halves on operator request.** HA: `binary_sensor.rotator_overlap` via `ha_discovery_publish.py` + a conditional amber ⟳ icon on the Radio dashboard's compass card (verified live, entity reading the real flag). :8090: ⟳ OVERLAP chip next to SLEWING (rotator-remote `468d12b`), verified lit in the browser while the operator held the rotor in overlap. Bonus find from the live test: the overlap **snapshot had never persisted** — the unit's `ProtectHome=read-only` blocked `~`; fixed with `StateDirectory=rotator-remote` + `state_file: auto` (rotator-remote `f313f19`, redeployed via `install-service.sh`) |
| 44 | ~~**SPE sweep tuning — auto-STBY, band check, OP restore**~~ (opened + scoped 2026-09-02) | **Closed 2026-09-02 same day** — all three gaps landed in `spe-remote` `a1c1252` (docs `ed3e0c5`; deployed, service restarted clean): (1) auto-STBY with prior-mode memory — CMD_OPERATE is a toggle, so the switch is verified against CSV `op_status` (4 s) rather than assumed; the old "must be in STBY" preflight stays as a mid-sweep-flip safety net; (2) sweep band verified against the Flex slice freq via new `spe_band_table.band_for_freq()` — mismatch FAILs (wrong-antenna protection), `tune_band:auto`/`current`/empty sweeps the radio's current band; (3) OPERATE restored on every exit path (incl. ABORT — restore ignores the stop flag) iff on at start. New phases `BAND_CHECKED`/`STBY_SET`/`OPER_RESTORED` render generically on all 4 sweep UIs; this repo needed only copy updates (D1 SPE Panel + Vue `v33` sweep hint/confirm no longer say "amp must be in STBY"). 46-check fake harness green; **verified on-air 2026-09-02**: full 40m sweep 12/12 sub-bands in 47 s (STBY confirmed 0.5 s post-toggle before any TUNE; ATU 1.4–2.1 s per sub-band; VFO restored 7.100 LSB; OPERATE back 0.5 s after SWEEP_DONE), and the band check refused a 40m request while the radio sat on 17m (18.130 MHz) with nothing keyed. **Amended same evening on operator feedback**: mismatch now overrides instead of refusing ("whatever is on radio rules"), both dashboards' band pickers auto-follow the radio, and the tune switches the slice to CW (DIGU/DIGL TX offset broke band-edge tunes) — spe-remote `ddfc449`+`25f6c3e`, Vue `v34`. See HANDOVER #44 |
| 43 | ~~**Smarteefi switches unreachable — devices on the IoT VLAN, integration is broadcast-only**~~ — the bundled `smarteefi-ha-cli` broadcasts a UDP :10201 request to `inet_addr(ip) | ~inet_addr(netmask)` on HA's own subnet (`192.168.1.255`); the 5 devices are on `192.168.30.x`, broadcast does not cross VLANs, and the router drops directed broadcast too (tested). **Closed 2026-09-01 — no move, no relay: the devices answer routed *unicast* on the same port** (found by running the CLI on the Pi against every VLAN-30 host with netmask `255.255.255.255`, which collapses `ip | ~netmask` to the IP itself). Patched the integration with a serial→IP map (`/config/smarteefi_hosts.json`); all 17 entities immediately showed true relay state, matching the probes bit-for-bit, and the false `switch.pooja` ON (a UI toggle that had "succeeded" against a dead socket) self-corrected. IoT-VLAN isolation intact. **Loose ends (both closed 2026-09-02):** (a) ~~the 5 mapped IPs are DHCP leases~~ — all 5 pinned as UniFi static reservations at their mapped addresses (`.112`/`.120`/`.149`/`.206`/`.249`), so `smarteefi_hosts.json` stays valid; (b) ~~actuation (`set-status`) untested~~ — confirmed 2026-09-02, operator toggled a relay from HA and the device switched; (c) push updates (UDP :8890 broadcast) still cannot cross the VLAN, so state lag is up to the 5-min poll. See HANDOVER #43 | **Closed** |
| 42 | **Stabiliser watchdog loose ends** — (a) ~~Telegram alerting dies with Node-RED~~ **Closed 2026-08-29 same day** on operator instruction: token+chat-id copied Pi-side into `~/.config/vu2cpl-shack.env` (mode 600, never printed to a transcript), and both `stabiliser_watch.py` and `flows_guard.py` now read env → env files → Node-RED. Verified by sending a real Telegram with the `/proc` lookup sabotaged. (b) ~~`RAW_MAINS_V` calibration~~ **Closed 2026-08-30** — over 1966 live regulated samples (incl. a full no-PV night) vmax peaked **242.7 V** and **nothing crossed 245 V**; zero false 🟠, and none would have fired at the old `k=3` either. Ceiling now measured, not guessed: **regulated output tops out ≈243 V**. The 08-29 retune (`CONFIRM_DROPOUT` 3→5) was precautionary; it stands. See HANDOVER #42 | **Closed** |
| 41 | ~~**HA Radio dashboard = full Vue-dashboard equivalent**~~ | **Done 2026-08-25** — all phases landed in one day. Phase 1: 7 data-ready cards via 61 MQTT-discovery entities + ping entries. Lightning controls: `rest_command.shack_*` + state-lit ANT/BYPASS toggle scripts. Phase 2: **HA state bridges** for Flex/SPE/LP-700/Rotator/DXCC/RBN (see the "HA state bridges" flow-notes section — 17 nodes, 6 tabs, retained `shack/<subsystem>/state`) + 23 more discovery entities (90 total) + 6 consolidated cards. Rotator card reworked same night on operator feedback ("useless in its current state"): gauge+dead-target replaced by compass markdown (heading° + 16-wind cardinal + live target) **with control** — `input_number.shack_rotator_target` slider + GO/STOP + N/E/S/W preset buttons → scripts `shack_rotator_go`/`shack_rotator_stop` → `rest_command.shack_rotator_go` (`{"hdg": N}` — the endpoint's key is `hdg`, and its handler auto-powers the rotator) / `shack_rotator_stop`. Dashboard = 2 tabs: Radio (operating) / Fleet (monitoring). See HANDOVER #41. |
| 40 | ~~**HA ↔ inverter grid-state disagreement**~~ — HA's `binary_sensor.inverter_grid` and the per-minute voltage log disagreed on a 08-25 outage window; both poll the same client-limited Solarman logger, one likely got a stale/failed read. Decides which source defines outage windows in the utility evidence. See HANDOVER #40 | **Dropped 2026-10-03** |
| 39 | ~~**Retrospective evidence — Solarman cloud export.**~~ Export delivered + analysed 2026-08-25 (`deye_history_report.py`): 32 days, **49 interruptions, 74.3 h without supply, 89% of it between 22:00–06:00**, onset ~4 Aug. **Voltage is not recoverable for that period** — the cloud export has no voltage channel, and the inverter reads downstream of the stabiliser anyway. Over-voltage evidence therefore depends on the forward log, **which closed 2026-08-29 10:09 IST** when the operator brought the stabiliser back online: final true-mains window 25 Aug 13:11 → 29 Aug 10:09 (24.5% of samples >253 V, peak 264.2 V, **zero >270 V**, eight interruptions **none overnight**). **Experiment concluded 2026-08-30 — the nightly pattern did NOT resume with the stabiliser back in circuit** (night 29→30 Aug: 480/480 samples, zero interruptions; five clean nights total). **The stabiliser-trip hypothesis is substantially weakened** — restoring the suspected cause did not restore the effect. Build the BESCOM case on chronic over-voltage plus the interruptions that continue *by day* (six across 29–30 Aug), not on a nightly-trip story the data no longer backs. Highest-value missing piece is now BESCOM's own meter voltage record. See HANDOVER #39. | **Closed 2026-10-03** |
| 36 | ~~**FT8 spots on the RBN Skimmer tab**~~ — waiting on `~/projects/meridian` completion. The VU2CPL feed reached via `vu2cpl.ddns.net:7550` was UberSDR's Aggregator, CW/RTTY-only by design; meridian's dxcluster server speaks the same wire contract and is expected to serve FT8 too. Both `tcp in` nodes follow the DDNS name, so switching servers = repointing the **router's `:7550` port-forward** (operator started that flip to meridian on 2026-07-31 evening) — no Node-RED change needed, login handlers already cover both prompt styles. Remaining: verify spots (incl. FT8) once meridian's decoder pipeline is complete. **2026-09-09: live FT8/FT4 decodes now show on the UberSDR card** via MQTT `ubersdr/metrics/digital_modes/#` (collapsible stream, both dashboards) — #36 stays open only for getting FT8 onto the RBN/cluster telnet path itself. See HANDOVER #36. | **Closed 2026-10-03** | **(#36 closed 2026-10-03: since the 2026-10-01 switch to the Meridian container, `VU2CPL-88` carries FT8 on the telnet path too, about 860 FT8 spots per hour.)**
| 1 | ~~**Move AS3935 antenna outdoors**~~ | **Done 2026-07-31** — enclosure sealed, 18650+TP4056+solar power chain live, shade-mounted, TUN_CAP retuned post-install. Back to its rated ~40 km detection range instead of the indoor few-km limit. See HANDOVER #1. |
| 6 | ~~**Mac SwiftUI app (`~/projects/vu2cpl-shack-app/`)**~~ | **Shelved 2026-07-31** — operator decision, not proceeding for now. Never scaffolded. Spec (5 tabs, build order) kept in "MAC APP" section above in case revisited later. See HANDOVER #6. |
| 35 | ~~**UberSDR Telegram alerting**~~ | **Done 2026-07-31** — receiver offline/back alert wired on `ubersdr_tab`, Manoj-only via the existing shack Telegram bot (same `TELEGRAM_TOKEN`/`TELEGRAM_CHAT_ID` env vars as Lightning/DXCC). See "UberSDR" flow-specific notes below + HANDOVER #35. |
| 31 | ~~**Rotator → WebSocket gateway**~~ | **Done 2026-06-06** — [`vu2cpl/rotator-remote`](https://github.com/vu2cpl/rotator-remote) (Python/Tornado, `:8090`) now owns the Rotor-EZ FTDI port; the Node-RED Rotator tab is a thin ws-client. Bench-verified against the real rotor. `rebuild_pi.sh` Stage 13b installs it (opt-in). Power stays on Tasmota/MQTT. See HANDOVER #31 + SHACK_CHANGELOG 2026-06-06. |
| 34 | ~~**SPE Tune — proper button + indicator reflecting the amp's front-panel TUNE LED.**~~ | **Done 2026-06-19 — confirmed on-amp.** Node-RED + Vue only (spe-remote already decodes + broadcasts `tune_active`): `ws_format_state` emits `tune`; the Tune button's **fill colour toggles** neutral→amber to mirror the LED on both UIs (D1 `#spew-tune-btn`; Vue `btn--blue`↔`btn--amber`), Vue `⚡ TUNE` header chip. Operator ran a real TUNE cycle = button amber while LED lit, clears when done. `v14` also reworded the Vue confirm dialog ("Transmit a low-power tuning carrier within a few seconds to start tuning"). See HANDOVER #34 + SHACK_CHANGELOG 2026-06-19. |

> Canonical TODO list is in **HANDOVER.md "Open follow-ups"**. This
> table is a mirror — re-sync whenever you change one or the other.
> Closed items have full closure notes in HANDOVER (with strikethrough
> + commit hashes) and SHACK_CHANGELOG (with dated entries).

---

## GIT WORKFLOW

```bash
# Save after any Deploy:
nrsave "description"   # stage + commit flows.json (function in ~/.bashrc)
git push

# If you need to commit flows.json manually (rare — e.g. fixing something
# nrsave doesn't cover):
cd ~/.node-red/projects/vu2cpl-shack
git add flows.json
git commit -m "description"
git push

# Rollback:
git revert HEAD                           # safe, keeps history
git checkout <id> -- flows.json           # restore specific version
sudo systemctl restart nodered            # always after manual file changes

# View history:
git log --oneline
```

---

## BACKUP

```bash
TS=$(date +%Y%m%d_%H%M)
tar -czf ~/nr_backup_$TS.tar.gz \
  ~/.node-red/projects/vu2cpl-shack/flows.json \
  ~/.node-red/projects/vu2cpl-shack/nr_dxcc_*.json \
  ~/.node-red/settings.js \
  ~/power_spe_on.py
```

Critical files:
- `flows.json` — main flows
- `nr_dxcc_seed.json` — worked data + per-entity CW/Ph/Data mode data (`dxccModeWorked` key); auto-refreshed daily, also written after QSOs
- `nr_dxcc_blacklist.json` — blocked callsigns
- `~/.node-red/settings.js`
- `~/grid_voltage.csv` — grid voltage evidence log (append-only, never regenerable — it is the only record)

Pi-side scripts already in this repo (canonical paths shown):

| Script in repo | Deployed path on Pi | Purpose |
|----------------|---------------------|---------|
| `as3935_mqtt.py` | `/home/vu2cpl/as3935_mqtt.py` | AS3935 chip daemon — **standby fallback** (ESP32 bridge in [`vu2cpl-as3935-bridge`](https://github.com/vu2cpl/vu2cpl-as3935-bridge) is the live publisher since 2026-05-11; this daemon is `disable`d but kept on disk for failover) |
| `as3935.service` | `/etc/systemd/system/as3935.service` | systemd unit for the AS3935 daemon — **disabled by default**, re-enable with `sudo systemctl enable --now as3935` if the ESP32 fails |
| `as3935_tune.py` | `/home/vu2cpl/as3935_tune.py` | LC-tank TUN_CAP sweep helper |
| `rpi_agent.py` | `/home/vu2cpl/rpi_agent.py` | HTTP reboot/shutdown — `rpi-agent.service` |
| `rpi-agent.service` | `/etc/systemd/system/rpi-agent.service` | systemd unit for rpi_agent |
| `monitor.sh` | `/home/vu2cpl/monitor.sh` (noderedpi4, gpsntp, openwebrxplus, meridianpi5, and since 2026-12-03 the UberSDR box `.109`) | MQTT telemetry cron (every minute): `rpi/<host>/{cpu,mem,temp,disk,uptime,ip,status}`. CPU btop-style from `/proc/stat` and x86 package temp since 2026-12-03 (see Fleet Monitor) |
| `solar_inverter_mqtt.py` (in `vu2cpl/power-management` since 2026-10-27) | `/home/vu2cpl/solar_inverter_mqtt.py` | Deye inverter → retained `shack/solar/inverter` (every minute, user crontab; needs `pip3 install --user pysolarmanv5`; `svc` creds from the same env files as monitor.sh). Also appends `~/grid_voltage.csv` |
| `solar_phases_mqtt.py` (in `vu2cpl/power-management` since 2026-10-27) | `/home/vu2cpl/solar_phases_mqtt.py` on noderedpi4 (`solar-phases.service`) | **Fast per-phase load feed (added 2026-10-19, #55):** holds ONE Solarman connection and every **5 s** reads regs 598-600 (grid V), 586-591 (battery), **650-653 load L1/L2/L3 + total** and **664-667 SmartLoad L1/L2/L3 + total** (map verified against HA's sensors 16:21 IST), publishes retained `shack/solar/phases` `{ts, grid_on, grid_v[3], load[3], smartload[3], ups[3] (= load − smartload), load_total, smartload_total, soc, batt_p_w}`. On a read error it drops and reopens the socket; after 3 consecutive failures the interval doubles up to 20 s (the logger tolerates few clients; HA holds one). Nothing published on failure, so the Vue tile greys out on a stale `ts`. `svc` account via the same two env files as `monitor.sh`; paho-mqtt. `--once --verbose` for a spot check; `journalctl -u solar-phases -f`. The 1-min cron + `grid_voltage.csv` stay as they are — watch the cron's `read_fail` rows as the collision metric |
| `solar-phases.service` (in `vu2cpl/power-management` since 2026-10-27) | `/etc/systemd/system/` on noderedpi4 | systemd unit for the above (User `vu2cpl`, Restart=always); install steps in its header |
| `stabiliser_watch.py` (in `vu2cpl/power-management` since 2026-10-27) | `/home/vu2cpl/stabiliser_watch.py` — **cron removed 2026-08-30 on operator request ("stop monitoring"); script + state + env creds left in place, re-enable with one crontab line: `* * * * * /usr/bin/python3 /home/vu2cpl/stabiliser_watch.py --cron`** | Servo-stabiliser watchdog → **HA's Telegram** (since 2026-11-07, like `mains_alert.py`: power alerts go through HA's `telegram_bot`, and the shack bot's "DXCC alerts" chat carries ham alerts only). Tails `~/grid_voltage.csv`; alerts on transition into **outage** (grid absent 2+ samples — the nightly-cut pattern under test), **dropout** (vmax > `RAW_MAINS_V` 245 V for `CONFIRM_DROPOUT` = **5** consecutive samples = stabiliser out of circuit), or **stale** (no new row 6 min), plus a ✅ recovery. State in `~/.stabiliser_watch.state` so each transition alerts once. Phase *spread* is deliberately not the discriminator — it overlapped completely between regulated and bypassed operation; absolute voltage separates them better (regulated ~230 V vs raw mains 250–264 V). **The confirm count, not the threshold, carries the false-alarm defence:** regulated output hit 242.2 V in its first hour (3.9 V margin at k=3), so k was raised 3→5 — worst sustained regulated reading 238.0 V (+7.0 V) for a night-coverage cost of only 96.7%→95.5%. Raising the threshold instead is far worse (250 V → 75.9% coverage). Re-measure both if the stabiliser is reconfigured. Telegram creds resolve env → shack env files (`/etc/default/vu2cpl-shack`, then `~/.config/vu2cpl-shack.env` which wins — monitor.sh's precedence) → Node-RED's `/proc/<pid>/environ` as fallback, so **alerting survives Node-RED being down** (env-file step added 2026-08-29; `flows_guard.py` got the same). `--status` / `--test` for checks. Added 2026-08-29 |
| `grid_voltage_report.py` (in `vu2cpl/power-management` since 2026-10-27) | run in-place (Mac or Pi) | Turns `grid_voltage.csv` into a utility-facing Markdown report + SVG chart: daily per-phase min/mean/max, night-window section, over-voltage episodes, supply interruptions. Chart is fixed 200–300 V with red "BESCOM off" bands over grid-absent windows (traces break there, since 2026-08-26). Pure stdlib |
| `load_monitor.py` (in `vu2cpl/power-management` since 2026-10-27) | `/home/vu2cpl/bin/load_monitor.py` on **meridianpi5** (`load-monitor.service`) | Live three-phase load page for the inverter at **`http://192.168.1.164:8765/`** (`--open`, `--port`, `--bind 0.0.0.0`): polls HA every 5 s, draws R / Y / B as lines with the 5 kW per-phase limit and the 4.5 kW shedding threshold (3.3 / 2.8 until 2026-10-25), shades grid-off spells, lists geysers that are on; total / essential / SmartLoad series selectable; windows 6 h / 12 h / 24 h / 3 days, server-side thinning to ≤ 1500 points per series (bucket max, peaks survive), history cap 4320 min. Pure stdlib, `HA_URL`/`HA_TOKEN` from `~/.config/vu2cpl-shack.env`; the `PHASES` map encodes the 2026-10-19 input re-landing (R = L1, Y = L2, B = L3). HA history is fetched with an explicit `end_time` (HA otherwise defaults to start + 1 day, which hid everything but one day of the longer windows) and a 180 s request timeout (a real 3-day fetch takes ~10 s). **Runs on meridianpi5 as `load-monitor.service`** (`load_monitor.service`: User `vu2cpl`, `--bind 0.0.0.0 --port 8765`, Restart=always; install steps in its header; `journalctl -u load-monitor -f`) since 2026-10-19 14:35 on Manoj's request ("can we run it from pi? can use pi5 which is idle"). The Mac launchd agent (`load_monitor.plist`) ran 15:06 → 14:35 the same day and is booted out and removed from `~/Library/LaunchAgents`; the repo copy stays as the Mac alternative. **The script reads `HA_URL`/`HA_TOKEN` from `/home/vu2cpl/.config/vu2cpl-shack.env` on that Pi (mode 600), so meridianpi5 is now the second holder of the HA token besides the Mac.** Added 2026-10-19 for the phase-rebalancing work (HANDOVER #55) |
| `deye_history_report.py` (in `vu2cpl/power-management` since 2026-10-27) | run in-place (Mac) | Parses Solarman "PlantsDetails-History" `.xlsx` exports (5-min cloud telemetry, one file per day) into a supply-interruption report + day-by-day timeline SVG + CSV. **No voltage channel exists in that export** — it evidences outages, not over-voltage. Pure stdlib xlsx reader (values are inline, no sharedStrings) |
| `ha_compass_svgs.py` | run in-place (Mac, Samba `config` share mounted) | Regenerates the HA rotator-compass artwork — `rose.svg` + 16 pre-rotated `needle_*.svg` — into HassPi's `config/www/rotator/` (served at `/local/rotator/`). GitHub-dark palette. The compass card's conditional overlays (keyed on `sensor.rotator_sector`) reference these files |
| `ha_discovery_publish.py` | run in-place (Mac) | Publishes the retained MQTT-discovery configs (129 as of 2026-11-07) that create HA's shack entities — AS3935, gpsntp chrony, RPi fleet ×7, UberSDR, **WAN Data** (16 since 2026-11-07: per WAN `sensor.wan_data_wan{1,2}_used` % (whole `shack/wan/wanN` payload as attributes), `_used_gb`, `_download`, `_upload`, `_today`, `_projected`, `_days_left`, `_keep_under`; `expire_after` 2 h; shown in the Radio dashboard's **Fleet** view, section "WAN Data" after Network), Mains Monitor (19 since 2026-11-07: raw V and 10-s peak per phase, Hz, over-voltage, meter link, raw supply; current/kW/kWh/PF enabled since the CTs went in on 2026-11-07) — **via HA's own `mqtt.publish` REST service** (no broker creds needed; HA's `ha` account writes `#`). Needs `HA_URL`/`HA_TOKEN` in `~/.config/vu2cpl-shack.env`. Idempotent — re-run to recreate or adjust entities. Feeds the HA Radio dashboard (`/193-radio`), the Vue-equivalent phase 1 since 2026-08-25 |
| `ha_ws_client.py` | run in-place (Mac) | Minimal stdlib HA **WebSocket** client — takes a JSON list of WS commands on argv, runs them authenticated, prints results. The tool behind Radio-dashboard saves (`lovelace/config` / `lovelace/config/save`), `system_log/list`, entity-registry reads. Needs `HA_URL`/`HA_TOKEN` exported (e.g. from `~/.config/vu2cpl-shack.env`); token never printed. Written 2026-08-25, committed 2026-09-08 |
| `monitor_redpitaya.sh` | `/root/monitor_redpitaya.sh` on the Red Pitaya (`rp-f02054.local` — by name only, the IP drifts) | Fleet telemetry for the Alpine/BusyBox Red Pitaya (Zynq XADC temp) — remember `lbu commit -d` after any change there |
| `power_spe_on.py` | `/home/vu2cpl/power_spe_on.py` | SPE Expert 1.5 KFA power-on via FTDI DTR/RTS toggle |
| `enable_file_context.sh` | `/home/vu2cpl/enable_file_context.sh` | One-time idempotent settings.js patcher to enable Node-RED `localfilesystem` context store |
| `flows_guard.py` | run in-place from the repo (user crontab `--cron` every minute + `.git/hooks/pre-commit` on Pi and Mac clones) | Stale-tab wipe tripwire (critical rule #7) — blocks committing a structurally wiped flows.json; Telegram-alerts within 60 s of a live wipe |
| `flows_guard_middleware.js` | required in-place from the repo by `httpAdminMiddleware` in `~/.node-red/settings.js` | Server-side deploy rejection (critical rule #7) — 400-rejects any `POST /flows` failing the flows_guard invariants before it's written |
| `dashboard_login.js` | required in-place from the repo by `httpNodeAuth` and `ui.ioMiddleware` in `~/.node-red/settings.js`, and by `uibuilder/.config/sioMiddleware.js` | Dashboard login for pages **and** Socket.IO live data (2026-12-25). One password entry lasts 30 days per browser (signed cookie, renewed by use, 2026-12-26). User and hash stay in settings.js. Without it the sockets are open to anyone; if the file is missing Node-RED will not start, so do not move it. |

For a full from-scratch rebuild of this Pi (blank SD card → working
shack), see [`REBUILD_PI.md`](REBUILD_PI.md). For onboarding a
*different* Pi as a fleet member (just telemetry + reboot agent),
see [`DEPLOY_PI.md`](DEPLOY_PI.md).

---

*73 de VU2CPL*
