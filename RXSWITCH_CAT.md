# RX antenna switch: radio inputs — moved into the firmware

**Status: built and tested (2026-12-02).** Firmware: 5.0.2-cpl.5, Kenwood CAT over TCP in cpl.6, rigctld in cpl.9, TCI in cpl.10; all six protocols tested on the switch. It runs cpl.13 since 23:49 (cpl.11: UDP port and timeout per radio, an "in use" tick per port; cpl.12: help text; cpl.13: the FlexRadio link subscribes after the radio's H line and checks the replies). Dashboard part built the same day (Vue v65). Open item #60 in
HANDOVER.md.

The switch runs cpl.5 with Radio 1 = the FLEX-6600's own API (192.168.1.148, slice Active) and Radio 2 =
UDP. It reads 28.074 MHz and sees each FT8 transmit. Manoj turned AUTO on and set Radio 2 to the RGO ONE over MQTT the same afternoon. Since the same evening the switch has its own broker
account `rxswitch`, and Radio 2 reads the RGO ONE bridge over MQTT. Kenwood CAT over TCP was added the same
evening (cpl.6) and read the bridge's port 4533; rigctld (cpl.9) and TCI (cpl.10) followed, and both were tested
on the switch that night (rigctld against Hamlib's dummy rig on the Mac, TCI against AetherSDR).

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

## What changed in this repo (built 2026-12-02, Manoj's yes; `5a059af`, `34e1b9b`)

Little, because the firmware does the work.

- **`RX switch state`:** no change. It already passes the switch's whole state, so the new `follow`
  and `radios` fields reach both dashboards.
- **`RX switch set HTTP`:** one new branch, `{radio: 1|2}` → `shack/rxswitch/set/radio`, not retained.
- **`/ui` panel and Vue `RxSwitchCard`:** a RADIO row in a fixed place under AUTO,
  `[R1 <name> <MHz>] [R2 <name> <MHz>]`. The followed radio is lit. A radio that is not live is greyed,
  with its link text as the tooltip, and stays clickable.
- **Grey the port buttons on `txLock` as well as `ptt`.** Both dashboards grey them on `ptt` (the
  switch's PTT input) only. Since cpl.5 the switch also refuses changes while a radio reports TX
  (`txLock`), so during an FT8 transmit a click is refused and the dial stays put, without the greying.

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

The Mac's 192.168.10.226 was a DHCP lease when the rules were added; it is a UniFi reservation since the
same day.

The Flex power relay being on the IoT VLAN doesn't change this. The relay board gets its command from
the MQTT broker over its own outgoing connection, and no packet goes to the radio.
