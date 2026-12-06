// laptop-dashboard-card: every view of the laptop and phone dashboards, one
// card per panel view (`page: home`, `heating`, ...). Every view's `house:` is
// dashboards/house.yaml, the entities all pages share, so a page can show a
// summary of any other.
//
// `layout: phone` (dashboards/phone.yaml) drops the sidebar: Home follows the
// phone design (heating with today's bar, lights, rooms, a list of the other
// pages) and every other page is the laptop's in one column, with a back link.
//
// One card instead of stock cards for the same reason as the tablet panel: one
// layout and one look across seven pages, with charts drawn from HA's history
// and long-term statistics (read with the logged-in user's own connection, so
// no extra token). Every entity comes from the config, under keys ending in
// `_entity`, which `ha.py deploy --dry-run` checks exist.
//
// Controls call the same helpers as the other dashboards:
//   heating −/+     input_number.set_value on the manual target (a hold until
//                   the next block); taps gathered for 1.2 s, sent once
//   Boost / Back to schedule   timer.start|cancel, the heating_resume script
//   HA controls tado           toggles the controller's live switch
//   lights, switches           homeassistant.toggle; brightness light.turn_on
//   vacuum                     vacuum.start / vacuum.return_to_base
//   unit rate                  input_number.set_value (packages/energy.yaml)
//   purifier                   script.bedroom_purifier_run with `minutes`
//                              (0 = no timer), script.bedroom_purifier_stop;
//                              "Auto at night" toggles the night automation
//
// The Steam Machine has no integration; its plug's power says when it's on.
// Its plug switch is left out on purpose: off would cut power mid-session.
//
// The Mesh page reads HA's Matter diagnostics for every Thread device (the same
// JSON as Download diagnostics), which only an admin login may fetch; anyone
// else gets a note instead. Neighbour tables there name devices by Thread
// address, matched against each device's own address.
//
// The page's own links navigate inside HA, keeping the query string, so
// /dashboard-laptop/home?kiosk stays in kiosk mode from page to page.

const FONTS = 'https://fonts.googleapis.com/css2?family=Schibsted+Grotesk:wght@400;500;600;700&display=swap';

const C = {
  ground: '#F3F5F6', card: '#FFFFFF', ink: '#15191C', muted: '#5B6670', line: '#E6E9EC',
  control: '#D5DADF', faint: '#EEF1F3', accent: '#0B6E78', accentDark: '#084F56', accentSoft: '#DDEBEC',
  heat: '#B4530F', water: '#2563B8', grey: '#9AA3AB', alertBg: '#FFF4EE', alertFg: '#9A3F0E',
  alertLine: '#F2C9B3', goodBg: '#E2F2E6', goodFg: '#1D5E2E',
};
// The boiler-on shading in the heating chart.
const BAND = `${C.heat}26`;
const ROOM_COLOURS = ['#B4530F', '#2563B8', '#0B6E78', '#8A6FB5', '#C0882B', '#5B8C3A'];

const PAGES = [['home', 'Home'], ['heating', 'Heating'], ['cat', 'Cat'], ['energy', 'Energy'],
  ['appliances', 'Appliances'], ['network', 'Network'], ['mesh', 'Mesh'], ['lights', 'Lights']];
const PAGE_ICONS = { home: 'mdi:home', heating: 'mdi:radiator', cat: 'mdi:cat', energy: 'mdi:lightning-bolt',
  appliances: 'mdi:washing-machine', network: 'mdi:lan', mesh: 'mdi:hub-outline', lights: 'mdi:lightbulb-group' };

const BOOST_TARGET = 25;
const STEP_DELAY_MS = 1200;
const HISTORY_TTL = 5 * 60000;
const STATS_TTL = 30 * 60000;
const ROUTER_GRACE_MS = 5 * 60000;
// Router data rates to Mbit/s, by the sensor's unit.
const RATE_TO_MBIT = { 'bit/s': 1e-6, 'kbit/s': 1e-3, 'Mbit/s': 1, 'B/s': 8e-6, 'kB/s': 8e-3, 'KiB/s': 8192e-6, 'MB/s': 8, 'MiB/s': 8.388608 };
// Thread link quality (LQI 0-3) as a word and a colour.
const LINK = [['None', '#9AA3AB'], ['Poor', '#B4530F'], ['Fair', '#C0882B'], ['Good', '#2E7D4F']];
const ROLES = { 2: 'Battery sensor', 3: 'Powered device', 4: 'Can relay', 5: 'Relay', 6: 'Leader' };
const DAYS = 31;
const BOILER_HISTORY_DAYS = 10;
const MONTHS = 11;
const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const icon = (name) => `<ha-icon icon="${esc(name)}" aria-hidden="true"></ha-icon>`;

const num = (value) => {
  const n = parseFloat(value);
  return Number.isFinite(n) ? n : null;
};

const hhmm = (date) => date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const deg = (value) => (num(value) === null ? '—' : `${num(value).toFixed(1)}°`);
const kwh = (value) => (value >= 10 ? value.toFixed(1) : value.toFixed(2).replace(/0$/, ''));
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const startOfDay = (date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());
const dayKey = (date) => `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
const monthKey = (date) => `${date.getFullYear()}-${date.getMonth()}`;

function ago(iso) {
  const minutes = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (!Number.isFinite(minutes)) return '';
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 48 * 60) return `${Math.round(minutes / 60)} h ago`;
  return `${Math.round(minutes / 1440)} days ago`;
}

// "11:33" today, "Thu 15 Oct 15:11" before.
function when(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  if (dayKey(date) === dayKey(new Date())) return hhmm(date);
  return `${date.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })} ${hhmm(date)}`;
}

// "08:00:00" → minutes since midnight; "24:00:00" is the end of the day.
const minutesOf = (text) => {
  const [h, m, s] = String(text).split(':').map(Number);
  return h * 60 + (m || 0) + (s || 0) / 60;
};

class LaptopDashboardCard extends HTMLElement {
  setConfig(raw) {
    // Page-level keys (page, layout) win over the shared house config.
    const config = { ...(raw.house || {}), ...raw };
    delete config.house;
    if (!config.page || !PAGES.some(([key]) => key === config.page)) {
      throw new Error(`laptop-dashboard-card needs page: one of ${PAGES.map(([key]) => key).join(', ')}`);
    }
    this._config = config;
    this._pending = null; // a heating target being stepped, not yet sent
    this._schedule = null; // the week from schedule.get_schedule
    this._scheduleRetry = 0;
    this._data = {}; // fetched history and statistics, by name
    this._lastKey = '';
    if (!this.shadowRoot) {
      this.attachShadow({ mode: 'open' });
      this.shadowRoot.addEventListener('click', (event) => this._onClick(event));
      this.shadowRoot.addEventListener('change', (event) => this._onChange(event));
      // A redraw while typing would throw the text away; catch up on leaving.
      this.shadowRoot.addEventListener('focusout', () => setTimeout(() => this._render(), 0));
    }
  }

  set hass(hass) {
    this._hass = hass;
    // HA hands every card a new hass object on any state change in the whole
    // house; redraw only when something this dashboard shows has changed.
    const key = this._watched().map((id) => {
      const s = hass.states[id];
      return s ? `${s.state}|${s.last_updated}` : '-';
    }).join(';');
    if (key !== this._lastKey) {
      this._lastKey = key;
      this._render();
    }
    this._load();
  }

  connectedCallback() {
    loadFonts();
    // Clocks, "x min ago" texts and the schedule marker move on their own;
    // charts refresh when their data is older than its TTL.
    this._tick = setInterval(() => { this._render(); this._load(); }, 60000);
  }

  disconnectedCallback() {
    clearInterval(this._tick);
  }

  getCardSize() {
    return 30;
  }

  _watched() {
    const ids = [];
    const walk = (node) => {
      if (Array.isArray(node)) node.forEach(walk);
      else if (node && typeof node === 'object') {
        for (const [key, value] of Object.entries(node)) {
          if ((key === 'entity' || key.endsWith('_entity')) && typeof value === 'string') ids.push(value);
          else walk(value);
        }
      }
    };
    walk(this._config);
    return ids;
  }

  _state(id) {
    return id ? this._hass.states[id] : undefined;
  }

  _value(id) {
    const s = this._state(id);
    return s && !['unavailable', 'unknown'].includes(s.state) ? s.state : null;
  }

  // ───────────────────────────── data ─────────────────────────────

  // What the current page draws, as named history and statistics requests.
  _requests() {
    const c = this._config;
    const h = c.heating || {};
    const page = c.page;
    const machines = c.appliances?.machines || [];
    const devices = c.energy?.devices || [];
    const r = [];
    if (page === 'home') {
      r.push({ name: 'rooms24', kind: 'history', hours: 24,
        ids: [...(c.rooms || []).map((room) => room.temperature_entity), h.target_entity] });
      r.push({ name: 'month', kind: 'stats', period: 'month', months: 1, types: ['change'],
        ids: devices.map((d) => d.energy_entity) });
    }
    if (page === 'heating') {
      r.push({ name: 'heat24', kind: 'history', hours: 24,
        ids: [h.target_entity, h.reference_entity, h.setpoint_entity, h.tado_setpoint_entity] });
      // When tado called for heat, from the thermostat's own history: HA keeps
      // about 10 days of it, from before the boiler sensors existed.
      r.push({ name: 'boilerRuns', kind: 'runs', hours: BOILER_HISTORY_DAYS * 24, ids: [h.climate_entity] });
      r.push({ name: 'boilerDays', kind: 'stats', period: 'day', days: DAYS, types: ['max'], ids: [h.boiler_today_entity] });
    }
    if (page === 'cat') {
      const cat = c.cat || {};
      r.push({ name: 'fountain48', kind: 'history', hours: 48, ids: [cat.fountain_today_entity] });
      r.push({ name: 'catDays', kind: 'stats', period: 'day', days: DAYS, types: ['change', 'max'],
        ids: [cat.fountain_today_entity, cat.sessions_today_entity, cat.litter_visits_entity] });
    }
    if (page === 'energy' || page === 'appliances') {
      const ids = [...new Set([...devices, ...machines].map((d) => d.energy_entity))];
      r.push({ name: 'energyDays', kind: 'stats', period: 'day', days: DAYS, types: ['change'], ids });
      r.push({ name: 'energyMonths', kind: 'stats', period: 'month', months: MONTHS, types: ['change'],
        ids: [...ids, ...machines.map((m) => m.cycles_entity)] });
    }
    if (page === 'appliances' && c.steam?.power_entity) {
      r.push({ name: 'steam7', kind: 'short', days: 7, ids: [c.steam.power_entity] });
    }
    if (page === 'network') {
      const n = c.network || {};
      r.push({ name: 'dns24', kind: 'history', hours: 24, ids: [n.queries_entity, n.blocked_entity] });
      const net = n.internet || {};
      r.push({ name: 'traffic24', kind: 'short', hours: 24, ids: [net.download_entity, net.upload_entity] });
      r.push({ name: 'wan7', kind: 'states', hours: 7 * 24, ids: [net.status_entity] });
    }
    if (page === 'mesh') {
      r.push({ name: 'mesh', kind: 'mesh', ids: ['matter'] });
      r.push({ name: 'mesh7', kind: 'states', hours: 7 * 24, ids: this._meshDevices().map((d) => d.entity) });
    }
    return r.map((req) => ({ ...req, ids: req.ids.filter(Boolean) })).filter((req) => req.ids.length);
  }

  _load() {
    if (!this._hass) return;
    if (['heating', 'home'].includes(this._config.page) && !this._schedule && Date.now() > this._scheduleRetry) {
      this._loadSchedule();
    }
    for (const req of this._requests()) {
      const have = this._data[req.name];
      const ttl = req.kind === 'stats' ? STATS_TTL : HISTORY_TTL;
      if (have && (have.loading || Date.now() - have.at < ttl)) continue;
      this._data[req.name] = { ...have, loading: true, at: Date.now() };
      this._fetch(req).then(
        (value) => { this._data[req.name] = { value, at: Date.now() }; },
        (err) => {
          console.warn(`laptop-dashboard-card: could not load ${req.name}`, err);
          this._data[req.name] = { ...this._data[req.name], loading: false, failed: true, at: Date.now() };
        },
      ).then(() => this._render());
    }
  }

  async _fetch(req) {
    const now = new Date();
    if (req.kind === 'history' || req.kind === 'states') {
      const start = new Date(now.getTime() - req.hours * 3600000);
      const result = await this._hass.callWS({
        type: 'history/history_during_period', start_time: start.toISOString(), end_time: now.toISOString(),
        entity_ids: req.ids, minimal_response: true, no_attributes: true, significant_changes_only: false,
      });
      // { id: [[ms, number|null], ...] }, or the raw state strings for 'states'
      const out = {};
      for (const id of req.ids) {
        out[id] = (result[id] || []).map((p) => [(p.lu ?? p.lc) * 1000, req.kind === 'states' ? p.s : num(p.s)]);
      }
      return { from: start.getTime(), to: now.getTime(), series: out };
    }
    if (req.kind === 'runs') {
      // [[start, end], ...] while hvac_action was 'heating'. Needs the
      // attributes, unlike 'history'; a thermostat changes a few hundred times a week.
      const start = new Date(now.getTime() - req.hours * 3600000);
      const result = await this._hass.callWS({
        type: 'history/history_during_period', start_time: start.toISOString(), end_time: now.toISOString(),
        entity_ids: req.ids, minimal_response: false, no_attributes: false, significant_changes_only: false,
      });
      const points = result[req.ids[0]] || [];
      const runs = [];
      let since = null;
      for (const p of points) {
        const t = (p.lu ?? p.lc) * 1000;
        const on = p.a?.hvac_action === 'heating';
        if (on && since === null) since = t;
        if (!on && since !== null) { runs.push([since, t]); since = null; }
      }
      if (since !== null) runs.push([since, now.getTime()]);
      // Covered from the first point: the state at start_time, or later if
      // the recorder has already purged that far back.
      const from = points.length ? Math.max(start.getTime(), (points[0].lu ?? points[0].lc) * 1000) : now.getTime();
      return { from, to: now.getTime(), runs };
    }
    if (req.kind === 'mesh') {
      const nodes = await Promise.all(this._meshDevices().map(async (d) => {
        try {
          const diag = await this._hass.callApi('GET', `diagnostics/config_entry/${d.entry}/device/${d.id}`);
          return { ...d, node: diag?.data?.node || null };
        } catch (err) {
          return { ...d, node: null, denied: [401, 403].includes(err?.status_code ?? err?.status) };
        }
      }));
      return { nodes };
    }
    if (req.kind === 'short') {
      // 5-minute means, which HA keeps for about 10 days: light enough to
      // fetch a week of, unlike the raw history of a plug reporting every few seconds.
      const from = req.hours
        ? new Date(now.getTime() - req.hours * 3600000)
        : new Date(startOfDay(now).getFullYear(), now.getMonth(), now.getDate() - (req.days - 1));
      const result = await this._hass.callWS({
        type: 'recorder/statistics_during_period', start_time: from.toISOString(),
        statistic_ids: req.ids, period: '5minute', types: ['mean'],
      });
      const series = Object.fromEntries(req.ids.map((id) => [id, (result[id] || []).map((p) => [p.start, num(p.mean)])]));
      return { from: from.getTime(), to: now.getTime(), points: series[req.ids[0]], series };
    }
    const start = req.period === 'day'
      ? new Date(startOfDay(now).getTime() - (req.days - 1) * 86400000)
      : new Date(now.getFullYear(), now.getMonth() - (req.months - 1), 1);
    const result = await this._hass.callWS({
      type: 'recorder/statistics_during_period', start_time: start.toISOString(),
      statistic_ids: req.ids, period: req.period, types: req.types,
    });
    // One slot per day or month, oldest first; a missing slot is 0.
    const slots = [];
    if (req.period === 'day') {
      for (let i = 0; i < req.days; i += 1) {
        const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
        slots.push({ key: dayKey(d), date: d });
      }
    } else {
      for (let i = 0; i < req.months; i += 1) {
        const d = new Date(start.getFullYear(), start.getMonth() + i, 1);
        slots.push({ key: monthKey(d), date: d });
      }
    }
    const keyOf = req.period === 'day' ? dayKey : monthKey;
    const out = {};
    for (const id of req.ids) {
      const byKey = {};
      for (const p of result[id] || []) byKey[keyOf(new Date(p.start))] = p;
      out[id] = Object.fromEntries(req.types.map((type) => [type,
        slots.map((s) => Math.max(num(byKey[s.key]?.[type]) ?? 0, 0))]));
      out[id].present = slots.map((s) => Boolean(byKey[s.key]));
    }
    return { dates: slots.map((s) => s.date), series: out };
  }

  async _loadSchedule() {
    const id = this._config.heating?.schedule_entity;
    if (!id || this._loadingSchedule) return;
    this._loadingSchedule = true;
    try {
      const result = await this._hass.callWS({
        type: 'call_service', domain: 'schedule', service: 'get_schedule',
        target: { entity_id: id }, return_response: true,
      });
      this._schedule = { week: result.response[id], at: Date.now() };
      this._render();
    } catch (err) {
      console.warn('laptop-dashboard-card: could not read the heating schedule', err);
      this._scheduleRetry = Date.now() + 300000;
    } finally {
      this._loadingSchedule = false;
    }
  }

  // ─────────────────────────── controls ───────────────────────────

  _onClick(event) {
    const el = event.target.closest('[data-action]');
    if (!el || el.disabled) return;
    const h = this._config.heating || {};
    const action = el.dataset.action;
    if (action === 'nav') {
      event.preventDefault();
      navigate(el.dataset.page);
    } else if (action === 'step') this._step(parseFloat(el.dataset.delta));
    else if (action === 'boost') {
      const active = this._state(h.boost_entity)?.state === 'active';
      this._hass.callService('timer', active ? 'cancel' : 'start', { entity_id: h.boost_entity });
    } else if (action === 'resume') {
      this._hass.callService('script', 'turn_on', { entity_id: h.resume_entity });
    } else if (action === 'toggle') {
      this._hass.callService('homeassistant', 'toggle', { entity_id: el.dataset.entity });
    } else if (action === 'all-off') {
      const on = (this._config.lights || []).map((l) => l.entity).filter((id) => this._state(id)?.state === 'on');
      if (on.length) this._hass.callService('homeassistant', 'turn_off', { entity_id: on });
    } else if (action === 'vacuum') {
      this._hass.callService('vacuum', el.dataset.service, { entity_id: el.dataset.entity });
    } else if (action === 'purifier') {
      // The script's name is its service; `minutes` reaches it as a variable.
      const script = this._config.purifier.run_entity.split('.')[1];
      this._hass.callService('script', script, { minutes: Number(el.dataset.minutes) });
    } else if (action === 'purifier-stop') {
      this._hass.callService('script', 'turn_on', { entity_id: this._config.purifier.stop_entity });
    } else if (action === 'purifier-filter') {
      // eslint-disable-next-line no-alert -- a reset can't be undone
      if (window.confirm('New filter fitted? Its hours start again from 0.')) {
        this._hass.callService('script', 'turn_on', { entity_id: this._config.purifier.filter_reset_entity });
      }
    }
  }

  _onChange(event) {
    const el = event.target;
    if (el.dataset.change === 'rate') {
      const value = num(el.value);
      if (value !== null) {
        this._hass.callService('input_number', 'set_value', { entity_id: this._config.energy.rate_entity, value });
      }
    } else if (el.dataset.change === 'brightness') {
      this._hass.callService('light', 'turn_on', { entity_id: el.dataset.entity, brightness_pct: Number(el.value) });
    }
  }

  _step(delta) {
    const h = this._config.heating;
    const input = this._state(h.manual_entity);
    if (!input) return;
    const min = num(input.attributes.min) ?? 14;
    const max = num(input.attributes.max) ?? 24;
    const from = this._pending ?? num(this._value(h.target_entity)) ?? num(input.state);
    if (from === null) return;
    this._pending = Math.min(max, Math.max(min, Math.round((from + delta) * 2) / 2));
    this._render();
    clearTimeout(this._stepTimer);
    this._stepTimer = setTimeout(async () => {
      const value = this._pending;
      try {
        await this._hass.callService('input_number', 'set_value', { entity_id: h.manual_entity, value });
      } finally {
        // Keep showing it until the target sensor catches up.
        setTimeout(() => { this._pending = null; this._render(); }, 4000);
      }
    }, STEP_DELAY_MS);
  }

  // ─────────────────────────── layout ────────────────────────────

  _render() {
    if (!this._hass || !this._config) return;
    if (this.shadowRoot.activeElement?.matches('input')) return;
    if (this._schedule && Date.now() - this._schedule.at > 3600000) {
      this._schedule = null; // the schedule only changes on a deploy; reread hourly
    }
    const page = this._config.page;
    const phone = this._config.layout === 'phone';
    const [title, lede, aside, body] = phone && page === 'home' ? this._phoneHome() : this[`_${page}`]();
    const nav = phone ? '' : `<nav aria-label="Views">
          <div class="brand">Home Assistant</div>
          ${PAGES.map(([key, name]) => `<a href="${esc(pageUrl(key))}" data-action="nav" data-page="${key}"
            class="${key === page ? 'here' : ''}" ${key === page ? 'aria-current="page"' : ''}>${icon(PAGE_ICONS[key])}<span>${name}</span></a>`).join('')}
        </nav>`;
    const back = phone && page !== 'home'
      ? `<a class="back" href="${esc(pageUrl('home'))}" data-action="nav" data-page="home">‹ Home</a>` : '';
    this.shadowRoot.innerHTML = `<style>${STYLES}</style>
      <div class="page ${phone ? 'phone' : ''}"><div class="wrap">
        ${nav}
        <main>
          <header class="head">
            <div class="titles">${back}<h1>${esc(title)}</h1><div class="lede">${lede}</div></div>
            ${aside || ''}
          </header>
          ${body}
        </main>
      </div></div>`;
  }

  _link(page, text) {
    return `<a class="more" href="${esc(pageUrl(page))}" data-action="nav" data-page="${page}">${esc(text)} ›</a>`;
  }

  _chartState(name) {
    const d = this._data[name];
    if (d?.value) return null;
    return `<div class="chart-empty">${d?.failed ? 'Couldn’t load the history.' : 'Loading…'}</div>`;
  }

  // ─────────────────────────── heating ───────────────────────────

  _heatingState() {
    const h = this._config.heating;
    const boost = this._state(h.boost_entity);
    const boosting = boost?.state === 'active';
    const nowTs = Date.now() / 1000 + 1;
    const holdTs = num(this._state(h.hold_entity)?.attributes.timestamp) ?? 0;
    const pauseTs = num(this._state(h.pause_entity)?.attributes.timestamp) ?? 0;
    const schedule = this._state(h.schedule_entity);
    const setback = num(this._value(h.setback_entity));
    const desired = num(this._value(h.target_entity));
    const nextEvent = schedule?.attributes.next_event ? hhmm(new Date(schedule.attributes.next_event)) : null;
    let mode;
    if (this._pending !== null) mode = 'Setting…';
    else if (boosting) mode = `Boost until ${hhmm(new Date(boost.attributes.finishes_at))}`;
    else if (pauseTs > nowTs) mode = `Paused by tado until ${hhmm(new Date(pauseTs * 1000))}`;
    else if (holdTs > nowTs) mode = `Held until ${hhmm(new Date(holdTs * 1000))}`;
    else mode = `${schedule?.state === 'on' ? 'Schedule' : 'Setback'}${nextEvent ? ` until ${nextEvent}` : ''}`;
    // What follows: the block at the time the hold, pause or block ends.
    const endTs = pauseTs > nowTs ? pauseTs : holdTs > nowTs ? holdTs
      : schedule?.attributes.next_event ? new Date(schedule.attributes.next_event).getTime() / 1000 : null;
    const week = this._schedule?.week;
    if (this._pending === null && !boosting && endTs && week) {
      const end = new Date(endTs * 1000);
      const at = end.getHours() * 60 + end.getMinutes();
      const next = dayParts(week[WEEKDAYS[end.getDay()]] || [], setback).find((p) => at >= p.from && at < p.to);
      if (next?.target != null) mode += `, then ${next.target}°`;
    }
    const live = this._state(h.live_entity)?.state !== 'off';
    const action = this._state(h.climate_entity)?.attributes.hvac_action;
    return {
      boosting, mode, live, setback, desired,
      shown: this._pending ?? (boosting ? BOOST_TARGET : desired),
      scheduled: schedule?.state === 'on' ? num(schedule.attributes.target) : setback,
      overridden: holdTs > nowTs || pauseTs > nowTs,
      boiler: action === 'heating' ? 'heating' : action || '',
      ...this._boilerTime(),
    };
  }

  // Time on today and over 7 days. The thermostat's history, once the Heating
  // page has loaded it, also covers the days before the boiler sensors.
  _boilerTime() {
    const h = this._config.heating;
    const runs = this._data.boilerRuns?.value;
    if (!runs || runs.from > Date.now() - 7 * 86400000) {
      return { ranToday: hoursText(this._value(h.boiler_today_entity)), ranWeek: hoursText(this._value(h.boiler_week_entity)) };
    }
    const midnight = startOfDay(new Date()).getTime();
    return {
      ranToday: duration(onBetween(runs.runs, midnight, runs.to)),
      ranWeek: duration(onBetween(runs.runs, runs.to - 7 * 86400000, runs.to)),
    };
  }

  // −/+ are off during a boost: they step from the schedule's target, not the
  // 25 on show, and the hold they start would only apply once the boost ends.
  _heatControl(big, between = '') {
    const s = this._heatingState();
    const off = s.boosting ? 'disabled' : '';
    return `<div class="stepper ${big ? 'big' : ''}">
        <button class="round" data-action="step" data-delta="-0.5" aria-label="Lower target by half a degree" ${off}>−</button>
        <div class="target">
          <div class="target-value ${this._pending !== null ? 'pending' : ''}">${s.shown === null ? '—' : `${s.shown.toFixed(1)}°`}</div>
          <div class="muted">${esc(s.mode)}${s.live ? '' : ' · shadow mode'}</div>
        </div>
        <button class="round" data-action="step" data-delta="0.5" aria-label="Raise target by half a degree" ${off}>+</button>
      </div>
      ${between}
      <div class="pair">
        <button class="${s.boosting ? '' : 'primary'}" data-action="boost">${s.boosting ? 'Stop boost' : 'Boost 15 min'}</button>
        <button data-action="resume" ${s.overridden ? '' : 'disabled'}>Back to schedule</button>
      </div>`;
  }

  _heating() {
    const h = this._config.heating;
    const s = this._heatingState();
    const ref = this._state(h.reference_entity);
    const setpoint = this._state(h.setpoint_entity);
    const climate = this._state(h.climate_entity);
    const facts = [
      ['Bedroom', ref?.attributes.source ? `from the ${ref.attributes.source}` : '', deg(this._value(h.reference_entity))],
      ['tado reads', 'the thermostat’s own sensor', deg(climate?.attributes.current_temperature)],
      // Computed is what HA wants; tado set to is what it is at. They differ
      // in shadow mode and during a pause from the dial or app.
      ['Computed setpoint', setpoint?.attributes.reason || '', deg(this._value(h.setpoint_entity))],
      ['tado set to', 'its setpoint now', deg(this._value(h.tado_setpoint_entity))],
      ['Bias', 'tado minus bedroom, capped at ±3°', deg(this._value(h.bias_entity))],
      ['Boiler', `time on: ${s.ranToday || 'none'} today, ${s.ranWeek || 'none'} in 7 days`,
        s.boiler ? s.boiler[0].toUpperCase() + s.boiler.slice(1) : '—'],
      ['Setback', 'between blocks', deg(s.setback)],
    ];
    const aside = `<div class="switch-row boxed">
      <span>HA controls tado <span class="muted">${s.live ? '' : '(off: shadow mode)'}</span></span>
      ${switchButton(s.live, h.live_entity, 'HA controls tado')}</div>`;
    const body = `<div class="grid"><div class="grid full" style="--min: 360px">
      <section class="card" aria-label="Target">${this._heatControl(true)}${this._today(s.setback)}</section>
      <section class="card" aria-label="Now"><h2>Now</h2>
        ${facts.map(([label, note, value]) => `<div class="row"><span class="stack"><span>${esc(label)}</span>
          <span class="small muted">${esc(note)}</span></span><span class="value">${esc(value)}</span></div>`).join('')}
      </section></div>
      ${this._heatChart()}
      ${this._boilerDays()}
      ${this._week(s.setback)}
    </div>`;
    return ['Heating', esc(this._value(h.status_entity) || s.mode), aside, body];
  }

  _heatChart() {
    const h = this._config.heating;
    const series = [
      { id: h.setpoint_entity, name: 'Computed', colour: C.grey, step: true, width: 2 },
      { id: h.tado_setpoint_entity, name: 'tado set to', colour: C.ink, step: true, dash: true },
      { id: h.target_entity, name: 'Target', colour: C.water, step: true },
      { id: h.reference_entity, name: 'Bedroom', colour: C.heat },
    ];
    // Shaded where tado called for heat. Drawn once both have loaded; the
    // lines don't wait for it.
    const bands = this._data.boilerRuns?.value?.runs || [];
    const keys = [...series, { name: 'Boiler on', colour: BAND }];
    return figure('Last 24 hours', legend(keys), this._chartState('heat24')
      || lineChart(this._data.heat24.value, series, { unit: '°', bands,
        label: 'Heating target, bedroom and setpoint over the last 24 hours, shaded where the boiler was on' }));
  }

  // Hours on per day: from the thermostat's history for the days it fully
  // covers (the last ~10, and today), from the daily statistics before that.
  _boilerDays() {
    const title = 'Boiler on per day';
    const empty = this._chartState('boilerDays') || this._chartState('boilerRuns');
    if (empty) return figure(title, '', empty);
    const id = this._config.heating.boiler_today_entity;
    const { dates, series } = this._data.boilerDays.value;
    const runs = this._data.boilerRuns.value;
    const stats = series[id] || { max: [], present: [] };
    const values = dates.map((d, i) => {
      const start = d.getTime();
      if (start >= runs.from) return onBetween(runs.runs, start, start + 86400000) / 3600000;
      return stats.present[i] ? stats.max[i] : null;
    });
    const first = values.findIndex((v) => v !== null);
    if (first < 0) return figure(title, '', '<div class="chart-empty">Nothing recorded yet.</div>');
    const known = values.slice(first, -1).filter((v) => v !== null);
    const avg = known.length ? known.reduce((a, b) => a + b, 0) / known.length : null;
    const bars = values.map((v, i) => ({
      tip: `${dates[i].toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}: ${v === null ? 'no data'
        : (duration(v * 3600000) || 'off')}${i === values.length - 1 ? ' so far' : ''}`,
      parts: [{ v: (v ?? 0) * 60, colour: i === values.length - 1 ? `${C.heat}66` : C.heat }],
    }));
    const since = dates[first].toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
    const note = avg === null ? `From ${since}` : `From ${since} · ${duration(avg * 3600000) || 'under a minute'} a day on average`;
    return figure(title, `<span class="note">${esc(note)}</span>`, barChart(bars, dayLabels(dates), 180, false, minutesLabel));
  }

  // Today's blocks as a list, the current one marked.
  _today(setback) {
    const week = this._schedule?.week;
    if (!week) return '';
    const now = new Date();
    const m = now.getHours() * 60 + now.getMinutes();
    const parts = dayParts(week[WEEKDAYS[now.getDay()]] || [], setback);
    return `<h2 class="spaced">Today</h2>${parts.map((p) => {
      const here = m >= p.from && m < p.to;
      return `<div class="row ${here ? 'here' : ''}"><span>${clock(p.from)} – ${clock(p.to)}${here ? ' <span class="pill on">now</span>' : ''}</span>
        <span class="value">${p.target === null ? '—' : `${p.target.toFixed(1)}°`}${p.on ? '' : ' <span class="small muted">setback</span>'}</span></div>`;
    }).join('')}`;
  }

  _week(setback) {
    const week = this._schedule?.week;
    const today = WEEKDAYS[new Date().getDay()];
    const now = new Date();
    const marker = ((now.getHours() * 60 + now.getMinutes()) / 1440) * 100;
    const order = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
    const rows = week ? order.map((day) => {
      const parts = dayParts(week[day] || [], setback);
      const peak = Math.max(...parts.map((p) => p.target ?? 0));
      return `<div class="day ${day === today ? 'today' : ''}">
        <span class="day-name">${day[0].toUpperCase()}${day.slice(1, 3)}</span>
        <div class="week-bar">
          ${parts.map((p) => {
            const width = ((p.to - p.from) / 1440) * 100;
            const tone = !p.on ? '' : p.target === peak ? 'warm' : 'mild';
            return `<div class="block ${tone}" style="width:${width}%" title="${esc(`${clock(p.from)}–${clock(p.to)} ${p.target ?? '—'}°`)}">${width > 6 && p.target !== null ? `${p.target}°` : ''}</div>`;
          }).join('')}
          ${day === today ? `<div class="now" style="left:${marker}%"></div>` : ''}
        </div>
      </div>`;
    }).join('') : '<div class="chart-empty">Loading the schedule…</div>';
    return `<section class="card full" aria-label="Weekly schedule">
      <div class="title-row"><h2>Weekly schedule</h2><span class="note">Gaps run at the setback, ${esc(deg(setback))}. Set in packages/heating.yaml.</span></div>
      ${rows}
      <div class="hours"><span>00</span><span>06</span><span>12</span><span>18</span><span>24</span></div>
    </section>`;
  }

  // ───────────────────────────── home ─────────────────────────────

  _issues() {
    const c = this._config;
    const offline = (c.lights || []).filter((l) => this._state(l.entity)?.state === 'unavailable');
    const leaks = Object.values(this._hass.states)
      .filter((s) => s.attributes.device_class === 'moisture' && s.state === 'on')
      .map((s) => s.attributes.friendly_name || s.entity_id);
    const issues = [];
    if (leaks.length) issues.push(`<strong class="alert-text">Water leak: ${esc(leaks.join(', '))}</strong>`);
    const sensors = offlineSensors(this._hass);
    if (sensors.length) {
      issues.push(`<a class="alert-text" href="${esc(pageUrl('mesh'))}" data-action="nav" data-page="mesh"
        title="${esc(sensors.join(', '))}">${plural(sensors.length, 'sensor', 'sensors')} offline</a>`);
    }
    const internet = this._internetNow();
    if (internet?.problem) {
      issues.push(`<a class="alert-text" href="${esc(pageUrl('network'))}" data-action="nav" data-page="network">${esc(internet.problem.toLowerCase())}</a>`);
    }
    if (offline.length) {
      issues.push(`<a class="alert-text" href="${esc(pageUrl('lights'))}" data-action="nav" data-page="lights">${plural(offline.length, 'light', 'lights')} offline</a>`);
    }
    const purifier = this._state(c.purifier?.attention_entity);
    if (purifier?.state === 'on') {
      issues.push(`<strong class="alert-text">purifier: ${esc(String(purifier.attributes.detail || 'needs a look').trim().toLowerCase())}</strong>`);
    }
    // `attention` in house.yaml: any other binary sensor that's on when
    // something needs a look, with the reason in its `detail`.
    for (const a of c.attention || []) {
      const st = this._state(a.entity);
      if (st?.state === 'on') {
        issues.push(`<strong class="alert-text">${esc(a.name.toLowerCase())}: ${esc(String(st.attributes.detail || 'needs a look').trim().toLowerCase())}</strong>`);
      }
    }
    return issues.length ? `All fine, except ${issues.join(' and ')}` : 'All fine';
  }

  _home() {
    const c = this._config;
    const lede = this._issues();
    const now = new Date();
    const wx = this._state(c.weather_entity);
    const temp = wx ? num(wx.attributes.temperature) : null;
    const condition = wx ? wx.state.replace('partlycloudy', 'partly cloudy').replace(/-/g, ' ') : '';
    const aside = `<div class="when">${esc(now.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }))}, ${hhmm(now)}
      ${temp === null ? '' : ` · <strong>${temp.toFixed(1)}°</strong> ${esc(condition)}`}</div>`;

    const s = this._heatingState();
    const h = c.heating;
    const heating = `<section class="card" aria-label="Heating">
      <div class="title-row"><h2>Heating</h2>${this._link('heating', 'Schedule')}</div>
      ${this._heatControl(false)}
      <div class="note center">Bedroom ${esc(deg(this._value(h.reference_entity)))} · schedule ${esc(deg(s.scheduled))}${s.boiler ? ` · boiler ${esc(s.boiler)}${s.ranToday ? `, on ${esc(s.ranToday)} today` : ''}` : ''}</div>
    </section>`;

    const rooms = `<section class="card" aria-label="Rooms"><h2>Rooms</h2>
      ${(c.rooms || []).map((r) => `<div class="row"><span>${esc(r.name)}</span>
        <span class="value">${esc(deg(this._value(r.temperature_entity)))}<span class="hum">${num(this._value(r.humidity_entity)) === null ? '' : `${num(this._value(r.humidity_entity)).toFixed(0)}%`}</span></span></div>`).join('')}
    </section>`;

    const lights = `<section class="card" aria-label="Lights">
      <div class="title-row"><h2>Lights</h2>${this._link('lights', 'All')}</div>
      ${(c.lights || []).map((l) => lightButton(this._state(l.entity), l)).join('')}
    </section>`;

    const summaries = [this._catSummary(), this._energySummary(), this._appliancesSummary(), this._networkSummary()]
      .map(([page, title, value, lines]) => `<section class="card" aria-label="${esc(title)}">
        <div class="title-row"><h2>${esc(title)}</h2>${this._link(page, 'More')}</div>
        <div class="mid">${esc(value)}</div>
        <div class="lines muted">${lines.filter(Boolean).map(esc).join('<br>')}</div>
      </section>`).join('');

    const series = [
      ...(c.rooms || []).map((r, i) => ({ id: r.temperature_entity, name: r.name, colour: ROOM_COLOURS[i % ROOM_COLOURS.length] })),
      { id: h.target_entity, name: 'Heating target', colour: C.ink, step: true, dash: true, width: 2 },
    ];
    const chart = figure('Last 24 hours', legend(series), this._chartState('rooms24')
      || lineChart(this._data.rooms24.value, series, { unit: '°', label: 'Room temperatures and the heating target over the last 24 hours' }));

    return ['Home', lede, aside, `<div class="grid">${heating}${rooms}${lights}${this._purifier()}
      <div class="grid full" style="--min: 240px">${summaries}</div>${chart}</div>`];
  }

  // The bedroom purifier (packages/bedroom_purifier.yaml): run it for a while
  // or until stopped, and the night automation's on/off. The status line is
  // the package's sensor, so every dashboard words it the same.
  _purifier() {
    const p = this._config.purifier;
    if (!p) return '';
    const plug = this._state(p.switch_entity);
    const offline = !plug || !['on', 'off'].includes(plug.state);
    const on = plug?.state === 'on';
    const timer = this._state(p.timer_entity);
    const active = timer?.state === 'active';
    const running = active ? durationMinutes(timer.attributes.duration) : null;
    const left = active && timer.attributes.finishes_at
      ? Math.max(1, Math.ceil((new Date(timer.attributes.finishes_at).getTime() - Date.now()) / 60000)) : null;
    const status = this._value(p.status_entity) ?? (offline ? 'Plug offline' : on ? 'On' : 'Off');
    const pm = num(this._value(p.pm25_entity));
    const power = num(this._value(p.power_entity));
    const auto = this._state(p.auto_entity);
    const attention = this._state(p.attention_entity);
    const filter = this._state(p.filter_hours_entity);
    const filterHours = num(filter?.state);
    const life = num(filter?.attributes.life_hours);
    const changed = filter?.attributes.changed;
    const filterText = filterHours === null ? '' : [
      `${Math.round(filterHours).toLocaleString('en-GB')} h run${life ? ` of ${life.toLocaleString('en-GB')}` : ''}`,
      changed ? `fitted ${new Date(changed).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}` : '',
    ].filter(Boolean).join(' · ');
    const off = offline ? 'disabled' : '';
    const timers = (p.minutes || [30, 60, 120]).map((m) => `<button class="${running === m ? 'primary' : ''}"
      data-action="purifier" data-minutes="${m}" ${off}>${esc(minutesText(m))}</button>`).join('');
    const facts = [p.room ? `${p.room} PM2.5 ${pm === null ? '—' : `${pm.toFixed(0)} µg/m³`}` : '',
      on && power !== null ? `${power.toFixed(1)} W` : ''].filter(Boolean).join(' · ');
    return `<section class="card" aria-label="${esc(p.name || 'Air purifier')}">
      <div class="title-row"><h2>${esc(p.name || 'Air purifier')}</h2>
        <span class="pill ${on ? 'on' : offline ? 'bad' : ''}">${offline ? 'Offline' : on ? 'On' : 'Off'}</span></div>
      <div class="stack"><span class="strong">${esc(status)}${left === null ? '' : ` · ${esc(minutesText(left))} left`}</span>
        <span class="note">${esc(facts)}</span></div>
      ${attention?.state === 'on' ? `<div class="alert-text strong">${esc(String(attention.attributes.detail || '').trim())}</div>` : ''}
      <div class="trio">${timers}</div>
      <div class="pair">
        <button class="${on && running === null ? 'primary' : ''}" data-action="purifier" data-minutes="0" ${off}>On, no timer</button>
        <button data-action="purifier-stop" ${on ? '' : 'disabled'}>Off</button>
      </div>
      ${auto ? `<div class="switch-row"><span class="stack"><span>Auto at night</span>
        <span class="small muted">22:00–07:00, when PM2.5 reaches 10</span></span>
        ${switchButton(auto.state === 'on', p.auto_entity, 'Auto at night')}</div>` : ''}
      ${filter && p.filter_reset_entity ? `<div class="switch-row"><span class="stack"><span>Filter</span>
        <span class="small muted">${esc(filterText)}</span></span>
        <button data-action="purifier-filter">New filter</button></div>` : ''}
    </section>`;
  }

  _catSummary() {
    const cat = this._config.cat || {};
    const level = num(this._value(cat.fountain_level_entity));
    const today = num(this._value(cat.fountain_today_entity));
    const yesterday = num(this._value(cat.fountain_yesterday_entity));
    const visit = this._state(cat.litter_occupancy_entity);
    const visits = this._value(cat.litter_visits_entity);
    return ['cat', 'Cat', level === null ? '—' : `${Math.min(level, 100).toFixed(0)}%`, [
      'Fountain level',
      today === null ? '' : `${today.toFixed(0)} mL drunk today${yesterday === null ? '' : ` (${(yesterday * dayFraction()).toFixed(0)} by now yesterday)`}`,
      visits === null ? '' : `${plural(Number(visits), 'litter box visit', 'litter box visits')}${visit ? (visit.state === 'on' ? ', in use now' : `, last ${ago(visit.last_changed)}`) : ''}`,
    ]];
  }

  _energySummary() {
    const devices = this._config.energy?.devices || [];
    const month = this._data.month?.value;
    if (!month) return ['energy', 'Energy', '—', ['Measured this month']];
    const per = devices.map((d) => [d.name, month.series[d.energy_entity]?.change.at(-1) ?? 0]);
    const total = per.reduce((sum, [, v]) => sum + v, 0);
    return ['energy', 'Energy', `${kwh(total)} kWh`, ['Measured this month',
      per.map(([name, v]) => `${name} ${kwh(v)}`).join(' · ')]];
  }

  _appliancesSummary() {
    const machines = this._config.appliances?.machines || [];
    const lines = machines.map((m) => `${m.name}: ${this._value(m.status_entity) ?? 'offline'}`);
    const busy = machines.filter((m) => !/^(idle|docked|finished|off)/i.test(this._value(m.status_entity) ?? 'idle')).map((m) => m.name);
    const steam = this._steamNow();
    if (steam) {
      lines.push(`${steam.name}: ${steam.on ? `on, ${steam.power.toFixed(0)} W` : 'off'}`);
      if (steam.on) busy.push(steam.name);
    }
    return ['appliances', 'Appliances', busy.length ? busy.join(', ') : 'All idle', lines];
  }

  _networkSummary() {
    const n = this._config.network || {};
    const ratio = num(this._value(n.ratio_entity));
    const queries = num(this._value(n.queries_entity));
    const speed = num(this._value(n.speed_entity));
    const internet = this._internetNow();
    return ['network', 'Network', ratio === null ? '—' : `${ratio.toFixed(1)}%`, [
      queries === null ? '' : `blocked of ${queries.toLocaleString('en-GB')} DNS queries`,
      speed === null ? '' : `Answers in ${speed.toFixed(1)} ms on average`,
      !internet ? '' : internet.problem || `Internet up, ${mbit(internet.down)} down · ${mbit(internet.up)} up`,
    ]];
  }

  // ────────────────────────────── cat ─────────────────────────────

  _cat() {
    const cat = this._config.cat || {};
    const v = (key) => num(this._value(cat[key]));
    const level = v('fountain_level_entity');
    const today = v('fountain_today_entity');
    const yesterday = v('fountain_yesterday_entity');
    const byNow = yesterday === null ? null : yesterday * dayFraction();
    const low = level !== null && level < (cat.refill_below ?? 25);
    const sessions = v('sessions_today_entity');
    const sessionsYesterday = v('sessions_yesterday_entity');
    const avg = v('average_drink_entity');
    const total = v('drink_time_entity');
    const visit = this._state(cat.litter_occupancy_entity);
    const visits = v('litter_visits_entity');
    const days = this._data.catDays?.value;
    const litterDays = days?.series[cat.litter_visits_entity]?.max || [];
    const counted = litterDays.slice(0, -1).filter((n) => n > 0);
    const lede = today === null ? '' : `${today.toFixed(0)} mL drunk so far today${byNow === null ? '' : `, against ${byNow.toFixed(0)} mL by this time yesterday`}`;

    const body = `<div class="grid">
      <section class="card" aria-label="Fountain">
        <div class="title-row"><h2>Fountain</h2><span class="pill ${low ? 'bad' : 'good'}">${low ? 'Refill' : 'Good'}</span></div>
        <div class="big">${level === null ? '—' : `${Math.min(level, 100).toFixed(0)}%`}</div>
        <div class="meter"><div style="width:${Math.min(level ?? 0, 100)}%"></div></div>
        <div class="note">Water left in the tank. Refill below ${cat.refill_below ?? 25}%.</div>
      </section>
      <section class="card" aria-label="Drinking today"><h2>Drinking today</h2>
        <div class="quad">
          ${stat(today === null ? '—' : today.toFixed(0), 'mL', 'drunk')}
          ${stat(sessions === null ? '—' : sessions.toFixed(0), '', sessionsYesterday === null ? 'sessions' : `sessions (${sessionsYesterday.toFixed(0)} yesterday)`)}
          ${stat(avg === null ? '—' : avg.toFixed(0), 's', 'average session')}
          ${stat(total === null ? '—' : `${Math.floor(total / 60)}:${String(Math.round(total % 60)).padStart(2, '0')}`, '', 'minutes in total')}
        </div>
      </section>
      <section class="card" aria-label="Litter box"><h2>Litter box</h2>
        <div class="big">${visits === null ? '—' : visits.toFixed(0)} <span class="unit">visits today</span></div>
        <div>${visit ? (visit.state === 'on' ? 'In use now' : `Last visit ${ago(visit.last_changed)}`) : ''}</div>
        <div class="note">${counted.length ? `${(counted.reduce((a, b) => a + b, 0) / counted.length).toFixed(1)} a day on average over the last ${plural(counted.length, 'day', 'days')}` : ''}</div>
      </section>
      ${this._fountainChart()}
      ${this._dayBars('catDays', 'Water drunk per day', cat.fountain_today_entity, 'change', C.water, 'mL', true)}
      <div class="grid full" style="--min: 360px">
        ${this._dayBars('catDays', 'Drinking sessions per day', cat.sessions_today_entity, 'change', C.water, 'sessions')}
        ${this._dayBars('catDays', 'Litter box visits per day', cat.litter_visits_entity, 'max', C.water, 'visits')}
      </div>
    </div>`;
    return ['Cat', esc(lede), '', body];
  }

  _fountainChart() {
    const id = this._config.cat?.fountain_today_entity;
    const empty = this._chartState('fountain48');
    const series = [{ name: 'Yesterday', colour: C.grey }, { name: 'Today', colour: C.water }];
    if (empty) return figure('Today against yesterday', legend(series), empty);
    const points = this._data.fountain48.value.series[id] || [];
    const midnight = startOfDay(new Date()).getTime();
    const yesterday = midnight - 86400000;
    // Both days on one 00–24 axis: shift yesterday forward a day.
    const pick = (from, to, shift) => {
      const out = [[from + shift, 0]];
      for (const [t, value] of points) if (t >= from && t < to && value !== null) out.push([t + shift, value]);
      return out;
    };
    const data = { from: midnight, to: midnight + 86400000, series: {
      yesterday: pick(yesterday, midnight, 86400000), today: pick(midnight, Date.now(), 0) } };
    const top = Math.max(100, ...points.map(([, value]) => value ?? 0));
    const totalOf = (list) => list.at(-1)?.[1] ?? 0;
    series[0].name = `Yesterday ${totalOf(data.series.yesterday).toFixed(0)} mL`;
    series[1].name = `Today ${totalOf(data.series.today).toFixed(0)} mL`;
    return figure('Today against yesterday', legend(series), lineChart(data,
      [{ ...series[0], id: 'yesterday', step: true, stopAt: midnight + 86400000 },
        { ...series[1], id: 'today', step: true, width: 3, stopAt: Date.now() }],
      { unit: ' mL', min: 0, max: Math.ceil((top * 1.1) / 150) * 150, hours: [0, 6, 12, 18], nowLine: true,
        label: 'Water drunk through the day, today against yesterday' }));
  }

  _dayBars(name, title, id, type, colour, unit, full) {
    const empty = this._chartState(name);
    if (empty) return figure(title, '', empty, Boolean(full));
    const { dates, series } = this._data[name].value;
    const values = series[id]?.[type] || [];
    const counted = values.slice(0, -1).filter((v) => v > 0);
    const avg = counted.length ? counted.reduce((a, b) => a + b, 0) / counted.length : 0;
    const bars = values.map((v, i) => ({
      tip: `${dates[i].toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}: ${Math.round(v * 10) / 10} ${unit}${i === values.length - 1 ? ' so far' : ''}`,
      parts: [{ v, colour: i === values.length - 1 ? `${colour}66` : colour }],
    }));
    const average = counted.length ? `${avg >= 10 ? avg.toFixed(0) : avg.toFixed(1)} ${unit} a day on average` : 'no full days yet';
    return figure(title, `<span class="note">Last ${DAYS} days · ${average}</span>`,
      barChart(bars, dayLabels(dates), full ? 180 : 140), Boolean(full));
  }

  // ──────────────────────────── energy ────────────────────────────

  _energy() {
    const e = this._config.energy || {};
    const devices = e.devices || [];
    const rate = num(this._value(e.rate_entity));
    const money = (v) => (rate ? `£${((v * rate) / 100).toFixed(2)}` : '');
    const months = this._data.energyMonths?.value;
    const month = (d) => months?.series[d.energy_entity]?.change.at(-1) ?? null;
    const total = devices.reduce((sum, d) => sum + (month(d) ?? 0), 0);
    const lastMonth = devices.reduce((sum, d) => sum + (months?.series[d.energy_entity]?.change.at(-2) ?? 0), 0);

    const cards = devices.map((d) => {
      const m = month(d);
      const power = num(this._value(d.power_entity));
      return `<section class="card device" style="--tone:${esc(d.colour)}" aria-label="${esc(d.name)}">
        <div class="strong">${esc(d.name)}</div>
        <div class="mid">${m === null ? '—' : kwh(m)} <span class="unit">kWh</span></div>
        <div class="note">this month${m !== null && rate ? ` · ${money(m)}` : ''}</div>
        <div class="small">${power === null ? '' : `Now ${power.toFixed(power < 10 ? 1 : 0)} W`}</div>
      </section>`;
    }).join('');

    const rateCard = e.rate_entity ? `<section class="card full" aria-label="Unit rate">
      <div class="title-row wrap-row">
        <div class="stack"><h2>Unit rate</h2><span class="note">From your bill. Turns the kWh above into pounds.</span></div>
        <label class="rate">
          <input type="number" inputmode="decimal" step="0.01" min="0" data-change="rate" placeholder="p"
            value="${rate === null || rate === 0 ? '' : esc(rate)}" aria-label="Unit rate in pence per kWh">p / kWh
        </label>
      </div>
      ${rate ? `<div>This month so far: ${money(total)} for the measured devices. Last month: ${money(lastMonth)}.</div>` : ''}
    </section>` : '';

    const legendItems = devices.map((d) => ({ name: d.name, colour: d.colour }));
    const body = `<div class="grid"><div class="grid full" style="--min: 150px">${cards}</div>${rateCard}
      ${this._stackBars('energyDays', 'Per day, last 31 days', devices, 'Today so far on the right. A steady ~0.1 kWh a day is a device on standby.', legendItems, rate)}
      ${this._stackBars('energyMonths', 'Per month', devices, 'The current month is so far.', legendItems, rate, true)}
      <section class="card full quiet" aria-label="Whole house"><h2>No whole-house figure</h2>
        <div class="prose">There’s no smart meter, so nothing measures the whole house: these are the devices that report their own energy. A plug with a meter, or a clamp on the meter tails, would add a real total.</div>
      </section>
    </div>`;
    const names = devices.map((d) => d.name).join(', ').replace(/, ([^,]*)$/, ' and $1');
    return ['Energy', months ? esc(`${kwh(total)} kWh measured this month across ${names}`) : '', '', body];
  }

  _stackBars(name, title, devices, note, legendItems, rate, monthly) {
    const empty = this._chartState(name);
    if (empty) return figure(title, legend(legendItems), empty, true);
    const { dates, series } = this._data[name].value;
    const last = dates.length - 1;
    const bars = dates.map((date, i) => {
      const parts = devices.map((d) => ({ v: series[d.energy_entity]?.change[i] ?? 0, colour: i === last && !monthly ? `${d.colour}88` : d.colour }));
      const sum = parts.reduce((a, p) => a + p.v, 0);
      const label = monthly ? date.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })
        : date.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
      return { parts, tip: `${label}: ${kwh(sum)} kWh${rate ? ` (£${((sum * rate) / 100).toFixed(2)})` : ''} — `
        + devices.map((d, j) => `${d.name} ${kwh(parts[j].v)}`).join(', ') };
    });
    const labels = monthly ? dates.map((d) => d.toLocaleDateString('en-GB', { month: 'short' })) : dayLabels(dates);
    return figure(title, legend(legendItems), `${barChart(bars, labels, 200, monthly)}<div class="note">${esc(note)}</div>`, true);
  }

  // ────────────────────────── appliances ──────────────────────────

  _appliances() {
    const a = this._config.appliances || {};
    const machines = a.machines || [];
    const months = this._data.energyMonths?.value;
    const cards = machines.map((m) => {
      const status = this._value(m.status_entity) ?? 'Offline';
      const [head, ...rest] = status.split(' · ');
      const idle = /^(idle|docked|finished|off)/i.test(head);
      const count = months ? Math.round(months.series[m.cycles_entity]?.change.at(-1) ?? 0) : null;
      const energy = months?.series[m.energy_entity]?.change.at(-1);
      const rows = [
        ['Last', this._value(m.summary_entity) ?? '—'],
        ['Energy this month', energy === undefined ? '—' : `${kwh(energy)} kWh`],
        ...(rest.length ? [['Status', status]] : []),
      ];
      const toggles = (m.toggles || []).map((t) => {
        const s = this._state(t.entity);
        return `<div class="switch-row">${esc(t.name)}${s && s.state !== 'unavailable' ? switchButton(s.state === 'on', t.entity, t.name) : '<span class="muted">offline</span>'}</div>`;
      }).join('');
      const vacuum = m.vacuum_entity ? (() => {
        const cleaning = this._state(m.vacuum_entity)?.state === 'cleaning' || /clean/i.test(head);
        return `<button class="primary" data-action="vacuum" data-entity="${esc(m.vacuum_entity)}"
          data-service="${cleaning ? 'return_to_base' : 'start'}">${cleaning ? 'Send to dock' : 'Start cleaning'}</button>`;
      })() : '';
      return `<section class="card" aria-label="${esc(m.name)}">
        <div class="title-row"><h2>${esc(m.name)}</h2><span class="pill ${idle ? '' : 'on'}">${esc(head)}</span></div>
        <div class="mid">${count === null ? '—' : `${plural(count, m.one || 'cycle', m.many || 'cycles')}`} <span class="unit">this month</span></div>
        ${rows.map(([k, v]) => `<div class="row"><span class="muted">${esc(k)}</span><span class="right">${esc(v)}</span></div>`).join('')}
        ${toggles}${vacuum}
      </section>`;
    }).join('');
    const legendItems = machines.map((m) => ({ name: m.name, colour: m.colour }));
    const body = `<div class="grid">${cards}
      ${this._steamCard()}
      ${this._stackBars('energyDays', 'Energy per day, last 31 days', machines, 'A bar is a day the machine ran; the vacuum’s small steady bar is its dock.', legendItems)}
      ${this._stackBars('energyMonths', 'Energy per month', machines, 'The current month is so far.', legendItems, null, true)}
    </div>`;
    const busy = machines.filter((m) => !/^(idle|docked|finished|off)/i.test(this._value(m.status_entity) ?? 'idle'))
      .map((m) => `${m.name}: ${this._value(m.status_entity)}`);
    const steam = this._steamNow();
    if (steam?.on) busy.push(`${steam.name}: on`);
    return ['Appliances', busy.length ? esc(busy.join(' · ')) : 'All idle', '', body];
  }

  // ───────────────────────── steam machine ────────────────────────

  _steamNow() {
    const st = this._config.steam;
    if (!st) return null;
    const power = num(this._value(st.power_entity));
    return { name: st.name || 'Steam Machine', power, on: power !== null && power >= (st.on_above ?? 5) };
  }

  _steamCard() {
    const st = this._config.steam;
    if (!st) return '';
    const now = this._steamNow();
    const threshold = st.on_above ?? 5;
    const data = this._data.steam7?.value;
    // A run is consecutive 5-minute slots averaging at least the threshold.
    const runs = [];
    for (const [t, mean] of data?.points || []) {
      if (mean === null || mean < threshold) continue;
      const last = runs.at(-1);
      if (last && t - last.to < 60000) last.to = t + 300000;
      else runs.push({ from: t, to: t + 300000 });
    }
    // Statistics lag by up to 5 minutes: stretch the latest run to now while on.
    if (now.on) {
      const last = runs.at(-1);
      if (last && Date.now() - last.to < 15 * 60000) last.to = Date.now();
      else runs.push({ from: Date.now(), to: Date.now() });
    } else if (runs.at(-1)?.to > Date.now()) runs.at(-1).to = Date.now();
    const overlap = (r, a, b) => Math.max(0, Math.min(r.to, b) - Math.max(r.from, a));
    const today = startOfDay(new Date());
    const days = Array.from({ length: 7 }, (_, i) => {
      const from = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 6 + i).getTime();
      const to = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 5 + i).getTime();
      return { from, to, runs: runs.filter((r) => overlap(r, from, to) > 0),
        ms: runs.reduce((sum, r) => sum + overlap(r, from, to), 0) };
    });
    const weekMs = days.reduce((sum, d) => sum + d.ms, 0);
    const current = now.on ? runs.at(-1) : null;
    const last = now.on ? null : runs.at(-1);
    const status = current ? `On since ${hhmm(new Date(current.from))} · ${duration(Date.now() - current.from)}`
      : last ? `Last on ${when(new Date(last.to).toISOString())}` : data ? 'Not on in the last 7 days' : '';
    const month = this._data.energyMonths?.value?.series[st.energy_entity]?.change.at(-1);
    const marker = ((Date.now() - today.getTime()) / 86400000) * 100;
    const timeline = data ? days.map((d, i) => `<div class="day ${i === 6 ? 'today' : ''}">
        <span class="day-name">${new Date(d.from).toLocaleDateString('en-GB', { weekday: 'short' })}</span>
        <div class="week-bar">
          ${d.runs.map((r) => {
            const left = ((Math.max(r.from, d.from) - d.from) / (d.to - d.from)) * 100;
            const width = (overlap(r, d.from, d.to) / (d.to - d.from)) * 100;
            return `<div class="seg" style="left:${left}%;width:${Math.max(width, 0.4)}%"
              title="${esc(`${hhmm(new Date(Math.max(r.from, d.from)))}–${hhmm(new Date(Math.min(r.to, d.to)))}`)}"></div>`;
          }).join('')}
          ${i === 6 ? `<div class="now" style="left:${marker}%"></div>` : ''}
        </div>
        <span class="day-total">${d.ms ? esc(duration(d.ms)) : '—'}</span>
      </div>`).join('') : this._chartState('steam7');
    return `<section class="card full" aria-label="${esc(now.name)}">
      <div class="title-row"><h2>${esc(now.name)}</h2><span class="pill ${now.on ? 'on' : ''}">${now.on ? 'On' : 'Off'}</span></div>
      <div class="split-top">
        <div class="stack"><div class="big">${now.on ? `${now.power.toFixed(0)} W` : 'Off'}</div><div>${esc(status)}</div></div>
        <div class="split-stats">
          ${stat(data ? duration(days[6].ms) || '0 min' : '—', '', 'on today')}
          ${stat(data ? duration(weekMs) || '0 min' : '—', '', 'last 7 days')}
          ${stat(month === undefined ? '—' : kwh(month), 'kWh', 'this month')}
        </div>
      </div>
      <h3>Last 7 days</h3>
      ${timeline}
      <div class="hours steam-hours"><span>00</span><span>06</span><span>12</span><span>18</span><span>24</span></div>
      <div class="note">${esc(st.note || '')} On means at least ${threshold} W; in standby it draws under 2 W.</div>
    </section>`;
  }

  // ─────────────────────────── phone home ─────────────────────────

  _phoneHome() {
    const c = this._config;
    const h = c.heating;
    const s = this._heatingState();
    const wx = this._state(c.weather_entity);
    const temp = wx ? num(wx.attributes.temperature) : null;
    const condition = wx ? wx.state.replace('partlycloudy', 'partly cloudy').replace(/-/g, ' ') : '';
    const aside = temp === null ? '' : `<div class="when"><strong>${temp.toFixed(1)}°</strong> ${esc(condition)}</div>`;

    const heating = `<section class="card" aria-label="Heating">
      <div class="title-row"><a class="title-link" href="${esc(pageUrl('heating'))}" data-action="nav" data-page="heating">Heating ›</a>
        <span class="note">Bedroom ${esc(deg(this._value(h.reference_entity)))}${s.boiler ? ` · boiler ${esc(s.boiler)}` : ''}</span></div>
      ${this._heatControl(false, this._todayBar(s.setback))}
    </section>`;

    const lights = (c.lights || []).length ? `<h2 class="section">Lights</h2>
      <div class="light-grid">${c.lights.map((l) => lightButton(this._state(l.entity), l)).join('')}</div>` : '';

    const rooms = `<h2 class="section">Rooms</h2>
      <div class="card rooms3">${(c.rooms || []).map((r) => {
        const hum = num(this._value(r.humidity_entity));
        return `<div class="room"><span class="note">${esc(r.name)}</span><span class="room-temp">${esc(deg(this._value(r.temperature_entity)))}</span>
          <span class="note">${hum === null ? '' : `${hum.toFixed(0)}%`}</span></div>`;
      }).join('')}</div>`;

    const lightsOn = (c.lights || []).filter((l) => this._state(l.entity)?.state === 'on').length;
    const lightsDown = (c.lights || []).filter((l) => (this._state(l.entity)?.state ?? 'unavailable') === 'unavailable').length;
    const rows = [this._catSummary(), this._energySummary(), this._appliancesSummary(), this._networkSummary()]
      .map(([page, title, value, lines]) => [page, title, lines.filter(Boolean).slice(page === 'cat' ? 1 : 0).join(' · '), value]);
    rows.push(['lights', 'Lights', `${lightsOn} on${lightsDown ? ` · ${lightsDown} offline` : ''}`, '']);
    const sensorsDown = offlineSensors(this._hass).length;
    rows.push(['mesh', 'Mesh', sensorsDown ? `${plural(sensorsDown, 'sensor', 'sensors')} offline` : 'All sensors reporting', '']);
    const house = `<h2 class="section">House</h2>
      <div class="card house" role="navigation" aria-label="Pages">${rows.map(([page, title, detail, value]) => `<a class="house-row"
        href="${esc(pageUrl(page))}" data-action="nav" data-page="${page}">${icon(PAGE_ICONS[page])}
        <span class="stack grow"><span class="strong">${esc(title)}</span><span class="note clip">${esc(detail)}</span></span>
        <span class="strong">${esc(value)}</span><span class="muted" aria-hidden="true">›</span></a>`).join('')}</div>`;

    const purifier = c.purifier ? `<h2 class="section">Purifier</h2>${this._purifier()}` : '';

    return ['Home', this._issues(), aside, `<div class="column">${heating}${lights}${purifier}${rooms}${house}</div>`];
  }

  // Today's blocks as one bar, with the hour each starts under it.
  _todayBar(setback) {
    const week = this._schedule?.week;
    if (!week) return '';
    const now = new Date();
    const parts = dayParts(week[WEEKDAYS[now.getDay()]] || [], setback);
    const peak = Math.max(...parts.map((p) => p.target ?? 0));
    const edges = [...new Set(parts.flatMap((p) => [p.from, p.to]))];
    const marker = ((now.getHours() * 60 + now.getMinutes()) / 1440) * 100;
    return `<div class="today-bar" aria-label="Today's schedule">
      <div class="week-bar">
        ${parts.map((p) => {
          const width = ((p.to - p.from) / 1440) * 100;
          const tone = !p.on ? '' : p.target === peak ? 'warm' : 'mild';
          return `<div class="block ${tone}" style="width:${width}%">${width > 9 && p.target !== null ? `${p.target}°` : ''}</div>`;
        }).join('')}
        <div class="now" style="left:${marker}%"></div>
      </div>
      <div class="edges">${edges.map((m) => {
        const text = clock(m).endsWith(':00') ? clock(m).slice(0, 2) : clock(m);
        const shift = m === 0 ? '0' : m >= 1440 ? '-100%' : '-50%';
        return `<span style="left:${(m / 1440) * 100}%;transform:translateX(${shift})">${text}</span>`;
      }).join('')}</div>
    </div>`;
  }

  // ──────────────────────────── network ───────────────────────────

  _network() {
    const n = this._config.network || {};
    const v = (key) => num(this._value(n[key]));
    const queries = v('queries_entity');
    const blocked = v('blocked_entity');
    const ratio = v('ratio_entity');
    const speed = v('speed_entity');
    const protection = this._state(n.protection_entity)?.state;
    const stats = [
      ['Queries', queries === null ? '—' : queries.toLocaleString('en-GB'), 'past 24 hours'],
      ['Blocked', blocked === null ? '—' : blocked.toLocaleString('en-GB'), ratio === null ? '' : `${ratio.toFixed(1)}% of queries`],
      ['Answer time', speed === null ? '—' : `${speed.toFixed(1)} ms`, 'average'],
      ['Protection', protection === 'on' ? 'On' : protection === 'off' ? 'Off' : '—', protection === 'off' ? 'nothing is blocked' : 'blocking for every device'],
    ];
    const series = [{ id: n.queries_entity, name: 'Queries', colour: C.water }, { id: n.blocked_entity, name: 'Blocked', colour: C.heat }];
    const chart = figure('Queries over the past day', legend(series), `<div class="note">Each point is AdGuard’s count for the 24 hours before it, so the line moves slowly.</div>${
      this._chartState('dns24') || lineChart(this._data.dns24.value, series, { min: 0, unit: '', thousands: true, label: 'DNS queries and blocked queries over the past day' })}`);
    const switches = (n.switches || []).map((w) => {
      const s = this._state(w.entity);
      return `<div class="switch-row tall"><span class="stack"><span>${esc(w.name)}</span><span class="small muted">${esc(w.note || '')}</span></span>
        ${s && s.state !== 'unavailable' ? switchButton(s.state === 'on', w.entity, w.name) : '<span class="muted">offline</span>'}</div>`;
    }).join('');
    const body = `<div class="grid">${this._internetCard()}<div class="grid full" style="--min: 150px">
      ${stats.map(([label, value, note]) => `<section class="card" aria-label="${esc(label)}"><div class="note">${esc(label)}</div>
        <div class="mid">${esc(value)}</div><div class="note">${esc(note)}</div></section>`).join('')}</div>
      ${chart}
      <section class="card full" aria-label="AdGuard settings">
        <div class="title-row wrap-row"><h2>AdGuard settings</h2>
          ${n.protection_entity ? `<button class="${protection === 'off' ? 'primary' : ''}" data-action="toggle" data-entity="${esc(n.protection_entity)}">${protection === 'off' ? 'Resume protection' : 'Pause protection'}</button>` : ''}
        </div>
        <div class="two-col">${switches}</div>
      </section>
    </div>`;
    const internet = this._internetNow();
    const lede = [
      internet ? internet.problem || 'Internet up' : '',
      ratio === null ? '' : `AdGuard is blocking ${ratio.toFixed(1)}% of DNS lookups${speed === null ? '' : `, answering in ${speed.toFixed(1)} ms`}`,
    ].filter(Boolean).join('. ');
    return ['Network', esc(lede), '', body];
  }

  // ─────────────────────────── internet ───────────────────────────

  // The router's view: whether the line is up, and the traffic in Mbit/s.
  _internetNow() {
    const net = this._config.network?.internet;
    if (!net?.status_entity) return null;
    const s = this._state(net.status_entity);
    const speed = (id) => {
      const st = this._state(id);
      const v = num(this._value(id));
      return v === null ? null : v * (RATE_TO_MBIT[st.attributes.unit_of_measurement] ?? 1);
    };
    // A router that stops answering for a few minutes is down for the house too;
    // shorter gaps are HA restarting or a missed poll.
    const gone = !s || (s.state === 'unavailable' && Date.now() - new Date(s.last_changed).getTime() > ROUTER_GRACE_MS);
    const problem = s?.state === 'off' ? `Internet down since ${when(s.last_changed)}`
      : gone ? `Router not answering${s ? ` since ${when(s.last_changed)}` : ''}` : '';
    return { up: speed(net.upload_entity), down: speed(net.download_entity), problem, state: s };
  }

  // Outages in the fetched week: 'off' from the router, or no answer past the grace time.
  _outages() {
    const net = this._config.network?.internet || {};
    const data = this._data.wan7?.value;
    if (!data) return null;
    const points = data.series[net.status_entity] || [];
    const list = [];
    points.forEach(([t, state], i) => {
      const to = points[i + 1]?.[0] ?? Date.now();
      if (state === 'off' || (state === 'unavailable' && to - t > ROUTER_GRACE_MS)) {
        list.push({ from: t, to, ongoing: i === points.length - 1, kind: state === 'off' ? 'Internet down' : 'Router not answering' });
      }
    });
    return { list, since: points.length ? Math.max(points[0][0], data.from) : data.from, from: data.from };
  }

  _internetCard() {
    const net = this._config.network?.internet;
    const now = this._internetNow();
    if (!net || !now) return '';
    const outages = this._outages();
    const uptime = num(this._value(net.uptime_entity));
    const lastOutage = outages?.list.at(-1);
    const tracked = outages && outages.since - outages.from > 3600000 ? outages.since : null;
    const status = now.problem
      || (lastOutage ? `Up since ${when(new Date(lastOutage.to).toISOString())}`
        : outages ? `No outages ${tracked ? `since ${when(new Date(tracked).toISOString())}` : 'in the last 7 days'}` : '');
    const series = [
      { id: net.download_entity, name: 'Download', colour: C.water },
      { id: net.upload_entity, name: 'Upload', colour: C.heat },
    ];
    const traffic = this._data.traffic24?.value;
    let chart = this._chartState('traffic24');
    if (!chart) {
      // Statistics are in the sensor's own unit; chart them in Mbit/s.
      const scaled = { ...traffic, series: Object.fromEntries(series.map((s) => {
        const factor = RATE_TO_MBIT[this._state(s.id)?.attributes.unit_of_measurement] ?? 1;
        return [s.id, (traffic.series[s.id] || []).map(([t, v]) => [t, v === null ? null : v * factor])];
      })) };
      chart = lineChart(scaled, series, { min: 0, unit: '', label: 'Download and upload in Mbit/s over the last 24 hours' });
    }
    const rows = outages?.list.slice().reverse().map((o) => `<div class="row"><span>${esc(o.kind)}</span>
      <span class="right">${esc(when(new Date(o.from).toISOString()))} · ${o.ongoing ? 'ongoing' : esc(duration(o.to - o.from) || 'under a minute')}</span></div>`).join('');
    return `<section class="card full" aria-label="Internet">
      <div class="title-row"><h2>Internet</h2><span class="pill ${now.problem ? 'bad' : 'good'}">${now.problem ? 'Down' : 'Up'}</span></div>
      <div class="split-top">
        <div class="stack"><div class="big">${now.problem ? 'Down' : 'Up'}</div><div>${esc(status)}</div></div>
        <div class="split-stats">
          ${stat(now.down === null ? '—' : mbit(now.down), 'Mbit/s', 'download now')}
          ${stat(now.up === null ? '—' : mbit(now.up), 'Mbit/s', 'upload now')}
          ${uptime === null ? '' : stat(ago(new Date(Date.now() - uptime * 1000).toISOString()).replace(' ago', ''), '', 'since the router restarted')}
        </div>
      </div>
      <div class="title-row wrap-row"><h3>Traffic, last 24 hours</h3>${legend(series.map((s) => ({ ...s, name: `${s.name}, Mbit/s` })))}</div>
      ${chart}
      <div class="note">5-minute averages of what the house is using, not the line’s top speed.</div>
      ${outages && outages.list.length ? `<h3>Outages, last 7 days</h3>${rows}` : ''}
    </section>`;
  }

  // ───────────────────────────── mesh ─────────────────────────────

  // HA's Matter devices, each with the entity whose history says when it was offline.
  _meshDevices() {
    const entities = Object.values(this._hass.entities || {});
    return Object.values(this._hass.devices || {})
      .filter((d) => (d.identifiers || []).some(([domain]) => domain === 'matter'))
      .map((d) => {
        const own = entities.filter((e) => e.device_id === d.id && this._hass.states[e.entity_id]).map((e) => e.entity_id);
        const battery = own.find((id) => id.startsWith('sensor.') && this._hass.states[id].attributes.device_class === 'battery'
          && this._hass.states[id].attributes.unit_of_measurement === '%');
        // A battery level changes rarely, so its history is the lightest to fetch.
        const entity = battery || own.find((id) => /^(switch|light|binary_sensor)\./.test(id)) || own.find((id) => id.startsWith('sensor.'));
        return { id: d.id, entry: d.primary_config_entry || d.config_entries?.[0], name: d.name_by_user || d.name, battery, entity };
      })
      .filter((d) => d.entry && d.entity)
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  // Relays, who hangs off which, and the link qualities, from the diagnostics.
  _meshGraph() {
    const data = this._data.mesh?.value;
    if (!data) return null;
    const named = Object.fromEntries(Object.entries(this._config.thread?.names || {}).map(([mac, name]) => [threadKey(mac), name]));
    const nodes = data.nodes.map((d) => {
      const a = d.node?.attributes || {};
      const hw = (a['0/51/0'] || []).find((i) => i['7'] === 4)?.['4'];
      return { ...d, key: hw ? threadKey(hw, true) : null, available: d.node?.available, role: a['0/53/1'],
        reboots: a['0/51/1'], channel: a['0/53/0'], network: a['0/53/2'],
        neighbours: (a['0/53/7'] || []).map((n) => ({ key: n['0'], rloc: n['2'], lqi: n['5'], rssi: n['6'],
          fer: n['8'], child: n['13'], router: !n['13'] && n['10'] && n['11'] })) };
    });
    const byKey = new Map(nodes.filter((n) => n.key !== null).map((n) => [n.key, n]));
    // Relays: anything reporting the role, and any neighbour seen relaying.
    const relays = new Map(nodes.filter((n) => n.role >= 5).map((n) => [n.key, n]));
    for (const n of nodes) {
      for (const nb of n.neighbours) {
        if (nb.router && !relays.has(nb.key)) {
          relays.set(nb.key, byKey.get(nb.key) || { key: nb.key, name: named[nb.key] || `Relay ${nb.rloc >> 10}`, external: true, neighbours: [] });
        }
      }
    }
    // Links between relays, from whichever ends reported them; the worse end counts.
    const links = new Map();
    for (const r of relays.values()) {
      for (const nb of r.neighbours) {
        if (!nb.router || !relays.has(nb.key)) continue;
        const id = [r.key, nb.key].sort().join('|');
        const link = links.get(id) || { a: r.key, b: nb.key, sides: [] };
        link.sides.push(nb);
        links.set(id, link);
      }
    }
    for (const link of links.values()) {
      link.lqi = Math.min(...link.sides.map((s) => s.lqi));
      link.rssi = Math.min(...link.sides.map((s) => s.rssi));
      link.fer = Math.max(...link.sides.map((s) => s.fer));
    }
    // Everything else under its parent: its own table first, else the parent's child entry.
    const children = new Map([...relays.keys()].map((k) => [k, []]));
    const unplaced = [];
    for (const n of nodes) {
      if (relays.has(n.key)) continue;
      let parent = n.neighbours.find((nb) => !nb.child && relays.has(nb.key));
      let link = parent;
      if (!parent) {
        for (const r of relays.values()) {
          const entry = r.neighbours.find((nb) => nb.child && nb.key === n.key);
          if (entry) { parent = { key: r.key }; link = entry; break; }
        }
      }
      if (parent) children.get(parent.key).push({ ...n, link });
      else unplaced.push(n);
    }
    const order = [...relays.values()].sort((a, b) => (b.external ? 1 : 0) - (a.external ? 1 : 0)
      || (b.role === 6 ? 1 : 0) - (a.role === 6 ? 1 : 0) || a.name.localeCompare(b.name));
    return { nodes, relays: order, links: [...links.values()], children, unplaced,
      denied: data.nodes.length > 0 && data.nodes.every((n) => n.denied) };
  }

  // Offline spells in the last 7 days for a device's entity.
  _meshOffline(entity) {
    const points = this._data.mesh7?.value?.series[entity];
    if (!points) return null;
    const spells = points.map(([t, state], i) => ({ state, from: t, to: points[i + 1]?.[0] ?? Date.now() }))
      .filter((p) => p.state === 'unavailable' && p.to - p.from >= 60000);
    return { count: spells.length, ms: spells.reduce((sum, p) => sum + p.to - p.from, 0) };
  }

  _mesh() {
    const g = this._meshGraph();
    if (!g) return ['Mesh', '', '', `<div class="grid"><section class="card full">${this._chartState('mesh')}</section></div>`];
    if (g.denied) {
      return ['Mesh', '', '', `<div class="grid"><section class="card full quiet"><h2>Needs an admin login</h2>
        <p class="note">The mesh comes from Home Assistant’s Matter diagnostics, which only an administrator can read. Log in as one to see it.</p></section></div>`];
    }
    const leader = g.relays.find((r) => r.role === 6);
    const any = g.nodes.find((n) => n.network);
    const down = g.nodes.filter((n) => n.available === false || this._state(n.entity)?.state === 'unavailable');
    const lede = [plural(g.nodes.length, 'Thread device', 'Thread devices'),
      any ? `${any.network}, channel ${any.channel}` : '', leader ? `leader: ${leader.name}` : '',
      down.length ? `${down.length} offline` : 'all online'].filter(Boolean).join(' · ');

    // The backbone: relays round an ellipse, links coloured by quality.
    const n = g.relays.length;
    const pos = new Map(g.relays.map((r, i) => {
      const angle = -Math.PI / 2 + (i * 2 * Math.PI) / Math.max(n, 1);
      return [r.key, n === 1 ? [50, 50] : [50 + 36 * Math.cos(angle), 50 + 34 * Math.sin(angle)]];
    }));
    const lines = g.links.map((l) => {
      const [x1, y1] = pos.get(l.a); const [x2, y2] = pos.get(l.b);
      return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${LINK[l.lqi]?.[1] || C.grey}" stroke-width="${l.lqi >= 2 ? 3 : 2}"
        ${l.lqi <= 1 ? 'stroke-dasharray="5 4"' : ''} vector-effect="non-scaling-stroke"></line>`;
    }).join('');
    const tags = g.links.map((l) => {
      const [x1, y1] = pos.get(l.a); const [x2, y2] = pos.get(l.b);
      // 40% along rather than halfway: crossing diagonals would stack their labels.
      return `<span class="mesh-tag" style="left:${x1 + (x2 - x1) * 0.4}%;top:${y1 + (y2 - y1) * 0.4}%">${l.rssi} dBm${l.fer ? ` · ${l.fer}% lost` : ''}</span>`;
    }).join('');
    const pins = g.relays.map((r) => {
      const [x, y] = pos.get(r.key);
      const off = r.available === false || (r.entity && this._state(r.entity)?.state === 'unavailable');
      return `<div class="mesh-node ${r.role === 6 ? 'leader' : ''} ${off ? 'off' : ''}" style="left:${x}%;top:${y}%">
        <strong>${esc(r.name)}</strong><span>${off ? 'Offline' : r.role === 6 ? 'Leader' : r.external ? 'Relay, not in HA' : 'Relay'} · ${plural(g.children.get(r.key).length, 'device', 'devices')}</span></div>`;
    }).join('');
    // The same links as a list, for the phone, where the labels would pile up.
    const nameOf = (key) => g.relays.find((r) => r.key === key)?.name || '';
    const linkList = `<div class="mesh-links">${g.links.map((l) => `<div class="row"><span>${esc(nameOf(l.a))} – ${esc(nameOf(l.b))}</span>
      <span class="right"><i class="dot" style="background:${LINK[l.lqi]?.[1] || C.grey}"></i>${esc(LINK[l.lqi]?.[0] || '')} · ${l.rssi} dBm${l.fer ? ` · ${l.fer}% lost` : ''}</span></div>`).join('')}</div>`;
    const legendItems = [3, 2, 1].map((q) => ({ name: `${LINK[q][0]} link`, colour: LINK[q][1] }));
    const map = `<figure class="card full"><div class="title-row wrap-row"><figcaption>Relays</figcaption>${legend(legendItems)}</div>
      <div class="mesh-map"><svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${lines}</svg>${tags}${pins}</div>${linkList}
      <div class="note">Mains-powered devices relay for the battery ones. Signal is the weaker end of each link; lost is the share of messages that needed resending.</div>
    </figure>`;

    const offline = (d) => {
      const spells = this._meshOffline(d.entity);
      if (spells === null) return '…';
      if (!spells.count) return 'never offline';
      const long = spells.ms >= 48 * 3600000 ? `${Math.round(spells.ms / 86400000)} days` : duration(spells.ms) || '1 min';
      return `offline ${plural(spells.count, 'time', 'times')}, ${long}`;
    };
    const muted = (text) => `<span class="muted">${text}</span>`;
    const none = '<span class="muted empty">—</span>';
    const row = (d, link) => {
      const off = d.available === false || this._state(d.entity)?.state === 'unavailable';
      const battery = num(this._value(d.battery));
      const q = link ? LINK[link.lqi] : null;
      return `<div class="mesh-row ${off ? 'off' : ''}">
        <span class="stack"><span class="strong">${esc(d.name)}</span><span class="small muted">${esc(off ? 'Offline now' : ROLES[d.role] || 'No details')}</span></span>
        ${q ? `<span><i class="dot" style="background:${q[1]}"></i>${esc(q[0])} ${muted(`${link.rssi} dBm`)}</span>` : none}
        ${link?.fer !== undefined ? `<span>${link.fer}% ${muted('lost')}</span>` : none}
        ${d.reboots !== undefined ? `<span>${d.reboots} ${muted('restarts')}</span>` : none}
        <span>${esc(offline(d))} ${muted('in 7 d')}</span>
        <span>${battery === null ? muted('mains') : `${battery.toFixed(0)}%`}</span>
      </div>`;
    };
    const groups = g.relays.map((r) => {
      const off = r.available === false || (r.entity && this._state(r.entity)?.state === 'unavailable');
      const facts = r.external ? 'Not in Home Assistant: only what its neighbours report.'
        : [off ? 'Offline now' : '', r.reboots !== undefined ? plural(r.reboots, 'restart', 'restarts') : '', `${offline(r)} in 7 days`].filter(Boolean).join(' · ');
      return `<section class="card full" aria-label="${esc(r.name)}">
        <div class="title-row"><h2>${esc(r.name)}</h2><span class="pill ${off ? 'bad' : r.role === 6 ? 'on' : ''}">${off ? 'Offline' : r.role === 6 ? 'Leader' : 'Relay'}</span></div>
        <div class="note">${esc(facts)}</div>
        ${g.children.get(r.key).map((c) => row(c, c.link)).join('') || '<div class="note">No battery devices connect through it.</div>'}
      </section>`;
    }).join('');
    const unplaced = g.unplaced.length ? `<section class="card full quiet" aria-label="No link details">
      <h2>No link details</h2><div class="note">Offline, or not yet reporting who it connects through.</div>
      ${g.unplaced.map((d) => row(d, null)).join('')}</section>` : '';
    const note = `<div class="note" style="grid-column: 1 / -1">Battery sensors refresh these details rarely, so a link can be hours old. Offline counts come from HA’s history; restarts from the device itself.</div>`;
    return ['Mesh', esc(lede), '', `<div class="grid">${map}${groups}${unplaced}${note}</div>`];
  }

  // ──────────────────────────── lights ────────────────────────────

  _lights() {
    const c = this._config;
    const lights = c.lights || [];
    const cards = lights.map((l) => {
      const s = this._state(l.entity);
      const offline = !s || s.state === 'unavailable';
      const on = s?.state === 'on';
      const dimmable = l.entity.startsWith('light.') && on && (s.attributes.supported_color_modes || []).some((m) => m !== 'onoff');
      const level = Math.round(((s?.attributes.brightness ?? 255) / 255) * 100);
      return `<section class="card light-card ${offline ? 'offline' : ''} ${on ? 'on' : ''}" aria-label="${esc(l.name)}">
        <div class="title-row">
          <div class="light-title">${icon(l.icon || 'mdi:lightbulb')}<span class="stack"><h2>${esc(l.name)}</h2><span class="note">${esc(l.kind || '')}</span></span></div>
          ${offline ? '<span class="alert-text strong">Offline</span>'
            : `<button class="${on ? 'primary' : ''}" data-action="toggle" data-entity="${esc(l.entity)}" aria-pressed="${on}">${on ? 'On' : 'Off'}</button>`}
        </div>
        <div>${offline ? 'Offline' : on ? 'On' : 'Off'}${s ? ` since ${esc(when(s.last_changed))}` : ''}</div>
        ${dimmable ? `<label class="slider">Brightness<input type="range" min="1" max="100" value="${level}" data-change="brightness" data-entity="${esc(l.entity)}"><span>${level}%</span></label>` : ''}
        ${offline && l.fix ? `<div class="fix">${esc(l.fix)}</div>` : ''}
      </section>`;
    }).join('');
    const plugs = (c.plugs || []).map((p) => {
      const s = this._state(p.entity);
      const power = num(this._value(p.power_entity));
      return `<div class="switch-row tall"><span class="stack"><span>${esc(p.name)}</span>
        <span class="small muted">${s ? `${s.state === 'on' ? 'On' : s.state === 'off' ? 'Off' : 'Offline'} since ${esc(when(s.last_changed))}` : ''}${power === null ? '' : ` · ${power.toFixed(1)} W`}</span></span>
        ${s && s.state !== 'unavailable' ? switchButton(s.state === 'on', p.entity, p.name) : ''}</div>`;
    }).join('');
    const on = lights.filter((l) => this._state(l.entity)?.state === 'on').length;
    const down = lights.filter((l) => (this._state(l.entity)?.state ?? 'unavailable') === 'unavailable').length;
    const lede = `${on ? `${on} on` : 'All off'}${down ? ` · ${down} of ${lights.length} offline` : ''}`;
    const aside = `<button data-action="all-off" ${on ? '' : 'disabled'}>Turn all lights off</button>`;
    const body = `<div class="grid">${cards}
      ${plugs ? `<section class="card full" aria-label="Plugs"><h2>Plugs</h2>${plugs}</section>` : ''}
    </div>`;
    return ['Lights', esc(lede), aside, body];
  }
}

// ───────────────────────────── helpers ─────────────────────────────

// A Thread extended address as the number JSON gives for it in the neighbour
// tables (rounded to a double the same way), from "aa:bb:…" or base64.
function threadKey(address, base64 = false) {
  const hex = base64 ? [...atob(address)].map((ch) => ch.charCodeAt(0).toString(16).padStart(2, '0')).join('')
    : address.replace(/:/g, '');
  return Number(BigInt(`0x${hex}`));
}

// Battery devices not reporting, by the rule of the old dashboard's attention
// card (attention-card.yaml): a battery sensor without a number, the feeder aside.
function offlineSensors(hass) {
  return Object.values(hass.states)
    .filter((s) => s.entity_id.startsWith('sensor.') && s.attributes.device_class === 'battery'
      && !`${s.entity_id} ${s.attributes.friendly_name || ''}`.toLowerCase().includes('granary')
      && num(s.state) === null)
    .map((s) => (s.attributes.friendly_name || s.entity_id).replace(/ Battery$/, '').replace(/ Sensor$/, ''));
}

// "0.4", "12": Mbit/s to one decimal while small.
const mbit = (value) => (value < 10 ? value.toFixed(1) : value.toFixed(0));

// "1 h 20 min", "35 min"; '' for nothing.
function duration(ms) {
  const minutes = Math.round(ms / 60000);
  if (minutes < 1) return '';
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  return minutes % 60 ? `${h} h ${minutes % 60} min` : `${h} h`;
}

// A bar chart axis in minutes: "40 min", "1.5 h".
const minutesLabel = (v) => (v === 0 ? '0' : v < 60 ? `${Math.round(v)} min` : `${Math.round(v / 6) / 10} h`);

// Milliseconds of [[start, end], ...] that fall between from and to.
const onBetween = (runs, from, to) => runs.reduce((sum, [a, b]) => sum + Math.max(0, Math.min(b, to) - Math.max(a, from)), 0);

// 1.25 (hours, as history_stats gives them) -> "1 h 15 min"; '' under a minute.
const hoursText = (hours) => (num(hours) === null ? '' : duration(num(hours) * 3600000));

const dayFraction = () => {
  const now = new Date();
  return (now.getHours() * 3600 + now.getMinutes() * 60) / 86400;
};

const clock = (minutes) => {
  const m = Math.round(minutes); // a block ending 23:59:59 reads 24:00
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};

function dashboardPath() {
  return window.location.pathname.split('/')[1] || 'dashboard-laptop';
}

function pageUrl(page) {
  return `/${dashboardPath()}/${page}${window.location.search}`;
}

// HA's in-app navigation: no reload, same as clicking a view tab.
function navigate(page) {
  window.history.pushState(null, '', pageUrl(page));
  window.dispatchEvent(new CustomEvent('location-changed', { detail: { replace: false } }));
}

// A day's schedule blocks plus the setback gaps between them, in minutes.
function dayParts(blocks, setback) {
  const parts = [];
  let at = 0;
  for (const b of blocks) {
    const from = minutesOf(b.from);
    const to = minutesOf(b.to);
    // A gap under a minute is a block ending at 23:59:59, not a setback.
    if (from - at >= 1) parts.push({ from: at, to: from, target: setback, on: false });
    parts.push({ from, to, target: num(b.data?.target), on: true });
    at = to;
  }
  if (1440 - at >= 1) parts.push({ from: at, to: 1440, target: setback, on: false });
  return parts;
}

// 90 -> "1 h 30 min"; 60 -> "1 h"; 30 -> "30 min".
function minutesText(minutes) {
  if (minutes < 60) return `${minutes} min`;
  return minutes % 60 ? `${Math.floor(minutes / 60)} h ${minutes % 60} min` : `${minutes / 60} h`;
}

// A timer's duration attribute, "1:30:00", in minutes.
function durationMinutes(text) {
  const [h, m] = String(text || '').split(':').map(Number);
  return Number.isFinite(h) ? h * 60 + (m || 0) : null;
}

function switchButton(on, entity, name) {
  return `<button class="switch ${on ? 'on' : ''}" role="switch" aria-checked="${on}" aria-label="${esc(name)}"
    data-action="toggle" data-entity="${esc(entity)}"><span></span></button>`;
}

function lightButton(s, l) {
  const offline = !s || s.state === 'unavailable';
  const on = s?.state === 'on';
  return `<button class="light ${offline ? 'offline' : ''} ${on ? 'on' : ''}" data-action="toggle"
    data-entity="${esc(l.entity)}" ${offline ? 'disabled' : ''} aria-pressed="${on}">
    ${icon(l.icon || 'mdi:lightbulb')}<span class="light-name">${esc(l.name)}</span><span>${offline ? 'Offline' : on ? 'On' : 'Off'}</span></button>`;
}

function stat(value, unit, label) {
  return `<div><div class="mid">${esc(value)}${unit ? ` <span class="unit">${esc(unit)}</span>` : ''}</div><div class="note">${esc(label)}</div></div>`;
}

function legend(items) {
  return `<div class="legend">${items.map((s) => `<span><i style="background:${esc(s.colour)}"></i>${esc(s.name)}</span>`).join('')}</div>`;
}

function figure(title, extra, chart, full = true) {
  return `<figure class="card ${full ? 'full' : ''}"><div class="title-row wrap-row"><figcaption>${esc(title)}</figcaption>${extra}</div>${chart}</figure>`;
}

function dayLabels(dates) {
  const first = dates[0];
  const firstOfMonth = dates.findIndex((d, i) => i > 0 && d.getDate() === 1);
  const fmt = (d) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  return [fmt(first), firstOfMonth > 0 ? fmt(dates[firstOfMonth]) : '', 'Today'].filter(Boolean);
}

// Lines over time. `data` is { from, to, series: { id: [[ms, value], ...] } };
// `series` picks ids, colours and whether a line steps (setpoints) or slopes.
function lineChart(data, series, opts = {}) {
  const W = 1000;
  const H = 220;
  const { from, to } = data;
  const values = series.flatMap((s) => (data.series[s.id] || []).map(([, v]) => v)).filter((v) => v !== null);
  if (!values.length) return '<div class="chart-empty">No history for this period.</div>';
  let min = opts.min ?? Math.floor(Math.min(...values) - 0.5);
  let max = opts.max ?? Math.ceil(Math.max(...values) + 0.5);
  if (opts.min === 0 && opts.max === undefined) max = niceTop((Math.max(...values) * 1.08) / 3) * 3;
  if (max - min < 2 && opts.min === undefined) { min -= 1; max += 1; }
  // Whole-degree ranges split into thirds, so the axis labels come out round.
  if (opts.max === undefined && opts.min === undefined) while ((max - min) % 3) max += 1;
  const x = (t) => (((Math.min(Math.max(t, from), to) - from) / (to - from)) * W).toFixed(1);
  const y = (v) => (H - ((Math.min(Math.max(v, min), max) - min) / (max - min)) * H).toFixed(1);
  const lines = series.map((s) => {
    const pts = [];
    let prev = null;
    for (const [t, v] of data.series[s.id] || []) {
      if (v === null) continue;
      if (s.step && prev !== null) pts.push(`${x(t)},${y(prev)}`);
      pts.push(`${x(t)},${y(v)}`);
      prev = v;
    }
    // The last value holds until now (or the series' own end).
    if (prev !== null) pts.push(`${x(s.stopAt ?? to)},${y(prev)}`);
    return `<polyline points="${pts.join(' ')}" fill="none" stroke="${s.colour}" stroke-width="${s.width || 2.5}"
      ${s.dash ? 'stroke-dasharray="6 5"' : ''} stroke-linejoin="round" vector-effect="non-scaling-stroke"></polyline>`;
  }).join('');
  // Full-height shading behind the lines, for [start, end] spans in ms.
  const bands = (opts.bands || []).filter(([a, b]) => b > from && a < to).map(([a, b]) => {
    const left = Number(x(a));
    return `<rect x="${left}" y="0" width="${Math.max(Number(x(b)) - left, 1)}" height="${H}" fill="${BAND}"></rect>`;
  }).join('');
  const label = (v) => (opts.thousands && v >= 1000 ? `${Math.round(v / 1000)}k` : `${Math.round(v * 10) / 10}${opts.unit ?? ''}`);
  const yTicks = [max, min + ((max - min) * 2) / 3, min + (max - min) / 3, min];
  const ticks = [];
  if (opts.hours) {
    for (const hour of opts.hours) ticks.push([((hour / 24) * 100).toFixed(2), `${String(hour).padStart(2, '0')}:00`]);
  } else {
    const t = new Date(from);
    t.setMinutes(0, 0, 0);
    while (t.getTime() < to) {
      t.setHours(t.getHours() + 1);
      const step = (to - from) > 30 * 3600000 ? 12 : 4;
      if (t.getHours() % step === 0 && t.getTime() < to) {
        ticks.push([(((t.getTime() - from) / (to - from)) * 100).toFixed(2),
          t.getHours() === 0 ? t.toLocaleDateString('en-GB', { weekday: 'short' }) : hhmm(t)]);
      }
    }
  }
  const nowLine = opts.nowLine ? `<div class="now-line" style="left:${x(Date.now()) / 10}%"></div>` : '';
  return `<div class="chart">
    <div class="y-axis">${yTicks.map((v) => `<span>${esc(label(v))}</span>`).join('')}</div>
    <div class="plot-col">
      <div class="plot">
        <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="${esc(opts.label || '')}">${bands}${lines}</svg>
        ${nowLine}
      </div>
      <div class="x-axis">${ticks.map(([left, text]) => `<span style="left:${left}%">${esc(text)}</span>`).join('')}</div>
    </div>
  </div>`;
}

function niceTop(value) {
  const magnitude = 10 ** Math.floor(Math.log10(value || 1));
  const step = [1, 1.5, 2, 3, 4, 5, 6, 8, 10].find((m) => m * magnitude >= value);
  return step * magnitude;
}

// Stacked bars: each bar is { tip, parts: [{ v, colour }] }, scaled to the tallest.
// With `scale` (a value -> label function) the top is rounded up and the
// values get an axis on the left.
function barChart(bars, labels, height = 200, spaced = false, scale = null) {
  const tallest = Math.max(...bars.map((b) => b.parts.reduce((sum, p) => sum + p.v, 0)), 0);
  const top = (scale && tallest ? niceTop(tallest) : tallest) || 1;
  const chart = `<div class="bars ${spaced ? 'spaced' : ''} ${scale ? 'gridded' : ''}" style="height:${height}px">
    ${bars.map((b) => `<div class="bar" title="${esc(b.tip)}">${b.parts.slice().reverse()
      .map((p) => `<div style="height:${(p.v / top) * 100}%;background:${esc(p.colour)}"></div>`).join('')}</div>`).join('')}
  </div>
  <div class="bar-labels ${spaced ? 'even' : ''}">${labels.map((l) => `<span>${esc(l)}</span>`).join('')}</div>`;
  if (!scale) return chart;
  return `<div class="chart">
    <div class="y-axis" style="height:${height}px">${[top, top / 2, 0].map((v) => `<span>${esc(scale(v))}</span>`).join('')}</div>
    <div class="plot-col">${chart}</div>
  </div>`;
}

function loadFonts() {
  if (document.querySelector('link[data-laptop-dashboard-fonts]')) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = FONTS;
  link.dataset.laptopDashboardFonts = '';
  document.head.appendChild(link);
}

const STYLES = `
  :host { display: block; }
  * { box-sizing: border-box; }
  ha-icon { --mdc-icon-size: 18px; display: inline-flex; flex: none; }
  .page { min-height: 100vh; background: ${C.ground}; color: ${C.ink};
    font-family: 'Schibsted Grotesk', system-ui, sans-serif; }
  .wrap { max-width: 1440px; margin: 0 auto; padding: 24px; display: flex; flex-wrap: wrap; gap: 24px; align-items: flex-start; }
  a { color: ${C.accent}; text-decoration: none; }
  a:hover { color: ${C.accentDark}; }
  :focus-visible { outline: 3px solid ${C.accent}; outline-offset: 2px; }

  nav { flex: 1 1 200px; max-width: 220px; display: flex; flex-direction: column; gap: 2px; position: sticky; top: 24px; }
  .brand { font-size: 20px; font-weight: 700; padding: 8px 12px 16px; }
  nav a { display: flex; align-items: center; gap: 12px; min-height: 44px; padding: 0 12px; border-radius: 10px;
    color: ${C.ink}; font-size: 16px; font-weight: 500; }
  nav a:hover { background: ${C.faint}; color: ${C.ink}; }
  nav a.here { background: ${C.accentSoft}; color: ${C.accentDark}; font-weight: 600; }

  main { flex: 999 1 560px; min-width: 0; display: flex; flex-direction: column; gap: 20px; }
  .head { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: flex-end; gap: 8px 24px; padding-top: 8px; }
  .titles { display: flex; flex-direction: column; gap: 4px; }
  h1 { margin: 0; font-size: 32px; font-weight: 700; letter-spacing: -0.5px; }
  .lede { font-size: 17px; }
  .when { font-size: 16px; color: ${C.muted}; }
  .when strong { color: ${C.ink}; font-weight: 600; }
  .alert-text { color: ${C.alertFg}; font-weight: 600; }
  a.alert-text:hover { color: ${C.alertFg}; text-decoration: underline; }

  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(var(--min, 300px), 100%), 1fr)); gap: 16px; }
  .card { margin: 0; background: ${C.card}; border-radius: 18px; padding: 20px; display: flex; flex-direction: column; gap: 10px; min-width: 0; }
  .card.full, .grid.full { grid-column: 1 / -1; }
  .card.quiet { background: ${C.faint}; }
  h2, figcaption { margin: 0; font-size: 18px; font-weight: 600; }
  .title-row { display: flex; justify-content: space-between; align-items: center; gap: 8px 16px; }
  .wrap-row { flex-wrap: wrap; }
  .more { font-size: 14px; font-weight: 600; }
  .muted { color: ${C.muted}; }
  .note { font-size: 14px; color: ${C.muted}; }
  .small { font-size: 13px; }
  .strong { font-weight: 600; font-size: 16px; }
  .center { text-align: center; }
  h2.spaced { margin-top: 10px; }
  .row.here { font-weight: 600; }
  .target .muted { white-space: nowrap; letter-spacing: 0; }
  .prose { font-size: 15px; line-height: 1.5; max-width: 760px; }
  .stack { display: flex; flex-direction: column; }
  .big { font-size: 44px; font-weight: 600; letter-spacing: -1px; line-height: 1.1; }
  .mid { font-size: 30px; font-weight: 600; letter-spacing: -0.5px; line-height: 1.15; }
  .unit { font-size: 16px; font-weight: 500; color: ${C.muted}; letter-spacing: 0; }
  .lines { font-size: 15px; line-height: 1.45; }
  .quad { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px 16px; }
  .row { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; min-height: 40px;
    border-top: 1px solid ${C.line}; padding-top: 8px; font-size: 15px; }
  h2 + .row { border-top: none; }
  .row .value { font-size: 18px; font-weight: 600; white-space: nowrap; }
  .row .right { text-align: right; }
  .hum { display: inline-block; width: 52px; text-align: right; font-size: 15px; font-weight: 400; color: ${C.muted}; }
  .pill { font-size: 13px; font-weight: 600; padding: 3px 10px; border-radius: 10px; background: ${C.faint}; color: ${C.muted}; white-space: nowrap; }
  .pill.on { background: ${C.accentSoft}; color: ${C.accentDark}; }
  .pill.good { background: ${C.goodBg}; color: ${C.goodFg}; }
  .pill.bad { background: ${C.alertBg}; color: ${C.alertFg}; }
  .meter { height: 10px; border-radius: 5px; background: ${C.faint}; overflow: hidden; }
  .meter div { height: 100%; background: ${C.water}; border-radius: 5px; }

  button { font: 600 15px 'Schibsted Grotesk', system-ui, sans-serif; color: ${C.ink}; cursor: pointer;
    min-height: 44px; padding: 0 16px; border-radius: 12px; border: 1px solid ${C.control}; background: ${C.card}; }
  button:hover { background: ${C.faint}; }
  button.primary { background: ${C.accent}; border-color: ${C.accent}; color: #FFFFFF; }
  button.primary:hover { background: ${C.accentDark}; }
  button:disabled { opacity: .4; cursor: default; }
  button:active:not(:disabled) { filter: brightness(.92); }
  .pair { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
  .trio { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
  .trio button { padding: 0 8px; }
  .round { width: 48px; height: 48px; border-radius: 24px; padding: 0; font-size: 24px; font-weight: 500; background: ${C.ground}; }
  .stepper { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .stepper.big .round { width: 56px; height: 56px; border-radius: 28px; font-size: 28px; }
  .target { text-align: center; }
  .target .muted { font-size: 14px; }
  .target-value { font-size: 48px; font-weight: 600; letter-spacing: -1px; line-height: 1; color: ${C.heat}; }
  .stepper.big .target-value { font-size: 64px; letter-spacing: -2px; }
  .target-value.pending { opacity: .6; }

  .switch { flex: none; width: 46px; height: 28px; min-height: 0; border-radius: 14px; border: none; padding: 3px;
    background: #C3CAD0; display: flex; justify-content: flex-start; }
  .switch.on { background: ${C.accent}; justify-content: flex-end; }
  .switch:hover { background: #B3BBC2; }
  .switch.on:hover { background: ${C.accentDark}; }
  .switch span { width: 22px; height: 22px; border-radius: 11px; background: #FFFFFF; box-shadow: 0 1px 2px rgba(0,0,0,.25); }
  .switch-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 44px;
    border-top: 1px solid ${C.line}; font-size: 15px; }
  .switch-row.tall { min-height: 56px; font-size: 16px; }
  h2 + .switch-row { border-top: none; }
  .switch-row.boxed { border: none; background: ${C.card}; border-radius: 12px; padding: 0 14px; }
  .two-col { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(280px, 100%), 1fr)); gap: 0 32px; }

  .light { display: flex; align-items: center; gap: 10px; padding: 0 12px; font-weight: 500; text-align: left; }
  .light span:last-child { font-size: 14px; color: ${C.muted}; }
  .light.on { border-color: ${C.heat}; }
  .light.on span:last-child { color: ${C.heat}; }
  .light.offline, .light.offline:disabled { opacity: 1; background: ${C.alertBg}; color: ${C.alertFg}; border-color: ${C.alertLine}; }
  .light.offline span:last-child { color: ${C.alertFg}; }
  .light-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .light-card.offline { box-shadow: inset 0 0 0 1px ${C.alertLine}; }
  .light-card.offline .light-title { color: ${C.alertFg}; }
  .light-card.on .light-title ha-icon { color: ${C.heat}; }
  .light-title { display: flex; align-items: center; gap: 12px; color: ${C.grey}; }
  .light-title h2 { color: ${C.ink}; }
  .fix { background: ${C.alertBg}; color: ${C.alertFg}; border-radius: 12px; padding: 12px 14px; font-size: 14px; line-height: 1.45; }
  .slider { display: flex; align-items: center; gap: 12px; font-size: 14px; color: ${C.muted}; }
  .slider input { flex: 1; accent-color: ${C.accent}; }
  .slider span { width: 40px; text-align: right; color: ${C.ink}; }

  .device { box-shadow: inset 4px 0 0 var(--tone); }
  .rate { display: flex; align-items: center; gap: 8px; font-size: 16px; }
  .rate input { width: 110px; min-height: 44px; padding: 0 12px; border: 1px solid ${C.control}; border-radius: 10px;
    font: 500 18px 'Schibsted Grotesk', system-ui, sans-serif; color: ${C.ink}; }

  .legend { display: flex; flex-wrap: wrap; gap: 6px 16px; font-size: 14px; }
  .legend span { display: flex; align-items: center; gap: 6px; }
  .legend i { width: 12px; height: 12px; border-radius: 3px; }
  .chart { display: flex; gap: 10px; }
  .y-axis { display: flex; flex-direction: column; justify-content: space-between; height: 220px; width: 44px;
    font-size: 12px; color: ${C.muted}; text-align: right; }
  .y-axis span { line-height: 1; }
  .plot-col { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 6px; }
  .plot { position: relative; height: 220px; border-top: 1px solid ${C.faint}; border-bottom: 1px solid ${C.control};
    background: linear-gradient(${C.faint}, ${C.faint}) 0 33.3% / 100% 1px no-repeat,
      linear-gradient(${C.faint}, ${C.faint}) 0 66.6% / 100% 1px no-repeat; }
  .plot svg { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; }
  .now-line { position: absolute; top: 0; bottom: 0; border-left: 2px dashed ${C.grey}; }
  .x-axis { position: relative; height: 16px; font-size: 12px; color: ${C.muted}; }
  .x-axis span { position: absolute; transform: translateX(-50%); white-space: nowrap; }
  .chart-empty { height: 160px; display: flex; align-items: center; justify-content: center; color: ${C.muted};
    border: 2px dashed ${C.control}; border-radius: 12px; font-size: 15px; }
  .bars { display: flex; align-items: flex-end; gap: 3px; border-bottom: 1px solid ${C.control}; }
  .bars.spaced { gap: 14px; }
  .bars.gridded { border-top: 1px solid ${C.faint};
    background: linear-gradient(${C.faint}, ${C.faint}) 0 50% / 100% 1px no-repeat; }
  .bar { flex: 1; height: 100%; display: flex; flex-direction: column; justify-content: flex-end; min-width: 0; }
  .bar div:last-child { border-radius: 3px 3px 0 0; }
  .bar-labels { display: flex; justify-content: space-between; font-size: 12px; color: ${C.muted}; }
  .bar-labels.even { gap: 14px; }
  .bar-labels.even span { flex: 1; text-align: center; }

  .day { display: flex; align-items: center; gap: 14px; }
  .day-name { width: 44px; font-size: 15px; }
  .day.today .day-name { font-weight: 700; }
  .week-bar { position: relative; flex: 1; display: flex; height: 34px; border-radius: 8px; overflow: hidden; background: ${C.faint}; }
  .block { display: flex; align-items: center; padding-left: 8px; font-size: 13px; font-weight: 600; color: ${C.muted};
    border-right: 2px solid ${C.card}; white-space: nowrap; overflow: hidden; }
  .block.mild { background: #F6DCC8; color: ${C.ink}; }
  .block.warm { background: #F2C4A3; color: ${C.ink}; }
  .week-bar .now { position: absolute; top: 0; bottom: 0; width: 2px; background: ${C.ink}; }
  .hours { display: flex; justify-content: space-between; margin-left: 58px; font-size: 12px; color: ${C.muted}; }

  h3 { margin: 6px 0 0; font-size: 15px; font-weight: 600; }
  .mesh-map { position: relative; height: 340px; margin: 4px 0 8px; }
  .mesh-map svg { position: absolute; inset: 0; width: 100%; height: 100%; }
  .mesh-node { position: absolute; transform: translate(-50%, -50%); display: flex; flex-direction: column; align-items: center;
    padding: 8px 14px; border-radius: 12px; background: ${C.card}; border: 2px solid ${C.control}; text-align: center; white-space: nowrap; }
  .mesh-node span { font-size: 13px; color: ${C.muted}; }
  .mesh-node.leader { border-color: ${C.accent}; }
  .mesh-node.off { border-color: ${C.alertLine}; background: ${C.alertBg}; color: ${C.alertFg}; }
  .mesh-tag { position: absolute; transform: translate(-50%, -50%); font-size: 12px; padding: 1px 6px; border-radius: 6px;
    background: ${C.card}; color: ${C.muted}; white-space: nowrap; }
  .mesh-row { display: grid; grid-template-columns: minmax(150px, 2fr) repeat(4, minmax(90px, 1fr)) 60px; gap: 4px 12px;
    align-items: center; min-height: 48px; border-top: 1px solid ${C.line}; padding: 6px 0; }
  .mesh-row.off .strong { color: ${C.alertFg}; }
  .mesh-links { display: none; }
  .dot { display: inline-block; width: 9px; height: 9px; border-radius: 5px; margin-right: 6px; }
  .split-top { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: flex-end; gap: 16px 40px; }
  .split-stats { display: flex; flex-wrap: wrap; gap: 12px 40px; }
  .seg { position: absolute; top: 0; bottom: 0; background: ${C.accent}; border-radius: 3px; }
  .day-total { width: 84px; text-align: right; font-size: 14px; color: ${C.muted}; white-space: nowrap; }
  .steam-hours { margin-right: 98px; }

  /* Phone: no sidebar, one column, the phone design's Home. */
  .phone .wrap { display: block; padding: 20px 16px 40px; }
  .phone main { gap: 16px; }
  .phone h1 { font-size: 30px; }
  .phone .head { align-items: flex-start; flex-direction: column; gap: 4px; padding: 0 4px; }
  .phone .card { padding: 16px; }
  .phone .big { font-size: 40px; }
  .phone .plot, .phone .y-axis { height: 180px; }
  .phone .y-axis { width: 36px; }
  .phone .bars { gap: 2px; }
  .phone .bars.spaced { gap: 6px; }
  .phone .bar-labels.even { gap: 6px; }
  .phone .stepper.big .target-value { font-size: 56px; }
  .phone .day { gap: 8px; }
  .phone .week-bar .block { padding-left: 4px; font-size: 11px; }
  .phone .mid { font-size: 26px; }
  .phone .mesh-map { height: 300px; }
  .phone .mesh-node { padding: 6px 10px; font-size: 14px; white-space: normal; max-width: 130px; }
  .phone .mesh-node span { font-size: 11px; }
  .phone .mesh-tag, .phone .mesh-row .empty { display: none; }
  .phone .mesh-links { display: block; }
  .phone .mesh-row { grid-template-columns: 1fr 1fr; }
  .phone .mesh-row > :first-child { grid-column: 1 / -1; }
  .phone .day-name { width: 36px; }
  .phone .hours { margin-left: 44px; }
  .phone .day-total { width: 64px; font-size: 13px; }
  .phone .steam-hours { margin-right: 72px; }
  .back { display: inline-flex; align-items: center; min-height: 44px; font-size: 16px; font-weight: 600; margin: -8px 0 0; }
  .column { display: flex; flex-direction: column; gap: 12px; }
  .section { margin: 8px 4px 0; font-size: 13px; font-weight: 600; letter-spacing: .08em; text-transform: uppercase; color: ${C.muted}; }
  .title-link { font-size: 17px; font-weight: 600; min-height: 44px; display: inline-flex; align-items: center; }
  .today-bar .week-bar { height: 28px; }
  .edges { position: relative; height: 16px; margin-top: 4px; font-size: 12px; color: ${C.muted}; }
  .edges span { position: absolute; }
  .light-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
  .light-grid .light { min-height: 52px; border-radius: 14px; }
  .rooms3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 0 12px; padding: 4px 16px; }
  .rooms3 .room { display: flex; flex-direction: column; gap: 2px; padding: 12px 0; }
  .rooms3 .room-temp { font-size: 24px; font-weight: 600; }
  .house { display: block; padding: 0; }
  .house-row { display: flex; align-items: center; gap: 14px; min-height: 64px; padding: 0 16px; color: ${C.ink}; border-top: 1px solid ${C.line}; }
  .house-row:first-child { border-top: none; }
  .house-row:hover { color: ${C.ink}; background: ${C.faint}; }
  .house-row ha-icon { color: ${C.accent}; }
  .grow { flex: 1; min-width: 0; }
  .clip { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

  @media (max-width: 700px) {
    .wrap { padding: 16px; }
    nav { position: static; max-width: none; flex-direction: row; flex-wrap: wrap; }
    .brand { display: none; }
  }
`;

customElements.define('laptop-dashboard-card', LaptopDashboardCard);
window.customCards = window.customCards || [];
window.customCards.push({
  type: 'laptop-dashboard-card',
  name: 'Laptop dashboard',
  description: 'One page of the laptop dashboard: home, heating, cat, energy, appliances, network or lights.',
});
