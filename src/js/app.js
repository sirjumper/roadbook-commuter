/**
 * Roadbook Commuter Main UI Controller.
 * Connects Route Input (GPS origin + Google Places Autocomplete + Google Routes API v2 + San Jose Demo stages),
 * FIA 3-Column Roadbook renderer, Live Rally Cockpit telemetry, Bluetooth/Keyboard scrolling, and Hide/Show Map toggle.
 */

import { DEMO_ROUTES } from './demo-routes.js';
import {
  METERS_PER_MILE,
  convertSpeed,
  formatDistance,
  formatShortDistance,
  formatSpeedLimit,
} from './geo.js';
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
import { CoDriverVoice } from './voice.js';

// DOM references
const els = {
  routeSubtitle: document.getElementById('routeSubtitle'),
  btnStartGps: document.getElementById('btnStartGps'),
  btnStartSim: document.getElementById('btnStartSim'),
  btnOpenRoute: document.getElementById('btnOpenRoute'),
  odoCell: document.getElementById('odoCell'),
  unitOdo: document.getElementById('unitOdo'),
  unitPartial: document.getElementById('unitPartial'),
  unitSpeed: document.getElementById('unitSpeed'),
  capCell: document.getElementById('capCell'),
  capAlignCue: document.getElementById('capAlignCue'),
  colDistHeader: document.getElementById('colDistHeader'),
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
  btnCasualOdoToggle: document.getElementById('btnCasualOdoToggle'),
  wptBadge: document.getElementById('wptBadge'),
  statusDot: document.getElementById('statusDot'),
  statusText: document.getElementById('statusText'),
  casualEtaBadge: document.getElementById('casualEtaBadge'),
  btnRecenter: document.getElementById('btnRecenter'),
  mapDrawer: document.getElementById('mapDrawer'),
  mapDrawerLabel: document.getElementById('mapDrawerLabel'),
  btnCloseMap: document.getElementById('btnCloseMap'),
  offRouteBanner: document.getElementById('offRouteBanner'),
  offRouteText: document.getElementById('offRouteText'),
  btnRecalcRoute: document.getElementById('btnRecalcRoute'),
  btnDismissOffRoute: document.getElementById('btnDismissOffRoute'),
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
  btnOpenLegend: document.getElementById('btnOpenLegend'),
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
  btnModeCasual: document.getElementById('btnModeCasual'),
  btnModeStandard: document.getElementById('btnModeStandard'),
  btnModeFim: document.getElementById('btnModeFim'),
  navModeDesc: document.getElementById('navModeDesc'),
  toggleUnits: document.getElementById('toggleUnits'),
  toggleUnitsSub: document.getElementById('toggleUnitsSub'),
  toggleNightMode: document.getElementById('toggleNightMode'),
  toggleNightModeSub: document.getElementById('toggleNightModeSub'),
  toggleFimColors: document.getElementById('toggleFimColors'),
  toggleFimColorsSub: document.getElementById('toggleFimColorsSub'),
  toggleLandscapeFlip: document.getElementById('toggleLandscapeFlip'),
  toggleLandscapeFlipSub: document.getElementById('toggleLandscapeFlipSub'),
  toggleVoice: document.getElementById('toggleVoice'),
  toggleVoiceSub: document.getElementById('toggleVoiceSub'),
  toggleProShorthand: document.getElementById('toggleProShorthand'),
  toggleProShorthandSub: document.getElementById('toggleProShorthandSub'),
  toggleBlindStreets: document.getElementById('toggleBlindStreets'),
  toggleBlindStreetsSub: document.getElementById('toggleBlindStreetsSub'),
  btnSaveCurrentStage: document.getElementById('btnSaveCurrentStage'),
  saveStageForm: document.getElementById('saveStageForm'),
  inputStageNickname: document.getElementById('inputStageNickname'),
  btnConfirmSaveStage: document.getElementById('btnConfirmSaveStage'),
  savedStagesList: document.getElementById('savedStagesList'),
  presetList: document.getElementById('presetList'),
  odoDialog: document.getElementById('odoDialog'),
  odoDialogTitle: document.getElementById('odoDialogTitle'),
  odoResetPartialLabel: document.getElementById('odoResetPartialLabel'),
  btnCloseOdoDialog: document.getElementById('btnCloseOdoDialog'),
  odoDialForm: document.getElementById('odoDialForm'),
  inputOdoKm: document.getElementById('inputOdoKm'),
  chkOdoResetPartial: document.getElementById('chkOdoResetPartial'),
  legendDialog: document.getElementById('legendDialog'),
  btnCloseLegend: document.getElementById('btnCloseLegend'),
  debriefDialog: document.getElementById('debriefDialog'),
  btnCloseDebrief: document.getElementById('btnCloseDebrief'),
  btnDebriefNewStage: document.getElementById('btnDebriefNewStage'),
  debriefStageName: document.getElementById('debriefStageName'),
  debriefBadges: document.getElementById('debriefBadges'),
  debriefDist: document.getElementById('debriefDist'),
  debriefTime: document.getElementById('debriefTime'),
  debriefMapPeeks: document.getElementById('debriefMapPeeks'),
  debriefOffRoute: document.getElementById('debriefOffRoute'),
  toast: document.getElementById('toast'),
};

const PREFS_STORAGE_KEY = 'roadbook_commuter_prefs_v1';
const SAVED_STAGES_KEY = 'roadbook_commuter_saved_stages_v1';
const ACTIVE_SESSION_KEY = 'roadbook_commuter_active_session_v1';
const SESSION_MAX_AGE_MS = 2 * 60 * 60 * 1000; // 2 hours
const MAX_SAVED_STAGES = 8;

const NAV_MODE_DESCRIPTIONS = {
  casual: 'Commute Assist: clean cockpit, Row 2 bar, auto-catch, CAP cue, and remaining ETA.',
  standard: 'Rally Practice: 40m auto-advance, Pro Shorthand default, and WPT distance countdown.',
  fim: 'Hardcore FIM Pure: hides WPT countdown and disables auto-advance — 100% manual nav.',
};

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
  offRouteDismissed: false,
  wasOffRoute: false,
  recalculating: false,
  casualOdoOpen: false,
  lastSessionSaveMs: 0,
  stageStats: {
    startedAtMs: null,
    mapPeeks: 0,
    offRouteCount: 0,
    recalcCount: 0,
    debriefShown: false,
  },
  prefs: {
    navMode: 'standard', // 'casual' | 'standard' | 'fim'
    units: 'km', // 'km' | 'mi'
    nightMode: false,
    fimColors: true,
    landscapeFlip: false,
    voiceEnabled: false,
    proShorthand: true,
    blindStreets: false,
  },
};

const coDriver = new CoDriverVoice();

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
      let navMode = parsed.navMode;
      if (navMode !== 'casual' && navMode !== 'standard' && navMode !== 'fim') {
        navMode = parsed.fimPure ? 'fim' : 'standard';
      }
      state.prefs = {
        navMode,
        units: parsed.units === 'mi' ? 'mi' : 'km',
        nightMode: Boolean(parsed.nightMode),
        fimColors: parsed.fimColors !== undefined ? Boolean(parsed.fimColors) : true,
        landscapeFlip: Boolean(parsed.landscapeFlip),
        voiceEnabled: Boolean(parsed.voiceEnabled),
        proShorthand:
          parsed.proShorthand !== undefined ? Boolean(parsed.proShorthand) : navMode !== 'casual',
        blindStreets: Boolean(parsed.blindStreets),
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

function updateRoadbookUnits() {
  const units = state.prefs.units;
  const distUnitLabel = units === 'mi' ? 'MI' : 'KM';
  const speedUnitLabel = units === 'mi' ? 'MPH' : 'KM/H';

  if (els.unitOdo) els.unitOdo.textContent = distUnitLabel;
  if (els.unitPartial) els.unitPartial.textContent = distUnitLabel;
  if (els.unitSpeed) els.unitSpeed.textContent = speedUnitLabel;
  if (els.colDistHeader) els.colDistHeader.textContent = `DIST (${distUnitLabel})`;
  if (els.odoDialogTitle) els.odoDialogTitle.textContent = `ICO · Dial Total Odo (${distUnitLabel})`;
  if (els.odoResetPartialLabel) {
    els.odoResetPartialLabel.textContent = `Also reset Partial to 0.00 ${units}`;
  }

  if (state.roadbook) {
    const totalDisp = formatDistance(state.roadbook.totalDistanceMeters, units);
    els.routeSubtitle.textContent = `${state.roadbook.name} · ${totalDisp} ${units}`;

    els.roadbookList.querySelectorAll('.rb-row').forEach((rowEl) => {
      const idx = parseInt(rowEl.dataset.rowIndex, 10);
      const row = state.roadbook.rows[idx];
      if (!row) return;
      const totEl = rowEl.querySelector('.rb-total-km');
      const partEl = rowEl.querySelector('.rb-partial-km');
      const spdEl = rowEl.querySelector('.speed-badge');
      if (totEl) totEl.textContent = formatDistance(row.totalMeters, units);
      if (partEl) partEl.textContent = formatDistance(row.partialMeters, units);
      if (spdEl && row.speedLimitKmh) {
        const lim = formatSpeedLimit(row.speedLimitKmh, units);
        spdEl.textContent = String(lim);
        spdEl.title = `Speed Limit ${lim} ${units === 'mi' ? 'mph' : 'km/h'}`;
      }
    });
  }
}

function syncDockActionButton() {
  if (!els.btnSimSpeed) return;
  const isSim = cockpit.mode === 'sim';
  const voxOn = Boolean(state.prefs.voiceEnabled);
  if (isSim) {
    els.btnSimSpeed.classList.remove('dock-btn--vox-on');
    els.btnSimSpeed.innerHTML = `${cockpit._simSpeedMultiplier}X SIM<span class="sub">${
      cockpit._simPaused ? 'PAUSED' : 'RUNNING'
    }</span>`;
  } else {
    els.btnSimSpeed.classList.toggle('dock-btn--vox-on', voxOn);
    els.btnSimSpeed.innerHTML = voxOn
      ? 'VOX ON<span class="sub">CO-DRIVER ACTIVE</span>'
      : 'VOX OFF<span class="sub">CO-DRIVER VOICE</span>';
  }
}

function applyPuristPrefs({ announceVoice = false } = {}) {
  const {
    navMode,
    units,
    nightMode,
    fimColors,
    landscapeFlip,
    voiceEnabled,
    proShorthand,
    blindStreets,
  } = state.prefs;
  document.body.classList.toggle('mode-casual', navMode === 'casual');
  document.body.classList.toggle('mode-fim', navMode === 'fim');
  document.body.classList.toggle('theme-night', nightMode);
  document.body.classList.toggle('fim-colors', fimColors);
  document.body.classList.toggle('landscape-flipped', landscapeFlip);
  document.body.classList.toggle('pref-pro-shorthand', Boolean(proShorthand));
  document.body.classList.toggle('pref-blind-streets', Boolean(blindStreets));
  document.body.classList.toggle('casual-odo-open', navMode === 'casual' && state.casualOdoOpen);

  if (els.btnCasualOdoToggle) {
    els.btnCasualOdoToggle.setAttribute('aria-expanded', String(state.casualOdoOpen));
    els.btnCasualOdoToggle.textContent = state.casualOdoOpen ? 'HIDE ±' : 'ODO ±';
  }

  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute('content', nightMode ? '#050608' : '#0c0e12');
  }

  const modeButtons = [
    [els.btnModeCasual, 'casual'],
    [els.btnModeStandard, 'standard'],
    [els.btnModeFim, 'fim'],
  ];
  for (const [btn, mode] of modeButtons) {
    if (!btn) continue;
    const on = navMode === mode;
    btn.classList.toggle('is-on', on);
    btn.setAttribute('aria-pressed', String(on));
  }
  if (els.navModeDesc) {
    els.navModeDesc.textContent = NAV_MODE_DESCRIPTIONS[navMode] || NAV_MODE_DESCRIPTIONS.standard;
  }

  if (els.toggleUnits) {
    const isMi = units === 'mi';
    els.toggleUnits.classList.toggle('is-on', isMi);
    els.toggleUnits.setAttribute('aria-pressed', String(isMi));
    if (els.toggleUnitsSub) {
      els.toggleUnitsSub.textContent = isMi ? 'MI · MPH (US)' : 'KM · KM/H (FIA)';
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
  if (els.toggleVoice) {
    els.toggleVoice.classList.toggle('is-on', voiceEnabled);
    els.toggleVoice.setAttribute('aria-pressed', String(voiceEnabled));
    if (els.toggleVoiceSub) {
      els.toggleVoiceSub.textContent = voiceEnabled ? 'ON · CO-DRIVER ACTIVE' : 'OFF · SILENT COCKPIT';
    }
  }
  if (els.toggleProShorthand) {
    els.toggleProShorthand.classList.toggle('is-on', Boolean(proShorthand));
    els.toggleProShorthand.setAttribute('aria-pressed', String(Boolean(proShorthand)));
    if (els.toggleProShorthandSub) {
      els.toggleProShorthandSub.textContent = proShorthand ? 'ENGLISH HIDDEN' : 'ENGLISH VISIBLE';
    }
  }
  if (els.toggleBlindStreets) {
    els.toggleBlindStreets.classList.toggle('is-on', Boolean(blindStreets));
    els.toggleBlindStreets.setAttribute('aria-pressed', String(Boolean(blindStreets)));
    if (els.toggleBlindStreetsSub) {
      els.toggleBlindStreetsSub.textContent = blindStreets ? 'PURE TULIP + CAP' : 'STREETS VISIBLE';
    }
  }

  syncDockActionButton();
  coDriver.setEnabled(voiceEnabled, { announce: announceVoice });
  updateRoadbookUnits();
  renderDemoPresets();
  renderSavedStages();
  cockpit.setNavMode(navMode);
  syncRoadbookViewport(true);
}

function saveActiveSession(force = false) {
  if (!state.roadbook || !state.roadbook.rows?.length) return;
  const now = Date.now();
  if (!force && now - state.lastSessionSaveMs < 3500) return;
  if (cockpit.activeIndex >= state.roadbook.rows.length - 1 && state.stageStats.debriefShown) {
    clearActiveSession();
    return;
  }
  state.lastSessionSaveMs = now;
  try {
    localStorage.setItem(
      ACTIVE_SESSION_KEY,
      JSON.stringify({
        savedAt: now,
        roadbook: state.roadbook,
        activeIndex: cockpit.activeIndex,
        totalOdoMeters: cockpit.totalOdoMeters,
        tripMeters: cockpit.tripMeters,
        stageStats: state.stageStats,
      })
    );
  } catch {
    // Ignore storage quota errors
  }
}

function loadResumableSession() {
  try {
    const raw = localStorage.getItem(ACTIVE_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed?.roadbook?.rows?.length) return null;
    if (Date.now() - (parsed.savedAt || 0) > SESSION_MAX_AGE_MS) {
      clearActiveSession();
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function clearActiveSession() {
  try {
    localStorage.removeItem(ACTIVE_SESSION_KEY);
  } catch {
    // ignore
  }
}

function openLegendDialog() {
  if (els.legendDialog) els.legendDialog.classList.add('is-open');
}

function closeLegendDialog() {
  if (els.legendDialog) els.legendDialog.classList.remove('is-open');
}

function formatElapsedMmSs(ms) {
  const totalSec = Math.max(0, Math.round((ms || 0) / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function openDebriefDialog() {
  if (!els.debriefDialog || !state.roadbook) return;
  const units = state.prefs.units;
  const distMeters = Math.max(cockpit.totalOdoMeters || 0, state.roadbook.totalDistanceMeters || 0);
  const elapsedMs = state.stageStats.startedAtMs ? Date.now() - state.stageStats.startedAtMs : 0;
  const modeLabel =
    state.prefs.navMode === 'casual'
      ? 'CASUAL ASSIST'
      : state.prefs.navMode === 'fim'
      ? 'FIM PURE'
      : 'STANDARD';

  if (els.debriefStageName) {
    els.debriefStageName.textContent = state.roadbook.name || 'Stage Complete';
  }
  if (els.debriefDist) {
    els.debriefDist.textContent = `${formatDistance(distMeters, units)} ${units.toUpperCase()}`;
  }
  if (els.debriefTime) {
    els.debriefTime.textContent = formatElapsedMmSs(elapsedMs);
  }
  if (els.debriefMapPeeks) {
    els.debriefMapPeeks.textContent = String(state.stageStats.mapPeeks);
  }
  if (els.debriefOffRoute) {
    els.debriefOffRoute.textContent = String(state.stageStats.offRouteCount);
  }
  if (els.debriefBadges) {
    const badges = [`<span class="debrief-pill debrief-pill--mode">${modeLabel}</span>`];
    if (state.stageStats.mapPeeks === 0) {
      badges.push('<span class="debrief-pill debrief-pill--gold">✓ PURE GLANCE · 0 MAP PEEKS</span>');
    }
    if (state.stageStats.offRouteCount === 0) {
      badges.push('<span class="debrief-pill debrief-pill--gold">✓ CLEAN TRACK</span>');
    }
    if (state.prefs.proShorthand) {
      badges.push('<span class="debrief-pill">PRO SHORTHAND</span>');
    }
    if (state.prefs.blindStreets) {
      badges.push('<span class="debrief-pill">BLIND STREETS</span>');
    }
    els.debriefBadges.innerHTML = badges.join('');
  }

  state.stageStats.debriefShown = true;
  clearActiveSession();
  window.clearTimeout(state.toastTimer);
  els.toast.classList.remove('is-visible');
  els.debriefDialog.classList.add('is-open');
}

function closeDebriefDialog() {
  if (els.debriefDialog) els.debriefDialog.classList.remove('is-open');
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
  const units = state.prefs.units;
  const parts = [];
  if (row.speedLimitKmh) {
    const lim = formatSpeedLimit(row.speedLimitKmh, units);
    const unitTxt = units === 'mi' ? 'mph' : 'km/h';
    parts.push(
      `<span class="speed-badge" title="Speed Limit ${lim} ${unitTxt}">${lim}</span>`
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
 * Render an empty rally stage placeholder on launch until the user sets a route or picks a stage.
 */
function renderEmptyStage() {
  cockpit.stop();
  cockpit.roadbook = null;
  state.roadbook = null;
  state.windowStart = 0;
  state.offRouteDismissed = false;
  state.wasOffRoute = false;
  document.body.classList.remove('has-stage', 'is-driving-gps');
  if (els.offRouteBanner) els.offRouteBanner.classList.remove('is-visible');
  if (els.casualEtaBadge) {
    els.casualEtaBadge.textContent = '';
    els.casualEtaBadge.classList.remove('is-visible');
  }

  const resumable = loadResumableSession();
  const resumeBtnHtml = resumable
    ? `<button type="button" class="empty-stage-resume" id="btnEmptyResumeStage">↻ Resume: ${escapeHtml(
        resumable.roadbook.name || 'Last Stage'
      )}</button>`
    : '';

  els.routeSubtitle.textContent = 'No Stage Loaded · Tap ROUTE';
  els.roadbookList.classList.add('is-empty');
  els.roadbookList.style.transform = 'translate3d(0, 0, 0)';
  els.roadbookList.innerHTML = `
    <div class="empty-stage">
      <span class="empty-stage-badge">FIA · DIGITAL ROADBOOK</span>
      <h2 class="empty-stage-title">Empty Stage</h2>
      <p class="empty-stage-sub">Tap <strong>ROUTE</strong> to enter any destination, load a saved commute, or pick a practice stage.</p>
      <div class="empty-stage-actions">
        <button type="button" class="empty-stage-cta" id="btnEmptyOpenRoute">Set Route / Stage</button>
        ${resumeBtnHtml}
        <button type="button" class="empty-stage-legend" id="btnEmptyLegend">? 10-Sec Roadbook Legend</button>
      </div>
    </div>
  `;

  const cta = document.getElementById('btnEmptyOpenRoute');
  if (cta) cta.addEventListener('click', openRouteSheet);
  const legendBtn = document.getElementById('btnEmptyLegend');
  if (legendBtn) legendBtn.addEventListener('click', openLegendDialog);
  const resumeBtn = document.getElementById('btnEmptyResumeStage');
  if (resumeBtn && resumable) {
    resumeBtn.addEventListener('click', () => {
      renderRoadbook(resumable.roadbook, { restoreSession: resumable });
      showToast(`RESUMED · WPT ${String((resumable.activeIndex || 0) + 1).padStart(2, '0')}`);
    });
  }

  if (els.btnRecenter) {
    els.btnRecenter.classList.remove('is-offcenter');
  }
  handleStatusUpdate({ type: 'idle', message: 'EMPTY STAGE · TAP ROUTE' });
  cockpit._emitTelemetry();
}

/**
 * Render the 3-column FIA/DMD2 roadbook rows into the scrolling paper container.
 * When `liveSwap` is true (off-route recalculation), preserves active GPS watch & compass.
 */
function renderRoadbook(roadbook, { liveSwap = false, restoreSession = null } = {}) {
  state.roadbook = roadbook;
  state.offRouteDismissed = false;
  state.wasOffRoute = false;
  document.body.classList.add('has-stage');
  if (els.offRouteBanner) els.offRouteBanner.classList.remove('is-visible');
  closeDebriefDialog();

  if (restoreSession?.stageStats) {
    state.stageStats = { ...restoreSession.stageStats, debriefShown: false };
  } else if (!liveSwap) {
    state.stageStats = {
      startedAtMs: null,
      mapPeeks: 0,
      offRouteCount: 0,
      recalcCount: 0,
      debriefShown: false,
    };
  } else {
    state.stageStats.recalcCount += 1;
    state.stageStats.debriefShown = false;
  }

  els.roadbookList.classList.remove('is-empty');
  const units = state.prefs.units;
  const totalDisp = formatDistance(roadbook.totalDistanceMeters, units);
  els.routeSubtitle.textContent = `${roadbook.name} · ${totalDisp} ${units}`;

  const html = roadbook.rows
    .map((row) => {
      const boxStr = String(row.boxNumber).padStart(2, '0');
      const hazards = row.hazards || [];
      const hlD2 = hazards.some((h) => h.level >= 2) ? '1' : '0';
      const hlD1 = !Number(hlD2) && hazards.some((h) => h.level === 1) ? '1' : '0';
      const hlDz = hazards.some((h) => h.label === 'DZ') ? '1' : '0';
      const totalStr = formatDistance(row.totalMeters, units);
      const partialStr = formatDistance(row.partialMeters, units);
      return `
        <article class="rb-row" data-row-index="${row.index}" data-hl-d2="${hlD2}" data-hl-d1="${hlD1}" data-hl-dz="${hlDz}" id="rb-row-${row.index}" role="button" tabindex="0" aria-label="Tulip ${boxStr}: ${escapeHtml(row.shorthand)} at ${totalStr} ${units}">
          <div class="rb-approach-track" aria-hidden="true"><div class="rb-approach-fill"></div></div>
          <div class="rb-col-dist">
            <div class="rb-box-meta">
              <span class="rb-box-num">${boxStr}</span>
              <span class="rb-active-tag" data-active-label></span>
            </div>
            <div class="rb-total-km">${totalStr}</div>
            <div class="rb-partial-wrap">
              <span class="rb-partial-label">PART</span>
              <span class="rb-partial-km">${partialStr}</span>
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

  coDriver.resetForRoadbook(roadbook.id || roadbook.name);
  if (liveSwap) {
    cockpit.replaceRoadbookLive(roadbook);
  } else {
    cockpit.loadRoadbook(roadbook);
    if (restoreSession) {
      cockpit.restoreProgress({
        activeIndex: restoreSession.activeIndex,
        totalOdoMeters: restoreSession.totalOdoMeters,
        tripMeters: restoreSession.tripMeters,
      });
      handleStatusUpdate({ type: 'idle', message: 'RESUMED · TAP GPS OR SIM' });
    } else {
      handleStatusUpdate({ type: 'idle', message: 'STAGE READY · TAP GPS' });
    }
  }
  saveActiveSession(true);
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
  if (reason !== 'load') {
    saveActiveSession(true);
  }
}

function updateRecenterBadge() {
  if (!els.btnRecenter || !state.roadbook) return;
  const anchoredStart = computeAnchoredWindowStart(
    state.roadbook.rows.length,
    cockpit.activeIndex
  );
  const offCenter = state.windowStart !== anchoredStart;
  els.btnRecenter.classList.toggle('is-offcenter', offCenter);
  els.btnRecenter.textContent = '↩ ROW 2';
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
  const offsetPx = state.roadbook ? state.windowStart * state.rowHeight : 0;
  listEl.style.transform = `translate3d(0, -${offsetPx.toFixed(2)}px, 0)`;
  if (instant) {
    // Force reflow then re-enable smooth transitions
    void listEl.offsetHeight;
    listEl.classList.remove('is-instant');
  }
}

function handleWaypointCaptured(row, meta = {}) {
  const boxStr = String(row.boxNumber).padStart(2, '0');
  const isFinish = row.maneuver === 'ARRIVE' || row.index === (state.roadbook?.rows?.length || 0) - 1;
  if (meta.autoCatch) {
    showToast(`↪ AUTO-CATCH · WAYPOINT ${boxStr} · ${row.shorthand} · PARTIAL 0.00`);
  } else {
    showToast(`✓ WAYPOINT ${boxStr} · ${row.shorthand} (≤${WAYPOINT_TRIGGER_METERS}m) · PARTIAL 0.00`);
  }
  if (isFinish && !state.stageStats.debriefShown) {
    window.setTimeout(openDebriefDialog, 650);
  } else {
    saveActiveSession(true);
  }
}

function handleStatusUpdate({ type, message }) {
  els.statusText.textContent = message;
  els.statusDot.className = 'status-dot';
  if (type === 'gps') els.statusDot.classList.add('status-dot--gps');
  else if (type === 'sim') els.statusDot.classList.add('status-dot--sim');
  else if (type === 'warn' || type === 'error') els.statusDot.classList.add('status-dot--warn');
  else if (type === 'done') els.statusDot.classList.add('status-dot--gps');
}

function updateOffRouteBanner(t) {
  if (!els.offRouteBanner) return;
  const isOff = Boolean(state.roadbook && t.offRoute);

  if (isOff && !state.wasOffRoute) {
    state.offRouteDismissed = false;
    state.stageStats.offRouteCount += 1;
    coDriver.speak('Off route.');
  } else if (!isOff && state.wasOffRoute) {
    state.offRouteDismissed = false;
  }
  state.wasOffRoute = isOff;

  const shouldShow = isOff && !state.offRouteDismissed;
  const wasVisible = els.offRouteBanner.classList.contains('is-visible');
  els.offRouteBanner.classList.toggle('is-visible', shouldShow);

  if (shouldShow && els.offRouteText) {
    const distTxt = formatShortDistance(t.distFromRouteMeters || 0, state.prefs.units);
    els.offRouteText.textContent = `OFF ROUTE · ${distTxt}`;
  }

  if (wasVisible !== shouldShow) {
    syncRoadbookViewport(true);
  }
}

/**
 * Option B: User-triggered 1-tap off-route recalculation from current GPS position
 * to the loaded stage's destination, regenerating a fresh roadbook seamlessly.
 */
async function recalculateRouteFromGps() {
  if (!state.roadbook || state.recalculating) return;
  const lastRow = state.roadbook.rows?.[state.roadbook.rows.length - 1];
  const destCoords =
    lastRow?.waypoint || state.roadbook.polyline?.[state.roadbook.polyline.length - 1];
  if (!destCoords) {
    showToast('CANNOT RECALCULATE · NO DESTINATION');
    return;
  }

  const originCoords = cockpit.position || (await requestOriginGps(true));
  if (!originCoords) {
    showToast('GPS POSITION NEEDED TO RECALCULATE');
    return;
  }

  state.recalculating = true;
  if (els.btnRecalcRoute) {
    els.btnRecalcRoute.disabled = true;
    els.btnRecalcRoute.textContent = 'RECALC…';
  }

  try {
    const apiKey = getSavedApiKey();
    const destLabel = state.roadbook.destinationLabel || state.roadbook.name || 'Destination';
    let routePayload;
    let engineTag;

    if (apiKey) {
      routePayload = await fetchGoogleRoute({
        origin: { latLng: originCoords, label: 'Current GPS' },
        destination: { latLng: destCoords, label: destLabel },
        apiKey,
      });
      engineTag = 'GOOGLE';
    } else {
      routePayload = await fetchOsmRoute({
        origin: originCoords,
        destination: destCoords,
        heading: cockpit.liveCap,
      });
      engineTag = 'FREE OSM';
    }

    const newRoadbook = parseGoogleRouteToRoadbook(routePayload, {
      originLabel: 'Recalc GPS',
      destinationLabel: destLabel,
      routeName: `Recalc → ${destLabel}`,
    });

    const keepLiveGps = cockpit.mode === 'gps';
    renderRoadbook(newRoadbook, { liveSwap: keepLiveGps });
    coDriver.speak('Roadbook recalculated.');
    showToast(`RECALCULATED · ${newRoadbook.rows.length} WAYPOINTS (${engineTag})`);
  } catch (err) {
    showToast(`RECALC FAILED · ${err.message || 'Check connection'}`);
  } finally {
    state.recalculating = false;
    if (els.btnRecalcRoute) {
      els.btnRecalcRoute.disabled = false;
      els.btnRecalcRoute.textContent = '↻ RECALC';
    }
  }
}

function updateCasualApproachBar(t) {
  const activeEl = els.roadbookList.querySelector('.rb-row.is-active');
  if (!activeEl) return;

  if (t.navMode !== 'casual' || t.distToWaypoint === null) {
    activeEl.style.setProperty('--approach-pct', '0%');
    activeEl.classList.remove('is-approach-amber', 'is-approach-capture');
    return;
  }

  const dist = t.distToWaypoint;
  let pct = 0;
  let color = '#eab308';
  if (dist <= WAYPOINT_TRIGGER_METERS) {
    pct = 100;
    color = '#16a34a';
  } else if (dist < 250) {
    pct = ((250 - dist) / (250 - WAYPOINT_TRIGGER_METERS)) * 100;
    color = dist <= 100 ? '#f59e0b' : '#eab308';
  }

  activeEl.style.setProperty('--approach-pct', `${pct.toFixed(1)}%`);
  activeEl.style.setProperty('--approach-color', color);
  activeEl.classList.toggle('is-approach-capture', dist <= WAYPOINT_TRIGGER_METERS);
  activeEl.classList.toggle('is-approach-amber', dist > WAYPOINT_TRIGGER_METERS && dist <= 100);
}

function updateCasualCapCue(t) {
  if (!els.capCell || !els.capAlignCue) return;
  els.capCell.classList.remove('is-cap-aligned', 'is-cap-off');

  if (t.navMode !== 'casual' || t.liveCap === null || t.legCapDelta === null) {
    els.capAlignCue.textContent = '';
    return;
  }

  const absDelta = Math.round(Math.abs(t.legCapDelta));
  if (absDelta <= 15) {
    els.capCell.classList.add('is-cap-aligned');
    els.capAlignCue.textContent = '✓ ON CAP';
  } else {
    els.capCell.classList.add('is-cap-off');
    els.capAlignCue.textContent = t.legCapDelta < 0 ? `◄ ${absDelta}°` : `► ${absDelta}°`;
  }
}

function updateCasualEtaBadge(t) {
  if (!els.casualEtaBadge) return;
  if (!state.roadbook || t.navMode !== 'casual') {
    els.casualEtaBadge.textContent = '';
    els.casualEtaBadge.classList.remove('is-visible');
    return;
  }
  const totalM = Math.max(1, state.roadbook.totalDistanceMeters || 0);
  const remM = Math.max(0, totalM - (t.totalOdoMeters || 0));
  const units = state.prefs.units;
  const distTxt = `${formatDistance(remM, units)} ${units.toUpperCase()}`;

  // Estimate remaining minutes from roadbook duration ratio (or 42 km/h fallback)
  let etaMin = null;
  if (state.roadbook.totalDurationSeconds && totalM > 0) {
    etaMin = Math.max(1, Math.round(((remM / totalM) * state.roadbook.totalDurationSeconds) / 60));
  } else if (remM > 0) {
    etaMin = Math.max(1, Math.round((remM / 1000 / 42) * 60));
  }
  els.casualEtaBadge.textContent = remM < 60 ? 'ARRIVING' : `REM ${distTxt} · ~${etaMin}M`;
  els.casualEtaBadge.classList.add('is-visible');
}

function handleTelemetryUpdate(t) {
  state.latestTelemetry = t;
  const units = state.prefs.units;

  if (!state.stageStats.startedAtMs && state.roadbook && (t.mode === 'gps' || (t.mode === 'sim' && !t.simPaused))) {
    state.stageStats.startedAtMs = Date.now();
  }

  // Auto-compact driving header when Live GPS is active
  const wasDrivingGps = document.body.classList.contains('is-driving-gps');
  const isDrivingGps = Boolean(state.roadbook && t.mode === 'gps');
  document.body.classList.toggle('is-driving-gps', isDrivingGps);
  if (wasDrivingGps !== isDrivingGps) {
    syncRoadbookViewport(true);
  }

  els.valTrip.textContent = formatDistance(t.tripMeters, units);
  els.valOdo.textContent = formatDistance(t.totalOdoMeters, units);
  els.valCap.textContent = t.liveCapFormatted;
  if (els.valCapSource) {
    els.valCapSource.textContent = (t.capSource || 'deg').toUpperCase();
  }

  const dispSpeed = convertSpeed(t.speedKmh, units);
  els.valSpeed.textContent = String(dispSpeed);

  if (t.activeRow) {
    els.valTargetTotal.textContent = `WAYPOINT ${String(t.activeRow.boxNumber).padStart(2, '0')}`;
    const dispLimit = formatSpeedLimit(t.speedLimitKmh, units);
    els.valSpeedLimit.textContent = dispLimit ? `LIM ${dispLimit}` : 'LIM --';
    els.valSpeed.classList.toggle(
      'inst-value--overspeed',
      Boolean(t.speedLimitKmh && t.speedKmh > t.speedLimitKmh + 5)
    );
  } else {
    els.valTargetTotal.textContent = 'NO STAGE';
    els.valSpeedLimit.textContent = 'LIM --';
    els.valSpeed.classList.remove('inst-value--overspeed');
  }

  // Waypoint proximity countdown badge (or Hardcore FIM Pure / Casual Assist badge)
  els.wptBadge.className = 'wpt-badge';
  if (t.pureFimMode) {
    els.wptBadge.classList.add('wpt-badge--fim');
    els.wptBadge.textContent = 'FIM PURE';
  } else if (t.distToWaypoint !== null) {
    const prefix = t.navMode === 'casual' ? 'CAS' : 'WPT';
    els.wptBadge.textContent = `${prefix} ${formatShortDistance(t.distToWaypoint, units)}`;
    if (t.distToWaypoint <= WAYPOINT_TRIGGER_METERS) {
      els.wptBadge.classList.add('wpt-badge--capture');
    } else if (t.distToWaypoint <= 120) {
      els.wptBadge.classList.add('wpt-badge--near');
    } else if (t.navMode === 'casual') {
      els.wptBadge.classList.add('wpt-badge--casual');
    }
  } else {
    els.wptBadge.textContent =
      t.navMode === 'casual'
        ? units === 'mi'
          ? 'CAS ---ft'
          : 'CAS ---m'
        : units === 'mi'
        ? 'WPT ---ft'
        : 'WPT ---m';
    if (t.navMode === 'casual') {
      els.wptBadge.classList.add('wpt-badge--casual');
    }
  }

  // Option B Off-Route Recalc Banner, Casual ETA, P1 Approach Bar, P7 Live CAP Cue & Co-Driver Voice
  updateOffRouteBanner(t);
  updateCasualEtaBadge(t);
  updateCasualApproachBar(t);
  updateCasualCapCue(t);
  coDriver.handleTelemetry(t, units);

  // Mode buttons visual state & smart 6th dock button (VOX when idle/GPS, SIM speed when simulating)
  els.btnStartGps.classList.toggle('icon-btn--active', t.mode === 'gps');
  els.btnStartSim.classList.toggle('icon-btn--active', t.mode === 'sim' && !t.simPaused);
  syncDockActionButton();

  if (t.mode === 'gps' || (t.mode === 'sim' && !t.simPaused)) {
    saveActiveSession(false);
  }

  if (state.mapVisible) {
    syncMapDisplay();
  }
}

/**
 * Toggle the "Hide Map" (default) vs "Show Map" safety fallback panel.
 */
function setMapVisible(visible) {
  const nextVisible = Boolean(visible);
  if (nextVisible && !state.mapVisible && state.roadbook) {
    state.stageStats.mapPeeks += 1;
  }
  state.mapVisible = nextVisible;
  els.mapDrawer.classList.toggle('is-open', state.mapVisible);
  els.btnToggleMap.classList.toggle('is-map-shown', state.mapVisible);
  els.btnToggleMap.innerHTML = state.mapVisible
    ? 'HIDE MAP<span class="sub">BACK TO GLANCE</span>'
    : 'SHOW MAP<span class="sub">HIDDEN</span>';

  if (state.mapVisible) {
    syncMapDisplay();
  }
  syncRoadbookViewport(true);
}

function syncMapDisplay() {
  if (!state.mapVisible) return;
  if (!state.roadbook) {
    els.googleMapContainer.style.display = 'none';
    els.tacticalMapCanvas.style.display = 'block';
    els.mapDrawerLabel.textContent = 'No Stage Loaded · Tap ROUTE to generate';
    const ctx = els.tacticalMapCanvas.getContext('2d');
    const rect = els.tacticalMapCanvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(240, rect.width || 360);
    const h = Math.max(120, rect.height || 180);
    els.tacticalMapCanvas.width = Math.round(w * dpr);
    els.tacticalMapCanvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#11151c';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#8b95a5';
    ctx.font = '700 12px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('NO ROUTE LOADED · TAP ROUTE', w / 2, h / 2);
    return;
  }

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
    totalDistanceMeters: clone.totalDistanceMeters,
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
  const units = state.prefs.units;
  const unitTag = units === 'mi' ? 'MI' : 'KM';
  if (!stages.length) {
    els.savedStagesList.innerHTML =
      '<div class="saved-empty-note">No saved commutes yet. Generate any stage and tap <strong>★ SAVE CURRENT</strong> for 1-tap offline launch.</div>';
    return;
  }

  els.savedStagesList.innerHTML = stages
    .map((s) => {
      const meters = s.totalDistanceMeters ?? s.roadbook?.totalDistanceMeters ?? Number(s.totalDistanceKm || 0) * 1000;
      const distLabel = formatDistance(meters, units);
      return `
      <div class="saved-stage-row">
        <button type="button" class="preset-btn" data-saved-id="${escapeHtml(s.id)}">
          <div>
            <div class="preset-title">★ ${escapeHtml(s.name)}</div>
            <div class="preset-sub">${escapeHtml(s.subtitle)}</div>
          </div>
          <span class="preset-tag">${escapeHtml(distLabel)} ${unitTag}</span>
        </button>
        <button type="button" class="saved-del-btn" data-del-saved-id="${escapeHtml(s.id)}" title="Delete saved stage" aria-label="Delete ${escapeHtml(s.name)}">×</button>
      </div>
    `;
    })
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
  const units = state.prefs.units;
  const unitTag = units === 'mi' ? 'MI' : 'KM';
  els.presetList.innerHTML = DEMO_ROUTES.map((d) => {
    const dist = formatDistance(d.route.distanceMeters, units);
    return `
      <button type="button" class="preset-btn" data-demo-id="${d.id}">
        <div>
          <div class="preset-title">${escapeHtml(d.name)}</div>
          <div class="preset-sub">${escapeHtml(d.subtitle)}</div>
        </div>
        <span class="preset-tag">${dist} ${unitTag}</span>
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
  const divisor = state.prefs.units === 'mi' ? METERS_PER_MILE : 1000;
  els.inputOdoKm.value = (cockpit.totalOdoMeters / divisor).toFixed(2);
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

const NAV_MODE_TOASTS = {
  casual: 'CASUAL ASSIST · CLEAN COCKPIT + ETA',
  standard: 'STANDARD · PRO SHORTHAND + AUTO ≤40M',
  fim: 'FIM PURE ON · 100% MANUAL NAV',
};

function setNavModePref(mode) {
  const valid = mode === 'casual' || mode === 'fim' ? mode : 'standard';
  state.prefs.navMode = valid;
  // Persona 1 (Casual) defaults English translation ON; Persona 2 (Standard) defaults Pro Shorthand ON
  if (valid === 'casual') {
    state.prefs.proShorthand = false;
    state.casualOdoOpen = false;
  } else if (valid === 'standard') {
    state.prefs.proShorthand = true;
  }
  savePuristPrefs();
  applyPuristPrefs();
  showToast(NAV_MODE_TOASTS[valid]);
}

function cycleNavMode() {
  const order = ['standard', 'casual', 'fim'];
  const next = order[(order.indexOf(state.prefs.navMode) + 1) % order.length];
  setNavModePref(next);
}

function toggleUnitsPref() {
  state.prefs.units = state.prefs.units === 'mi' ? 'km' : 'mi';
  savePuristPrefs();
  applyPuristPrefs();
  showToast(state.prefs.units === 'mi' ? 'UNITS · MILES & MPH' : 'UNITS · KM & KM/H (FIA)');
}

function toggleVoicePref() {
  if (!state.prefs.voiceEnabled && !coDriver.isSupported()) {
    showToast('VOICE CALLOUTS NOT SUPPORTED IN THIS BROWSER');
    return;
  }
  state.prefs.voiceEnabled = !state.prefs.voiceEnabled;
  savePuristPrefs();
  applyPuristPrefs({ announceVoice: state.prefs.voiceEnabled });
  showToast(
    state.prefs.voiceEnabled ? 'CO-DRIVER VOICE ON' : 'CO-DRIVER VOICE MUTED'
  );
}

/**
 * Authentic ICO / RNS remote odometer button:
 *  - Single tap: ±0.01 (km or mi)
 *  - Hold > 380ms: repeats ±0.01 for 5 ticks, then smoothly ramps to ±0.10/tick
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
    cockpit.adjustTripUnits(sign * 0.01, state.prefs.units);

    holdTimer = window.setTimeout(() => {
      repeatTimer = window.setInterval(() => {
        ticks += 1;
        const step = ticks >= 5 ? 0.1 : 0.01;
        if (ticks >= 5) btn.classList.add('is-ramping');
        cockpit.adjustTripUnits(sign * step, state.prefs.units);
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
    cockpit.adjustTripUnits(sign * 0.01, state.prefs.units);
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
        cockpit.adjustTripUnits(0.01, state.prefs.units);
        break;
      case '-':
      case '_':
      case '[':
        e.preventDefault();
        cockpit.adjustTripUnits(-0.01, state.prefs.units);
        break;
      case '0':
      case 'r':
        e.preventDefault();
        cockpit.resetTrip();
        showToast(`PARTIAL RESET · 0.00 ${state.prefs.units.toUpperCase()}`);
        break;
      case 'm':
      case 'M':
        e.preventDefault();
        setMapVisible(!state.mapVisible);
        break;
      case 'c':
      case 'C':
        e.preventDefault();
        setNavModePref(state.prefs.navMode === 'casual' ? 'standard' : 'casual');
        break;
      case 'f':
      case 'F':
        e.preventDefault();
        setNavModePref(state.prefs.navMode === 'fim' ? 'standard' : 'fim');
        break;
      case 'u':
      case 'U':
        e.preventDefault();
        toggleUnitsPref();
        break;
      case 'v':
      case 'V':
        e.preventDefault();
        toggleVoicePref();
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
        if (!state.roadbook) {
          showToast('EMPTY STAGE · TAP ROUTE TO LOAD A STAGE');
          openRouteSheet();
        } else if (cockpit.mode === 'sim') {
          cockpit.pauseSim();
        } else {
          cockpit.startSim(state.simSpeedCycle[state.simSpeedIdx]);
        }
        break;
      case 'Escape':
        if (els.legendDialog?.classList.contains('is-open')) closeLegendDialog();
        else if (els.debriefDialog?.classList.contains('is-open')) closeDebriefDialog();
        else if (els.odoDialog?.classList.contains('is-open')) closeOdoDialog();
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

  // 10-Second Rally Shorthand Legend Modal
  if (els.btnOpenLegend) {
    els.btnOpenLegend.addEventListener('click', () => {
      closeRouteSheet();
      openLegendDialog();
    });
  }
  if (els.btnCloseLegend) {
    els.btnCloseLegend.addEventListener('click', closeLegendDialog);
  }
  if (els.legendDialog) {
    els.legendDialog.addEventListener('click', (e) => {
      if (e.target === els.legendDialog) closeLegendDialog();
    });
  }

  // Post-Stage Finish Debrief Modal
  if (els.btnCloseDebrief) {
    els.btnCloseDebrief.addEventListener('click', closeDebriefDialog);
  }
  if (els.btnDebriefNewStage) {
    els.btnDebriefNewStage.addEventListener('click', () => {
      closeDebriefDialog();
      openRouteSheet();
    });
  }
  if (els.debriefDialog) {
    els.debriefDialog.addEventListener('click', (e) => {
      if (e.target === els.debriefDialog) closeDebriefDialog();
    });
  }

  els.btnStartGps.addEventListener('click', () => {
    cockpit.unlockAudio();
    coDriver.unlockOnGesture();
    if (cockpit.mode === 'gps') {
      cockpit.stop();
      coDriver.cancel();
      handleStatusUpdate({
        type: 'idle',
        message: state.roadbook ? 'GPS STOPPED · STANDBY' : 'EMPTY STAGE · TAP ROUTE',
      });
    } else {
      cockpit.startGps();
    }
  });

  els.btnStartSim.addEventListener('click', () => {
    cockpit.unlockAudio();
    coDriver.unlockOnGesture();
    if (!state.roadbook) {
      showToast('EMPTY STAGE · TAP ROUTE TO LOAD A STAGE');
      openRouteSheet();
      return;
    }
    if (cockpit.mode === 'sim') {
      cockpit.pauseSim();
      if (cockpit._simPaused) coDriver.cancel();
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
        const unitLabel = state.prefs.units.toUpperCase();
        cockpit.setTotalOdoUnits(val, state.prefs.units, resetPart);
        saveActiveSession(true);
        closeOdoDialog();
        showToast(
          resetPart
            ? `ODO SET · ${val.toFixed(2)} ${unitLabel} · PARTIAL 0.00`
            : `ODO SET · ${val.toFixed(2)} ${unitLabel}`
        );
      }
    });
  }

  // Telemetry manual adjust buttons (+0.01 / -0.01 with ICO press-hold ±0.10 ramp, RST, SYNC)
  bindIcoHoldButton(els.btnTripPlus, 1);
  bindIcoHoldButton(els.btnTripMinus, -1);
  els.btnTripReset.addEventListener('click', () => {
    cockpit.resetTrip();
    saveActiveSession(true);
    showToast(`PARTIAL RESET · 0.00 ${state.prefs.units.toUpperCase()}`);
  });
  els.btnOdoSync.addEventListener('click', () => {
    if (!state.roadbook) {
      showToast('EMPTY STAGE · NO TULIP TO SYNC');
      return;
    }
    const syncedRow = cockpit.syncOdoToActive();
    if (syncedRow) {
      saveActiveSession(true);
      const units = state.prefs.units;
      const wptNum = String(syncedRow.index + 1).padStart(2, '0');
      const distStr = formatDistance(syncedRow.totalMeters, units);
      showToast(`ODO SYNCED · WPT ${wptNum} (${distStr} ${units.toUpperCase()})`);
    }
  });

  // Casual Mode 1-tap toggle to expand/collapse manual ODO adjust bar
  if (els.btnCasualOdoToggle) {
    els.btnCasualOdoToggle.addEventListener('click', () => {
      state.casualOdoOpen = !state.casualOdoOpen;
      applyPuristPrefs();
    });
  }

  // Tap WPT badge directly from cockpit to cycle Standard -> Casual Assist -> FIM Pure
  if (els.wptBadge) {
    els.wptBadge.addEventListener('click', cycleNavMode);
  }

  // 3-Way Navigation Mode Segmented Control (Casual / Standard / FIM Pure)
  [els.btnModeCasual, els.btnModeStandard, els.btnModeFim].forEach((btn) => {
    if (!btn) return;
    btn.addEventListener('click', () => setNavModePref(btn.dataset.navMode));
  });

  // Display, Units, Voice & Practice Drills Preferences (in Setup Sheet)
  if (els.toggleUnits) {
    els.toggleUnits.addEventListener('click', toggleUnitsPref);
  }
  if (els.toggleVoice) {
    els.toggleVoice.addEventListener('click', toggleVoicePref);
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
  if (els.toggleProShorthand) {
    els.toggleProShorthand.addEventListener('click', () => {
      togglePref('proShorthand', 'PRO SHORTHAND · ENGLISH HIDDEN', 'ENGLISH NOTES VISIBLE');
    });
  }
  if (els.toggleBlindStreets) {
    els.toggleBlindStreets.addEventListener('click', () => {
      togglePref('blindStreets', 'BLIND STREETS · PURE TULIP + CAP', 'STREET NAMES VISIBLE');
    });
  }

  // Saved Favorite Commutes
  if (els.btnSaveCurrentStage && els.saveStageForm) {
    els.btnSaveCurrentStage.addEventListener('click', () => {
      if (!state.roadbook) {
        showToast('LOAD A STAGE FIRST TO SAVE');
        return;
      }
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
    if (!state.roadbook) {
      showToast('EMPTY STAGE · TAP ROUTE TO LOAD A STAGE');
      return;
    }
    cockpit.stepRow(-1);
    const activeRow = state.roadbook?.rows?.[cockpit.activeIndex];
    coDriver.announceManualRow(activeRow, state.prefs.units);
    showToast(`PREV · WAYPOINT ${String(cockpit.activeIndex + 1).padStart(2, '0')}`);
  });
  els.btnSkipWaypoint.addEventListener('click', () => {
    if (!state.roadbook) {
      showToast('EMPTY STAGE · TAP ROUTE TO LOAD A STAGE');
      return;
    }
    cockpit.stepRow(1);
    const activeRow = state.roadbook?.rows?.[cockpit.activeIndex];
    coDriver.announceManualRow(activeRow, state.prefs.units);
    showToast(`SKIP · WAYPOINT ${String(cockpit.activeIndex + 1).padStart(2, '0')}`);
  });
  els.btnToggleMap.addEventListener('click', () => setMapVisible(!state.mapVisible));
  els.btnCloseMap.addEventListener('click', () => setMapVisible(false));

  // Option B: Off-route banner 1-tap Recalc & Dismiss
  if (els.btnRecalcRoute) {
    els.btnRecalcRoute.addEventListener('click', recalculateRouteFromGps);
  }
  if (els.btnDismissOffRoute) {
    els.btnDismissOffRoute.addEventListener('click', () => {
      state.offRouteDismissed = true;
      els.offRouteBanner?.classList.remove('is-visible');
      syncRoadbookViewport(true);
    });
  }

  bindRoadbookGestures();

  // Smart 6th dock button: cycles SIM speed while simulating, acts as big VOX toggle otherwise!
  els.btnSimSpeed.addEventListener('click', () => {
    if (cockpit.mode === 'sim') {
      state.simSpeedIdx = (state.simSpeedIdx + 1) % state.simSpeedCycle.length;
      const nextSpeed = state.simSpeedCycle[state.simSpeedIdx];
      cockpit.setSimSpeed(nextSpeed);
      if (cockpit._simPaused) cockpit.pauseSim(false);
      syncDockActionButton();
      return;
    }
    toggleVoicePref();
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

  // Launch into an empty stage until the user generates a route or picks a saved/practice stage
  renderEmptyStage();
  applyPuristPrefs();
  setMapVisible(false); // Enforce Hide Map by default
}

init();
