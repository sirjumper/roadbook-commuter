import test from 'node:test';
import assert from 'node:assert/strict';

import {
  bearingDeg,
  decodePolyline,
  encodePolyline,
  formatCap,
  formatKm,
  haversineMeters,
} from '../src/js/geo.js';
import { generateTulipSvg } from '../src/js/tulip-svg.js';
import {
  parseGoogleRouteToRoadbook,
  translateToRallyShorthand,
} from '../src/js/roadbook-parser.js';
import { DEMO_ROUTES } from '../src/js/demo-routes.js';
import {
  ACTIVE_ROW_SLOT,
  GPS_HEADING_MIN_SPEED_KMH,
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

test('geo: Haversine distance and cardinal CAP bearings', () => {
  const origin = { lat: 37.3300, lng: -121.8900 };
  const north = { lat: 37.3390, lng: -121.8900 }; // ~1000m north
  const east = { lat: 37.3300, lng: -121.8787 }; // ~1000m east

  const dNorth = haversineMeters(origin, north);
  assert.ok(dNorth > 990 && dNorth < 1015, `Expected ~1000m north, got ${dNorth}`);

  assert.equal(bearingDeg(origin, north), 0);
  assert.equal(formatCap(bearingDeg(origin, north)), '000°');
  assert.equal(bearingDeg(origin, east), 90);
  assert.equal(formatCap(bearingDeg(origin, east)), '090°');
  assert.equal(formatKm(1450), '1.45');
});

test('geo: Google encoded polyline roundtrip', () => {
  const pts = [
    { lat: 37.3209, lng: -121.9478 },
    { lat: 37.3235, lng: -121.9316 },
    { lat: 37.3379, lng: -121.8861 },
  ];
  const encoded = encodePolyline(pts);
  const decoded = decodePolyline(encoded);
  assert.equal(decoded.length, pts.length);
  for (let i = 0; i < pts.length; i++) {
    assert.ok(Math.abs(decoded[i].lat - pts[i].lat) < 1e-4);
    assert.ok(Math.abs(decoded[i].lng - pts[i].lng) < 1e-4);
  }
});

test('tulip-svg: generates high-contrast black-on-white SVG for all core maneuvers', () => {
  const maneuvers = [
    'DEPART',
    'STRAIGHT',
    'TURN_RIGHT',
    'TURN_LEFT',
    'TURN_SLIGHT_RIGHT',
    'TURN_SLIGHT_LEFT',
    'TURN_SHARP_RIGHT',
    'TURN_SHARP_LEFT',
    'FORK_LEFT',
    'FORK_RIGHT',
    'RAMP_RIGHT',
    'RAMP_LEFT',
    'MERGE',
    'UTURN_LEFT',
    'ROUNDABOUT_RIGHT',
    'ARRIVE',
  ];

  for (const maneuver of maneuvers) {
    const svg = generateTulipSvg({ maneuver, exitNumber: 2 });
    assert.ok(svg.includes('<svg'), `${maneuver} should output <svg>`);
    assert.ok(svg.includes('fill="#ffffff"'), `${maneuver} should have white background`);
    assert.ok(svg.includes('#0a0a0a'), `${maneuver} should use high-contrast black ink`);
    assert.ok(svg.includes('<circle'), `${maneuver} should include entry dot`);
    assert.ok(svg.includes('<polygon'), `${maneuver} should include exit arrowhead`);
  }

  const rbt3 = generateTulipSvg({ maneuver: 'ROUNDABOUT_RIGHT', exitNumber: 3 });
  assert.ok(rbt3.includes('>3</text>'), 'Roundabout 3rd exit should display exit number 3');
});

test('roadbook-parser: shorthand translation and hazard badges', () => {
  assert.equal(translateToRallyShorthand('TURN_RIGHT', 'Turn right onto Stevens Creek Blvd', 500).code, 'T R');
  assert.equal(translateToRallyShorthand('TURN_LEFT', 'Turn left onto S Market St', 500).code, 'T L');
  assert.equal(translateToRallyShorthand('FORK_LEFT', 'Keep left onto Saratoga Ave', 500).code, 'KPL');
  assert.equal(translateToRallyShorthand('FORK_RIGHT', 'Keep right onto I-280 E ramp', 500).code, 'KPR');
  assert.equal(
    translateToRallyShorthand('ROUNDABOUT_RIGHT', 'At the roundabout, take the 2nd exit onto Delmas Ave', 400).code,
    'RBT 2nd EXIT'
  );
  const hairpin = translateToRallyShorthand('TURN_SHARP_RIGHT', 'Sharp right onto Lawrence Expy', 120);
  assert.equal(hairpin.code, 'HP R');
  assert.ok(hairpin.hazards.some((h) => h.label === '!!'), 'Hairpin should include !! Danger 2 badge');
  assert.ok(hairpin.hazards.some((h) => h.label === 'SHORT'), 'Partial <150m should include SHORT badge');
});

test('roadbook-parser: parses San Jose demo routes with exact cumulative & partial distances', () => {
  for (const demo of DEMO_ROUTES) {
    const rb = parseGoogleRouteToRoadbook(demo.route, {
      id: demo.id,
      routeName: demo.name,
      originLabel: demo.originLabel,
      destinationLabel: demo.destinationLabel,
    });

    // N steps + 1 finish box = N + 1 rows
    assert.equal(rb.rows.length, demo.route.legs[0].steps.length + 1);
    assert.equal(rb.rows[0].totalKm, '0.00');
    assert.equal(rb.rows[0].partialKm, '0.00');
    assert.equal(rb.rows[0].shorthand, 'DSS · START');
    assert.equal(rb.rows[rb.rows.length - 1].shorthand, 'ASS · FINISH');

    // Verify cumulative total === sum of partials
    let running = 0;
    for (const row of rb.rows) {
      running += row.partialMeters;
      assert.equal(row.totalMeters, running);
      assert.match(row.outCapFormatted, /^\d{3}°$/);
    }
  }
});

test('cockpit: +0.01/-0.01 trip adjust and 40m waypoint proximity auto-advance', () => {
  const rb = parseGoogleRouteToRoadbook(DEMO_ROUTES[0].route, {
    routeName: DEMO_ROUTES[0].name,
  });

  let capturedRow = null;
  let lastActive = null;

  const cockpit = new RallyCockpit({
    onActiveRowChange: (idx) => {
      lastActive = idx;
    },
    onWaypointCaptured: (row) => {
      capturedRow = row;
    },
  });
  cockpit.setSoundEnabled(false);
  cockpit.loadRoadbook(rb);

  assert.equal(cockpit.activeIndex, 1);

  // Test manual +0.01 / -0.01 km trip adjust
  cockpit.adjustTripKm(0.01);
  assert.equal(cockpit.tripMeters, 10);
  assert.equal(cockpit.totalOdoMeters, 10);
  cockpit.adjustTripKm(-0.01);
  assert.equal(cockpit.tripMeters, 0);

  // Feed position 150m away from waypoint #1 — should NOT trigger advance
  const wpt1 = rb.rows[1].waypoint;
  cockpit.processPositionFix({
    lat: wpt1.lat - 0.0014,
    lng: wpt1.lng,
    heading: 0,
    speedKmh: 45,
    accuracy: 5,
    timestamp: 1000,
  });
  assert.equal(cockpit.activeIndex, 1);
  assert.equal(capturedRow, null);

  // Feed position 20m away from waypoint #1 (within 40m) — MUST capture, reset trip to 0, advance to row 2!
  assert.equal(WAYPOINT_TRIGGER_METERS, 40);
  cockpit.processPositionFix({
    lat: wpt1.lat - 0.00018, // ~20m south
    lng: wpt1.lng,
    heading: 0,
    speedKmh: 35,
    accuracy: 5,
    timestamp: 2000,
  });

  assert.ok(capturedRow !== null, 'Waypoint within 40m must be captured');
  assert.equal(capturedRow.index, 1);
  assert.equal(cockpit.tripMeters, 0, 'Partial tripmeter must reset to 0 on waypoint capture');
  assert.equal(cockpit.activeIndex, 2, 'Active roadbook row must auto-advance to next tulip');
  assert.equal(lastActive, 2);
});

test('windowing: 4-note viewport anchors active note on 2nd row and scrolls paper independently of active waypoint', () => {
  assert.equal(VISIBLE_NOTES, 4);
  assert.equal(ACTIVE_ROW_SLOT, 1); // 2nd visible row
  const totalRows = 11;

  // Initial activeIndex=1 -> windowStart=0 so visible rows are [0, 1* (2nd row), 2, 3]
  let windowStart = computeAnchoredWindowStart(totalRows, 1);
  assert.equal(windowStart, 0);
  assert.equal(1 - windowStart, 1);

  // Scrolling paper DOWN via Up/Down buttons moves windowStart WITHOUT changing activeIndex
  windowStart = scrollRoadbookWindow(totalRows, windowStart, 1);
  assert.equal(windowStart, 1); // visible [1*, 2, 3, 4]
  windowStart = scrollRoadbookWindow(totalRows, windowStart, 2);
  assert.equal(windowStart, 3); // visible [3, 4, 5, 6]
  windowStart = scrollRoadbookWindow(totalRows, windowStart, -1);
  assert.equal(windowStart, 2);

  // Clamping scroll at boundaries [0, totalRows - 4 = 7]
  assert.equal(scrollRoadbookWindow(totalRows, 0, -5), 0);
  assert.equal(scrollRoadbookWindow(totalRows, 6, 10), 7);

  // Skip Waypoint / 40m auto-advance to activeIndex=4 re-anchors active note onto 2nd row -> [3, 4* (2nd row), 5, 6]
  windowStart = computeAnchoredWindowStart(totalRows, 4);
  assert.equal(windowStart, 3);
  assert.equal(4 - windowStart, 1);

  // Previous Waypoint back to activeIndex=3 -> [2, 3* (2nd row), 4, 5]
  windowStart = computeAnchoredWindowStart(totalRows, 3);
  assert.equal(windowStart, 2);
  assert.equal(3 - windowStart, 1);

  // Near end of stage (Finish index 10): clamps windowStart to 7 so 4 full notes [7, 8, 9, 10*] remain visible
  assert.equal(computeAnchoredWindowStart(totalRows, 10), 7);
});

test('osm-routing: converts OSRM turn-by-turn steps into FIA roadbook rows without duplicate finish or roundabout boxes', () => {
  assert.equal(mapOsrmManeuver({ type: 'turn', modifier: 'right' }), 'TURN_RIGHT');
  assert.equal(mapOsrmManeuver({ type: 'fork', modifier: 'left' }), 'FORK_LEFT');
  assert.equal(mapOsrmManeuver({ type: 'off ramp', modifier: 'right' }), 'RAMP_RIGHT');
  assert.equal(mapOsrmManeuver({ type: 'roundabout', exit: 2 }), 'ROUNDABOUT_RIGHT');

  const sampleOsrmRoute = {
    distance: 2150,
    duration: 240,
    legs: [
      {
        distance: 2150,
        duration: 240,
        steps: [
          {
            distance: 450,
            duration: 50,
            name: 'Olin Ave',
            geometry: encodePolyline([
              { lat: 37.3209, lng: -121.9478 },
              { lat: 37.3235, lng: -121.9478 },
            ]),
            maneuver: { type: 'depart', location: [-121.9478, 37.3209] },
          },
          {
            distance: 900,
            duration: 90,
            name: 'Stevens Creek Blvd',
            geometry: encodePolyline([
              { lat: 37.3235, lng: -121.9478 },
              { lat: 37.3235, lng: -121.9370 },
            ]),
            maneuver: { type: 'turn', modifier: 'right', location: [-121.9478, 37.3235] },
          },
          {
            distance: 750,
            duration: 95,
            name: 'Delmas Ave',
            geometry: encodePolyline([
              { lat: 37.3235, lng: -121.9370 },
              { lat: 37.3300, lng: -121.9370 },
            ]),
            maneuver: { type: 'roundabout', exit: 2, location: [-121.9370, 37.3235] },
          },
          {
            distance: 50,
            duration: 5,
            name: 'Delmas Ave',
            maneuver: { type: 'exit roundabout', location: [-121.9370, 37.3240] },
          },
          {
            distance: 0,
            duration: 0,
            name: 'Delmas Ave',
            maneuver: { type: 'arrive', location: [-121.9370, 37.3300] },
          },
        ],
      },
    ],
  };

  const converted = convertOsrmRouteToGoogleSchema(sampleOsrmRoute);
  // 3 driving steps (exit roundabout merged into roundabout, trailing arrive stripped into leg.endLocation)
  assert.equal(converted.legs[0].steps.length, 3);
  assert.equal(converted.legs[0].steps[2].distanceMeters, 800);

  const rb = parseGoogleRouteToRoadbook(converted, {
    originLabel: 'Santana Row',
    destinationLabel: 'Downtown San Jose',
  });
  // 3 driving steps + 1 ASS FINISH = 4 total waypoints
  assert.equal(rb.rows.length, 4);
  assert.equal(rb.rows[0].shorthand, 'DSS · START');
  assert.equal(rb.rows[1].shorthand, 'T R');
  assert.equal(rb.rows[2].shorthand, 'RBT 2nd EXIT');
  assert.equal(rb.rows[3].shorthand, 'ASS · FINISH');
  assert.equal(rb.rows[3].totalKm, '2.15');
});

test('compass: extracts Android/iOS heading, smooths wrap-around, and switches MAG <-> GPS at 5 km/h', () => {
  // Android deviceorientationabsolute: alpha=270 (CCW) -> 90° East clockwise
  assert.equal(
    extractCompassHeading({ type: 'deviceorientationabsolute', alpha: 270, absolute: true }, 0),
    90
  );
  // Landscape 90° screen rotation shifts heading by +90°
  assert.equal(
    extractCompassHeading({ type: 'deviceorientationabsolute', alpha: 270, absolute: true }, 90),
    180
  );
  // iOS Safari webkitCompassHeading
  assert.equal(extractCompassHeading({ type: 'deviceorientation', webkitCompassHeading: 142 }, 0), 142);
  // Non-absolute relative orientation event must be ignored (returns null)
  assert.equal(extractCompassHeading({ type: 'deviceorientation', alpha: 100, absolute: false }, 0), null);

  // Circular smoothing across 358° -> 2° stays near 0° (never jumps to 180°)
  const smoothed = smoothHeadingDeg(358, 2, 0.5);
  assert.equal(Math.round(smoothed) % 360, 0);

  // Hybrid CAP switching inside RallyCockpit
  const rb = parseGoogleRouteToRoadbook(DEMO_ROUTES[0].route, { routeName: DEMO_ROUTES[0].name });
  const cockpit = new RallyCockpit({});
  cockpit.setSoundEnabled(false);
  cockpit.loadRoadbook(rb);
  cockpit.mode = 'gps';
  cockpit.speedKmh = 0;

  // Stationary (< 5 km/h): magnetometer drives CAP
  assert.equal(GPS_HEADING_MIN_SPEED_KMH, 5);
  cockpit.processCompassEvent({ type: 'deviceorientationabsolute', alpha: 180, absolute: true }, 0);
  assert.equal(cockpit.liveCap, 180);
  assert.equal(cockpit.capSource, 'mag');

  // Rolling >= 5 km/h: GPS heading takes over cleanly
  cockpit.processPositionFix({
    lat: 37.3210,
    lng: -121.9478,
    heading: 275,
    speedKmh: 38,
    accuracy: 5,
    timestamp: 1000,
  });
  assert.equal(cockpit.liveCap, 275);
  assert.equal(cockpit.capSource, 'gps');

  // Magnetometer events while rolling >= 5 km/h must NOT overwrite GPS heading
  cockpit.processCompassEvent({ type: 'deviceorientationabsolute', alpha: 90, absolute: true }, 0);
  assert.equal(cockpit.liveCap, 275);
  assert.equal(cockpit.capSource, 'gps');

  // Coming back to a stop (0 km/h): seamlessly switches back to magnetometer compass
  cockpit.processPositionFix({
    lat: 37.3210,
    lng: -121.9478,
    heading: null,
    speedKmh: 0,
    accuracy: 5,
    timestamp: 3000,
  });
  assert.equal(cockpit.capSource, 'mag');
});




