/*
 * AHC Dual Thermostat Card
 * Two half-circle sliders: top = comfort temperature, bottom = eco temperature.
 * Both write directly to the helpers used by Advanced Heating Control.
 * Configurable via the visual editor or YAML:
 *
 * type: custom:ahc-dual-thermostat-card
 * climate: climate.my_thermostat                         (required)
 * comfort: input_number.comfort_temperature              (required, input_number or number)
 * eco: input_number.eco_temperature                      (required, input_number or number)
 * force_eco: input_boolean.force_eco                     (optional, input_boolean or switch)
 * valve: number.my_thermostat_valve_opening_degree       (optional, read-only; without it the footer shows only "Heating")
 * name: Thermostat                                       (optional, default: thermostat name)
 * comfort_min / comfort_max / eco_min / eco_max          (optional, narrows the helper min/max)
 */

const VERSION = "1.4.0";

// Geometry (SVG user units)
const CX = 160, CY = 160, R = 132, STROKE = 22, GAP = 9; // GAP in degrees at both ends of each half

// Dial width in px below which the centre switches to smaller sizes (classes sm / xs)
const SIZE_SM = 300, SIZE_XS = 250;

const rad = (d) => (d * Math.PI) / 180;
const pt = (deg) => [CX + R * Math.cos(rad(deg)), CY + R * Math.sin(rad(deg))];

// Comfort: top half, angle grows clockwise (screen) from left (180+GAP) to right (360-GAP)
// Eco: bottom half, angle shrinks from left (180-GAP) to right (GAP)
const ARCS = {
  comfort: { start: 180 + GAP, end: 360 - GAP, sweep: 1 },
  eco: { start: 180 - GAP, end: GAP, sweep: 0 },
};

function arcPath(kind, frac) {
  const a = ARCS[kind];
  const f = Math.max(0, Math.min(1, frac));
  const endDeg = a.start + (a.end - a.start) * f;
  const [x1, y1] = pt(a.start);
  const [x2, y2] = pt(endDeg);
  if (f <= 0.0001) return `M ${x1} ${y1}`;
  return `M ${x1} ${y1} A ${R} ${R} 0 0 ${a.sweep} ${x2} ${y2}`;
}

function handlePos(kind, frac) {
  const a = ARCS[kind];
  return pt(a.start + (a.end - a.start) * Math.max(0, Math.min(1, frac)));
}

// Number from config/attributes, or the fallback when missing or not a number
const num = (v, fallback) => {
  if (v === undefined || v === null || v === "") return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};

const RANGE_KEYS = ["comfort_min", "comfort_max", "eco_min", "eco_max"];

// Sample entities shown while thermostat or helpers are not set yet (card picker preview, new card).
// They never reach Home Assistant: changes stay local to the card.
const DEMO_PREFIX = "demo.ahc_";
const DEMO_IDS = { climate: `${DEMO_PREFIX}climate`, comfort: `${DEMO_PREFIX}comfort`, eco: `${DEMO_PREFIX}eco` };
const DEMO_STATES = {
  [DEMO_IDS.climate]: {
    state: "heat",
    attributes: { friendly_name: "Thermostat", temperature: 21, current_temperature: 20.5, hvac_action: "heating", target_temp_step: 0.5 },
  },
  [DEMO_IDS.comfort]: { state: "21", attributes: { min: 12, max: 26, step: 0.5 } },
  [DEMO_IDS.eco]: { state: "18", attributes: { min: 12, max: 26, step: 0.5 } },
};
const isDemo = (id) => typeof id === "string" && id.indexOf(DEMO_PREFIX) === 0;

const icon = (name) => `<ha-icon icon="mdi:${name}"></ha-icon>`;

const fmt = (v, digits = 1) =>
  v === null || v === undefined || Number.isNaN(v)
    ? "–"
    : Number(v).toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits });

class AhcDualThermostatCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this._pending = {}; // kind -> {value, until}
    this._drag = null;
  }

  setConfig(config) {
    if (!config || typeof config !== "object") throw new Error("Invalid configuration");
    for (const k of RANGE_KEYS) {
      const present = config[k] !== undefined && config[k] !== null && config[k] !== "";
      if (present && num(config[k], null) === null) throw new Error(`'${k}' must be a number`);
    }
    for (const kind of ["comfort", "eco"]) {
      const min = num(config[`${kind}_min`], null);
      const max = num(config[`${kind}_max`], null);
      if (min !== null && max !== null && min >= max) throw new Error(`'${kind}_min' must be lower than '${kind}_max'`);
    }
    this._config = { ...config };
    this._missing = ["climate", "comfort", "eco"].filter((k) => !config[k]);
    // Missing required entities are replaced by sample ones, so the card still shows its dial
    for (const k of this._missing) this._config[k] = DEMO_IDS[k];
    if (this._hass) {
      if (!this._built) this._build();
      this._update();
    }
  }

  set hass(hass) {
    const old = this._hass;
    this._hass = hass;
    if (!this._built) this._build();
    if (old && !this._needsUpdate(old, hass)) return;
    this._update();
  }

  // HA sets hass on every state change in the house: redraw only when something shown changed
  _needsUpdate(old, hass) {
    if (!this._config || this._drag || Object.keys(this._pending).length) return true;
    if (old.config !== hass.config) return true;
    return ["climate", "comfort", "eco", "force_eco", "valve"].some((k) => {
      const id = this._config[k];
      return id && old.states[id] !== hass.states[id];
    });
  }

  getCardSize() {
    return 7;
  }

  getGridOptions() {
    return { columns: 12, min_columns: 6 };
  }

  // Card picker: pick plausible entities from this installation (hass is passed by the card picker)
  // Card picker: pick plausible entities from this installation. The picker passes hass and the
  // entities not used on the dashboard yet (preferred), then all entities.
  static getStubConfig(hass, entities, entitiesFallback) {
    const all = Object.keys((hass && hass.states) || {});
    const lists = [entities, entitiesFallback, all].filter((l) => Array.isArray(l) && l.length);
    const pick = (domains, words) => {
      for (const list of lists) {
        const hit = list.find(
          (id) => domains.indexOf(id.split(".")[0]) !== -1 && (!words || words.some((w) => id.toLowerCase().indexOf(w) !== -1))
        );
        if (hit) return hit;
      }
      return undefined;
    };
    const stub = {};
    const climate = pick(["climate"]);
    const comfort = pick(["input_number"], ["comfort", "komfort"]);
    const eco = pick(["input_number"], ["eco"]);
    if (climate) stub.climate = climate;
    if (comfort) stub.comfort = comfort;
    if (eco) stub.eco = eco;
    return stub;
  }

  // Visual editor (built-in form editor)
  static getConfigForm() {
    const ent = (domain) => ({ entity: { filter: { domain } } });
    const numSel = { number: { mode: "box", step: 0.5, unit_of_measurement: "°" } };
    const labels = {
      name: "Name",
      climate: "Thermostat",
      comfort: "Comfort temperature (upper slider)",
      eco: "Eco temperature (lower slider)",
      force_eco: "Force Eco (optional)",
      valve: "Valve opening in % (optional)",
      range: "Slider range (optional)",
      comfort_min: "Comfort min",
      comfort_max: "Comfort max",
      eco_min: "Eco min",
      eco_max: "Eco max",
    };
    const helpers = {
      climate: "Provides room temperature, current target and whether it is heating.",
      comfort: "The helper Advanced Heating Control uses as comfort temperature.",
      eco: "The helper Advanced Heating Control uses as eco temperature.",
      force_eco: "The switch set as \"Force Eco Temperature\" in AHC. Leave empty to hide the button.",
      valve: "E.g. \"…_valve_opening_degree\" when AHC valve positioning is used. Leave empty to show only \"Heating\" while heating.",
    };
    return {
      schema: [
        { name: "name", selector: { text: {} } },
        { name: "climate", required: true, selector: ent("climate") },
        {
          type: "grid",
          name: "",
          schema: [
            { name: "comfort", required: true, selector: ent(["input_number", "number"]) },
            { name: "eco", required: true, selector: ent(["input_number", "number"]) },
          ],
        },
        { name: "force_eco", selector: ent(["input_boolean", "switch"]) },
        { name: "valve", selector: ent(["number", "sensor", "input_number"]) },
        {
          type: "expandable",
          name: "range",
          title: "Slider range (optional)",
          flatten: true,
          schema: [
            {
              type: "grid",
              name: "",
              schema: [
                { name: "comfort_min", selector: numSel },
                { name: "comfort_max", selector: numSel },
                { name: "eco_min", selector: numSel },
                { name: "eco_max", selector: numSel },
              ],
            },
          ],
        },
      ],
      computeLabel: (schema) => labels[schema.name],
      computeHelper: (schema) => helpers[schema.name],
      assertConfig: (config) => {
        for (const k of ["climate", "comfort", "eco", "force_eco", "valve", "name"]) {
          if (config[k] !== undefined && typeof config[k] !== "string") throw new Error(`'${k}' must be a string`);
        }
      },
    };
  }

  // ---------- helpers ----------
  _st(id) {
    if (isDemo(id)) return DEMO_STATES[id];
    return id && this._hass ? this._hass.states[id] : undefined;
  }

  // Temperature unit of this HA installation (climate attributes are converted to it)
  _unit() {
    const cfg = this._hass && this._hass.config;
    return (cfg && cfg.unit_system && cfg.unit_system.temperature) || "°C";
  }

  _isF() {
    return this._unit() === "°F";
  }

  // The card's range options can only narrow the helper's own range: set_value rejects values outside it
  _range(kind) {
    const s = this._st(this._config[kind]);
    const a = (s && s.attributes) || {};
    const hMin = num(a.min, this._isF() ? 54 : 12);
    const hMax = num(a.max, this._isF() ? 79 : 26);
    let min = Math.max(hMin, num(this._config[`${kind}_min`], hMin));
    let max = Math.min(hMax, num(this._config[`${kind}_max`], hMax));
    if (!(max > min)) {
      min = hMin;
      max = hMax;
    }
    const step = num(a.step, 0.5);
    return { min, max, step: step > 0 ? step : 0.5 };
  }

  _value(kind) {
    const p = this._pending[kind];
    if (p && Date.now() < p.until) return p.value;
    const s = this._st(this._config[kind]);
    const v = s ? parseFloat(s.state) : NaN;
    return Number.isNaN(v) ? null : v;
  }

  _frac(kind, v) {
    const { min, max } = this._range(kind);
    if (v === null || !(max > min)) return 0;
    return (v - min) / (max - min);
  }

  _snap(kind, v) {
    const { min, max, step } = this._range(kind);
    const s = Math.round((v - min) / step) * step + min;
    return Math.min(max, Math.max(min, Math.round(s * 100) / 100));
  }

  // ---------- DOM ----------
  _build() {
    const ring = (kind) => `
      <path class="track ${kind}" d="${arcPath(kind, 1)}"></path>
      <path class="fill ${kind}" id="fill-${kind}" d=""></path>
      <path class="hit" data-kind="${kind}" d="${arcPath(kind, 1)}"></path>
      <g class="handle ${kind}" id="handle-${kind}" data-kind="${kind}" tabindex="0" role="slider"
         aria-label="${kind === "comfort" ? "Comfort temperature" : "Eco temperature"}">
        <circle r="${STROKE / 2 + 4}"></circle>
      </g>`;

    this.shadowRoot.innerHTML = `
      <style>
        :host { --c-comfort: var(--state-climate-heat-color, #ff8100); --c-eco: var(--green-color, #4caf50); }
        ha-card { padding: 12px 16px 16px; box-sizing: border-box; height: 100%; }
        .head { display: flex; align-items: center; justify-content: space-between; min-height: 24px; }
        .name { font-size: 16px; font-weight: 500; color: var(--primary-text-color); }
        .mode-pill { display: inline-block; font-size: 12px; font-weight: 500; padding: 3px 10px; border-radius: 12px; color: var(--accent); }
        .dial { position: relative; width: 100%; max-width: 330px; margin: 4px auto 0; touch-action: pan-y; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; }
        .dial::before { content: ""; display: block; padding-top: 100%; } /* square without aspect-ratio */
        svg { position: absolute; top: 0; left: 0; width: 100%; height: 100%; overflow: visible; }
        .track, .fill, .hit { fill: none; stroke-linecap: round; }
        .track { stroke-width: ${STROKE}; opacity: .18; }
        .track.comfort, .fill.comfort { stroke: var(--c-comfort); }
        .track.eco, .fill.eco { stroke: var(--c-eco); }
        .fill { stroke-width: ${STROKE}; transition: opacity .3s; }
        .hit { stroke: transparent; stroke-width: ${STROKE + 26}; cursor: pointer; pointer-events: stroke; }
        /* Touch on the ring drags at once; everywhere else on the card the page still scrolls */
        .hit, .handle { touch-action: none; }
        .handle { cursor: grab; outline: none; transition: opacity .3s; }
        .handle circle { fill: #fff; stroke-width: 3; filter: drop-shadow(0 1px 2px rgba(0,0,0,.35)); }
        .handle.comfort circle { stroke: var(--c-comfort); }
        .handle.eco circle { stroke: var(--c-eco); }
        .handle:focus-visible circle { stroke-width: 5; }
        .inactive { opacity: .45; }
        .dragging .handle { cursor: grabbing; }

        .center { position: absolute; top: 15%; right: 15%; bottom: 15%; left: 15%; display: flex; flex-direction: column; align-items: center;
          justify-content: center; gap: 2px; pointer-events: none; text-align: center; }
        .setrow { display: flex; align-items: center; gap: 6px; pointer-events: auto; }
        .setrow .lbl { font-size: 13px; font-weight: 500; min-width: 92px; }
        .setrow.comfort .lbl { color: var(--c-comfort); }
        .setrow.eco .lbl { color: var(--c-eco); }
        .setrow.inactive { opacity: .55; }
        button.pm { width: 28px; height: 28px; border-radius: 50%; border: none; cursor: pointer; font-size: 18px; line-height: 28px;
          padding: 0; color: var(--primary-text-color); background: none; }
        button.pm:active { transform: scale(.92); }
        .big { font-size: 54px; font-weight: 400; line-height: 1.05; color: var(--primary-text-color); margin-top: 6px; }
        .big .unit { font-size: .45em; vertical-align: top; margin-left: 2px; color: var(--secondary-text-color); }
        .sub { font-size: 13px; color: var(--secondary-text-color); margin-bottom: 6px; }
        .sub b { color: var(--primary-text-color); font-weight: 500; }
        .flame { color: var(--c-comfort); }

        /* Narrow cards: smaller centre so the -/+ rows stay inside the ring */
        .dial.sm .setrow .lbl { font-size: 12px; min-width: 76px; }
        .dial.sm button.pm, .dial.xs button.pm { width: 24px; height: 24px; line-height: 24px; font-size: 16px; }
        .dial.sm .big { font-size: 44px; }
        .dial.xs .setrow { gap: 3px; }
        .dial.xs .setrow .lbl { font-size: 12px; min-width: 0; }
        .dial.xs .lbl-name { display: none; }
        .dial.xs .big { font-size: 34px; margin-top: 2px; }
        .dial.xs .sub { font-size: 12px; margin-bottom: 2px; }

        .foot { display: flex; align-items: center; gap: 12px; margin-top: 4px; }
        button.eco-btn { flex: 0 0 auto; display: flex; align-items: center; gap: 6px; height: 40px; padding: 0 16px; border-radius: 20px;
          border: none; cursor: pointer; font: inherit; font-size: 14px; font-weight: 500; color: var(--primary-text-color);
          background: none; transition: background .2s, color .2s; }
        button.eco-btn.on { background: var(--c-eco); color: #fff; }
        .valve { flex: 1; min-width: 0; }
        .valve .row { display: flex; justify-content: space-between; font-size: 13px; color: var(--secondary-text-color); margin-bottom: 4px; }
        .valve .row b { color: var(--primary-text-color); font-weight: 500; }
        .bar { height: 8px; border-radius: 4px; overflow: hidden; }
        .bar > div { height: 100%; width: 0; background: var(--c-comfort); border-radius: 4px; transition: width .6s; }
        .hidden { display: none !important; }

        /* Tinted backgrounds as a layer with opacity instead of color-mix(), which older browsers lack */
        .mode-pill, button.pm, button.eco-btn, .bar { position: relative; isolation: isolate; }
        .mode-pill::before, button.pm::before, button.eco-btn::before, .bar::before {
          content: ""; position: absolute; top: 0; right: 0; bottom: 0; left: 0; border-radius: inherit;
          background: currentColor; z-index: -1; pointer-events: none; }
        .mode-pill::before { opacity: .18; }
        button.pm::before { opacity: .1; }
        button.eco-btn::before { opacity: .08; }
        button.eco-btn.on::before { opacity: 0; }
        .bar::before { background: var(--c-comfort); opacity: .18; }
        ha-icon { --mdc-icon-size: 1.15em; vertical-align: -0.2em; }
        .mode-pill ha-icon, .lbl ha-icon { margin-right: 3px; }
        .heat-chip { flex: 1; text-align: right; font-size: 14px; font-weight: 500; color: var(--c-comfort); }
        .hint { padding: 8px 8px 0; text-align: center; color: var(--secondary-text-color); font-size: 13px; }
        .warn { text-align: center; font-size: 13px; color: var(--error-color, #db4437); margin-top: 4px; }
      </style>
      <ha-card>
        <div class="head"><span class="name" id="name"></span><span class="mode-pill" id="pill"></span></div>
        <div class="dial" id="dial">
          <svg viewBox="0 0 320 320" id="svg">${ring("comfort")}${ring("eco")}</svg>
          <div class="center">
            <div class="setrow comfort" id="row-comfort">
              <button class="pm" data-kind="comfort" data-dir="-1" aria-label="Comfort down">−</button>
              <span class="lbl" id="lbl-comfort"></span>
              <button class="pm" data-kind="comfort" data-dir="1" aria-label="Comfort up">+</button>
            </div>
            <div class="big" id="cur"></div>
            <div class="sub" id="sub"></div>
            <div class="setrow eco" id="row-eco">
              <button class="pm" data-kind="eco" data-dir="-1" aria-label="Eco down">−</button>
              <span class="lbl" id="lbl-eco"></span>
              <button class="pm" data-kind="eco" data-dir="1" aria-label="Eco up">+</button>
            </div>
          </div>
        </div>
        <div class="foot">
          <button class="eco-btn" id="ecobtn">${icon("leaf")}<span id="ecobtn-txt">Force Eco</span></button>
          <div class="valve" id="valve">
            <div class="row"><span>Valve opening</span><b id="valve-txt">–</b></div>
            <div class="bar"><div id="valve-bar"></div></div>
          </div>
          <div class="heat-chip" id="heatchip">${icon("fire")} Heating</div>
        </div>
        <div class="hint hidden" id="hint"></div>
        <div class="warn hidden" id="warn"></div>
      </ha-card>`;

    const $ = (id) => this.shadowRoot.getElementById(id);
    this._el = {
      name: $("name"), pill: $("pill"), dial: $("dial"), svg: $("svg"), cur: $("cur"), sub: $("sub"),
      warn: $("warn"), ecobtn: $("ecobtn"), ecobtnTxt: $("ecobtn-txt"), valve: $("valve"),
      valveTxt: $("valve-txt"), valveBar: $("valve-bar"), heatchip: $("heatchip"), hint: $("hint"),
      head: this.shadowRoot.querySelector(".head"), foot: this.shadowRoot.querySelector(".foot"),
      fill: { comfort: $("fill-comfort"), eco: $("fill-eco") },
      handle: { comfort: $("handle-comfort"), eco: $("handle-eco") },
      lbl: { comfort: $("lbl-comfort"), eco: $("lbl-eco") },
      row: { comfort: $("row-comfort"), eco: $("row-eco") },
    };

    // Drag on the rings
    const svg = this._el.svg;
    svg.addEventListener("pointerdown", (e) => this._onDown(e));
    svg.addEventListener("pointermove", (e) => this._onMove(e));
    svg.addEventListener("pointerup", (e) => this._onUp(e));
    svg.addEventListener("pointercancel", (e) => this._onUp(e));
    // Only the svg's own capture counts: a pointer may start with implicit capture on the hit path,
    // which bubbles a lostpointercapture when the capture moves to the svg
    svg.addEventListener("lostpointercapture", (e) => { if (e.target === svg) this._onUp(e); });
    // Touch uses touch events where available (like HA's own slider): Safari/iOS cancels touch
    // pointers too eagerly. preventDefault on the ring blocks scrolling only while dragging it.
    this._touchEvents = "ontouchstart" in window;
    svg.addEventListener("touchstart", (e) => this._onTouchStart(e), { passive: false });
    svg.addEventListener("touchmove", (e) => this._onTouchMove(e), { passive: false });
    svg.addEventListener("touchend", (e) => this._onTouchEnd(e));
    svg.addEventListener("touchcancel", (e) => this._onTouchEnd(e));

    // Keyboard on handles
    for (const kind of ["comfort", "eco"]) {
      this._el.handle[kind].addEventListener("keydown", (e) => {
        const dir = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[e.key];
        if (!dir) return;
        e.preventDefault();
        this._stepBy(kind, dir);
      });
    }

    // +/- buttons
    this.shadowRoot.querySelectorAll("button.pm").forEach((b) =>
      b.addEventListener("click", (e) => {
        e.stopPropagation();
        this._stepBy(b.dataset.kind, Number(b.dataset.dir));
      })
    );

    this._el.ecobtn.addEventListener("click", () => {
      if (!this._config.force_eco) return;
      const id = this._config.force_eco;
      this._hass
        .callService(id.split(".")[0], "toggle", { entity_id: id })
        .catch((err) => this._showWarn(`Could not toggle Force Eco: ${err.message || err}`));
    });

    // Size classes from the dial width (same idea as HA's thermostat)
    if (window.ResizeObserver) {
      new ResizeObserver((entries) => {
        const w = entries[0].contentRect.width;
        this._el.dial.classList.toggle("sm", w >= SIZE_XS && w < SIZE_SM);
        this._el.dial.classList.toggle("xs", w < SIZE_XS);
      }).observe(this._el.dial);
    }

    this._built = true;
  }

  // ---------- interaction ----------
  _kindFromEvent(e) {
    const t = e.target.closest("[data-kind]");
    if (t) return t.dataset.kind;
    return null;
  }

  _svgPoint(clientX, clientY) {
    const r = this._el.svg.getBoundingClientRect();
    return [((clientX - r.left) / r.width) * 320, ((clientY - r.top) / r.height) * 320];
  }

  _fracFromPoint(kind, x, y) {
    let deg = (Math.atan2(y - CY, x - CX) * 180) / Math.PI;
    if (deg < 0) deg += 360;
    const a = ARCS[kind];
    if (kind === "comfort") {
      if (deg < 180) return deg < 90 ? 1 : 0; // pointer below centre: clamp to nearest end
      return (deg - a.start) / (a.end - a.start);
    }
    if (deg > 180) return deg > 270 ? 1 : 0;
    return (a.start - deg) / (a.start - a.end);
  }

  // Touch areas overlap near the ring ends: pick the ring by position, not by hit element
  _kindAt(clientX, clientY) {
    const [, y] = this._svgPoint(clientX, clientY);
    const kind = y < CY ? "comfort" : "eco";
    return this._st(this._config[kind]) ? kind : null;
  }

  // Mouse and pen (and touch in browsers without touch events)
  _onDown(e) {
    if (e.pointerType === "touch" && this._touchEvents) return; // handled by the touch events
    if (this._drag || !this._kindFromEvent(e)) return;
    const kind = this._kindAt(e.clientX, e.clientY);
    if (!kind) return;
    e.preventDefault();
    try {
      this._el.svg.setPointerCapture(e.pointerId);
    } catch (err) {
      return; // pointer already gone
    }
    this._startDrag(kind, e.pointerId, e.clientX, e.clientY);
  }

  _onTouchStart(e) {
    if (this._drag || !this._kindFromEvent(e)) return;
    const t = e.changedTouches[0];
    const kind = t && this._kindAt(t.clientX, t.clientY);
    if (!kind) return;
    e.preventDefault(); // no scrolling and no emulated mouse events for this touch
    this._startDrag(kind, `t${t.identifier}`, t.clientX, t.clientY);
  }

  _touchOfDrag(list) {
    if (!this._drag) return null;
    for (let i = 0; i < list.length; i++) if (`t${list[i].identifier}` === this._drag.id) return list[i];
    return null;
  }

  _onTouchMove(e) {
    const t = this._touchOfDrag(e.changedTouches);
    if (!t) return;
    e.preventDefault();
    this._dragTo(t.clientX, t.clientY);
  }

  _onTouchEnd(e) {
    if (this._touchOfDrag(e.changedTouches)) this._endDrag();
  }

  _startDrag(kind, id, clientX, clientY) {
    this._drag = { kind, id, start: this._value(kind) };
    this._el.dial.classList.add("dragging");
    this._dragTo(clientX, clientY);
  }

  _onMove(e) {
    if (!this._drag || e.pointerId !== this._drag.id) return;
    this._dragTo(e.clientX, e.clientY);
  }

  _dragTo(clientX, clientY) {
    const { kind } = this._drag;
    const [x, y] = this._svgPoint(clientX, clientY);
    const { min, max } = this._range(kind);
    const f = Math.max(0, Math.min(1, this._fracFromPoint(kind, x, y)));
    const v = this._snap(kind, min + f * (max - min));
    this._pending[kind] = { value: v, until: Date.now() + 60000 };
    this._update();
  }

  _onUp(e) {
    if (!this._drag || e.pointerId !== this._drag.id) return;
    this._endDrag();
  }

  _endDrag() {
    const { kind, start } = this._drag;
    this._drag = null;
    this._el.dial.classList.remove("dragging");
    const p = this._pending[kind];
    if (p && p.value !== start) this._commit(kind, p.value);
    else delete this._pending[kind];
    this._update();
  }

  _stepBy(kind, dir) {
    const cur = this._value(kind);
    if (cur === null) return;
    const { step } = this._range(kind);
    const v = this._snap(kind, cur + dir * step);
    this._pending[kind] = { value: v, until: Date.now() + 60000 };
    this._update();
    this._stepTimer = this._stepTimer || {};
    clearTimeout(this._stepTimer[kind]);
    // Collect quick +/- taps into one service call
    this._stepTimer[kind] = setTimeout(() => {
      // Pending is dropped when HA already has this value (e.g. + at max, or + then -)
      const p = this._pending[kind];
      if (p) this._commit(kind, p.value);
    }, 700);
  }

  _commit(kind, value) {
    this._pending[kind] = { value, until: Date.now() + 8000 };
    if (isDemo(this._config[kind])) return; // sample entity: show the change, send nothing
    this._hass
      .callService(this._config[kind].split(".")[0], "set_value", { entity_id: this._config[kind], value })
      .catch((err) => {
        delete this._pending[kind];
        this._showWarn(`Could not set ${kind === "comfort" ? "comfort" : "eco"}: ${err.message || err}`);
        this._update();
      });
  }

  _showWarn(msg) {
    this._el.warn.textContent = msg;
    this._el.warn.classList.remove("hidden");
    clearTimeout(this._warnTimer);
    this._warnTimer = setTimeout(() => this._el.warn.classList.add("hidden"), 6000);
  }

  // ---------- render ----------
  // Write innerHTML only when it changed (compares with the last string written, not the parsed DOM)
  _html(node, html) {
    if (node._html === html) return;
    node.innerHTML = html;
    node._html = html;
  }

  _update() {
    if (!this._built || !this._hass || !this._config) return;
    const c = this._config;
    const el = this._el;
    const unit = this._unit();
    // Missing entities: the dial runs on sample values, with a hint what is still to select
    const incomplete = this._missing.length > 0;
    el.hint.classList.toggle("hidden", !incomplete);
    if (incomplete) {
      const n = { climate: "thermostat", comfort: "comfort helper", eco: "eco helper" };
      el.hint.textContent = `Sample values. Please select: ${this._missing.map((k) => n[k]).join(", ")}`;
    }
    const climate = this._st(c.climate);
    el.name.textContent = c.name || (climate && climate.attributes.friendly_name) || "Thermostat";

    // Drop pending values once HA reports them, or once they expired
    for (const kind of ["comfort", "eco"]) {
      const p = this._pending[kind];
      if (!p || (this._drag && this._drag.kind === kind)) continue;
      const s = this._st(c[kind]);
      if ((s && parseFloat(s.state) === p.value) || Date.now() >= p.until) delete this._pending[kind];
    }

    const comfort = this._value("comfort");
    const eco = this._value("eco");
    const comfortState = this._st(c.comfort);
    const ecoState = this._st(c.eco);
    const realComfort = comfortState ? parseFloat(comfortState.state) : NaN;
    const realEco = ecoState ? parseFloat(ecoState.state) : NaN;
    const target = climate ? climate.attributes.temperature : undefined;
    const unavailable = !climate || ["unavailable", "unknown"].includes(climate.state);
    const off = unavailable || climate.state === "off";

    // Compare TRV target with the helpers, with a tolerance of half the thermostat step
    // (TRV and helper may round differently)
    const tStep = num(climate && climate.attributes.target_temp_step, this._isF() ? 1 : 0.5);
    const near = (a, b) => Math.abs(a - b) < tStep / 2;
    const t = num(target, NaN);
    let mode = "other";
    if (off) mode = "off";
    else if (near(t, realEco) && !near(realEco, realComfort)) mode = "eco";
    else if (near(t, realComfort)) mode = "comfort";
    const pill = {
      eco: [`${icon("leaf")}Eco active`, "var(--c-eco)"],
      comfort: [`${icon("weather-sunny")}Comfort active`, "var(--c-comfort)"],
      off: [unavailable ? "unavailable" : "Off", "var(--secondary-text-color)"],
      other: [target != null ? `Target ${fmt(target)} ${unit}` : "–", "var(--secondary-text-color)"],
    }[mode];
    this._html(el.pill, pill[0]);
    el.pill.style.setProperty("--accent", pill[1]);

    // Rings
    for (const kind of ["comfort", "eco"]) {
      const v = kind === "comfort" ? comfort : eco;
      const f = this._frac(kind, v);
      el.fill[kind].setAttribute("d", arcPath(kind, f));
      const [hx, hy] = handlePos(kind, f);
      el.handle[kind].setAttribute("transform", `translate(${hx} ${hy})`);
      const { min, max } = this._range(kind);
      el.handle[kind].setAttribute("aria-valuemin", min);
      el.handle[kind].setAttribute("aria-valuemax", max);
      const label = kind === "comfort" ? "Comfort" : "Eco";
      if (v === null) {
        el.handle[kind].removeAttribute("aria-valuenow");
        el.handle[kind].removeAttribute("aria-valuetext");
      } else {
        el.handle[kind].setAttribute("aria-valuenow", v);
        el.handle[kind].setAttribute("aria-valuetext", `${label} ${fmt(v)} ${unit}`);
      }
      const active = mode === kind || (mode !== "eco" && mode !== "comfort");
      const dragging = this._drag && this._drag.kind === kind;
      el.fill[kind].classList.toggle("inactive", !active && !dragging);
      el.handle[kind].classList.toggle("inactive", !active && !dragging);
      el.row[kind].classList.toggle("inactive", !active && !dragging);
      const lbl = `${icon(kind === "comfort" ? "weather-sunny" : "leaf")}<span class="lbl-name">${label} </span>${fmt(v)} °`;
      this._html(el.lbl[kind], lbl);
    }

    // Centre
    const cur = climate ? climate.attributes.current_temperature : null;
    this._html(el.cur, `${fmt(cur)}<span class="unit">${unit}</span>`);
    const heating = !!climate && ["heating", "preheating"].includes(climate.attributes.hvac_action);
    this._html(
      el.sub,
      unavailable
        ? "Thermostat unavailable"
        : `Target <b>${fmt(target)} ${unit}</b> · ${heating ? `<span class="flame">${icon("fire")} heating</span>` : "idle"}`
    );

    // Force eco button
    const fe = this._st(c.force_eco);
    el.ecobtn.classList.toggle("hidden", !fe);
    if (fe) {
      el.ecobtn.classList.toggle("on", fe.state === "on");
      el.ecobtnTxt.textContent = fe.state === "on" ? "Eco Forced" : "Force Eco";
      el.ecobtn.setAttribute("aria-pressed", fe.state === "on");
    }

    // Valve (read-only, written by AHC valve positioning)
    const vs = this._st(c.valve);
    el.valve.classList.toggle("hidden", !vs);
    // Without a valve entity: show only "Heating" while heating, otherwise nothing
    el.heatchip.classList.toggle("hidden", !!vs || !heating);
    if (vs) {
      const vp = parseFloat(vs.state);
      const ok = !Number.isNaN(vp);
      el.valveTxt.textContent = ok ? `${Math.round(vp)} %` : "–";
      el.valveBar.style.width = ok ? `${Math.max(0, Math.min(100, vp))}%` : "0";
    }
  }
}

// Guard: the file may be loaded twice (e.g. HACS resource plus a manual one)
if (!customElements.get("ahc-dual-thermostat-card")) {
  customElements.define("ahc-dual-thermostat-card", AhcDualThermostatCard);
  window.customCards = window.customCards || [];
  window.customCards.push({
    type: "ahc-dual-thermostat-card",
    name: "AHC Dual Thermostat",
    // The card picker searches type, name and description only, so the search terms live here
    description:
      "Thermostat card with two half-circle sliders: comfort (top) and eco (bottom) temperature. " +
      "For the Advanced Heating Control (AHC) blueprint. Heating, climate, radiator, TRV, valve, Force Eco.",
    preview: true,
  });
  console.info(`%c AHC-DUAL-THERMOSTAT %c ${VERSION} `, "background:#ff8100;color:#fff", "background:#4caf50;color:#fff");
}
