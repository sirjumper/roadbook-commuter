/**
 * Roadbook Commuter Main UI Controller.
 * Connects Route Input (GPS origin + Google Places Autocomplete + Google Routes API v2 + San Jose Demo stages),
 * FIA 3-Column Roadbook renderer, Live Rally Cockpit telemetry, Bluetooth/Keyboard scrolling, and Hide/Show Map toggle.
 */

import { DEMO_ROUTES } from './demo-routes.js';
import { parseGoogleRouteToRoadbook } from './roadbook-parser.js';
import {
  fetchOsmRoute,
  geocodeOsmAddress,
  searchOsmPlaces,
} from './osm-routing.js';
import {
  attachPlacesAutocomplete,
  fetchGoogleRoute,
  getSavedApiKey,
  loadGoogleMapsJs,
  saveApiKey,
} from './google-maps.js';
import {
  RallyCockpit,
  VISIBLE_NOTES,
  WAYPOINT_TRIGGER_METERS,
  computeAnchoredWindowStart,
  renderTacticalFallbackMap,
  scrollRoadbookWindow,
} from './cockpit.js';

// DOM references
const els = {
  routeSubtitle: document.getElementById('routeSubtitle'),
  btnStartGps: document.getElementById('btnStartGps'),
  btnStartSim: document.getElementById('btnStartSim'),
  btnOpenRoute: document.getElementById('btnOpenRoute'),
  odoCell: document.getElementById('odoCell'),
  valTrip: document.getElementById('valTrip'),
  valOdo: document.getElementById('valOdo'),
  valTargetTotal: document.getElementById('valTargetTotal'),
  valCap: document.getElementById('valCap'),
  valCapSource: document.getElementById('valCapSource'),
  valSpeed: document.getElementById('valSpeed'),
  valSpeedLimit: document.getElementById('valSpeedLimit'),
  btnTripMinus: document.getElementById('btnTripMinus'),
  btnTripPlus: document.getElementById('btnTripPlus'),
  btnTripReset: document.getElementById('btnTripReset'),
  btnOdoSync: document.getElementById('btnOdoSync'),
  wptBadge: document.getElementById('wptBadge'),
  statusDot: document.getElementById('statusDot'),
  statusText: document.getElementById('statusText'),
  btnRecenter: document.getElementById('btnRecenter'),
  glancePill: document.getElementById('glancePill'),
  mapDrawer: document.getElementById('mapDrawer'),
  mapDrawerLabel: document.getElementById('mapDrawerLabel'),
  btnCloseMap: document.getElementById('btnCloseMap'),
  tacticalMapCanvas: document.getElementById('tacticalMapCanvas'),
  googleMapContainer: document.getElementById('googleMapContainer'),
  roadbookScroll: document.getElementById('roadbookScroll'),
  roadbookList: document.getElementById('roadbookList'),
  btnScrollUp: document.getElementById('btnScrollUp'),
  btnScrollDown: document.getElementById('btnScrollDown'),
  btnPrevWaypoint: document.getElementById('btnPrevWaypoint'),
  btnSkipWaypoint: document.getElementById('btnSkipWaypoint'),
  btnToggleMap: document.getElementById('btnToggleMap'),
  btnSimSpeed: document.getElementById('btnSimSpeed'),
  routeSheet: document.getElementById('routeSheet'),
  btnCloseSheet: document.getElementById('btnCloseSheet'),
  routeForm: document.getElementById('routeForm'),
  routingEngineBanner: document.getElementById('routingEngineBanner'),
  routingEngineLabel: document.getElementById('routingEngineLabel'),
  inputOrigin: document.getElementById('inputOrigin'),
  originSuggestions: document.getElementById('originSuggestions'),
  inputDestination: document.getElementById('inputDestination'),
  destinationSuggestions: document.getElementById('destinationSuggestions'),
  inputApiKey: document.getElementById('inputApiKey'),
  btnUseMyGps: document.getElementById('btnUseMyGps'),
  btnSaveApiKey: document.getElementById('btnSaveApiKey'),
  btnGenerateRoute: document.getElementById('btnGenerateRoute'),
  gpsOriginBadge: document.getElementById('gpsOriginBadge'),
  apiKeyStatus: document.getElementById('apiKeyStatus'),
  routeFormError: document.getElementById('routeFormError'),
  toggleFimPure: document.getElementById('toggleFimPure'),
  toggleFimPureSub: document.getElementById('toggleFimPureSub'),
  toggleNightMode: document.getElementById('toggleNightMode'),
  toggleNightModeSub: document.getElementById('toggleNightModeSub'),
  toggleFimColors: document.getElementById('toggleFimColors'),
  toggleFimColorsSub: document.getElementById('toggleFimColorsSub'),
  toggleLandscapeFlip: document.getElementById('toggleLandscapeFlip'),
  toggleLandscapeFlipSub: document.getElementById('toggleLandscapeFlipSub'),
  btnSaveCurrentStage: document.getElementById('btnSaveCurrentStage'),
  saveStageForm: document.getElementById('saveStageForm'),
  inputStageNickname: document.getElementById('inputStageNickname'),
  btnConfirmSaveStage: document.getElementById('btnConfirmSaveStage'),
  savedStagesList: document.getElementById('savedStagesList'),
  presetList: document.getElementById('presetList'),
  odoDialog: document.getElementById('odoDialog'),
  btnCloseOdoDialog: document.getElementById('btnCloseOdoDialog'),
  odoDialForm: document.getElementById('odoDialForm'),
  inputOdoKm: document.getElementById('inputOdoKm'),
  chkOdoResetPartial: document.getElementById('chkOdoResetPartial'),
  toast: document.getElementById('toast'),
};

const PREFS_STORAGE_KEY = 'roadbook_commuter_prefs_v1';
const SAVED_STAGES_KEY = 'roadbook_commuter_saved_stages_v1';
const MAX_SAVED_STAGES = 8;

// App State
const state = {
  roadbook: null,
  mapVisible: false, // HIDDEN BY DEFAULT to sharpen 0.5s roadbook glance discipline!
  latestTelemetry: null,
  originPlace: { useCurrentGps: true, latLng: null, label: 'Current GPS Location' },
  destinationPlace: null,
  googleMapsReady: false,
  googleMapInstance: null,
  googleMapPolyline: null,
  googleMapMarker: null,
  toastTimer: null,
  simSpeedCycle: [1, 2, 5],
  simSpeedIdx: 1,
  windowStart: 0,
  rowHeight: 110,
  prefs: {
    fimPure: false,
    nightMode: false,
    fimColors: true,
    landscapeFlip: false,
  },
};

const cockpit = new RallyCockpit({
  onTelemetry: handleTelemetryUpdate,
  onActiveRowChange: handleActiveRowChange,
  onWaypointCaptured: handleWaypointCaptured,
  onStatus: handleStatusUpdate,
  onScrollPaper: (delta) => scrollPaper(delta),
});

function loadPuristPrefs() {
  try {
    const raw = localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      state.prefs = {
        fimPure: Boolean(parsed.fimPure),
        nightMode: Boolean(parsed.nightMode),
        fimColors: parsed.fimColors !== undefined ? Boolean(parsed.fimColors) : true,
        landscapeFlip: Boolean(parsed.landscapeFlip),
      };
    }
  } catch {
    // Ignore storage unavailability
  }
}

function savePuristPrefs() {
  try {
    localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(state.prefs));
  } catch {
    // Ignore storage quota / privacy errors
  }
}

function applyPuristPrefs() {
  const { fimPure, nightMode, fimColors, landscapeFlip } = state.prefs;
  document.body.classList.toggle('theme-night', nightMode);
  document.body.classList.toggle('fim-colors', fimColors);
  document.body.classList.toggle('landscape-flipped', landscapeFlip);

  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute('content', nightMode ? '#050608' : '#0c0e12');
  }

  if (els.toggleFimPure) {
    els.toggleFimPure.classList.toggle('is-on', fimPure);
    els.toggleFimPure.setAttribute('aria-pressed', String(fimPure));
    if (els.toggleFimPureSub) {
      els.toggleFimPureSub.textContent = fimPure ? 'ON · MANUAL ONLY' : 'OFF · AUTO ≤40M';
    }
  }
  if (els.toggleNightMode) {
    els.toggleNightMode.classList.toggle('is-on', nightMode);
    els.toggleNightMode.setAttribute('aria-pressed', String(nightMode));
    if (els.toggleNightModeSub) {
      els.toggleNightModeSub.textContent = nightMode ? 'NIGHT LOW-GLARE' : 'DAY PAPER';
    }
  }
  if (els.toggleFimColors) {
    els.toggleFimColors.classList.toggle('is-on', fimColors);
    els.toggleFimColors.setAttribute('aria-pressed', String(fimColors));
    if (els.toggleFimColorsSub) {
      els.toggleFimColorsSub.textContent = fimColors ? 'HIGHLIGHTED' : 'MONOCHROME';
    }
  }
  if (els.toggleLandscapeFlip) {
    els.toggleLandscapeFlip.classList.toggle('is-on', landscapeFlip);
    els.toggleLandscapeFlip.setAttribute('aria-pressed', String(landscapeFlip));
    if (els.toggleLandscapeFlipSub) {
      els.toggleLandscapeFlipSub.textContent = landscapeFlip ? 'RIGHT TOWER' : 'LEFT TOWER';
    }
  }

  cockpit.setPureFimMode(fimPure);
  syncRoadbookViewport(true);
}

function showToast(message) {
  els.toast.textContent = message;
  els.toast.classList.add('is-visible');
  window.clearTimeout(state.toastTimer);
  state.toastTimer = window.setTimeout(() => {
    els.toast.classList.remove('is-visible');
  }, 2100);
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderHazardBadges(row) {
  const parts = [];
  if (row.speedLimitKmh) {
    parts.push(
      `<span class="speed-badge" title="Speed Limit ${row.speedLimitKmh} km/h">${row.speedLimitKmh}</span>`
    );
  }
  for (const h of row.hazards || []) {
    const cls =
      h.level >= 2
        ? 'hazard-badge--d2'
        : h.level === 1
        ? 'hazard-badge--d1'
        : 'hazard-badge--dz';
    parts.push(
      `<span class="hazard-badge ${cls}" title="${escapeHtml(h.title || h.label)}">${escapeHtml(h.label)}</span>`
    );
  }
  return parts.join('');
}

/**
 * Render the 3-column FIA/DMD2 roadbook rows into the scrolling paper container.
 */
function renderRoadbook(roadbook) {
  state.roadbook = roadbook;
  els.routeSubtitle.textContent = `${roadbook.name} · ${roadbook.totalDistanceKm} km`;

  const html = roadbook.rows
    .map((row) => {
      const boxStr = String(row.boxNumber).padStart(2, '0');
      const hazards = row.hazards || [];
      const hlD2 = hazards.some((h) => h.level >= 2) ? '1' : '0';
      const hlD1 = !Number(hlD2) && hazards.some((h) => h.level === 1) ? '1' : '0';
      const hlDz = hazards.some((h) => h.label === 'DZ') ? '1' : '0';
      return `
        <article class="rb-row" data-row-index="${row.index}" data-hl-d2="${hlD2}" data-hl-d1="${hlD1}" data-hl-dz="${hlDz}" id="rb-row-${row.index}" role="button" tabindex="0" aria-label="Tulip ${boxStr}: ${escapeHtml(row.shorthand)} at ${row.totalKm} km">
          <div class="rb-col-dist">
            <div class="rb-box-meta">
              <span class="rb-box-num">${boxStr}</span>
              <span class="rb-active-tag" data-active-label></span>
            </div>
            <div class="rb-total-km">${row.totalKm}</div>
            <div class="rb-partial-wrap">
              <span class="rb-partial-label">PART</span>
              <span class="rb-partial-km">${row.partialKm}</span>
            </div>
          </div>

          <div class="rb-col-tulip">
            <span class="rb-cap-badge" title="Outgoing Exit CAP Heading">CAP ${row.outCapFormatted}</span>
            ${row.tulipSvg}
          </div>

          <div class="rb-col-notes">
            <div class="rb-notes-top">
              <div class="rb-shorthand">${escapeHtml(row.shorthand)}</div>
              <div class="rb-badges">${renderHazardBadges(row)}</div>
            </div>
            <div class="rb-road-name">${escapeHtml(row.roadName)}</div>
            <div class="rb-raw-note">${escapeHtml(row.rawInstruction)}</div>
          </div>
        </article>
      `;
    })
    .join('');

  els.roadbookList.innerHTML = html;

  // Bind click-to-select row
  els.roadbookList.querySelectorAll('.rb-row').forEach((rowEl) => {
    rowEl.addEventListener('click', () => {
      const idx = parseInt(rowEl.dataset.rowIndex, 10);
      cockpit.setActiveRow(idx, cockpit.mode === 'sim' ? 'manual-jump' : 'manual');
    });
  });

  cockpit.loadRoadbook(roadbook);
  syncMapDisplay();
}

function handleActiveRowChange(activeIndex, { reason }) {
  const rowEls = els.roadbookList.querySelectorAll('.rb-row');
  rowEls.forEach((el) => {
    const idx = parseInt(el.dataset.rowIndex, 10);
    const isActive = idx === activeIndex;
    const isPassed = idx < activeIndex;
    el.classList.toggle('is-active', isActive);
    el.classList.toggle('is-passed', isPassed);
    const tag = el.querySelector('[data-active-label]');
    if (tag) {
      tag.textContent = isActive ? 'NEXT' : isPassed ? 'OK' : '';
    }
  });

  const totalRows = state.roadbook?.rows?.length || 0;
  state.windowStart = computeAnchoredWindowStart(totalRows, activeIndex);
  updateRecenterBadge();
  syncRoadbookViewport(reason === 'load');
}

function updateRecenterBadge() {
  if (!els.btnRecenter || !state.roadbook) return;
  const anchoredStart = computeAnchoredWindowStart(
    state.roadbook.rows.length,
    cockpit.activeIndex
  );
  const offCenter = state.windowStart !== anchoredStart;
  els.btnRecenter.classList.toggle('is-offcenter', offCenter);
  els.btnRecenter.textContent = offCenter ? 'RECENTER' : 'ROW 2 LOCK';
}

/**
 * Scroll the 4-note roadbook paper up/down WITHOUT changing the active waypoint.
 */
function scrollPaper(deltaRows) {
  if (!state.roadbook) return;
  const nextStart = scrollRoadbookWindow(
    state.roadbook.rows.length,
    state.windowStart,
    deltaRows
  );
  if (nextStart !== state.windowStart) {
    state.windowStart = nextStart;
    updateRecenterBadge();
    syncRoadbookViewport(false);
  }
}

/**
 * Snap the active upcoming note back onto the 2nd visible row.
 */
function recenterToActive() {
  if (!state.roadbook) return;
  state.windowStart = computeAnchoredWindowStart(
    state.roadbook.rows.length,
    cockpit.activeIndex
  );
  updateRecenterBadge();
  syncRoadbookViewport(false);
}

/**
 * Size every .rb-row to exactly 1/4 of #roadbookScroll so only 4 notes are ever visible,
 * then translate #roadbookList cleanly to windowStart.
 */
function syncRoadbookViewport(instant = false) {
  const scrollEl = els.roadbookScroll;
  const listEl = els.roadbookList;
  if (!scrollEl || !listEl) return;

  const viewportH = scrollEl.clientHeight;
  if (viewportH > 0) {
    state.rowHeight = viewportH / VISIBLE_NOTES;
    scrollEl.style.setProperty('--rb-row-h', `${state.rowHeight}px`);
    scrollEl.classList.toggle('is-compact', state.rowHeight < 96);
    scrollEl.classList.toggle('is-ultra-compact', state.rowHeight < 68);
  }

  if (instant) {
    listEl.classList.add('is-instant');
  } else {
    listEl.classList.remove('is-instant');
  }
  const offsetPx = state.windowStart * state.rowHeight;
  listEl.style.transform = `translate3d(0, -${offsetPx.toFixed(2)}px, 0)`;
  if (instant) {
    // Force reflow then re-enable smooth transitions
    void listEl.offsetHeight;
    listEl.classList.remove('is-instant');
  }
}

function handleWaypointCaptured(row) {
  showToast(`✓ WAYPOINT ${String(row.boxNumber).padStart(2, '0')} · ${row.shorthand} (≤${WAYPOINT_TRIGGER_METERS}m) · PARTIAL 0.00`);
}

function handleStatusUpdate({ type, message }) {
  els.statusText.textContent = message;
  els.statusDot.className = 'status-dot';
  if (type === 'gps') els.statusDot.classList.add('status-dot--gps');
  else if (type === 'sim') els.statusDot.classList.add('status-dot--sim');
  else if (type === 'warn' || type === 'error') els.statusDot.classList.add('status-dot--warn');
  else if (type === 'done') els.statusDot.classList.add('status-dot--gps');
}

function handleTelemetryUpdate(t) {
  state.latestTelemetry = t;

  els.valTrip.textContent = t.tripKm;
  els.valOdo.textContent = t.totalOdoKm;
  els.valCap.textContent = t.liveCapFormatted;
  if (els.valCapSource) {
    els.valCapSource.textContent = (t.capSource || 'deg').toUpperCase();
  }
  els.valSpeed.textContent = String(t.speedKmh);

  if (t.activeRow) {
    els.valTargetTotal.textContent = `WAYPOINT ${String(t.activeRow.boxNumber).padStart(2, '0')}`;
    els.valSpeedLimit.textContent = t.speedLimitKmh ? `LIM ${t.speedLimitKmh}` : 'LIM --';
    els.valSpeed.classList.toggle(
      'inst-value--overspeed',
      Boolean(t.speedLimitKmh && t.speedKmh > t.speedLimitKmh + 5)
    );
  }

  // Waypoint proximity countdown badge (or Hardcore FIM Pure lock indicator)
  els.wptBadge.className = 'wpt-badge';
  if (t.pureFimMode) {
    els.wptBadge.classList.add('wpt-badge--fim');
    els.wptBadge.textContent = 'FIM PURE';
  } else if (t.distToWaypoint !== null) {
    els.wptBadge.textContent =
      t.distToWaypoint >= 1000
        ? `WPT ${(t.distToWaypoint / 1000).toFixed(2)}km`
        : `WPT ${t.distToWaypoint}m`;
    if (t.distToWaypoint <= WAYPOINT_TRIGGER_METERS) {
      els.wptBadge.classList.add('wpt-badge--capture');
    } else if (t.distToWaypoint <= 120) {
      els.wptBadge.classList.add('wpt-badge--near');
    }
  } else {
    els.wptBadge.textContent = 'WPT ---m';
  }

  // Mode buttons visual state
  els.btnStartGps.classList.toggle('icon-btn--active', t.mode === 'gps');
  els.btnStartSim.classList.toggle('icon-btn--active', t.mode === 'sim' && !t.simPaused);

  if (t.mode === 'sim') {
    els.btnSimSpeed.innerHTML = `${t.simSpeedMultiplier}X SIM<span class="sub">${t.simPaused ? 'PAUSED' : 'RUNNING'}</span>`;
  } else {
    const mult = state.simSpeedCycle[state.simSpeedIdx];
    els.btnSimSpeed.innerHTML = `${mult}X SIM<span class="sub">TAP TO RUN</span>`;
  }

  if (state.mapVisible) {
    syncMapDisplay();
  }
}

/**
 * Toggle the "Hide Map" (default) vs "Show Map" safety fallback panel.
 */
function setMapVisible(visible) {
  state.mapVisible = Boolean(visible);
  els.mapDrawer.classList.toggle('is-open', state.mapVisible);
  els.btnToggleMap.classList.toggle('is-map-shown', state.mapVisible);
  els.btnToggleMap.innerHTML = state.mapVisible
    ? 'HIDE MAP<span class="sub">BACK TO GLANCE</span>'
    : 'SHOW MAP<span class="sub">HIDDEN BY DEFAULT</span>';
  els.glancePill.textContent = state.mapVisible ? 'MAP VISIBLE' : 'MAP HIDDEN';

  if (state.mapVisible) {
    syncMapDisplay();
  }
  syncRoadbookViewport(true);
}

function syncMapDisplay() {
  if (!state.mapVisible || !state.roadbook) return;

  // Use live Google Map if loaded and API key present, else crisp offline Tactical Canvas Map
  if (state.googleMapsReady && window.google?.maps) {
    els.tacticalMapCanvas.style.display = 'none';
    els.googleMapContainer.style.display = 'block';
    els.mapDrawerLabel.textContent = 'Google Map Safety Fallback · Tap Hide Map';
    updateGoogleMapFallback();
  } else {
    els.googleMapContainer.style.display = 'none';
    els.tacticalMapCanvas.style.display = 'block';
    els.mapDrawerLabel.textContent = 'Tactical Polyline Fallback · Tap Hide Map';
    renderTacticalFallbackMap(els.tacticalMapCanvas, state.roadbook, state.latestTelemetry);
  }
}

function updateGoogleMapFallback() {
  if (!window.google?.maps || !state.roadbook) return;
  const gmaps = window.google.maps;
  const path = state.roadbook.polyline;
  const pos = state.latestTelemetry?.position || path[0];

  if (!state.googleMapInstance) {
    state.googleMapInstance = new gmaps.Map(els.googleMapContainer, {
      center: pos,
      zoom: 14,
      disableDefaultUI: true,
      zoomControl: true,
    });
  }
  if (state.googleMapPolyline) state.googleMapPolyline.setMap(null);
  state.googleMapPolyline = new gmaps.Polyline({
    path,
    strokeColor: '#2563eb',
    strokeOpacity: 0.9,
    strokeWeight: 4,
    map: state.googleMapInstance,
  });

  if (pos) {
    if (!state.googleMapMarker) {
      state.googleMapMarker = new gmaps.Marker({
        position: pos,
        map: state.googleMapInstance,
        title: 'Vehicle Position',
      });
    } else {
      state.googleMapMarker.setPosition(pos);
    }
    state.googleMapInstance.panTo(pos);
  }
}

/**
 * Saved Favorite Commute Stages (1-tap offline launch from localStorage).
 */
function loadSavedStages() {
  try {
    const raw = localStorage.getItem(SAVED_STAGES_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function persistSavedStages(stages) {
  try {
    localStorage.setItem(SAVED_STAGES_KEY, JSON.stringify(stages.slice(0, MAX_SAVED_STAGES)));
  } catch {
    showToast('STORAGE FULL · DELETE AN OLD SAVED STAGE');
  }
}

function saveCurrentStage(nickname) {
  if (!state.roadbook) return;
  const cleanName = String(nickname || '').trim() || state.roadbook.name || 'Saved Commute';
  const clone = JSON.parse(JSON.stringify(state.roadbook));
  clone.name = cleanName;
  clone.rows.forEach((r, idx) => {
    r.passed = idx === 0;
  });

  const existing = loadSavedStages().filter((s) => s.name.toLowerCase() !== cleanName.toLowerCase());
  const entry = {
    id: `saved-${Date.now()}`,
    name: cleanName,
    subtitle: `${clone.rows.length} waypoints · ${clone.originLabel || 'Start'} → ${clone.destinationLabel || 'Finish'}`,
    totalDistanceKm: clone.totalDistanceKm,
    roadbook: clone,
  };
  persistSavedStages([entry, ...existing]);
  renderSavedStages();
  if (els.saveStageForm) els.saveStageForm.classList.remove('is-open');
  showToast(`SAVED STAGE · ${cleanName}`);
}

function deleteSavedStage(stageId) {
  const next = loadSavedStages().filter((s) => s.id !== stageId);
  persistSavedStages(next);
  renderSavedStages();
  showToast('REMOVED SAVED STAGE');
}

function renderSavedStages() {
  if (!els.savedStagesList) return;
  const stages = loadSavedStages();
  if (!stages.length) {
    els.savedStagesList.innerHTML =
      '<div class="saved-empty-note">No saved commutes yet. Generate any stage and tap <strong>★ SAVE CURRENT</strong> for 1-tap offline launch.</div>';
    return;
  }

  els.savedStagesList.innerHTML = stages
    .map(
      (s) => `
      <div class="saved-stage-row">
        <button type="button" class="preset-btn" data-saved-id="${escapeHtml(s.id)}">
          <div>
            <div class="preset-title">★ ${escapeHtml(s.name)}</div>
            <div class="preset-sub">${escapeHtml(s.subtitle)}</div>
          </div>
          <span class="preset-tag">${escapeHtml(s.totalDistanceKm)} KM</span>
        </button>
        <button type="button" class="saved-del-btn" data-del-saved-id="${escapeHtml(s.id)}" title="Delete saved stage" aria-label="Delete ${escapeHtml(s.name)}">×</button>
      </div>
    `
    )
    .join('');

  els.savedStagesList.querySelectorAll('[data-saved-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const found = loadSavedStages().find((s) => s.id === btn.dataset.savedId);
      if (!found?.roadbook) return;
      const clone = JSON.parse(JSON.stringify(found.roadbook));
      renderRoadbook(clone);
      closeRouteSheet();
      showToast(`LOADED: ${found.name}`);
    });
  });

  els.savedStagesList.querySelectorAll('[data-del-saved-id]').forEach((btn) => {
    btn.addEventListener('click', () => deleteSavedStage(btn.dataset.delSavedId));
  });
}

/**
 * Populate San Jose demo stage presets in the Route Setup modal.
 */
function renderDemoPresets() {
  els.presetList.innerHTML = DEMO_ROUTES.map((d) => {
    const km = (d.route.distanceMeters / 1000).toFixed(2);
    return `
      <button type="button" class="preset-btn" data-demo-id="${d.id}">
        <div>
          <div class="preset-title">${escapeHtml(d.name)}</div>
          <div class="preset-sub">${escapeHtml(d.subtitle)}</div>
        </div>
        <span class="preset-tag">${km} KM</span>
      </button>
    `;
  }).join('');

  els.presetList.querySelectorAll('.preset-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const demo = DEMO_ROUTES.find((d) => d.id === btn.dataset.demoId);
      if (!demo) return;
      const roadbook = parseGoogleRouteToRoadbook(demo.route, {
        id: demo.id,
        routeName: demo.name,
        originLabel: demo.originLabel,
        destinationLabel: demo.destinationLabel,
      });
      renderRoadbook(roadbook);
      closeRouteSheet();
      showToast(`LOADED: ${demo.name}`);
    });
  });
}

function openRouteSheet() {
  els.routeFormError.classList.remove('is-visible');
  if (els.saveStageForm) els.saveStageForm.classList.remove('is-open');
  renderSavedStages();
  els.routeSheet.classList.add('is-open');
}

function closeRouteSheet() {
  els.routeSheet.classList.remove('is-open');
}

function openOdoDialog() {
  if (!els.odoDialog || !els.inputOdoKm) return;
  els.inputOdoKm.value = (cockpit.totalOdoMeters / 1000).toFixed(2);
  els.odoDialog.classList.add('is-open');
  window.setTimeout(() => {
    els.inputOdoKm.focus();
    els.inputOdoKm.select();
  }, 60);
}

function closeOdoDialog() {
  if (!els.odoDialog) return;
  els.odoDialog.classList.remove('is-open');
}

function showFormError(msg) {
  els.routeFormError.textContent = msg;
  els.routeFormError.classList.add('is-visible');
}

/**
 * Request a single GPS fix for the Origin input (defaulting to current GPS location).
 */
function requestOriginGps(silent = false) {
  if (!('geolocation' in navigator)) {
    els.gpsOriginBadge.textContent = 'GPS UNAVAILABLE';
    return Promise.resolve(null);
  }
  els.gpsOriginBadge.textContent = 'LOCATING…';
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const latLng = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        state.originPlace = {
          useCurrentGps: true,
          latLng,
          label: `GPS (${latLng.lat.toFixed(4)}, ${latLng.lng.toFixed(4)})`,
        };
        els.inputOrigin.value = 'Current GPS Location';
        els.gpsOriginBadge.textContent = `LOCKED ±${Math.round(pos.coords.accuracy)}m`;
        resolve(latLng);
      },
      () => {
        els.gpsOriginBadge.textContent = 'MANUAL OR DEMO';
        if (!silent) {
          showToast('GPS permission unavailable — enter address or load San Jose stage');
        }
        resolve(null);
      },
      { enableHighAccuracy: true, timeout: 7000, maximumAge: 15000 }
    );
  });
}

function updateRoutingEngineBanner() {
  if (!els.routingEngineBanner || !els.routingEngineLabel) return;
  const usingGoogle = Boolean(state.googleMapsReady);
  els.routingEngineBanner.classList.toggle('is-google', usingGoogle);
  els.routingEngineLabel.textContent = usingGoogle
    ? 'GOOGLE ROUTES API · LIVE TRAFFIC READY'
    : 'FREE OPENSTREETMAP ROUTING · NO API KEY NEEDED';
}

function bindOsmAutocomplete(inputEl, listEl, onSelect) {
  if (!inputEl || !listEl) return;
  let debounceTimer = null;
  let reqSeq = 0;

  const closeList = () => {
    listEl.classList.remove('is-open');
    listEl.innerHTML = '';
  };

  inputEl.addEventListener('input', () => {
    // If Google Places Autocomplete is active, defer to Google's dropdown
    if (state.googleMapsReady) {
      closeList();
      return;
    }
    const q = inputEl.value.trim();
    if (q.length < 3 || q.toLowerCase() === 'current gps location') {
      closeList();
      return;
    }

    window.clearTimeout(debounceTimer);
    debounceTimer = window.setTimeout(async () => {
      const seq = ++reqSeq;
      const bias = state.originPlace?.latLng || state.latestTelemetry?.position || null;
      const results = await searchOsmPlaces(q, bias);
      if (seq !== reqSeq || state.googleMapsReady) return;
      if (!results.length) {
        closeList();
        return;
      }

      listEl.innerHTML = results
        .map(
          (r, idx) => `
          <button type="button" class="autocomplete-item" data-sugg-idx="${idx}" role="option">
            <span class="autocomplete-primary">${escapeHtml(r.primary)}</span>
            ${r.subtitle ? `<span class="autocomplete-sub">${escapeHtml(r.subtitle)}</span>` : ''}
          </button>
        `
        )
        .join('');
      listEl.classList.add('is-open');

      listEl.querySelectorAll('.autocomplete-item').forEach((btn) => {
        btn.addEventListener('click', () => {
          const picked = results[parseInt(btn.dataset.suggIdx, 10)];
          if (!picked) return;
          inputEl.value = picked.label;
          onSelect(picked);
          closeList();
        });
      });
    }, 300);
  });

  document.addEventListener('click', (e) => {
    if (!listEl.contains(e.target) && e.target !== inputEl) {
      closeList();
    }
  });
}

async function initGooglePlaces(apiKey) {
  if (!apiKey) {
    state.googleMapsReady = false;
    els.apiKeyStatus.textContent = 'USING FREE OSM';
    updateRoutingEngineBanner();
    return;
  }
  els.apiKeyStatus.textContent = 'LOADING GOOGLE…';
  try {
    await loadGoogleMapsJs(apiKey);
    await attachPlacesAutocomplete(els.inputOrigin, apiKey, (place) => {
      state.originPlace = { ...place, useCurrentGps: false };
      els.gpsOriginBadge.textContent = 'CUSTOM ORIGIN';
    });
    await attachPlacesAutocomplete(els.inputDestination, apiKey, (place) => {
      state.destinationPlace = place;
    });
    state.googleMapsReady = true;
    els.apiKeyStatus.textContent = 'GOOGLE ACTIVE';
    updateRoutingEngineBanner();
  } catch (err) {
    state.googleMapsReady = false;
    els.apiKeyStatus.textContent = 'USING FREE OSM';
    updateRoutingEngineBanner();
    showFormError(`${err.message} (Falling back to free OpenStreetMap routing.)`);
  }
}

function togglePref(key, onMsg, offMsg) {
  state.prefs[key] = !state.prefs[key];
  savePuristPrefs();
  applyPuristPrefs();
  showToast(state.prefs[key] ? onMsg : offMsg);
}

/**
 * Authentic ICO / RNS remote odometer button:
 *  - Single tap: ±0.01 km
 *  - Hold > 380ms: repeats ±0.01 km for 5 ticks, then smoothly ramps to ±0.10 km/tick
 */
function bindIcoHoldButton(btn, sign) {
  if (!btn) return;
  let holdTimer = null;
  let repeatTimer = null;
  let ticks = 0;
  let handledByPointer = false;

  const stopHold = () => {
    window.clearTimeout(holdTimer);
    window.clearInterval(repeatTimer);
    holdTimer = null;
    repeatTimer = null;
    ticks = 0;
    btn.classList.remove('is-ramping');
  };

  btn.addEventListener('pointerdown', (e) => {
    if (e.button !== undefined && e.button !== 0) return;
    stopHold();
    handledByPointer = true;
    cockpit.adjustTripKm(sign * 0.01);

    holdTimer = window.setTimeout(() => {
      repeatTimer = window.setInterval(() => {
        ticks += 1;
        const stepKm = ticks >= 5 ? 0.1 : 0.01;
        if (ticks >= 5) btn.classList.add('is-ramping');
        cockpit.adjustTripKm(sign * stepKm);
      }, 110);
    }, 380);
  });

  ['pointerup', 'pointerleave', 'pointercancel'].forEach((evt) => {
    btn.addEventListener(evt, stopHold);
  });

  btn.addEventListener('click', () => {
    if (handledByPointer) {
      handledByPointer = false;
      return;
    }
    cockpit.adjustTripKm(sign * 0.01);
  });
}

/**
 * Keyboard & Bluetooth Media-Key event listener for hands-free roadbook scrolling.
 */
function bindKeyboardAndMediaKeys() {
  window.addEventListener('keydown', (e) => {
    // Do not hijack typing inside inputs
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') {
      if (e.key === 'Escape') {
        closeOdoDialog();
        closeRouteSheet();
      }
      return;
    }

    switch (e.key) {
      case 'ArrowDown':
      case 'PageDown':
      case 'j':
      case 'MediaTrackNext':
        e.preventDefault();
        if (e.shiftKey) {
          cockpit.stepRow(1);
        } else {
          scrollPaper(1);
        }
        break;
      case 'ArrowUp':
      case 'PageUp':
      case 'k':
      case 'MediaTrackPrevious':
        e.preventDefault();
        if (e.shiftKey) {
          cockpit.stepRow(-1);
        } else {
          scrollPaper(-1);
        }
        break;
      case 'n':
      case 'N':
        e.preventDefault();
        cockpit.stepRow(1);
        break;
      case 'p':
      case 'P':
        e.preventDefault();
        cockpit.stepRow(-1);
        break;
      case '+':
      case '=':
      case ']':
        e.preventDefault();
        cockpit.adjustTripKm(0.01);
        break;
      case '-':
      case '_':
      case '[':
        e.preventDefault();
        cockpit.adjustTripKm(-0.01);
        break;
      case '0':
      case 'r':
        e.preventDefault();
        cockpit.resetTrip();
        showToast('PARTIAL RESET · 0.00 KM');
        break;
      case 'm':
      case 'M':
        e.preventDefault();
        setMapVisible(!state.mapVisible);
        break;
      case 'f':
      case 'F':
        e.preventDefault();
        togglePref('fimPure', 'FIM PURE ON · MANUAL NAV ONLY', 'FIM PURE OFF · AUTO ≤40M');
        break;
      case 'd':
      case 'D':
        e.preventDefault();
        togglePref('nightMode', 'NIGHT MODE · LOW-GLARE', 'DAY MODE · HIGH-CONTRAST');
        break;
      case 'h':
      case 'H':
        e.preventDefault();
        togglePref('fimColors', 'FIM HIGHLIGHTER ON', 'MONOCHROME PAPER');
        break;
      case 'l':
      case 'L':
        e.preventDefault();
        togglePref('landscapeFlip', 'LANDSCAPE · RIGHT TOWER', 'LANDSCAPE · LEFT TOWER');
        break;
      case ' ':
        e.preventDefault();
        if (cockpit.mode === 'sim') {
          cockpit.pauseSim();
        } else {
          cockpit.startSim(state.simSpeedCycle[state.simSpeedIdx]);
        }
        break;
      case 'Escape':
        if (els.odoDialog?.classList.contains('is-open')) closeOdoDialog();
        else if (els.routeSheet.classList.contains('is-open')) closeRouteSheet();
        else if (state.mapVisible) setMapVisible(false);
        break;
      default:
        break;
    }
  });
}

function bindRoadbookGestures() {
  let wheelLockUntil = 0;
  els.roadbookScroll.addEventListener(
    'wheel',
    (e) => {
      if (Math.abs(e.deltaY) < 8) return;
      e.preventDefault();
      const now = Date.now();
      if (now < wheelLockUntil) return;
      wheelLockUntil = now + 140;
      scrollPaper(e.deltaY > 0 ? 1 : -1);
    },
    { passive: false }
  );

  let touchStartY = null;
  els.roadbookScroll.addEventListener(
    'touchstart',
    (e) => {
      if (e.touches.length === 1) touchStartY = e.touches[0].clientY;
    },
    { passive: true }
  );
  els.roadbookScroll.addEventListener(
    'touchend',
    (e) => {
      if (touchStartY === null || !e.changedTouches.length) return;
      const dy = touchStartY - e.changedTouches[0].clientY;
      touchStartY = null;
      if (Math.abs(dy) >= 28) {
        scrollPaper(dy > 0 ? 1 : -1);
      }
    },
    { passive: true }
  );

  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(() => syncRoadbookViewport(true));
    ro.observe(els.roadbookScroll);
  }
}

function bindEvents() {
  // Top action buttons
  els.btnOpenRoute.addEventListener('click', openRouteSheet);
  els.btnCloseSheet.addEventListener('click', closeRouteSheet);
  els.routeSheet.addEventListener('click', (e) => {
    if (e.target === els.routeSheet) closeRouteSheet();
  });

  els.btnStartGps.addEventListener('click', () => {
    if (cockpit.mode === 'gps') {
      cockpit.stop();
      handleStatusUpdate({ type: 'idle', message: 'GPS STOPPED · STANDBY' });
    } else {
      cockpit.startGps();
    }
  });

  els.btnStartSim.addEventListener('click', () => {
    if (cockpit.mode === 'sim') {
      cockpit.pauseSim();
    } else {
      cockpit.startSim(state.simSpeedCycle[state.simSpeedIdx]);
    }
  });

  // Tap Total Odo cell to open ICO Direct-Dial Modal
  if (els.odoCell) {
    els.odoCell.addEventListener('click', openOdoDialog);
    els.odoCell.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        openOdoDialog();
      }
    });
  }

  if (els.btnCloseOdoDialog) {
    els.btnCloseOdoDialog.addEventListener('click', closeOdoDialog);
  }
  if (els.odoDialog) {
    els.odoDialog.addEventListener('click', (e) => {
      if (e.target === els.odoDialog) closeOdoDialog();
    });
    els.odoDialog.querySelectorAll('[data-odo-nudge]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const cur = Number.parseFloat(els.inputOdoKm.value) || 0;
        const delta = Number.parseFloat(btn.dataset.odoNudge) || 0;
        els.inputOdoKm.value = Math.max(0, cur + delta).toFixed(2);
      });
    });
  }
  if (els.odoDialForm) {
    els.odoDialForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const val = Number.parseFloat(els.inputOdoKm.value);
      if (Number.isFinite(val) && val >= 0) {
        const resetPart = Boolean(els.chkOdoResetPartial?.checked);
        cockpit.setTotalOdoKm(val, resetPart);
        closeOdoDialog();
        showToast(
          resetPart
            ? `ODO SET · ${val.toFixed(2)} KM · PARTIAL 0.00`
            : `ODO SET · ${val.toFixed(2)} KM`
        );
      }
    });
  }

  // Telemetry manual adjust buttons (+0.01 / -0.01 with ICO press-hold ±0.10 ramp, RST, SYNC)
  bindIcoHoldButton(els.btnTripPlus, 1);
  bindIcoHoldButton(els.btnTripMinus, -1);
  els.btnTripReset.addEventListener('click', () => {
    cockpit.resetTrip();
    showToast('PARTIAL RESET · 0.00 KM');
  });
  els.btnOdoSync.addEventListener('click', () => {
    cockpit.syncOdoToActive();
    showToast('ODO SYNCED TO PREVIOUS TULIP');
  });

  // Tap WPT badge directly from cockpit to toggle Hardcore FIM Pure Mode
  if (els.wptBadge) {
    els.wptBadge.addEventListener('click', () => {
      togglePref('fimPure', 'FIM PURE ON · MANUAL NAV ONLY', 'FIM PURE OFF · AUTO ≤40M');
    });
  }

  // Purist Rally Tower Preferences (in Setup Sheet)
  if (els.toggleFimPure) {
    els.toggleFimPure.addEventListener('click', () => {
      togglePref('fimPure', 'FIM PURE ON · MANUAL NAV ONLY', 'FIM PURE OFF · AUTO ≤40M');
    });
  }
  if (els.toggleNightMode) {
    els.toggleNightMode.addEventListener('click', () => {
      togglePref('nightMode', 'NIGHT MODE · LOW-GLARE', 'DAY MODE · HIGH-CONTRAST');
    });
  }
  if (els.toggleFimColors) {
    els.toggleFimColors.addEventListener('click', () => {
      togglePref('fimColors', 'FIM HIGHLIGHTER ON', 'MONOCHROME PAPER');
    });
  }
  if (els.toggleLandscapeFlip) {
    els.toggleLandscapeFlip.addEventListener('click', () => {
      togglePref('landscapeFlip', 'LANDSCAPE · RIGHT TOWER', 'LANDSCAPE · LEFT TOWER');
    });
  }

  // Saved Favorite Commutes
  if (els.btnSaveCurrentStage && els.saveStageForm) {
    els.btnSaveCurrentStage.addEventListener('click', () => {
      const opening = !els.saveStageForm.classList.contains('is-open');
      els.saveStageForm.classList.toggle('is-open', opening);
      if (opening && els.inputStageNickname) {
        els.inputStageNickname.value = state.roadbook?.name || '';
        els.inputStageNickname.focus();
        els.inputStageNickname.select();
      }
    });
  }
  if (els.btnConfirmSaveStage) {
    els.btnConfirmSaveStage.addEventListener('click', () => {
      saveCurrentStage(els.inputStageNickname?.value);
    });
  }
  if (els.inputStageNickname) {
    els.inputStageNickname.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        saveCurrentStage(els.inputStageNickname.value);
      }
    });
  }

  // Recenter active note back onto the 2nd visible row
  if (els.btnRecenter) {
    els.btnRecenter.addEventListener('click', recenterToActive);
  }

  // Bottom dock controls: Up/Down scroll roadbook paper ONLY; Prev/Skip change active waypoint
  els.btnScrollUp.addEventListener('click', () => scrollPaper(-1));
  els.btnScrollDown.addEventListener('click', () => scrollPaper(1));
  els.btnPrevWaypoint.addEventListener('click', () => {
    cockpit.stepRow(-1);
    showToast(`PREV · WAYPOINT ${String(cockpit.activeIndex + 1).padStart(2, '0')}`);
  });
  els.btnSkipWaypoint.addEventListener('click', () => {
    cockpit.stepRow(1);
    showToast(`SKIP · WAYPOINT ${String(cockpit.activeIndex + 1).padStart(2, '0')}`);
  });
  els.btnToggleMap.addEventListener('click', () => setMapVisible(!state.mapVisible));
  els.btnCloseMap.addEventListener('click', () => setMapVisible(false));

  bindRoadbookGestures();

  els.btnSimSpeed.addEventListener('click', () => {
    if (cockpit.mode !== 'sim') {
      cockpit.startSim(state.simSpeedCycle[state.simSpeedIdx]);
      return;
    }
    state.simSpeedIdx = (state.simSpeedIdx + 1) % state.simSpeedCycle.length;
    const nextSpeed = state.simSpeedCycle[state.simSpeedIdx];
    cockpit.setSimSpeed(nextSpeed);
    if (cockpit._simPaused) cockpit.pauseSim(false);
  });

  // Route Setup Form
  els.btnUseMyGps.addEventListener('click', () => requestOriginGps(false));

  els.inputOrigin.addEventListener('input', () => {
    if (els.inputOrigin.value.trim().toLowerCase() !== 'current gps location') {
      state.originPlace = {
        useCurrentGps: false,
        latLng: null,
        address: els.inputOrigin.value.trim(),
        label: els.inputOrigin.value.trim(),
      };
      els.gpsOriginBadge.textContent = 'MANUAL ADDRESS';
    }
  });

  els.inputDestination.addEventListener('input', () => {
    if (state.destinationPlace && els.inputDestination.value.trim() !== state.destinationPlace.label) {
      state.destinationPlace = null;
    }
  });

  bindOsmAutocomplete(els.inputOrigin, els.originSuggestions, (picked) => {
    state.originPlace = {
      useCurrentGps: false,
      latLng: picked.latLng,
      label: picked.label,
      address: picked.label,
    };
    els.gpsOriginBadge.textContent = 'ADDRESS LOCKED';
  });

  bindOsmAutocomplete(els.inputDestination, els.destinationSuggestions, (picked) => {
    state.destinationPlace = {
      latLng: picked.latLng,
      label: picked.label,
      address: picked.label,
    };
  });

  els.btnSaveApiKey.addEventListener('click', async () => {
    const key = saveApiKey(els.inputApiKey.value);
    if (key) {
      showToast('GOOGLE API KEY SAVED');
      await initGooglePlaces(key);
    } else {
      state.googleMapsReady = false;
      els.apiKeyStatus.textContent = 'USING FREE OSM';
      updateRoutingEngineBanner();
      showToast('SWITCHED TO FREE OSM ROUTING');
    }
  });

  els.routeForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    els.routeFormError.classList.remove('is-visible');

    const apiKey = saveApiKey(els.inputApiKey.value) || getSavedApiKey();
    const destText = els.inputDestination.value.trim();

    if (!destText) {
      showFormError('Please enter a destination (or pick a San Jose practice stage below).');
      return;
    }

    els.btnGenerateRoute.disabled = true;
    els.btnGenerateRoute.textContent = apiKey
      ? 'Fetching Google Routes…'
      : 'Computing Free OSM Route…';

    try {
      let originWaypoint = state.originPlace;
      if (state.originPlace.useCurrentGps) {
        const coords = state.originPlace.latLng || (await requestOriginGps(true));
        if (!coords) {
          throw new Error(
            'Could not obtain current GPS location. Please allow location access or type an origin address.'
          );
        }
        originWaypoint = { latLng: coords, label: 'Current GPS' };
      } else {
        originWaypoint = {
          ...state.originPlace,
          address: els.inputOrigin.value.trim(),
        };
      }

      const destWaypoint =
        state.destinationPlace && state.destinationPlace.label === destText
          ? state.destinationPlace
          : { address: destText, label: destText };

      let routePayload;
      let engineTag;

      if (apiKey) {
        routePayload = await fetchGoogleRoute({
          origin: originWaypoint,
          destination: destWaypoint,
          apiKey,
        });
        engineTag = 'GOOGLE';
      } else {
        // Free zero-API-key path: Photon/Nominatim geocode + OSRM turn-by-turn driving directions
        let originCoords = originWaypoint.latLng;
        let originLabel = originWaypoint.label || els.inputOrigin.value.trim();
        if (!originCoords) {
          const geoOrigin = await geocodeOsmAddress(originLabel);
          originCoords = geoOrigin.latLng;
          originLabel = geoOrigin.label;
        }

        let destCoords = destWaypoint.latLng;
        let destLabel = destWaypoint.label || destText;
        if (!destCoords) {
          const geoDest = await geocodeOsmAddress(destText, originCoords);
          destCoords = geoDest.latLng;
          destLabel = geoDest.label;
        }

        originWaypoint = { latLng: originCoords, label: originLabel };
        routePayload = await fetchOsmRoute({
          origin: originCoords,
          destination: destCoords,
        });
        destWaypoint.label = destLabel;
        engineTag = 'FREE OSM';
      }

      const roadbook = parseGoogleRouteToRoadbook(routePayload, {
        originLabel: originWaypoint.label || els.inputOrigin.value.trim(),
        destinationLabel: destWaypoint.label || destText,
      });

      renderRoadbook(roadbook);
      closeRouteSheet();
      showToast(`ROADBOOK READY · ${roadbook.rows.length} WAYPOINTS (${engineTag})`);
    } catch (err) {
      showFormError(err.message || 'Failed to compute route.');
    } finally {
      els.btnGenerateRoute.disabled = false;
      els.btnGenerateRoute.textContent = 'Generate Rally Roadbook';
    }
  });

  const handleViewportChange = () => {
    syncRoadbookViewport(true);
    if (state.mapVisible) syncMapDisplay();
  };
  window.addEventListener('resize', handleViewportChange);
  window.addEventListener('orientationchange', () => {
    window.setTimeout(handleViewportChange, 120);
  });

  bindKeyboardAndMediaKeys();
}

function registerServiceWorker() {
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    let reloadedForSw = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (reloadedForSw) return;
      reloadedForSw = true;
      window.location.reload();
    });
    navigator.serviceWorker
      .register('./sw.js')
      .then((reg) => reg.update?.())
      .catch(() => {
        // Ignore SW failure in restricted preview frames
      });
  }
}

function init() {
  try {
    screen.orientation?.unlock?.();
  } catch {
    // Some browsers disallow unlock outside fullscreen
  }
  loadPuristPrefs();
  renderDemoPresets();
  renderSavedStages();
  bindEvents();
  registerServiceWorker();
  updateRoutingEngineBanner();

  // Restore saved Google Maps API key if present
  const savedKey = getSavedApiKey();
  if (savedKey) {
    els.inputApiKey.value = savedKey;
    initGooglePlaces(savedKey);
  }

  // Silently prime GPS origin coordinates if permitted
  requestOriginGps(true);

  // Load default San Jose commute roadbook immediately so the cockpit is live on launch
  const defaultDemo = DEMO_ROUTES[0];
  const initialRoadbook = parseGoogleRouteToRoadbook(defaultDemo.route, {
    id: defaultDemo.id,
    routeName: defaultDemo.name,
    originLabel: defaultDemo.originLabel,
    destinationLabel: defaultDemo.destinationLabel,
  });
  renderRoadbook(initialRoadbook);
  applyPuristPrefs();
  setMapVisible(false); // Enforce Hide Map by default
}

init();
