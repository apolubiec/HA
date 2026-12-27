const DASHBOARDS = [
  { path: "panel-sypialnia", views: ["swiatla", "otoczenie"] },
  { path: "dom-multimedia", views: ["glosniki", "telewizory"] },
  {
    path: "dom-kopernika",
    views: ["noc", "przeglad", "pokoje", "energia", "magazyn", "odjazdy"],
  },
  { path: "lovelace", views: ["home"] },
  { path: "dashboard-rodos", views: ["rodos"] },
  { path: "map", views: [] },
  { path: "inwentaryzacja-urzadzen", views: ["lista"] },
];

const SKIP_DASHBOARDS = new Set(["panel-admin"]);
const EDGE_PX = 28;
const MAX_MS = 700;
const IGNORE_SELECTOR = [
  "input",
  "textarea",
  "select",
  "ha-slider",
  "ha-control-slider",
  "ha-control-select",
  "mwc-slider",
  "ha-map",
  "hui-map-card",
  ".leaflet-container",
  ".leaflet-pane",
  ".maplibregl-map",
  ".maplibregl-canvas",
  "hui-history-graph-card",
  "hui-statistics-graph-card",
  "ha-chart-base",
  "mushroom-slider",
  "ha-selector",
].join(",");

const MAP_SELECTOR = [
  "ha-map",
  "hui-map-card",
  ".leaflet-container",
  ".leaflet-pane",
  ".maplibregl-map",
  ".maplibregl-canvas",
].join(",");

let start = null;
let suppressClick = false;

function eventPath(event) {
  return typeof event.composedPath === "function" ? event.composedPath() : [];
}

function pathMatches(path, selector) {
  return path.some((node) => node instanceof Element && node.matches?.(selector));
}

function dialogOpen() {
  const roots = [document];
  const home = document.querySelector("home-assistant");
  if (home?.shadowRoot) roots.push(home.shadowRoot);
  const main = home?.shadowRoot?.querySelector("home-assistant-main");
  if (main?.shadowRoot) roots.push(main.shadowRoot);
  return roots.some((root) =>
    root.querySelector("ha-more-info-dialog, ha-dialog[open], dialog[open], .mdc-dialog--open")
  );
}

function editMode() {
  const params = new URLSearchParams(location.search);
  if (params.get("edit") === "1") return true;
  const home = document.querySelector("home-assistant");
  const main = home?.shadowRoot?.querySelector("home-assistant-main");
  const panel = main?.shadowRoot?.querySelector("ha-panel-lovelace");
  const root = panel?.shadowRoot?.querySelector("hui-root");
  return Boolean(root?.lovelace?.editMode);
}

function currentPlace() {
  const parts = location.pathname.split("/").filter(Boolean);
  return { dash: parts[0] || "", view: parts[1] || "" };
}

function dashboardIndex(dash) {
  return DASHBOARDS.findIndex((item) => item.path === dash);
}

function viewIndex(dashboard, view) {
  if (!dashboard.views.length) return 0;
  const index = dashboard.views.indexOf(view);
  return index === -1 ? 0 : index;
}

function hrefFor(dashboard, viewIdx) {
  if (!dashboard.views.length) return `/${dashboard.path}`;
  const view = dashboard.views[Math.max(0, Math.min(viewIdx, dashboard.views.length - 1))];
  return `/${dashboard.path}/${view}`;
}

function nextHref(direction) {
  const place = currentPlace();
  if (SKIP_DASHBOARDS.has(place.dash)) return null;
  const dashIdx = dashboardIndex(place.dash);
  if (dashIdx === -1) return null;

  const dashboard = DASHBOARDS[dashIdx];
  const currentView = viewIndex(dashboard, place.view);
  const nextView = currentView + direction;

  if (dashboard.views.length && nextView >= 0 && nextView < dashboard.views.length) {
    return hrefFor(dashboard, nextView);
  }

  const targetIdx = (dashIdx + direction + DASHBOARDS.length) % DASHBOARDS.length;
  const target = DASHBOARDS[targetIdx];
  const landView = direction > 0 ? 0 : Math.max(target.views.length - 1, 0);
  return hrefFor(target, landView);
}

function navigate(path) {
  if (!path || `${location.pathname}` === path) return;
  history.pushState(null, "", path);
  window.dispatchEvent(new CustomEvent("location-changed", { detail: { replace: false } }));
}

function canScrollHorizontally(path, dx) {
  for (const node of path) {
    if (!(node instanceof Element)) continue;
    const style = getComputedStyle(node);
    const overflowX = style.overflowX;
    if ((overflowX === "auto" || overflowX === "scroll") && node.scrollWidth > node.clientWidth + 4) {
      if (dx < 0 && node.scrollLeft + node.clientWidth < node.scrollWidth - 2) return true;
      if (dx > 0 && node.scrollLeft > 2) return true;
    }
  }
  return false;
}

function ignoredStart(path, x) {
  if (pathMatches(path, IGNORE_SELECTOR)) {
    const onMap = pathMatches(path, MAP_SELECTOR);
    const fromEdge = x <= EDGE_PX || x >= window.innerWidth - EDGE_PX;
    return !(onMap && fromEdge);
  }
  return false;
}

function onTouchStart(event) {
  if (event.touches.length !== 1) {
    start = null;
    return;
  }
  const touch = event.touches[0];
  const path = eventPath(event);
  start = {
    x: touch.clientX,
    y: touch.clientY,
    t: Date.now(),
    path,
    blocked: ignoredStart(path, touch.clientX) || dialogOpen() || editMode(),
  };
}

function onTouchEnd(event) {
  if (!start || event.changedTouches.length !== 1) {
    start = null;
    return;
  }
  const touch = event.changedTouches[0];
  const dx = touch.clientX - start.x;
  const dy = touch.clientY - start.y;
  const dt = Date.now() - start.t;
  const blocked = start.blocked;
  const path = start.path;
  start = null;

  if (blocked || dt > MAX_MS) return;
  const minDx = Math.max(56, window.innerWidth * 0.18);
  if (Math.abs(dx) < minDx) return;
  if (Math.abs(dx) < Math.abs(dy) * 1.4) return;
  if (canScrollHorizontally(path, dx)) return;

  const href = nextHref(dx < 0 ? 1 : -1);
  if (!href) return;

  suppressClick = true;
  navigate(href);
  window.setTimeout(() => {
    suppressClick = false;
  }, 400);
}

function onClickCapture(event) {
  if (!suppressClick) return;
  event.preventDefault();
  event.stopPropagation();
  suppressClick = false;
}

function redirectRemovedDayPlan() {
  if (location.pathname === "/dom-kopernika/dzien" || location.pathname === "/dom-kopernika") {
    history.replaceState(null, "", "/dom-kopernika/noc");
    window.dispatchEvent(new CustomEvent("location-changed", { detail: { replace: true } }));
  }
}

const NIGHT_IMAGE = { width: 2688, height: 1512 };
const NIGHT_CONTENT = { x: 324, y: 148, width: 1984, height: 1220 };
const NIGHT_HOST_PROPS = [
  "position",
  "left",
  "top",
  "width",
  "height",
  "max-width",
  "transform",
  "transform-origin",
  "z-index",
];

let nightFitHost = null;
let nightFitCard = null;
let nightFitTimer = 0;

function deepQuery(root, selector) {
  const direct = root.querySelector?.(selector);
  if (direct) return direct;
  const nodes = root.querySelectorAll ? root.querySelectorAll("*") : [];
  for (const node of nodes) {
    if (node.shadowRoot) {
      const found = deepQuery(node.shadowRoot, selector);
      if (found) return found;
    }
  }
  return null;
}

function portraitPhone() {
  return window.matchMedia("(orientation: portrait) and (max-width: 900px)").matches;
}

function nightPlanVisible() {
  const place = currentPlace();
  return place.dash === "dom-kopernika" && (place.view === "noc" || place.view === "");
}

function clearNightPlanFit() {
  if (nightFitHost) {
    for (const prop of NIGHT_HOST_PROPS) nightFitHost.style.removeProperty(prop);
    nightFitHost = null;
  }
  if (nightFitCard?.shadowRoot) {
    nightFitCard.shadowRoot.getElementById("night-plan-fit")?.remove();
    const image = nightFitCard.shadowRoot.querySelector("hui-image");
    const img = image?.shadowRoot?.querySelector("img");
    if (img) {
      img.style.removeProperty("width");
      img.style.removeProperty("height");
      img.style.removeProperty("object-fit");
    }
    nightFitCard.shadowRoot
      .querySelectorAll("hui-state-icon-element.element, hui-state-label-element.element")
      .forEach((el) => {
        const base = el.dataset.nightIconBase || (el.style.transform || "").replace(/\s*rotate\(-90deg\)\s*/g, "").trim();
        delete el.dataset.nightIconBase;
        if (base) el.style.transform = base;
        else el.style.removeProperty("transform");
      });
    nightFitCard = null;
  }
  document.documentElement.style.removeProperty("overflow");
  document.body?.style.removeProperty("overflow");
}

function restorePlanElements(card) {
  card.shadowRoot.querySelectorAll("hui-state-label-element.element").forEach((el) => {
    const base = (el.style.transform || "").replace(/\s*rotate\(-90deg\)\s*/g, "").trim();
    if (base) el.style.setProperty("transform", base, "important");
    else el.style.removeProperty("transform");
  });
  card.shadowRoot.querySelectorAll("hui-state-icon-element.element").forEach((el) => {
    if (!el.dataset.nightIconBase) {
      const inline = (el.style.transform || "").replace(/\s*rotate\(-90deg\)\s*/g, "").trim();
      const computed = getComputedStyle(el).transform;
      el.dataset.nightIconBase = inline || (computed && computed !== "none" ? computed : "translate(-50%, -50%)");
    }
    el.style.setProperty("transform", `${el.dataset.nightIconBase} rotate(-90deg)`, "important");
  });
}

function nudgeNightPlan(host, card) {
  const icons = [...card.shadowRoot.querySelectorAll(".element")];
  if (!icons.length) return;
  let minLeft = Infinity;
  let minTop = Infinity;
  let maxRight = -Infinity;
  let maxBottom = -Infinity;
  for (const el of icons) {
    const rect = el.getBoundingClientRect();
    minLeft = Math.min(minLeft, rect.left);
    minTop = Math.min(minTop, rect.top);
    maxRight = Math.max(maxRight, rect.right);
    maxBottom = Math.max(maxBottom, rect.bottom);
  }
  const pad = 6;
  let dx = 0;
  let dy = 0;
  if (minLeft < pad) dx += pad - minLeft;
  if (maxRight + dx > window.innerWidth - pad) dx -= maxRight + dx - (window.innerWidth - pad);
  if (minTop < pad) dy += pad - minTop;
  if (maxBottom + dy > window.innerHeight - pad) dy -= maxBottom + dy - (window.innerHeight - pad);
  if (!dx && !dy) return;
  const current = host.style.transform || "";
  host.style.setProperty(
    "transform",
    `translate(${dx}px, ${dy}px) ${current}`,
    "important"
  );
}

function fitNightPlan() {
  if (!portraitPhone() || !nightPlanVisible() || editMode()) {
    clearNightPlanFit();
    return;
  }
  const card = deepQuery(document, "hui-picture-elements-card");
  if (!card?.shadowRoot || !card.parentElement) return;
  const host = card.parentElement;
  if (nightFitHost && nightFitHost !== host) clearNightPlanFit();

  const scale = Math.max(
    window.innerHeight / NIGHT_CONTENT.width,
    window.innerWidth / NIGHT_CONTENT.height
  );
  const cardWidth = NIGHT_IMAGE.width * scale;
  const cardHeight = NIGHT_IMAGE.height * scale;
  const contentCx = NIGHT_CONTENT.x + NIGHT_CONTENT.width / 2;
  const contentCy = NIGHT_CONTENT.y + NIGHT_CONTENT.height / 2;
  const localDx = (contentCx - NIGHT_IMAGE.width / 2) * scale;
  const localDy = (contentCy - NIGHT_IMAGE.height / 2) * scale;
  const shiftX = localDy;
  const shiftY = -localDx;

  host.style.setProperty("position", "fixed", "important");
  host.style.setProperty("left", "50%", "important");
  host.style.setProperty("top", "50%", "important");
  host.style.setProperty("width", `${cardWidth}px`, "important");
  host.style.setProperty("height", `${cardHeight}px`, "important");
  host.style.setProperty("max-width", "none", "important");
  host.style.setProperty(
    "transform",
    `translate(calc(-50% + ${shiftX}px), calc(-50% + ${shiftY}px)) rotate(90deg)`,
    "important"
  );
  host.style.setProperty("transform-origin", "center center", "important");
  host.style.setProperty("z-index", "1", "important");

  let style = card.shadowRoot.getElementById("night-plan-fit");
  if (!style) {
    style = document.createElement("style");
    style.id = "night-plan-fit";
    card.shadowRoot.appendChild(style);
  }
  style.textContent = `
    ha-card, #root, hui-image {
      width: 100% !important;
      height: 100% !important;
      background: transparent !important;
      box-shadow: none !important;
      border: none !important;
    }
  `;
  const image = card.shadowRoot.querySelector("hui-image");
  const img = image?.shadowRoot?.querySelector("img");
  if (img) {
    img.style.setProperty("width", "100%", "important");
    img.style.setProperty("height", "100%", "important");
    img.style.setProperty("object-fit", "fill", "important");
  }
  restorePlanElements(card);
  nightFitHost = host;
  nightFitCard = card;
  document.documentElement.style.setProperty("overflow", "hidden", "important");
  document.body?.style.setProperty("overflow", "hidden", "important");
  nudgeNightPlan(host, card);
}

function scheduleNightPlanFit() {
  window.clearTimeout(nightFitTimer);
  nightFitTimer = window.setTimeout(fitNightPlan, 50);
}

if (!window.__dashboardSwipeInstalled) {
  window.__dashboardSwipeInstalled = true;
  redirectRemovedDayPlan();
  window.addEventListener("location-changed", redirectRemovedDayPlan);
  window.addEventListener("location-changed", scheduleNightPlanFit);
  window.addEventListener("resize", scheduleNightPlanFit);
  window.addEventListener("orientationchange", scheduleNightPlanFit);
  document.addEventListener("touchstart", onTouchStart, { passive: true, capture: true });
  document.addEventListener("touchend", onTouchEnd, { passive: true, capture: true });
  document.addEventListener("touchcancel", () => {
    start = null;
  }, { passive: true, capture: true });
  document.addEventListener("click", onClickCapture, true);
  window.setInterval(fitNightPlan, 700);
  scheduleNightPlanFit();
}
