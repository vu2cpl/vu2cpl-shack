# DS710+ hardware under Debian + OMV

The NAS (Synology DS710+, `192.168.1.101`) runs Debian 13 + OpenMediaVault 8 since 2026-10-16
(HANDOVER #51). DSM used to drive the front panel. These files do it under Debian.
The rest-server units live in `../restic/nas-debian/`.

| File | Installed as | What it does |
|---|---|---|
| `ds710-microp` | `/usr/local/sbin/ds710-microp` | Sends commands to the front-panel microcontroller; `diskled` sets the bay LEDs; `raid` sets status + bay LEDs from md2's state (run at boot and by shack-health's `nas-md-alert` on every RAID event) |
| `dsm-led-dump.py` | run by hand, Python 2/3 | Read-only register snapshot (ICH9 GPIO, PMBASE, PCI config, IT8720F LDN7), same output under DSM and Debian for diffing |
| `ds710-btnwatch` | `/usr/local/sbin/ds710-btnwatch` | Read-only: prints anything that changes on the UARTs, chipset GPIOs, Super I/O GPIOs, ACPI status or input devices while you press buttons |
| `ds710-buttons` + `ds710-buttons.service` | `/usr/local/sbin/`, `/etc/systemd/system/` (enabled) | Power held ~3 s → long beep + clean power-off. USB copy held ~1 s → logged |
| `ds710-shutdown-hook` | `/usr/lib/systemd/system-shutdown/ds710` | At the very end of shutdown tells the controller `1` (power-off) or `C` (restart), as DSM's kernel does |
| `nas-grub-native` + `99nas-grub-native` | `/usr/local/sbin/`, `/etc/apt/apt.conf.d/` | Installs a GRUB first stage that reads the boot disk with GRUB's own USB driver, so the NAS **boots without a USB keyboard**; the apt hook re-applies it after any package run (a grub-pc upgrade can't undo it) |
| `ds710-fan` + `ds710-fan.service` | `/usr/local/sbin/`, `/etc/systemd/system/` (enabled) | Fan duty from disk + CPU temperature: 30 % floor, DSM's steps up to 99 %, 2 °C hysteresis, 65 % if a reading fails |
| `ds710-leds.service` | `/etc/systemd/system/` (enabled) | Boot: power LED on, eSATA off, then `raid`: status + disk LEDs green, or orange if md2 came up degraded. Shutdown: status off, power LED blinking |

## The microcontroller

Found by reading DSM's own driver (`synobios.ko`, built from `ds710+.c`) off DSM's untouched system
partition, mounted read-only:

- **Port:** the UART at I/O `0x3F8`, which is Debian's `/dev/ttyS0` (DSM numbers it `ttyS1`).
  9600 baud, 8N1, `CLOCAL` (DSM's termios flags `0x8bd`).
- **Framing:** every command is `-` + command. Bare bytes (the format other Synology models use)
  are ignored on this one.
- **Works (tested 2026-10-16):** `8` status green, `LE1`/`LE3` eSATA LED on/off, `3` long beep,
  `R` toggles the controller streaming its ID byte (`1`, about 12 a second); send it again to stop, as DSM does.
- **From DSM's tables, not all tested:** `4`/`5`/`6` power LED on/blink/off, `7` status off,
  `9` green blink, `:` orange, `;` orange blink, `LA2`/`LA3` alarm LED blink/off, `Vnn` fan duty % (tested 2026-10-17)
  (DSM's DS710+ table: 20, 30, 40, 50, 65, 80, 99).
- **Doesn't work:** `2` short beep. The PC speaker isn't wired to the buzzer either.
- **Never send:** `1` (hard power-off) or `V00` (fan stopped). The helper refuses both.

```bash
sudo ds710-microp 8        # status green
sudo ds710-microp ';'      # status orange blinking
sudo ds710-microp LE3      # eSATA LED off
```

## Disk-bay LEDs

Not on the microcontroller. On the DS710+, DSM's `synobios.ko` drives them from chipset (ICH9R)
GPIOs, pin high = LED on. The AHCI enclosure-message path (`sata_syno_ahci_diskled_set`) is the
DS712+'s; synobios never selects it on this model.

| Bay | Green | Orange | Works under Debian |
|---|---|---|---|
| Disk 1 | GPIO16 | GPIO18 | yes, both colours (2026-10-16) |
| Disk 2 | GPIO20 | GPIO32 | **no**: those pins light nothing on this board, although bay 2 worked under DSM |

```bash
sudo ds710-microp diskled 1 green      # or orange / off; "all" for both bays
sudo ds710-microp raid                 # LEDs from md2's live state (see below)
sudo ds710-microp raid --show-degraded 20   # visual test: degraded look for 20 s, then the real state
```

**RAID state on the front panel (2026-10-17, #53d).** `raid` reads `/proc/mdstat` and
`/sys/block/md2/md/dev-*/state`. md2 clean with both members `in_sync` → status steady green and both
bays green. Degraded, not assembled, rebuilding, or a member faulty/missing → status **blinking orange**
and each bay whose disk isn't an in-sync member **orange** (bay 1 = `/dev/disk/by-path/pci-0000:00:1f.2-ata-1`, bay 2 = `…-ata-2`, i.e. ICH9R AHCI ports 1 and 2, so it
follows the slot, not the drive). **Not** the libata `ataN` number: that depends on probe order (the eSATA
chip `01:00.0` has ports too) and moved from ata3/ata4 to ata1/ata2 between two boots on 2026-10-17, which
turned a clean array orange until the helper switched to by-path. Bay 2's LED is weak (above), so on that bay only the status LED is
reliable. `ds710-leds.service` runs it at boot and shack-health's `nas-md-alert` (mdadm's PROGRAM) on every
RAID event, including the daily degraded reminder.

The helper only flips the level bit of a pin the BIOS already made a GPIO output. It refuses
anything else, and never reconfigures a pin. The GPIO base comes from `setpci -s 00:1f.0 48.l`
(`0x480`).

## Still not working

- **Disk 2 LED: same as under DSM, nothing more to do in software.** Booting DSM once (2026-10-16)
  showed HDD 2 dark at idle under DSM too, with DSM driving GPIO20 high and every chipset/Super I/O
  register identical to Debian's (`dsm-led-dump.py`). Under DSM it only flickers faintly green on
  disk access. The LED itself tests fine with a meter, so bay 2's steady-green drive on the board is
  weak. `ds710-microp diskled 2 …` drives exactly DSM's pins (GPIO20 green / GPIO32 orange).
- ~~**Power button and the USB copy button**~~ **work since 2026-10-16.** The controller reports a
  button on ttyS0 only once it's **held**: `0` after ~3 s on power (it also starts blinking the power
  LED), `` ` `` after ~1 s on USB copy. Taps send nothing, and nothing reaches GPIO, ACPI or input
  devices. `ds710-buttons` turns a power hold into a long beep + `systemctl poweroff`. Holding 4 s
  or more is still the hardware hard-off. Copy is only logged (`journalctl -u ds710-buttons`).
  **Power-off needs the shutdown hook:** without telling the controller `1`, it switched the box
  straight back on after a button power-off, and that quick power cycle left the boot stick
  unreadable to GRUB ("failure reading sector 0x802 from hd0", fixed by a cold start). With the
  hook: reboot and button power-off both tested clean (stays off).
- **Fan (2026-10-17):** `-Vnn` works: 30 → 65 → 99 each audibly faster (checked by ear by Manoj), and 30 sounds
  the same as the speed the controller held before, so 30 % is the floor. Nothing on this board reports fan RPM
  (no it87/IT8720F fan inputs under Debian; the controller has no read-back). `ds710-fan.service` sets the duty
  every minute from the hottest data disk (`smartctl -n standby`, every 5 min, never wakes a sleeping disk) and
  the hottest CPU core: 40 % at disk 38 / CPU 58 °C, 50 % at 41 / 63, 65 % at 44 / 68, 80 % at 47 / 72, 99 % at
  50 / 76; down only once 2 °C clear; 65 % if a temperature can't be read. Changes go to the journal
  (`journalctl -t ds710-fan`); `ds710-fan --once` prints readings and the duty without touching anything.
  At normal temps (disks 31-35, CPU 41-49 °C) it stays at 30 %.

## Booting without a keyboard: `nas-grub-native` (2026-10-17, #54)

**The NAS boots with nothing plugged in but the stick** (tested cold from the Ultra Fit 14:02 and warm from a
USB HDD 13:51, both with no keyboard). On this AMIBIOS (08.00.16, 05/21/12) the BIOS's USB disk emulation
stops working part-way into GRUB 2 unless a USB keyboard is present: the BIOS still loads GRUB's core image,
but GRUB's first filesystem read fails ("failure reading sector 0x802", `hd0,msdos1` not found). It's not the
removable bit (a fixed-media USB HDD failed the same way) and not the display. DSM's GRUB 0.97 never hit it.

`nas-grub-native` builds a core image **without `biosdisk`** and with `usb ehci uhci usbms scsi part_msdos ext2
search search_fs_uuid echo sleep terminal usb_keyboard` built in, plus an early config that waits 3 s, finds
root by UUID on GRUB's own USB stack, sets `prefix` and shows `nas: root=… prefix=…` for 5 s; then normal mode
and `grub.cfg` run as usual. The early config may only use simple commands (it runs before `normal.mod`: no
`if`/`for`/`[` — the first attempt used a loop and stopped at a `grub>` prompt). The work dir must be on disk,
not tmpfs (`grub-bios-setup` resolves its device).

```bash
sudo nas-grub-native                 # root disk: install if not already native
sudo nas-grub-native --check         # exit 0 if native AND /boot/grub modules match the installed GRUB
sudo nas-grub-native DISK UUID       # e.g. the spare stick while plugged in after boot
```

**Upgrades:** `grub-pc/install_devices` is empty (`install_devices_empty=true`) so grub-pc's postinst no longer
writes the boot sector, and `DPkg::Post-Invoke` (`99nas-grub-native`) runs `nas-grub-native` after every
dpkg run. Tested: stock `grub-install` → not native → `apt-get install --reinstall grub-pc` → native again.

**Modules (since 2026-12-01):** with `install_devices` empty, a grub-pc *version* upgrade never runs a real
`grub-install`, so `/boot/grub/i386-pc/` kept the old modules while the hook put in a core built from the new
ones (found after 2.12-9+deb13u2 → u4; risk: `grub rescue` with "symbol not found" at the next boot). For the
running root the script now also checks every non-empty `*.mod`/`*.lst` in `/usr/lib/grub/i386-pc/` against
`/boot/grub/i386-pc/` and, if any differ, runs `grub-install --target=i386-pc --no-bootsector` (copies the
modules, never touches the boot sector). `--check` fails on stale modules too. `fdt.lst` is empty and
`grub-install` doesn't copy it, so empty files are skipped. In `DISK UUID` mode (a spare) it only prints a
note: mount the spare and run `grub-install --target=i386-pc --no-bootsector --boot-directory=MNT/boot DISK`.
The Cruzer's modules were synced at its 2026-12-11 re-clone; the USB HDD spare's are still from 2026-10-17.
**Spares:** the Cruzer (…6472) got the native core, the tool, the apt hook and the emptied
`install_devices` at 14:12 (its system is the 09:22 sync; boot-sector backup `/root/cruzer-mbr-gap-20261017.img`
on the Ultra Fit); not boot-tested since. Same fs UUID as the Ultra Fit, so never both in at boot. The USB HDD (WD
WD1600BEVS, UUID `aa326d50…`, 40 GiB root) has the native core and hook, but is bus-powered and was **not
detected at one cold power-on** — fine as a spare, not for unattended use. Boot-sector backups in `/root`
on the HDD: `hdd-mbr-gap-20261017.img`, `ultrafit-mbr-gap-20261017.img`.

## Boot stick: which one, and the headless-boot problem (2026-10-17)

*(Superseded the same afternoon by `nas-grub-native` above: no keyboard is needed any more.)*

**Resolved the same morning (HANDOVER #54):** the cause was the missing USB keyboard, not the stick or the
display. Without a USB keyboard present at boot, GRUB can't read the USB stick; with one, every boot works.
**An HP 330 wireless combo receiver (`03f0:6341`) stays plugged into the NAS for that.** The Ultra Fit was
re-cloned from the Cruzer at 09:21 and booted fine at 09:25, so it is the root again and the **Cruzer is the
current spare**. The NAS powers itself back on when the mains returns (tested after a clean shutdown).
The notes below are the morning's investigation, kept for the record.

- **Running from the Cruzer Fit since 2026-10-17 06:54.** After the move to the rack the Ultra Fit failed to
  boot several times. Read on the running NAS afterwards it is healthy: `e2fsck -fn` clean and all 30.75 GB
  read with `dd iflag=direct`, no I/O errors, no USB resets. Its old GRUB error ("failure reading sector
  0x802" = the ext4 superblock, the first thing GRUB reads) is a BIOS-level read failure. Likely cause: this
  2010 AMIBIOS's USB boot support and a USB 3 stick; the Cruzer is USB 2. The Ultra Fit (…4094) is now the
  out-of-date one (it lacks everything after 06:30 on 10-17) and must not be booted as is.
- **It does not boot headless.** With monitor + keyboard unplugged, a reboot never reached Linux (no ARP
  reply, power LED left blinking, no journal), even from the Cruzer; with both plugged in it booted at
  once. A hot-plugged monitor stays blank, so the stopping point wasn't seen. Under DSM the box always
  booted headless, so it is this BIOS + USB-stick boot path. Next test: keyboard only, to decide between a
  USB keyboard emulator / any cheap USB keyboard left plugged in and a VGA dummy plug. Until then **keep a
  keyboard and monitor connected** (or expect a manual boot after every power cut).

## Re-cloning the spare boot stick

**Since 2026-10-17 09:25 the Ultra Fit (…4094) is the root again and the Cruzer Fit (…6472) is the spare,
re-synced 09:22 (it was the root 06:54-09:20).** Last clone direction was Cruzer → Ultra Fit; next time it's
Ultra Fit → Cruzer with the same steps.

The spare is the SanDisk **Cruzer Fit** (serial …6472, kept in the drawer with the Synology module).
It holds the original 2026-10-16 13:02 install: `sdX1` root plus an unused swap partition `sdX5`.
Its root filesystem has the **same UUID** as the Ultra Fit's (`c6160f5b…`), so it can boot in its
place, and the two must never be in at boot together. Re-clone it after any real change to the
system. Last re-cloned **2026-12-11 17:25** (after a clean reboot onto kernel 6.12.121; OMV 8.8.2-1,
rest-server 0.15.0, the quiet-mdcheck `nas-md-alert`; native core + modules verified; 2 min 8 s).

Live, with no downtime, on the running NAS (plug the Cruzer in *after* boot):

```bash
lsblk -dno NAME,MODEL                       # find the Cruzer, e.g. sdd; use the device path, never the UUID
sudo mkdir -p /mnt/rootsrc /mnt/spare
sudo mount --bind / /mnt/rootsrc
sudo mount --make-private /mnt/rootsrc      # MUST come before mounting the spare (see below)
sudo mount -o remount,bind,ro /mnt/rootsrc
sudo mount /dev/sdd1 /mnt/spare
sudo systemd-run --unit=spare-clone rsync -aHAXS --numeric-ids --delete --delete-excluded \
    "--exclude=/mnt/*" /mnt/rootsrc/ /mnt/spare/          # ~2.5 min; survives the ssh session
sudo grub-install --target=i386-pc --no-bootsector --boot-directory=/mnt/spare/boot /dev/sdd   # modules only
sudo nas-grub-native /dev/sdd c6160f5b-8f8a-4ac1-af5e-f55ae8e98b1b    # keyboard-free core (never the stock one)
sudo nas-grub-native --check /dev/sdd c6160f5b-8f8a-4ac1-af5e-f55ae8e98b1b
sync; sudo umount /mnt/spare /mnt/rootsrc; sudo rmdir /mnt/spare /mnt/rootsrc
```

Then pull the Cruzer.

- **OMV performance graphs (Diagnostics → Performance statistics):** off from the 16 Oct setup until
  2026-10-22, when Manoj switched them on (System → Monitoring). The RRD data lives in the writecache
  overlay in RAM and reaches the stick only at a clean shutdown, so a power cut loses the graph history
  since boot — expected, not a fault.
- **Why the bind mount:** it shows the root filesystem as it is on the stick, without OMV's
  writecache overlays (`/var/log`, apt, rrd, monit) on top.
- **Why `--make-private`:** `/` is a *shared* mount under systemd. Without it, mounting the spare
  also appears inside the bind (`/mnt/rootsrc/mnt/spare`), and rsync copies the spare into itself.
  That happened on 2026-10-16: 8.9 GB of junk before it was stopped.
- **Why `--no-bootsector` + `nas-grub-native`** (2026-12-01): a plain `grub-install` writes the stock core,
  which needs a USB keyboard to boot on this BIOS. Copy the modules only, then put the native core on.
- **Why `systemd-run`:** a backgrounded `nohup` rsync was still killed by SIGHUP when the ssh session
  closed.
- While the Cruzer is plugged in, `/dev/disk/by-uuid/c6160f5b…` points at whichever stick appeared
  last. The running system is unaffected, but don't reboot until it's out.
