#!/bin/bash
# Broker: prefer an existing env var, then the shack env file, then localhost.
# /etc/default/vu2cpl-shack is written by rebuild_pi.sh Stage 9 (MQTT_BROKER=<ip>).
# Cron doesn't load systemd EnvironmentFile, so we source it ourselves.
if [ -z "$MQTT_BROKER" ] && [ -f /etc/default/vu2cpl-shack ]; then
    . /etc/default/vu2cpl-shack
fi
# Per-user override, for hosts where /etc/default is not writable without a
# sudo password. Holds MQTT_USER/MQTT_PASS (and optionally MQTT_BROKER);
# keep it chmod 600. Values here win over the /etc file.
if [ -f "$HOME/.config/vu2cpl-shack.env" ]; then
    . "$HOME/.config/vu2cpl-shack.env"
fi
BROKER="${MQTT_BROKER:-127.0.0.1}"
ID=$(hostname)

# MQTT auth (optional): set MQTT_USER / MQTT_PASS in /etc/default/vu2cpl-shack
# (the same file that carries MQTT_BROKER, sourced above). Empty MQTT_USER ⇒
# anonymous connect, backward-compatible until the broker sets
# allow_anonymous false. The shack account for these publishers is 'svc'.
AUTH=""
[ -n "$MQTT_USER" ] && AUTH="-u $MQTT_USER -P $MQTT_PASS"

# CPU %: how busy the whole box is, counted the way btop counts it:
# 100 x (1 - (idle + iowait) / total) from the first line of /proc/stat
# (user nice system idle iowait irq softirq steal; guest time is already
# inside user). Averaged since the previous run (cron = every minute).
# The previous reading is kept in /dev/shm (tmpfs), so nothing is written
# to the SD card. With no usable previous reading (first run after a boot,
# or the last run was more than 5 min ago), a 1-second sample is used.
# Until 2026-12-03 this was the 'us' field of one `top -bn1` frame: user
# time only, so system and interrupt time were missing (40% on the UberSDR
# box while btop showed 64%).
read_stat() { awk '/^cpu /{print $2+$3+$4+$5+$6+$7+$8+$9, $5+$6; exit}' /proc/stat; }
CPU_STATE=""
[ -d /dev/shm ] && [ -w /dev/shm ] && CPU_STATE="/dev/shm/monitor_cpu.$(id -u)"
PREV=""
if [ -n "$CPU_STATE" ] && [ -f "$CPU_STATE" ] && [ -z "$(find "$CPU_STATE" -mmin +5)" ]; then
    PREV=$(cat "$CPU_STATE")
fi
NOW=$(read_stat)
if [ -z "$PREV" ]; then
    PREV=$NOW
    sleep 1
    NOW=$(read_stat)
fi
[ -n "$CPU_STATE" ] && echo "$NOW" > "$CPU_STATE"
CPU=$(echo "$PREV $NOW" | awk '{dt=$3-$1; di=$4-$2; if (dt>0) printf "%.0f", (1-di/dt)*100; else print 0}')

MEM=$(free | awk '/Mem:/ {printf "%.0f", $3/$2 * 100}')

# CPU temperature. A Pi has one zone (zone0, cpu-thermal). On an Intel x86
# box the CPU package sensor is its own zone of type x86_pkg_temp, and zone0
# is often an ACPI board sensor that reads far too low (16.8 C on the
# UberSDR box against 55 C for the package), so use x86_pkg_temp when present.
TZONE=/sys/class/thermal/thermal_zone0
for z in /sys/class/thermal/thermal_zone*; do
    if [ "$(cat "$z/type" 2>/dev/null)" = "x86_pkg_temp" ]; then TZONE=$z; break; fi
done
TEMP=$(awk '{printf "%.1f", $1/1000}' "$TZONE/temp")
DISK=$(df / | awk 'NR==2 {print $5}' | tr -d '%')

# Uptime: use uptime -p if available, fallback to /proc/uptime seconds
UPTIME=$(uptime -p 2>/dev/null | sed 's/up //')
if [ -z "$UPTIME" ]; then
    UPTIME=$(awk '{print int($1)}' /proc/uptime)
fi

# IP: get only the first IP, trimmed cleanly
IP=$(hostname -I | awk '{print $1}' | tr -d '[:space:]')

mosquitto_pub -h $BROKER $AUTH -t "rpi/$ID/cpu"    -m "$CPU"
mosquitto_pub -h $BROKER $AUTH -t "rpi/$ID/mem"    -m "$MEM"
mosquitto_pub -h $BROKER $AUTH -t "rpi/$ID/temp"   -m "$TEMP"
mosquitto_pub -h $BROKER $AUTH -t "rpi/$ID/disk"   -m "$DISK"
mosquitto_pub -h $BROKER $AUTH -t "rpi/$ID/uptime" -m "$UPTIME"
mosquitto_pub -h $BROKER $AUTH -t "rpi/$ID/ip"     -m "$IP"
mosquitto_pub -h $BROKER $AUTH -t "rpi/$ID/status" -m "online"
