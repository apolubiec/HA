const CATEGORY_LABELS = {
  home_automation: "Automatyka",
  network_client: "Klient sieci",
  media: "Media",
  energy: "Energia",
  computer_or_network_appliance: "Komputer / urządzenie sieciowe",
  network_infrastructure: "Infrastruktura sieci",
  personal_device: "Urządzenie osobiste",
  computer: "Komputer",
  other: "Inne",
};

function text(value) {
  if (value === null || value === undefined) return "";
  if (Array.isArray(value)) return value.filter(Boolean).join(", ");
  if (typeof value === "object") {
    if (value.value) return String(value.value);
    return "";
  }
  return String(value);
}

function productionLabel(value) {
  if (!value) return "";
  if (typeof value === "string") return value;
  const parts = [value.value, value.week_start ? `od ${value.week_start}` : ""].filter(Boolean);
  return parts.join(" · ");
}

function macsOf(item) {
  if (Array.isArray(item.mac_addresses) && item.mac_addresses.length) return item.mac_addresses;
  if (item.mac) return [item.mac];
  if (item.mac_from_local_arp) return [item.mac_from_local_arp];
  if (item.network && item.network[0] && item.network[0].mac) return [item.network[0].mac];
  return [];
}

function ipOf(item) {
  if (item.ip) return item.ip;
  if (item.network && item.network[0] && item.network[0].ipv4) return item.network[0].ipv4;
  return "";
}

function flattenInventory(payload) {
  const rows = [];
  const seenMacs = new Set();

  const push = (row) => {
    const macs = (row.macs || []).map((mac) => String(mac).toLowerCase()).filter(Boolean);
    macs.forEach((mac) => seenMacs.add(mac));
    rows.push({
      ...row,
      macs,
      search: [
        row.name,
        row.category,
        row.category_label,
        row.area,
        row.manufacturer,
        row.model,
        row.serial_number,
        row.production_date,
        row.hardware_version,
        row.software_version,
        row.ip,
        row.integration,
        row.hostname,
        row.source,
        macs.join(" "),
        row.zigbee_ieee,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase(),
    });
  };

  for (const item of payload.devices || []) {
    push({
      id: item.ha_device_id || item.name,
      name: item.name || "(bez nazwy)",
      category: item.category || "other",
      category_label: CATEGORY_LABELS[item.category] || item.category || "Inne",
      area: item.area || "",
      manufacturer: item.manufacturer || "",
      model: item.model || "",
      serial_number: item.serial_number || "",
      production_date: productionLabel(item.production_date),
      hardware_version: item.hardware_version || "",
      software_version: item.software_version || "",
      macs: macsOf(item),
      ip: ipOf(item),
      integration: item.integration || "",
      hostname: "",
      zigbee_ieee: item.zigbee_ieee || "",
      source: "Home Assistant",
      notes: item.notes || [],
      disabled: Boolean(item.disabled),
    });
  }

  const computer = payload.local_computer;
  if (computer) {
    push({
      id: "local-computer-ap",
      name: computer.name || "AP",
      category: "computer",
      category_label: CATEGORY_LABELS.computer,
      area: "",
      manufacturer: computer.manufacturer || "",
      model: computer.model || "",
      serial_number: computer.serial_number || "",
      production_date: productionLabel(computer.production_date),
      hardware_version: computer.system_model || "",
      software_version: computer.operating_system
        ? `${computer.operating_system.name || ""} ${computer.operating_system.version || ""}`.trim()
        : "",
      macs: macsOf(computer),
      ip: ipOf(computer),
      integration: "local",
      hostname: computer.name || "",
      zigbee_ieee: "",
      source: "Komputer lokalny",
      notes: computer.notes || [],
      disabled: false,
      extra: {
        disks: computer.disks || [],
        cpu: computer.cpu || null,
        bios: computer.bios || null,
      },
    });
  }

  const host = payload.home_assistant_host;
  if (host) {
    push({
      id: "home-assistant-host",
      name: host.name || "Home Assistant",
      category: host.category || "computer_or_network_appliance",
      category_label: CATEGORY_LABELS[host.category] || "Komputer / urządzenie sieciowe",
      area: "",
      manufacturer: "Home Assistant",
      model: host.platform || "",
      serial_number: host.serial_number || "",
      production_date: productionLabel(host.production_date),
      hardware_version: "",
      software_version: host.versions
        ? `Core ${host.versions.core || ""} / OS ${host.versions.os || ""}`.trim()
        : "",
      macs: macsOf(host),
      ip: host.ip || "",
      integration: "hassio",
      hostname: "homeassistant",
      zigbee_ieee: "",
      source: "Host Home Assistant",
      notes: host.notes || [],
      disabled: false,
    });
  }

  for (const item of payload.network_clients_from_unifi || []) {
    const mac = (item.mac || "").toLowerCase();
    if (mac && seenMacs.has(mac)) continue;
    push({
      id: `unifi-${mac || item.name || rows.length}`,
      name: item.name || item.hostname || "(klient bez nazwy)",
      category: "network_client",
      category_label: CATEGORY_LABELS.network_client,
      area: "",
      manufacturer: item.manufacturer_oui || "",
      model: "",
      serial_number: item.serial_number || "",
      production_date: productionLabel(item.production_date),
      hardware_version: "",
      software_version: "",
      macs: mac ? [mac] : [],
      ip: item.ip || item.fixed_ip || "",
      integration: "unifi",
      hostname: item.hostname || "",
      zigbee_ieee: "",
      source: "UniFi",
      notes: item.notes || [],
      disabled: false,
      online: item.currently_online,
      network: item.network || "",
      wired: item.wired,
    });
  }

  return rows;
}

class InventoryListCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this._rows = [];
    this._filtered = [];
    this._loaded = false;
    this._loading = false;
    this._error = "";
    this._query = "";
    this._category = "";
    this._area = "";
    this._manufacturer = "";
    this._source = "";
    this._serial = "";
    this._date = "";
    this._selected = null;
    this._generatedAt = "";
    this._copyStatus = "";
    this._didAutofocus = false;
    this._keepSearchFocus = false;
    this._keysBound = false;
    this._onWindowKeyDown = (event) => this._handleWindowKeyDown(event);
  }

  connectedCallback() {
    if (this._keysBound) return;
    this._keysBound = true;
    window.addEventListener("keydown", this._onWindowKeyDown, true);
  }

  disconnectedCallback() {
    this._keysBound = false;
    window.removeEventListener("keydown", this._onWindowKeyDown, true);
  }

  setConfig(config) {
    this.config = {
      json_url: "/local/inwentaryzacja-urzadzen.json",
      title: "Inwentaryzacja urządzeń",
      ...config,
    };
  }

  set hass(hass) {
    this._hass = hass;
    if (!this._loaded && !this._loading) this._load();
  }

  getCardSize() {
    return 12;
  }

  async _load() {
    this._loading = true;
    this._render();
    try {
      const url = `${this.config.json_url}?v=${Date.now()}`;
      const response = await fetch(url, { cache: "no-store" });
      if (!response.ok) throw new Error(`Nie udało się wczytać pliku JSON (${response.status})`);
      const payload = await response.json();
      this._rows = flattenInventory(payload);
      this._generatedAt = payload.generated_at || "";
      this._loaded = true;
      this._error = "";
      this._applyFilters();
    } catch (error) {
      this._error = error && error.message ? error.message : "Błąd wczytywania inwentaryzacji";
    } finally {
      this._loading = false;
      this._render();
      this._autofocusSearch();
    }
  }

  _unique(key) {
    return [...new Set(this._rows.map((row) => row[key]).filter(Boolean))].sort((a, b) =>
      String(a).localeCompare(String(b), "pl")
    );
  }

  _applyFilters() {
    const query = this._query.trim().toLowerCase();
    this._filtered = this._rows.filter((row) => {
      if (query && !row.search.includes(query)) return false;
      if (this._category && row.category !== this._category) return false;
      if (this._area && row.area !== this._area) return false;
      if (this._manufacturer && row.manufacturer !== this._manufacturer) return false;
      if (this._source && row.source !== this._source) return false;
      if (this._serial === "yes" && !row.serial_number) return false;
      if (this._serial === "no" && row.serial_number) return false;
      if (this._date === "yes" && !row.production_date) return false;
      if (this._date === "no" && row.production_date) return false;
      return true;
    });
  }

  _onFilterChange() {
    this._applyFilters();
    if (!this._refreshResults()) this._render();
  }

  _autofocusSearch() {
    if (this._didAutofocus || !this._loaded) return;
    this._didAutofocus = true;
    this._focusSearch();
  }

  _focusSearch(start, end) {
    const search = this.shadowRoot && this.shadowRoot.querySelector("#search");
    if (!search) return;
    search.focus();
    const from = start == null ? search.value.length : start;
    const to = end == null ? from : end;
    try {
      search.setSelectionRange(from, to);
    } catch (error) {
      // type=search may reject selection APIs in some browsers
    }
  }

  _searchHasFocus() {
    const search = this.shadowRoot && this.shadowRoot.querySelector("#search");
    return Boolean(search && this.shadowRoot.activeElement === search);
  }

  _restoreSearchFocus(start, end) {
    if (!this._keepSearchFocus && !this._searchHasFocus()) return;
    this._focusSearch(start, end);
    requestAnimationFrame(() => this._focusSearch(start, end));
  }

  _inventoryPageActive() {
    if (!this.isConnected) return false;
    if (!String(location.pathname || "").includes("inwentaryzacja-urzadzen")) return false;
    return this.getClientRects().length > 0;
  }

  _dialogOpen() {
    const walk = (root) => {
      if (!root || !root.querySelectorAll) return false;
      for (const node of root.querySelectorAll("*")) {
        const tag = node.tagName ? node.tagName.toLowerCase() : "";
        if (tag === "ha-voice-command-dialog" || tag === "ha-quick-bar" || tag === "dialog-shortcuts") {
          return true;
        }
        if ((tag === "ha-dialog" || tag === "dialog") && (node.open || node.hasAttribute("open"))) {
          const text = String(node.innerText || node.textContent || "");
          if (/assist|asystent|quick search|szybkie wyszukiwanie/i.test(text)) return true;
        }
        if (node.shadowRoot && walk(node.shadowRoot)) return true;
      }
      return false;
    };
    return walk(document);
  }

  _isTypingTarget(event) {
    const target = event.composedPath()[0];
    if (!target || !target.tagName) return false;
    const tag = target.tagName;
    if (tag === "TEXTAREA" || tag === "SELECT") return true;
    if (target.isContentEditable) return true;
    if (tag !== "INPUT") return false;
    const type = String(target.type || "text").toLowerCase();
    return !["button", "checkbox", "hidden", "radio", "range", "submit", "reset", "file"].includes(type);
  }

  _handleWindowKeyDown(event) {
    if (!this._inventoryPageActive() || this._dialogOpen()) return;
    if (event.defaultPrevented || event.isComposing) return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (this._isTypingTarget(event)) return;
    if (event.key === " " && event.composedPath().some((node) => node && node.tagName === "BUTTON")) return;

    if (event.key === "Backspace" && this._query) {
      event.preventDefault();
      event.stopImmediatePropagation();
      this._query = this._query.slice(0, -1);
      this._syncSearchField();
      this._onFilterChange();
      this._focusSearch();
      return;
    }

    if (event.key.length !== 1) return;

    event.preventDefault();
    event.stopImmediatePropagation();
    this._query += event.key;
    this._syncSearchField();
    this._onFilterChange();
    this._focusSearch();
  }

  _syncSearchField() {
    const search = this.shadowRoot && this.shadowRoot.querySelector("#search");
    if (search && search.value !== this._query) search.value = this._query;
  }

  _refreshResults() {
    if (!this.shadowRoot || !this._loaded || this._error) return false;
    const tbody = this.shadowRoot.querySelector("tbody");
    const meta = this.shadowRoot.querySelector(".meta");
    const body = this.shadowRoot.querySelector(".body");
    const search = this.shadowRoot.querySelector("#search");
    if (!tbody || !meta || !body || !search) return false;

    const focused = this._searchHasFocus() || this._keepSearchFocus;
    const start = focused ? search.selectionStart : null;
    const end = focused ? search.selectionEnd : null;

    const count = `${this._filtered.length} z ${this._rows.length} urządzeń`;
    const generated = this._generatedAt ? ` · plik z ${this._escape(this._generatedAt)}` : "";
    const status = this._copyStatus ? ` · ${this._escape(this._copyStatus)}` : "";
    meta.innerHTML = `${count}${generated} · <button type="button" class="copy" data-copy="visible">Kopiuj widoczną listę</button>${status}`;

    tbody.innerHTML = this._rowsHtml() || `<tr><td colspan="9">Brak urządzeń dla wybranych filtrów.</td></tr>`;
    const details = body.querySelector(".details");
    if (details) details.outerHTML = this._detailsHtml();
    this._bindInteractive();
    if (focused) this._restoreSearchFocus(start, end);
    return true;
  }

  _rowsHtml() {
    return this._filtered
      .map((row, index) => {
        const selected = this._selected === row.id ? "selected" : "";
        return `<tr class="${selected}" data-id="${this._escape(row.id)}" data-index="${index}">
          <td>${this._escape(row.name)}</td>
          <td>${this._escape(row.category_label)}</td>
          <td>${this._escape(row.area || "—")}</td>
          <td>${this._escape(row.manufacturer || "—")}</td>
          <td>${this._escape(row.model || "—")}</td>
          <td>${this._escape(row.serial_number || "—")}</td>
          <td>${this._escape(row.production_date || "—")}</td>
          <td>${this._escape(row.macs.join(", ") || "—")}</td>
          <td>${this._escape(row.ip || "—")}</td>
        </tr>`;
      })
      .join("");
  }

  _detailsHtml() {
    const selected = this._rows.find((row) => row.id === this._selected);
    if (!selected) {
      return `<aside class="details empty">Wybierz urządzenie z listy, żeby zobaczyć pełne dane. Tekst w tabeli można zaznaczyć i skopiować.</aside>`;
    }
    return `<aside class="details">
          <div class="details-head">
            <h3>${this._escape(selected.name)}</h3>
            <button type="button" class="copy" data-copy="selected">Kopiuj urządzenie</button>
          </div>
          <dl>
            ${this._detail("Kategoria", selected.category_label)}
            ${this._detail("Pomieszczenie", selected.area)}
            ${this._detail("Producent", selected.manufacturer)}
            ${this._detail("Model", selected.model)}
            ${this._detail("Numer seryjny", selected.serial_number, true)}
            ${this._detail("Data produkcji", selected.production_date)}
            ${this._detail("Wersja sprzętu", selected.hardware_version)}
            ${this._detail("Oprogramowanie", selected.software_version)}
            ${this._detail("MAC", selected.macs.join(", "), true)}
            ${this._detail("IP", selected.ip, true)}
            ${this._detail("Hostname", selected.hostname, true)}
            ${this._detail("Integracja", selected.integration)}
            ${this._detail("Źródło", selected.source)}
            ${this._detail("Sieć", selected.network)}
            ${selected.online === true ? this._detail("Online", "tak") : ""}
            ${selected.online === false ? this._detail("Online", "nie") : ""}
            ${selected.extra && selected.extra.cpu ? this._detail("CPU", selected.extra.cpu.name) : ""}
            ${
              selected.extra && selected.extra.disks
                ? this._detail(
                    "Dyski",
                    selected.extra.disks
                      .map((disk) => `${disk.model || ""} ${disk.serial_number || ""}`.trim())
                      .join("; "),
                    true
                  )
                : ""
            }
            ${this._detail("Uwagi", (selected.notes || []).join(" "))}
          </dl>
        </aside>`;
  }

  _render() {
    if (!this.shadowRoot) return;
    if (this.shadowRoot.querySelector("#search") && this._loaded && !this._loading && !this._error) {
      this._syncSearchField();
      this._refreshResults();
      return;
    }
    const categories = this._unique("category");
    const areas = this._unique("area");
    const manufacturers = this._unique("manufacturer");
    const sources = this._unique("source");

    const optionHtml = (values, selected, labels) =>
      values
        .map((value) => {
          const label = labels ? labels[value] || value : value;
          return `<option value="${this._escape(value)}" ${value === selected ? "selected" : ""}>${this._escape(label)}</option>`;
        })
        .join("");

    const rowsHtml = this._rowsHtml();
    const details = this._detailsHtml();

    this.shadowRoot.innerHTML = `
      <style>
        :host, ha-card, .wrap, table, th, td, .details, .details * {
          -webkit-user-select: text;
          user-select: text;
        }
        :host { display: block; height: 100%; }
        ha-card, .wrap {
          height: 100%;
          box-sizing: border-box;
        }
        .wrap {
          display: flex;
          flex-direction: column;
          gap: 12px;
          padding: 16px;
          color: var(--primary-text-color);
          background: var(--card-background-color, var(--ha-card-background, #fff));
        }
        header {
          display: flex;
          justify-content: space-between;
          gap: 12px;
          align-items: baseline;
          flex-wrap: wrap;
        }
        h2 { margin: 0; font-size: 22px; font-weight: 500; }
        .meta { color: var(--secondary-text-color); font-size: 13px; }
        .filters {
          display: grid;
          grid-template-columns: minmax(220px, 2fr) repeat(6, minmax(120px, 1fr));
          gap: 8px;
        }
        input, select {
          width: 100%;
          box-sizing: border-box;
          border: 1px solid var(--divider-color, #ccc);
          border-radius: 8px;
          padding: 8px 10px;
          background: var(--card-background-color, #fff);
          color: var(--primary-text-color);
          font: inherit;
        }
        .body {
          display: grid;
          grid-template-columns: minmax(0, 1fr) 320px;
          gap: 12px;
          min-height: 0;
          flex: 1;
        }
        .table-wrap {
          overflow: auto;
          border: 1px solid var(--divider-color, #ddd);
          border-radius: 12px;
          max-height: calc(100vh - 220px);
        }
        table {
          width: 100%;
          border-collapse: collapse;
          font-size: 13px;
        }
        th, td {
          text-align: left;
          padding: 8px 10px;
          border-bottom: 1px solid var(--divider-color, #eee);
          vertical-align: top;
        }
        th {
          position: sticky;
          top: 0;
          background: var(--card-background-color, #fff);
          z-index: 1;
        }
        tbody tr { cursor: text; }
        td, dd, h3 { cursor: text; }
        tbody tr:hover, tbody tr.selected {
          background: var(--secondary-background-color, #f3f3f3);
        }
        .details {
          border: 1px solid var(--divider-color, #ddd);
          border-radius: 12px;
          padding: 12px;
          overflow: auto;
          max-height: calc(100vh - 220px);
        }
        .details-head {
          display: flex;
          justify-content: space-between;
          gap: 8px;
          align-items: center;
        }
        .details h3 { margin: 0 0 8px; font-size: 18px; }
        button.copy {
          border: 1px solid var(--divider-color, #ccc);
          border-radius: 8px;
          background: var(--secondary-background-color, #f3f3f3);
          color: var(--primary-text-color);
          padding: 4px 8px;
          font: inherit;
          font-size: 12px;
          cursor: pointer;
          -webkit-user-select: none;
          user-select: none;
        }
        .field-copy {
          display: flex;
          gap: 8px;
          align-items: flex-start;
          justify-content: space-between;
        }
        .details.empty { color: var(--secondary-text-color); }
        dl { margin: 0; }
        dt { color: var(--secondary-text-color); font-size: 12px; margin-top: 8px; }
        dd { margin: 2px 0 0; word-break: break-word; }
        .status { padding: 24px; color: var(--secondary-text-color); }
        .error { color: var(--error-color, #b00020); }
        @media (max-width: 1100px) {
          .filters { grid-template-columns: 1fr 1fr; }
          .body { grid-template-columns: 1fr; }
          .table-wrap, .details { max-height: none; }
        }
        @media (max-width: 700px) {
          .filters { grid-template-columns: 1fr; }
          th:nth-child(3), td:nth-child(3),
          th:nth-child(8), td:nth-child(8) { display: none; }
        }
      </style>
      <ha-card>
        <div class="wrap">
          <header>
            <h2>${this._escape(this.config.title)}</h2>
            <div class="meta">
              ${this._loaded ? `${this._filtered.length} z ${this._rows.length} urządzeń` : ""}
              ${this._generatedAt ? ` · plik z ${this._escape(this._generatedAt)}` : ""}
              ${this._loaded ? ` · <button type="button" class="copy" data-copy="visible">Kopiuj widoczną listę</button>` : ""}
              ${this._copyStatus ? ` · ${this._escape(this._copyStatus)}` : ""}
            </div>
          </header>
          ${
            this._error
              ? `<div class="status error">${this._escape(this._error)}</div>`
              : this._loading && !this._loaded
                ? `<div class="status">Wczytywanie pliku JSON…</div>`
                : `
            <div class="filters">
              <input id="search" type="search" placeholder="Szukaj nazwy, numeru seryjnego, MAC, IP, modelu…" value="${this._escape(this._query)}" />
              <select id="category"><option value="">Kategoria</option>${optionHtml(categories, this._category, CATEGORY_LABELS)}</select>
              <select id="area"><option value="">Pomieszczenie</option>${optionHtml(areas, this._area)}</select>
              <select id="manufacturer"><option value="">Producent</option>${optionHtml(manufacturers, this._manufacturer)}</select>
              <select id="source"><option value="">Źródło</option>${optionHtml(sources, this._source)}</select>
              <select id="serial">
                <option value="">Numer seryjny</option>
                <option value="yes" ${this._serial === "yes" ? "selected" : ""}>Z numerem</option>
                <option value="no" ${this._serial === "no" ? "selected" : ""}>Bez numeru</option>
              </select>
              <select id="date">
                <option value="">Data produkcji</option>
                <option value="yes" ${this._date === "yes" ? "selected" : ""}>Z datą</option>
                <option value="no" ${this._date === "no" ? "selected" : ""}>Bez daty</option>
              </select>
            </div>
            <div class="body">
              <div class="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Nazwa</th>
                      <th>Kategoria</th>
                      <th>Pomieszczenie</th>
                      <th>Producent</th>
                      <th>Model</th>
                      <th>Numer seryjny</th>
                      <th>Data produkcji</th>
                      <th>MAC</th>
                      <th>IP</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${rowsHtml || `<tr><td colspan="9">Brak urządzeń dla wybranych filtrów.</td></tr>`}
                  </tbody>
                </table>
              </div>
              ${details}
            </div>`
          }
        </div>
      </ha-card>
    `;

    const search = this.shadowRoot.querySelector("#search");
    if (search) {
      search.addEventListener("focus", () => {
        this._keepSearchFocus = true;
      });
      search.addEventListener("input", (event) => {
        this._keepSearchFocus = true;
        this._query = event.target.value;
        this._onFilterChange();
      });
      search.addEventListener("keydown", (event) => {
        event.stopPropagation();
      });
      search.addEventListener("blur", () => {
        requestAnimationFrame(() => {
          if (!this._keepSearchFocus) return;
          if (this._searchHasFocus()) return;
          const active = this.shadowRoot.activeElement;
          if (active && active !== search) {
            this._keepSearchFocus = false;
            return;
          }
          this._focusSearch(search.selectionStart, search.selectionEnd);
        });
      });
    }
    if (!this._pointerBound) {
      this._pointerBound = true;
      this.shadowRoot.addEventListener(
        "pointerdown",
        (event) => {
          const searchEl = this.shadowRoot.querySelector("#search");
          this._keepSearchFocus = Boolean(searchEl && event.composedPath().includes(searchEl));
        },
        true
      );
    }
    const bindSelect = (id, key) => {
      const el = this.shadowRoot.querySelector(`#${id}`);
      if (!el) return;
      el.addEventListener("change", (event) => {
        this[key] = event.target.value;
        this._onFilterChange();
      });
    };
    bindSelect("category", "_category");
    bindSelect("area", "_area");
    bindSelect("manufacturer", "_manufacturer");
    bindSelect("source", "_source");
    bindSelect("serial", "_serial");
    bindSelect("date", "_date");
    this._bindInteractive();
  }

  _bindInteractive() {
    this.shadowRoot.querySelectorAll("tbody tr[data-id]").forEach((row) => {
      row.addEventListener("click", () => {
        if (this._hasTextSelection()) return;
        this._selected = row.getAttribute("data-id");
        if (!this._refreshResults()) this._render();
      });
    });

    this.shadowRoot.querySelectorAll("button.copy").forEach((button) => {
      button.addEventListener("click", async (event) => {
        event.stopPropagation();
        const mode = button.getAttribute("data-copy");
        const value = button.getAttribute("data-value");
        if (mode === "visible") await this._copyText(this._visibleTableText(), "Skopiowano widoczną listę");
        else if (mode === "selected") await this._copyText(this._selectedDeviceText(), "Skopiowano urządzenie");
        else if (value) await this._copyText(value, "Skopiowano");
      });
    });
  }

  _hasTextSelection() {
    const shadowSelection = this.shadowRoot.getSelection ? this.shadowRoot.getSelection() : null;
    const pageSelection = window.getSelection ? window.getSelection() : null;
    const text = String((shadowSelection && shadowSelection.toString()) || (pageSelection && pageSelection.toString()) || "").trim();
    return Boolean(text);
  }

  _visibleTableText() {
    const header = ["Nazwa", "Kategoria", "Pomieszczenie", "Producent", "Model", "Numer seryjny", "Data produkcji", "MAC", "IP"];
    const lines = this._filtered.map((row) =>
      [
        row.name,
        row.category_label,
        row.area,
        row.manufacturer,
        row.model,
        row.serial_number,
        row.production_date,
        row.macs.join(", "),
        row.ip,
      ].join("\t")
    );
    return [header.join("\t"), ...lines].join("\n");
  }

  _selectedDeviceText() {
    const row = this._rows.find((item) => item.id === this._selected);
    if (!row) return "";
    return [
      `Nazwa: ${row.name || ""}`,
      `Kategoria: ${row.category_label || ""}`,
      `Pomieszczenie: ${row.area || ""}`,
      `Producent: ${row.manufacturer || ""}`,
      `Model: ${row.model || ""}`,
      `Numer seryjny: ${row.serial_number || ""}`,
      `Data produkcji: ${row.production_date || ""}`,
      `MAC: ${(row.macs || []).join(", ")}`,
      `IP: ${row.ip || ""}`,
      `Hostname: ${row.hostname || ""}`,
      `Integracja: ${row.integration || ""}`,
      `Źródło: ${row.source || ""}`,
    ].join("\n");
  }

  async _copyText(value, okMessage) {
    const text = String(value || "");
    let copied = false;
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        copied = true;
      }
    } catch (error) {
      copied = false;
    }
    if (!copied) {
      const area = document.createElement("textarea");
      area.value = text;
      area.setAttribute("readonly", "");
      area.style.position = "fixed";
      area.style.left = "-9999px";
      document.body.appendChild(area);
      area.select();
      copied = document.execCommand("copy");
      area.remove();
    }
    this._copyStatus = copied ? okMessage : "Nie udało się skopiować";
    if (!this._refreshResults()) this._render();
  }

  _detail(label, value, copyable) {
    if (!value) return "";
    const copy = copyable
      ? `<button type="button" class="copy" data-value="${this._escape(value)}">Kopiuj</button>`
      : "";
    return `<dt>${this._escape(label)}</dt><dd class="${copyable ? "field-copy" : ""}"><span>${this._escape(value)}</span>${copy}</dd>`;
  }

  _escape(value) {
    return String(value ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;");
  }
}

customElements.define("inventory-list-card", InventoryListCard);
window.customCards = window.customCards || [];
window.customCards.push({
  type: "inventory-list-card",
  name: "Lista inwentaryzacji",
  description: "Lista urządzeń z pliku JSON z wyszukiwaniem i filtrami",
});
