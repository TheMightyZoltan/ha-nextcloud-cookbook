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

  const VERSION = "1.0.1";
  const DOMAIN = "nextcloud_cookbook";

  const STRINGS = {
    en: {
      title: "Recipes", search: "Search recipes", all: "All", none: "Uncategorised",
      empty: "No recipes match.", loading: "Loading…", back: "Back",
      ingredients: "Ingredients", steps: "Steps", tools: "Tools", nutrition: "Nutrition",
      prep: "Prep", cook: "Cook", total: "Total", serves: "Serves", source: "Source",
      open_nc: "Open in Nextcloud", reload: "Reload", failed: "Could not load recipes",
      count: "{n} recipes", min: "min", h: "h",
    },
    hu: {
      title: "Receptek", search: "Receptek keresése", all: "Mind", none: "Kategória nélkül",
      empty: "Nincs találat.", loading: "Betöltés…", back: "Vissza",
      ingredients: "Hozzávalók", steps: "Elkészítés", tools: "Eszközök", nutrition: "Tápérték",
      prep: "Előkészítés", cook: "Főzés", total: "Összesen", serves: "Adag", source: "Forrás",
      open_nc: "Megnyitás a Nextcloudban", reload: "Frissítés", failed: "Nem sikerült betölteni a recepteket",
      count: "{n} recept", min: "perc", h: "óra",
    },
  };

  const fold = (s) =>
    String(s || "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase();

  const esc = (s) =>
    String(s == null ? "" : s).replace(/[&<>"']/g, (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

  const STYLE = `
    :host { display: block; }
    ha-card { overflow: hidden; }
    .head { display: flex; align-items: center; gap: 8px; padding: 12px 16px 4px; }
    .head h1 { flex: 1; margin: 0; font-size: 1.25em; font-weight: 500; }
    .count { color: var(--secondary-text-color); font-size: .85em; }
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
    .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 10px; padding: 0 16px 16px; }
    .tile { cursor: pointer; border-radius: 12px; overflow: hidden; background: var(--secondary-background-color, rgba(127,127,127,.08)); border: 0; padding: 0; text-align: left; color: inherit; font: inherit; }
    .tile .ph { aspect-ratio: 4 / 3; background: rgba(127,127,127,.15) center / cover no-repeat; display: flex; align-items: center; justify-content: center; color: var(--secondary-text-color); }
    .tile .ph ha-icon { --mdc-icon-size: 40px; opacity: .5; }
    .tile .nm { padding: 8px 10px 10px; font-size: .95em; line-height: 1.25; }
    .tile .ct { display: block; color: var(--secondary-text-color); font-size: .8em; margin-top: 2px; }
    .msg { padding: 24px 16px; color: var(--secondary-text-color); text-align: center; }
    .more { display: block; margin: 0 16px 16px; width: calc(100% - 32px); }
    button.btn { font: inherit; padding: 8px 14px; border-radius: 10px; cursor: pointer; border: 1px solid var(--divider-color); background: none; color: var(--primary-color); }
    .hero { width: 100%; max-height: 360px; object-fit: cover; display: block; background: rgba(127,127,127,.15); }
    .top { display: flex; align-items: center; gap: 8px; padding: 10px 12px; }
    h2 { margin: 4px 16px 8px; font-size: 1.5em; font-weight: 500; line-height: 1.2; }
    .meta { display: flex; flex-wrap: wrap; gap: 8px; padding: 0 16px 8px; }
    .meta span { padding: 4px 10px; border-radius: 12px; background: var(--secondary-background-color, rgba(127,127,127,.1)); font-size: .9em; }
    .desc { padding: 0 16px; color: var(--secondary-text-color); white-space: pre-line; }
    .cols { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 2fr); gap: 0 24px; padding: 0 16px 16px; }
    @container (max-width: 600px) { .cols { grid-template-columns: 1fr; } }
    :host { container-type: inline-size; }
    h3 { font-size: 1.1em; font-weight: 500; margin: 18px 0 8px; }
    ul.ing { list-style: none; margin: 0; padding: 0; }
    ul.ing li { padding: 8px 0; border-bottom: 1px solid var(--divider-color); cursor: pointer; display: flex; gap: 10px; font-size: 1.05em; }
    ul.ing li::before { content: ""; flex: none; width: 18px; height: 18px; margin-top: 2px; border: 2px solid var(--secondary-text-color); border-radius: 4px; box-sizing: border-box; }
    ul.ing li.done { color: var(--secondary-text-color); text-decoration: line-through; }
    ul.ing li.done::before { background: var(--primary-color); border-color: var(--primary-color); }
    ol.steps { margin: 0; padding: 0; list-style: none; counter-reset: s; }
    ol.steps li { counter-increment: s; position: relative; padding: 8px 0 12px 40px; cursor: pointer; font-size: 1.05em; line-height: 1.45; }
    ol.steps li::before { content: counter(s); position: absolute; left: 0; top: 6px; width: 28px; height: 28px; border-radius: 50%; background: var(--primary-color); color: var(--text-primary-color, #fff); display: flex; align-items: center; justify-content: center; font-size: .85em; }
    ol.steps li.done { opacity: .45; }
    ol.steps li.sec { counter-increment: none; padding-left: 0; font-weight: 500; cursor: default; }
    ol.steps li.sec::before { display: none; }
    .links { padding: 0 16px 16px; display: flex; flex-wrap: wrap; gap: 16px; }
    .links a { color: var(--primary-color); }
  `;

  class CookbookCard extends HTMLElement {
    constructor() {
      super();
      this.attachShadow({ mode: "open" });
      this._recipes = null;
      this._categories = [];
      this._query = "";
      this._category = null;
      this._shown = 60;
      this._recipe = null;
      this._error = null;
      this._loading = false;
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

    _t(key, n) {
      const lang = (this._config && this._config.language) ||
        (this._hass && ((this._hass.locale && this._hass.locale.language) || this._hass.language)) || "en";
      const dict = STRINGS[String(lang).slice(0, 2)] || STRINGS.en;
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
      this._loading = true;
      this._error = null;
      this._render();
      try {
        const res = await this._call("search", {});
        this._recipes = res.recipes.map((r) => Object.assign(r, { _f: fold([r.name, r.category].concat(r.keywords || []).join(" ")) }));
        this._categories = res.categories || [];
      } catch (e) {
        this._error = (e && e.message) || String(e);
      }
      this._loading = false;
      this._render();
    }

    async _open(id) {
      this._recipe = { id, _loading: true };
      this._render();
      this.scrollIntoView({ block: "start", behavior: "smooth" });
      const width = Math.min(1600, Math.round((this.clientWidth || 800) * (window.devicePixelRatio || 1)));
      try {
        this._recipe = await this._call("get_recipe", { recipe_id: String(id), image_width: Math.max(320, width) });
      } catch (e) {
        this._recipe = { id, _error: (e && e.message) || String(e) };
      }
      this._render();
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
      root.innerHTML = `<style>${STYLE}</style><ha-card>${this._recipe ? this._detailHtml() : this._listHtml()}</ha-card>`;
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
        body = page.length
          ? `<div class="grid">${page.map((r) => `
              <button class="tile" data-id="${esc(r.id)}">
                <div class="ph" ${r.thumb ? `style="background-image:url('${esc(r.thumb)}')"` : ""}>${r.thumb ? "" : '<ha-icon icon="mdi:silverware-fork-knife"></ha-icon>'}</div>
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
          <ha-icon-button data-act="reload" label="${esc(this._t("reload"))}"><ha-icon icon="mdi:refresh"></ha-icon></ha-icon-button>
        </div>
        <div class="bar"><input id="q" type="search" placeholder="${esc(this._t("search"))}" value="${esc(this._query)}"></div>
        ${chips}${body}`;
    }

    _detailHtml() {
      const r = this._recipe;
      const top = `<div class="top"><button class="btn" data-act="back">‹ ${esc(this._t("back"))}</button></div>`;
      if (r._loading) return top + `<div class="msg">${esc(this._t("loading"))}</div>`;
      if (r._error) return top + `<div class="msg">${esc(r._error)}</div>`;
      const meta = [];
      if (r.prep_minutes) meta.push(`${this._t("prep")}: ${this._fmtMin(r.prep_minutes)}`);
      if (r.cook_minutes) meta.push(`${this._t("cook")}: ${this._fmtMin(r.cook_minutes)}`);
      if (r.total_minutes) meta.push(`${this._t("total")}: ${this._fmtMin(r.total_minutes)}`);
      if (r.yield) meta.push(`${this._t("serves")}: ${r.yield}`);
      const steps = (r.instructions || []).map((s) =>
        s.indexOf("## ") === 0 ? `<li class="sec">${esc(s.slice(3))}</li>` : `<li>${esc(s)}</li>`).join("");
      const nutrition = Object.keys(r.nutrition || {}).map((k) =>
        `<span>${esc(k.replace(/Content$/, ""))}: ${esc(r.nutrition[k])}</span>`).join("");
      return `
        ${top}
        ${r.image ? `<img class="hero" src="${esc(r.image)}" alt="">` : ""}
        <h2>${esc(r.name)}</h2>
        ${meta.length ? `<div class="meta">${meta.map((m) => `<span>${esc(m)}</span>`).join("")}</div>` : ""}
        ${r.description ? `<div class="desc">${esc(r.description)}</div>` : ""}
        <div class="cols">
          <div>
            ${r.ingredients && r.ingredients.length ? `<h3>${esc(this._t("ingredients"))}</h3><ul class="ing">${r.ingredients.map((i) => `<li>${esc(i)}</li>`).join("")}</ul>` : ""}
            ${r.tools && r.tools.length ? `<h3>${esc(this._t("tools"))}</h3><ul class="ing">${r.tools.map((i) => `<li>${esc(i)}</li>`).join("")}</ul>` : ""}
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

    _wire() {
      const root = this.shadowRoot;
      const q = root.getElementById("q");
      if (q) q.addEventListener("input", () => { this._query = q.value; this._shown = 60; this._render(); });
      root.querySelectorAll(".chip").forEach((b) => b.addEventListener("click", () => {
        this._category = b.dataset.cat || null; this._shown = 60; this._render();
      }));
      root.querySelectorAll(".tile").forEach((b) => b.addEventListener("click", () => this._open(b.dataset.id)));
      root.querySelectorAll("[data-act]").forEach((b) => b.addEventListener("click", () => {
        const act = b.dataset.act;
        if (act === "reload") this._load();
        else if (act === "more") { this._shown += 60; this._render(); }
        else if (act === "back") { this._recipe = null; this._render(); }
      }));
      root.querySelectorAll("ul.ing li, ol.steps li:not(.sec)").forEach((li) =>
        li.addEventListener("click", () => li.classList.toggle("done")));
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
