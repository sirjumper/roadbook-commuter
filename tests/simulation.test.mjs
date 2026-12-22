/**
 * Overnight End-to-End Rally Simulation & Stress Test Suite.
 * Exercises full stage drives, GPS drift/teleport filtering, high-speed 40m waypoint capture,
 * off-route/detour behavior, 360° compass wrap + MAG<->GPS switching, OSRM edge cases,
 * short-route (<4 notes) viewport behavior, and full SVG tulip integrity.
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  angleDeltaDeg,
  bearingDeg,
  convertSpeed,
  distanceToPolylineMeters,
  encodePolyline,
  formatCap,
  formatDistance,
  formatKm,
  formatShortDistance,
  formatSpeedLimit,
  haversineMeters,
  polylineLengthMeters,
  sampleAlongPolyline,
} from '../src/js/geo.js';
import { generateTulipSvg } from '../src/js/tulip-svg.js';
import { parseGoogleRouteToRoadbook } from '../src/js/roadbook-parser.js';
import { DEMO_ROUTES } from '../src/js/demo-routes.js';
import {
  ACTIVE_ROW_SLOT,
  GPS_HEADING_MIN_SPEED_KMH,
  OFF_ROUTE_CONFIRM_MS,
  OFF_ROUTE_HYSTERESIS_METERS,
  OFF_ROUTE_THRESHOLD_METERS,
  RallyCockpit,
  VISIBLE_NOTES,
  WAYPOINT_TRIGGER_METERS,
  computeAnchoredWindowStart,
  extractCompassHeading,
  scrollRoadbookWindow,
  smoothHeadingDeg,
} from '../src/js/cockpit.js';
import {
  convertOsrmRouteToGoogleSchema,
  mapOsrmManeuver,
} from '../src/js/osm-routing.js';
import {
  CoDriverVoice,
  buildCalloutPhrase,
  formatSpokenCap,
} from '../src/js/voice.js';

test('sim: full end-to-end drive of every built-in San Jose / South Bay stage captures every waypoint cleanly', () => {
  for (const demo of DEMO_ROUTES) {
    const rb = parseGoogleRouteToRoadbook(demo.route, {
      id: demo.id,
      routeName: demo.name,
      originLabel: demo.originLabel,
      destinationLabel: demo.destinationLabel,
    });

    const capturedIndices = [];
    const activeHistory = [];
    const cockpit = new RallyCockpit({
      onActiveRowChange: (idx) => activeHistory.push(idx),
      onWaypointCaptured: (row) => capturedIndices.push(row.index),
    });
    cockpit.setSoundEnabled(false);
    cockpit.loadRoadbook(rb);
    cockpit.mode = 'gps';

    const totalLen = polylineLengthMeters(rb.polyline);
    let dist = 0;
    let timestamp = 1_700_000_000_000;

    // Simulate realistic 1 Hz GPS fixes driving at ~55 km/h (~15.3 m/s) along the full route
    while (dist <= totalLen + 20) {
      const sample = sampleAlongPolyline(rb.polyline, dist);
      cockpit.processPositionFix({
        lat: sample.lat,
        lng: sample.lng,
        heading: sample.heading,
        speedKmh: 55,
        accuracy: 5,
        timestamp,
      });
      if (sample.done) break;
      dist += 15.3;
      timestamp += 1000;
    }

    // Every waypoint from index 1 through final ASS FINISH must be captured in exact order
    const expectedIndices = rb.rows.slice(1).map((r) => r.index);
    assert.deepEqual(
      capturedIndices,
      expectedIndices,
      `${demo.id}: expected all waypoints ${expectedIndices.join(',')} captured, got ${capturedIndices.join(',')}`
    );

    // Final total ODO should closely match route distance (within 3% polyline discretization tolerance)
    const errRatio = Math.abs(cockpit.totalOdoMeters - rb.totalDistanceMeters) / rb.totalDistanceMeters;
    assert.ok(
      errRatio < 0.03,
      `${demo.id}: ODO ${cockpit.totalOdoMeters.toFixed(0)}m vs route ${rb.totalDistanceMeters}m (err ${(errRatio * 100).toFixed(2)}%)`
    );

    // Partial resets to 0 on ASS FINISH capture (within 40m ring), so residual roll to pin is <= 40m
    assert.ok(
      cockpit.tripMeters <= WAYPOINT_TRIGGER_METERS,
      `${demo.id}: expected residual roll <= ${WAYPOINT_TRIGGER_METERS}m, got ${cockpit.tripMeters.toFixed(1)}m`
    );
  }
});

test('sim: high-speed freeway drive (115 km/h @ 1 Hz = 31.9 m/tick) never misses 40m waypoints', () => {
  const rb = parseGoogleRouteToRoadbook(DEMO_ROUTES[0].route, {
    routeName: DEMO_ROUTES[0].name,
  });
  const captured = [];
  const cockpit = new RallyCockpit({
    onWaypointCaptured: (row) => captured.push(row.index),
  });
  cockpit.setSoundEnabled(false);
  cockpit.loadRoadbook(rb);
  cockpit.mode = 'gps';

  const totalLen = polylineLengthMeters(rb.polyline);
  const metersPerTick = (115 * 1000) / 3600; // 31.94 m/s at 1 Hz
  let dist = 0;
  let ts = 1000;
  while (dist <= totalLen + metersPerTick) {
    const s = sampleAlongPolyline(rb.polyline, dist);
    cockpit.processPositionFix({
      lat: s.lat,
      lng: s.lng,
      heading: s.heading,
      speedKmh: 115,
      accuracy: 6,
      timestamp: ts,
    });
    if (s.done) break;
    dist += metersPerTick;
    ts += 1000;
  }

  assert.equal(captured.length, rb.rows.length - 1, 'All waypoints must be captured even at 115 km/h 1Hz');
});

test('sim: stationary GPS drift (<2.5m jitter) and impossible GPS teleports (>75 m/s) do not corrupt ODO or Partial', () => {
  const rb = parseGoogleRouteToRoadbook(DEMO_ROUTES[0].route, { routeName: 'Drift Test' });
  const cockpit = new RallyCockpit({});
  cockpit.setSoundEnabled(false);
  cockpit.loadRoadbook(rb);
  cockpit.mode = 'gps';

  const base = { lat: 37.3209, lng: -121.9478 };
  let ts = 10_000;
  cockpit.processPositionFix({ ...base, heading: null, speedKmh: 0, accuracy: 8, timestamp: ts });

  // 60 seconds of ±1.4m random-like red-light GPS jitter (below 2.5m drift floor)
  for (let i = 1; i <= 60; i++) {
    ts += 1000;
    const dLat = (Math.sin(i * 1.7) * 1.1) / 111111;
    const dLng = (Math.cos(i * 2.3) * 1.1) / (111111 * Math.cos((base.lat * Math.PI) / 180));
    cockpit.processPositionFix({
      lat: base.lat + dLat,
      lng: base.lng + dLng,
      heading: null,
      speedKmh: 0,
      accuracy: 8,
      timestamp: ts,
    });
  }

  assert.equal(cockpit.totalOdoMeters, 0, 'Stationary jitter <2.5m must accumulate 0 ODO');
  assert.equal(cockpit.tripMeters, 0, 'Stationary jitter <2.5m must accumulate 0 Partial');

  // Inject a 500m GPS teleport glitch in 1 second (500 m/s > 75 m/s ceiling)
  ts += 1000;
  cockpit.processPositionFix({
    lat: base.lat + 0.0045,
    lng: base.lng,
    heading: 0,
    speedKmh: 0,
    accuracy: 45,
    timestamp: ts,
  });
  assert.equal(cockpit.totalOdoMeters, 0, 'GPS teleport spike must not pollute ODO');

  // Snap back to real position 10 seconds later (without anchored _lastOdoFix this would add +500m!)
  ts += 10_000;
  cockpit.processPositionFix({
    ...base,
    heading: 0,
    speedKmh: 0,
    accuracy: 8,
    timestamp: ts,
  });
  assert.equal(cockpit.totalOdoMeters, 0, 'Teleport snap-back must also accumulate 0 ODO');
});

test('sim: compass full 360° sweep across North boundary in portrait & landscape produces valid 000°-359° headings', () => {
  for (const screenAngle of [0, 90, 270]) {
    let smoothed = null;
    for (let deg = 0; deg < 720; deg += 5) {
      const alpha = (360 - (deg % 360)) % 360;
      const raw = extractCompassHeading(
        { type: 'deviceorientationabsolute', alpha, absolute: true },
        screenAngle
      );
      assert.ok(raw !== null && raw >= 0 && raw < 360, `Expected [0,360), got ${raw}`);
      smoothed = smoothHeadingDeg(smoothed, raw, 0.3);
      assert.ok(smoothed >= 0 && smoothed < 360);
      const formatted = formatCap(smoothed);
      assert.match(formatted, /^\d{3}°$/);
      assert.notEqual(formatted, '360°');
    }
  }
});

test('sim: rapid stop-and-go commute traffic smoothly alternates MAG <-> GPS CAP heading', () => {
  const rb = parseGoogleRouteToRoadbook(DEMO_ROUTES[0].route, { routeName: 'Traffic CAP Test' });
  const cockpit = new RallyCockpit({});
  cockpit.setSoundEnabled(false);
  cockpit.loadRoadbook(rb);
  cockpit.mode = 'gps';

  const speeds = [0, 2, 4, 8, 45, 65, 3, 0, 12, 55, 0];
  let ts = 1000;
  for (const spd of speeds) {
    ts += 1000;
    cockpit.processCompassEvent({ type: 'deviceorientationabsolute', alpha: 270, absolute: true }, 0);
    cockpit.processPositionFix({
      lat: 37.3210,
      lng: -121.9478,
      heading: 185,
      speedKmh: spd,
      accuracy: 5,
      timestamp: ts,
    });
    if (spd >= GPS_HEADING_MIN_SPEED_KMH) {
      assert.equal(cockpit.capSource, 'gps');
      assert.equal(cockpit.liveCap, 185);
    } else {
      assert.equal(cockpit.capSource, 'mag');
      assert.equal(cockpit.liveCap, 90);
    }
  }
});

test('sim: OSRM edge cases — all maneuver types, micro-route (<4 rows), rapid <150m turns, and long highway stages', () => {
  const maneuverPairs = [
    [{ type: 'depart' }, 'DEPART'],
    [{ type: 'turn', modifier: 'sharp left' }, 'TURN_SHARP_LEFT'],
    [{ type: 'turn', modifier: 'sharp right' }, 'TURN_SHARP_RIGHT'],
    [{ type: 'turn', modifier: 'slight left' }, 'TURN_SLIGHT_LEFT'],
    [{ type: 'turn', modifier: 'slight right' }, 'TURN_SLIGHT_RIGHT'],
    [{ type: 'turn', modifier: 'uturn' }, 'UTURN_LEFT'],
    [{ type: 'merge', modifier: 'left' }, 'MERGE_LEFT'],
    [{ type: 'merge', modifier: 'right' }, 'MERGE_RIGHT'],
    [{ type: 'off ramp', modifier: 'left' }, 'RAMP_LEFT'],
    [{ type: 'off ramp', modifier: 'right' }, 'RAMP_RIGHT'],
    [{ type: 'fork', modifier: 'left' }, 'FORK_LEFT'],
    [{ type: 'fork', modifier: 'right' }, 'FORK_RIGHT'],
    [{ type: 'rotary', exit: 3 }, 'ROUNDABOUT_RIGHT'],
    [{ type: 'continue', modifier: 'straight' }, 'STRAIGHT'],
  ];
  for (const [input, expected] of maneuverPairs) {
    assert.equal(mapOsrmManeuver(input), expected);
    const svg = generateTulipSvg({ maneuver: expected, exitNumber: input.exit || 2 });
    assert.ok(svg.startsWith('<svg') && svg.includes('viewBox="0 0 120 120"'));
  }

  // Micro-route with only 2 total roadbook rows (< VISIBLE_NOTES=4)
  const microOsrm = {
    distance: 110,
    duration: 15,
    legs: [
      {
        distance: 110,
        duration: 15,
        steps: [
          {
            distance: 110,
            duration: 15,
            name: 'Short St',
            geometry: encodePolyline([
              { lat: 37.33, lng: -121.89 },
              { lat: 37.331, lng: -121.89 },
            ]),
            maneuver: { type: 'depart', location: [-121.89, 37.33] },
          },
          {
            distance: 0,
            duration: 0,
            name: 'Short St',
            maneuver: { type: 'arrive', location: [-121.89, 37.331] },
          },
        ],
      },
    ],
  };
  const microRb = parseGoogleRouteToRoadbook(convertOsrmRouteToGoogleSchema(microOsrm), {
    originLabel: 'A',
    destinationLabel: 'B',
  });
  assert.equal(microRb.rows.length, 2);
  assert.equal(computeAnchoredWindowStart(microRb.rows.length, 0), 0);
  assert.equal(computeAnchoredWindowStart(microRb.rows.length, 1), 0);
  assert.equal(scrollRoadbookWindow(microRb.rows.length, 0, 1), 0);
  assert.equal(scrollRoadbookWindow(microRb.rows.length, 0, -1), 0);

  // Very long highway distance formatting check (145.67 km)
  assert.equal(formatKm(145670), '145.67');
});

test('sim: off-route lateral miss (>40m) keeps active waypoint locked until Skip Waypoint or return within 40m', () => {
  const rb = parseGoogleRouteToRoadbook(DEMO_ROUTES[0].route, { routeName: 'Off-Route Test' });
  const cockpit = new RallyCockpit({});
  cockpit.setSoundEnabled(false);
  cockpit.loadRoadbook(rb);
  cockpit.mode = 'gps';

  // Pass 75m laterally east of Waypoint #1 (outside 40m capture radius)
  const wpt1 = rb.rows[1].waypoint;
  cockpit.processPositionFix({
    lat: wpt1.lat,
    lng: wpt1.lng + 0.00085, // ~75m east
    heading: 0,
    speedKmh: 50,
    accuracy: 5,
    timestamp: 1000,
  });
  assert.equal(cockpit.activeIndex, 1, 'Passing 75m away must NOT falsely capture Waypoint 02');
  assert.ok(cockpit.distToWaypoint > WAYPOINT_TRIGGER_METERS);

  // Racer taps Skip Waypoint to recover cleanly onto Waypoint 03
  cockpit.stepRow(1);
  assert.equal(cockpit.activeIndex, 2);
  assert.equal(computeAnchoredWindowStart(rb.rows.length, cockpit.activeIndex), 2 - ACTIVE_ROW_SLOT);
});

test('sim: Hardcore FIM Pure mode disables 40m auto-advance & automatic Partial reset, and ICO dial sets exact ODO', () => {
  const rb = parseGoogleRouteToRoadbook(DEMO_ROUTES[0].route, { routeName: 'FIM Pure Test' });
  const captured = [];
  const cockpit = new RallyCockpit({
    onWaypointCaptured: (row) => captured.push(row.index),
  });
  cockpit.setSoundEnabled(false);
  cockpit.loadRoadbook(rb);
  cockpit.setPureFimMode(true);
  cockpit.mode = 'gps';

  // Drive directly through Waypoint 02 (within 5m) — FIM Pure must NOT auto-advance or reset Partial!
  const wpt1 = rb.rows[1].waypoint;
  cockpit.processPositionFix({
    lat: wpt1.lat - 0.0005,
    lng: wpt1.lng,
    heading: 0,
    speedKmh: 45,
    accuracy: 4,
    timestamp: 1000,
  });
  cockpit.processPositionFix({
    lat: wpt1.lat,
    lng: wpt1.lng,
    heading: 0,
    speedKmh: 45,
    accuracy: 4,
    timestamp: 5000,
  });

  assert.equal(captured.length, 0, 'FIM Pure mode must never auto-capture waypoints');
  assert.equal(cockpit.activeIndex, 1, 'Active waypoint stays manual in FIM Pure mode');
  assert.ok(cockpit.tripMeters > 40, 'Partial continues counting until manual RST in FIM Pure mode');

  // ICO Direct Total Odo Dial (detour recovery)
  assert.equal(cockpit.setTotalOdoKm(4.35, true), true);
  assert.equal(cockpit.totalOdoMeters, 4350);
  assert.equal(cockpit.tripMeters, 0);

  // Set Total Odo without resetting Partial
  cockpit.adjustTripKm(0.05);
  assert.equal(cockpit.setTotalOdoKm(12.8, false), true);
  assert.equal(cockpit.totalOdoMeters, 12800);
  assert.equal(cockpit.tripMeters, 50);
});

test('sim: Casual Mode P2 Smart Lookahead Auto-Catch recovers missed waypoint and emits P7 legCapDelta', () => {
  const rb = parseGoogleRouteToRoadbook(DEMO_ROUTES[0].route, { routeName: 'Casual Auto-Catch Test' });
  const events = [];
  let lastTelem = null;
  const cockpit = new RallyCockpit({
    onTelemetry: (t) => {
      lastTelem = t;
    },
    onWaypointCaptured: (row, meta) => events.push({ index: row.index, autoCatch: Boolean(meta?.autoCatch) }),
  });
  cockpit.setSoundEnabled(false);
  cockpit.loadRoadbook(rb);
  cockpit.setNavMode('casual');
  cockpit.mode = 'gps';

  // Confirm legCap aligns with Row 0 outgoing CAP (000° north on Olin Ave)
  cockpit.processPositionFix({
    lat: rb.rows[0].waypoint.lat,
    lng: rb.rows[0].waypoint.lng,
    heading: 12,
    speedKmh: 40,
    accuracy: 5,
    timestamp: 1000,
  });
  assert.equal(lastTelem.navMode, 'casual');
  assert.equal(lastTelem.legCap, rb.rows[0].outCap);
  assert.ok(Math.abs(lastTelem.legCapDelta) <= 15, 'Heading 012° on 000° leg must be within ±15°');

  // Completely miss Waypoint 02 (index 1) and drive straight into Waypoint 03 (index 2)!
  const wpt2 = rb.rows[2].waypoint;
  cockpit.processPositionFix({
    lat: wpt2.lat,
    lng: wpt2.lng,
    heading: 90,
    speedKmh: 55,
    accuracy: 5,
    timestamp: 60_000,
  });

  assert.equal(events.length, 1);
  assert.equal(events[0].index, 2, 'Casual auto-catch must capture lookahead Waypoint 03');
  assert.equal(events[0].autoCatch, true, 'Capture metadata must flag autoCatch=true');
  assert.equal(cockpit.activeIndex, 3, 'Active waypoint must advance onto Waypoint 04');
  assert.equal(cockpit.tripMeters, 0, 'Partial must reset to 0 on auto-catch');
  assert.equal(rb.rows[1].passed, true, 'Skipped Waypoint 02 must be marked passed');
});

test('sim: P4 Units Toggle converts KM/MI distances, KM/H/MPH speeds, short countdowns, and unit-aware ICO ODO', () => {
  assert.equal(formatDistance(1609.344, 'mi'), '1.00');
  assert.equal(formatDistance(1000, 'km'), '1.00');
  assert.equal(convertSpeed(100, 'mi'), 62);
  assert.equal(formatSpeedLimit(105, 'mi'), 65);
  assert.equal(formatSpeedLimit(55, 'mi'), 35);
  assert.equal(formatShortDistance(100, 'mi'), '328ft');
  assert.equal(formatShortDistance(805, 'mi'), '0.50mi');
  assert.equal(formatShortDistance(289, 'km'), '289m');

  const rb = parseGoogleRouteToRoadbook(DEMO_ROUTES[0].route, { routeName: 'Units Test' });
  const cockpit = new RallyCockpit({});
  cockpit.setSoundEnabled(false);
  cockpit.loadRoadbook(rb);

  cockpit.adjustTripUnits(0.1, 'mi');
  assert.equal(formatDistance(cockpit.totalOdoMeters, 'mi'), '0.10');
  cockpit.setTotalOdoUnits(2.5, 'mi', true);
  assert.equal(formatDistance(cockpit.totalOdoMeters, 'mi'), '2.50');
  assert.equal(cockpit.tripMeters, 0);
});

test('sim: Co-Driver Voice Callouts format rally CAP digits, KM/MI distances, and fire once per threshold', () => {
  assert.equal(formatSpokenCap(90), 'zero nine zero');
  assert.equal(formatSpokenCap(5), 'zero zero five');

  const rb = parseGoogleRouteToRoadbook(DEMO_ROUTES[0].route, { routeName: 'Voice Test' });
  const row2 = rb.rows[1]; // Turn right onto Stevens Creek Blvd, CAP 090°
  const kmPhrase = buildCalloutPhrase(row2, { stage: 'early', distMeters: 185, units: 'km' });
  assert.match(kmPhrase, /In 180 meters, Turn right, onto STEVENS CREEK Boulevard, cap zero nine zero\./i);

  const miPhrase = buildCalloutPhrase(row2, { stage: 'early', distMeters: 185, units: 'mi' });
  assert.match(miPhrase, /In 600 feet, Turn right, onto STEVENS CREEK Boulevard, cap zero nine zero\./i);

  const spoken = [];
  const fakeSynth = {
    cancel() {},
    speak(utt) {
      spoken.push(utt.text);
    },
  };
  const voice = new CoDriverVoice({ synth: fakeSynth });
  voice.resetForRoadbook('test-stage');
  voice.setEnabled(true, { announce: true });
  assert.equal(spoken.length, 1);

  // Far away (350m) -> silent
  voice.handleTelemetry({ mode: 'gps', simPaused: false, activeRow: row2, distToWaypoint: 350 }, 'km');
  assert.equal(spoken.length, 1);

  // Enters early pre-braking zone (200m, then 180m) -> speaks ONCE!
  voice.handleTelemetry({ mode: 'gps', simPaused: false, activeRow: row2, distToWaypoint: 200 }, 'km');
  voice.handleTelemetry({ mode: 'gps', simPaused: false, activeRow: row2, distToWaypoint: 180 }, 'km');
  assert.equal(spoken.length, 2);

  // Enters final turn-in zone (60m, then 50m) -> speaks ONCE!
  voice.handleTelemetry({ mode: 'gps', simPaused: false, activeRow: row2, distToWaypoint: 60 }, 'km');
  voice.handleTelemetry({ mode: 'gps', simPaused: false, activeRow: row2, distToWaypoint: 50 }, 'km');
  assert.equal(spoken.length, 3);
  assert.match(spoken[2], /Turn right, STEVENS CREEK Boulevard\./i);

  // Turning voice OFF silences everything cleanly
  voice.setEnabled(false);
  voice.handleTelemetry({ mode: 'gps', simPaused: false, activeRow: rb.rows[2], distToWaypoint: 150 }, 'km');
  assert.equal(spoken.length, 3);
});

test('sim: Option B off-route detection requires >95m for >=4.5s, clears within 65m hysteresis, and replaceRoadbookLive preserves GPS', () => {
  const rb = parseGoogleRouteToRoadbook(DEMO_ROUTES[0].route, { routeName: 'Off-Route Recalc Test' });
  const rb2 = parseGoogleRouteToRoadbook(DEMO_ROUTES[1].route, { routeName: 'Recalculated Stage' });

  // Verify distanceToPolylineMeters: 0m on segment, ~160m laterally off
  const onRoutePt = sampleAlongPolyline(rb.polyline, 400);
  assert.ok(
    distanceToPolylineMeters(onRoutePt, rb.polyline) < 2,
    'Point directly on polyline should report <2m distance'
  );
  const lateralPt = { lat: onRoutePt.lat + 0.00145, lng: onRoutePt.lng }; // ~161m north
  const lateralDist = distanceToPolylineMeters(lateralPt, rb.polyline);
  assert.ok(
    lateralDist > OFF_ROUTE_THRESHOLD_METERS && lateralDist < 220,
    `Expected ~161m lateral distance, got ${lateralDist.toFixed(1)}m`
  );

  let lastTelem = null;
  const cockpit = new RallyCockpit({
    onTelemetry: (t) => {
      lastTelem = t;
    },
  });
  cockpit.setSoundEnabled(false);
  cockpit.loadRoadbook(rb);
  cockpit.mode = 'gps';

  // 1) Initial fix on-route -> not off-route
  let ts = 10_000;
  cockpit.processPositionFix({
    lat: onRoutePt.lat,
    lng: onRoutePt.lng,
    heading: 90,
    speedKmh: 45,
    accuracy: 6,
    timestamp: ts,
  });
  assert.equal(cockpit.offRoute, false);

  // 2) Poor-accuracy fix (>45m) off-route must be ignored
  ts += 1000;
  cockpit.processPositionFix({
    lat: lateralPt.lat,
    lng: lateralPt.lng,
    heading: 0,
    speedKmh: 45,
    accuracy: 80,
    timestamp: ts,
  });
  assert.equal(cockpit.offRoute, false, 'Low-accuracy GPS fix (>45m) must not start off-route timer');

  // 3) Brief off-route excursion (< OFF_ROUTE_CONFIRM_MS) must NOT trigger yet
  ts += 1000;
  cockpit.processPositionFix({
    lat: lateralPt.lat,
    lng: lateralPt.lng,
    heading: 0,
    speedKmh: 45,
    accuracy: 6,
    timestamp: ts,
  });
  assert.equal(cockpit.offRoute, false, 'Single off-route fix must not trigger immediately');

  ts += 2000;
  cockpit.processPositionFix({
    lat: lateralPt.lat,
    lng: lateralPt.lng,
    heading: 0,
    speedKmh: 45,
    accuracy: 6,
    timestamp: ts,
  });
  assert.equal(cockpit.offRoute, false, '2s off-route is still below confirmation window');

  // 4) Sustained off-route >= OFF_ROUTE_CONFIRM_MS (4.5s) triggers offRoute=true
  ts += OFF_ROUTE_CONFIRM_MS;
  cockpit.processPositionFix({
    lat: lateralPt.lat,
    lng: lateralPt.lng,
    heading: 0,
    speedKmh: 45,
    accuracy: 6,
    timestamp: ts,
  });
  assert.equal(cockpit.offRoute, true, 'Sustained >95m off-route for >=4.5s must flag offRoute');
  assert.equal(lastTelem.offRoute, true);
  assert.ok(lastTelem.distFromRouteMeters > OFF_ROUTE_THRESHOLD_METERS);

  // 5) Returning inside hysteresis threshold (<= 65m) auto-clears offRoute
  const nearRoutePt = { lat: onRoutePt.lat + 0.0003, lng: onRoutePt.lng }; // ~33m north (< 65m)
  assert.ok(distanceToPolylineMeters(nearRoutePt, rb.polyline) <= OFF_ROUTE_HYSTERESIS_METERS);
  ts += 2000;
  cockpit.processPositionFix({
    lat: nearRoutePt.lat,
    lng: nearRoutePt.lng,
    heading: 90,
    speedKmh: 45,
    accuracy: 6,
    timestamp: ts,
  });
  assert.equal(cockpit.offRoute, false, 'Returning within 65m hysteresis must auto-clear offRoute');

  // 6) Trigger off-route again, then test replaceRoadbookLive() keeps GPS active while swapping stage
  ts += 1000;
  cockpit.processPositionFix({ lat: lateralPt.lat, lng: lateralPt.lng, heading: 0, speedKmh: 45, accuracy: 6, timestamp: ts });
  ts += OFF_ROUTE_CONFIRM_MS + 500;
  cockpit.processPositionFix({ lat: lateralPt.lat, lng: lateralPt.lng, heading: 0, speedKmh: 45, accuracy: 6, timestamp: ts });
  assert.equal(cockpit.offRoute, true);

  cockpit.replaceRoadbookLive(rb2, { keepTotalOdo: false });
  assert.equal(cockpit.mode, 'gps', 'replaceRoadbookLive must NOT stop live GPS mode');
  assert.equal(cockpit.offRoute, false, 'replaceRoadbookLive must clear offRoute state');
  assert.equal(cockpit.totalOdoMeters, 0, 'Fresh recalculated stage starts at 0.00 total ODO');
  assert.equal(cockpit.tripMeters, 0, 'Fresh recalculated stage starts at 0.00 partial');
  assert.equal(cockpit.activeIndex, 1, 'Fresh recalculated stage highlights Waypoint 02 (index 1)');
  assert.equal(cockpit.roadbook.name, 'Recalculated Stage');
});

test('sim: SYNC snaps Total Odo to highlighted active upcoming waypoint (activeIndex) and zeros Partial', () => {
  const rb = parseGoogleRouteToRoadbook(DEMO_ROUTES[0].route, { routeName: 'Sync Active Test' });
  const cockpit = new RallyCockpit({});
  cockpit.setSoundEnabled(false);
  cockpit.loadRoadbook(rb);

  // Active row defaults to index 1 (Waypoint 02, Stevens Creek Blvd @ 290m)
  assert.equal(cockpit.activeIndex, 1);
  cockpit.adjustTripUnits(0.15, 'km');
  assert.equal(cockpit.totalOdoMeters, 150);
  assert.equal(cockpit.tripMeters, 150);

  const synced = cockpit.syncOdoToActive();
  assert.equal(synced.index, 1);
  assert.equal(cockpit.totalOdoMeters, rb.rows[1].totalMeters, 'SYNC must snap Total Odo to highlighted Row 2 (activeIndex)');
  assert.equal(cockpit.tripMeters, 0, 'SYNC must zero Partial tripmeter');

  // Advance to index 3 (Waypoint 04) and sync again
  cockpit.setActiveRow(3, 'manual');
  cockpit.adjustTripUnits(0.42, 'km');
  const synced2 = cockpit.syncOdoToActive();
  assert.equal(synced2.index, 3);
  assert.equal(cockpit.totalOdoMeters, rb.rows[3].totalMeters);
  assert.equal(cockpit.tripMeters, 0);
});

test('sim: v13 restoreProgress() resumes mid-stage ODO/Partial/waypoint cleanly and CoDriverVoice.unlockOnGesture() primes iOS speech', () => {
  const rb = parseGoogleRouteToRoadbook(DEMO_ROUTES[0].route, { routeName: 'Resume Test' });
  const cockpit = new RallyCockpit({});
  cockpit.setSoundEnabled(false);
  cockpit.loadRoadbook(rb);

  cockpit.restoreProgress({ activeIndex: 4, totalOdoMeters: 2150, tripMeters: 310 });
  assert.equal(cockpit.activeIndex, 4);
  assert.equal(cockpit.totalOdoMeters, 2150);
  assert.equal(cockpit.tripMeters, 310);
  assert.equal(rb.rows[3].passed, true, 'Rows before restored activeIndex must be marked passed');
  assert.equal(rb.rows[4].passed, false, 'Restored active row must remain upcoming');

  const spoken = [];
  const voice = new CoDriverVoice({
    synth: {
      cancel() {},
      speak(utt) {
        spoken.push(utt);
      },
    },
  });
  // Disabled voice does not speak on gesture unlock
  assert.equal(voice.unlockOnGesture(), false);
  assert.equal(spoken.length, 0);

  // Saved-ON voice primes speechSynthesis silently on GPS/SIM tap gesture
  voice.setEnabled(true, { announce: false });
  assert.equal(voice.unlockOnGesture(), true);
  assert.equal(spoken.length, 1);
  assert.equal(spoken[0].volume, 0);
});






