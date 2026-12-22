/**
 * Live Rally Cockpit Engine:
 *  - Browser Geolocation API (watchPosition) telemetry
 *  - Built-in Drive Simulator along route polyline (1x / 2x / 5x)
 *  - Resetting Tripmeter, Total Odo, Live CAP Heading, Speed (km/h)
 *  - 40m Waypoint Proximity Auto-Advance with subtle Web Audio chime
 *  - +0.01 / -0.01 km Manual Trip Adjust & Odo Sync
 *  - Keyboard & Bluetooth Media-Key (MediaSession) scrolling hooks
 *  - Screen Wake Lock API & Tactical Canvas Map Safety Fallback
 */

import {
  METERS_PER_MILE,
  angleDeltaDeg,
  bearingDeg,
  distanceToPolylineMeters,
  formatCap,
  formatKm,
  haversineMeters,
  polylineLengthMeters,
  sampleAlongPolyline,
} from './geo.js';

export const WAYPOINT_TRIGGER_METERS = 40;
export const OFF_ROUTE_THRESHOLD_METERS = 95;
export const OFF_ROUTE_HYSTERESIS_METERS = 65;
export const OFF_ROUTE_CONFIRM_MS = 4500;
export const VISIBLE_NOTES = 4;
export const ACTIVE_ROW_SLOT = 1; // 2nd visible row (0-indexed)
export const GPS_HEADING_MIN_SPEED_KMH = 5; // Switch from magnetometer compass to GPS COG at >= 5 km/h

/**
 * Extract true clockwise compass heading (0–359°) from a DeviceOrientationEvent.
 * - Uses iOS `webkitCompassHeading` when present.
 * - Uses Android Chrome `deviceorientationabsolute` (or `absolute === true`) `alpha`,
 *   adjusted for screen orientation angle (portrait/landscape).
 * Returns null if the event does not carry an absolute compass heading.
 */
export function extractCompassHeading(event, screenAngle = 0) {
  if (!event) return null;
  if (typeof event.webkitCompassHeading === 'number' && !Number.isNaN(event.webkitCompassHeading)) {
    return ((event.webkitCompassHeading % 360) + 360) % 360;
  }
  const isAbsolute = event.type === 'deviceorientationabsolute' || event.absolute === true;
  if (isAbsolute && typeof event.alpha === 'number' && !Number.isNaN(event.alpha)) {
    const raw = (360 - event.alpha + Number(screenAngle || 0)) % 360;
    return (raw + 360) % 360;
  }
  return null;
}

/**
 * Circular exponential moving average for compass headings (handles 359° <-> 001° wrap smoothly).
 */
export function smoothHeadingDeg(prevDeg, nextDeg, alpha = 0.28) {
  if (prevDeg === null || prevDeg === undefined || Number.isNaN(prevDeg)) {
    return ((nextDeg % 360) + 360) % 360;
  }
  const delta = angleDeltaDeg(prevDeg, nextDeg);
  return ((prevDeg + delta * alpha) % 360 + 360) % 360;
}

/**
 * Compute windowStart so the active upcoming note sits on the 2nd visible row (index 1),
 * clamped so 4 full notes are always visible when totalRows >= 4.
 */
export function computeAnchoredWindowStart(totalRows, activeIndex) {
  const maxStart = Math.max(0, totalRows - VISIBLE_NOTES);
  return Math.max(0, Math.min(maxStart, activeIndex - ACTIVE_ROW_SLOT));
}

/**
 * Scroll the 4-note roadbook window by deltaRows (-1 up, +1 down) WITHOUT changing activeIndex.
 */
export function scrollRoadbookWindow(totalRows, currentWindowStart, deltaRows) {
  const maxStart = Math.max(0, totalRows - VISIBLE_NOTES);
  return Math.max(0, Math.min(maxStart, currentWindowStart + deltaRows));
}

export class RallyCockpit {
  constructor({ onTelemetry, onActiveRowChange, onWaypointCaptured, onStatus, onScrollPaper }) {
    this.onTelemetry = onTelemetry || (() => {});
    this.onActiveRowChange = onActiveRowChange || (() => {});
    this.onWaypointCaptured = onWaypointCaptured || (() => {});
    this.onStatus = onStatus || (() => {});
    this.onScrollPaper = onScrollPaper || null;

    this.roadbook = null;
    this.activeIndex = 1; // Index 0 is DSS Start; active upcoming target starts at Tulip #2
    this.mode = 'idle'; // 'idle' | 'gps' | 'sim'

    // Telemetry state
    this.totalOdoMeters = 0;
    this.tripMeters = 0;
    this.liveCap = null;
    this.capSource = 'deg'; // 'deg' | 'mag' | 'gps'
    this.speedKmh = 0;
    this.position = null;
    this.accuracyMeters = null;
    this.distToWaypoint = null;
    this.offRoute = false;
    this.distFromRouteMeters = 0;

    // Internals
    this._watchId = null;
    this._lastFix = null;
    this._lastOdoFix = null;
    this._offRouteSinceMs = null;
    this._offRouteFixes = 0;
    this._simTimer = null;
    this._simDistanceMeters = 0;
    this._simSpeedMultiplier = 2;
    this._simPaused = false;
    this._audioCtx = null;
    this._soundEnabled = true;
    this.navMode = 'standard'; // 'casual' | 'standard' | 'fim'
    this.pureFimMode = false;
    this._wakeLock = null;
    this._compassCap = null;
    this._compassActive = false;
    this._lastCompassEmitMs = 0;
    this._boundCompassHandler = (ev) => this.processCompassEvent(ev);
    this._boundVisibilityHandler = () => {
      if (
        typeof document !== 'undefined' &&
        document.visibilityState === 'visible' &&
        (this.mode === 'gps' || (this.mode === 'sim' && !this._simPaused))
      ) {
        this._requestWakeLock();
      }
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this._boundVisibilityHandler);
    }
  }

  loadRoadbook(roadbook) {
    this.stop();
    this.roadbook = roadbook;
    this.activeIndex = roadbook.rows.length > 1 ? 1 : 0;
    this.totalOdoMeters = 0;
    this.tripMeters = 0;
    this.liveCap = roadbook.rows[0]?.outCap ?? 0;
    this.speedKmh = 0;
    this.position = roadbook.rows[0]?.waypoint || roadbook.polyline[0] || null;
    this.accuracyMeters = null;
    this.offRoute = false;
    this.distFromRouteMeters = 0;
    this._offRouteSinceMs = null;
    this._offRouteFixes = 0;
    this._simDistanceMeters = 0;
    this._simPaused = false;
    this._lastFix = null;
    this._lastOdoFix = null;

    for (const row of roadbook.rows) {
      row.passed = row.index === 0;
    }

    this._recomputeWaypointDistance();
    this.onActiveRowChange(this.activeIndex, { reason: 'load' });
    this._emitTelemetry();
  }

  /**
   * Restore previously saved in-stage progress (activeIndex, Total Odo, Partial) cleanly.
   */
  restoreProgress({ activeIndex = 1, totalOdoMeters = 0, tripMeters = 0 } = {}) {
    if (!this.roadbook || !this.roadbook.rows.length) return;
    const clamped = Math.max(0, Math.min(this.roadbook.rows.length - 1, activeIndex));
    this.activeIndex = clamped;
    this.totalOdoMeters = Math.max(0, Number(totalOdoMeters) || 0);
    this.tripMeters = Math.max(0, Number(tripMeters) || 0);
    this._simDistanceMeters = Math.max(0, this.totalOdoMeters);
    this.roadbook.rows.forEach((r, idx) => {
      r.passed = idx < clamped;
    });
    this._recomputeWaypointDistance();
    this.onActiveRowChange(this.activeIndex, { reason: 'load' });
    this._emitTelemetry();
  }

  /**
   * Swap in a freshly recalculated roadbook WITHOUT stopping active GPS watchPosition,
   * magnetometer compass, or Wake Lock. Resets ODO & Partial to 0.00 to match the new roadbook.
   */
  replaceRoadbookLive(roadbook, { keepTotalOdo = false } = {}) {
    this.roadbook = roadbook;
    this.activeIndex = roadbook.rows.length > 1 ? 1 : 0;
    if (!keepTotalOdo) {
      this.totalOdoMeters = 0;
    }
    this.tripMeters = 0;
    this.offRoute = false;
    this.distFromRouteMeters = 0;
    this._offRouteSinceMs = null;
    this._offRouteFixes = 0;
    this._simDistanceMeters = 0;

    for (const row of roadbook.rows) {
      row.passed = row.index === 0;
    }

    if (!this.position) {
      this.position = roadbook.rows[0]?.waypoint || roadbook.polyline[0] || null;
    }

    this._recomputeWaypointDistance();
    this.onActiveRowChange(this.activeIndex, { reason: 'recalc' });
    this._emitTelemetry();
  }

  setSoundEnabled(enabled) {
    this._soundEnabled = Boolean(enabled);
  }

  _simStatusMessage() {
    if (this.navMode === 'fim') {
      return `SIM ${this._simSpeedMultiplier}X · FIM PURE`;
    }
    if (this.navMode === 'casual') {
      return `SIM ${this._simSpeedMultiplier}X · CASUAL`;
    }
    return `SIM ${this._simSpeedMultiplier}X · STANDARD`;
  }

  /**
   * Set Navigation Difficulty Mode:
   *  - 'casual':   40m auto-advance + P1 approach bar + P2 lookahead auto-catch + P7 CAP cue
   *  - 'standard': 40m auto-advance + WPT countdown (classic rally practice)
   *  - 'fim':      Hardcore Pure FIM (no WPT countdown, no auto-advance, manual Partial reset)
   */
  setNavMode(mode) {
    const valid = mode === 'casual' || mode === 'fim' ? mode : 'standard';
    this.navMode = valid;
    this.pureFimMode = valid === 'fim';
    if (this.mode === 'sim' && !this._simPaused) {
      this.onStatus({ type: 'sim', message: this._simStatusMessage() });
    }
    this._emitTelemetry();
  }

  /**
   * Toggle Hardcore / Pure FIM Mode (disables 40m GPS auto-advance & automatic Partial reset).
   */
  setPureFimMode(enabled) {
    this.setNavMode(enabled ? 'fim' : 'standard');
  }

  /**
   * Adjust partial tripmeter and total odo by deltaKm (e.g., +0.01 or -0.01 km).
   */
  adjustTripKm(deltaKm) {
    const deltaMeters = deltaKm * 1000;
    this.tripMeters = Math.max(0, this.tripMeters + deltaMeters);
    this.totalOdoMeters = Math.max(0, this.totalOdoMeters + deltaMeters);
    this._emitTelemetry();
  }

  /**
   * Adjust partial tripmeter and total odo by delta in active display units ('km' or 'mi').
   */
  adjustTripUnits(deltaUnits, units = 'km') {
    const factor = units === 'mi' ? METERS_PER_MILE : 1000;
    const deltaMeters = deltaUnits * factor;
    this.tripMeters = Math.max(0, this.tripMeters + deltaMeters);
    this.totalOdoMeters = Math.max(0, this.totalOdoMeters + deltaMeters);
    this._emitTelemetry();
  }

  /**
   * Directly dial Total Odo to an exact kilometer reading (ICO/RNS detour recovery).
   */
  setTotalOdoKm(km, resetPartial = false) {
    return this.setTotalOdoUnits(km, 'km', resetPartial);
  }

  /**
   * Directly dial Total Odo in active display units ('km' or 'mi').
   */
  setTotalOdoUnits(value, units = 'km', resetPartial = false) {
    const val = Number(value);
    if (!Number.isFinite(val) || val < 0) return false;
    const factor = units === 'mi' ? METERS_PER_MILE : 1000;
    this.totalOdoMeters = Math.max(0, Math.round(val * factor));
    if (resetPartial) {
      this.tripMeters = 0;
    }
    this._emitTelemetry();
    return true;
  }

  /**
   * Reset resetting Tripmeter to 0.00 km (just like hitting reset on an ICO/DMD2 remote).
   */
  resetTrip() {
    this.tripMeters = 0;
    this._emitTelemetry();
  }

  /**
   * Sync Total Odo to the highlighted active waypoint's official roadbook distance and zero Partial.
   * @returns {object|null} The synced roadbook row, or null if no stage is loaded.
   */
  syncOdoToActive() {
    if (!this.roadbook) return null;
    const refRow = this.roadbook.rows[this.activeIndex] || this.roadbook.rows[0] || null;
    if (refRow) {
      this.totalOdoMeters = refRow.totalMeters;
      this.tripMeters = 0;
      this._emitTelemetry();
    }
    return refRow;
  }

  /**
   * Manually step active roadbook row by delta (+1 next, -1 prev) via buttons, keyboard, or Bluetooth media keys.
   */
  stepRow(delta) {
    if (!this.roadbook || !this.roadbook.rows.length) return;
    const nextIdx = Math.max(0, Math.min(this.roadbook.rows.length - 1, this.activeIndex + delta));
    if (nextIdx !== this.activeIndex) {
      this.setActiveRow(nextIdx, 'manual');
    }
  }

  setActiveRow(index, reason = 'manual') {
    if (!this.roadbook) return;
    const clamped = Math.max(0, Math.min(this.roadbook.rows.length - 1, index));
    this.activeIndex = clamped;
    this.roadbook.rows.forEach((r, idx) => {
      r.passed = idx < clamped;
    });

    // If manually jumping while in simulator mode, also jump the simulated car just before this segment
    if (reason === 'manual-jump' && this.mode === 'sim') {
      const targetPrev = this.roadbook.rows[Math.max(0, clamped - 1)];
      if (targetPrev) {
        this._simDistanceMeters = targetPrev.totalMeters;
        this.totalOdoMeters = targetPrev.totalMeters;
        this.tripMeters = 0;
      }
    }

    this._recomputeWaypointDistance();
    this.onActiveRowChange(this.activeIndex, { reason });
    this._emitTelemetry();
  }

  /**
   * Start Live GPS mode using browser Geolocation API (watchPosition).
   */
  startGps() {
    if (!('geolocation' in navigator)) {
      this.onStatus({ type: 'error', message: 'Geolocation API is not available in this browser.' });
      return false;
    }
    this.stop();
    this.mode = 'gps';
    this._lastFix = null;
    this._lastOdoFix = null;
    this._requestWakeLock();
    this._setupMediaSession();
    this._startCompass();
    this.onStatus({ type: 'gps', message: 'GPS · ACQUIRING' });
    this._emitTelemetry();

    this._watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const { latitude, longitude, heading, speed, accuracy } = pos.coords;
        this.processPositionFix({
          lat: latitude,
          lng: longitude,
          heading: typeof heading === 'number' && !Number.isNaN(heading) ? heading : null,
          speedKmh: typeof speed === 'number' && !Number.isNaN(speed) ? Math.max(0, speed * 3.6) : null,
          accuracy,
          timestamp: pos.timestamp || Date.now(),
        });
      },
      (err) => {
        this.onStatus({
          type: 'warn',
          message: `GPS: ${err.message || 'Permission denied'}`,
        });
      },
      {
        enableHighAccuracy: true,
        maximumAge: 1000,
        timeout: 12000,
      }
    );

    return true;
  }

  /**
   * Start built-in Drive Simulator along the loaded route polyline.
   */
  startSim(speedMultiplier = 2) {
    if (!this.roadbook || !this.roadbook.polyline?.length) return false;
    this.stop();
    this.mode = 'sim';
    this._simSpeedMultiplier = speedMultiplier;
    this._simPaused = false;
    this._lastFix = null;
    this._lastOdoFix = null;
    this._requestWakeLock();
    this._setupMediaSession();

    const totalLen = polylineLengthMeters(this.roadbook.polyline);
    if (this._simDistanceMeters >= totalLen - 10) {
      this._simDistanceMeters = 0;
      this.totalOdoMeters = 0;
      this.tripMeters = 0;
      this.activeIndex = this.roadbook.rows.length > 1 ? 1 : 0;
      this.roadbook.rows.forEach((r, i) => (r.passed = i === 0));
      this.onActiveRowChange(this.activeIndex, { reason: 'sim-restart' });
    }

    this.onStatus({
      type: 'sim',
      message: this._simStatusMessage(),
    });

    const tickMs = 200;
    this._simTimer = window.setInterval(() => {
      if (this._simPaused) return;
      const activeRow = this.roadbook.rows[this.activeIndex];
      const baseSpeedKmh = activeRow?.speedLimitKmh || 55;
      // Gently slow down when approaching a turn within 90m for realistic feel
      const approachFactor =
        this.distToWaypoint !== null && this.distToWaypoint < 90 ? 0.58 : 0.92;
      const simSpeedKmh = Math.max(22, Math.round(baseSpeedKmh * approachFactor));
      const metersPerSec = (simSpeedKmh * 1000) / 3600;
      const stepMeters = metersPerSec * (tickMs / 1000) * this._simSpeedMultiplier;

      this._simDistanceMeters += stepMeters;
      const sample = sampleAlongPolyline(this.roadbook.polyline, this._simDistanceMeters);

      this.processPositionFix({
        lat: sample.lat,
        lng: sample.lng,
        heading: sample.heading,
        speedKmh: simSpeedKmh,
        accuracy: 4,
        timestamp: Date.now(),
        forcedStepMeters: stepMeters,
      });

      if (sample.done) {
        if (!this.pureFimMode) {
          this._captureCurrentWaypoint();
        }
        this.pauseSim(true);
        this.onStatus({ type: 'done', message: 'ASS FINISH REACHED' });
      }
    }, tickMs);

    return true;
  }

  setSimSpeed(multiplier) {
    this._simSpeedMultiplier = multiplier;
    if (this.mode === 'sim' && !this._simPaused) {
      this.onStatus({
        type: 'sim',
        message: this._simStatusMessage(),
      });
    }
  }

  pauseSim(forcePause) {
    if (this.mode !== 'sim') return;
    this._simPaused = typeof forcePause === 'boolean' ? forcePause : !this._simPaused;
    this.onStatus({
      type: 'sim',
      message: this._simPaused ? 'SIM PAUSED' : this._simStatusMessage(),
    });
    this._emitTelemetry();
  }

  stop() {
    if (this._watchId !== null && 'geolocation' in navigator) {
      navigator.geolocation.clearWatch(this._watchId);
      this._watchId = null;
    }
    if (this._simTimer !== null) {
      window.clearInterval(this._simTimer);
      this._simTimer = null;
    }
    this._stopCompass();
    this.mode = 'idle';
    this.capSource = 'deg';
    this.offRoute = false;
    this.distFromRouteMeters = 0;
    this._offRouteSinceMs = null;
    this._offRouteFixes = 0;
    this._releaseWakeLock();
    this._emitTelemetry();
  }

  /**
   * Attach absolute magnetometer compass listeners (Android Chrome `deviceorientationabsolute`,
   * iOS Safari `deviceorientation` with `webkitCompassHeading`).
   */
  _startCompass() {
    if (typeof window === 'undefined' || this._compassActive) return;

    const attach = () => {
      if (this._compassActive || this.mode !== 'gps') return;
      this._compassActive = true;
      window.addEventListener('deviceorientationabsolute', this._boundCompassHandler, true);
      window.addEventListener('deviceorientation', this._boundCompassHandler, true);
    };

    // iOS 13+ requires explicit permission requested inside a user tap gesture
    if (
      typeof DeviceOrientationEvent !== 'undefined' &&
      typeof DeviceOrientationEvent.requestPermission === 'function'
    ) {
      DeviceOrientationEvent.requestPermission()
        .then((res) => {
          if (res === 'granted') attach();
        })
        .catch(() => {
          // Permission denied or unsupported — GPS heading still works once rolling
        });
    } else {
      attach();
    }
  }

  _stopCompass() {
    if (typeof window !== 'undefined' && this._compassActive) {
      window.removeEventListener('deviceorientationabsolute', this._boundCompassHandler, true);
      window.removeEventListener('deviceorientation', this._boundCompassHandler, true);
    }
    this._compassActive = false;
    this._compassCap = null;
  }

  /**
   * Handle magnetometer compass orientation events.
   * Only drives `liveCap` while stationary / slow (< GPS_HEADING_MIN_SPEED_KMH) in GPS mode;
   * automatically yields to GPS Course Over Ground once rolling >= 5 km/h.
   */
  processCompassEvent(event, screenAngleOverride = null) {
    if (this.mode !== 'gps') return;

    const screenAngle =
      screenAngleOverride !== null
        ? screenAngleOverride
        : typeof screen !== 'undefined' && screen.orientation
        ? screen.orientation.angle || 0
        : typeof window !== 'undefined'
        ? window.orientation || 0
        : 0;

    const heading = extractCompassHeading(event, screenAngle);
    if (heading === null) return;

    this._compassCap = smoothHeadingDeg(this._compassCap, heading);

    if (this.speedKmh < GPS_HEADING_MIN_SPEED_KMH) {
      this.liveCap = Math.round(this._compassCap) % 360;
      this.capSource = 'mag';

      const now = Date.now();
      if (now - this._lastCompassEmitMs >= 100) {
        this._lastCompassEmitMs = now;
        this._emitTelemetry();
      }
    }
  }

  /**
   * Core position processor shared identically by real GPS `watchPosition` and Drive Simulator.
   */
  processPositionFix(fix) {
    const prev = this._lastFix;
    const odoPrev = this._lastOdoFix;
    const pos = { lat: fix.lat, lng: fix.lng };

    let deltaM = 0;
    let isTeleport = false;
    if (typeof fix.forcedStepMeters === 'number') {
      deltaM = fix.forcedStepMeters;
      this._lastOdoFix = { ...pos, timestamp: fix.timestamp };
    } else if (!odoPrev) {
      // Anchor first GPS fix without adding phantom distance
      this._lastOdoFix = { ...pos, timestamp: fix.timestamp };
    } else {
      const rawDist = haversineMeters(odoPrev, pos);
      const dtSec = Math.max(0.1, (fix.timestamp - odoPrev.timestamp) / 1000);
      const instDist = prev ? haversineMeters(prev, pos) : rawDist;
      const instDtSec = prev ? Math.max(0.1, (fix.timestamp - prev.timestamp) / 1000) : dtSec;
      const reportedStationary =
        fix.speedKmh !== null && fix.speedKmh !== undefined && fix.speedKmh < 1.5;

      // Reject impossible GPS teleports (> 75 m/s = 270 km/h) using both instantaneous
      // and anchored velocity so sitting at a red light for 60s never weakens teleport gating.
      if (instDist / instDtSec >= 75 || rawDist / dtSec >= 75) {
        isTeleport = true;
      } else {
        // Filter stationary red-light GPS jitter: _lastOdoFix only advances on accepted steps
        // so ±1.5m noise around a stop line never walks ODO or Partial forward.
        const minStepM = reportedStationary
          ? Math.max(15, Number(fix.accuracy || 0) * 1.5)
          : 2.5;
        if (rawDist >= minStepM) {
          deltaM = rawDist;
          this._lastOdoFix = { ...pos, timestamp: fix.timestamp };
        }
      }
    }

    if (deltaM > 0) {
      this.totalOdoMeters += deltaM;
      this.tripMeters += deltaM;
    }

    // Speed km/h (computed first so hybrid CAP logic knows if we are rolling or stopped)
    if (fix.speedKmh !== null && fix.speedKmh !== undefined) {
      this.speedKmh = Math.round(fix.speedKmh);
    } else if (odoPrev && deltaM > 0) {
      const dtSec = Math.max(0.2, (fix.timestamp - odoPrev.timestamp) / 1000);
      this.speedKmh = Math.round((deltaM / dtSec) * 3.6);
    } else if (prev) {
      this.speedKmh = 0;
    }

    // Hybrid CAP Heading:
    // - Rolling >= 5 km/h (or Sim mode): prefer GPS Course Over Ground (immune to car steel interference)
    // - Stationary / slow < 5 km/h: prefer magnetometer compass when available
    const rolling = this.mode === 'sim' || this.speedKmh >= GPS_HEADING_MIN_SPEED_KMH;
    if (rolling) {
      if (fix.heading !== null && fix.heading !== undefined) {
        this.liveCap = ((Math.round(fix.heading) % 360) + 360) % 360;
        this.capSource = 'gps';
      } else if (odoPrev && deltaM >= 3) {
        this.liveCap = bearingDeg(odoPrev, pos);
        this.capSource = 'gps';
      }
    } else if (this._compassCap !== null) {
      this.liveCap = Math.round(this._compassCap) % 360;
      this.capSource = 'mag';
    } else if (fix.heading !== null && fix.heading !== undefined) {
      this.liveCap = ((Math.round(fix.heading) % 360) + 360) % 360;
      this.capSource = 'gps';
    }

    const highConfidenceFix =
      fix.accuracy === null || fix.accuracy === undefined || fix.accuracy <= 25;
    if (!isTeleport || highConfidenceFix) {
      this.position = pos;
      this.accuracyMeters = fix.accuracy ?? null;
    }
    if (!isTeleport) {
      this._lastFix = { ...pos, timestamp: fix.timestamp };
    }

    // Check 40m waypoint auto-advance trigger (disabled in Hardcore / Pure FIM Mode)
    this._recomputeWaypointDistance();
    if (!this.pureFimMode && this.roadbook) {
      if (this.distToWaypoint !== null && this.distToWaypoint <= WAYPOINT_TRIGGER_METERS) {
        this._captureCurrentWaypoint();
      } else if (this.navMode === 'casual') {
        this._tryLookaheadAutoCatch();
      }
    }

    // Off-route detection against full route polyline (with hysteresis & confirmation delay)
    this._updateOffRouteState(fix);

    this._emitTelemetry();
  }

  _updateOffRouteState(fix) {
    if (!this.roadbook?.polyline?.length || !this.position) {
      this.offRoute = false;
      this.distFromRouteMeters = 0;
      this._offRouteSinceMs = null;
      this._offRouteFixes = 0;
      return;
    }

    // Ignore once stage finish is already passed or fix accuracy is too poor (>45m)
    const lastRow = this.roadbook.rows?.[this.roadbook.rows.length - 1];
    if (lastRow?.passed) {
      this.offRoute = false;
      this._offRouteSinceMs = null;
      this._offRouteFixes = 0;
      return;
    }
    if (typeof fix.accuracy === 'number' && fix.accuracy > 45) {
      return;
    }

    const dist = distanceToPolylineMeters(this.position, this.roadbook.polyline);
    this.distFromRouteMeters = Number.isFinite(dist) ? Math.round(dist) : 0;

    if (!this.offRoute) {
      const movingOrFar = this.speedKmh >= 10 || dist > 160;
      if (dist > OFF_ROUTE_THRESHOLD_METERS && movingOrFar) {
        if (this._offRouteSinceMs === null) {
          this._offRouteSinceMs = fix.timestamp || Date.now();
          this._offRouteFixes = 1;
        } else {
          this._offRouteFixes += 1;
        }
        const elapsed = (fix.timestamp || Date.now()) - this._offRouteSinceMs;
        if (elapsed >= OFF_ROUTE_CONFIRM_MS && this._offRouteFixes >= 2) {
          this.offRoute = true;
        }
      } else {
        this._offRouteSinceMs = null;
        this._offRouteFixes = 0;
      }
    } else if (dist <= OFF_ROUTE_HYSTERESIS_METERS) {
      this.offRoute = false;
      this._offRouteSinceMs = null;
      this._offRouteFixes = 0;
    }
  }

  _recomputeWaypointDistance() {
    if (!this.roadbook || !this.position) {
      this.distToWaypoint = null;
      return;
    }
    const targetRow = this.roadbook.rows[this.activeIndex];
    if (!targetRow?.waypoint) {
      this.distToWaypoint = null;
      return;
    }
    this.distToWaypoint = Math.round(haversineMeters(this.position, targetRow.waypoint));
  }

  /**
   * P2 Smart Lookahead Auto-Catch (Casual Mode only):
   * If a driver misses the active waypoint laterally (>40m) and passes within 40m of
   * activeIndex + 1 or activeIndex + 2, automatically recover onto the upcoming tulip.
   */
  _tryLookaheadAutoCatch() {
    if (!this.roadbook || !this.position) return false;
    const rows = this.roadbook.rows;
    const maxLookahead = Math.min(rows.length - 1, this.activeIndex + 2);
    for (let idx = this.activeIndex + 1; idx <= maxLookahead; idx++) {
      const candidate = rows[idx];
      if (!candidate?.waypoint || candidate.passed) continue;
      const dist = haversineMeters(this.position, candidate.waypoint);
      if (dist <= WAYPOINT_TRIGGER_METERS) {
        const skippedCount = idx - this.activeIndex;
        for (let k = this.activeIndex; k <= idx; k++) {
          rows[k].passed = true;
        }
        this._playAdvanceBeep(candidate.maneuver === 'ARRIVE');
        this.onWaypointCaptured(candidate, { autoCatch: true, skippedCount });
        this.tripMeters = 0;

        if (idx < rows.length - 1) {
          this.activeIndex = idx + 1;
        } else {
          this.activeIndex = idx;
        }
        this._recomputeWaypointDistance();
        this.onActiveRowChange(this.activeIndex, { reason: 'auto-catch' });
        return true;
      }
    }
    return false;
  }

  _captureCurrentWaypoint() {
    if (!this.roadbook) return;
    const row = this.roadbook.rows[this.activeIndex];
    if (!row || row.passed) return;

    row.passed = true;
    this._playAdvanceBeep(row.maneuver === 'ARRIVE');
    this.onWaypointCaptured(row, { autoCatch: false, skippedCount: 0 });

    // Reset partial tripmeter at each captured tulip!
    this.tripMeters = 0;

    if (this.activeIndex < this.roadbook.rows.length - 1) {
      this.activeIndex += 1;
      this._recomputeWaypointDistance();
      this.onActiveRowChange(this.activeIndex, { reason: 'auto-40m' });
    }
  }

  /**
   * Prime AudioContext inside a user gesture (GPS/SIM tap) so iOS Safari never drops the first chime.
   */
  unlockAudio() {
    if (!this._soundEnabled || typeof window === 'undefined') return false;
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return false;
      if (!this._audioCtx) this._audioCtx = new AudioCtx();
      if (this._audioCtx.state === 'suspended') {
        this._audioCtx.resume().catch(() => {});
      }
      return true;
    } catch {
      return false;
    }
  }

  _playAdvanceBeep(isFinish = false) {
    if (!this._soundEnabled) return;
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      if (!this._audioCtx) this._audioCtx = new AudioCtx();
      const ctx = this._audioCtx;
      if (ctx.state === 'suspended') ctx.resume();

      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(isFinish ? 1046 : 880, now);
      if (isFinish) {
        osc.frequency.setValueAtTime(1318, now + 0.12);
      }
      gain.gain.setValueAtTime(0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + (isFinish ? 0.35 : 0.16));
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + (isFinish ? 0.36 : 0.17));
    } catch {
      // Audio blocked before gesture — ignore cleanly
    }
  }

  async _requestWakeLock() {
    try {
      if (typeof navigator !== 'undefined' && 'wakeLock' in navigator && !this._wakeLock) {
        const sentinel = await navigator.wakeLock.request('screen');
        this._wakeLock = sentinel;
        sentinel.addEventListener?.('release', () => {
          if (this._wakeLock === sentinel) {
            this._wakeLock = null;
          }
        });
      }
    } catch {
      // Wake lock not permitted or unsupported
    }
  }

  async _releaseWakeLock() {
    try {
      if (this._wakeLock) {
        await this._wakeLock.release();
        this._wakeLock = null;
      }
    } catch {
      // ignore
    }
  }

  /**
   * Wire MediaSession API so Bluetooth handlebar / steering-wheel media remotes
   * (Next Track / Previous Track) scroll the roadbook rows hands-free.
   */
  _setupMediaSession() {
    if (!('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: this.roadbook?.name || 'Roadbook Commuter',
        artist: 'FIA / DMD2 Live Cockpit',
        album: 'Rally Navigation Practice',
      });
      navigator.mediaSession.setActionHandler('nexttrack', () => {
        if (this.onScrollPaper) this.onScrollPaper(1);
        else this.stepRow(1);
      });
      navigator.mediaSession.setActionHandler('previoustrack', () => {
        if (this.onScrollPaper) this.onScrollPaper(-1);
        else this.stepRow(-1);
      });
      navigator.mediaSession.setActionHandler('seekforward', () => this.adjustTripKm(0.01));
      navigator.mediaSession.setActionHandler('seekbackward', () => this.adjustTripKm(-0.01));
      navigator.mediaSession.setActionHandler('play', () => {
        if (this.mode === 'sim') this.pauseSim(false);
      });
      navigator.mediaSession.setActionHandler('pause', () => {
        if (this.mode === 'sim') this.pauseSim(true);
      });
    } catch {
      // Some browsers restrict specific MediaSession actions
    }
  }

  _emitTelemetry() {
    const activeRow = this.roadbook?.rows?.[this.activeIndex] || null;
    const prevRow = this.roadbook?.rows?.[Math.max(0, this.activeIndex - 1)] || null;
    const targetCap = activeRow ? activeRow.outCap : null;
    const legCap = prevRow ? prevRow.outCap : targetCap;
    const capDelta =
      this.liveCap !== null && targetCap !== null
        ? angleDeltaDeg(this.liveCap, targetCap)
        : null;
    const legCapDelta =
      this.liveCap !== null && legCap !== null
        ? angleDeltaDeg(this.liveCap, legCap)
        : null;

    this.onTelemetry({
      mode: this.mode,
      navMode: this.navMode,
      pureFimMode: this.pureFimMode,
      simPaused: this._simPaused,
      simSpeedMultiplier: this._simSpeedMultiplier,
      totalOdoMeters: this.totalOdoMeters,
      totalOdoKm: formatKm(this.totalOdoMeters),
      tripMeters: this.tripMeters,
      tripKm: formatKm(this.tripMeters),
      liveCap: this.liveCap,
      liveCapFormatted: formatCap(this.liveCap),
      capSource: this.capSource,
      targetCap,
      targetCapFormatted: formatCap(targetCap),
      capDelta,
      legCap,
      legCapDelta,
      speedKmh: this.speedKmh,
      speedLimitKmh: activeRow?.speedLimitKmh || null,
      position: this.position,
      accuracyMeters: this.accuracyMeters,
      distToWaypoint: this.distToWaypoint,
      offRoute: this.offRoute,
      distFromRouteMeters: this.distFromRouteMeters,
      activeIndex: this.activeIndex,
      activeRow,
    });
  }
}

/**
 * Render an offline tactical safety-fallback map onto a <canvas> element.
 * Shown ONLY when the user explicitly taps "Show Map".
 */
export function renderTacticalFallbackMap(canvas, roadbook, telemetry) {
  if (!canvas || !roadbook?.polyline?.length) return;
  const ctx = canvas.getContext('2d');
  const dpr = window.devicePixelRatio || 1;
  const rect = canvas.getBoundingClientRect();
  const w = Math.max(240, rect.width || 360);
  const h = Math.max(160, rect.height || 200);

  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  // Dark tactical slate background
  ctx.fillStyle = '#11151c';
  ctx.fillRect(0, 0, w, h);

  // Compute bounding box
  let minLat = Infinity,
    maxLat = -Infinity,
    minLng = Infinity,
    maxLng = -Infinity;
  for (const p of roadbook.polyline) {
    if (p.lat < minLat) minLat = p.lat;
    if (p.lat > maxLat) maxLat = p.lat;
    if (p.lng < minLng) minLng = p.lng;
    if (p.lng > maxLng) maxLng = p.lng;
  }

  const pad = 28;
  const latSpan = Math.max(0.002, maxLat - minLat);
  const lngSpan = Math.max(0.002, maxLng - minLng);
  // Correct longitude compression by cos(midLat)
  const cosLat = Math.cos((((minLat + maxLat) / 2) * Math.PI) / 180);
  const effLngSpan = lngSpan * cosLat;
  const scale = Math.min((w - pad * 2) / effLngSpan, (h - pad * 2) / latSpan);

  const offsetX = (w - effLngSpan * scale) / 2;
  const offsetY = (h - latSpan * scale) / 2;

  const project = (pt) => ({
    x: offsetX + (pt.lng - minLng) * cosLat * scale,
    y: h - (offsetY + (pt.lat - minLat) * scale),
  });

  // Subtle coordinate ticks
  ctx.strokeStyle = 'rgba(255,255,255,0.06)';
  ctx.lineWidth = 1;
  for (let i = 1; i < 4; i++) {
    ctx.beginPath();
    ctx.moveTo((w / 4) * i, 0);
    ctx.lineTo((w / 4) * i, h);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, (h / 4) * i);
    ctx.lineTo(w, (h / 4) * i);
    ctx.stroke();
  }

  // Full route polyline
  ctx.beginPath();
  roadbook.polyline.forEach((pt, idx) => {
    const p = project(pt);
    if (idx === 0) ctx.moveTo(p.x, p.y);
    else ctx.lineTo(p.x, p.y);
  });
  ctx.strokeStyle = '#60a5fa';
  ctx.lineWidth = 3.5;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.stroke();

  // Tulip waypoints
  roadbook.rows.forEach((row, idx) => {
    if (!row.waypoint) return;
    const p = project(row.waypoint);
    const isActive = idx === telemetry?.activeIndex;

    if (isActive) {
      // 40m capture ring visual
      ctx.beginPath();
      ctx.arc(p.x, p.y, 12, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255, 230, 0, 0.22)';
      ctx.fill();
      ctx.strokeStyle = '#ffe600';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    ctx.beginPath();
    ctx.arc(p.x, p.y, isActive ? 5.5 : 3.5, 0, Math.PI * 2);
    ctx.fillStyle = isActive ? '#ffe600' : row.passed ? '#22c55e' : '#e2e8f0';
    ctx.fill();
    ctx.strokeStyle = '#0d0f12';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  });

  // Current vehicle position arrow
  if (telemetry?.position) {
    const vp = project(telemetry.position);
    const rad = (((telemetry.liveCap || 0) - 90) * Math.PI) / 180;
    ctx.save();
    ctx.translate(vp.x, vp.y);
    ctx.rotate(rad);
    ctx.beginPath();
    ctx.moveTo(10, 0);
    ctx.lineTo(-7, -6.5);
    ctx.lineTo(-4, 0);
    ctx.lineTo(-7, 6.5);
    ctx.closePath();
    ctx.fillStyle = '#ff3b30';
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();
  }

  // North arrow indicator in top right
  ctx.fillStyle = 'rgba(255,255,255,0.65)';
  ctx.font = '700 10px monospace';
  ctx.textAlign = 'right';
  ctx.fillText('N ▲', w - 10, 16);
}
