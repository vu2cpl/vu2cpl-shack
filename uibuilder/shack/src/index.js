/* === VU2CPL Shack — Vue 3 app ===
   - Subscribes to uibuilder messages from Node-RED
   - Mounts the dashboard with the merged Lightning + AS3935 card as the first widget
   - All cards are collapsible. Default state per card.
   - Responsive via CSS Grid auto-fit (in index.css)
*/

const { createApp, ref, reactive, computed, watch, onMounted, onUnmounted } = Vue;

// =====================================================================
// Build version stamp (visible in TopBar — distinguishes "code didn't
// load" from "code loaded but signal broken" without DevTools).
// Bump this on every deploy that touches connection logic.
// =====================================================================
window.__shackBuild = 'v74 · 2026-12-25 Build number always shown in the top bar';

// =====================================================================
// Station hardware config — which cards appear on the dashboard.
// rebuild_pi.sh Stage 13 flips these to false for hardware you don't
// have (dependency-checked there). Set any to false by hand to hide a
// card; set back to true to restore it. Nothing is deleted — a hidden
// card's component + data plumbing stay intact, just unrendered.
//   flex      FlexRadio          spe      SPE amplifier
//   lp700     LP-700/LP-500      rotator  Rotator
//   lightning Lightning/AS3935   power    Tasmota power strips
//   solar     Solar/space wx     dxcc     DXCC tracker
//   rbn       RBN skimmer mon    rpi      Fleet monitor (Pis + other hosts)
//   network   Internet monitor   gpsntp   GPS NTP server card
// =====================================================================
const CARDS = {
  flex:      true,
  lp700:     true,
  spe:       true,
  rotator:   true,
  lightning: true,
  power:     true,
  solar:     true,
  dxcc:      false,  // disabled 2026-08-27 with the DXCC Tracker flow tab
  dxca:      true,   // 2026-11-07: DXCA's MQTT status (flow tab "DXCA"); read-only
  rbn:       true,
  rpi:       true,
  network:   true,
  router:    true,   // 2026-12-25: UniFi gateway usage per WAN and per device (shack/router/state)
  wan:       true,   // 2026-11-07: WAN1/WAN2 data usage vs the ISP caps (shack/wan/*)
  gpsntp:    true,
  ubersdr:   true,
  openwebrx: true,
  outlets:   true,   // 2026-11-17: Smarteefi shack outlets, on their own "Outlets" tab (not the main grid)
  rxswitch:  true,   // 2026-11-23: RA0SMS 8:1 RX antenna switch (shack/rxswitch), port buttons + AUTO
};

// =====================================================================
// Connection-status heartbeat — MULTI-PATH (belt and braces).
// =====================================================================
// Goal: pill = GREEN iff ANY of these signals fire within LIVE_WINDOW_MS.
// One of them is bound to work on every browser/PWA combo.
//
// Diagnostic counters exposed on window.__shackPaths so the OFFLINE
// pill can show *which* path is firing (or not firing) on a device
// without needing DevTools.
window.__shackLastMsgAt = 0;
window.__shackPaths = {
  wrapInstalled: false,        // did the onTopic monkey-patch take?
  onTopicBumps: 0,             // count of msgs via wrapped onTopic
  onChangeMsgBumps: 0,         // count via uibuilder.onChange('msg', …)
  domUibMsgBumps: 0,           // count via document 'uibuilder:msg'
  domStdMsgBumps: 0,           // count via document 'uibuilder:stdMsgReceived'
  ioConnectedSeen: null,       // last value of uibuilder.ioConnected
  uibuilderVersion: null
};

function __shackBump(pathKey) {
  return function(_msg) {
    window.__shackLastMsgAt = Date.now();
    if (pathKey && pathKey in window.__shackPaths) window.__shackPaths[pathKey]++;
  };
}

(function installAllPaths() {
  if (typeof uibuilder === 'undefined') {
    console.warn('[shack] uibuilder global not present — all heartbeat paths skipped');
    return;
  }
  window.__shackPaths.uibuilderVersion = uibuilder.version || '?';

  // Path A: wrap uibuilder.onTopic so every per-card callback bumps.
  if (typeof uibuilder.onTopic === 'function') {
    try {
      const origOnTopic = uibuilder.onTopic.bind(uibuilder);
      const wrapped = function(topic, cb) {
        return origOnTopic(topic, function(msg) {
          __shackBump('onTopicBumps')(msg);
          try { cb(msg); } catch (e) { console.error('[shack] onTopic(' + topic + ') handler threw:', e); }
        });
      };
      // Try plain assignment first; fall back to defineProperty if non-writable
      uibuilder.onTopic = wrapped;
      if (uibuilder.onTopic !== wrapped) {
        Object.defineProperty(uibuilder, 'onTopic', { value: wrapped, writable: true, configurable: true });
      }
      window.__shackPaths.wrapInstalled = (uibuilder.onTopic === wrapped);
    } catch (e) { console.error('[shack] onTopic wrap failed:', e); }
  }

  // Path B: uibuilder.onChange('msg', cb) — documented v7 API for all incoming msgs.
  try { uibuilder.onChange && uibuilder.onChange('msg', __shackBump('onChangeMsgBumps')); } catch (e) {}

  // Path C: uibuilder.onChange('ioConnected', cb) — flips connected flag directly.
  try {
    uibuilder.onChange && uibuilder.onChange('ioConnected', function(v) {
      window.__shackPaths.ioConnectedSeen = !!v;
      if (v) __shackBump('onChangeMsgBumps')();   // count as a heartbeat too
    });
  } catch (e) {}

  // Path D + E: DOM events fired for every msg in v7 (event names vary by build).
  document.addEventListener('uibuilder:msg',             __shackBump('domUibMsgBumps'));
  document.addEventListener('uibuilder:stdMsgReceived',  __shackBump('domStdMsgBumps'));

  console.log('[shack] heartbeat paths installed; build', window.__shackBuild,
              '· uibuilder', window.__shackPaths.uibuilderVersion,
              '· wrap', window.__shackPaths.wrapInstalled);
})();

// --- Helper: relative time formatter ---
function relTime(epochMs) {
  if (!epochMs) return '—';
  const sec = Math.max(0, Math.floor((Date.now() - epochMs) / 1000));
  if (sec < 60)    return sec + 's ago';
  if (sec < 3600)  return Math.floor(sec / 60) + 'm ago';
  if (sec < 86400) return Math.floor(sec / 3600) + 'h ago';
  return Math.floor(sec / 86400) + 'd ago';
}

// === Lightning + AS3935 merged card ===
const LightningCard = {
  template: `
    <div class="card">
      <div class="card__header" @click="expanded = !expanded">
        <span class="chev">{{ expanded ? '▼' : '▶' }}</span>
        <span>Lightning Protection</span>
        <span v-if="!expanded" class="summary">
          <span v-if="state.bypassActive" :style="{color:'var(--amber-fg)'}">🔕 BYPASS</span>
          <span v-if="state.bypassActive">·</span>
          <span class="ant-chip"
                :style="{color: state.antennaOn ? 'var(--green)' : 'var(--red)', fontWeight:700}"
                @click.stop="action('antennaToggle')"
                :title="state.antennaOn ? 'Click to disconnect antenna' : 'Click to reconnect antenna'">
            {{ state.antennaOn ? 'ANT ON' : 'ANT OFF' }}
          </span>
          <template v-if="state.closestKm != null">
            <span>·</span>
            <span :style="{color: closestKmColor, fontWeight:700}">{{ state.closestKm }}km</span>
          </template>
        </span>
      </div>

      <div class="card__body" :class="{ 'is-collapsed': !expanded }">

        <!-- Bypass banner (only when bypass active) -->
        <div v-if="state.bypassActive" class="banner">
          <span class="ico">🔕</span>
          <span style="flex:1;">BYPASS ACTIVE — strikes alert &amp; log only, no auto-disconnect</span>
          <span>expires in {{ bypassRemain }}</span>
        </div>

        <!-- AS3935 rebooting banner -->
        <div v-if="rebooting" class="banner banner--blue">
          <span class="ico">⟳</span>
          <span style="flex:1;">AS3935 REBOOTING — bridge will be back online in a few seconds</span>
          <span>{{ rebootElapsed }}s</span>
        </div>

        <!-- Action buttons -->
        <div style="display:flex;gap:6px;">
          <button class="btn" :class="state.antennaOn ? 'btn--green' : 'btn--red'"
                  style="flex:1;" @click="action('antennaToggle')">{{ state.antennaOn ? 'ANTENNA ON' : 'ANTENNA OFF' }}</button>
          <button class="btn" :class="state.bypassActive ? 'btn--amber' : 'btn--ghost'"
                  style="flex:1;" @click="action('bypassToggle')">BYPASS {{ state.bypassActive ? 'ON' : 'OFF' }}</button>
        </div>

        <!-- AS3935 status line -->
        <div class="statusline">
          <span :style="{ color: state.as3935Status === 'ready' ? 'var(--green)' : 'var(--red)' }">●</span>
          <strong>AS3935</strong>
          <span>{{ state.as3935Status === 'ready' ? '✓ READY' : 'OFFLINE' }}</span>
          <span v-if="state.uptime">UP <strong>{{ state.uptime }}</strong></span>
          <span v-if="state.vbat != null">🔋 <strong>{{ (state.vbat/1000).toFixed(2) }}V</strong></span>
        </div>

        <!-- AS3935 counters row -->
        <div class="statusline">
          <span>⚡ Lightning <strong style="color:var(--blue)">{{ state.counters?.lightning ?? '—' }}</strong></span>
          <span>⚠ Disturber <strong style="color:var(--amber)">{{ state.counters?.disturber ?? '—' }}</strong></span>
          <span>📡 Noise <strong>{{ state.counters?.noise ?? '—' }}</strong></span>
          <span>IRQ <strong>{{ state.counters?.irq ?? '—' }}</strong></span>
        </div>

        <!-- Stats grid — operational stats only.
             Callsign + Grid live in the top bar; Threshold + Reconnect
             live in the Thresholds section below alongside their sliders;
             Antenna ON/OFF lives in the collapsed header summary. -->
        <dl class="stats">
          <dt>Total strikes</dt>        <dd>{{ state.totalStrikes ?? 0 }}</dd>
          <dt>&lt;40 / &lt;50 / &gt;50</dt> <dd>{{ state.lt40 ?? 0 }} / {{ state.lt50 ?? 0 }} / {{ state.gt50 ?? 0 }}</dd>
          <dt>Closest</dt>              <dd>{{ state.closestKm != null ? state.closestKm + ' km' : '—' }}</dd>
        </dl>

        <!-- AS3935 live tiles -->
        <div class="tiles">
          <div class="tile">
            <div class="tile__lbl">Distance</div>
            <div class="tile__val">{{ state.as3935Distance ?? '—' }}<span style="font-size:var(--fs-xs);color:var(--muted)"> km</span></div>
          </div>
          <div class="tile">
            <div class="tile__lbl">Energy</div>
            <div class="tile__val" style="color:var(--amber)">{{ state.as3935Energy ?? '—' }}</div>
          </div>
          <div class="tile">
            <div class="tile__lbl">Event</div>
            <div class="tile__val">{{ as3935EventIcon }}</div>
          </div>
          <div class="tile">
            <div class="tile__lbl">Last seen</div>
            <div class="tile__val" style="font-size:var(--fs-sm);color:var(--muted)">{{ lastSeen }}</div>
          </div>
        </div>

        <!-- CAPE (compact) -->
        <div class="statusline">
          <span>CAPE</span>
          <strong :style="{color: capeColor}">{{ state.cape != null ? state.cape + ' J/kg' : '—' }}</strong>
          <span v-if="state.omState" style="color:var(--muted)">· OM state: {{ state.omState }}</span>
        </div>

        <!-- Collapsible: Thresholds -->
        <div class="section">
          <div class="section__header" @click="sec.thresholds = !sec.thresholds">
            <span class="chev">{{ sec.thresholds ? '▼' : '▶' }}</span>
            <span>Thresholds</span>
          </div>
          <div class="section__body" :class="{ 'is-collapsed': !sec.thresholds }">
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
              <label style="font-size:var(--fs-sm);">
                Disconnect: <strong style="color:var(--accent)">{{ state.thresholdKm ?? 40 }} km</strong>
                <input type="range" min="10" max="80" :value="state.thresholdKm ?? 40"
                       @change="action('setThreshold', $event.target.valueAsNumber)" style="width:100%">
              </label>
              <label style="font-size:var(--fs-sm);">
                Reconnect: <strong style="color:var(--accent)">{{ state.reconnectMin ?? 20 }} min</strong>
                <input type="range" min="5" max="60" :value="state.reconnectMin ?? 20"
                       @change="action('setReconnect', $event.target.valueAsNumber)" style="width:100%">
              </label>
            </div>
          </div>
        </div>

        <!-- Collapsible: AS3935 Tunables (touch-friendly steppers + pill toggles) -->
        <div class="section">
          <div class="section__header" @click="sec.tunables = !sec.tunables">
            <span class="chev">{{ sec.tunables ? '▼' : '▶' }}</span>
            <span>AS3935 Tunables</span>
          </div>
          <div class="section__body" :class="{ 'is-collapsed': !sec.tunables }">

            <!-- 4 rows: numeric (left) + paired enum (right). Click a label to reveal help. -->
            <div v-for="(row, i) in tunableRows" :key="i">
              <div class="tun-row">
                <span class="tun-lbl" @click="toggleHelp('num-'+i)">{{ row.num.lbl }} <span class="help-mark">?</span></span>
                <span class="tun-range">{{ row.num.min }}–{{ row.num.max }}</span>
                <button class="tun-step" :disabled="(state.tunables?.[row.num.key] ?? row.num.min) <= row.num.min"
                        @click="step(row.num.key, -1, row.num.min, row.num.max)">−</button>
                <span class="tun-val">{{ state.tunables?.[row.num.key] ?? '—' }}</span>
                <button class="tun-step" :disabled="(state.tunables?.[row.num.key] ?? row.num.max) >= row.num.max"
                        @click="step(row.num.key, +1, row.num.min, row.num.max)">+</button>

                <!-- Paired enum on the right -->
                <span class="tun-enum-lbl" @click="toggleHelp('enum-'+i)">{{ row.enum.lbl }} <span class="help-mark">?</span></span>
                <button v-for="opt in row.enum.options" :key="String(opt.v)"
                        class="pill"
                        :class="{ 'pill--active': String(state.tunables?.[row.enum.key]) === String(opt.v) }"
                        @click="action('setTunable', opt.v, row.enum.key)">
                  {{ opt.label }}
                </button>
              </div>
              <!-- Help text rows (revealed on label click) -->
              <div v-if="activeHelp === 'num-'+i"  class="tun-help">{{ row.num.tip }}</div>
              <div v-if="activeHelp === 'enum-'+i" class="tun-help">{{ row.enum.tip }}</div>
            </div>

            <div style="font-size:var(--fs-xs);color:var(--muted);margin-top:4px;">
              Tap a value to apply. Bridge republishes status after each change.
            </div>
          </div>
        </div>

        <!-- Collapsible: Maintenance (with confirms + countdown) -->
        <div class="section">
          <div class="section__header" @click="sec.maint = !sec.maint">
            <span class="chev">{{ sec.maint ? '▼' : '▶' }}</span>
            <span>AS3935 Maintenance</span>
          </div>
          <div class="section__body" :class="{ 'is-collapsed': !sec.maint }">
            <div style="display:grid;grid-template-columns:repeat(5,1fr);gap:3px;">
              <button class="btn btn--blue"  @click="doRepublish()">{{ ackLabel('republish', 'Republish') }}</button>
              <button class="btn btn--amber" :disabled="calibCountdown > 0"
                      @click="doCalibrate()">{{ calibCountdown > 0 ? calibCountdown + 's' : ackLabel('calib', 'Calibrate') }}</button>
              <button class="btn btn--green" @click="doQueryBattery()">{{ ackLabel('battery', 'Battery') }}</button>
              <button class="btn btn--amber" @click="doReboot()">Reboot</button>
              <button class="btn btn--red"   @click="doFactoryReset()">Factory Reset</button>
            </div>
          </div>
        </div>

        <!-- Collapsible: Test Injects -->
        <div class="section">
          <div class="section__header" @click="sec.test = !sec.test">
            <span class="chev">{{ sec.test ? '▼' : '▶' }}</span>
            <span>Test Injects (bench only)</span>
          </div>
          <div class="section__body" :class="{ 'is-collapsed': !sec.test }">
            <div style="display:grid;grid-template-columns:repeat(5,1fr);gap:3px;">
              <button class="btn btn--red"   @click="testInject('near')">{{ ackLabel('test-near', '⚡ Near') }}</button>
              <button class="btn btn--amber" @click="testInject('far')">{{ ackLabel('test-far', '⚡ Far') }}</button>
              <button class="btn btn--green" @click="testInject('oor')">{{ ackLabel('test-oor', '⚡ OOR') }}</button>
              <button class="btn btn--blue"  @click="testInject('disturber')">{{ ackLabel('test-disturber', '⚠ Dist') }}</button>
              <button class="btn btn--blue"  @click="testInject('noise')">{{ ackLabel('test-noise', '📡 Noise') }}</button>
            </div>
          </div>
        </div>

        <!-- Event log -->
        <div style="font-size:var(--fs-xs);color:var(--muted);text-transform:uppercase;letter-spacing:0.3px;margin-top:4px;">
          Event Log · times IST
        </div>
        <div style="font-family:var(--font-mono);font-size:var(--fs-xs);line-height:1.5;max-height:120px;overflow-y:auto;color:var(--muted);">
          <div v-for="(ev, i) in state.eventLog" :key="i" v-html="ev"></div>
          <div v-if="!state.eventLog || state.eventLog.length === 0" style="font-style:italic;">No events yet</div>
        </div>
      </div>
    </div>
  `,
  setup() {
    const expanded = ref(false);
    const sec = reactive({
      thresholds: false,
      tunables:   false,
      maint:      false,
      test:       false
    });
    const state = reactive({
      bypassActive: false,
      bypassExpiresAt: null,
      callsign: 'VU2CPL',
      grid: 'MK83TE',
      thresholdKm: 40,
      reconnectMin: 20,
      totalStrikes: 0,
      lt40: 0, lt50: 0, gt50: 0,
      closestKm: null,
      antennaOn: true,
      as3935Status: null,
      as3935Distance: null,
      as3935Energy: null,
      as3935Event: null,
      as3935LastTs: null,
      nf: null, uptime: null, irq: null, vbat: null,
      cape: null, omState: null,
      tunables: {},
      eventLog: []
    });

    // Refresh relative-time labels every 30s
    const tick = ref(0);
    setInterval(() => { tick.value++; }, 30_000);

    const bypassRemain = computed(() => {
      tick.value;
      if (!state.bypassExpiresAt) return '—';
      const rem = Math.max(0, state.bypassExpiresAt - Date.now());
      const mm = String(Math.floor(rem / 60_000)).padStart(2, '0');
      const ss = String(Math.floor((rem % 60_000) / 1000)).padStart(2, '0');
      return mm + ':' + ss;
    });
    const lastSeen = computed(() => { tick.value; return relTime(state.as3935LastTs); });
    const as3935EventIcon = computed(() => {
      switch (state.as3935Event) {
        case 'lightning': return '⚡';
        case 'disturber': return '⚠';
        case 'noise':     return '📡';
        default:          return '—';
      }
    });
    const capeColor = computed(() => {
      if (state.cape == null) return 'var(--muted)';
      if (state.cape >= 2500) return 'var(--red)';
      if (state.cape >= 800)  return 'var(--amber)';
      return 'var(--green)';
    });
    // Colour of the "closest strike" pill in the collapsed summary
    const closestKmColor = computed(() => {
      const km = state.closestKm;
      if (km == null) return 'var(--muted)';
      if (km < 10)  return 'var(--red)';     // close — would auto-disconnect
      if (km < 25)  return 'var(--amber)';   // medium
      return 'var(--green)';                 // far — informational
    });

    // Receive messages from Node-RED via uibuilder
    onMounted(() => {
      // Card-specific channel: topic === 'lightning'
      uibuilder.onTopic('lightning', (msg) => {
        console.log('[shack] lightning msg received:', msg);
        if (msg && msg.payload && typeof msg.payload === 'object') {
          Object.assign(state, msg.payload);
        }
      });
      // Catch-all debug: log every uibuilder msg so we can see what arrives
      uibuilder.onChange('msg', (msg) => {
        console.log('[shack] msg(any topic):', msg && msg.topic, msg);
      });
    });

    // List of numeric tunables (rendered as −/+ steppers)
    const numericTunables = [
      { key: 'nf',      lbl: 'Noise',     tip: 'Noise Floor (NF) — threshold below which the chip ignores noise. Range 0–7.', min: 0, max:  7 },
      { key: 'wdth',    lbl: 'Watchdog',  tip: 'Watchdog Threshold (WDTH) — filters out very brief spikes. Range 0–15.',     min: 0, max: 15 },
      { key: 'srej',    lbl: 'Spike Rej', tip: 'Spike Rejection (SREJ) — pattern-match strictness vs lightning waveform. Range 0–15.', min: 0, max: 15 },
      { key: 'tun_cap', lbl: 'Tune Cap',  tip: 'Antenna LC tuning capacitor (TUN_CAP) — adjusts antenna resonance toward 500 kHz. Range 0–15.', min: 0, max: 15 }
    ];

    // List of enum-ish tunables (rendered as pill toggle groups, inline)
    const enumTunables = [
      { key: 'afe_gb', lbl: 'Gain', tip: 'Analog Front-End gain (AFE_GB). Indoor = high gain (weak signals), Outdoor = low gain (strong signals).', options: [
        { v: 'indoor',  label: 'IN'  },
        { v: 'outdoor', label: 'OUT' }
      ]},
      { key: 'modem_sleep', lbl: 'Sleep', tip: 'WiFi modem sleep mode. None = always-on (most responsive, highest power). Min/Max = power saving.', options: [
        { v: 'none', label: 'NONE' },
        { v: 'min',  label: 'MIN'  },
        { v: 'max',  label: 'MAX'  }
      ]},
      { key: 'mask_dist', lbl: 'Mask Dist', tip: 'Mask disturbers — when ON, the chip ignores non-lightning events that look similar (reduces false alerts).', options: [
        { v: false, label: 'OFF' },
        { v: true,  label: 'ON'  }
      ]},
      { key: 'min_num_lightning', lbl: 'Min Strikes', tip: 'Min lightning strikes before triggering. 1 = report any single strike. Higher = more reliable but slower.', options: [
        { v: 1,  label: '1'  },
        { v: 5,  label: '5'  },
        { v: 9,  label: '9'  },
        { v: 16, label: '16' }
      ]}
    ];

    // Click-to-reveal help text per label (toggles which row's help is shown)
    const activeHelp = ref(null);
    function toggleHelp(id) {
      activeHelp.value = activeHelp.value === id ? null : id;
    }

    // Pair each numeric with its enum so they share a row
    const tunableRows = [
      { num: numericTunables[0], enum: enumTunables[0] }, // NF      ↔ AFE
      { num: numericTunables[1], enum: enumTunables[1] }, // WDTH    ↔ SLP
      { num: numericTunables[2], enum: enumTunables[2] }, // SREJ    ↔ MASK
      { num: numericTunables[3], enum: enumTunables[3] }  // TUN_CAP ↔ MIN
    ];

    // Stepper for numeric tunables — clamps and sends in one click
    function step(key, dir, min, max) {
      const cur = state.tunables?.[key];
      if (cur == null) return;
      const next = Math.max(min, Math.min(max, cur + dir));
      if (next === cur) return;
      action('setTunable', next, key);
    }

    // === Maintenance / test action helpers with feedback ===
    // Brief acks shown on the button label after a click so the user knows
    // the click registered (since the bridge reply may take a few seconds).
    const acks = reactive({});
    function showAck(id, text, ms = 1800) {
      acks[id] = text;
      setTimeout(() => { delete acks[id]; }, ms);
    }
    function ackLabel(id, base) { return acks[id] || base; }

    // Calibrate runs ~30s on the bridge; mirror it with a visible countdown
    const calibCountdown = ref(0);
    function doRepublish() {
      action('as3935Republish');
      showAck('republish', '✓ Sent');
    }
    function doQueryBattery() {
      action('as3935QueryBattery');
      showAck('battery', '✓ Sent');
    }
    function doCalibrate() {
      if (!confirm('Calibrate the AS3935 TUN_CAP? This takes ~30s and the chip is unavailable during it.')) return;
      action('as3935Calibrate');
      calibCountdown.value = 30;
      const tickId = setInterval(() => {
        calibCountdown.value--;
        if (calibCountdown.value <= 0) clearInterval(tickId);
      }, 1000);
    }
    // Rebooting banner state — tracks the reboot lifecycle for visual feedback
    const rebooting = ref(false);
    const rebootElapsed = ref(0);
    let rebootTimer = null;

    function startRebootBanner() {
      rebooting.value = true;
      rebootElapsed.value = 0;
      if (rebootTimer) clearInterval(rebootTimer);
      rebootTimer = setInterval(() => {
        rebootElapsed.value++;
        // Auto-clear: when status flips back to ready AND uptime > 0, or safety timeout 45s
        if ((state.as3935Status === 'ready' && state.uptime != null) || rebootElapsed.value > 45) {
          clearInterval(rebootTimer); rebootTimer = null;
          rebooting.value = false;
        }
      }, 1000);
    }

    function doReboot() {
      if (!confirm('Reboot the AS3935 ESP32 bridge?\n\nIt will be offline for ~10–20 seconds.')) return;
      action('as3935Reboot');
      // Optimistic: blank the live fields so the UI doesn't keep showing pre-reboot stats
      state.as3935Status = 'offline';
      state.uptime = null;
      state.counters = null;
      state.vbat = null;
      state.nf = null;
      state.irq = null;
      startRebootBanner();
    }
    function doFactoryReset() {
      if (!confirm('FACTORY RESET WiFi credentials?\n\nThe bridge will lose its WiFi config and require captive-portal re-onboarding. This cannot be undone.')) return;
      if (!confirm('Are you absolutely sure? Type-confirm via this second dialog.')) return;
      action('as3935FactoryReset');
    }

    // Test-inject helpers with visual ack
    function testInject(kind) {
      action('testStrike', kind);
      showAck('test-' + kind, '✓');
    }

    // Operational actions use the same HTTP endpoints D1 uses (proven path).
    // AS3935 maintenance + test injects go via uibuilder → cmd_router.
    // setTunable takes a 3rd `key` argument naming the AS3935 register to change.
    function action(type, value, key) {
      // --- HTTP-direct (operational) ---
      // antennaToggle: collapsed-view ANT chip + expanded-view ANT button.
      // Drives /lightning/ant-off (sticky manual_off; see HANDOVER #33) or
      // /lightning/ant-on depending on current state. Confirms first.
      if (type === 'antennaToggle') {
        const goingOn = !state.antennaOn;
        const prompt  = goingOn ? 'Reconnect antenna?' : 'Disconnect antenna?';
        if (!confirm(prompt)) return;
        const url     = goingOn ? '/lightning/ant-on' : '/lightning/ant-off';
        return fetch(url, { method: 'POST' }).catch(e => console.warn(e));
      }
      if (type === 'antennaOn') {
        return fetch('/lightning/ant-on', { method: 'POST' }).catch(e => console.warn(e));
      }
      if (type === 'bypassToggle') {
        const next = state.bypassActive ? 'off' : 'on';
        return fetch('/lightning/bypass', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: next })
        }).catch(e => console.warn(e));
      }
      if (type === 'setThreshold') {
        return fetch('/lightning/threshold', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ value })
        }).catch(e => console.warn(e));
      }
      if (type === 'setReconnect') {
        return fetch('/lightning/reconnect', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ value })
        }).catch(e => console.warn(e));
      }
      // --- uibuilder (AS3935 maintenance + tests + tunables) ---
      // Optimistic update for setTunable — show the new value instantly so the
      // user gets immediate feedback. The real bridge status (1–3s later)
      // overwrites this with the confirmed value.
      if (type === 'setTunable' && key && state.tunables) {
        state.tunables[key] = value;
      }
      uibuilder.send({ topic: 'lightning/cmd', payload: { type, value, key } });
    }

    return {
      expanded, sec, state, bypassRemain, lastSeen, as3935EventIcon, capeColor, closestKmColor, action,
      numericTunables, enumTunables, tunableRows, step,
      activeHelp, toggleHelp,
      ackLabel, calibCountdown,
      rebooting, rebootElapsed,
      doRepublish, doCalibrate, doQueryBattery, doReboot, doFactoryReset, testInject
    };
  }
};

// === DXCC Tracker card ===
const DXCCCard = {
  template: `
    <div class="card">
      <div class="card__header" @click="expanded = !expanded">
        <span class="chev">{{ expanded ? '▼' : '▶' }}</span>
        <span>DXCC Tracker</span>
        <span v-if="!expanded" class="summary">
          <span :style="{color: state.newAlerts > 0 ? 'var(--accent)' : 'var(--muted)', fontWeight:700}">
            ⚡ {{ state.newAlerts ?? 0 }} new
          </span>
          <span>·</span>
          <span :style="{color: allClustersOk ? 'var(--green)' : 'var(--amber)', fontWeight:700}">
            {{ clustersOnline }}/{{ clusterNames.length }} clusters
          </span>
          <span>·</span>
          <span :style="{fontWeight:700}">{{ state.stats?.totalWorked ?? '—' }} worked</span>
        </span>
      </div>

      <div class="card__body" :class="{ 'is-collapsed': !expanded }">

        <!-- Cluster pills — clickable to mute/unmute spots from each -->
        <div class="cluster-row">
          <button v-for="c in clusterNames" :key="c"
                  class="cluster-pill"
                  :class="clusterPillClass(c)"
                  :title="clusterTitle(c)"
                  @click="toggleCluster(c)">
            <span class="dot"></span>
            <span class="cluster-pill__name">{{ c }}</span>
          </button>
        </div>

        <!-- Stats line — entities and band-slots are different units.
             "319 entities" = 319 distinct DXCCs worked.
             "2395/2432 slots ✓" = of 2432 entity-band combinations
             worked, 2395 are QSL/LoTW confirmed. -->
        <div class="statusline">
          <span>Entities <strong style="color:var(--accent)">{{ state.stats?.entities ?? '—' }}</strong></span>
          <span :title="'Of ' + (state.stats?.bandSlots ?? '—') + ' band slots worked, ' + (state.stats?.confirmedSlots ?? '—') + ' are confirmed via QSL/LoTW'">
            Slots <strong style="color:var(--green)">{{ state.stats?.confirmedSlots ?? '—' }}</strong>
            <span style="color:var(--muted)">/ {{ state.stats?.bandSlots ?? '—' }} ✓</span>
          </span>
          <span>Seed <strong>{{ state.stats?.seedAge ?? '—' }}</strong></span>
        </div>

        <!-- Alerts table (always visible — main content) -->
        <div class="dxcc-alerts">
          <div class="dxcc-alerts__title">
            ALERTS · {{ state.alertList?.length ?? 0 }}
          </div>
          <div class="dxcc-alerts__list" v-if="(state.alertList?.length ?? 0) > 0">
            <div v-for="(a, i) in (state.alertList || []).slice(0, 30)" :key="i"
                 class="dxcc-alert"
                 :class="'dxcc-alert--' + alertSeverityClass(a.type)">
              <span class="dxcc-alert__time">{{ a.time || '--:--' }}</span>
              <span class="dxcc-alert__freq">{{ a.freq ?? '—' }}</span>
              <span class="dxcc-alert__mode">{{ a.mode || '—' }}</span>
              <span class="dxcc-alert__call">{{ a.call || '?' }}</span>
              <span class="dxcc-alert__entity">{{ a.entity || '' }}</span>
              <span class="dxcc-alert__type" :style="{color: alertTypeColor(a.type)}">{{ alertTypeShort(a.type) }}</span>
            </div>
          </div>
          <div v-else class="dxcc-alerts__empty">No alerts yet</div>
        </div>

        <!-- Settings (collapsible, default closed) -->
        <div class="section">
          <div class="section__header" @click="sec.settings = !sec.settings">
            <span class="chev">{{ sec.settings ? '▼' : '▶' }}</span>
            <span>Settings</span>
          </div>
          <div class="section__body" :class="{ 'is-collapsed': !sec.settings }">
            <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:3px;">
              <button class="btn btn--blue"  @click="doRefresh()">{{ ackLabel('dxcc-refresh', 'Refresh Club Log') }}</button>
              <button class="btn btn--amber" @click="doClear()">{{ ackLabel('dxcc-clear', 'Clear Alerts') }}</button>
              <button class="btn btn--ghost" @click="sec.blacklist = !sec.blacklist">
                Blacklist ({{ (state.blacklist || []).length }})
              </button>
            </div>

            <div v-if="sec.blacklist" style="background:var(--bg);border:1px solid var(--border-2);border-radius:4px;padding:6px;">
              <div style="font-size:var(--fs-xs);color:var(--muted);margin-bottom:4px;">BLACKLIST · click × to remove</div>
              <div style="display:flex;flex-wrap:wrap;gap:3px;">
                <span v-for="cs in (state.blacklist || [])" :key="cs" class="pill" style="cursor:default;">
                  {{ cs }}
                  <span style="margin-left:4px;cursor:pointer;color:var(--red);font-weight:bold;"
                        @click="doBlacklistRemove(cs)">×</span>
                </span>
                <span v-if="!(state.blacklist || []).length" style="color:var(--muted);font-size:var(--fs-xs);">empty</span>
              </div>
              <div style="display:flex;gap:4px;margin-top:6px;">
                <input v-model="newBlacklistCall" type="text" placeholder="callsign"
                       style="flex:1;padding:3px 6px;background:var(--bg);color:var(--text);border:1px solid var(--border);border-radius:3px;font-family:var(--font-mono);font-size:var(--fs-sm);"
                       @keydown.enter="doBlacklistAdd()" />
                <button class="btn btn--red" @click="doBlacklistAdd()">Add</button>
              </div>
            </div>

            <!-- Alert type filters -->
            <div class="filter-row">
              <span class="filter-row__lbl">ALERTS</span>
              <button v-for="t in alertTypes" :key="t.k" class="pill"
                      :class="{ 'pill--active': state.filters?.types?.[t.k] }"
                      @click="toggleFilter('types', t.k)">{{ t.lbl }}</button>
            </div>

            <!-- Mode filters -->
            <div class="filter-row">
              <span class="filter-row__lbl">MODES</span>
              <button v-for="m in modeKeys" :key="m.k" class="pill"
                      :class="{ 'pill--active': state.filters?.modes?.[m.k] }"
                      @click="toggleFilter('modes', m.k)">{{ m.lbl }}</button>
            </div>

            <!-- Band filters -->
            <div class="filter-row">
              <span class="filter-row__lbl">BANDS</span>
              <button v-for="b in bandKeys" :key="b" class="pill"
                      :class="{ 'pill--active': isBandOn(b) }"
                      @click="toggleBand(b)">{{ b }}</button>
              <button class="pill pill--preset" @click="setBandPreset(bandKeys)">All</button>
              <button class="pill pill--preset" @click="setBandPreset(HF_BANDS)">HF</button>
              <button class="pill pill--preset" @click="setBandPreset(VHF_BANDS)">VHF</button>
            </div>

            <!-- Spot TTL stepper -->
            <div class="filter-row">
              <span class="filter-row__lbl">TTL</span>
              <button class="tun-step" :disabled="(state.filters?.ttl ?? 20) <= 1"
                      @click="bumpTtl(-5)">−</button>
              <span class="tun-val">{{ state.filters?.ttl ?? 20 }}<span style="font-size:var(--fs-xs);color:var(--muted);margin-left:3px;">min</span></span>
              <button class="tun-step" :disabled="(state.filters?.ttl ?? 20) >= 240"
                      @click="bumpTtl(+5)">+</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  `,
  setup() {
    const expanded = ref(false);
    const sec = reactive({ settings: false, blacklist: false });
    const state = reactive({
      newAlerts: 0,
      stats: {},
      clusterStatus: {},
      muted: {},
      alertList: [],
      blacklist: [],
      filters: { types:{}, modes:{}, bands:{}, ttl: 20 }
    });

    const alertTypes = [
      { k:'dxcc',       lbl:'DXCC' },
      { k:'band',       lbl:'BAND' },
      { k:'bandUnconf', lbl:'?BAND' },
      { k:'mode',       lbl:'MODE' },
      { k:'modeUnconf', lbl:'?MODE' }
    ];
    const modeKeys = [
      { k:'cw',    lbl:'CW' },
      { k:'phone', lbl:'Phone' },
      { k:'data',  lbl:'Data' }
    ];
    const bandKeys = ['160M','80M','60M','40M','30M','20M','17M','15M','12M','10M','6M','2M','70CM'];
    const bandKeyMap = {  // band label → backend key ("b160" etc.)
      '160M':'b160','80M':'b80','60M':'b60','40M':'b40','30M':'b30','20M':'b20',
      '17M':'b17','15M':'b15','12M':'b12','10M':'b10','6M':'b6','2M':'b2','70CM':'b70'
    };
    const HF_BANDS  = ['160M','80M','60M','40M','30M','20M','17M','15M','12M','10M'];
    const VHF_BANDS = ['6M','2M','70CM'];

    function isBandOn(band) {
      return !!(state.filters?.bands && state.filters.bands[band]);
    }

    function buildFilterBody() {
      // Convert state.filters into the shape /dxcc/filters expects: { b, t, m, ttl }
      const b = {};
      bandKeys.forEach(bk => {
        if (state.filters?.bands?.[bk]) b[bandKeyMap[bk]] = true;
      });
      return {
        b,
        t: { ...state.filters.types },
        m: { ...state.filters.modes },
        ttl: state.filters.ttl || 20
      };
    }
    function postFilters() {
      fetch('/dxcc/filters', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildFilterBody())
      }).catch(e => console.warn(e));
    }
    function toggleFilter(group, key) {
      if (!state.filters[group]) state.filters[group] = {};
      state.filters[group][key] = !state.filters[group][key];
      postFilters();
    }
    function toggleBand(band) {
      if (!state.filters.bands) state.filters.bands = {};
      state.filters.bands[band] = !state.filters.bands[band];
      postFilters();
    }
    function setBandPreset(list) {
      // All/HF/VHF — same semantics as the D1 dashboard presets: replace the
      // whole selection rather than adding to it.
      const b = {};
      list.forEach(bk => { b[bk] = true; });
      state.filters.bands = b;
      postFilters();
    }
    function bumpTtl(d) {
      const cur = state.filters?.ttl ?? 20;
      const next = Math.max(1, Math.min(240, cur + d));
      if (next === cur) return;
      state.filters.ttl = next;
      postFilters();
    }

    // FORK: your DX cluster names — must match the cluster_status names emitted
    // by the DXCC tab's login-parse-dedup function in Node-RED. Edit both.
    const clusterNames = ['VU2CPL', 'VU2OY', 'KIEL', 'N2WQ'];

    const allClustersOk = computed(() =>
      clusterNames.every(c => (state.clusterStatus?.[c]?.connected) && !state.muted?.[c])
    );
    const clustersOnline = computed(() =>
      clusterNames.filter(c => state.clusterStatus?.[c]?.connected && !state.muted?.[c]).length
    );

    function clusterPillClass(name) {
      if (state.muted?.[name]) return 'cluster-pill--muted';
      const s = state.clusterStatus?.[name];
      if (s && s.connected) return 'cluster-pill--ok';
      return 'cluster-pill--off';
    }
    function clusterTitle(name) {
      const s = state.clusterStatus?.[name] || {};
      const muted = state.muted?.[name];
      return `${name} · ${muted ? 'MUTED' : (s.connected ? 'connected' : 'disconnected')}` +
             (s.lastSpot ? ` · last spot ${s.lastSpot}` : '');
    }
    function toggleCluster(name) {
      const next = !state.muted?.[name];
      if (!state.muted) state.muted = {};
      state.muted[name] = next;   // optimistic
      uibuilder.send({ topic: 'dxcc/cmd', payload: { type: 'muteCluster', value: next, key: name } });
    }

    // Alerts colouring
    function alertTypeShort(t) {
      return ({ NEW_DXCC: 'NEW!', NEW_BAND: 'NEW BAND', NEW_MODE: 'NEW MODE',
               NEW_BAND_UNCONF: '? BAND', NEW_MODE_UNCONF: '? MODE',
               NEED_QSL: 'NEED QSL' })[t] || t || '';
    }
    function alertTypeColor(t) {
      return ({ NEW_DXCC: 'var(--red)', NEW_BAND: 'var(--accent)',
               NEW_BAND_UNCONF: 'var(--accent)', NEW_MODE: 'var(--amber)',
               NEW_MODE_UNCONF: 'var(--amber)', NEED_QSL: '#bc8cff' })[t] || 'var(--muted)';
    }
    function alertSeverityClass(t) {
      if (t === 'NEW_DXCC') return 'red';
      if (t === 'NEW_BAND' || t === 'NEW_BAND_UNCONF') return 'blue';
      if (t === 'NEW_MODE' || t === 'NEW_MODE_UNCONF') return 'amber';
      return 'ghost';
    }

    // Actions (HTTP via existing endpoints)
    const acks = reactive({});
    function showAck(id, text, ms = 1500) {
      acks[id] = text;
      setTimeout(() => { delete acks[id]; }, ms);
    }
    function ackLabel(id, base) { return acks[id] || base; }

    function doRefresh() {
      fetch('/dxcc/refresh', { method: 'POST' }).catch(e => console.warn(e));
      showAck('dxcc-refresh', '✓ Sent');
    }
    function doClear() {
      if (!confirm('Clear the alerts list?')) return;
      fetch('/dxcc/clear', { method: 'POST' }).catch(e => console.warn(e));
      showAck('dxcc-clear', '✓ Cleared');
      state.alertList = [];   // optimistic
    }
    const newBlacklistCall = ref('');
    function doBlacklistAdd() {
      const cs = (newBlacklistCall.value || '').trim().toUpperCase();
      if (!cs) return;
      fetch('/dxcc/blacklist-add', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ call: cs })
      }).catch(e => console.warn(e));
      if (!state.blacklist) state.blacklist = [];
      if (!state.blacklist.includes(cs)) state.blacklist.push(cs);
      newBlacklistCall.value = '';
    }
    function doBlacklistRemove(cs) {
      fetch('/dxcc/blacklist-remove', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ call: cs })
      }).catch(e => console.warn(e));
      state.blacklist = (state.blacklist || []).filter(x => x !== cs);
    }

    onMounted(() => {
      uibuilder.onTopic('dxcc', (msg) => {
        if (msg && msg.payload && typeof msg.payload === 'object') {
          Object.assign(state, msg.payload);
        }
      });
    });

    return {
      expanded, sec, state,
      clusterNames, allClustersOk, clustersOnline,
      clusterPillClass, clusterTitle, toggleCluster,
      alertTypeShort, alertTypeColor, alertSeverityClass,
      ackLabel, doRefresh, doClear,
      newBlacklistCall, doBlacklistAdd, doBlacklistRemove,
      alertTypes, modeKeys, bandKeys, HF_BANDS, VHF_BANDS,
      isBandOn, toggleFilter, toggleBand, setBandPreset, bumpTtl
    };
  }
};

// === Solar Conditions card ===
const SolarCard = {
  template: `
    <div class="card">
      <div class="card__header" @click="expanded = !expanded">
        <span class="chev">{{ expanded ? '▼' : '▶' }}</span>
        <span>Solar Conditions</span>
        <span v-if="!expanded" class="summary">
          <span :style="{color: gColor({k:'sfi',v:state.sfi}), fontWeight:600}">SFI {{ state.sfi ?? '—' }}</span>
          <span>·</span>
          <span :style="{color: gColor({k:'k',v:state.k}), fontWeight:600}">K {{ state.k != null ? Number(state.k).toFixed(1) : '—' }}</span>
          <span>·</span>
          <span :style="{color: gColor({k:'a',v:state.a}), fontWeight:600}">A {{ state.a ?? '—' }}</span>
          <span v-if="state.muf != null">·</span>
          <span v-if="state.muf != null" :style="{color:'var(--accent)', fontWeight:600}">MUF {{ state.muf }}</span>
        </span>
      </div>

      <div class="card__body" :class="{ 'is-collapsed': !expanded }">

        <!-- Mini gauges -->
        <div class="solar-gauges">
          <div v-for="g in gauges" :key="g.k" class="solar-gauge">
            <div class="solar-gauge__lbl">{{ g.title }}</div>
            <svg viewBox="0 0 80 44" width="100%" style="display:block;">
              <path d="M8 40 A32 32 0 0 1 72 40" fill="none" stroke="var(--border)" stroke-width="5" stroke-linecap="round"/>
              <path d="M8 40 A32 32 0 0 1 72 40" fill="none" :stroke="gColor(g)" stroke-width="5" stroke-linecap="round"
                    stroke-dasharray="101" :stroke-dashoffset="(101*(1-pct(g))).toFixed(1)"/>
              <text x="40" y="36" text-anchor="middle" :fill="gColor(g)" font-size="15" font-weight="700"
                    font-family="JetBrains Mono,SFMono-Regular,monospace">{{ display(g) }}</text>
            </svg>
            <div class="solar-gauge__sub">{{ g.lbl || '—' }}</div>
          </div>
        </div>

        <!-- Space Weather (R/S/G) -->
        <div class="solar-sec-label">Space Weather (R/S/G)</div>
        <div class="solar-rsg-row">
          <div v-for="s in scales" :key="s.key" class="solar-rsg">
            <div class="solar-rsg__lbl">{{ s.lbl }}</div>
            <div class="solar-rsg__values">
              <span v-for="c in ['R','S','G']" :key="c" :style="rsgStyle(scaleVal(s.key, c))">{{ c }}{{ scaleVal(s.key, c) ?? '—' }}</span>
            </div>
          </div>
        </div>

        <!-- MUF / foF2 / X-ray -->
        <div class="tiles">
          <div class="tile">
            <div class="tile__lbl">MUF</div>
            <div class="tile__val">{{ state.muf ?? '—' }}<span class="tile__sub-unit">MHz</span></div>
          </div>
          <div class="tile">
            <div class="tile__lbl">foF2</div>
            <div class="tile__val">{{ state.fof2 ?? '—' }}<span class="tile__sub-unit">MHz</span></div>
          </div>
          <div class="tile">
            <div class="tile__lbl">X-ray now / 24h</div>
            <div class="tile__val">{{ state.xnow ?? '—' }} / {{ state.x24 ?? '—' }}</div>
          </div>
        </div>

        <!-- HF Band Conditions -->
        <div class="solar-sec-label">HF Bands · SFI − K Penalty</div>
        <div class="bands-list">
          <div v-for="b in bands" :key="b.name" class="band-row">
            <span class="band-row__name">{{ b.name }}</span>
            <div class="band-row__bar">
              <div :style="{height:'100%', width: b.score + '%', background: b.color, transition:'width 0.4s'}"></div>
            </div>
            <span class="band-row__lbl" :style="{color: b.color}">{{ b.label }}</span>
          </div>
          <div class="solar-bands-legend">≥80 Excellent · ≥60 Good · ≥40 Fair · ≥20 Poor · &lt;20 Bad</div>
        </div>
      </div>
    </div>
  `,
  setup() {
    const expanded = ref(false);
    const state = reactive({
      sfi:null, sfiLbl:null, k:null, kLbl:null, a:null, aLbl:null,
      muf:null, fof2:null, xnow:null, x24:null, rsg:{}
    });

    const gauges = computed(() => [
      { k:'sfi', title:'SFI',     v: state.sfi, lbl: state.sfiLbl, min: 50, max: 250 },
      { k:'k',   title:'K-Index', v: state.k,   lbl: state.kLbl,   min:  0, max:   9 },
      { k:'a',   title:'A-Index', v: state.a,   lbl: state.aLbl,   min:  0, max: 100 }
    ]);
    const scales = [
      { key:'h24',  lbl:'24h' }, { key:'cur', lbl:'Now' }, { key:'pred', lbl:'Pred' }
    ];

    function display(g) { if (g.v == null) return '—'; return g.k === 'k' ? Number(g.v).toFixed(1) : String(g.v); }
    function pct(g) { if (g.v == null) return 0; return Math.max(0, Math.min(1, (g.v - g.min) / (g.max - g.min))); }
    function gColor(g) {
      if (g.v == null) return 'var(--muted)';
      if (g.k === 'sfi') return g.v >= 130 ? 'var(--green)' : g.v >= 90 ? 'var(--amber)' : 'var(--red)';
      if (g.k === 'k')   return g.v < 4.5  ? 'var(--green)' : g.v < 6    ? 'var(--amber)' : 'var(--red)';
      return g.v < 36 ? 'var(--green)' : g.v < 103 ? 'var(--amber)' : 'var(--red)';
    }
    function scaleVal(k, c) { return state.rsg?.[k]?.[c]; }
    function rsgStyle(v) {
      let color = 'var(--green)';
      if (v != null && v > 0) color = v <= 2 ? 'var(--amber)' : 'var(--red)';
      return {
        color, fontWeight:600, fontFamily:'var(--font-mono)',
        background: 'var(--bg)', border: '1px solid currentColor',
        borderRadius:'4px', padding:'2px 6px', fontSize:'var(--fs-sm)'
      };
    }

    // Band conditions formula (matches Node-RED builder so colours/labels are identical)
    const BANDS = [
      {name:'6M',   minSFI:200, maxSFI:300, kW:0.20},
      {name:'10M',  minSFI:130, maxSFI:280, kW:0.25},
      {name:'12M',  minSFI:115, maxSFI:270, kW:0.30},
      {name:'15M',  minSFI:100, maxSFI:260, kW:0.35},
      {name:'17M',  minSFI:90,  maxSFI:250, kW:0.40},
      {name:'20M',  minSFI:70,  maxSFI:240, kW:0.45},
      {name:'30M',  minSFI:65,  maxSFI:230, kW:0.55},
      {name:'40M',  minSFI:60,  maxSFI:220, kW:0.65},
      {name:'60M',  minSFI:60,  maxSFI:210, kW:0.70},
      {name:'80M',  minSFI:55,  maxSFI:200, kW:0.80},
      {name:'160M', minSFI:50,  maxSFI:180, kW:0.90}
    ];
    const bands = computed(() => {
      const sfi = state.sfi || 0, k = state.k || 0;
      return BANDS.map(b => {
        const sfiScore = Math.min(100, Math.max(0, (sfi - b.minSFI) / (b.maxSFI - b.minSFI) * 100));
        const kPen = (k / 9) * b.kW * 100;
        const sc = Math.max(0, Math.min(100, sfiScore - kPen));
        let label, color;
        if (sc >= 80) { label='Excellent'; color='var(--green)'; }
        else if (sc >= 60) { label='Good';  color='var(--green)'; }
        else if (sc >= 40) { label='Fair';  color='var(--amber)'; }
        else if (sc >= 20) { label='Poor';  color='var(--amber)'; }
        else               { label='Bad';   color='var(--red)';   }
        return { name: b.name, score: Math.round(sc), label, color };
      });
    });

    onMounted(() => {
      uibuilder.onTopic('solar', (msg) => {
        if (msg && msg.payload && typeof msg.payload === 'object') {
          Object.assign(state, msg.payload);
        }
      });
    });

    return { expanded, state, gauges, scales, bands, display, pct, gColor, scaleVal, rsgStyle };
  }
};

// === Rotator card ===
const RotatorCard = {
  template: `
    <div class="card">
      <div class="card__header" @click="expanded = !expanded">
        <span class="chev">{{ expanded ? '▼' : '▶' }}</span>
        <span>Rotator</span>
        <span v-if="!expanded" class="summary">
          <span :style="{color:'var(--accent)', fontWeight:600}">{{ headingFmt(state.heading) }} {{ cardinal(state.heading) }}</span>
          <span v-if="state.target != null && state.target !== state.heading">·</span>
          <span v-if="state.target != null && state.target !== state.heading" :style="{color:'var(--amber)', fontWeight:600}">→ {{ headingFmt(state.target) }}</span>
          <span v-if="state.overlap" class="rotator-ovl-chip"
                title="Rotor is in the overlap zone — past 360° of travel">⟳ OVL</span>
          <!-- Clickable power pill — does NOT bubble up to toggle collapse -->
          <button class="rotator-pwr-pill"
                  :class="state.power ? 'rotator-pwr-pill--on' : 'rotator-pwr-pill--off'"
                  @click.stop="togglePower()"
                  :title="state.power ? 'Click to power OFF' : 'Click to power ON'">
            ● {{ state.power ? 'ON' : 'OFF' }}
          </button>
        </span>
      </div>

      <div class="card__body" :class="{ 'is-collapsed': !expanded }">

        <!-- Big interactive compass — click anywhere on the face to set heading -->
        <div class="rotator-stage">
          <svg viewBox="0 0 220 220" class="rotator-compass"
               :style="{cursor: 'crosshair', opacity: state.power ? 1 : 0.25, transition: 'opacity .3s'}"
               @mousemove="onHover($event)"
               @mouseleave="hover.deg = null"
               @click="onClick($event)">
            <!-- Arrowhead marker for the needle -->
            <defs>
              <marker id="needle-arrow" viewBox="0 0 10 10" refX="9" refY="5"
                      markerWidth="5" markerHeight="5" orient="auto">
                <polygon points="0,0 10,5 0,10" fill="var(--green)"/>
              </marker>
            </defs>
            <!-- Background rings + tick marks -->
            <circle cx="110" cy="110" r="104" fill="var(--bg)" stroke="var(--border)" stroke-width="1"/>
            <circle cx="110" cy="110" r="80"  fill="none" stroke="var(--border-2)" stroke-width="0.5"/>
            <circle cx="110" cy="110" r="50"  fill="none" stroke="var(--border-2)" stroke-width="0.5"/>
            <g v-for="t in 36" :key="t"
               :transform="'rotate(' + (t * 10) + ' 110 110)'">
              <line x1="110" :y1="t % 3 === 0 ? 6 : 8" x2="110" y2="14"
                    :stroke="t % 3 === 0 ? 'var(--text-dim)' : 'var(--border)'"
                    :stroke-width="t % 3 === 0 ? 1.2 : 0.6"/>
            </g>
            <!-- Cardinal labels INSIDE the compass ring -->
            <text x="110" y="26"  text-anchor="middle" fill="var(--text)"     font-size="14" font-weight="700">N</text>
            <text x="195" y="115" text-anchor="middle" fill="var(--text)"     font-size="14" font-weight="700">E</text>
            <text x="110" y="202" text-anchor="middle" fill="var(--text)"     font-size="14" font-weight="700">S</text>
            <text x="25"  y="115" text-anchor="middle" fill="var(--text)"     font-size="14" font-weight="700">W</text>
            <!-- Intercardinals -->
            <text x="170" y="55"  text-anchor="middle" fill="var(--muted)" font-size="10">NE</text>
            <text x="170" y="175" text-anchor="middle" fill="var(--muted)" font-size="10">SE</text>
            <text x="50"  y="175" text-anchor="middle" fill="var(--muted)" font-size="10">SW</text>
            <text x="50"  y="55"  text-anchor="middle" fill="var(--muted)" font-size="10">NW</text>
            <!-- Hover preview line -->
            <line v-if="hover.deg != null"
                  x1="110" y1="110" :x2="hoverX" :y2="hoverY"
                  stroke="var(--text-dim)" stroke-width="1" stroke-dasharray="2 3" opacity="0.6"/>
            <!-- Target heading marker -->
            <line v-if="state.target != null"
                  x1="110" y1="110" :x2="targetX" :y2="targetY"
                  stroke="var(--amber)" stroke-width="2" stroke-dasharray="4 4" opacity="0.8"/>
            <!-- Current heading needle (thicker + arrowhead) -->
            <line x1="110" y1="110" :x2="needleX" :y2="needleY"
                  stroke="var(--green)" stroke-width="5" stroke-linecap="round"
                  marker-end="url(#needle-arrow)"/>
            <circle cx="110" cy="110" r="7" fill="var(--green)"/>
            <!-- Heading value in center bottom of compass -->
            <text x="110" y="155" text-anchor="middle" fill="var(--accent)" font-size="22" font-weight="700"
                  font-family="JetBrains Mono,SFMono-Regular,monospace">{{ headingFmt(state.heading) }}</text>
            <text x="110" y="172" text-anchor="middle" fill="var(--text-dim)" font-size="11">{{ cardinal(state.heading) }}</text>
            <!-- Hover heading display -->
            <text v-if="hover.deg != null"
                  x="110" y="188" text-anchor="middle" fill="var(--amber-fg)" font-size="10"
                  font-family="JetBrains Mono,SFMono-Regular,monospace">→ {{ Math.round(hover.deg) }}°</text>
          </svg>

          <div class="rotator-aside">
            <button class="btn" :class="state.power ? 'btn--green' : 'btn--red'" @click="togglePower()">
              {{ state.power ? '● ON' : '○ OFF' }}
            </button>
            <div v-if="rotatorRemain" class="rotator-timer">⏱ {{ rotatorRemain }}</div>
            <button class="btn btn--red"   @click="doStop()">■ STOP</button>
            <button class="btn btn--amber" @click="doLpSp()">{{ onLongPath ? 'SP' : 'LP' }}</button>
            <!-- OVERLAP LED — always visible (dim when off), like the front panel's -->
            <div class="rotator-ovl" :class="{'rotator-ovl--on': state.overlap}"
                 title="Lights while the rotor is past 360° of travel (overlap zone). Derived by the gateway from the heading crossing the South end stop.">
              ● OVERLAP
            </div>
          </div>
        </div>

        <!-- Manual heading entry (dimmed with the compass when power is off) -->
        <div class="rotator-manual" :style="{opacity: state.power ? 1 : 0.25, transition: 'opacity .3s'}">
          <input v-model.number="manualHdg" type="number" min="0" max="359" placeholder="0-359"
                 @keydown.enter="doGo()" />
          <button class="btn btn--green" @click="doGo()" :disabled="manualHdg == null">GO</button>
        </div>

        <!-- DXCC presets — collapsible (default closed; dimmed with the compass when power is off) -->
        <div class="section" :style="{opacity: state.power ? 1 : 0.25, transition: 'opacity .3s'}">
          <div class="section__header" @click="showPresets = !showPresets">
            <span class="chev">{{ showPresets ? '▼' : '▶' }}</span>
            <span>DXCC Presets</span>
          </div>
          <div class="section__body" :class="{ 'is-collapsed': !showPresets }">
            <div class="rotator-presets-row">
              <button v-for="p in presets" :key="p.lbl"
                      class="rotator-preset-chip"
                      :class="{ 'rotator-preset-chip--active': state.target === p.deg }"
                      :style="{ '--chip-accent': octantColor(p.deg) }"
                      @click="goPreset(p.deg)">
                <span class="rotator-preset-chip__lbl">{{ p.lbl }}</span>
                <span class="rotator-preset-chip__deg">{{ p.deg }}°</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  `,
  setup() {
    const expanded = ref(false);
    const showPresets = ref(false);
    const hover = reactive({ deg: null });
    const state = reactive({ heading: null, target: null, power: false, overlap: false, timerEnd: null });

    const presets = [
      { lbl: 'N',  deg:   0 },
      { lbl: 'US', deg:  10 },
      { lbl: 'JA', deg:  60 },
      { lbl: 'E',  deg:  90 },
      { lbl: 'VK', deg: 120 },
      { lbl: 'ZL', deg: 170 },
      { lbl: 'S',  deg: 180 },
      { lbl: 'SA', deg: 235 },
      { lbl: 'W',  deg: 270 },
      { lbl: 'EU', deg: 325 }
    ];

    // Octant colour: 8 mild hues, one per compass octant — gives the preset chips
    // a "compass rose" tint without being garish
    function octantColor(deg) {
      const octant = Math.floor(((deg + 22.5) % 360) / 45);
      // N · NE · E · SE · S · SW · W · NW
      const palette = ['#58a6ff', '#79c0ff', '#d29922', '#e3b341',
                       '#bc8cff', '#a371f7', '#3fb950', '#56d364'];
      return palette[octant];
    }

    function headingFmt(h) { return h == null ? '—°' : (Math.round(h)) + '°'; }
    function cardinal(h) {
      if (h == null) return '';
      const dirs = ['N','NNE','NE','ENE','E','ESE','SE','SSE','S','SSW','SW','WSW','W','WNW','NW','NNW'];
      return dirs[Math.round(h / 22.5) % 16];
    }

    function endpoint(h) {
      if (h == null) return { x: 110, y: 110 };
      const rad = (h - 90) * Math.PI / 180;
      return { x: 110 + 90 * Math.cos(rad), y: 110 + 90 * Math.sin(rad) };
    }

    // Hover preview endpoint
    const hoverX = computed(() => endpoint(hover.deg).x.toFixed(1));
    const hoverY = computed(() => endpoint(hover.deg).y.toFixed(1));

    // Convert SVG-space (x, y) to compass degrees (0–359, 0° = North)
    function xyToDeg(x, y) {
      const dx = x - 110, dy = y - 110;
      if (dx * dx + dy * dy > 104 * 104) return null;  // outside the ring → ignore
      const ang = Math.atan2(dy, dx) * 180 / Math.PI; // -180..180, 0° = East
      return Math.round((ang + 90 + 360) % 360);
    }
    function svgCoords(evt) {
      const svg = evt.currentTarget;
      const pt = svg.createSVGPoint();
      pt.x = evt.clientX; pt.y = evt.clientY;
      const ctm = svg.getScreenCTM();
      if (!ctm) return null;
      const p = pt.matrixTransform(ctm.inverse());
      return { x: p.x, y: p.y };
    }
    function onHover(evt) {
      const p = svgCoords(evt);
      if (!p) return;
      hover.deg = xyToDeg(p.x, p.y);
    }
    function onClick(evt) {
      const p = svgCoords(evt);
      if (!p) return;
      const deg = xyToDeg(p.x, p.y);
      if (deg == null) return;
      // Set optimistic target so the amber dashed line moves immediately
      state.target = deg;
      goPreset(deg);
    }
    const needleX = computed(() => endpoint(state.heading).x.toFixed(1));
    const needleY = computed(() => endpoint(state.heading).y.toFixed(1));
    const targetX = computed(() => endpoint(state.target).x.toFixed(1));
    const targetY = computed(() => endpoint(state.target).y.toFixed(1));

    // Rotator auto-off countdown (mirrors flow.rotatorTimerEnd from Power card builder)
    const rotatorRemain = ref(null);
    let rotInt = null;
    function refreshRotatorTimer() {
      if (rotInt) { clearInterval(rotInt); rotInt = null; }
      const end = state.timerEnd;
      if (!end) { rotatorRemain.value = null; return; }
      function tick() {
        const rem = Math.max(0, Math.round((end - Date.now()) / 1000));
        const m = Math.floor(rem / 60), s = rem % 60;
        rotatorRemain.value = m + ':' + String(s).padStart(2, '0');
        if (rem <= 0) { rotatorRemain.value = null; if (rotInt) { clearInterval(rotInt); rotInt = null; } }
      }
      tick();
      rotInt = setInterval(tick, 1000);
    }

    // Actions — direct HTTP to existing endpoints
    const manualHdg = ref(null);
    function togglePower() {
      fetch('/rotator/power-toggle', { method: 'POST' }).catch(e => console.warn(e));
    }
    function doStop() {
      fetch('/rotator/stop', { method: 'POST' }).catch(e => console.warn(e));
    }
    const onLongPath = ref(false);
    function doLpSp() {
      fetch('/rotator/lpsp', { method: 'POST' }).catch(e => console.warn(e));
      onLongPath.value = !onLongPath.value;
    }
    function doGo() {
      const h = manualHdg.value;
      if (h == null || h < 0 || h > 359) return;
      fetch('/rotator/go', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ hdg: h })
      }).catch(e => console.warn(e));
      state.target = h;
    }
    function goPreset(deg) {
      fetch('/rotator/go', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ hdg: deg })
      }).catch(e => console.warn(e));
      state.target = deg;
    }

    onMounted(() => {
      uibuilder.onTopic('rotator', (msg) => {
        if (msg && msg.payload && typeof msg.payload === 'object') {
          Object.assign(state, msg.payload);
          refreshRotatorTimer();
        }
      });
    });

    return {
      expanded, showPresets, state, presets, hover, manualHdg, rotatorRemain,
      onLongPath,
      headingFmt, cardinal, octantColor, needleX, needleY, targetX, targetY, hoverX, hoverY,
      togglePower, doStop, doLpSp, doGo, goPreset, onHover, onClick
    };
  }
};

// === LP-700 Power/SWR meter ===
const LP700Card = {
  template: `
    <div class="card">
      <div class="card__header" @click="expanded = !expanded">
        <span class="chev">{{ expanded ? '▼' : '▶' }}</span>
        <span>LP-700 Power Meter</span>
        <span v-if="!expanded" class="summary">
          <span class="mini-bar"><span class="mini-bar__fill" :style="{width: pctOf(state.avg, scaleW) + '%', background:'var(--green)'}"></span></span>
          <span :style="{color:'var(--green)', fontWeight:600}">{{ Math.round(state.avg || 0) }}W</span>
          <span>·</span>
          <span :style="{color: swrColor(state.swr), fontWeight:600}">SWR {{ state.swr != null ? state.swr.toFixed(2) : '—' }}</span>
        </span>
      </div>

      <div class="card__body" :class="{ 'is-collapsed': !expanded }">

        <!-- Scale indicator -->
        <div class="statusline">
          <span>Full Scale</span>
          <strong>{{ scaleW }}<span style="color:var(--text-dim);font-weight:400;margin-left:2px;font-family:var(--font-sans);"> W</span></strong>
        </div>

        <!-- Power + SWR bars -->
        <div class="lp-meters">
          <!-- Avg power -->
          <div class="lp-meter">
            <div class="lp-meter__head">
              <span class="lp-meter__lbl">AVG</span>
              <span class="lp-meter__val" :style="{color:'var(--green)'}">{{ Math.round(state.avg || 0) }}<span class="tile__sub-unit">W</span></span>
            </div>
            <div class="lp-meter__track">
              <div class="lp-meter__fill" :style="{width: pctOf(state.avg, scaleW) + '%', background: 'var(--green)'}"></div>
            </div>
          </div>
          <!-- Peak power -->
          <div class="lp-meter">
            <div class="lp-meter__head">
              <span class="lp-meter__lbl">PEAK</span>
              <span class="lp-meter__val" :style="{color:'var(--amber)'}">{{ Math.round(state.peak || 0) }}<span class="tile__sub-unit">W</span></span>
            </div>
            <div class="lp-meter__track">
              <div class="lp-meter__fill" :style="{width: pctOf(state.peak, scaleW) + '%', background: 'var(--amber)'}"></div>
            </div>
          </div>
          <!-- SWR -->
          <div class="lp-meter">
            <div class="lp-meter__head">
              <span class="lp-meter__lbl">SWR</span>
              <span class="lp-meter__val" :style="{color: swrColor(state.swr)}">{{ state.swr != null ? state.swr.toFixed(2) : '—' }}</span>
            </div>
            <div class="lp-meter__track">
              <div class="lp-meter__fill" :style="{width: swrPct + '%', background: swrColor(state.swr)}"></div>
            </div>
          </div>
        </div>

        <!-- Channel + Range cycle buttons -->
        <div class="lp-controls">
          <div class="lp-control">
            <div class="lp-control__lbl">Channel</div>
            <button class="btn btn--blue lp-control__btn" @click="cycleChannel()">
              <span class="lp-control__val">{{ channelLabel }}</span>
              <span class="lp-control__hint">▸ cycle</span>
            </button>
          </div>
          <div class="lp-control">
            <div class="lp-control__lbl">Range</div>
            <button class="btn btn--blue lp-control__btn" @click="cycleRange()">
              <span class="lp-control__val">{{ rangeLabel }}</span>
              <span class="lp-control__hint">▸ cycle</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  `,
  setup() {
    const expanded = ref(false);
    const state = reactive({
      avg:null, peak:null, swr:null, channel:null, range:null, scale:null
    });

    const CH_LABELS  = ['Auto','CH 1','CH 2','CH 3','CH 4'];
    const RNG_LABELS = ['5W','10W','25W','50W','100W','250W','500W','1kW','2.5kW','5kW','10kW','Auto'];

    const channelLabel = computed(() => {
      const c = state.channel;
      if (c == null) return '—';
      return CH_LABELS[c] != null ? CH_LABELS[c] : ('CH ' + c);
    });
    const rangeLabel = computed(() => {
      const r = state.range;
      if (r == null) return '—';
      return RNG_LABELS[r] != null ? RNG_LABELS[r] : String(r);
    });

    // Scale: bar full-scale watts based on currently active range / scale
    const scaleW = computed(() => {
      const SCALE_STEPS = [5, 25, 50, 100, 500, 1000, 1500, 2000, 5000];
      const target = Math.max(state.avg || 0, state.peak || 0);
      for (const s of SCALE_STEPS) {
        if (target <= s) return s;
      }
      return SCALE_STEPS[SCALE_STEPS.length - 1];
    });

    function pctOf(v, max) {
      if (v == null || max == null || max === 0) return 0;
      return Math.min(100, (v / max) * 100);
    }
    const swrPct = computed(() => {
      const s = state.swr;
      if (s == null) return 0;
      return Math.min(100, ((s - 1) / 2) * 100);
    });
    function swrColor(s) {
      if (s == null) return 'var(--muted)';
      if (s >= 2.0) return 'var(--red)';
      if (s >= 1.5) return 'var(--amber)';
      return 'var(--green)';
    }

    function cycleChannel() {
      uibuilder.send({ topic: 'lp700/cmd', payload: { type: 'channelStep' } });
    }
    function cycleRange() {
      uibuilder.send({ topic: 'lp700/cmd', payload: { type: 'rangeStep' } });
    }

    onMounted(() => {
      uibuilder.onTopic('lp700', (msg) => {
        if (msg && msg.payload && typeof msg.payload === 'object') {
          Object.assign(state, msg.payload);
        }
      });
    });

    return { expanded, state, channelLabel, rangeLabel, scaleW, pctOf, swrPct, swrColor, cycleChannel, cycleRange };
  }
};

// === SPE Amplifier card ===
const SPECard = {
  template: `
    <div class="card">
      <div class="card__header" @click="expanded = !expanded">
        <span class="chev">{{ expanded ? '▼' : '▶' }}</span>
        <span>SPE Amplifier {{ state.model && state.model !== '—' ? state.model : '' }}</span>
        <span v-if="!expanded" class="summary">
          <span :style="{color: powerOn ? 'var(--green)' : 'var(--muted)', fontWeight:600}">
            {{ powerOn ? '● ON' : '○ OFF' }}
          </span>
          <span v-if="powerOn">·</span>
          <span v-if="powerOn" :style="{color: isTransmitting ? 'var(--red)' : 'var(--green)', fontWeight:600}">
            {{ state.rxtx === 'TRANSMIT' ? 'TX' : 'RX' }}
          </span>
          <span v-if="powerOn && state.band">·</span>
          <span v-if="powerOn && state.band" :style="{color:'var(--accent)', fontWeight:600}">{{ state.band }}</span>
          <span v-if="powerOn"><span class="mini-bar"><span class="mini-bar__fill" :style="{width: pwrPct + '%', background: pwrBarColor}"></span></span></span>
          <span v-if="powerOn" :style="{color: pwrBarColor, fontWeight:600}">{{ Math.round(pwrDisplay || 0) }}W</span>
          <span v-if="powerOn && pwrMeterMode !== 'raw'" :style="{fontSize:'var(--fs-xs)', color:'var(--text-dim)', fontWeight:600}">{{ pwrMeterMode.toUpperCase() }}</span>
          <span v-if="powerOn && state.tune">·</span>
          <span v-if="powerOn && state.tune" :style="{color:'var(--amber)', fontWeight:700, textShadow:'0 0 6px var(--amber)'}">⚡ TUNE</span>
        </span>
      </div>

      <div class="card__body" :class="{ 'is-collapsed': !expanded }">

        <!-- Top: power toggle + sync status -->
        <div style="display:flex;gap:6px;align-items:center;">
          <button class="btn" :class="powerOn ? 'btn--green' : 'btn--red'"
                  style="flex:0 0 auto;" @click="togglePower()">
            {{ powerOn ? '● ON' : '○ OFF' }}
          </button>
          <span class="statusline" style="flex:1;justify-content:flex-end;">
            <span>{{ state.usb ? '✓ WS Connected' : '✗ Disconnected' }}</span>
          </span>
        </div>

        <!-- Primary controls: MODE / TUNE / PWRLVL / SWEEP -->
        <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:4px;">
          <button class="btn btn--blue"  :disabled="!powerOn" @click="sendCmd('MODE')">Mode</button>
          <button class="btn" :class="state.tune ? 'btn--amber' : 'btn--blue'" :disabled="!powerOn" @click="confirmTune()"
                  :style="state.tune ? 'box-shadow:0 0 10px rgba(210,153,34,0.75);' : ''">
            Tune<span v-if="state.tune"> ●</span>
          </button>
          <button class="btn btn--blue"  :disabled="!powerOn" @click="sendCmd('PWRLVL')">PWR Level</button>
          <button class="btn btn--blue"  :disabled="!powerOn"
                  :class="{ 'btn--green': sweep.show || sweep.running }"
                  @click="sweep.show = !sweep.show">SWEEP</button>
        </div>

        <!-- ATU band sweep panel — opens when SWEEP is clicked. Reads
             progress from spe/tune topic messages (set by the Pi-side
             ws_parse_node fan-out). -->
        <div v-if="sweep.show" class="sweep-block" style="margin-top:6px;padding:6px;background:rgba(255,255,255,0.03);border:1px solid var(--border);border-radius:6px;">
          <div style="display:flex;justify-content:space-between;align-items:center;font-size:var(--fs-sm);font-weight:600;margin-bottom:5px;">
            <span>ATU Band Sweep</span>
            <span :style="{color: sweepPhaseColor, fontFamily:'var(--font-mono)', fontSize:'var(--fs-xs)'}">
              {{ (sweep.phase || 'Ready').replace(/_/g, ' ') }}
            </span>
          </div>
          <div style="display:grid;grid-template-columns:repeat(6,1fr);gap:3px;margin-bottom:5px;">
            <button v-for="band in sweepBands" :key="band"
                    class="btn"
                    :class="band === sweep.selectedBand ? 'btn--green' : 'btn--blue'"
                    :disabled="sweep.running"
                    style="font-family:var(--font-mono);font-size:var(--fs-xs);padding:3px 0;"
                    @click="sweep.selectedBand = band">{{ band }}</button>
          </div>
          <div style="font-family:var(--font-mono);font-size:var(--fs-xs);color:var(--muted);min-height:14px;margin-bottom:5px;">
            {{ sweep.message }}
          </div>
          <div style="height:5px;border:1px solid var(--border);border-radius:3px;overflow:hidden;margin-bottom:5px;">
            <div :style="{height:'100%', width: sweepPct + '%', background:'var(--green)', transition:'width 0.3s'}"></div>
          </div>
          <div style="display:grid;grid-template-columns:2fr 1fr;gap:4px;">
            <button class="btn btn--green" :disabled="sweep.running" @click="startSweep()">Start</button>
            <button class="btn btn--red"   :disabled="!sweep.running" @click="stopSweep()">Stop</button>
          </div>
          <div style="font-size:var(--fs-xs);color:var(--muted);margin-top:5px;line-height:1.3;">
            Antenna for band selected before starting. Band follows the radio; STBY/OPERATE and mode (CW) are automatic.
          </div>
        </div>

        <!-- Top metrics: Mode / RX-TX / Band -->
        <div class="tiles">
          <div class="tile">
            <div class="tile__lbl">Mode</div>
            <div class="tile__val" :style="{color: state.mode === 'Operate' ? 'var(--red)' : 'var(--green)'}">{{ state.mode || '—' }}</div>
          </div>
          <div class="tile">
            <div class="tile__lbl">RX / TX</div>
            <div class="tile__val" :style="{color: state.rxtx === 'TRANSMIT' ? 'var(--red)' : 'var(--green)'}">{{ state.rxtx || '—' }}</div>
          </div>
          <div class="tile">
            <div class="tile__lbl">Band</div>
            <div class="tile__val" :style="{color:'var(--accent)'}">{{ state.band || '—' }}</div>
          </div>
        </div>

        <!-- Power level + Input + TX Ant -->
        <div class="tiles">
          <div class="tile">
            <div class="tile__lbl">Power Level</div>
            <div class="tile__val" :style="{color: pwrLvlColor}">{{ state.pwrlvl || '—' }}</div>
          </div>
          <div class="tile">
            <div class="tile__lbl">Input</div>
            <div class="tile__val" style="font-size:var(--fs-sm)">{{ state.input || '—' }}</div>
          </div>
          <div class="tile">
            <div class="tile__lbl">TX Antenna</div>
            <div class="tile__val" style="font-size:var(--fs-sm)">{{ state.txant || '—' }}</div>
          </div>
        </div>

        <!-- Output power bar (auto-ranges through 5/10/25/50/100/250/500/1k/1.5k/2k/5k W
             scale bands based on detected power — picks the smallest band that fits).
             RAW / AVG / PEAK pills switch which server reading the bar shows; AVG and
             PEAK each appear only once the connected server has sent that field. -->
        <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
          <div class="solar-sec-label" style="margin-top:0;">Output Power</div>
          <span v-if="pwrHasAvg || pwrHasPeak" class="pill-group" role="group" aria-label="Power meter mode">
            <button type="button" class="pill" :class="{'pill--active': pwrMeterMode==='raw'}"
                    title="Instantaneous reading (~25Hz during TX) — jittery but live"
                    @click="setPwrMeterMode('raw')">RAW</button>
            <button v-if="pwrHasAvg" type="button" class="pill" :class="{'pill--active': pwrMeterMode==='avg'}"
                    title="Smoothed ~1s average — steadier, closer to a transceiver's AVG meter"
                    @click="setPwrMeterMode('avg')">AVG</button>
            <button v-if="pwrHasPeak" type="button" class="pill" :class="{'pill--active': pwrMeterMode==='peak'}"
                    title="Peak-hold — pins the highest reading for ~2.5s then decays. Sampled at 25Hz, so very short spikes can be missed; not true envelope-peak PEP."
                    @click="setPwrMeterMode('peak')">PEAK</button>
          </span>
        </div>
        <div class="band-row" style="grid-template-columns:auto 1fr auto;">
          <span class="band-row__name" style="width:auto">{{ Math.round(pwrDisplay || 0) }} W</span>
          <div class="band-row__bar" style="height:10px;position:relative;">
            <div :style="{height:'100%', width: pwrPct + '%', background: pwrBarColor, transition:'width 0.3s'}"></div>
            <!-- 25/50/75% tick marks -->
            <div style="position:absolute;inset:0;pointer-events:none;">
              <span style="position:absolute;top:0;bottom:0;left:25%;width:1px;background:var(--border);opacity:0.5;"></span>
              <span style="position:absolute;top:0;bottom:0;left:50%;width:1px;background:var(--border);opacity:0.7;"></span>
              <span style="position:absolute;top:0;bottom:0;left:75%;width:1px;background:var(--border);opacity:0.5;"></span>
            </div>
          </div>
          <span title="Auto-ranging scale: 5 / 10 / 25 / 50 / 100 / 250 / 500 / 1k / 1.5k / 2k / 5k W full scale — bar picks the smallest band that holds the current reading."
                :style="{fontSize:'var(--fs-xs)', color:'var(--text-dim)', fontWeight:500, whiteSpace:'nowrap'}">
            / {{ pwrBandLabel }}
          </span>
        </div>

        <!-- SWR tiles -->
        <div class="tiles">
          <div class="tile">
            <div class="tile__lbl">ATU SWR</div>
            <div class="tile__val" :style="{color: swrColor(state.atuswr)}">{{ state.atuswr != null ? state.atuswr.toFixed(2) : '—' }}</div>
          </div>
          <div class="tile">
            <div class="tile__lbl">Antenna SWR</div>
            <div class="tile__val" :style="{color: swrColor(state.antswr)}">{{ state.antswr != null ? state.antswr.toFixed(2) : '—' }}</div>
          </div>
        </div>

        <!-- Warnings / Alarms -->
        <div class="tiles">
          <div class="tile">
            <div class="tile__lbl">Warnings</div>
            <div class="tile__val" :style="{color: state.warnings === 'No Warnings' ? 'var(--green)' : 'var(--amber)', fontSize:'var(--fs-sm)'}">{{ state.warnings || '—' }}</div>
          </div>
          <div class="tile">
            <div class="tile__lbl">Alarms</div>
            <div class="tile__val" :style="{color: state.alarms === 'No Alarms' ? 'var(--green)' : 'var(--red)', fontSize:'var(--fs-sm)'}">{{ state.alarms || '—' }}</div>
          </div>
        </div>

        <!-- Hardware telemetry -->
        <div class="solar-sec-label">Hardware</div>
        <div class="tiles">
          <div class="tile">
            <div class="tile__lbl">V PA</div>
            <div class="tile__val">{{ state.vpa != null ? state.vpa.toFixed(1) : '—' }}<span class="tile__sub-unit">V</span></div>
          </div>
          <div class="tile">
            <div class="tile__lbl">I PA</div>
            <div class="tile__val">{{ state.ipa != null ? state.ipa.toFixed(1) : '—' }}<span class="tile__sub-unit">A</span></div>
          </div>
          <div class="tile">
            <div class="tile__lbl">Temp Upper</div>
            <div class="tile__val" :style="{color: tempColor(state.tempUpper)}">{{ state.tempUpper != null ? Math.round(state.tempUpper) : '—' }}<span class="tile__sub-unit">°C</span></div>
          </div>
          <div class="tile">
            <div class="tile__lbl">Temp Lower</div>
            <div class="tile__val" :style="{color: tempColor(state.tempLower)}">{{ state.tempLower != null ? Math.round(state.tempLower) : '—' }}<span class="tile__sub-unit">°C</span></div>
          </div>
        </div>

        <!-- Collapsible: Operating -->
        <div class="section">
          <div class="section__header" @click="sec.operating = !sec.operating">
            <span class="chev">{{ sec.operating ? '▼' : '▶' }}</span>
            <span>Operating</span>
          </div>
          <div class="section__body" :class="{ 'is-collapsed': !sec.operating }">
            <div style="display:grid;grid-template-columns:repeat(2,1fr);gap:4px;">
              <button class="btn btn--ghost" :disabled="!powerOn" @click="sendCmd('INPUT')">Input</button>
              <button class="btn btn--ghost" :disabled="!powerOn" @click="sendCmd('ANTENNA')">Antenna</button>
            </div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:4px;margin-top:4px;">
              <button class="btn btn--ghost" :disabled="!powerOn" @click="sendCmd('BAND_MINUS')">◀ Band</button>
              <button class="btn btn--ghost" :disabled="!powerOn" @click="sendCmd('BAND_PLUS')">Band ▶</button>
            </div>
          </div>
        </div>

        <!-- Collapsible: ATU manual tune -->
        <div class="section">
          <div class="section__header" @click="sec.atu = !sec.atu">
            <span class="chev">{{ sec.atu ? '▼' : '▶' }}</span>
            <span>ATU Manual</span>
          </div>
          <div class="section__body" :class="{ 'is-collapsed': !sec.atu }">
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:4px;">
              <button class="btn btn--ghost" :disabled="!powerOn" @click="sendCmd('L_MINUS')">L −</button>
              <button class="btn btn--ghost" :disabled="!powerOn" @click="sendCmd('L_PLUS')">L +</button>
              <button class="btn btn--ghost" :disabled="!powerOn" @click="sendCmd('C_MINUS')">C −</button>
              <button class="btn btn--ghost" :disabled="!powerOn" @click="sendCmd('C_PLUS')">C +</button>
            </div>
            <button class="btn btn--blue" :disabled="!powerOn" @click="sendCmd('SET')" style="margin-top:4px;">SET (save ATU)</button>
          </div>
        </div>

        <!-- Collapsible: Display + navigation -->
        <div class="section">
          <div class="section__header" @click="sec.display = !sec.display">
            <span class="chev">{{ sec.display ? '▼' : '▶' }}</span>
            <span>Display</span>
          </div>
          <div class="section__body" :class="{ 'is-collapsed': !sec.display }">
            <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:4px;">
              <button class="btn btn--ghost" :disabled="!powerOn" @click="sendCmd('BL_ON')">BL ON</button>
              <button class="btn btn--ghost" :disabled="!powerOn" @click="sendCmd('BL_OFF')">BL OFF</button>
              <button class="btn btn--ghost" :disabled="!powerOn" @click="sendCmd('DISPLAY')">Display</button>
            </div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:4px;margin-top:4px;">
              <button class="btn btn--ghost" :disabled="!powerOn" @click="sendCmd('LEFT')">◀</button>
              <button class="btn btn--ghost" :disabled="!powerOn" @click="sendCmd('RIGHT')">▶</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  `,
  setup() {
    const expanded = ref(false);
    const sec = reactive({ operating: false, atu: false, display: false });
    const state = reactive({
      model:null, mode:null, rxtx:null, band:null, input:null, txant:null,
      pwrlvl:null, pwr:0, pwr_avg:null, pwr_peak:null, pwrMax:1500, atuswr:null, antswr:null,
      vpa:null, ipa:null, tempUpper:null, tempLower:null, tempComb:null,
      warnings:null, alarms:null, usb:false, tune:false
    });

    const powerOn = computed(() => !!state.usb);
    const isTransmitting = computed(() => state.rxtx === 'TRANSMIT');

    // Auto-ranging power bar — picks the smallest ladder rung that
    // contains the current reading, so a 3W tune carrier shows as
    // ~60% of a 5W bar and a 1200W blast shows as 80% of a 1500W bar.
    // Matches the legacy /ui SPE Panel behaviour (with a finer ladder).
    const PWR_LADDER = [5, 10, 25, 50, 100, 250, 500, 1000, 1500, 2000, 5000];

    // Output-power meter mode: 'raw' (instantaneous, ~25Hz during TX,
    // jittery), 'avg' (spe-remote's server-side EMA, settles over ~1s —
    // closer to a transceiver's AVG ballistic), or 'peak' (server-side
    // peak-hold: pins the highest sample for ~2.5s then decays back at a
    // constant rate). PEAK is a SAMPLED approximation, not true
    // envelope-peak PEP — see the pill tooltip and protocol.py's
    // p_out_peak doc comment. Persisted in localStorage (shared with the
    // legacy /ui D1 panel — same origin). Falls back to 'raw' automatically
    // if the connected server hasn't sent the chosen field yet (see
    // pwrHasAvg / pwrHasPeak), so it's safe to deploy ahead of the
    // server/flow update.
    const pwrMeterMode = ref(localStorage.getItem('speMeterMode') || 'raw');
    function setPwrMeterMode(m) {
      pwrMeterMode.value = m;
      try { localStorage.setItem('speMeterMode', m); } catch (e) {}
    }
    // null (not 0) when the server build predates the field — lets the
    // AVG/PEAK pills hide cleanly instead of offering a dead button.
    const pwrHasAvg  = computed(() => state.pwr_avg  != null);
    const pwrHasPeak = computed(() => state.pwr_peak != null);
    // The single value every part of the meter reads from. Honours the
    // selected mode but falls back to raw if that field isn't available.
    const pwrDisplay = computed(() => {
      if (pwrMeterMode.value === 'avg'  && pwrHasAvg.value)  return state.pwr_avg;
      if (pwrMeterMode.value === 'peak' && pwrHasPeak.value) return state.pwr_peak;
      return state.pwr;
    });

    const pwrBandMax = computed(() => {
      const p = parseFloat(pwrDisplay.value) || 0;
      for (let i = 0; i < PWR_LADDER.length; i++) {
        if (p <= PWR_LADDER[i]) return PWR_LADDER[i];
      }
      return PWR_LADDER[PWR_LADDER.length - 1];
    });
    const pwrPct = computed(() => {
      const p = parseFloat(pwrDisplay.value) || 0;
      const max = pwrBandMax.value;
      if (!max) return 0;
      return Math.min(100, Math.max(0, (p / max) * 100));
    });
    // Pretty-print the current band ceiling: 5W, 100W, 1k W, 1.5k W, 5k W…
    const pwrBandLabel = computed(() => {
      const m = pwrBandMax.value;
      if (m >= 1000) {
        const k = m / 1000;
        return (k % 1 === 0 ? k.toFixed(0) : k.toFixed(1)) + 'k W';
      }
      return m + ' W';
    });
    const pwrBarColor = computed(() => {
      const p = pwrPct.value;
      if (p > 85) return 'var(--red)';
      if (p > 65) return 'var(--amber)';
      return 'var(--green)';
    });
    const pwrLvlColor = computed(() => {
      if (state.pwrlvl === 'Maximum') return 'var(--red)';
      if (state.pwrlvl === 'Middle')  return 'var(--amber)';
      return 'var(--accent)';
    });

    function swrColor(s) {
      if (s == null) return 'var(--muted)';
      if (s >= 2.0) return 'var(--red)';
      if (s >= 1.5) return 'var(--amber)';
      return 'var(--green)';
    }
    function tempColor(t) {
      if (t == null) return 'var(--muted)';
      if (t >= 80) return 'var(--red)';
      if (t >= 60) return 'var(--amber)';
      return 'var(--green)';
    }

    function togglePower() {
      const next = powerOn.value ? 'OFF_SPE' : 'ON_SPE';
      const msg = powerOn.value
        ? 'Power OFF the SPE amplifier?'
        : 'Power ON the SPE amplifier?';
      if (!confirm(msg)) return;
      uibuilder.send({ topic: 'spe/cmd', payload: { type: 'spePower', value: next } });
    }
    function sendCmd(cmd) {
      uibuilder.send({ topic: 'spe/cmd', payload: { type: 'speCmd', value: cmd } });
    }
    function confirmTune() {
      if (!confirm('Start ATU TUNE?\n\nTransmit a low-power tuning carrier within a few seconds to start tuning.')) return;
      sendCmd('TUNE');
    }

    // ───────── ATU band-sweep state + actions ─────────────────────
    // Reactive sweep panel state. show=open/closed; running=Pi has
    // accepted a SWEEP_STARTED phase; progress=parsed N/M from
    // SWEEP_STEP messages. Sweep buttons send {type:'speTuneBand',
    // value:'20m'} or {type:'speTuneStop'} via the same uibuilder
    // command channel; vue_spe_cmd_router_01 translates to the
    // tune_band:<band> / tune_stop payloads spe-remote expects.
    const sweepBands = ["160m","80m","60m","40m","30m","20m",
                        "17m","15m","12m","10m","6m"];
    const sweep = reactive({
      show: false,
      selectedBand: "20m",
      running: false,
      phase: "",
      message: "",
      current: 0,
      total: 0,
    });
    const sweepPct = computed(() => {
      if (!sweep.total) return 0;
      if (sweep.phase === "SWEEP_DONE") return 100;
      return Math.max(0, Math.min(100,
        (sweep.current - 1) / sweep.total * 100
      ));
    });
    const sweepPhaseColor = computed(() => {
      const p = sweep.phase;
      if (p === "SUCCESS" || p === "SWEEP_DONE") return "var(--green)";
      if (p === "FAIL")    return "var(--red)";
      if (p === "ABORT")   return "var(--amber)";
      if (sweep.running)   return "var(--amber)";
      return "var(--muted)";
    });
    function startSweep() {
      if (sweep.running) return;
      if (!confirm("Start ATU sweep on " + sweep.selectedBand +
                   "? Select the antenna on the amp first. The radio's " +
                   "current band rules the sweep, and STBY/OPERATE is " +
                   "handled automatically.")) return;
      sweep.running = true;
      sweep.phase = "STARTED";
      sweep.message = sweep.selectedBand + " requested";
      sweep.current = 0;
      sweep.total = 0;
      uibuilder.send({
        topic: "spe/cmd",
        payload: { type: "speTuneBand", value: sweep.selectedBand },
      });
    }
    function stopSweep() {
      uibuilder.send({
        topic: "spe/cmd",
        payload: { type: "speTuneStop" },
      });
    }
    function handleTuneEvent(p) {
      if (!p || !p.tune_event) return;
      const phase = p.tune_event;
      sweep.phase = phase;
      sweep.message = p.tune_message || "";
      if (phase === "STARTED" || phase === "SWEEP_STARTED") {
        sweep.running = true;
      }
      if (["SUCCESS","FAIL","ABORT","SWEEP_DONE"].includes(phase)) {
        sweep.running = false;
      }
      if (phase === "SWEEP_STEP") {
        const m = (p.tune_message || "").match(/^(\d+)\s*\/\s*(\d+)/);
        if (m) {
          sweep.current = parseInt(m[1], 10);
          sweep.total = parseInt(m[2], 10);
        }
      } else if (phase === "SWEEP_DONE") {
        sweep.current = sweep.total;
      }
    }

    // The band picker follows the radio: the amp's band tracks the
    // radio's freq via CAT, so every state update pre-selects that
    // band. A manual click still works (the server only trusts it
    // when the radio's band can't be read — radio rules otherwise),
    // but the next band change re-follows.
    function autoSelectBand(band) {
      const key = String(band || "").toLowerCase();
      if (!sweep.running && sweepBands.includes(key)) {
        sweep.selectedBand = key;
      }
    }

    onMounted(() => {
      uibuilder.onTopic('spe', (msg) => {
        if (msg && msg.payload && typeof msg.payload === 'object') {
          Object.assign(state, msg.payload);
          autoSelectBand(state.band);
        }
      });
      // Pi-side ws_parse_node fans tune_event messages out on the
      // 'spe/tune' topic. See vu2cpl-shack flows.json patch from
      // 2026-06-19 (the SPE-tab SWEEP-panel commit).
      uibuilder.onTopic('spe/tune', (msg) => {
        if (msg && msg.payload) handleTuneEvent(msg.payload);
      });
    });

    return { expanded, sec, state, powerOn, isTransmitting, pwrPct, pwrBandMax, pwrBandLabel, pwrBarColor, pwrLvlColor, swrColor, tempColor, togglePower, sendCmd, confirmTune,
             pwrMeterMode, setPwrMeterMode, pwrHasAvg, pwrHasPeak, pwrDisplay,
             sweep, sweepBands, sweepPct, sweepPhaseColor, startSweep, stopSweep };
  }
};

// === FlexRadio card ===
const FlexCard = {
  template: `
    <div class="card">
      <div class="card__header" @click="expanded = !expanded">
        <span class="chev">{{ expanded ? '▼' : '▶' }}</span>
        <span>FlexRadio {{ state.model || '6600' }}</span>
        <span v-if="!expanded" class="summary">
          <span v-if="primarySlice" :style="{color: summaryColor, fontWeight:700}">
            {{ primarySlice.freq }} {{ primarySlice.mode }}
          </span>
          <span v-else :style="{color:'var(--muted)'}">—</span>
        </span>
      </div>

      <div class="card__body" :class="{ 'is-collapsed': !expanded }">

        <!-- Header info: connection / callsign / clients -->
        <div class="statusline">
          <span :style="{color: state.model ? 'var(--green)' : 'var(--muted)'}">●</span>
          <strong>{{ state.model || '— (not connected)' }}</strong>
          <span v-if="state.callsign">Call <strong>{{ state.callsign }}</strong></span>
          <span v-if="clientNames">Clients <strong>{{ clientNames }}</strong></span>
        </div>

        <!-- Active slices table -->
        <div class="solar-sec-label">Active Slices</div>
        <div v-if="activeSlices.length === 0" class="empty-row">No active slices</div>
        <table v-else class="slice-tbl">
          <tbody>
            <tr v-for="sl in activeSlices" :key="sl.slice"
                :class="sliceRowClass(sl)">
              <td class="slice-tbl__letter">{{ sl.slice }}</td>
              <td class="slice-tbl__freq">{{ sl.freq }}</td>
              <td class="slice-tbl__mode">{{ sl.mode }}</td>
              <td class="slice-tbl__state">
                <span :style="{color: sliceColor(sl), fontWeight:700}">{{ sliceLabel(sl) }}</span>
              </td>
              <td class="slice-tbl__client">{{ sl.client || '—' }}</td>
            </tr>
          </tbody>
        </table>

        <!-- Power settings -->
        <div class="tiles">
          <div class="tile">
            <div class="tile__lbl">RF Power</div>
            <div class="tile__val">{{ state.rfpower ?? '—' }}<span class="tile__sub-unit">W</span></div>
          </div>
          <div class="tile">
            <div class="tile__lbl">Tune Power</div>
            <div class="tile__val">{{ state.tunepower ?? '—' }}<span class="tile__sub-unit">W</span></div>
          </div>
        </div>

        <!-- Hardware telemetry -->
        <div class="solar-sec-label">Hardware</div>
        <div class="tiles">
          <div class="tile">
            <div class="tile__lbl">PA Temp</div>
            <div class="tile__val" :style="{color: tempColor(state.patemp)}">{{ state.patemp ?? '—' }}<span class="tile__sub-unit">°C</span></div>
          </div>
          <div class="tile">
            <div class="tile__lbl">PA Volts</div>
            <div class="tile__val">{{ state.pavolts ?? '—' }}<span class="tile__sub-unit">V</span></div>
          </div>
          <div class="tile">
            <div class="tile__lbl">Input</div>
            <div class="tile__val">{{ state.involts ?? '—' }}<span class="tile__sub-unit">V</span></div>
          </div>
          <div class="tile">
            <div class="tile__lbl">Fan</div>
            <div class="tile__val">{{ state.fan ?? '—' }}<span class="tile__sub-unit">RPM</span></div>
          </div>
        </div>
      </div>
    </div>
  `,
  setup() {
    const expanded = ref(false);
    const state = reactive({
      model:null, callsign:null, clients:[], slices:{},
      activeSlices:[], rfpower:null, tunepower:null,
      patemp:null, pavolts:null, involts:null, fan:null
    });

    const activeSlices = computed(() => state.activeSlices || []);
    // Actual TX state comes from flexState.txstate ('READY' = RX, anything else = transmitting).
    // Slice .isTx only indicates which slice is TX-armed, not whether the radio is keyed.
    const isTransmitting = computed(() => {
      const t = (state.txstate || '').toUpperCase();
      return t && t !== 'READY' && t !== 'STANDBY';
    });
    const primarySlice = computed(() => {
      // Show the TX-armed slice while transmitting, else the first active slice
      return (isTransmitting.value && activeSlices.value.find(s => s.isTx)) || activeSlices.value[0] || null;
    });
    const clientNames = computed(() => {
      const cs = state.clients;
      if (!cs) return null;
      if (Array.isArray(cs)) return cs.length ? cs.join(', ') : null;
      return String(cs);
    });

    function tempColor(t) {
      const n = parseFloat(t);
      if (isNaN(n)) return 'var(--muted)';
      if (n >= 60) return 'var(--red)';
      if (n >= 50) return 'var(--amber)';
      return 'var(--green)';
    }

    onMounted(() => {
      uibuilder.onTopic('flex', (msg) => {
        if (msg && msg.payload && typeof msg.payload === 'object') {
          Object.assign(state, msg.payload);
        }
      });
    });

    // Tri-state slice colour:
    //   RX (green)         — not TX-armed
    //   TX-armed (amber)   — TX-armed but radio not actually keyed
    //   TX active (red)    — TX-armed AND radio is keyed (txstate ≠ READY)
    function sliceColor(sl) {
      if (!sl.isTx)              return 'var(--green)';
      if (isTransmitting.value)  return 'var(--red)';
      return 'var(--amber)';
    }
    function sliceLabel(sl) { return sl.isTx ? 'TX' : 'RX'; }
    function sliceRowClass(sl) {
      if (!sl.isTx)              return 'slice-row--rx';
      if (isTransmitting.value)  return 'slice-row--tx-active';
      return 'slice-row--tx-armed';
    }

    // Collapsed-header summary: pick the most "alarming" slice colour
    const summaryColor = computed(() => {
      if (isTransmitting.value && activeSlices.value.some(s => s.isTx)) return 'var(--red)';
      if (activeSlices.value.some(s => s.isTx))                          return 'var(--amber)';
      return 'var(--green)';
    });
    const summaryLabel = computed(() => {
      if (isTransmitting.value && activeSlices.value.some(s => s.isTx)) return '⚡ TX';
      if (activeSlices.value.some(s => s.isTx))                          return '◆ TX-armed';
      return '✓ RX';
    });

    return {
      expanded, state, activeSlices, isTransmitting, primarySlice, clientNames, tempColor,
      sliceColor, sliceLabel, sliceRowClass, summaryColor, summaryLabel
    };
  }
};

// === Power Control card ===
const PowerCard = {
  template: `
    <div class="card">
      <div class="card__header" @click="expanded = !expanded">
        <span class="chev">{{ expanded ? '▼' : '▶' }}</span>
        <span>Power Control</span>
        <span v-if="!expanded" class="summary">
          <span :style="{color:'var(--accent)', fontWeight:600}">{{ onCount }}/{{ plugs.length }}</span>
          <span v-if="state.energy?.power != null">·</span>
          <span v-if="state.energy?.power != null" :style="{color:'var(--text)', fontWeight:600}">
            {{ state.energy.power }} W
          </span>
        </span>
      </div>

      <div class="card__body" :class="{ 'is-collapsed': !expanded }">

        <!-- Plugs in 2 rows of 5 (second row merges 4relay + 16A) -->
        <div class="plug-grid">
          <template v-for="(row, ri) in plugRows" :key="ri">
            <button v-for="p in row" :key="p.topic"
                    class="plug"
                    :class="plugClass(p)"
                    @click="toggle(p.topic)">
              <span class="plug__dot"></span>
              <span class="plug__lbl">{{ p.label }}</span>
              <span v-if="p.topic === 'cmnd/powerstrip1/POWER2' && rotatorRemain" class="plug__sub">⏱ {{ rotatorRemain }}</span>
            </button>
          </template>
        </div>

        <div v-if="state.energy" class="energy-row">
          <div class="energy-tile">
            <div class="energy-tile__lbl">Voltage</div>
            <div class="energy-tile__val">{{ state.energy.voltage ?? '—' }}<span class="unit">V</span></div>
          </div>
          <div class="energy-tile">
            <div class="energy-tile__lbl">Current</div>
            <div class="energy-tile__val">{{ state.energy.current ?? '—' }}<span class="unit">A</span></div>
          </div>
          <div class="energy-tile">
            <div class="energy-tile__lbl">Power</div>
            <div class="energy-tile__val">{{ state.energy.power ?? '—' }}<span class="unit">W</span></div>
          </div>
          <div class="energy-tile">
            <div class="energy-tile__lbl">Today</div>
            <div class="energy-tile__val">{{ state.energy.today ?? '—' }}<span class="unit">kWh</span></div>
          </div>
        </div>

        <!-- Solar inverter row (Deye via shack/solar/inverter, 1-min cron).
             Two tiles, each half the row: Grid (state + per-phase volts) and
             Battery (SOC + charge state + power merged onto one tile). -->
        <div v-if="solar" class="energy-row energy-row--wide">
          <div class="energy-tile">
            <div class="energy-tile__lbl">Grid</div>
            <div class="energy-tile__val" :style="{color: solarColor(solar.grid_on ? 'var(--green)' : 'var(--red)')}">
              {{ solar.grid_on ? 'ON' : 'OFF' }}
            </div>
            <div v-if="!mains" class="energy-tile__sub energy-tile__sub--big">{{ gridVText }}</div>
          </div>
          <div class="energy-tile">
            <div class="energy-tile__lbl">Battery</div>
            <div class="energy-tile__val" :style="{color: solarColor(socColor)}">
              {{ solar.batt_soc ?? '—' }}<span class="unit">%</span>
            </div>
            <div class="energy-tile__sub energy-tile__sub--big"
                 :style="{color: solarColor(battStateColor)}">{{ battSummary }}</div>
          </div>
        </div>

        <!-- Month / year energy totals (added 2026-11-13, v56): solar, house load and BESCOM
             import / export in kWh. From Home Assistant's long-term statistics (backfilled from
             the Deye Cloud archive), summed by solar_inverter_mqtt.py from meridianpi5's
             :8765/api/energy and carried in shack/solar/inverter as "totals" (refreshed every 10 min). -->
        <div v-if="solar && solar.totals" class="energy-row energy-row--wide"
             :class="{ 'is-stale': totalsStale }">
          <div v-for="t in totalTiles" :key="t.k" class="energy-tile" :title="t.tip">
            <div class="energy-tile__lbl">{{ t.lbl }}</div>
            <div class="energy-tile__val" style="color: var(--amber)">☀ {{ t.pv }}<span class="unit">kWh</span></div>
            <div class="energy-tile__sub energy-tile__sub--big">Load {{ t.load }}</div>
            <div class="energy-tile__sub">Grid ↓{{ t.imp }} ↑{{ t.exp }}</div>
          </div>
        </div>

        <!-- Mains V (added 2026-11-07, v49): one dual-needle dial per phase. Bold needle and big
             number = stabilised voltage at the inverter input (phases.grid_v), green 207-253 V, amber /
             red outside; thin grey needle and small "raw" line = raw mains at the incomer, before the
             servo stabiliser (shack/mains-monitor/state, ESP32 + Selec MFM384, 10 s). Scale 180-290 V: green 207-253, amber 253-265, red above 265 (inverter
             trip; the servo cuts out at 270). Per-phase kW appears once the meter's CTs are fitted.
             Under the dials, a sparkline (10 min live, or a longer window): raw thin, stabilised bold. -->
        <div v-if="mains" class="energy-row energy-row--graph">
          <div class="energy-tile energy-tile--graph" :class="{ 'is-stale': mainsStale }">
            <div class="phase-head">
              <span class="energy-tile__lbl">Mains V · stabilised / raw</span>
              <span class="phase-val" :style="{color: mains.supply === 'lost' || mains.supply === false ? 'var(--red)' : 'var(--text-dim)'}">{{ mainsSupplyText }}</span>
            </div>
            <div class="mains-dials">
              <svg v-for="g in mainsDials" :key="g.k" class="mains-dial" viewBox="0 0 100 76">
                <path v-for="b in MAINS_BANDS" :key="b.c" :d="b.d" :stroke="b.c" class="mains-band"/>
                <line v-for="t in MAINS_TICKS" :key="t.v" :x1="t.x1" :y1="t.y1" :x2="t.x2" :y2="t.y2" class="mains-tick"/>
                <line v-if="g.rawP" x1="50" y1="50" :x2="g.rawP[0]" :y2="g.rawP[1]" class="mains-needle--raw"/>
                <line v-if="g.stabP" x1="50" y1="50" :x2="g.stabP[0]" :y2="g.stabP[1]" :stroke="g.stabColor" class="mains-needle--stab"/>
                <circle cx="50" cy="50" r="3.2" :fill="g.stabColor"/>
                <text x="6" y="12" class="mains-ph" :fill="g.color">{{ g.name }}</text>
                <text x="50" y="65" class="mains-num" :fill="g.stabColor">{{ g.stab }}</text>
                <text x="50" y="74" class="mains-raw">raw <tspan :fill="g.rawColor">{{ g.raw }}</tspan></text>
                <text v-if="g.kw" x="94" y="12" class="mains-kw">{{ g.kw }}</text>
              </svg>
            </div>
            <svg class="phase-svg mains-spark" :viewBox="'0 0 ' + mainsSpark.W + ' ' + mainsSpark.H" preserveAspectRatio="none">
              <line v-if="mainsSpark.y265" x1="0" :y1="mainsSpark.y265" :x2="mainsSpark.W" :y2="mainsSpark.y265" class="phase-limit"/>
              <line v-if="mainsSpark.y255" x1="0" :y1="mainsSpark.y255" :x2="mainsSpark.W" :y2="mainsSpark.y255" class="phase-shed"/>
              <line v-for="gx in mainsSpark.vgrid" :key="'g' + gx" :x1="gx" y1="0" :x2="gx" :y2="mainsSpark.H" class="rawkw-grid"/>
              <path v-for="(d, k) in mainsSpark.raw" :key="'r' + k" :d="d" fill="none"
                    :stroke="PH_COLORS[k]" stroke-width="1" vector-effect="non-scaling-stroke" opacity="0.45"/>
              <path v-for="(d, k) in mainsSpark.stab" :key="'s' + k" :d="d" fill="none"
                    :stroke="PH_COLORS[k]" stroke-width="2" vector-effect="non-scaling-stroke"/>
            </svg>
            <!-- Window (added 2026-11-15, v57): 10 min is the live MQTT buffer; longer windows fetch
                 raw / stabilised volts and BESCOM kW from the :8765 phase-loads page on meridianpi5
                 (HA history up to 24 h, HA statistics beyond). Applies to the Raw kW graph too. -->
            <div class="pill-group mains-wins">
              <button v-for="w in MV_WINS" :key="w[0]" type="button" class="pill"
                      :class="{'pill--active': mvWin === w[0]}" @click="setMvWin(w[0])">{{ w[1] }}</button>
            </div>
            <div class="mains-legend">
              <span>{{ mainsSpark.label }}</span>
              <span><i class="mains-lg"></i>stabilised</span>
              <span><i class="mains-lg mains-lg--raw"></i>raw</span>
              <span><i class="mains-lg mains-lg--warn"></i>255 V</span>
              <span><i class="mains-lg mains-lg--trip"></i>265 V trip</span>
            </div>
            <!-- Raw kW (added 2026-11-11, v54): per-phase power at the incomer meter's CTs, last 10 min.
                 Everything drawn from the mains: house, geysers, battery charging. The meter's kW goes
                 negative on export, so the scale extends below the brighter 0 kW line when a phase exports. -->
            <template v-if="rawKw">
              <div class="phase-head rawkw-head">
                <span class="energy-tile__lbl">Raw kW · BESCOM</span>
                <span v-for="t in rawKw.tiles" :key="t.k" class="phase-val" :style="{color: t.color}">
                  {{ t.name }} <b>{{ t.kw }}</b><span class="unit">{{ t.unit }}</span>
                </span>
              </div>
              <svg class="phase-svg rawkw-svg" :viewBox="'0 0 ' + rawKw.W + ' ' + rawKw.H" preserveAspectRatio="none">
                <line v-for="g in rawKw.grid" :key="g.v" x1="0" :y1="g.y" :x2="rawKw.W" :y2="g.y"
                      :class="g.v === 0 ? 'rawkw-zero' : 'rawkw-grid'"/>
                <line v-for="gx in rawKw.vgrid" :key="'g' + gx" :x1="gx" y1="0" :x2="gx" :y2="rawKw.H" class="rawkw-grid"/>
                <path v-for="(d, k) in rawKw.lines" :key="k" :d="d" fill="none"
                      :stroke="PH_COLORS[k]" stroke-width="1.5" vector-effect="non-scaling-stroke"/>
              </svg>
              <div class="phase-foot">{{ rawKw.label }} · {{ rawKw.lo }} to {{ rawKw.hi }} kW · lines 1 kW apart{{ rawKw.lo < 0 ? ' · below the bright 0 line = export' : '' }}</div>
            </template>
          </div>
        </div>

        <!-- Phase loads (Deye per-phase load from shack/solar/phases — solar_phases_mqtt.py,
             a 5-s daemon on the Pi reading the Solarman logger directly, no HA in the path):
             R / Y / B over the last ~10 min (3-s Vue pushes, 200 kept client-side) with the
             5 kW per-phase off-grid limit (solid) and the 4.5 kW shedding threshold
             (dotted). Greys out when the feed is older than 30 s. Added 2026-10-19 (#55). -->
        <div v-if="phases" class="energy-row energy-row--graph">
          <div class="energy-tile energy-tile--graph" :class="{ 'is-stale': phaseStale }">
            <div class="phase-head">
              <span class="energy-tile__lbl">Phase loads · R Y B</span>
              <span v-for="t in phaseTiles" :key="t.k" class="phase-val" :style="{color: t.color}">
                {{ t.name }}·{{ t.term }} <b>{{ t.w == null ? '—' : t.w }}</b><span class="unit">W</span>
              </span>
            </div>
            <svg class="phase-svg" :viewBox="'0 0 ' + phaseSvg.W + ' ' + phaseSvg.H" preserveAspectRatio="none">
              <line x1="0" :y1="phaseSvg.yLimit" :x2="phaseSvg.W" :y2="phaseSvg.yLimit" class="phase-limit"/>
              <line x1="0" :y1="phaseSvg.yShed" :x2="phaseSvg.W" :y2="phaseSvg.yShed" class="phase-shed"/>
              <polyline v-for="(pts, k) in phaseSvg.lines" :key="k" :points="pts" fill="none"
                        :stroke="phaseTiles[k].color" stroke-width="1.5" vector-effect="non-scaling-stroke"/>
            </svg>
            <div class="phase-foot">last 10 min · solid 5 kW per-phase limit · dotted 4.5 kW shed · {{ phaseGrid }}</div>
          </div>
        </div>

        <!-- House load circuits (Tasmota switches + energy monitors) — tile = switch.
             All four across one row, so the W / kWh readings stack as two short
             lines rather than one long one that would clip at this tile width. -->
        <div v-if="state.energy?.house" class="energy-row">
          <div v-for="h in houseTiles" :key="h.key" class="energy-tile energy-tile--btn"
               title="Click to toggle" @click="toggleHouse(h)">
            <div class="energy-tile__lbl">{{ h.label }}</div>
            <div class="energy-tile__val" :style="{color: h.color}">{{ h.value }}</div>
            <div class="energy-tile__sub">{{ h.watts }}</div>
            <div v-if="h.kwh" class="energy-tile__sub">{{ h.kwh }}</div>
          </div>
        </div>
      </div>
    </div>
  `,
  setup() {
    const expanded = ref(false);
    const state = reactive({ power: {}, energy: null, rotatorTimerEnd: null });

    // All 10 outlets, ordered to match the existing /ui layout.
    // powerstrip2/3 removed 2026-12-07 (disconnected, kept as spares):
    // revert the commit after tag pre-ps23-removal-20261207 to bring them back.
    const plugs = [
      { topic:'cmnd/powerstrip1/POWER1', label:'13.8V SMPS' },
      { topic:'cmnd/powerstrip1/POWER2', label:'Rotator' },
      { topic:'cmnd/powerstrip1/POWER3', label:'UberSDR' },
      { topic:'cmnd/powerstrip1/POWER4', label:'Plug4' },
      { topic:'cmnd/powerstrip1/POWER5', label:'Antenna' },
      { topic:'cmnd/4relayboard/POWER1', label:'Flex ON' },
      { topic:'cmnd/4relayboard/POWER2', label:'Flex PTT' },
      { topic:'cmnd/4relayboard/POWER3', label:'Relay3' },
      { topic:'cmnd/4relayboard/POWER4', label:'Relay4' },
      { topic:'cmnd/16Amasterswitch/POWER1', label:'16A Mains', master: true }
    ];

    // Explicit row layout — 2 rows of 5 buttons each.
    // Row 1: powerstrip1 (5)  ·  Row 2: 4relayboard (4) + 16Amasterswitch (1)
    const plugRows = computed(() => {
      const byDev = {};
      plugs.forEach(p => {
        const dev = p.topic.split('/')[1];
        (byDev[dev] = byDev[dev] || []).push(p);
      });
      return [
        byDev['powerstrip1']    || [],
        [...(byDev['4relayboard'] || []), ...(byDev['16Amasterswitch'] || [])]
      ];
    });

    function plugIsOn(topic) {
      const v = state.power?.[topic];
      return v === 'ON' || v === true || v === 1;
    }
    function plugClass(p) {
      if (p.master) return 'plug--master';
      return plugIsOn(p.topic) ? 'plug--on' : 'plug--off';
    }
    function toggle(topic) {
      // Optimistic local flip
      if (state.power) state.power[topic] = plugIsOn(topic) ? 'OFF' : 'ON';
      uibuilder.send({ topic: 'power/cmd', payload: { type: 'togglePlug', plug: topic } });
    }
    const onCount = computed(() => plugs.filter(p => plugIsOn(p.topic)).length);

    // --- Solar inverter row (state.energy.solar from shack/solar/inverter) ---
    const solar = computed(() => state.energy?.solar || null);
    // Publisher crons every minute; grey the row out if the reading is stale.
    const solarStale = computed(() =>
      !solar.value?.ts || (Date.now() / 1000 - solar.value.ts) > 300);
    function solarColor(c) { return solarStale.value ? 'var(--text-dim)' : c; }
    const gridVText = computed(() => {
      const v = solar.value?.grid_v;   // inverter grid-input phase voltages (regs 598-600)
      // "233V 234V 232V" — a half-row tile has room for the per-phase unit
      // (14 chars ≈ 16px at the ~145px inner width); space is the separator.
      return Array.isArray(v) ? v.map(x => Math.round(x) + 'V').join(' ') : '';
    });
    const socColor = computed(() => {
      const s = solar.value?.batt_soc;
      if (s == null) return 'var(--text-dim)';
      return s >= 50 ? 'var(--green)' : s >= 20 ? 'var(--amber)' : 'var(--red)';
    });
    const battStateText = computed(() => {
      const st = solar.value?.batt_state;
      return st === 'charging' ? '⚡ CHG' : st === 'discharging' ? '▼ DIS' : st ? 'IDLE' : '—';
    });
    const battStateColor = computed(() => {
      const st = solar.value?.batt_state;
      return st === 'charging' ? 'var(--green)' : st === 'discharging' ? 'var(--amber)' : 'var(--text-dim)';
    });
    // Charge state + power on one line under the SOC — the sign is already
    // carried by CHG/DIS, so the wattage shows as a magnitude.
    const battSummary = computed(() => {
      const s = solar.value;
      if (!s || s.batt_p_w == null) return battStateText.value;
      return battStateText.value + ' ' + Math.abs(s.batt_p_w) + 'W';
    });

    // --- Month / year totals (solar.totals, kWh; see the template comment) ---
    const totalsStale = computed(() =>
      !solar.value?.totals?.ts || (Date.now() / 1000 - solar.value.totals.ts) > 3 * 3600);
    const totalTiles = computed(() => {
      const t = solar.value?.totals;
      if (!t) return [];
      const now = new Date();
      const tip = 'Solar production, house load, BESCOM import (↓) and export (↑) in kWh, from Home Assistant statistics.';
      return [
        { k: 'month', lbl: now.toLocaleString('en', { month: 'short' }) + ' total', tip, ...t.month },
        { k: 'year',  lbl: now.getFullYear() + ' total', tip, ...t.year }
      ];
    });

    // --- House load circuits (state.energy.house, keyed by Tasmota topic) ---
    // FORK: match these keys/labels to your own Tasmota house-load devices.
    const HOUSE_ORDER = [
      { key: 'FF_LOAD',      label: 'FF Load' },
      { key: 'GF_LOAD',      label: 'GF Load' },
      { key: 'GF_Dryer_Kit', label: 'Dryer Kit' },
      { key: 'GF_UTILITY',   label: 'Utility' }
    ];
    const houseTiles = computed(() => {
      const house = state.energy?.house || {};
      const now = Date.now() / 1000;
      return HOUSE_ORDER.map(({ key, label }) => {
        const d = house[key];
        // SENSOR arrives every ~60 s; treat >5 min silence (or LWT Offline) as offline
        const offline = !d || d.online === false || !d.ts || (now - d.ts) > 300;
        const relay = d?.relay;
        return {
          key, label,
          value: offline ? '—' : relay === true ? 'ON' : relay === false ? 'OFF' : '—',
          // Two short lines instead of "123 W · 0.25 kWh": a quarter-row tile
          // is ~61px inside its padding and the joined string clips there.
          watts: offline ? 'offline' : (d.p != null ? d.p + 'W' : ''),
          kwh:   offline ? '' : (d.today != null ? d.today + 'kWh' : ''),
          color: offline ? 'var(--text-dim)' : relay ? 'var(--green)' : 'var(--red)'
        };
      });
    });
    function toggleHouse(h) {
      const q = h.value === 'ON' ? `Turn ${h.label} OFF?`
              : h.value === 'OFF' ? `Turn ${h.label} ON?`
              : `Toggle ${h.label}?`;
      if (!confirm(q)) return;
      fetch('/power/house-toggle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dev: h.key })
      });
      // No optimistic flip — the stat/<dev>/POWER echo lands within ~1 s
      // and rides the normal 3 s builder tick back into the tile.
    }

    // Rotator auto-off countdown (driven by flow.rotatorTimerEnd from Node-RED)
    const rotatorRemain = ref(null);
    let rotInt = null;
    function refreshRotator() {
      const end = state.rotatorTimerEnd;
      if (!end) { rotatorRemain.value = null; if (rotInt) { clearInterval(rotInt); rotInt = null; } return; }
      function tick() {
        const rem = Math.max(0, Math.round((end - Date.now()) / 1000));
        const m = Math.floor(rem / 60), s = rem % 60;
        rotatorRemain.value = m + ':' + String(s).padStart(2, '0');
        if (rem <= 0) { rotatorRemain.value = null; if (rotInt) { clearInterval(rotInt); rotInt = null; } }
      }
      tick();
      if (!rotInt) rotInt = setInterval(tick, 1000);
    }

    onMounted(() => {
      uibuilder.onTopic('power', (msg) => {
        if (msg && msg.payload && typeof msg.payload === 'object') {
          Object.assign(state, msg.payload);
          refreshRotator();
        }
      });
    });

    // --- Phase loads tile (state.energy.phases from shack/solar/phases, 5-s daemon) ---
    const phases = computed(() => state.energy?.phases || null);
    const phaseStale = computed(() =>
      !phases.value?.ts || (Date.now() / 1000 - phases.value.ts) > 30);
    const PH_NAMES = ['R', 'Y', 'B'];                                   // inverter L1/L2/L3 (re-landed 2026-10-19)
    // Y phase has its own yellow so it is not mistaken for the amber warning colour (2026-11-13).
    const PH_COLORS = ['var(--red)', 'var(--ph-y)', 'var(--accent)'];
    const PH_LIMIT = 5000, PH_SHED = 4500, PH_KEEP = 200;              // 200 × 3 s ≈ 10 min
    const phaseHist = reactive([]);                                     // [{ ts, l: [W, W, W] }]
    watch(phases, (p) => {
      if (!p || !Array.isArray(p.load) || p.load.length !== 3) return;
      const last = phaseHist[phaseHist.length - 1];
      if (last && last.ts === p.ts) return;                             // same 5-s sample re-pushed
      phaseHist.push({ ts: p.ts, l: p.load.map(Number) });
      while (phaseHist.length > PH_KEEP) phaseHist.shift();
    }, { immediate: true });
    const phaseSvg = computed(() => {
      const W = 300, H = 80, n = phaseHist.length;
      const maxV = Math.max(PH_LIMIT * 1.1, ...phaseHist.flatMap(s => s.l));
      const y = v => H - (v / maxV) * H;
      const x = i => n > 1 ? (i / (n - 1)) * W : W;
      const lines = [0, 1, 2].map(k =>
        phaseHist.map((s, i) => x(i).toFixed(1) + ',' + y(s.l[k]).toFixed(1)).join(' '));
      return { W, H, lines, yLimit: y(PH_LIMIT), yShed: y(PH_SHED) };
    });
    const phaseTiles = computed(() => [0, 1, 2].map(k => ({
      k, name: PH_NAMES[k], term: 'L' + (k + 1), color: PH_COLORS[k],
      w: phases.value?.load?.[k] ?? null
    })));
    // --- Mains V dials (state.energy.mains from shack/mains-monitor/state, 10 s) ---
    const mains = computed(() => state.energy?.mains || null);
    const mainsStale = computed(() => !mains.value?.ts || (Date.now() / 1000 - mains.value.ts) > 60);
    const stabV = computed(() => phases.value?.grid_v || solar.value?.grid_v || null);
    const MV_MIN = 180, MV_MAX = 290;
    function mvPt(v, r) {                                               // 180 V at the left, 290 V at the right
      const f = Math.max(0, Math.min(1, (v - MV_MIN) / (MV_MAX - MV_MIN)));
      const a = Math.PI * (1 - f);
      return [+(50 + r * Math.cos(a)).toFixed(2), +(50 - r * Math.sin(a)).toFixed(2)];
    }
    function mvArc(v0, v1, r) {
      const p0 = mvPt(v0, r), p1 = mvPt(v1, r);
      return 'M' + p0[0] + ' ' + p0[1] + ' A' + r + ' ' + r + ' 0 0 1 ' + p1[0] + ' ' + p1[1];
    }
    const MAINS_BANDS = [[180, 207, 'var(--amber)'], [207, 253, 'var(--green)'], [253, 265, 'var(--amber)'], [265, 290, 'var(--red)']]
      .map(([a, b, c]) => ({ d: mvArc(a, b, 40), c }));
    const MAINS_TICKS = [200, 220, 240, 260, 280].map(v => {
      const a = mvPt(v, 35), b = mvPt(v, 44);
      return { v, x1: a[0], y1: a[1], x2: b[0], y2: b[1] };
    });
    const mainsDials = computed(() => [0, 1, 2].map(k => {
      const r = mains.value?.v?.[k], st = stabV.value?.[k], kw = mains.value?.kw?.[k];
      const live = r != null && r >= 50;
      return {
        k, name: PH_NAMES[k], color: PH_COLORS[k],
        raw: live ? Math.round(r) : '—', stab: st != null && st >= 50 ? Math.round(st) : '—',
        rawColor: !live ? 'var(--text-dim)' : r >= 265 ? 'var(--red)' : r >= 255 ? 'var(--amber)' : 'var(--text)',
        // the stabilised voltage is what the house gets, so it is the highlighted needle and number
        stabColor: !(st >= 50) ? 'var(--text-dim)' : st >= 265 || st < 180 ? 'var(--red)' : st > 253 || st < 207 ? 'var(--amber)' : 'var(--green)',
        rawP: live ? mvPt(r, 30) : null, stabP: st != null && st >= 50 ? mvPt(st, 36) : null,
        kw: !kw ? '' : kw < 0 ? (-kw).toFixed(1) + ' kW exp' : kw.toFixed(1) + ' kW'
      };
    }));
    const mainsSupplyText = computed(() => {
      const m = mains.value; if (!m) return '';
      if (m.supply === 'lost' || m.supply === false) return 'RAW SUPPLY LOST';
      return m.hz ? m.hz.toFixed(1) + ' Hz' : '';
    });
    const MV_KEEP_S = 600;
    const mainsHist = reactive({ raw: [], stab: [], kw: [] });          // [{ ts, v: [V, V, V] }] (kw: kW)
    function mvPush(arr, ts, v) {
      if (!ts || !Array.isArray(v) || v.length !== 3) return;
      const last = arr[arr.length - 1];
      if (last && last.ts === ts) return;                               // same sample re-pushed every 3 s
      arr.push({ ts, v: v.map(x => x == null ? null : Number(x)) });
      while (arr.length && arr[0].ts < ts - MV_KEEP_S) arr.shift();
    }
    watch(mains, m => { if (m) { mvPush(mainsHist.raw, m.ts, m.v); mvPush(mainsHist.kw, m.ts, m.kw); } }, { immediate: true });
    watch(phases, p => p && mvPush(mainsHist.stab, p.ts, p.grid_v), { immediate: true });
    // Window for the Mains V sparkline and the Raw kW graph. 10 min = the live MQTT buffer above; longer
    // windows come from the :8765 phase-loads page (power-management load_monitor.py on meridianpi5), which
    // reads HA history up to 24 h and HA statistics (5-min / hourly peaks) beyond.
    const MV_WINS = [[10, '10 min'], [1440, '24 h'], [4320, '3 d'], [10080, '1 wk'], [43200, '1 mo'], [129600, '3 mo']];
    const MV_API = '/mains/history';                                    // Node-RED relays to meridianpi5 :8765 (a Dock web app cannot fetch another host)
    const MV_GRID = { 1440: [21600, '6 h'], 4320: [86400, '1 day'], 10080: [86400, '1 day'], 43200: [7 * 86400, '7 days'], 129600: [14 * 86400, '14 days'] };
    let mvSaved = 10; try { mvSaved = +localStorage.getItem('mvWin') || 10; } catch (e) {}
    const mvWin = ref(MV_WINS.some(w => w[0] === mvSaved) ? mvSaved : 10);
    const mvHist = ref(null);                                           // { win, now, raw, stab, kw }: [[ts, v], ...] per phase
    const mvErr = ref('');
    async function mvLoad() {
      const w = mvWin.value;
      if (w === 10) { mvHist.value = null; mvErr.value = ''; return; }
      try {
        const ac = new AbortController(); setTimeout(() => ac.abort(), 30000);
        const h = await (await fetch(MV_API + '?minutes=' + w, { signal: ac.signal })).json();
        if (w !== mvWin.value) return;                                  // another pill was picked meanwhile
        if (!h.raw) throw new Error(h.error || 'no data');
        mvHist.value = { win: w, now: Date.now() / 1000, raw: h.raw, stab: h.stab,
                         kw: h.incomer.map(a => a.map(p => [p[0], p[1] == null ? null : p[1] / 1000])) };
        mvErr.value = '';
      } catch (e) { if (w === mvWin.value) mvErr.value = 'history unavailable'; }
    }
    function setMvWin(w) { mvWin.value = w; try { localStorage.setItem('mvWin', w); } catch (e) {} mvLoad(); }
    mvLoad(); setInterval(mvLoad, 300000);
    // One series per phase as [[ts, v], ...] plus the span, from the live buffer or the fetched window.
    function mvSeries(key, liveArr) {
      const h = mvHist.value;
      if (mvWin.value !== 10 && h && h.win === mvWin.value) return h[key];
      return [0, 1, 2].map(k => liveArr.map(s => [s.ts, s.v[k]]));
    }
    function mvFrame(live) {
      const h = mvHist.value, hist = mvWin.value !== 10 && h && h.win === mvWin.value;
      const span = hist ? h.win * 60 : MV_KEEP_S, now = hist ? h.now : live;
      const name = MV_WINS.find(w => w[0] === mvWin.value)[1], g = hist ? MV_GRID[h.win] : null;
      const vt = [];
      if (g) { const tz = -new Date().getTimezoneOffset() * 60;         // gridlines on local midnight
        for (let t = Math.ceil((now - span + tz) / g[0]) * g[0] - tz; t < now; t += g[0]) vt.push(t); }
      const label = mvWin.value === 10 ? '10 min' : mvErr.value ? name + ' · ' + mvErr.value
                  : hist ? name + ' · lines ' + g[1] + ' apart' : name + ' · loading';
      return { span, now, vt, label };
    }
    // A missing reading (meter or MQTT blip) is bridged unless it lasts over 10 min; below `cut`
    // (a real supply cut) the line breaks. Same rule as the :8765 page.
    function mvPath(a, t0, x, y, cut) {
      let d = '', pen = false, pt = null, miss = false;
      for (const [t, v] of a) {
        if (t < t0) continue;
        if (v == null) { miss = true; continue; }
        if (cut != null && v < cut) { pen = false; miss = false; continue; }
        if (miss && pt != null && t - pt > 600) pen = false;
        miss = false; pt = t;
        d += (pen ? 'L' : 'M') + x(t) + ' ' + y(v); pen = true;
      }
      return d;
    }
    const mainsSpark = computed(() => {
      const W = 300, H = 50;
      const f = mvFrame(Math.max(mainsHist.raw.at(-1)?.ts || 0, mainsHist.stab.at(-1)?.ts || 0));
      const t0 = f.now - f.span, raw = mvSeries('raw', mainsHist.raw), stab = mvSeries('stab', mainsHist.stab);
      let lo = 225, hi = 260;                                           // zoom to the data so the gap shows
      for (const set of [raw, stab]) for (const a of set) for (const [t, v] of a)
        if (t >= t0 && v != null && v >= 150) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
      lo = Math.floor(lo - 3); hi = Math.ceil(hi + 3);
      const x = t => ((t - t0) / f.span * W).toFixed(1);
      const y = v => (H - (Math.max(lo, Math.min(hi, v)) - lo) / (hi - lo) * H).toFixed(1);
      return { W, H, label: f.label, vgrid: f.vt.map(x), y255: hi >= 255 ? y(255) : null, y265: hi >= 265 ? y(265) : null,
               raw: raw.map(a => mvPath(a, t0, x, y, 150)), stab: stab.map(a => mvPath(a, t0, x, y, 150)) };
    });
    // Raw kW at the incomer: negative = export, so the scale reaches below 0 when a phase exports.
    const rawKw = computed(() => {
      const h = mainsHist.kw; if (!h.length) return null;
      const W = 300, H = 60, f = mvFrame(h.at(-1).ts), t0 = f.now - f.span, ser = mvSeries('kw', h);
      let lo = 0, hi = 1;
      for (const a of ser) for (const [t, v] of a) if (t >= t0 && v != null) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
      lo = Math.floor(lo); hi = Math.ceil(hi);
      const x = t => ((t - t0) / f.span * W).toFixed(1);
      const y = v => (H - (v - lo) / (hi - lo) * H).toFixed(1);
      const grid = []; for (let v = lo; v <= hi; v++) grid.push({ v, y: y(v) });
      const lines = ser.map(a => mvPath(a, t0, x, y, null));
      const cur = h.at(-1).v;
      const tiles = [0, 1, 2].map(k => {
        const v = cur[k];
        return { k, name: PH_NAMES[k], color: PH_COLORS[k],
                 kw: v == null ? '—' : Math.abs(v).toFixed(1), unit: v != null && v < 0 ? 'kW exp' : 'kW' };
      });
      return { W, H, lo, hi, grid, lines, tiles, label: f.label, vgrid: f.vt.map(x) };
    });
    const phaseGrid = computed(() =>
      phases.value ? (phases.value.grid_on ? 'grid ON' : 'grid OFF') + (phases.value.soc != null ? ' · SOC ' + phases.value.soc + '%' : '') : '');

    return { expanded, state, plugs, plugRows, plugClass, plugIsOn, toggle, onCount, rotatorRemain,
             solar, solarColor, gridVText, socColor, battStateText, battStateColor, battSummary, totalTiles, totalsStale,
             phases, phaseStale, phaseSvg, phaseTiles, phaseGrid,
             mains, mainsStale, mainsDials, mainsSpark, mainsSupplyText, rawKw, MV_WINS, mvWin, setMvWin, MAINS_BANDS, MAINS_TICKS, PH_COLORS,
             houseTiles, toggleHouse };
  }
};

// === Fleet Monitor card (was "RPi Fleet" until v67: the fleet also has the
// Red Pitaya, the Web-888, HassPi and the x86 UberSDR box). Topics stay rpi/<host>/... ===
const RPiCard = {
  template: `
    <div class="card">
      <div class="card__header" @click="expanded = !expanded">
        <span class="chev">{{ expanded ? '▼' : '▶' }}</span>
        <span>Fleet Monitor</span>
        <span v-if="!expanded" class="summary">
          <span :style="{color: anyOffline ? 'var(--red)' : 'var(--green)', fontWeight:700}">
            {{ onlineCount }}/{{ hosts.length }} online
          </span>
          <span v-if="hottestPi">·</span>
          <span v-if="hottestPi" :style="{color: tempColor(hottestPi.temp), fontWeight:700}">
            {{ hottestPi.name }} {{ hottestPi.temp }}°C
          </span>
        </span>
      </div>

      <div class="card__body" :class="{ 'is-collapsed': !expanded }">

        <div class="rpi-grid">
          <div v-for="h in hosts" :key="h" class="rpi-host" :class="hostClass(h)">
            <div class="rpi-host__top">
              <span class="rpi-host__name">
                <span class="dot" :style="{color: statusColor(h)}"></span>
                {{ h }}
              </span>
              <span class="rpi-host__actions">
                <button class="btn btn--amber" @click="doReboot(h)">Reboot</button>
                <button class="btn btn--red"   @click="doShutdown(h)">Shutdown</button>
              </span>
            </div>

            <div class="rpi-host__metrics">
              <div class="rpi-metric">
                <div class="rpi-metric__lbl">CPU</div>
                <div class="rpi-metric__val" :style="{color: cpuColor(dev(h).cpu)}">{{ dev(h).cpu ?? '—' }}%</div>
                <div class="rpi-metric__bar"><div :style="{width:(dev(h).cpu||0)+'%', background:cpuColor(dev(h).cpu)}"></div></div>
              </div>
              <div class="rpi-metric">
                <div class="rpi-metric__lbl">Temp</div>
                <div class="rpi-metric__val" :style="{color: tempColor(dev(h).temp)}">{{ dev(h).temp ?? '—' }}°C</div>
                <div class="rpi-metric__bar"><div :style="{width:tempPct(dev(h).temp)+'%', background:tempColor(dev(h).temp)}"></div></div>
              </div>
              <div class="rpi-metric">
                <div class="rpi-metric__lbl">Mem</div>
                <div class="rpi-metric__val" :style="{color: pctColor(dev(h).mem)}">{{ dev(h).mem ?? '—' }}%</div>
                <div class="rpi-metric__bar"><div :style="{width:(dev(h).mem||0)+'%', background:pctColor(dev(h).mem)}"></div></div>
              </div>
              <div class="rpi-metric">
                <div class="rpi-metric__lbl">Disk</div>
                <div class="rpi-metric__val" :style="{color: pctColor(dev(h).disk)}">{{ dev(h).disk ?? '—' }}%</div>
                <div class="rpi-metric__bar"><div :style="{width:(dev(h).disk||0)+'%', background:pctColor(dev(h).disk)}"></div></div>
              </div>
            </div>

            <div class="rpi-host__meta">
              <span>IP {{ dev(h).ip || '—' }}</span>
              <span>Up {{ fmtUptime(dev(h).uptime) }}</span>
              <span v-if="dev(h).lastSeen">Seen {{ dev(h).lastSeen }}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  `,
  setup() {
    const expanded = ref(false);
    const state = reactive({ devices: {} });

    function dev(h) { return state.devices?.[h] || {}; }

    const hosts = computed(() => Object.keys(state.devices || {}).sort());

    const onlineCount = computed(() => hosts.value.filter(h => dev(h).status === 'online').length);
    const anyOffline  = computed(() => hosts.value.some(h => dev(h).status !== 'online'));
    const hottestPi   = computed(() => {
      let best = null;
      hosts.value.forEach(h => {
        const t = parseFloat(dev(h).temp);
        if (!isNaN(t) && (!best || t > best.temp)) best = { name: h, temp: t };
      });
      return best;
    });

    function statusColor(h) { return dev(h).status === 'online' ? 'var(--green)' : 'var(--red)'; }
    function hostClass(h)   { return dev(h).status === 'online' ? 'rpi-host--online' : 'rpi-host--offline'; }

    function pctColor(v) {
      const n = parseFloat(v);
      if (isNaN(n)) return 'var(--muted)';
      if (n >= 90) return 'var(--red)';
      if (n >= 70) return 'var(--amber)';
      return 'var(--green)';
    }
    function cpuColor(v) { return pctColor(v); }
    function tempColor(v) {
      const n = parseFloat(v);
      if (isNaN(n)) return 'var(--muted)';
      if (n >= 75) return 'var(--red)';
      if (n >= 60) return 'var(--amber)';
      return 'var(--green)';
    }
    function tempPct(v) {
      const n = parseFloat(v);
      if (isNaN(n)) return 0;
      return Math.min(100, Math.max(0, n));  // simple 0–100°C scale
    }
    function fmtUptime(u) {
      if (!u) return '—';
      const str = String(u).trim();
      if (!/^\d+$/.test(str)) {
        // human string: monitor.sh's "6 hours, 34 minutes" → "6h 34m";
        // monitor_redpitaya.sh's "3d 2h" is already compact
        return str.replace(/\s*weeks?,?/g, 'w').replace(/\s*days?,?/g, 'd')
                  .replace(/\s*hours?,?/g, 'h').replace(/\s*minutes?,?/g, 'm');
      }
      const s = parseInt(str, 10);  // plain seconds (HassPi)
      const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
      return (d ? d + 'd ' : '') + (h || d ? h + 'h ' : '') + m + 'm';
    }

    function doReboot(host) {
      if (!confirm(`Reboot ${host}?\n\nIt will be unreachable for ~30 seconds.`)) return;
      uibuilder.send({ topic: 'rpi/cmd', payload: { type: 'rpiReboot', host } });
    }
    function doShutdown(host) {
      if (!confirm(`SHUTDOWN ${host}?\n\nIt will NOT restart automatically — you'll need to power-cycle it manually.`)) return;
      uibuilder.send({ topic: 'rpi/cmd', payload: { type: 'rpiShutdown', host } });
    }

    onMounted(() => {
      uibuilder.onTopic('rpi', (msg) => {
        if (msg && msg.payload && typeof msg.payload === 'object') {
          Object.assign(state, msg.payload);
        }
      });
    });

    return {
      expanded, state, hosts, dev,
      onlineCount, anyOffline, hottestPi,
      statusColor, hostClass, pctColor, cpuColor, tempColor, tempPct, fmtUptime,
      doReboot, doShutdown
    };
  }
};

// === RBN Skimmer Monitor card ===
// ── DXCA card (2026-11-07) ─────────────────────────────────────────────────
// Read-only view of DXCA's retained MQTT status (flow tab "DXCA" → topic
// 'dxca'): DXCC/slot totals, award counts, cluster nodes, the last five
// alerts. Replaces the Node-RED DXCC Tracker card (hidden since 2026-08-27).
// Controls (filters, blacklist, refresh) live in DXCA's own web UI.
const DXCA_URL = 'http://192.168.1.109:7580/';
const DXCACard = {
  template: `
    <div class="card" :style="{opacity: stale ? 0.55 : 1}">
      <div class="card__header" @click="expanded = !expanded">
        <span class="chev">{{ expanded ? '▼' : '▶' }}</span>
        <span>DXCA</span>
        <span v-if="!expanded" class="summary">
          <span :style="{fontWeight:700, color:'var(--accent)'}">{{ st.dxcc_worked ?? '—' }} entities</span>
          <span>·</span>
          <span :style="{color: clusterColor, fontWeight:600}">{{ online ?? '—' }}/{{ total ?? '—' }} clusters</span>
          <template v-if="alerts.length">
            <span>·</span>
            <span style="color:var(--text)">🔔 {{ alerts[0].callsign }}<span v-if="alerts[0].count > 1" style="color:var(--muted); margin-left:0.3em">({{ alerts[0].count }})</span><span v-if="alerts[0].band" style="color:var(--accent); margin-left:0.4em">{{ alerts[0].band }}</span><span style="color:var(--muted); margin-left:0.4em">{{ agoLong(alerts[0].time_unix) }}</span></span>
          </template>
        </span>
      </div>

      <div class="card__body" :class="{ 'is-collapsed': !expanded }">
        <div v-if="!user" class="statusline"><span style="color:var(--muted)">No status from DXCA yet</span></div>

        <template v-else>
          <div class="statusline" style="flex-wrap:wrap; gap:var(--sp-3);">
            <span title="confirmed / worked">Entities <strong style="color:var(--accent)">{{ st.dxcc_confirmed ?? '—' }}</strong>
              <span style="color:var(--muted)">/ {{ st.dxcc_worked ?? '—' }} ✓</span></span>
            <span title="confirmed / worked">Slots <strong style="color:var(--green)">{{ st.slots_confirmed ?? '—' }}</strong>
              <span style="color:var(--muted)">/ {{ st.slots_worked ?? '—' }} ✓</span></span>
            <span v-if="st.challenge_worked != null">Challenge <strong>{{ st.challenge_worked }}</strong></span>
          </div>
          <div v-if="aw" class="statusline" style="flex-wrap:wrap; gap:var(--sp-3);">
            <span>WAS <strong>{{ aw.was_confirmed }}</strong><span style="color:var(--muted)">/{{ aw.was_worked }}</span></span>
            <span>WAZ <strong>{{ aw.waz_confirmed }}</strong><span style="color:var(--muted)">/{{ aw.waz_worked }}</span></span>
            <span>IOTA <strong>{{ aw.iota_confirmed }}</strong><span style="color:var(--muted)">/{{ aw.iota_worked }}</span></span>
            <span v-if="aw.triple_play">Triple Play <strong>{{ aw.triple_play }}</strong></span>
          </div>

          <div class="dxcc-alerts">
            <div class="dxcc-alerts__title">LAST ALERTS · {{ alerts.length }}</div>
            <div class="dxcc-alerts__list" v-if="alerts.length">
              <div v-for="(a, i) in alerts" :key="i" class="dxcc-alert dxcc-alert--src" :class="'dxcc-alert--' + sev(a.level)"
                   :title="[a.dxcc_name, 'from ' + (a.source || '?'), a.spotter && 'spotted by ' + a.spotter, a.count > 1 && a.count + ' alerts sent'].filter(Boolean).join(' · ')">
                <span class="dxcc-alert__time">{{ ago(a.time_unix) }}</span>
                <span class="dxcc-alert__freq">{{ a.band || '—' }}</span>
                <span class="dxcc-alert__mode">{{ a.mode || '—' }}</span>
                <!-- (n) = alerts sent for this call, band, mode and level. DXCA folds
                     and counts them (v2.27.0); an older DXCA sends no count. -->
                <span class="dxcc-alert__call">{{ a.callsign || '?' }}<span v-if="a.count > 1" class="dxcc-alert__n">({{ a.count }})</span></span>
                <span class="dxcc-alert__entity">{{ a.dxcc_name || '' }}</span>
                <span class="dxcc-alert__src">{{ a.source || '' }}</span>
                <span class="dxcc-alert__type" :style="{color: levelColor(a.level)}">{{ levelLabel(a.level) }}</span>
              </div>
            </div>
            <div v-else class="dxcc-alerts__empty">No alerts yet</div>
          </div>
        </template>

        <div v-if="nodeNames.length" style="display:flex; flex-wrap:wrap; gap:6px; margin-top:var(--sp-2);">
          <span v-for="n in nodeNames" :key="n" class="cluster-pill" style="cursor:default;"
                :class="srv.nodes[n].connected ? 'cluster-pill--ok' : 'cluster-pill--off'"
                :title="srv.nodes[n].state + ' · ' + srv.nodes[n].spots + ' spots'">
            <span class="dot"></span>{{ n }}
          </span>
        </div>

        <div class="statusline" style="margin-top:var(--sp-2); flex-wrap:wrap; gap:var(--sp-3);">
          <span v-if="user && user.qso_count != null">Log <strong>{{ user.qso_count.toLocaleString() }}</strong> QSOs</span>
          <span v-if="user && user.last_refresh_unix">ClubLog <strong>{{ ago(user.last_refresh_unix) }}</strong></span>
          <span v-if="srv && srv.version" style="color:var(--muted)">v{{ srv.version }}</span>
          <a :href="url" target="_blank" rel="noopener" style="color:var(--accent); margin-left:auto;" @click.stop>Open DXCA ↗</a>
        </div>
      </div>
    </div>
  `,
  setup() {
    let init = true;
    try { init = localStorage.getItem('dxcaOpen') !== '0'; } catch (e) {}
    const expanded = ref(init);
    watch(expanded, v => { try { localStorage.setItem('dxcaOpen', v ? '1' : '0'); } catch (e) {} });
    const state = reactive({ server: null, user: null });
    const now = ref(Math.floor(Date.now() / 1000));
    let timer = null;

    const srv = computed(() => state.server || {});
    const user = computed(() => state.user);
    const st = computed(() => (state.user && state.user.stats) || {});
    const aw = computed(() => state.user && state.user.award_stats);
    const alerts = computed(() => (state.user && state.user.recent_alerts) || []);
    const online = computed(() => state.server ? state.server.online : null);
    const total = computed(() => state.server ? state.server.total : null);
    const nodeNames = computed(() => Object.keys(srv.value.nodes || {}).sort());
    const clusterColor = computed(() => online.value == null ? 'var(--muted)'
      : online.value === total.value ? 'var(--green)' : online.value === 0 ? 'var(--red)' : 'var(--amber)');
    // DXCA publishes every 60 s; three missed ticks means DXCA or its MQTT
    // destination is down, so the card dims rather than showing old numbers as live.
    const stale = computed(() => {
      const ts = Math.max(state.server?.ts || 0, state.user?.ts || 0);
      return !ts || now.value - ts > 180;
    });

    function ago(t) {
      if (!t) return '—';
      const s = Math.max(0, now.value - t);
      if (s < 60) return 'now';
      if (s < 3600) return Math.floor(s / 60) + 'm';
      if (s < 86400) return Math.floor(s / 3600) + 'h';
      return Math.floor(s / 86400) + 'd';
    }
    // Collapsed header: '13 min ago', so the age can't be read as a band (13m).
    function agoLong(t) {
      if (!t) return '';
      const s = Math.max(0, now.value - t);
      if (s < 60) return 'now';
      if (s < 3600) return Math.floor(s / 60) + ' min ago';
      if (s < 86400) return Math.floor(s / 3600) + ' h ago';
      return Math.floor(s / 86400) + ' d ago';
    }
    const LABEL = { newDXCC: 'NEW DXCC', newBand: 'NEW BAND', newMode: 'NEW MODE', newSlot: 'NEW SLOT',
                    newZone: 'NEW ZONE', newState: 'NEW STATE', newIOTA: 'NEW IOTA', newGrid: 'NEW GRID',
                    unconfDXCC: '? DXCC', unconfBand: '? BAND', unconfMode: '? MODE', unconfSlot: '? SLOT',
                    unconfZone: '? ZONE', unconfState: '? STATE', unconfIOTA: '? IOTA', unconfGrid: '? GRID',
                    marathon: 'MARATHON' };
    function levelLabel(l) { return LABEL[l] || l || ''; }
    function levelColor(l) {
      return ({ newDXCC: 'var(--red)', newBand: 'var(--accent)', newMode: 'var(--amber)',
                newSlot: 'var(--accent)' })[l] || '#bc8cff';
    }
    function sev(l) { return l === 'newDXCC' ? 'red' : (l === 'newBand' || l === 'newSlot') ? 'blue' : 'amber'; }

    onMounted(() => {
      timer = setInterval(() => { now.value = Math.floor(Date.now() / 1000); }, 15000);
      uibuilder.onTopic('dxca', (msg) => {
        if (msg && msg.payload && typeof msg.payload === 'object') Object.assign(state, msg.payload);
        now.value = Math.floor(Date.now() / 1000);
      });
    });
    onUnmounted(() => { if (timer) clearInterval(timer); });

    return { expanded, srv, user, st, aw, alerts, online, total, nodeNames, clusterColor, stale,
             ago, agoLong, levelLabel, levelColor, sev, url: DXCA_URL };
  }
};

const RBNCard = {
  template: `
    <div class="card">
      <div class="card__header" @click="expanded = !expanded">
        <span class="chev">{{ expanded ? '▼' : '▶' }}</span>
        <span>RBN Skimmer</span>
        <span v-if="!expanded" class="summary">
          <span :style="{color: onlineCount === skimmerNames.length ? 'var(--green)' : 'var(--amber)', fontWeight:600}">
            {{ onlineCount }}/{{ skimmerNames.length }} online
          </span>
          <span>·</span>
          <span :style="{color:'var(--accent)', fontWeight:600}">{{ totalH1 }} spots/h</span>
        </span>
      </div>

      <div class="card__body" :class="{ 'is-collapsed': !expanded }">

        <div class="rbn-skim-list">
          <div v-for="name in skimmerNames" :key="name" class="rbn-skim"
               :class="{ 'rbn-skim--offline': !isOnline(skim(name)) }">
            <div class="rbn-skim__head">
              <span class="rbn-skim__name">
                <span class="dot" :style="{color: isOnline(skim(name)) ? 'var(--green)' : 'var(--red)'}"></span>
                {{ name }}
              </span>
              <span class="rbn-skim__last">
                <span v-if="skim(name).lastFreq" style="font-family:var(--font-mono); color:var(--accent)">{{ skim(name).lastFreq.toFixed(1) }} kHz</span>
                <span v-if="skim(name).lastSpot" style="color:var(--text-dim); margin-left:6px;">{{ skim(name).lastSpot }}</span>
              </span>
            </div>

            <!-- Spot counts 1h / 12h / 24h -->
            <div class="rbn-counts">
              <div v-for="w in ['h1','h12','h24']" :key="w" class="rbn-bucket">
                <div class="rbn-bucket__lbl">{{ w === 'h1' ? '1h' : w === 'h12' ? '12h' : '24h' }}</div>
                <div class="rbn-bucket__val">{{ skim(name)[w + '_total'] ?? 0 }}</div>
                <div class="rbn-bucket__sub">
                  <span style="color:var(--amber)">CW {{ skim(name)[w + '_cw'] ?? 0 }}</span>
                  <span style="color:var(--accent);margin-left:4px;">FT8 {{ skim(name)[w + '_ft8'] ?? 0 }}</span>
                </div>
              </div>
            </div>

            <!-- Skew calibration -->
            <div class="rbn-skew">
              <span>Skew</span>
              <strong :style="{color: skewColor(skim(name).skew)}">{{ fmtSkew(skim(name).skew) }}</strong>
              <span v-if="skim(name).skewAge > 0" style="color:var(--muted);font-size:var(--fs-xs);">{{ skim(name).skewAge }}d old</span>
              <span v-else-if="skim(name).skewSpots != null" style="color:var(--text-dim);font-size:var(--fs-xs);">{{ skim(name).skewSpots }} spots</span>
              <span v-if="skim(name).skew == null && state.skewTable" style="color:var(--muted);font-size:var(--fs-xs);">no sm7iun data</span>
            </div>
          </div>
        </div>

        <!-- Skimmer calibration history (sm7iun rbnhist.txt), one row per exact SSID -->
        <template v-if="state.skewTable && state.skewTable.rows">
          <div class="solar-sec-label" style="cursor:pointer;user-select:none;" @click="toggleCal">
            {{ calOpen ? '▼' : '▶' }} Skimmer calibration
            <span style="color:var(--muted);font-weight:400;text-transform:none;letter-spacing:0;margin-left:4px;">{{ calSummary }}</span>
          </div>
          <div v-if="calOpen" class="rbn-cal">
            <template v-for="r in calRows" :key="r.call">
              <span class="rbn-cal__call" :class="{ 'rbn-cal__call--mine': r.mine }">{{ r.call }}</span>
              <svg class="rbn-spark" viewBox="0 0 120 34" preserveAspectRatio="none">
                <title>{{ r.tip }}</title>
                <line x1="0" y1="10.5" x2="120" y2="10.5" class="rbn-spark__guide"/>
                <line x1="0" y1="23.5" x2="120" y2="23.5" class="rbn-spark__guide"/>
                <line x1="0" y1="17" x2="120" y2="17" class="rbn-spark__zero"/>
                <path v-if="r.p.seg" :d="r.p.seg" class="rbn-spark__line"/>
                <path v-if="r.p.g" :d="r.p.g" class="rbn-spark__dot" style="stroke:var(--green)"/>
                <path v-if="r.p.a" :d="r.p.a" class="rbn-spark__dot" style="stroke:var(--amber)"/>
                <path v-if="r.p.r" :d="r.p.r" class="rbn-spark__dot" style="stroke:var(--red)"/>
              </svg>
              <span class="rbn-cal__val">
                <template v-if="r.last != null">
                  <span :style="{color: skewColor(r.last)}">{{ fmtNum(r.last) }}</span><span v-if="r.age > 0" class="rbn-cal__age">{{ r.age }}d old</span>
                </template>
                <span v-else style="color:var(--muted)">no data</span>
              </span>
            </template>
          </div>
        </template>

        <div v-if="state.calFetched" class="statusline" style="margin-top:var(--sp-2);">
          <span>Calibration updated</span>
          <strong>{{ state.calFetched }}</strong>
        </div>
      </div>
    </div>
  `,
  setup() {
    const expanded = ref(false);
    const state = reactive({ skimmers: {}, calFetched: null, skewTable: null, sk1: null, sk2: null });

    const skimmerNames = computed(() => Object.keys(state.skimmers || {}));
    function skim(name) { return state.skimmers?.[name] || {}; }
    function isOnline(s) { return s.status === 'online'; }
    const onlineCount = computed(() => skimmerNames.value.filter(n => isOnline(skim(n))).length);
    const totalH1 = computed(() => skimmerNames.value.reduce((sum, n) => sum + (skim(n).h1_total || 0), 0));

    // sm7iun's rbnskew.csv gives skew in ppm (was mislabelled Hz until v44).
    // Bands match the D1 panel: <0.5 Excellent, <1.5 Acceptable, else needs adjusting.
    function fmtSkew(v) {
      if (v == null) return '—';
      const sign = v > 0 ? '+' : '';
      return sign + Number(v).toFixed(1) + ' ppm';
    }
    function skewColor(v) {
      if (v == null) return 'var(--muted)';
      const a = Math.abs(v);
      if (a >= 1.5) return 'var(--red)';
      if (a >= 0.5) return 'var(--amber)';
      return 'var(--green)';
    }
    function fmtNum(v) { return (v > 0 ? '+' : '') + Number(v).toFixed(1); }
    const MON = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
    function dm(iso) { return iso ? (+iso.slice(8, 10)) + ' ' + MON[+iso.slice(5, 7) - 1] : ''; }

    // Calibration history section; open state remembered per browser.
    let calInit = true;
    try { calInit = localStorage.getItem('rbnCalOpen') !== '0'; } catch (e) {}
    const calOpen = ref(calInit);
    function toggleCal() {
      calOpen.value = !calOpen.value;
      try { localStorage.setItem('rbnCalOpen', calOpen.value ? '1' : '0'); } catch (e) {}
    }
    // Daily skew on a shared ±3 ppm scale, same as the D1 panel. Values beyond
    // ±3 are pinned to the edge (the number beside it shows the real value).
    // Gaps are days with no data. Dots are zero-length round-capped segments,
    // so they stay round under preserveAspectRatio="none". The template draws
    // 0 (solid) and the ±1.5 ppm guides (dotted, where amber turns red) at
    // y = 17 and 17 ∓ 6.5 for this W/H/P.
    function sparkPaths(vals) {
      const W = 120, H = 34, P = 4, n = vals.length;
      const out = { seg: '', g: '', a: '', r: '' };
      let prev = false;
      vals.forEach((v, i) => {
        if (v == null) { prev = false; return; }
        const x = (n < 2 ? W / 2 : P + (W - 2 * P) * i / (n - 1)).toFixed(1);
        const y = (H / 2 - Math.max(-3, Math.min(3, v)) / 3 * (H / 2 - P)).toFixed(1);
        out.seg += (prev ? 'L' : 'M') + x + ' ' + y + ' ';
        const a = Math.abs(v);
        out[a < 0.5 ? 'g' : a < 1.5 ? 'a' : 'r'] += 'M' + x + ' ' + y + 'h0.01 ';
        prev = true;
      });
      return out;
    }
    const calRows = computed(() => {
      const t = state.skewTable;
      if (!t || !t.rows) return [];
      const days = t.days || [];
      return t.rows.map(r => ({
        ...r,
        p: sparkPaths(r.vals || []),
        tip: days.map((d, i) => d.slice(5) + '  ' + (r.vals[i] == null ? '—' : fmtNum(r.vals[i]))).join('\n')
      }));
    });
    const calSummary = computed(() => {
      const t = state.skewTable;
      if (!t || !t.rows) return '';
      return t.rows.length + ' local · to ' + dm(t.newest) + ' · ±3 ppm';
    });

    onMounted(() => {
      uibuilder.onTopic('rbn', (msg) => {
        if (msg && msg.payload && typeof msg.payload === 'object') {
          Object.assign(state, msg.payload);
        }
      });
    });

    return {
      expanded, state, skimmerNames, skim, isOnline,
      onlineCount, totalH1, fmtSkew, skewColor,
      fmtNum, calOpen, toggleCal, calRows, calSummary
    };
  }
};

// === GPS NTP / Chrony status card ===
const GpsNtpCard = {
  template: `
    <div class="card">
      <div class="card__header" @click="expanded = !expanded">
        <span class="chev">{{ expanded ? '▼' : '▶' }}</span>
        <span>GPS Time Server</span>
        <span v-if="!expanded" class="summary">
          <span :style="{color: stratumColor, fontWeight:600}">Stratum {{ state.stratum ?? '—' }}</span>
          <span>·</span>
          <span :style="{color: refColor, fontWeight:600}">{{ state.ref_name || '—' }}</span>
          <span v-if="state.system_time_offset_s != null">·</span>
          <span v-if="state.system_time_offset_s != null" :style="{color: offsetColor, fontWeight:600}">
            {{ fmtNs(state.system_time_offset_s) }}
          </span>
        </span>
      </div>

      <div class="card__body" :class="{ 'is-collapsed': !expanded }">

        <!-- Top status row -->
        <div class="statusline">
          <span :style="{color: state.host ? 'var(--green)' : 'var(--red)'}">●</span>
          <strong>{{ state.host || 'gpsntp' }}</strong>
          <span v-if="state.ts">· {{ ageStr }} ago</span>
        </div>

        <!-- Headline metrics: stratum, reference, fix -->
        <div class="tiles">
          <div class="tile">
            <div class="tile__lbl">Stratum</div>
            <div class="tile__val" :style="{color: stratumColor}">{{ state.stratum ?? '—' }}</div>
          </div>
          <div class="tile">
            <div class="tile__lbl">Reference</div>
            <div class="tile__val" :style="{color: refColor, fontSize:'var(--fs-sm)'}">{{ state.ref_name || '—' }}</div>
          </div>
          <div class="tile">
            <div class="tile__lbl">Fix</div>
            <div class="tile__val" :style="{color: fixColor}">{{ fixLabel }}</div>
          </div>
          <div class="tile">
            <div class="tile__lbl">Satellites</div>
            <div class="tile__val">{{ state.sat_used ?? '—' }}<span class="tile__sub-unit">/ {{ state.sat_seen ?? '—' }}</span></div>
          </div>
        </div>

        <!-- Offset / dispersion / skew metrics -->
        <div class="solar-sec-label">Sync Quality</div>
        <dl class="stats">
          <dt>System Offset</dt>     <dd :style="{color: offsetColor}">{{ fmtNs(state.system_time_offset_s) }}</dd>
          <dt>Last Offset</dt>       <dd>{{ fmtNs(state.last_offset_s) }}</dd>
          <dt>RMS Offset</dt>        <dd :style="{color: rmsColor}">{{ fmtNs(state.rms_offset_s) }}</dd>
          <dt>Root Dispersion</dt>   <dd :style="{color: dispColor}">{{ fmtNs(state.root_dispersion_s) }}</dd>
          <dt>Root Delay</dt>        <dd>{{ fmtNs(state.root_delay_s) }}</dd>
          <dt>Frequency Drift</dt>   <dd>{{ state.freq_ppm != null ? state.freq_ppm.toFixed(3) + ' ppm' : '—' }}</dd>
          <dt>Skew</dt>              <dd :style="{color: skewColor}">{{ state.skew_ppm != null ? state.skew_ppm.toFixed(3) + ' ppm' : '—' }}</dd>
          <dt>Leap</dt>              <dd>{{ state.leap || '—' }}</dd>
        </dl>
      </div>
    </div>
  `,
  setup() {
    const expanded = ref(false);
    const state = reactive({
      host:null, ts:null, stratum:null, ref_name:null, ref_id:null,
      system_time_offset_s:null, last_offset_s:null, rms_offset_s:null,
      root_delay_s:null, root_dispersion_s:null, freq_ppm:null, skew_ppm:null,
      leap:null, fix_mode:null, sat_used:null, sat_seen:null
    });

    // Tick to update "X seconds ago" label
    const tick = ref(0);
    setInterval(() => { tick.value++; }, 10000);
    const ageStr = computed(() => {
      tick.value;
      if (!state.ts) return '—';
      const sec = Math.max(0, Math.floor(Date.now() / 1000 - state.ts));
      if (sec < 60)    return sec + 's';
      if (sec < 3600)  return Math.floor(sec / 60) + 'm';
      return Math.floor(sec / 3600) + 'h';
    });

    // Format small times — chrony reports in seconds; we want ns/µs/ms readable
    function fmtNs(v) {
      if (v == null) return '—';
      const a = Math.abs(v);
      const sign = v < 0 ? '−' : '';
      if (a < 1e-6)  return sign + (a * 1e9).toFixed(0) + ' ns';
      if (a < 1e-3)  return sign + (a * 1e6).toFixed(1) + ' µs';
      if (a < 1)     return sign + (a * 1e3).toFixed(2) + ' ms';
      return sign + a.toFixed(3) + ' s';
    }

    // Threshold colours per the CLAUDE.md spec
    const offsetColor = computed(() => Math.abs(state.system_time_offset_s || 0) > 1e-3 ? 'var(--amber)' : 'var(--green)');
    const rmsColor    = computed(() => (state.rms_offset_s ?? 0) > 1e-3 ? 'var(--amber)' : 'var(--green)');
    const dispColor   = computed(() => (state.root_dispersion_s ?? 0) > 5e-3 ? 'var(--amber)' : 'var(--green)');
    const skewColor   = computed(() => Math.abs(state.skew_ppm ?? 0) > 1 ? 'var(--amber)' : 'var(--green)');
    const stratumColor = computed(() => state.stratum === 1 ? 'var(--green)' : (state.stratum != null && state.stratum < 5 ? 'var(--amber)' : 'var(--red)'));
    const refColor    = computed(() => /^PPS/i.test(state.ref_name || '') ? 'var(--green)' : 'var(--amber)');
    const fixColor    = computed(() => state.fix_mode === 3 ? 'var(--green)' : (state.fix_mode === 2 ? 'var(--amber)' : 'var(--red)'));
    const fixLabel    = computed(() => state.fix_mode === 3 ? '3D' : (state.fix_mode === 2 ? '2D' : (state.fix_mode === 1 ? 'No fix' : '—')));

    onMounted(() => {
      uibuilder.onTopic('gpsntp', (msg) => {
        if (msg && msg.payload && typeof msg.payload === 'object') {
          Object.assign(state, msg.payload);
        }
      });
    });

    return {
      expanded, state, ageStr, fmtNs,
      offsetColor, rmsColor, dispColor, skewColor,
      stratumColor, refColor, fixColor, fixLabel
    };
  }
};

// === Network Monitor card ===
const NetworkCard = {
  template: `
    <div class="card">
      <div class="card__header" @click="expanded = !expanded">
        <span class="chev">{{ expanded ? '▼' : '▶' }}</span>
        <span>Network Monitor</span>
        <span v-if="!expanded" class="summary">
          <span :style="{color: anyDown ? 'var(--red)' : 'var(--green)', fontWeight:700}">
            {{ upCount }}/{{ hosts.length }} up
          </span>
          <span v-if="avgMs != null">·</span>
          <span v-if="avgMs != null" :style="{color: latencyColor(avgMs), fontWeight:700}">{{ avgMs }}ms avg</span>
        </span>
      </div>

      <div class="card__body" :class="{ 'is-collapsed': !expanded }">

        <div class="net-grid">
          <div v-for="h in hosts" :key="h.key" class="net-tile" :class="tileClass(h)">
            <div class="net-tile__name">{{ h.label }}</div>
            <div class="net-tile__addr">{{ h.addr }}</div>
            <div class="net-tile__val" :style="{color: tileColor(h)}">
              <span class="dot"></span>
              {{ tileText(h) }}
            </div>
          </div>
        </div>

        <!-- Internet failover stats line -->
        <div class="statusline">
          <span>Internet
            <strong :style="{color: state.status ? 'var(--green)' : 'var(--red)'}">
              {{ state.status ? 'UP' : 'DOWN' }}
            </strong>
          </span>
          <span v-if="state.totalFails != null">Fails <strong>{{ state.totalFails }}</strong></span>
          <span v-if="state.lastFail">Last <strong>{{ state.lastFail }}</strong></span>
        </div>
      </div>
    </div>
  `,
  setup() {
    const expanded = ref(false);
    const state = reactive({ pings: {}, status: null, totalFails: null, lastFail: null });

    // Device label/addr now live in Node-RED (each "stamp X" function on the
    // Internet/network monitor flow tab) and arrive via state.pings[key] — this
    // card just renders whatever it's sent. ORDER only fixes display order and
    // which keys to show; adding a new device still means adding a ping+stamp
    // pair in Node-RED, then adding its key here (FORK: your device keys).
    const ORDER = ['Internet', 'Flex', 'OpenwebRX', 'RBN_PC', 'RBN_SDR', 'UBERSDR'];
    const hosts = computed(() => ORDER.map(key => {
      const p = state.pings?.[key];
      return { key, label: p?.label || key, addr: p?.addr || '' };
    }));

    function pingFor(key) { return state.pings?.[key] || {}; }
    function latencyColor(ms) {
      if (ms == null) return 'var(--muted)';
      if (ms < 50)   return 'var(--green)';
      if (ms < 200)  return 'var(--amber)';
      return 'var(--red)';
    }
    function tileClass(h) {
      const p = pingFor(h.key);
      if (p.up === false) return 'net-tile--down';
      if (p.up === true)  return 'net-tile--up';
      return 'net-tile--unknown';
    }
    function tileColor(h) {
      const p = pingFor(h.key);
      if (p.up === false) return 'var(--red)';
      return latencyColor(p.ms);
    }
    function tileText(h) {
      const p = pingFor(h.key);
      if (p.up === false) return 'DOWN';
      if (p.up === true && p.ms != null) return Math.round(p.ms) + ' ms';
      return '—';
    }

    const upCount = computed(() =>
      hosts.value.filter(h => pingFor(h.key).up === true).length
    );
    const anyDown = computed(() =>
      hosts.value.some(h => pingFor(h.key).up === false)
    );
    const avgMs = computed(() => {
      const ups = hosts.value.map(h => pingFor(h.key)).filter(p => p.up === true && p.ms != null);
      if (!ups.length) return null;
      return Math.round(ups.reduce((s, p) => s + p.ms, 0) / ups.length);
    });

    onMounted(() => {
      uibuilder.onTopic('network', (msg) => {
        if (msg && msg.payload && typeof msg.payload === 'object') {
          Object.assign(state, msg.payload);
        }
      });
    });

    return { expanded, state, hosts, pingFor, latencyColor, tileClass, tileColor, tileText, upCount, anyDown, avgMs };
  }
};

// === Top-bar with callsign + clocks + inline connection pill ===
const TopBar = {
  // No longer accepting `connected` from parent — it failed to propagate
  // through Vue's reactive prop chain on some browsers. The TopBar's own
  // tick() already reads window.__shackLastMsgAt every second and that's
  // demonstrably working, so we derive `connected` inline from the same
  // tick.
  template: `
    <div class="topbar">
      <div class="topbar__left">
        <div class="callsign-row">
          <span class="callsign">VU2CPL</span>
          <span class="conn-pill" :class="{ 'is-connected': connected }"
                :title="connected ? 'Live data flowing · last msg ' + lastMsgAge + 's ago' : diagText">
            <span class="dot"></span>
            <span>{{ connected ? 'LIVE' : 'OFFLINE' }}</span>
          </span>
          <!-- This page's build, always shown, so a stale page is easy to spot.
               Not DXCA's version, which is on the DXCA card. -->
          <span class="conn-build" :title="'Dashboard build ' + buildFull">{{ buildShort }}</span>
          <!-- Diagnostic strip — only visible when OFFLINE. Shows which
               of the 4 heartbeat paths are firing so we can debug on the
               device without Safari DevTools. Format:
                 uib7.6.2 · wrap=YES · oT3 oM7 dU0 dS0 · ∞s
               oT = onTopic-wrap bumps, oM = onChange('msg') bumps,
               dU = document uibuilder:msg, dS = uibuilder:stdMsgReceived. -->
          <span v-if="!connected" class="conn-diag" :title="diagText">{{ diagShort }}</span>
        </div>
        <div class="sub">MK83TE · Bengaluru · Shack Control</div>
      </div>
      <div class="clocks">
        <div class="clk"><div class="clk-lbl">UTC</div><div class="clk-val">{{ utc }}</div></div>
        <div class="clk"><div class="clk-lbl">IST</div><div class="clk-val">{{ ist }}</div></div>
        <div class="clk"><div class="clk-lbl">Sunrise</div><div class="clk-val amber">{{ sr }}</div></div>
        <div class="clk"><div class="clk-lbl">Sunset</div><div class="clk-val amber">{{ ss }}</div></div>
      </div>
    </div>
  `,
  setup() {
    const utc = ref('--:--:--');
    const ist = ref('--:--:--');
    const sr  = ref('05:56'); // TODO: compute properly or fetch from NR
    const ss  = ref('18:36');
    const lastMsgAge = ref('—');
    const diagShort  = ref('');
    const diagText   = ref('');
    const connected  = ref(false);
    const buildFull  = window.__shackBuild || '?';
    const buildShort = buildFull.split(' ')[0];      // "v74"
    const LIVE_WINDOW_MS = 8000;
    const pad = (n) => String(n).padStart(2, '0');
    function tick() {
      const now = new Date();
      utc.value = pad(now.getUTCHours()) + ':' + pad(now.getUTCMinutes()) + ':' + pad(now.getUTCSeconds());
      const istD = new Date(now.getTime() + (5 * 60 + 30) * 60_000);
      ist.value = pad(istD.getUTCHours()) + ':' + pad(istD.getUTCMinutes()) + ':' + pad(istD.getUTCSeconds());
      const t = window.__shackLastMsgAt || 0;
      const ageMs = t ? (Date.now() - t) : Infinity;
      lastMsgAge.value = isFinite(ageMs) ? Math.floor(ageMs / 1000) : '∞';
      // ── Connection-state derivation right here in the working tick ──
      const ioConn = window.__shackPaths && window.__shackPaths.ioConnectedSeen === true;
      connected.value = (ageMs < LIVE_WINDOW_MS) || ioConn;
      // Diagnostic strip when offline
      const p = window.__shackPaths || {};
      diagShort.value =
        'uib' + (p.uibuilderVersion || '?') +
        ' · wrap=' + (p.wrapInstalled ? 'Y' : 'N') +
        ' · oT' + (p.onTopicBumps     || 0) +
        ' oM' + (p.onChangeMsgBumps   || 0) +
        ' dU' + (p.domUibMsgBumps     || 0) +
        ' dS' + (p.domStdMsgBumps     || 0) +
        ' · ioC=' + (p.ioConnectedSeen == null ? '?' : (p.ioConnectedSeen ? 'Y' : 'N')) +
        ' · ' + lastMsgAge.value + 's';
      diagText.value = 'No msgs received in last ' + lastMsgAge.value + 's. Build ' + buildFull +
        ', uibuilder ' + (p.uibuilderVersion || '?') +
        ', onTopic-wrap ' + (p.wrapInstalled ? 'installed' : 'NOT installed') +
        ', counts onTopic=' + (p.onTopicBumps || 0) +
        ' onChange-msg=' + (p.onChangeMsgBumps || 0) +
        ' DOM:uibuilder:msg=' + (p.domUibMsgBumps || 0) +
        ' DOM:stdMsgReceived=' + (p.domStdMsgBumps || 0) +
        ', ioConnected=' + (p.ioConnectedSeen == null ? 'never seen' : p.ioConnectedSeen);
    }
    tick(); setInterval(tick, 500);   // 500ms so pill responds within a sec
    return { utc, ist, sr, ss, lastMsgAge, diagShort, diagText, connected, buildFull, buildShort };
  }
};

// === UberSDR card (receiver monitor — data via uibuilder topic 'ubersdr') ===
const UberSdrCard = {
  template: `
    <div class="card">
      <div class="card__header" @click="expanded = !expanded">
        <span class="chev">{{ expanded ? '▼' : '▶' }}</span>
        <span>UberSDR</span>
        <span v-if="!expanded" class="summary">
          <span :style="{color: state.online ? 'var(--green)' : 'var(--muted)', fontWeight:600}">
            {{ state.online ? '● ' + state.listeners + ' listening' : '○ offline' }}
          </span>
          <span v-if="state.online">·</span>
          <span v-if="state.online" :style="{color:'var(--accent)', fontWeight:600}">{{ egressLabel }}</span>
          <span v-if="state.online">·</span>
          <span v-if="state.online && state.cpuPct != null" :style="{color: cpuColor, fontWeight:600}">{{ Math.round(state.cpuPct) }}% cpu</span>
        </span>
      </div>

      <div class="card__body" :class="{ 'is-collapsed': !expanded }">
        <div class="tiles">
          <div class="tile"><div class="tile__lbl">Listeners <span style="opacity:.6">(humans)</span></div><div class="tile__val" :style="{color:'var(--green)', fontSize:'28px'}">{{ state.listeners }}</div><div style="font-size:var(--fs-xs);color:var(--muted);margin-top:2px">{{ state.viewers }} wf · {{ state.services }} svc</div></div>
          <div class="tile"><div class="tile__lbl">Sessions</div><div class="tile__val">{{ state.total }}</div></div>
          <div class="tile"><div class="tile__lbl">Egress</div><div class="tile__val" :style="{color:'var(--accent)'}">{{ egressLabel }}</div></div>
        </div>
        <div class="tiles">
          <div class="tile"><div class="tile__lbl">Host CPU</div><div class="tile__val" :style="{color: cpuColor}">{{ state.cpuPct != null ? Math.round(state.cpuPct) : '—' }}<span v-if="state.cpuPct != null" class="tile__sub-unit">%</span></div></div>
          <div class="tile"><div class="tile__lbl">Decoders</div><div class="tile__val">{{ state.decoders }}</div></div>
          <div class="tile"><div class="tile__lbl">Monitors</div><div class="tile__val">{{ state.monitors }}</div></div>
          <div class="tile"><div class="tile__lbl">Host</div><div class="tile__val" :style="{color: hostTempColor}">{{ state.host && state.host.tempC != null ? state.host.tempC + '°C' : '—' }}</div><div style="font-size:var(--fs-xs);color:var(--muted);margin-top:2px">{{ state.host ? 'load ' + (state.host.load1 != null ? state.host.load1.toFixed(1) : '—') + ' · ' + (state.host.cores || '?') + 'c' : '' }}</div></div>
        </div>

        <div class="solar-sec-label">Who's listening</div>
        <div v-if="!state.who.length" class="empty-row">No human listeners</div>
        <table v-else class="slice-tbl">
          <thead><tr><th>Where</th><th>IP</th><th>Freq</th><th>Time</th></tr></thead>
          <tbody>
            <tr v-for="(u, i) in state.who.slice(0, 12)" :key="u.ip + '-' + i">
              <td>{{ flag(u.cc) }} {{ u.city ? u.city + ', ' + (u.cc || u.country) : (u.country || 'Unknown') }}</td>
              <td style="color:var(--muted)" :title="u.rdns || ''">{{ u.ip }}</td>
              <td>{{ fmtFreq(u.freq) }} <span style="color:var(--muted)">{{ (u.mode || '').toUpperCase() }}{{ u.wf && u.mode !== 'wf' ? ' +wf' : '' }}</span></td>
              <td style="color:var(--muted)">{{ dur(u.since) }}</td>
            </tr>
            <tr v-if="state.who.length > 12">
              <td colspan="4" style="color:var(--muted)">+{{ state.who.length - 12 }} more</td>
            </tr>
          </tbody>
        </table>

        <div class="solar-sec-label">Listeners by band</div>
        <div v-if="!state.listenersByBand.length" class="empty-row">No listeners</div>
        <div v-for="b in state.listenersByBand.slice(0,8)" :key="b.band" class="band-row" style="grid-template-columns:auto 1fr auto;">
          <span class="band-row__name" style="width:44px">{{ b.band }}</span>
          <div class="band-row__bar" style="height:9px;"><div :style="{height:'100%', width: pct(b.n) + '%', background:'var(--accent)', transition:'width .3s'}"></div></div>
          <span style="width:22px;text-align:right;color:var(--muted);font-weight:600">{{ b.n }}</span>
        </div>

        <div class="solar-sec-label" style="cursor:pointer;user-select:none;" @click="bandsOpen = !bandsOpen">
          {{ bandsOpen ? '▼' : '▶' }} Band noise &amp; voice
          <span :style="{color: voiceActive > 0 ? 'var(--green)' : 'var(--muted)', fontWeight:600, marginLeft:'4px'}">{{ voiceActive }} active</span>
        </div>
        <table v-if="bandsOpen" class="slice-tbl">
          <thead><tr><th>Band</th><th>Noise</th><th>Voice</th><th>Dec/Mon</th></tr></thead>
          <tbody>
            <tr v-for="b in state.bands" :key="b.band">
              <td class="slice-tbl__letter" style="font-weight:600">{{ b.band }}</td>
              <td :style="{color: noiseColor(b.noise)}">{{ (b.noise == null || b.noise === 0) ? '—' : b.noise + ' dB' }}</td>
              <td :style="b.voice > 0 ? {color:'var(--green)', fontWeight:700} : {color:'var(--muted)'}">{{ b.voice }}</td>
              <td style="color:var(--muted)">{{ b.dec }}/{{ b.mon }}</td>
            </tr>
          </tbody>
        </table>

        <div class="solar-sec-label">Decoders by mode</div>
        <div style="font-size:var(--fs-sm);color:var(--muted);font-variant-numeric:tabular-nums;">{{ decoderModeStr || '—' }}</div>

        <div class="solar-sec-label" style="cursor:pointer;user-select:none;" @click="ft8Open = !ft8Open">
          {{ ft8Open ? '▼' : '▶' }} FT8/FT4 decodes
          <span style="color:var(--accent);font-weight:600;margin-left:4px;">{{ ft8Rate }}/h</span>
        </div>
        <div v-if="ft8Open">
          <div v-if="!ft8Decodes.length" class="empty-row">No decodes yet</div>
          <table v-else class="slice-tbl">
            <thead><tr><th>UTC</th><th>Band</th><th>Mode</th><th>Call</th><th>SNR</th></tr></thead>
            <tbody>
              <tr v-for="(x, i) in ft8Decodes" :key="x.ts + '-' + i" :title="x.msg + (x.country ? ' · ' + x.country : '')">
                <td style="color:var(--muted)">{{ utc(x.ts) }}</td>
                <td>{{ x.band }}</td>
                <td style="color:var(--amber)">{{ x.mode }}</td>
                <td style="font-weight:600">{{ x.call }}</td>
                <td :style="{color: x.snr > 0 ? 'var(--green)' : 'var(--muted)'}">{{ x.snr != null ? x.snr : '' }}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div class="statusline" style="margin-top:6px;justify-content:space-between;">
          <span>{{ state.decoders }} decoders · {{ state.monitors }} monitors</span>
          <span :style="{color: state.online ? 'var(--muted)' : 'var(--amber)'}">{{ state.online ? 'live' : 'waiting for data' }}</span>
        </div>
      </div>
    </div>
  `,
  setup() {
    const expanded = ref(false);
    const state = reactive({
      online:false, total:0, listeners:0, viewers:0, services:0, decoders:0, monitors:0, other:0,
      cpuPct:null, egressMbps:0, bandsCount:0, listenersByBand:[], countries:[], decodersByMode:[], bands:[], who:[], host:null, ft8:null
    });
    const ft8Decodes = computed(() => (state.ft8 && state.ft8.decodes) || []);
    const ft8Rate = computed(() => state.ft8 ? (state.ft8.h1capped ? state.ft8.h1 + '+' : state.ft8.h1) : 0);
    function utc(ts) {
      const t = new Date(ts);
      const p = (n) => ('0' + n).slice(-2);
      return p(t.getUTCHours()) + ':' + p(t.getUTCMinutes()) + ':' + p(t.getUTCSeconds());
    }
    const hostTempColor = computed(() => {
      const t = state.host && state.host.tempC;
      if (t == null) return 'var(--muted)';
      return t >= 75 ? 'var(--red)' : t >= 65 ? 'var(--amber)' : 'var(--green)';
    });
    const ft8Open = ref(false);
    const bandsOpen = ref(false);
    const voiceActive = computed(() => (state.bands || []).filter(b => b.voice > 0).length);
    const egressLabel = computed(() => state.egressMbps >= 1 ? state.egressMbps + ' Mb/s' : Math.round(state.egressMbps * 1000) + ' kb/s');
    // cpuPct = whole UberSDR box (monitor.sh on .109, btop-style) since v67; null = no reading for 3 min
    const cpuColor = computed(() => state.cpuPct == null ? 'var(--muted)' : state.cpuPct > 85 ? 'var(--red)' : state.cpuPct > 60 ? 'var(--amber)' : 'var(--green)');
    const decoderModeStr = computed(() => (state.decodersByMode || []).map(m => m.mode + ' ' + m.n).join(' · '));
    const maxBand = computed(() => state.listenersByBand.length ? state.listenersByBand[0].n : 1);
    function pct(n) { return Math.round(n / (maxBand.value || 1) * 100); }
    function noiseColor(n) { if (n == null || n === 0) return 'var(--muted)'; if (n > -90) return 'var(--red)'; if (n > -100) return 'var(--amber)'; return 'var(--green)'; }
    function flag(cc) { cc = String(cc || '').toUpperCase(); if (!/^[A-Z]{2}$/.test(cc)) return ''; return String.fromCodePoint(127397 + cc.charCodeAt(0), 127397 + cc.charCodeAt(1)); }
    function fmtFreq(hz) { if (hz == null) return '—'; return hz >= 30000000 ? (hz / 1000000).toFixed(3) + ' MHz' : (hz / 1000).toFixed(1) + ' kHz'; }
    function dur(ms) { if (!ms) return '—'; const s = Math.max(0, Math.round((Date.now() - ms) / 1000)); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60); return h > 0 ? h + 'h ' + ('0' + m).slice(-2) + 'm' : (m > 0 ? m + 'm' : s + 's'); }
    onMounted(() => {
      uibuilder.onTopic('ubersdr', (msg) => {
        if (msg && msg.payload && typeof msg.payload === 'object') Object.assign(state, msg.payload);
      });
    });
    return { expanded, ft8Open, bandsOpen, voiceActive, state, egressLabel, cpuColor, hostTempColor, decoderModeStr, pct, noiseColor, flag, fmtFreq, dur, ft8Decodes, ft8Rate, utc };
  }
};

// === OpenWebRX+ VHF card (listeners on the RSP2 — data via uibuilder topic 'openwebrx') ===
const OpenWebRxCard = {
  template: `
    <div class="card">
      <div class="card__header" @click="expanded = !expanded">
        <span class="chev">{{ expanded ? '▼' : '▶' }}</span>
        <span>OpenWebRX VHF</span>
        <span v-if="!expanded" class="summary">
          <span :style="{color: statusColor, fontWeight:600}">{{ statusLabel }}</span>
          <span v-if="state.profile">·</span>
          <span v-if="state.profile" :style="{color:'var(--accent)', fontWeight:600}">{{ state.profile }}</span>
          <span v-if="anyUnhealthy" :style="{color:'var(--red)', fontWeight:600}">· ⚠ receiver</span>
        </span>
      </div>

      <div class="card__body" :class="{ 'is-collapsed': !expanded }">
        <div class="tiles">
          <div class="tile"><div class="tile__lbl">Listening now</div><div class="tile__val" :style="{color:'var(--green)', fontSize:'28px'}">{{ state.users }}</div><div style="font-size:var(--fs-xs);color:var(--muted);margin-top:2px">{{ countryLine }}</div></div>
          <div class="tile"><div class="tile__lbl">Profile</div><div class="tile__val" style="font-size:15px">{{ state.profile || '—' }}</div></div>
          <div class="tile"><div class="tile__lbl">Receivers</div>
            <div style="font-size:14px;font-weight:600;line-height:1.4">
              <div :style="{color: healthColor(state.health)}">RSP2 {{ healthLabel(state.health) }}</div>
              <div :style="{color: healthColor(state.msiHealth)}">MSi2500 {{ healthLabel(state.msiHealth) }}</div>
            </div>
            <div v-if="problemDetail" style="font-size:var(--fs-xs);color:var(--muted);margin-top:2px">{{ problemDetail }}</div>
          </div>
        </div>

        <div class="solar-sec-label">Who's listening</div>
        <div v-if="!listeners.length" class="empty-row">Nobody listening</div>
        <table v-else class="slice-tbl">
          <thead><tr><th>Where</th><th>IP</th><th>Freq</th><th>Mode</th><th>Time</th></tr></thead>
          <tbody>
            <tr v-for="(u, i) in listeners.slice(0, 15)" :key="u.ip + '-' + i">
              <td>{{ where(u) }}</td>
              <td style="color:var(--muted)">{{ u.ip }}</td>
              <td>{{ u.mhz != null ? u.mhz.toFixed(4) : '—' }}</td>
              <td style="color:var(--muted)">{{ (u.mod || '').toUpperCase() }}</td>
              <td style="color:var(--muted)">{{ dur(u.since) }}</td>
            </tr>
            <tr v-if="listeners.length > 15">
              <td colspan="5" style="color:var(--muted)">+{{ listeners.length - 15 }} more</td>
            </tr>
          </tbody>
        </table>
        <div style="font-size:var(--fs-xs);color:var(--muted);margin-top:8px;text-align:right">
          updated {{ state.time ? String(state.time).slice(11) : '—' }} · geolocation by DB-IP
        </div>
      </div>
    </div>
  `,
  setup() {
    const expanded = ref(false);
    const state = reactive({ users: 0, listeners: [], profile: null, health: null, detail: null, msiHealth: null, msiDetail: null, time: null, stale: false });
    // SKIP (container down) is muted: the RSP2's own result already reports that outage
    const healthColor = (r) => r === 'OK' ? 'var(--green)' : ((!r || r === 'SKIP') ? 'var(--muted)' : 'var(--red)');
    const healthLabel = (r) => (!r || r === 'SKIP') ? '—' : r;
    const rspBad = computed(() => !!state.health && state.health !== 'OK');
    const msiBad = computed(() => !!state.msiHealth && state.msiHealth !== 'OK' && state.msiHealth !== 'SKIP');
    const anyUnhealthy = computed(() => rspBad.value || msiBad.value);
    const problemDetail = computed(() => rspBad.value ? state.detail : (msiBad.value ? state.msiDetail : ''));
    const listeners = computed(() => state.listeners || []);
    const statusLabel = computed(() => state.stale ? '○ stale' : (state.users > 0 ? '● ' + state.users + ' listening' : '○ idle'));
    const statusColor = computed(() => state.stale ? 'var(--red)' : (state.users > 0 ? 'var(--green)' : 'var(--muted)'));
    const countryLine = computed(() => {
      const c = {};
      listeners.value.forEach(u => { const k = u.country || '—'; c[k] = (c[k] || 0) + 1; });
      return Object.keys(c).sort((a, b) => c[b] - c[a]).slice(0, 3).map(k => k + ' ' + c[k]).join(' · ');
    });
    function flag(cc) { cc = String(cc || '').toUpperCase(); if (!/^[A-Z]{2}$/.test(cc)) return ''; return String.fromCodePoint(127397 + cc.charCodeAt(0), 127397 + cc.charCodeAt(1)); }
    function where(u) {
      if (u.city) return (flag(u.cc) + ' ' + u.city + ', ' + (u.cc || u.country || '')).trim();
      if (u.country) return (flag(u.cc) + ' ' + u.country).trim();
      return String(u.ip || '').startsWith('192.168.') ? '🏠 LAN' : '—';
    }
    function dur(sec) { if (!sec) return '—'; const s = Math.max(0, Math.round(Date.now() / 1000 - sec)); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60); return h > 0 ? h + 'h ' + ('0' + m).slice(-2) + 'm' : (m > 0 ? m + 'm' : s + 's'); }
    onMounted(() => {
      uibuilder.onTopic('openwebrx', (msg) => {
        if (msg && msg.payload && typeof msg.payload === 'object') Object.assign(state, msg.payload);
      });
    });
    return { expanded, state, listeners, statusLabel, statusColor, countryLine, where, dur, healthColor, healthLabel, anyUnhealthy, problemDetail };
  }
};

// === WAN Data card (2026-11-07) — WAN1/WAN2 usage vs the ISP caps ===
// Data: uibuilder topic 'wanusage' = { wans: { wan1: {...}, wan2: {...} } } from the
// "Aggregate WAN usage" node on the Internet and network monitor tab, which reads the retained
// shack/wan/wan1 + wan2 published hourly by wan-usage on the Mac (vu2cpl/vlan-setup
// scripts/wan-usage). Decimal GB; pct/limit_gb are null for a WAN with no cap.
const WanUsageCard = {
  template: `
    <div class="card" :style="{opacity: allStale ? 0.55 : 1}">
      <div class="card__header" @click="expanded = !expanded">
        <span class="chev">{{ expanded ? '▼' : '▶' }}</span>
        <span>WAN Data</span>
        <span v-if="!expanded" class="summary">
          <span v-if="!wans.length" style="color:var(--muted)">no data</span>
          <template v-for="(w, i) in wans" :key="w.key">
            <span v-if="i">·</span>
            <span :style="{color: color(w), fontWeight:700}">{{ w.wan }} {{ w.pct != null ? Math.round(w.pct) + '%' : gb(w.used_gb) }}</span>
          </template>
          <span v-if="anyStale" style="color:var(--red);font-weight:600">· stale</span>
        </span>
      </div>

      <div class="card__body" :class="{ 'is-collapsed': !expanded }">
        <div v-if="!wans.length" class="empty-row">Waiting for shack/wan/wan1 and wan2</div>
        <div v-for="w in wans" :key="w.key" class="tile" style="padding:10px 12px">
          <div style="display:flex;justify-content:space-between;align-items:baseline;margin-bottom:6px">
            <span style="font-weight:700">{{ w.wan }}
              <span style="color:var(--muted);font-weight:400;font-size:var(--fs-sm)">
                {{ w.pct != null ? gb(w.used_gb) + ' / ' + gb(w.limit_gb) : gb(w.used_gb) + ' (no cap)' }}
              </span>
            </span>
            <span :style="{color: color(w), fontWeight:700, fontSize:'22px'}">{{ w.pct != null ? Math.round(w.pct) + '%' : '—' }}</span>
          </div>
          <div style="height:8px;background:var(--border-2);border-radius:4px;overflow:hidden;margin-bottom:6px">
            <div :style="{width: Math.min(100, w.pct || 0) + '%', height:'100%', background: color(w)}"></div>
          </div>
          <div style="font-size:var(--fs-xs);color:var(--muted);line-height:1.6">
            ↓ <b style="color:var(--text)">{{ gb(w.down_gb) }}</b> &nbsp;↑ <b style="color:var(--text)">{{ gb(w.up_gb) }}</b>
            · today <b style="color:var(--text)">{{ gb(w.today_gb) }}</b>
            · avg <b style="color:var(--text)">{{ Math.round(w.avg_gb_day) }} GB/day</b><br>
            cycle {{ md(w.cycle_start) }} → {{ md(w.cycle_end) }} · {{ Number(w.days_left).toFixed(1) }} d left
            · heading for <b style="color:var(--text)">{{ gb(w.projected_gb) }}</b>
            <template v-if="w.pct != null">
              <span v-if="w.pct >= 100"> · <b style="color:var(--red)">over by {{ gb(-w.left_gb) }}</b></span>
              <span v-else> · keep under <b style="color:var(--text)">{{ Math.round(w.budget_gb_day) }} GB/day</b></span>
            </template>
            <div v-if="w.stale" style="color:var(--red)">stale — last update {{ w.ts ? new Date(w.ts * 1000).toLocaleString() : 'never' }}</div>
          </div>
        </div>
        <div v-if="wans.length" style="font-size:var(--fs-xs);color:var(--muted);text-align:right">
          updated {{ updated }} · UDM daily totals, hourly
        </div>
      </div>
    </div>
  `,
  setup() {
    const STALE = 7200;   // wan-usage publishes hourly; nothing for 2 h = the Mac job is not running
    const expanded = ref(false);
    const state = reactive({ wans: {} });
    const now = ref(Date.now() / 1000);
    let timer = null;
    const wans = computed(() => ['wan1', 'wan2'].filter(k => state.wans[k]).map(k => {
      const w = state.wans[k];
      return Object.assign({ key: k, wan: k.toUpperCase() }, w, { stale: !w.ts || (now.value - w.ts) > STALE });
    }));
    const anyStale = computed(() => wans.value.some(w => w.stale));
    const allStale = computed(() => wans.value.length > 0 && wans.value.every(w => w.stale));
    const updated = computed(() => {
      const t = Math.max(0, ...wans.value.map(w => w.ts || 0));
      return t ? new Date(t * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—';
    });
    const color = (w) => w.pct == null ? 'var(--muted)' : (w.pct >= 90 ? 'var(--red)' : (w.pct >= 70 ? 'var(--amber)' : 'var(--green)'));
    const gb = (x) => { x = Number(x) || 0; return Math.abs(x) >= 1000 ? (x / 1000).toFixed(2) + ' TB' : Math.round(x) + ' GB'; };
    const md = (s) => String(s || '').slice(5);
    onMounted(() => {
      uibuilder.onTopic('wanusage', (msg) => {
        if (msg && msg.payload && msg.payload.wans) state.wans = Object.assign({}, msg.payload.wans);
      });
      timer = setInterval(() => { now.value = Date.now() / 1000; }, 60000);
    });
    onUnmounted(() => { if (timer) clearInterval(timer); });
    return { expanded, wans, anyStale, allStale, updated, color, gb, md };
  }
};

// === Shack Outlets card (2026-11-17) — the 9 Smarteefi shack outlets, on their own tab ===
// Data: uibuilder topic 'smarteefi' = { ts, outlets: [{ id, name, group, state }] } from the
// "Smarteefi Outlets" flow tab, which reads retained shack/smarteefi/state published by HA's
// automation smarteefi_shack_mqtt_bridge (on change + every minute). Switching: confirm() →
// POST /power/smarteefi-toggle { entity, action: on|off } → shack/smarteefi/set → HA. The
// action is the opposite of the state on screen (never a blind toggle). Lives on the Outlets
// tab, not the main grid, so a stray tap on the main page cannot cut the router (Manoj).
const OutletsCard = {
  template: `
    <div class="card" :style="{opacity: stale ? 0.55 : 1}">
      <div class="card__header" style="cursor:default">
        <span>🔌 Shack Outlets</span>
        <span class="summary">
          <span v-if="!outlets.length" style="color:var(--muted)">no data</span>
          <span v-else-if="stale" style="color:var(--red);font-weight:600">stale</span>
          <span v-else-if="offline" style="color:var(--red);font-weight:600">{{ offline }} offline</span>
          <span v-else style="color:var(--green);font-weight:600">● live</span>
        </span>
      </div>
      <div class="card__body">
        <div v-if="!outlets.length" class="empty-row">Waiting for shack/smarteefi/state</div>
        <template v-for="g in groups" :key="g.name">
          <div class="solar-sec-label">{{ g.name }}</div>
          <div class="outlet-grid">
            <button v-for="o in g.outlets" :key="o.id" class="plug"
                    :class="o.state === 'on' ? 'plug--on' : 'plug--off'"
                    :disabled="!switchable(o)" :style="{opacity: switchable(o) ? 1 : 0.4}"
                    :title="o.id" @click="toggle(o)">
              <span class="plug__dot"></span>
              <span class="plug__lbl">{{ o.name }}</span>
              <span style="font-size:var(--fs-xs)">{{ o.state === 'on' ? 'ON' : (o.state === 'off' ? 'OFF' : 'offline') }}</span>
            </button>
          </div>
        </template>
        <div v-if="outlets.length" style="font-size:var(--fs-xs);color:var(--muted);text-align:right;margin-top:var(--sp-2)">
          updated {{ updated }} · via Home Assistant · each switch asks first
        </div>
      </div>
    </div>
  `,
  setup() {
    const STALE = 180;   // HA republishes every minute
    const state = reactive({ ts: 0, outlets: [] });
    const now = ref(Date.now() / 1000);
    let timer = null;
    const outlets = computed(() => state.outlets);
    const groups = computed(() => {
      const out = [], by = {};
      for (const o of state.outlets) {
        if (!by[o.group]) { by[o.group] = { name: o.group, outlets: [] }; out.push(by[o.group]); }
        by[o.group].outlets.push(o);
      }
      return out;
    });
    const stale = computed(() => state.outlets.length > 0 && (!state.ts || (now.value - state.ts) > STALE));
    const offline = computed(() => state.outlets.filter(o => o.state !== 'on' && o.state !== 'off').length);
    const updated = computed(() => state.ts ? new Date(state.ts * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '—');
    const switchable = (o) => !stale.value && (o.state === 'on' || o.state === 'off');
    function toggle(o) {
      if (!switchable(o)) return;
      const action = o.state === 'on' ? 'off' : 'on';
      if (!confirm(`Turn ${o.name} ${action.toUpperCase()}?`)) return;
      fetch('/power/smarteefi-toggle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ entity: o.id, action })
      });
      // No optimistic flip: HA republishes when the board confirms (about 1-6 s).
    }
    onMounted(() => {
      uibuilder.onTopic('smarteefi', (msg) => {
        const p = msg && msg.payload;
        if (p && Array.isArray(p.outlets)) { state.ts = p.ts || 0; state.outlets = p.outlets; }
      });
      timer = setInterval(() => { now.value = Date.now() / 1000; }, 5000);
    });
    onUnmounted(() => { if (timer) clearInterval(timer); });
    return { outlets, groups, stale, offline, updated, switchable, toggle };
  }
};

// === RX antenna switch (RA0SMS 8:1, firmware vu2cpl/vucg-antenna-switch) — 2026-11-23 ===
// Data: uibuilder topic 'rxswitch' from the "RX Antenna Switch" flow tab =
//   { state, ts, online, fw, ip }, state = the switch's retained shack/rxswitch/state
//   (ant 0-based, port 1-based, antName, numAntennas, antennas[], auto, hb, freq, app,
//   ptt, test, validAnts[], rssi, host); ts = when Node-RED got it (s); online from /status.
// Commands: POST /rxswitch/set { port: 1..n }, { auto: bool } or { radio: 1|2 }. No confirm:
// the switch is receive-only. Port names come from the switch's own settings page.
// v61: rotary dial like the switch's own "Rotary" page (VU2PTT) — names on a 220° arc, the
// pointer turns to the antenna the switch reports (not to the click), click a name to select.
// v65: R1 / R2 row under AUTO (firmware cpl.5: state.follow, state.radios[], state.txLock).
// The lit button is the radio AUTO follows; a radio that is not live is greyed but still
// clickable. A radio reporting TX locks the switch like its PTT input, so the dial and AUTO
// grey on txLock too. Choosing a radio is allowed during TX (it moves no relay by itself).
const RxSwitchCard = {
  template: `
    <div class="card" :style="{opacity: (stale || offline) ? 0.55 : 1}">
      <div class="card__header" @click="expanded = !expanded">
        <span class="chev">{{ expanded ? '▼' : '▶' }}</span>
        <span class="rxsw-title">📡 RX Antenna</span>
        <span class="summary rxsw-sum">
          <span v-if="!st" style="color:var(--muted)">no data</span>
          <template v-else>
            <span style="font-weight:700;color:var(--green)">{{ st.antName }}</span>
            <span v-if="offline" style="color:var(--red);font-weight:600">offline</span>
            <span v-else-if="stale" style="color:var(--red);font-weight:600">stale</span>
            <span v-if="st.ptt" style="color:var(--red);font-weight:600">PTT</span>
            <span v-else-if="st.txLock" style="color:var(--red);font-weight:600">TX</span>
            <span v-if="st.auto && !st.ptt && !st.txLock" style="color:var(--accent);font-weight:600">AUTO</span>
          </template>
        </span>
        <span v-if="st" class="rxsw-wifi" :class="wifi.cls" :title="wifi.tip">
          <svg viewBox="0 0 15 11" width="15" height="11" aria-hidden="true"><rect v-for="b in wifi.bars" :key="b.x" :x="b.x" :y="11 - b.h" width="3" :height="b.h" :class="{ on: b.on }" /></svg>
        </span>
      </div>
      <div class="card__body" :class="{ 'is-collapsed': !expanded }">
        <div v-if="!st" class="empty-row">Waiting for shack/rxswitch/state</div>
        <template v-else>
          <svg class="rxsw-dial" :class="{ 'is-ok': usable }" viewBox="0 28 300 138" role="img" aria-label="RX antenna selector">
            <g v-for="l in labels" :key="l.i" class="rxsw-lb" :class="l.cls" @click="setPort(l.i + 1)">
              <title>{{ l.cls === 'is-unused' ? l.tip : (why || l.tip) }}</title>
              <rect :x="l.hx" :y="l.ty - 15" width="70" height="20" fill="transparent" />
              <line :x1="l.x1" :y1="l.y1" :x2="l.x2" :y2="l.y2" stroke-width="2" />
              <text :x="l.tx" :y="l.ty" :text-anchor="l.anchor">{{ l.name }}</text>
            </g>
            <circle cx="150" cy="112" r="50" class="rxsw-knob" stroke-width="2" />
            <circle cx="150" cy="112" r="40" class="rxsw-knob2" stroke-width="1" />
            <g class="rxsw-ptr" :style="{ transform: 'rotate(' + ptrAngle + 'deg)' }">
              <rect x="147" y="66" width="6" height="22" rx="3" />
            </g>
            <text class="rxsw-knum" x="150" y="120" text-anchor="middle">{{ knum }}</text>
          </svg>
          <div class="rxsw-row">
            <button class="btn" :class="st.auto ? 'btn--green' : 'btn--ghost'" :disabled="!usable"
                    :title="autoTip" @click.stop="setAuto">AUTO {{ st.auto ? 'ON' : 'OFF' }}</button>
            <span class="rxsw-radio">{{ radio }}</span>
            <span v-if="st.ptt || st.txLock" class="rxsw-ptt" :title="lockTip">{{ st.ptt ? 'PTT' : 'TX' }} · locked</span>
          </div>
          <div class="rxsw-radios">
            <button v-for="r in radioBtns" :key="r.n" class="btn rxsw-rd" :class="r.cls" :disabled="r.disabled"
                    :title="r.tip" @click.stop="setRadio(r.n)">
              <span class="rxsw-rd-n">R{{ r.n }}</span><span class="rxsw-rd-nm">{{ r.name }}</span><span class="rxsw-rd-f">{{ r.freq }}</span>
            </button>
          </div>
          <div class="rxsw-ft">
            <span class="rxsw-ft-wifi" :class="wifi.cls" :title="wifi.tip">Wi-Fi {{ wifi.dbm === null ? '—' : wifi.dbm + ' dBm' }}<template v-if="wifi.ch"> · ch {{ wifi.ch }}</template></span>
            <span class="rxsw-ft-r">updated {{ updated }} · {{ st.host }}<template v-if="fw"> · fw {{ fw }}</template></span>
          </div>
        </template>
      </div>
    </div>
  `,
  setup() {
    const STALE = 180;   // the switch republishes every 60 s
    const data = reactive({ state: null, ts: 0, online: null, fw: '' });
    const now = ref(Date.now() / 1000);
    const pend = ref(null);
    const pendR = ref(null);
    let timer = null;
    let init = true;
    try { init = localStorage.getItem('rxswOpen') !== '0'; } catch (e) {}
    const expanded = ref(init);
    watch(expanded, v => { try { localStorage.setItem('rxswOpen', v ? '1' : '0'); } catch (e) {} });

    const st = computed(() => data.state);
    const stale = computed(() => !!data.state && (!data.ts || (now.value - data.ts) > STALE));
    const offline = computed(() => data.online === false);
    const names = computed(() => {
      if (!data.state) return [];
      const n = Number(data.state.numAntennas) || data.state.antennas.length;
      return data.state.antennas.slice(0, n);
    });
    // Blue "mapped to this band" only while AUTO is on and the radio feeds the switch (as on its own page)
    const band = computed(() => (data.state && data.state.auto && data.state.hb && data.state.validAnts) || []);
    // A relay test drives the relays directly, so the pointer follows the test relay then
    const act = computed(() => !data.state ? 0 : (data.state.test > -1 ? data.state.test : data.state.ant));
    const CX = 150, CY = 112;
    const angle = (i, n) => n < 2 ? 0 : -110 + i * 220 / (n - 1);
    // Ports unticked "in use" on the switch's Settings page (firmware cpl.11, 0-based): greyed, not clickable
    const unused = computed(() => (data.state && data.state.unused) || []);
    const labels = computed(() => {
      const n = names.value.length;
      return names.value.map((name, i) => {
        const a = angle(i, n) * Math.PI / 180, s = Math.sin(a), c = Math.cos(a), left = s < 0;
        const tx = CX + 72 * s, ty = CY - 72 * c + 4;
        const off = unused.value.includes(i);
        const cls = i === act.value ? 'is-cur' : (off ? 'is-unused' : (pend.value === i + 1 ? 'is-pend' : (band.value.includes(i) ? 'is-band' : '')));
        const tip = name + ' — port ' + (i + 1) + (off ? ': not in use (unticked on the switch\'s Settings page)'
                    : (band.value.includes(i) ? ', mapped to this band' : ''));
        return { i, name, cls, tip, tx, ty, anchor: left ? 'end' : 'start', hx: left ? tx - 70 : tx,
                 x1: CX + 56 * s, y1: CY - 56 * c, x2: CX + 64 * s, y2: CY - 64 * c };
      });
    });
    const ptrAngle = computed(() => angle(act.value, names.value.length));
    const knum = computed(() => !data.state ? '' : (data.state.test > -1 ? 'T' + (act.value + 1) : act.value + 1));
    const why = computed(() => {
      const s = data.state;
      if (!s) return 'No data';
      if (offline.value) return 'The switch is offline';
      if (stale.value) return 'No state from the switch for over 3 min';
      if (s.ptt) return 'PTT is keyed: the switch keeps its antenna';
      if (s.txLock) return (txNames.value || 'A radio') + ' transmitting: the switch keeps its antenna';
      if (s.test !== -1) return 'Relay test running';
      return '';
    });
    const usable = computed(() => !why.value);
    // The switch can take a command (radio choice is fine during TX / PTT / a relay test)
    const reach = computed(() => !!data.state && !offline.value && !stale.value);
    const PROTO = { none: 'off', udp: 'UDP', mqtt: 'MQTT', flex: 'FlexRadio', tci: 'TCI', rigctld: 'rigctld', kenwood: 'Kenwood' };
    const txNames = computed(() => ((data.state && data.state.radios) || []).filter(r => r.tx).map(r => `R${r.n} ${r.name}`).join(', '));
    const lockTip = computed(() => {
      const s = data.state;
      if (!s) return '';
      return s.ptt ? 'The PTT input is keyed: the switch keeps its antenna until PTT drops'
                   : (txNames.value || 'A radio') + ' transmitting: the switch keeps its antenna until TX ends';
    });
    const radioBtns = computed(() => {
      const s = data.state;
      const rads = s && Array.isArray(s.radios) ? s.radios : null;
      return [1, 2].map(n => {
        const r = rads ? rads.find(x => x.n === n) : null;
        const on = !!s && s.follow === n;
        const cls = [on ? 'btn--green' : (pendR.value === n ? 'btn--amber' : 'btn--ghost')];
        if (r && !r.live) cls.push('is-dead');
        if (r && r.tx) cls.push('is-tx');
        const tip = !rads ? 'The switch firmware has no radio inputs (needs cpl.5)'
          : (!reach.value ? why.value
          : `Radio ${n}: ` + (r ? `${r.name} · ${PROTO[r.proto] || r.proto} · ${r.link}${r.tx ? ' · transmitting' : ''}` : 'not set')
            + (on ? '\nAUTO follows this radio' : '\nClick to make AUTO follow this radio'));
        return {
          n, cls, tip,
          name: r ? r.name : '—',
          freq: r && r.live && r.freq > 0 ? Number(r.freq).toFixed(3) : '—',
          disabled: !reach.value || !r,
        };
      });
    });
    const autoTip = computed(() => why.value || "AUTO picks the antenna for the radio's band. Picking an antenna not mapped to the band turns AUTO off.");
    const radio = computed(() => {
      const s = data.state;
      if (!s) return '';
      if (s.test !== -1) return 'relay test running';
      return s.hb ? `${s.app} · ${Number(s.freq).toFixed(3)} MHz`
                  : (s.follow ? `no data from R${s.follow} (AUTO waits)` : 'no radio data (AUTO waits for the radio)');
    });
    // v68: Wi-Fi signal at the switch (state.rssi; state.wifi since firmware cpl.14: bssid, ch,
    // heard). The ESP Dial's rule: 4 bars to -65 dBm, 3 to -72, 2 to -80; green to -70, white
    // to -80, red below. The ESP8266 reports 31 with no signal, so only negative values count.
    const wifi = computed(() => {
      const s = data.state;
      const dbm = s && typeof s.rssi === 'number' && s.rssi < 0 ? s.rssi : null;
      const w = s && s.wifi;
      const n = dbm === null ? 0 : (dbm >= -65 ? 4 : (dbm >= -72 ? 3 : (dbm >= -80 ? 2 : 1)));
      let tip = 'Wi-Fi signal at the switch: ' + (dbm === null ? 'not known' : dbm + ' dBm');
      if (w && w.bssid) tip += `\nAccess point ${w.bssid} · channel ${w.ch}` + (w.heard ? ` · ${w.heard} APs with this name at its last scan` : '');
      tip += '\nGreen to -70 dBm, white to -80, red below';
      return {
        dbm, tip, ch: w && w.ch ? w.ch : null,
        cls: dbm === null ? 'is-none' : (dbm >= -70 ? 'is-good' : (dbm >= -80 ? '' : 'is-weak')),
        bars: [3, 5, 7, 10].map((h, i) => ({ x: i * 4, h, on: i < n })),
      };
    });
    const updated = computed(() => data.ts ? new Date(data.ts * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '—');
    const fw = computed(() => data.fw);

    function send(body) {
      fetch('/rxswitch/set', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
        .then(r => { if (!r.ok) return r.json().then(j => { throw new Error(j.error || ('HTTP ' + r.status)); }); })
        .catch(e => { pend.value = null; pendR.value = null; alert('RX antenna switch: ' + e.message); });
    }
    function setRadio(n) {
      const s = data.state;
      if (!reach.value || !s || !Array.isArray(s.radios) || s.follow === n) return;
      pendR.value = n;   // amber until the switch publishes the new follow
      send({ radio: n });
    }
    function setPort(p) {
      if (!usable.value || data.state.port === p || unused.value.includes(p - 1)) return;
      pend.value = p;   // amber until the switch publishes its new state (well under 1 s)
      send({ port: p });
    }
    function setAuto() {
      if (!usable.value) return;
      send({ auto: !data.state.auto });
    }
    onMounted(() => {
      uibuilder.onTopic('rxswitch', (msg) => {
        const p = msg && msg.payload;
        if (!p || !p.state || !Array.isArray(p.state.antennas)) return;
        if (!data.state || p.state.ant !== data.state.ant || p.ts !== data.ts) pend.value = null;
        if (!data.state || p.state.follow !== data.state.follow || p.ts !== data.ts) pendR.value = null;
        data.state = p.state; data.ts = p.ts || 0; data.online = p.online; data.fw = p.fw || '';
      });
      timer = setInterval(() => { now.value = Date.now() / 1000; }, 5000);
    });
    onUnmounted(() => { if (timer) clearInterval(timer); });
    return { expanded, st, stale, offline, names, labels, ptrAngle, knum, why, usable, autoTip, radio, updated, fw, pend,
             lockTip, radioBtns, wifi, setPort, setAuto, setRadio };
  }
};

// === Router card (UniFi gateway) ===
// Card by Adersh VU24DX (his OpenWrt Router card), adapted. Data: router_usage.py on the Mac -> retained
// shack/router/state, and router-visitors on .109 -> shack/router/listeners; both -> flow tab "Router" -> GET /router/usage
var OWRT = (function () {
  var N = 60, W = 480, H = 130;

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }
  function nums(a) {
    var r = [];
    for (var i = 0; i < (a || []).length; i++) if (a[i] != null && isFinite(a[i])) r.push(a[i]);
    return r;
  }
  function maxOf(a) { return a.length ? Math.max.apply(null, a) : 0; }
  function minOf(a) { return a.length ? Math.min.apply(null, a) : 0; }
  function niceMax(v) {
    if (!(v > 0)) return 1;
    var e = Math.pow(10, Math.floor(Math.log(v) / Math.LN10)), f = v / e;
    return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 4 ? 4 : f <= 8 ? 8 : 10) * e;
  }

  var fmt = {
    load: function (v) { return v.toFixed(2); },
    int: function (v) { return String(Math.round(v)); },
    dbm: function (v) { return Math.round(v) + ' dBm'; },
    rate: function (v) { return v.toFixed(2) + ' Mbit/s'; },
    bytes: function (b) {
      var u = ['B', 'KiB', 'MiB', 'GiB', 'TiB'], i = 0;
      while (b >= 1024 && i < 4) { b /= 1024; i++; }
      return b.toFixed(i ? 2 : 0) + ' ' + u[i];
    },
    bitsShort: function (bps) { return (bps / 1048576).toFixed(2) + ' Mibit/s'; },
    bits: function (bps) { return (bps / 1048576).toFixed(2) + ' Mibit/s (' + fmt.bytes(bps / 8) + '/s)'; }
  };

  function chart(series, o) {
    o = o || {};
    var all = [];
    series.forEach(function (s) { all = all.concat(nums(s.v)); });
    var lo = o.min != null ? o.min : 0;
    var hi = o.max != null ? o.max : (o.min != null ? Math.ceil(maxOf(all) / 5) * 5 + 5 : niceMax(maxOf(all) * 1.05));
    if (!(hi > lo)) hi = lo + 1;
    var f = o.fmt || fmt.int;
    function Y(v) { v = Math.max(lo, Math.min(hi, v)); return H - (v - lo) / (hi - lo) * H; }
    var step = W / (N - 1), g = '';
    [0.25, 0.5, 0.75].forEach(function (q) {
      var y = H - q * H;
      g += '<line x1="0" x2="' + W + '" y1="' + y + '" y2="' + y + '" stroke="rgba(128,128,128,.35)"/>' +
        '<text x="6" y="' + (y - 3) + '" font-size="11" fill="currentColor" opacity=".85">' + esc(f(lo + q * (hi - lo))) + '</text>';
    });
    [['30m', 0], ['20m', W / 3], ['10m', 2 * W / 3]].forEach(function (m) {
      g += '<line x1="' + m[1] + '" x2="' + m[1] + '" y1="0" y2="' + H + '" stroke="rgba(128,128,128,.35)"/>' +
        '<text x="' + (m[1] + 4) + '" y="12" font-size="11" fill="currentColor" opacity=".85">' + m[0] + '</text>';
    });
    series.forEach(function (s) {
      var v = s.v || [], n = v.length;
      if (!n) return;
      var pts = [], i, x;
      for (i = 0; i < n; i++) {
        x = W - (n - 1 - i) * step;
        pts.push(x.toFixed(1) + ',' + (v[i] == null ? H : Y(v[i])).toFixed(1));
      }
      var line = 'M' + pts.join(' L');
      var area = line + ' L' + W + ',' + H + ' L' + pts[0].split(',')[0] + ',' + H + ' Z';
      g += '<path d="' + area + '" fill="' + s.c + '" fill-opacity=".35"/>' +
        '<path d="' + line + '" fill="none" stroke="' + s.c + '" stroke-width="1.4"/>';
    });
    return '<svg viewBox="0 0 ' + W + ' ' + H + '" style="width:100%;height:auto;display:block;border:1px solid rgba(128,128,128,.4);background:rgba(128,128,128,.07)">' + g + '</svg>' +
      '<div style="text-align:right;font-size:11px;opacity:.7;margin-top:2px">(30 minute window, 30 second interval)</div>';
  }

  function stats(rows, f) {
    var h = '<table style="width:100%;border-collapse:collapse;font-size:13px;margin:4px 0 8px">';
    rows.forEach(function (r) {
      var a = nums(r.v), cur = '—', avg = '—', pk = '—';
      if (a.length) {
        var sum = 0;
        a.forEach(function (x) { sum += x; });
        cur = f(a[a.length - 1]); avg = f(sum / a.length); pk = f(maxOf(a));
      }
      h += '<tr style="border-bottom:1px solid rgba(128,128,128,.25)">' +
        '<td style="padding:5px 4px;white-space:nowrap;font-weight:600"><span style="border-bottom:2px solid ' + r.c + '">' + esc(r.n) + ':</span></td>' +
        '<td style="padding:5px 4px">' + esc(cur) + '</td>' +
        '<td style="padding:5px 4px;opacity:.7;white-space:nowrap">Average:</td><td style="padding:5px 4px">' + esc(avg) + '</td>' +
        '<td style="padding:5px 4px;opacity:.7">Peak:</td><td style="padding:5px 4px">' + esc(pk) + '</td></tr>';
    });
    return h + '</table>';
  }

  // sections are emitted with start markers, then folded into click-to-expand blocks by fold()
  function section(t) { return '\u0001' + t + '\u0002'; }
  var CLOSED = { 'Usage per device': 1, 'Joined / left': 1 };   // collapsed until tapped
  function isOpen(ui, t) { return ui.open && ui.open[t] !== undefined ? !!ui.open[t] : !CLOSED[t]; }
  function fold(out, ui) {
    var parts = out.split('\u0001'), res = parts[0], i, j, t, open;
    for (i = 1; i < parts.length; i++) {
      j = parts[i].indexOf('\u0002'); t = parts[i].slice(0, j); open = isOpen(ui, t);
      res += '<div data-owrt="sec:' + esc(t) + '" style="cursor:pointer;font-weight:700;font-size:15px;margin:14px 0 4px;padding:6px 2px;display:flex;align-items:center;gap:8px;border-bottom:1px solid rgba(128,128,128,.35)">' +
        '<span style="font-size:11px;width:12px;opacity:.8">' + (open ? '▼' : '▶') + '</span>' + esc(t) + '</div>' +
        (open ? '<div>' + parts[i].slice(j + 1) + '</div>' : '');
    }
    return res;
  }
  function tabs(kind, items, sel) {
    var h = '<div style="display:flex;flex-wrap:wrap;gap:4px;margin:4px 0 6px">';
    items.forEach(function (it) {
      var on = it.id === sel;
      h += '<button type="button" data-owrt="' + kind + ':' + esc(it.id) + '" style="cursor:pointer;color:inherit;font:inherit;font-size:12px;padding:3px 8px;border-radius:3px;border:1px solid rgba(128,128,128,.5);background:' + (on ? 'rgba(0,148,206,.4)' : 'transparent') + '">' + esc(it.label) + '</button>';
    });
    return h + '</div>';
  }
  function fmtUp(s) {
    if (s == null) return '—';
    var d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60);
    return (d ? d + 'd ' : '') + (h || d ? h + 'h ' : '') + m + 'm';
  }


  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var DN = '#3b82f6', UPc = '#22c55e';

  // grouped bar chart: dn (blue) + up (green) per category, tooltip per bar group
  function bars(labels, dn, up, tipLabels, every) {
    var BW = 480, BH = 150, PH = 124;
    var m = Math.max(maxOf(nums(dn)), maxOf(nums(up)));
    var max = m > 0 ? niceMax(m * 1.05) : 1048576;
    var n = labels.length, slot = BW / n, bw = Math.max(1.5, slot * 0.38), g = '';
    [0.25, 0.5, 0.75].forEach(function (q) {
      var y = PH - q * PH;
      g += '<line x1="0" x2="' + BW + '" y1="' + y + '" y2="' + y + '" stroke="rgba(128,128,128,.35)"/>' +
        '<text x="4" y="' + (y - 3) + '" font-size="10" fill="currentColor" opacity=".85">' + esc(fmt.bytes(q * max)) + '</text>';
    });
    for (var i = 0; i < n; i++) {
      var x0 = i * slot + slot * 0.1, a = dn[i] || 0, b = up[i] || 0;
      var ha = a / max * PH, hb = b / max * PH;
      g += '<g><title>' + esc(tipLabels[i]) + '  ↓ ' + esc(fmt.bytes(a)) + '  ↑ ' + esc(fmt.bytes(b)) + '</title>' +
        '<rect x="' + x0.toFixed(1) + '" y="' + (PH - ha).toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + Math.max(ha, a > 0 ? 1 : 0).toFixed(1) + '" fill="' + DN + '"/>' +
        '<rect x="' + (x0 + bw).toFixed(1) + '" y="' + (PH - hb).toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + Math.max(hb, b > 0 ? 1 : 0).toFixed(1) + '" fill="' + UPc + '"/>' +
        '<rect x="' + (i * slot).toFixed(1) + '" y="0" width="' + slot.toFixed(1) + '" height="' + PH + '" fill="transparent"/></g>';
      if (i % every === 0 || i === n - 1) {
        g += '<text x="' + (i * slot + slot / 2).toFixed(1) + '" y="' + (BH - 6) + '" font-size="10" text-anchor="middle" fill="currentColor" opacity=".85">' + esc(labels[i]) + '</text>';
      }
    }
    g += '<line x1="0" x2="' + BW + '" y1="' + PH + '" y2="' + PH + '" stroke="rgba(128,128,128,.6)"/>';
    return '<svg viewBox="0 0 ' + BW + ' ' + BH + '" style="width:100%;height:auto;display:block;border:1px solid rgba(128,128,128,.4);background:rgba(128,128,128,.07)">' + g + '</svg>';
  }
  function sum(a) { var t = 0; nums(a).forEach(function (x) { t += x; }); return t; }
  function legend(a, b) {
    return '<div style="font-size:12px;margin:3px 0 0"><span style="color:' + DN + '">■</span> ' + esc(a || 'Down') + ' &nbsp; <span style="color:' + UPc + '">■</span> ' + esc(b || 'Up') + '</div>';
  }

  function usageSection(D, ui) {
    var U = D.usage, out = section('Data usage');
    if (!U || !U.sum || !Object.keys(U.sum).length) {
      return out + '<div style="opacity:.7;font-size:13px">Collecting… totals start counting from the first data received.</div>';
    }
    var wanList = U.wan || [];
    function isMain(d) { return wanList.indexOf(d) >= 0; }
    function isWan(d) { return isMain(d) || /^(wan|wwan|pppoe-|usb)/.test(d); }
    function rank(d) { return isMain(d) ? 0 : isWan(d) ? 1 : /^lan\d+$/.test(d) ? 2 : d === 'br-lan' ? 3 : /^phy/.test(d) ? 4 : 5; }
    var devs = Object.keys(U.sum).sort(function (a, b) { return rank(a) - rank(b) || (a < b ? -1 : a > b ? 1 : 0); });
    var PL = U.labels || {};
    function label(d) { return PL[d] ? PL[d] + ' (' + d + ')' : isMain(d) ? 'Internet (' + d + ')' : isWan(d) ? d + ' (uplink)' : d; }

    var per = ui.per || 'today';
    out += tabs('per', [{ id: 'today', label: 'Today' }, { id: 'yday', label: 'Yesterday' }, { id: 'month', label: 'This month' }, { id: 'lmonth', label: 'Last month' }], per);
    var rows = devs.map(function (d) {
      var v = (U.sum[d] || {})[per] || [0, 0];
      var dn = isWan(d) ? v[0] : v[1], up = isWan(d) ? v[1] : v[0];
      return '<tr style="border-bottom:1px solid rgba(128,128,128,.25)"><td style="padding:5px 4px;font-weight:600">' + esc(label(d)) +
        '</td><td style="padding:5px 4px;text-align:right;color:' + DN + '">' + esc(fmt.bytes(dn)) +
        '</td><td style="padding:5px 4px;text-align:right;color:' + UPc + '">' + esc(fmt.bytes(up)) +
        '</td><td style="padding:5px 4px;text-align:right">' + esc(fmt.bytes(dn + up)) + '</td></tr>';
    }).join('');
    out += '<table style="width:100%;border-collapse:collapse;font-size:13px"><thead><tr style="text-align:left;opacity:.75;border-bottom:1px solid rgba(128,128,128,.4)">' +
      '<th style="padding:3px 4px">Interface</th><th style="padding:3px 4px;text-align:right">Down</th><th style="padding:3px 4px;text-align:right">Up</th><th style="padding:3px 4px;text-align:right">Total</th></tr></thead><tbody>' + rows + '</tbody></table>' +
      '<div style="font-size:11px;opacity:.65;margin-top:3px">Down = download, Up = upload.</div>';

    var sel = ui.ud && U.daily[ui.ud] ? ui.ud : (U.daily[wanList[0]] ? wanList[0] : devs[0]);
    var dd = U.daily[sel] || { rx: [], tx: [] }, mm = U.monthly[sel] || { rx: [], tx: [] };
    var w = isWan(sel), ddn = w ? dd.rx : dd.tx, dup = w ? dd.tx : dd.rx, mdn = w ? mm.rx : mm.tx, mup = w ? mm.tx : mm.rx;
    out += '<div style="font-size:12px;opacity:.75;margin-top:12px">Per day / per month</div>' +
      tabs('ud', devs.map(function (d) { return { id: d, label: label(d) }; }), sel);
    out += '<div style="font-size:13px;font-weight:600;margin:4px 0 2px">Last 30 days — ↓ ' + esc(fmt.bytes(sum(ddn))) + ' · ↑ ' + esc(fmt.bytes(sum(dup))) + '</div>' +
      bars(U.dates.map(function (k) { return String(parseInt(k.slice(8), 10)); }), ddn, dup, U.dates, 5) + legend();
    out += '<div style="font-size:13px;font-weight:600;margin:10px 0 2px">Last 12 months — ↓ ' + esc(fmt.bytes(sum(mdn))) + ' · ↑ ' + esc(fmt.bytes(sum(mup))) + '</div>' +
      bars(U.months.map(function (k) { return MON[parseInt(k.slice(5), 10) - 1]; }), mdn, mup, U.months, 1) + legend();
    return out;
  }

  // generic "ranked table + per-row charts" used for devices (nlbwmon) and services (port forwards)
  function groupSection(o, ui) {
    var Hh = o.data, out = section(o.title);
    if (!Hh || !Hh.list || !Hh.list.length) return out + '<div style="opacity:.7;font-size:13px">' + esc(o.empty) + '</div>';
    var per = ui[o.perKey] || 'today';
    out += tabs(o.perKey, [{ id: 'today', label: 'Today' }, { id: 'yday', label: 'Yesterday' }, { id: 'month', label: 'This month' }, { id: 'lmonth', label: 'Last month' }], per);
    var rows = Hh.list.map(function (h) {
      var v = (h.sum || {})[per] || [0, 0];
      return { h: h, dn: v[0], up: v[1], t: v[0] + v[1] };
    }).filter(function (r) { return r.t > 0; }).sort(function (a, b) { return b.t - a.t; });
    if (!rows.length) return out + '<div style="opacity:.7;font-size:13px">No usage recorded for this period yet.</div>';

    var hasAll = !!(Hh.daily && Hh.daily.__all);
    var sel = ui[o.selKey] && (ui[o.selKey] === '__all' || Hh.list.some(function (h) { return o.id(h) === ui[o.selKey]; })) ? ui[o.selKey] : null;
    if (sel === '__all' && !hasAll) sel = null;
    if (!sel && hasAll) sel = '__all';                       // default: combined chart, no single device picked
    if (!sel) { for (var i = 0; i < rows.length; i++) { if (Hh.daily && Hh.daily[o.id(rows[i].h)]) { sel = o.id(rows[i].h); break; } } }
    if (!sel) sel = o.id(rows[0].h);
    var isAll = sel === '__all';
    var tdn = 0, tup = 0;
    var tr = rows.map(function (r) {
      tdn += r.dn; tup += r.up;
      var on = o.id(r.h) === sel;
      return '<tr data-owrt="' + o.selKey + ':' + esc(o.id(r.h)) + '" style="cursor:pointer;border-bottom:1px solid rgba(128,128,128,.25);background:' + (on ? 'rgba(0,148,206,.25)' : 'transparent') + '">' +
        '<td style="padding:5px 4px"><div style="font-weight:600">' + esc(o.nm(r.h)) + '</div><div style="font-size:11px;opacity:.65">' + esc(o.sub(r.h)) + '</div></td>' +
        '<td style="padding:5px 4px;text-align:right;color:' + DN + '">' + esc(fmt.bytes(r.dn)) + '</td>' +
        '<td style="padding:5px 4px;text-align:right;color:' + UPc + '">' + esc(fmt.bytes(r.up)) + '</td>' +
        '<td style="padding:5px 4px;text-align:right">' + esc(fmt.bytes(r.t)) + '</td></tr>';
    }).join('');
    out += '<table style="width:100%;border-collapse:collapse;font-size:13px"><thead><tr style="text-align:left;opacity:.75;border-bottom:1px solid rgba(128,128,128,.4)">' +
      '<th style="padding:3px 4px">' + esc(o.col) + '</th><th style="padding:3px 4px;text-align:right">' + esc(o.dnLbl) + '</th><th style="padding:3px 4px;text-align:right">' + esc(o.upLbl) + '</th><th style="padding:3px 4px;text-align:right">Total</th></tr></thead><tbody>' + tr +
      '<tr data-owrt="' + o.selKey + ':__all" style="cursor:pointer;font-weight:700;background:' + (isAll ? 'rgba(0,148,206,.25)' : 'transparent') + '"><td style="padding:5px 4px">' + esc(o.all) + '</td><td style="padding:5px 4px;text-align:right">' + esc(fmt.bytes(tdn)) + '</td><td style="padding:5px 4px;text-align:right">' + esc(fmt.bytes(tup)) + '</td><td style="padding:5px 4px;text-align:right">' + esc(fmt.bytes(tdn + tup)) + '</td></tr></tbody></table>' +
      '<div style="font-size:11px;opacity:.65;margin-top:3px">' + esc(o.note) + '</div>';

    var selH = isAll ? null : Hh.list.filter(function (h) { return o.id(h) === sel; })[0];
    var selNm = isAll ? o.all : o.nm(selH);
    var dd = (Hh.daily || {})[sel], mm = (Hh.monthly || {})[sel];
    if (dd && mm) {
      out += '<div style="font-size:13px;font-weight:600;margin:12px 0 2px">' + esc(selNm) + ' — last 30 days: ↓ ' + esc(fmt.bytes(sum(dd.rx))) + ' · ↑ ' + esc(fmt.bytes(sum(dd.tx))) + '</div>' +
        bars(Hh.dates.map(function (k) { return String(parseInt(k.slice(8), 10)); }), dd.rx, dd.tx, Hh.dates, 5) + legend(o.dnLbl, o.upLbl) +
        '<div style="font-size:13px;font-weight:600;margin:10px 0 2px">' + esc(selNm) + ' — last 12 months: ↓ ' + esc(fmt.bytes(sum(mm.rx))) + ' · ↑ ' + esc(fmt.bytes(sum(mm.tx))) + '</div>' +
        bars(Hh.months.map(function (k) { return MON[parseInt(k.slice(5), 10) - 1]; }), mm.rx, mm.tx, Hh.months, 1) + legend(o.dnLbl, o.upLbl);
    } else {
      out += '<div style="font-size:12px;opacity:.7;margin-top:10px">Charts are kept for the 12 busiest rows over the last 30 days.</div>';
    }
    return out;
  }

  function hostsSection(D, ui) {
    return groupSection({
      title: 'Usage per device', data: D.hosts, perKey: 'hper', selKey: 'hd',
      empty: 'Waiting for the gateway’s per-device history…',
      id: function (h) { return h.mac; },
      nm: function (h) { return h.name || h.ip || h.mac; },
      sub: function (h) { return (h.name && h.ip ? h.ip + ' · ' : '') + h.mac; },
      col: 'Device', dnLbl: 'Down', upLbl: 'Up', all: 'All devices',
      note: 'Internet traffic routed through the router, per device (tap a row for its charts). Down = downloaded, Up = uploaded.'
    }, ui);
  }

  // ---- Listeners (who is connected to the SDRs right now, with location)
  function dur(ms) {
    var s = Math.max(0, Math.round(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
    return h ? h + 'h ' + m + 'm' : m ? m + 'm ' + (s % 60) + 's' : s + 's';
  }
  function ccPill(cc) {
    return '<span style="display:inline-block;min-width:24px;text-align:center;font-size:10px;font-weight:700;padding:1px 4px;border-radius:3px;background:rgba(128,128,128,.3);margin-right:6px">' + esc(cc || '??') + '</span>';
  }
  function lrow(x, t, dim) {
    var loc = x.city || x.country ? [x.city, x.country].filter(function (a) { return a; }).join(', ') : 'Unknown place';
    return '<tr style="border-bottom:1px solid rgba(128,128,128,.25);' + (dim ? 'opacity:.7' : '') + '">' +
      '<td style="padding:5px 4px"><div style="font-weight:600">' + ccPill(x.cc) + esc(loc) + '</div>' +
      '<div style="font-size:11px;opacity:.65">' + esc(x.ip) + (x.isp ? ' · ' + esc(x.isp) : '') + (x.n > 1 ? ' · ' + x.n + ' connections' : '') + '</div></td>' +
      '<td style="padding:5px 4px">' + esc(x.svc) + '</td>' +
      '<td style="padding:5px 4px;text-align:right;white-space:nowrap">' + esc(t) + '</td>' +
      '<td style="padding:5px 4px;text-align:right;white-space:nowrap;color:' + DN + '">' + esc(fmt.bytes(x.dn || 0)) + '</td></tr>';
  }
  function ltable(rows) {
    return '<table style="width:100%;border-collapse:collapse;font-size:13px"><thead><tr style="text-align:left;opacity:.75;border-bottom:1px solid rgba(128,128,128,.4)">' +
      '<th style="padding:3px 4px">Visitor</th><th style="padding:3px 4px">Service</th><th style="padding:3px 4px;text-align:right">Online</th><th style="padding:3px 4px;text-align:right">Got</th></tr></thead><tbody>' + rows + '</tbody></table>';
  }
  function listenersSection(D) {
    var Lz = D.listeners, out = section('Visitors');
    if (!Lz) return out + '<div style="opacity:.7;font-size:13px">Waiting for data…</div>';
    var live = Lz.live || [], rec = Lz.recent || [], top = Lz.top || [];
    out += '<div style="font-size:13px;margin-bottom:4px">Now <b>' + live.length + '</b> · unique visitors: today <b>' + (Lz.today || 0) + '</b> · yesterday ' + (Lz.yday || 0) +
      ' · 7 days ' + (Lz.d7 || 0) + ' · 30 days ' + (Lz.d30 || 0) + '</div>';
    out += live.length ? ltable(live.map(function (x) { return lrow(x, dur(Lz.ts - x.since)); }).join(''))
                       : '<div style="opacity:.7;font-size:13px">Nobody connected right now.</div>';
    if (rec.length) {
      out += '<div style="font-size:13px;font-weight:600;margin:10px 0 2px">Recently left</div>' +
        ltable(rec.map(function (x) { return lrow(x, dur(x.last - x.since), true); }).join(''));
    }
    if (top.length) {
      var mx = top[0].n || 1;
      out += '<div style="font-size:13px;font-weight:600;margin:10px 0 3px">Top countries — last 30 days (unique visitors)</div>' +
        top.map(function (c) {
          return '<div style="display:flex;align-items:center;gap:6px;font-size:12px;margin:2px 0">' + ccPill(c.cc) +
            '<span style="width:38%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(c.country || 'Unknown') + '</span>' +
            '<span style="flex:1;background:rgba(128,128,128,.2);height:8px;border-radius:2px"><span style="display:block;height:8px;border-radius:2px;background:' + DN + ';width:' + Math.max(3, Math.round(c.n / mx * 100)) + '%"></span></span>' +
            '<span style="width:28px;text-align:right">' + c.n + '</span></div>';
        }).join('');
    }
    out += '<div style="font-size:11px;opacity:.65;margin-top:4px">People and programs connected from the internet. Got = data sent to them. Place is approximate, from ' +
      '<a href="https://db-ip.com" target="_blank" rel="noopener" style="color:inherit">IP geolocation by DB-IP</a>.</div>';
    return out;
  }

  function eventsSection(D) {
    var T = { join: 'joined', leave: 'left', wan_up: 'internet up', wan_down: 'internet DOWN', failover: 'failover' };
    var h = (D.events || []).slice(0, 10).map(function (e) {
      return '<div style="font-size:12px;padding:2px 4px">' + esc(new Date(e.ts).toLocaleTimeString('en-GB')) + ' · ' + esc(e.name) + ' ' + esc(T[e.type] || e.type) + '</div>';
    }).join('');
    return section('Joined / left') + (h || '<div style="opacity:.7;font-size:13px">Nothing yet.</div>');
  }

  function render(D, ui) {
    D = D || {}; ui = ui || {};
    var S = D.status || {}, HS = D.hist || {}, out = '';

    var wan = ((D.wan || {}).ifaces || []).map(function (i) {
      return esc(i.name) + ' <b style="color:' + (i.up ? '#22c55e' : '#ef4444') + '">' + (i.up ? 'UP' : 'DOWN') + '</b>';
    }).join(' · ');
    out += '<div style="font-size:13px;opacity:.9">WAN ' + (wan || '—') + ' · default ' + esc(S.wan_dev || '—') +
      ' · CPU ' + (S.cpu == null ? '—' : S.cpu + '%') + ' · Mem ' + (S.mem_pct == null ? '—' : S.mem_pct + '%') +
      ' · up ' + fmtUp(S.uptime) + ' · ' + (D.devices || 0) + ' devices online</div>' +
      (D.online === false ? '<div style="font-size:13px;color:#ef4444">No new data for 2 minutes or more: is the Mac asleep, or the router-usage job stopped?</div>' : '');

    // ---- Load
    var L = HS.load || {};
    out += section('System load') +
      chart([{ v: L.a, c: '#ef4444' }, { v: L.b, c: '#f97316' }, { v: L.c, c: '#eab308' }], { fmt: fmt.load }) +
      stats([{ n: '1 min', c: '#ef4444', v: L.a }, { n: '5 min', c: '#f97316', v: L.b }, { n: '15 min', c: '#eab308', v: L.c }], fmt.load);

    // ---- Bandwidth
    var net = HS.net || {}, devs = Object.keys(net);
    var bw = ui.bw && net[ui.bw] ? ui.bw : (net[S.wan_dev] ? S.wan_dev : devs[0]);
    out += section('Bandwidth');
    if (bw) {
      out += tabs('bw', devs.map(function (d) { return { id: d, label: d }; }), bw) +
        chart([{ v: net[bw].rx, c: '#3b82f6' }, { v: net[bw].tx, c: '#22c55e' }], { fmt: fmt.bitsShort }) +
        stats([{ n: 'Inbound', c: '#3b82f6', v: net[bw].rx }, { n: 'Outbound', c: '#22c55e', v: net[bw].tx }], fmt.bits);
    } else out += '<div style="opacity:.7;font-size:13px">Waiting for data…</div>';

    // ---- Data usage (daily / monthly totals, per interface)
    out += usageSection(D, ui);
    out += listenersSection(D) + hostsSection(D, ui) + eventsSection(D);

    return fold(out, ui);
  }

  // data-owrt="bw:wan1"  ->  updates ui, returns true when changed
  function click(v, ui) {
    var i = String(v || '').indexOf(':');
    if (i < 0) return false;
    var k = v.slice(0, i), val = v.slice(i + 1);
    if (k === 'bw') { ui.bw = val; return true; }
    if (k === 'per') { ui.per = val; return true; }
    if (k === 'ud') { ui.ud = val; return true; }
    if (k === 'hper') { ui.hper = val; return true; }
    if (k === 'hd') { ui.hd = val; return true; }
    if (k === 'sec') { ui.open = ui.open || {}; ui.open[val] = !isOpen(ui, val); return true; }
    return false;
  }

  return { render: render, click: click, fmt: fmt };
})();

const RouterCard = {
  template: `
    <div class="card">
      <div class="card__header" @click="toggle">
        <span class="chev">{{ expanded ? '▼' : '▶' }}</span>
        <span>Router</span>
        <span v-if="!expanded" class="summary">
          <span :style="{color:'var(--accent)', fontWeight:600}">↓{{ num(st.rx_mbps) }} ↑{{ num(st.tx_mbps) }} Mb/s</span>
        </span>
      </div>
      <div class="card__body" :class="{ 'is-collapsed': !expanded }">
        <div v-if="!raw" style="opacity:.7;font-style:italic;padding:6px">Waiting for router data…</div>
        <div ref="box" @click="onClick"></div>
      </div>
    </div>
  `,
  setup() {
    const expanded = ref(false);
    const raw = Vue.shallowRef(null);
    const ui = reactive({ bw: '' });
    const st = computed(() => (raw.value && raw.value.status) || {});
    const html = computed(() => (expanded.value && raw.value) ? OWRT.render(raw.value, ui) : '');
    const num = (v) => (v == null ? '—' : Number(v).toFixed(v >= 10 ? 0 : 1));

    function onClick(e) {
      let t = e.target;
      while (t && t !== e.currentTarget && !(t.getAttribute && t.getAttribute('data-owrt'))) t = t.parentNode;
      if (t && t !== e.currentTarget) OWRT.click(t.getAttribute('data-owrt'), ui);
    }

    // Repaint without losing the reader's place: a plain v-html swap every 3 s collapses the card for an instant,
    // the browser clamps the scroll position and the page jumps back to the top (very noticeable on phones).
    // So: pause repainting while the user is touching/scrolling, keep the old height during the swap and
    // restore the scroll offsets afterwards.
    const box = ref(null);
    let lastHtml = '', touching = false, lastAct = 0, timer = null, forceNext = false;
    // While collapsed only the header numbers are fetched.
    let pollT = null, gone = false;
    async function poll() {
      clearTimeout(pollT);
      const full = expanded.value;
      try {
        const r = await fetch('/router/usage' + (full ? '' : '?summary=1'), { credentials: 'same-origin' });
        if (r.ok) { const d = await r.json(); if (full === expanded.value) raw.value = full ? d : Object.assign({}, raw.value, d); }
      } catch (e) { console.warn('[router]', e.message); }
      clearTimeout(pollT);
      if (!gone) pollT = setTimeout(poll, 10000);
    }
    function toggle() { expanded.value = !expanded.value; if (expanded.value) { forceNext = true; poll(); } }   // opening draws at once
    const actStart = () => { touching = true; lastAct = Date.now(); };
    const actEnd = () => { touching = false; lastAct = Date.now(); };
    const act = () => { lastAct = Date.now(); };
    function scrollers(el) {
      const a = []; let p = el.parentNode;
      while (p && p !== document.body && p.nodeType === 1) {
        const cs = window.getComputedStyle(p);
        if (/(auto|scroll)/.test(cs.overflowY) && p.scrollHeight > p.clientHeight) a.push([p, p.scrollTop]);
        p = p.parentNode;
      }
      return a;
    }
    function paint() {
      const el = box.value; if (!el) return;
      const h = html.value;
      if (h === lastHtml) return;
      if (!forceNext && (touching || Date.now() - lastAct < 2000)) { clearTimeout(timer); timer = setTimeout(paint, 500); return; }
      forceNext = false;
      const y = window.pageYOffset, keep = scrollers(el);
      el.style.minHeight = el.offsetHeight + 'px';
      el.innerHTML = h; lastHtml = h;
      window.scrollTo(0, y);
      keep.forEach((k) => { k[0].scrollTop = k[1]; });
      requestAnimationFrame(() => { el.style.minHeight = ''; });
    }
    Vue.watch(html, paint, { flush: 'post' });

    onMounted(() => {
      window.addEventListener('touchstart', actStart, { passive: true });
      window.addEventListener('touchend', actEnd, { passive: true });
      window.addEventListener('touchcancel', actEnd, { passive: true });
      window.addEventListener('touchmove', act, { passive: true });
      window.addEventListener('wheel', act, { passive: true });
      poll();
      paint();
    });
    Vue.onUnmounted(() => {
      gone = true; clearTimeout(pollT);
      clearTimeout(timer);
      window.removeEventListener('touchstart', actStart); window.removeEventListener('touchend', actEnd);
      window.removeEventListener('touchcancel', actEnd); window.removeEventListener('touchmove', act);
      window.removeEventListener('wheel', act);
    });

    // user taps a tab/row: repaint immediately
    const _click = onClick;
    function onClick2(e) { _click(e); lastAct = 0; touching = false; clearTimeout(timer); Vue.nextTick(paint); }

    return { expanded, raw, st, html, num, onClick: onClick2, box, toggle };
  }
};

// === Root app ===
// Two views (2026-11-17): "Shack" (every card, the default on every load) and "Outlets"
// (the Smarteefi outlets only). v-show, not v-if, so both stay mounted and keep their
// uibuilder.onTopic handlers and state while hidden.
const App = {
  components: { TopBar, LightningCard, DXCCCard, DXCACard, NetworkCard, RPiCard, PowerCard, SolarCard, FlexCard, SPECard, LP700Card, RotatorCard, GpsNtpCard, RBNCard, UberSdrCard, OpenWebRxCard, WanUsageCard, OutletsCard, RxSwitchCard, RouterCard },
  template: `
    <TopBar />
    <div v-if="CARDS.outlets" class="viewtabs">
      <button class="viewtab" :class="{ 'is-active': view === 'shack' }" @click="view = 'shack'">Shack</button>
      <button class="viewtab" :class="{ 'is-active': view === 'outlets' }" @click="view = 'outlets'">🔌 Outlets</button>
    </div>
    <div v-if="CARDS.outlets" v-show="view === 'outlets'" class="dash-grid">
      <OutletsCard />
    </div>
    <div v-show="view === 'shack'" class="dash-grid">
      <FlexCard      v-if="CARDS.flex" />
      <RxSwitchCard  v-if="CARDS.rxswitch" />
      <LP700Card     v-if="CARDS.lp700" />
      <SPECard       v-if="CARDS.spe" />
      <RotatorCard   v-if="CARDS.rotator" />
      <LightningCard v-if="CARDS.lightning" />
      <PowerCard     v-if="CARDS.power" />
      <SolarCard     v-if="CARDS.solar" />
      <DXCCCard      v-if="CARDS.dxcc" />
      <DXCACard      v-if="CARDS.dxca" />
      <RBNCard       v-if="CARDS.rbn" />
      <UberSdrCard   v-if="CARDS.ubersdr" />
      <OpenWebRxCard v-if="CARDS.openwebrx" />
      <RPiCard       v-if="CARDS.rpi" />
      <NetworkCard   v-if="CARDS.network" />
      <WanUsageCard  v-if="CARDS.wan" />
      <RouterCard    v-if="CARDS.router" />
      <GpsNtpCard    v-if="CARDS.gpsntp" />
    </div>
  `,
  setup() {
    const view = ref('shack');   // deliberately not remembered: every load opens on Shack
    onMounted(() => {
      uibuilder.start();
      console.log('[shack] uibuilder started, version:', uibuilder.version || 'unknown',
                  '· ioConnected initial:', uibuilder.ioConnected);
    });
    return { CARDS, view };
  }
};

createApp(App).mount('#app');
