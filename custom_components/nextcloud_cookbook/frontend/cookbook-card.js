/* Nextcloud Cookbook card for Home Assistant.
 *
 *   type: custom:cookbook-card
 *   title: Receptek            # optional
 *   category: Leves            # optional, initial category filter
 *   config_entry_id: ...       # optional, if you have more than one cookbook
 *
 * Talks only to the nextcloud_cookbook integration's actions, so it needs no
 * credentials of its own. LighterHA renders the same card config natively.
 */
(function () {
  "use strict";

  const VERSION = "1.1.0";
  const DOMAIN = "nextcloud_cookbook";

  const STRINGS = {
    en: {
      title: "Recipes", search: "Search recipes", all: "All", none: "Uncategorised",
      empty: "No recipes match.", loading: "Loading…", back: "Back",
      ingredients: "Ingredients", steps: "Steps", tools: "Tools", nutrition: "Nutrition",
      prep: "Prep", cook: "Cook", total: "Total", serves: "Serves", amount: "Amount", source: "Source",
      open_nc: "Open in Nextcloud", reload: "Reload", failed: "Could not load recipes",
      count: "{n} recipes", min: "min", h: "h", today: "Recipe of the day", surprise: "Surprise me",
      cook_mode: "Cooking mode", close: "Close", prev: "Previous", next: "Next", done: "Done",
    },
    hu: {
      title: "Receptek", search: "Receptek keresése", all: "Mind", none: "Kategória nélkül",
      empty: "Nincs találat.", loading: "Betöltés…", back: "Vissza",
      ingredients: "Hozzávalók", steps: "Elkészítés", tools: "Eszközök", nutrition: "Tápérték",
      prep: "Előkészítés", cook: "Főzés", total: "Összesen", serves: "Adag", amount: "Mennyiség", source: "Forrás",
      open_nc: "Megnyitás a Nextcloudban", reload: "Frissítés", failed: "Nem sikerült betölteni a recepteket",
      count: "{n} recept", min: "perc", h: "óra", today: "A nap receptje", surprise: "Lepj meg",
      cook_mode: "Főzés mód", close: "Bezárás", prev: "Előző", next: "Következő", done: "Kész",
    },
  };

  const fold = (s) =>
    String(s || "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase();

  const esc = (s) =>
    String(s == null ? "" : s).replace(/[&<>"']/g, (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

  /* ---- Ingredient scaling (kept in step with LighterHA's ES5 copy) ----
     Scales the amount at the start of a line: "200 g", "1,5 dl", "1/2 tk",
     "1 1/2", "½", "2-3 gerezd", "kb. 20 dkg". Anything after it is untouched. */
  const FRAC_CH = { "½": 1 / 2, "¼": 1 / 4, "¾": 3 / 4, "⅓": 1 / 3, "⅔": 2 / 3, "⅛": 1 / 8 };
  const NUM = "(?:\\d+\\s+\\d+/\\d+|\\d+/\\d+|\\d+(?:[.,]\\d+)?(?:\\s*[½¼¾⅓⅔⅛])?|[½¼¾⅓⅔⅛])";
  const LEAD = new RegExp("^(\\s*(?:kb\\.?|cca\\.?|ca\\.?|approx\\.?|~)?\\s*)(" + NUM + ")(?:(\\s*[-–]\\s*)(" + NUM + "))?", "i");

  function parseNum(s) {
    s = s.trim();
    let m = s.match(/^(\d+)\s+(\d+)\/(\d+)$/);
    if (m) return +m[1] + m[2] / m[3];
    m = s.match(/^(\d+)\/(\d+)$/);
    if (m) return m[1] / m[2];
    m = s.match(/^(\d+(?:[.,]\d+)?)?\s*([½¼¾⅓⅔⅛])?$/);
    if (m) return (m[1] ? parseFloat(m[1].replace(",", ".")) : 0) + (m[2] ? FRAC_CH[m[2]] : 0);
    return NaN;
  }

  function fmtNum(v, comma, frac) {
    if (frac) {
      const whole = Math.floor(v + 1e-9), rest = v - whole;
      const opts = [[0, ""], [1 / 4, "¼"], [1 / 3, "⅓"], [1 / 2, "½"], [2 / 3, "⅔"], [3 / 4, "¾"], [1, ""]];
      for (const [f, ch] of opts) {
        if (Math.abs(rest - f) < 0.04) {
          const w = f === 1 ? whole + 1 : whole;
          return ch ? (w ? w + ch : ch) : String(w);
        }
      }
    }
    const r = v >= 10 ? Math.round(v) : v >= 1 ? Math.round(v * 10) / 10 : Math.round(v * 100) / 100;
    const s = String(r);
    return comma ? s.replace(".", ",") : s;
  }

  function scaleLine(text, factor, lang) {
    if (factor === 1) return text;
    const m = String(text).match(LEAD);
    if (!m) return text;
    const frac = /[\/½¼¾⅓⅔⅛]/.test(m[2] + (m[4] || ""));
    const comma = /\d,\d/.test(m[0]) || (!/\d\.\d/.test(m[0]) && lang === "hu");
    const a = parseNum(m[2]);
    if (!isFinite(a) || a <= 0) return text;
    let out = m[1] + fmtNum(a * factor, comma, frac);
    if (m[4]) {
      const b = parseNum(m[4]);
      out += m[3] + (isFinite(b) ? fmtNum(b * factor, comma, frac) : m[4]);
    }
    return out + text.slice(m[0].length);
  }

  /* ---- Per-recipe progress (ticks, servings) kept for the rest of the day ---- */
  const today = () => new Date().toDateString();
  function loadProgress(id) {
    try {
      const p = JSON.parse(localStorage.getItem("cookbook:" + id) || "null");
      if (p && p.d === today()) return p;
    } catch (e) { /* storage blocked */ }
    return { d: today(), ing: [], tools: [], steps: [], n: null };
  }
  function saveProgress(id, p) {
    try {
      const empty = !p.ing.length && !p.tools.length && !p.steps.length && p.n == null;
      if (empty) localStorage.removeItem("cookbook:" + id);
      else localStorage.setItem("cookbook:" + id, JSON.stringify(p));
    } catch (e) { /* storage blocked */ }
  }

  const STYLE = `
    :host { display: block; }
    ha-card { overflow: hidden; }
    .wrap { container-type: inline-size; }
    .head { display: flex; align-items: center; gap: 4px; padding: 12px 8px 4px 16px; }
    .head h1 { flex: 1; margin: 0; font-size: 1.25em; font-weight: 500; }
    .count { color: var(--secondary-text-color); font-size: .85em; margin-right: 4px; }
    .bar { padding: 8px 16px; }
    input[type=search] {
      width: 100%; box-sizing: border-box; padding: 10px 12px; font: inherit;
      border-radius: 10px; border: 1px solid var(--divider-color);
      background: var(--secondary-background-color, var(--card-background-color));
      color: var(--primary-text-color);
    }
    .chips { display: flex; gap: 6px; overflow-x: auto; padding: 4px 16px 10px; scrollbar-width: none; }
    .chip {
      flex: none; padding: 6px 12px; border-radius: 16px; cursor: pointer; font: inherit; font-size: .9em;
      border: 1px solid var(--divider-color); background: none; color: var(--primary-text-color);
    }
    .chip[aria-pressed=true] { background: var(--primary-color); border-color: var(--primary-color); color: var(--text-primary-color, #fff); }
    .chip small { opacity: .7; margin-left: 4px; }
    .rotd { display: flex; align-items: center; gap: 12px; width: calc(100% - 32px); margin: 0 16px 12px; padding: 0; border: 0; border-radius: 12px; overflow: hidden; cursor: pointer; text-align: left; font: inherit; color: inherit; background: var(--secondary-background-color, rgba(127,127,127,.08)); }
    .rotd .ph { flex: none; width: 112px; height: 84px; background: rgba(127,127,127,.15) center / cover no-repeat; display: flex; align-items: center; justify-content: center; }
    .rotd small { display: block; color: var(--primary-color); font-size: .8em; font-weight: 500; text-transform: uppercase; letter-spacing: .04em; }
    .rotd b { display: block; font-weight: 500; font-size: 1.1em; margin-top: 2px; }
    .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 10px; padding: 0 16px 16px; }
    .tile { cursor: pointer; border-radius: 12px; overflow: hidden; background: var(--secondary-background-color, rgba(127,127,127,.08)); border: 0; padding: 0; text-align: left; color: inherit; font: inherit; }
    .tile .ph { aspect-ratio: 4 / 3; background: rgba(127,127,127,.15) center / cover no-repeat; display: flex; align-items: center; justify-content: center; color: var(--secondary-text-color); }
    .ph ha-icon { --mdc-icon-size: 40px; opacity: .5; }
    .tile .nm { padding: 8px 10px 10px; font-size: .95em; line-height: 1.25; }
    .tile .ct { display: block; color: var(--secondary-text-color); font-size: .8em; margin-top: 2px; }
    .msg { padding: 24px 16px; color: var(--secondary-text-color); text-align: center; }
    .more { display: block; margin: 0 16px 16px; width: calc(100% - 32px); }
    button.btn { font: inherit; padding: 8px 14px; border-radius: 10px; cursor: pointer; border: 1px solid var(--divider-color); background: none; color: var(--primary-color); }
    button.btn.primary { background: var(--primary-color); border-color: var(--primary-color); color: var(--text-primary-color, #fff); }
    .hero { width: 100%; max-height: 360px; object-fit: cover; display: block; background: rgba(127,127,127,.15); }
    .top { display: flex; align-items: center; gap: 8px; padding: 10px 12px; }
    .top .sp { flex: 1; }
    h2 { margin: 4px 16px 8px; font-size: 1.5em; font-weight: 500; line-height: 1.2; }
    .meta { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 0 16px 8px; }
    .meta span { padding: 4px 10px; border-radius: 12px; background: var(--secondary-background-color, rgba(127,127,127,.1)); font-size: .9em; }
    .meta .srv { display: inline-flex; align-items: center; gap: 2px; padding: 0 2px 0 10px; }
    .srv button { width: 32px; height: 32px; border: 0; border-radius: 50%; background: none; color: var(--primary-color); font: inherit; font-size: 1.3em; line-height: 1; cursor: pointer; }
    .srv b { min-width: 1.6em; text-align: center; font-weight: 500; }
    .srv.changed b { color: var(--primary-color); }
    .desc { padding: 0 16px; color: var(--secondary-text-color); white-space: pre-line; }
    .cols { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 2fr); gap: 0 24px; padding: 0 16px 16px; }
    @container (max-width: 600px) { .cols { grid-template-columns: 1fr; } }
    h3 { font-size: 1.1em; font-weight: 500; margin: 18px 0 8px; }
    ul.ing { list-style: none; margin: 0; padding: 0; }
    ul.ing li { padding: 8px 0; border-bottom: 1px solid var(--divider-color); cursor: pointer; display: flex; gap: 10px; font-size: 1.05em; }
    ul.ing li::before { content: ""; flex: none; width: 18px; height: 18px; margin-top: 2px; border: 2px solid var(--secondary-text-color); border-radius: 4px; box-sizing: border-box; }
    ul.ing li.done { color: var(--secondary-text-color); text-decoration: line-through; }
    ul.ing li.done::before { background: var(--primary-color); border-color: var(--primary-color); }
    ol.steps { margin: 0; padding: 0; list-style: none; }
    ol.steps li { position: relative; padding: 8px 0 12px 40px; cursor: pointer; font-size: 1.05em; line-height: 1.45; }
    ol.steps li .n { position: absolute; left: 0; top: 6px; width: 28px; height: 28px; border-radius: 50%; background: var(--primary-color); color: var(--text-primary-color, #fff); display: flex; align-items: center; justify-content: center; font-size: .85em; }
    ol.steps li.done { opacity: .45; }
    ol.steps li.sec { padding-left: 0; font-weight: 500; cursor: default; }
    .links { padding: 0 16px 16px; display: flex; flex-wrap: wrap; gap: 16px; }
    .links a { color: var(--primary-color); }

    /* Cooking mode: one step at a time, readable from across the kitchen. */
    .cook { position: fixed; inset: 0; z-index: 1000; display: flex; flex-direction: column;
      background: var(--primary-background-color, #111); color: var(--primary-text-color); }
    .cook .ctop { display: flex; align-items: center; gap: 8px; padding: 10px 12px; padding-top: max(10px, env(safe-area-inset-top)); border-bottom: 1px solid var(--divider-color); }
    .cook .ctop .t { flex: 1; min-width: 0; font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .cook .pos { color: var(--secondary-text-color); font-variant-numeric: tabular-nums; }
    .cook .body { flex: 1; overflow-y: auto; padding: 24px max(24px, 6vw); display: flex; flex-direction: column; justify-content: center; }
    .cook .sec { color: var(--primary-color); font-weight: 500; text-transform: uppercase; letter-spacing: .05em; margin-bottom: 12px; }
    .cook .step { font-size: clamp(24px, 4.2vw, 46px); line-height: 1.35; }
    .cook ul.ing { font-size: clamp(20px, 2.6vw, 30px); align-self: stretch; }
    .cook ul.ing li::before { width: 24px; height: 24px; margin-top: 6px; }
    .cook .cbot { display: flex; gap: 12px; padding: 12px; padding-bottom: max(12px, env(safe-area-inset-bottom)); border-top: 1px solid var(--divider-color); }
    .cook .cbot .btn { flex: 1; padding: 18px; font-size: 1.2em; }
    .cook .bar2 { height: 4px; background: var(--divider-color); }
    .cook .bar2 i { display: block; height: 100%; background: var(--primary-color); transition: width .2s; }
  `;

  class CookbookCard extends HTMLElement {
    constructor() {
      super();
      this.attachShadow({ mode: "open" });
      this._key = Math.random().toString(36).slice(2);
      this._recipes = null;
      this._categories = [];
      this._today = null;
      this._query = "";
      this._category = null;
      this._shown = 60;
      this._recipe = null;
      this._progress = null;
      this._cook = null; // { i: step index, ing: bool } while cooking mode is open
      this._lastId = null;
      this._error = null;
      this._wake = null;
      this._onPop = () => this._popState();
      this._onVis = () => { if (!document.hidden) this._syncWake(); };
      this._onKey = (e) => this._cookKey(e);
    }

    connectedCallback() {
      window.addEventListener("popstate", this._onPop);
      document.addEventListener("visibilitychange", this._onVis);
      document.addEventListener("keydown", this._onKey);
    }

    disconnectedCallback() {
      window.removeEventListener("popstate", this._onPop);
      document.removeEventListener("visibilitychange", this._onVis);
      document.removeEventListener("keydown", this._onKey);
      this._releaseWake();
    }

    static getStubConfig() { return { type: "custom:cookbook-card" }; }

    setConfig(config) {
      this._config = Object.assign({}, config || {});
      this._category = this._config.category || null;
      this._render();
    }

    set hass(hass) {
      const first = !this._hass;
      this._hass = hass;
      if (first) this._load();
    }

    getCardSize() { return this._recipe ? 12 : 8; }
    getGridOptions() { return { columns: 12, min_columns: 6, rows: "auto" }; }

    _lang() {
      return String((this._config && this._config.language) ||
        (this._hass && ((this._hass.locale && this._hass.locale.language) || this._hass.language)) || "en").slice(0, 2);
    }

    _t(key, n) {
      const dict = STRINGS[this._lang()] || STRINGS.en;
      return (dict[key] || STRINGS.en[key] || key).replace("{n}", n);
    }

    async _call(service, data) {
      if (this._config.config_entry_id) data = Object.assign({ config_entry_id: this._config.config_entry_id }, data);
      const res = await this._hass.connection.sendMessagePromise({
        type: "call_service", domain: DOMAIN, service, service_data: data, return_response: true,
      });
      return res.response;
    }

    async _load() {
      this._error = null;
      this._render();
      try {
        const res = await this._call("search", {});
        this._recipes = res.recipes.map((r) => Object.assign(r, { _f: fold([r.name, r.category].concat(r.keywords || []).join(" ")) }));
        this._categories = res.categories || [];
        this._today = res.recipe_of_the_day || null;
      } catch (e) {
        this._error = (e && e.message) || String(e);
      }
      this._render();
    }

    /* ---- navigation: the browser's Back closes cooking mode, then the recipe ---- */

    _push(state) {
      history.pushState(Object.assign({ cookbook: this._key }, state), "");
    }

    _ours() {
      const s = history.state;
      return s && s.cookbook === this._key ? s : null;
    }

    _popState() {
      const s = this._ours();
      if (!this._recipe) {
        if (s && s.id) this._open(s.id, false);
        return;
      }
      if (!s || !s.id) { this._closeRecipe(); return; }
      if (String(s.id) !== String(this._recipe.id)) { this._open(s.id, false); return; }
      if (s.cook && !this._cook) this._cook = { i: 0, ing: false };
      if (!s.cook && this._cook) this._cook = null;
      this._render();
      this._syncWake();
    }

    _back() {
      // Undo our own history entry when it's the current one; otherwise just close.
      const s = this._ours();
      if (s && (this._cook ? s.cook : s.id)) { history.back(); return; }
      if (this._cook) { this._cook = null; this._render(); this._syncWake(); }
      else this._closeRecipe();
    }

    async _open(id, push = true) {
      id = String(id);
      this._lastId = id;
      this._cook = null;
      this._recipe = { id, _loading: true };
      this._progress = loadProgress(id);
      if (push) this._push({ id });
      this._render();
      this.scrollIntoView({ block: "start" });
      const width = Math.min(1600, Math.round((this.clientWidth || 800) * (window.devicePixelRatio || 1)));
      try {
        const r = await this._call("get_recipe", { recipe_id: id, image_width: Math.max(320, width) });
        if (!this._recipe || this._recipe.id !== id) return;
        this._recipe = r;
      } catch (e) {
        if (!this._recipe || this._recipe.id !== id) return;
        this._recipe = { id, _error: (e && e.message) || String(e) };
      }
      this._render();
      this._syncWake();
    }

    _closeRecipe() {
      this._recipe = null;
      this._cook = null;
      this._render();
      this._syncWake();
      // Back where we were in the list. Deferred: the browser and HA may also
      // move the scroll position while handling the history step.
      const id = this._lastId;
      const go = () => {
        const tile = id && !this._recipe && this.shadowRoot.querySelector(`.tile[data-id="${CSS.escape(id)}"]`);
        if (tile) tile.scrollIntoView({ block: "center" });
      };
      go();
      setTimeout(go, 120);
    }

    _surprise() {
      const list = this._filtered();
      if (list.length) this._open(list[Math.floor(Math.random() * list.length)].id);
    }

    /* ---- keep the screen on while a recipe is open ---- */

    async _syncWake() {
      const want = !!(this._recipe && !this._recipe._loading && !document.hidden);
      if (!want) { this._releaseWake(); return; }
      if (this._wake || !navigator.wakeLock) return;
      try {
        this._wake = await navigator.wakeLock.request("screen");
        this._wake.addEventListener("release", () => { this._wake = null; });
      } catch (e) { /* not allowed (battery saver, insecure origin) */ }
    }

    _releaseWake() {
      if (this._wake) { this._wake.release().catch(() => {}); this._wake = null; }
    }

    /* ---- servings ---- */

    _baseYield() {
      const y = parseFloat(this._recipe && this._recipe.yield);
      return y > 0 ? y : null;
    }

    _factor() {
      const p = this._progress, base = this._baseYield();
      if (!p || p.n == null) return 1;
      return base ? p.n / base : p.n;
    }

    _setServings(dir) {
      const base = this._baseYield();
      const p = this._progress;
      if (base) {
        const cur = p.n == null ? base : p.n;
        const next = Math.max(1, Math.min(base * 10, cur + dir));
        p.n = next === base ? null : next;
      } else {
        const cur = p.n == null ? 1 : p.n;
        const next = Math.max(0.5, Math.min(10, cur + dir * 0.5));
        p.n = next === 1 ? null : next;
      }
      saveProgress(this._recipe.id, p);
      this._render();
    }

    _ingredients() {
      const f = this._factor(), lang = this._lang();
      return (this._recipe.ingredients || []).map((i) => scaleLine(i, f, lang));
    }

    _servingsHtml() {
      const base = this._baseYield(), p = this._progress;
      const shown = base ? (p.n == null ? base : p.n) : "×" + fmtNum(p.n == null ? 1 : p.n, this._lang() === "hu", true);
      const label = base ? this._t("serves") : this._t("amount");
      return `<span class="srv${p.n != null ? " changed" : ""}">${esc(label)}:
        <button data-act="minus" aria-label="−">−</button><b>${esc(shown)}</b><button data-act="plus" aria-label="+">+</button></span>`;
    }

    /* ---- ticks ---- */

    _toggle(kind, idx) {
      const arr = this._progress[kind];
      const at = arr.indexOf(idx);
      if (at >= 0) arr.splice(at, 1); else arr.push(idx);
      saveProgress(this._recipe.id, this._progress);
      return at < 0;
    }

    _filtered() {
      let list = this._recipes || [];
      if (this._category) {
        const want = this._category === "*" ? "" : this._category;
        list = list.filter((r) => (r.category || "") === want);
      }
      const words = fold(this._query).split(/\s+/).filter(Boolean);
      if (words.length) list = list.filter((r) => words.every((w) => r._f.includes(w)));
      return list;
    }

    _fmtMin(m) {
      if (!m) return "";
      const h = Math.floor(m / 60), r = m % 60;
      return (h ? h + " " + this._t("h") + (r ? " " : "") : "") + (r ? r + " " + this._t("min") : "");
    }

    _render() {
      if (!this._config) return;
      const root = this.shadowRoot;
      const keepFocus = root.activeElement && root.activeElement.id === "q";
      const caret = keepFocus ? root.activeElement.selectionStart : null;
      root.innerHTML = `<style>${STYLE}</style><ha-card><div class="wrap">${this._recipe ? this._detailHtml() : this._listHtml()}</div></ha-card>${this._cook ? this._cookHtml() : ""}`;
      this._wire();
      if (keepFocus) {
        const q = root.getElementById("q");
        if (q) { q.focus(); q.setSelectionRange(caret, caret); }
      }
    }

    _listHtml() {
      const title = this._config.title || this._t("title");
      let body;
      if (this._error) {
        body = `<div class="msg">${esc(this._t("failed"))}<br><small>${esc(this._error)}</small><br><br><button class="btn" data-act="reload">${esc(this._t("reload"))}</button></div>`;
      } else if (!this._recipes) {
        body = `<div class="msg">${esc(this._t("loading"))}</div>`;
      } else {
        const list = this._filtered();
        const page = list.slice(0, this._shown);
        const ph = (thumb) => `<div class="ph" ${thumb ? `style="background-image:url('${esc(thumb)}')"` : ""}>${thumb ? "" : '<ha-icon icon="mdi:silverware-fork-knife"></ha-icon>'}</div>`;
        const d = this._today;
        body = d && !this._query && !this._category
          ? `<button class="rotd" data-id="${esc(d.id)}">${ph(d.thumb)}<div><small>${esc(this._t("today"))}</small><b>${esc(d.name)}</b></div></button>`
          : "";
        body += page.length
          ? `<div class="grid">${page.map((r) => `
              <button class="tile" data-id="${esc(r.id)}">
                ${ph(r.thumb)}
                <div class="nm">${esc(r.name)}${r.category ? `<span class="ct">${esc(r.category)}</span>` : ""}</div>
              </button>`).join("")}</div>`
          : `<div class="msg">${esc(this._t("empty"))}</div>`;
        if (list.length > page.length) {
          body += `<button class="btn more" data-act="more">+ ${list.length - page.length}</button>`;
        }
      }
      const chips = this._categories.length
        ? `<div class="chips">
            <button class="chip" data-cat="" aria-pressed="${!this._category}">${esc(this._t("all"))}</button>
            ${this._categories.map((c) => `<button class="chip" data-cat="${esc(c.name)}" aria-pressed="${this._category === c.name}">${esc(c.name === "*" ? this._t("none") : c.name)}<small>${c.count}</small></button>`).join("")}
          </div>`
        : "";
      return `
        <div class="head"><h1>${esc(title)}</h1>
          <span class="count">${this._recipes ? esc(this._t("count", this._recipes.length)) : ""}</span>
          <ha-icon-button data-act="surprise" label="${esc(this._t("surprise"))}" title="${esc(this._t("surprise"))}"><ha-icon icon="mdi:dice-5"></ha-icon></ha-icon-button>
          <ha-icon-button data-act="reload" label="${esc(this._t("reload"))}" title="${esc(this._t("reload"))}"><ha-icon icon="mdi:refresh"></ha-icon></ha-icon-button>
        </div>
        <div class="bar"><input id="q" type="search" placeholder="${esc(this._t("search"))}" value="${esc(this._query)}"></div>
        ${chips}${body}`;
    }

    _stepList() {
      // [{ text, sec }] with the section heading each step falls under.
      const out = [];
      let sec = "";
      (this._recipe.instructions || []).forEach((s, idx) => {
        if (s.indexOf("## ") === 0) sec = s.slice(3);
        else out.push({ text: s, sec, idx });
      });
      return out;
    }

    _ingListHtml(items, kind) {
      const done = this._progress[kind];
      return `<ul class="ing">${items.map((i, n) =>
        `<li data-kind="${kind}" data-i="${n}" class="${done.indexOf(n) >= 0 ? "done" : ""}">${esc(i)}</li>`).join("")}</ul>`;
    }

    _detailHtml() {
      const r = this._recipe;
      const canCook = r.instructions && r.instructions.some((s) => s.indexOf("## ") !== 0);
      const top = `<div class="top"><button class="btn" data-act="back">‹ ${esc(this._t("back"))}</button><span class="sp"></span>
        ${!r._loading && !r._error && canCook ? `<button class="btn primary" data-act="cook"><ha-icon icon="mdi:chef-hat" style="--mdc-icon-size:18px;vertical-align:-3px"></ha-icon> ${esc(this._t("cook_mode"))}</button>` : ""}</div>`;
      if (r._loading) return top + `<div class="msg">${esc(this._t("loading"))}</div>`;
      if (r._error) return top + `<div class="msg">${esc(r._error)}</div>`;
      const meta = [];
      if (r.prep_minutes) meta.push(`<span>${esc(this._t("prep"))}: ${esc(this._fmtMin(r.prep_minutes))}</span>`);
      if (r.cook_minutes) meta.push(`<span>${esc(this._t("cook"))}: ${esc(this._fmtMin(r.cook_minutes))}</span>`);
      if (r.total_minutes) meta.push(`<span>${esc(this._t("total"))}: ${esc(this._fmtMin(r.total_minutes))}</span>`);
      if (r.ingredients && r.ingredients.length) meta.push(this._servingsHtml());
      else if (r.yield) meta.push(`<span>${esc(this._t("serves"))}: ${esc(r.yield)}</span>`);
      const doneSteps = this._progress.steps;
      let n = 0;
      const steps = (r.instructions || []).map((s, idx) =>
        s.indexOf("## ") === 0
          ? `<li class="sec">${esc(s.slice(3))}</li>`
          : `<li data-kind="steps" data-i="${idx}" class="${doneSteps.indexOf(idx) >= 0 ? "done" : ""}"><span class="n">${++n}</span>${esc(s)}</li>`).join("");
      const nutrition = Object.keys(r.nutrition || {}).map((k) =>
        `<span>${esc(k.replace(/Content$/, ""))}: ${esc(r.nutrition[k])}</span>`).join("");
      const ings = this._ingredients();
      return `
        ${top}
        ${r.image ? `<img class="hero" src="${esc(r.image)}" alt="">` : ""}
        <h2>${esc(r.name)}</h2>
        ${meta.length ? `<div class="meta">${meta.join("")}</div>` : ""}
        ${r.description ? `<div class="desc">${esc(r.description)}</div>` : ""}
        <div class="cols">
          <div>
            ${ings.length ? `<h3>${esc(this._t("ingredients"))}</h3>${this._ingListHtml(ings, "ing")}` : ""}
            ${r.tools && r.tools.length ? `<h3>${esc(this._t("tools"))}</h3>${this._ingListHtml(r.tools, "tools")}` : ""}
          </div>
          <div>
            ${steps ? `<h3>${esc(this._t("steps"))}</h3><ol class="steps">${steps}</ol>` : ""}
            ${nutrition ? `<h3>${esc(this._t("nutrition"))}</h3><div class="meta" style="padding:0">${nutrition}</div>` : ""}
          </div>
        </div>
        <div class="links">
          ${r.url ? `<a href="${esc(r.url)}" target="_blank" rel="noreferrer">${esc(this._t("source"))}</a>` : ""}
          ${r.web_url ? `<a href="${esc(r.web_url)}" target="_blank" rel="noreferrer">${esc(this._t("open_nc"))}</a>` : ""}
        </div>`;
    }

    _cookHtml() {
      const r = this._recipe, c = this._cook, steps = this._stepList();
      const last = steps.length - 1;
      c.i = Math.max(0, Math.min(last, c.i));
      const s = steps[c.i];
      const body = c.ing
        ? this._ingListHtml(this._ingredients(), "ing")
        : `${s.sec ? `<div class="sec">${esc(s.sec)}</div>` : ""}<div class="step">${esc(s.text)}</div>`;
      return `<div class="cook" role="dialog" aria-label="${esc(this._t("cook_mode"))}">
        <div class="ctop">
          <button class="btn" data-act="back" aria-label="${esc(this._t("close"))}">✕</button>
          <span class="t">${esc(r.name)}</span>
          <span class="pos">${c.ing ? "" : `${c.i + 1} / ${steps.length}`}</span>
          ${r.ingredients && r.ingredients.length ? `<button class="btn${c.ing ? " primary" : ""}" data-act="ing">${esc(this._t("ingredients"))}</button>` : ""}
        </div>
        <div class="bar2"><i style="width:${Math.round(((c.i + 1) / steps.length) * 100)}%"></i></div>
        <div class="body">${body}</div>
        <div class="cbot">
          <button class="btn" data-act="prev" ${c.i === 0 || c.ing ? "disabled" : ""}>‹ ${esc(this._t("prev"))}</button>
          <button class="btn primary" data-act="next">${c.ing ? esc(this._t("steps")) : c.i === last ? esc(this._t("done")) : esc(this._t("next")) + " ›"}</button>
        </div>
      </div>`;
    }

    _cookMove(dir) {
      const c = this._cook;
      if (!c) return;
      if (c.ing) { c.ing = false; this._render(); return; }
      const steps = this._stepList();
      if (dir > 0) {
        // Moving on marks the step done, like ticking it in the list.
        const idx = steps[c.i].idx;
        if (this._progress.steps.indexOf(idx) < 0) this._toggle("steps", idx);
        if (c.i >= steps.length - 1) { this._back(); return; }
      }
      c.i = Math.max(0, Math.min(steps.length - 1, c.i + dir));
      this._render();
    }

    _cookKey(e) {
      if (!this._cook) return;
      if (e.key === "ArrowRight" || e.key === " " || e.key === "PageDown") { e.preventDefault(); this._cookMove(1); }
      else if (e.key === "ArrowLeft" || e.key === "PageUp") { e.preventDefault(); this._cookMove(-1); }
      else if (e.key === "Escape") { e.preventDefault(); this._back(); }
    }

    _startCook() {
      // Start at the first step that isn't ticked yet.
      const steps = this._stepList();
      let i = steps.findIndex((s) => this._progress.steps.indexOf(s.idx) < 0);
      if (i < 0) i = 0;
      this._cook = { i, ing: false };
      this._push({ id: this._recipe.id, cook: true });
      this._render();
      this._syncWake();
    }

    _wire() {
      const root = this.shadowRoot;
      const q = root.getElementById("q");
      if (q) q.addEventListener("input", () => { this._query = q.value; this._shown = 60; this._render(); });
      root.querySelectorAll(".chip").forEach((b) => b.addEventListener("click", () => {
        this._category = b.dataset.cat || null; this._shown = 60; this._render();
      }));
      root.querySelectorAll(".tile, .rotd").forEach((b) => b.addEventListener("click", () => this._open(b.dataset.id)));
      root.querySelectorAll("[data-act]").forEach((b) => b.addEventListener("click", () => {
        const act = b.dataset.act;
        if (act === "reload") this._load();
        else if (act === "surprise") this._surprise();
        else if (act === "more") { this._shown += 60; this._render(); }
        else if (act === "back") this._back();
        else if (act === "minus") this._setServings(-1);
        else if (act === "plus") this._setServings(1);
        else if (act === "cook") this._startCook();
        else if (act === "ing") { this._cook.ing = !this._cook.ing; this._render(); }
        else if (act === "prev") this._cookMove(-1);
        else if (act === "next") this._cookMove(1);
      }));
      root.querySelectorAll("li[data-kind]").forEach((li) => li.addEventListener("click", () => {
        li.classList.toggle("done", this._toggle(li.dataset.kind, +li.dataset.i));
      }));
      const body = root.querySelector(".cook .body");
      if (body && !this._cook.ing) {
        let x0 = null, y0 = null;
        body.addEventListener("touchstart", (e) => { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; }, { passive: true });
        body.addEventListener("touchend", (e) => {
          if (x0 == null) return;
          const dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0;
          x0 = null;
          if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) this._cookMove(dx < 0 ? 1 : -1);
        });
      }
    }
  }

  if (!customElements.get("cookbook-card")) {
    customElements.define("cookbook-card", CookbookCard);
    window.customCards = window.customCards || [];
    window.customCards.push({
      type: "cookbook-card",
      name: "Nextcloud Cookbook",
      description: "Browse and read recipes from Nextcloud Cookbook.",
      preview: false,
    });
    console.info(`%c COOKBOOK-CARD %c ${VERSION} `, "background:#0082c9;color:#fff", "");
  }
})();
