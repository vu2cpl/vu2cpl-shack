# RX antenna switch: radio inputs — moved into the firmware

**Status: plan, nothing built.** Open item #60 in HANDOVER.md.

The first plan here (2026-11-23) had Node-RED choose a CAT source (FLEX · RGO ONE · AETHER) and send the
frequency to the switch. **Manoj replaced it on 2026-12-02:** everything goes into the switch firmware.

- **Radio 1 and Radio 2** slots. Each slot has its own protocol: UDP (N1MM-style), MQTT, FlexRadio
  API, TCI, rigctld, Kenwood CAT over TCP.
- **Which radio AUTO follows** is chosen on the switch's own pages and on both dashboards.
- **Network:** narrow UniFi firewall rules let the switch (IoT VLAN) reach the sources it must
  connect to.

The full plan is in the firmware repo:
[`vu2cpl/vucg-antenna-switch` → `PLAN-RADIO-INPUTS.md`](https://github.com/vu2cpl/vucg-antenna-switch/blob/main/PLAN-RADIO-INPUTS.md)
(private).

## What changes in this repo

Little, because the firmware does the work. Changing `flows.json` needs Manoj's yes (critical rule #1).

- **`RX switch state`:** no change. It already passes the switch's whole state, so the new `follow`
  and `radios` fields reach both dashboards.
- **`RX switch set HTTP`:** one new branch, `{radio: 1|2}` → `shack/rxswitch/set/radio`, not retained.
- **`/ui` panel and Vue `RxSwitchCard`:** a RADIO row in a fixed place under AUTO,
  `[R1 <name> <MHz>] [R2 <name> <MHz>]`. The followed radio is lit. A radio that is not live is greyed,
  with its link text as the tooltip, and stays clickable.

## Facts behind the decision (checked 2026-12-02, read-only)

UniFi zone rules for the switch's VLAN:

- IoT → Internal: blocked, except MQTT to .169, NTP to .158, and Kindle → HA.
- IoT → Trusted: blocked, except the mains-monitor OTA rule.
- IoT → IoT: blocked.
- Internal → IoT and Trusted → IoT: allowed.

So UDP from a logging PC and MQTT work now. The Flex (TCP 4992), AetherSDR's TCI (TCP 50001 on the Mac)
and the RGO ONE bridge's Kenwood port (TCP 4533) each needed a rule.

**Decided the same day (Manoj):**

- TX from either radio blocks switching.
- The switch gets its own broker account.
- Claude adds the UniFi rules. The three rules were added through the API, all TCP from 192.168.30.133
  only: → 192.168.1.148:4992, → 192.168.10.226:50001, → 192.168.30.191:4533. The vlan-setup repo
  records them.

The Mac's 192.168.10.226 is a DHCP lease, not a reservation.

The Flex power relay being on the IoT VLAN doesn't change this. The relay board gets its command from
the MQTT broker over its own outgoing connection, and no packet goes to the radio.
