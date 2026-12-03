/**
 * FIA / DMD2 Rally Roadbook Parser.
 * Translates Google Routes API v2 steps into classic 3-column rally roadbook rows:
 *   Col 1: Total distance (km, 2 decimals) + Partial distance since last tulip
 *   Col 2: Dynamic black-on-white SVG Tulip + Outgoing CAP heading (000°-359°)
 *   Col 3: Rally shorthand (T R, T L, KPL, KPR, RBT 2nd EXIT, etc.) + Street + Speed/Hazard badges
 */

import {
  computeIncomingCap,
  computeOutgoingCap,
  decodePolyline,
  formatCap,
  formatKm,
  haversineMeters,
} from './geo.js';
import { generateTulipSvg } from './tulip-svg.js';

/**
 * Extract ordinal exit number (1..4) from a roundabout instruction string.
 */
export function parseRoundaboutExit(instruction = '') {
  const text = String(instruction).toLowerCase();
  if (/\b(1st|first)\b/.test(text)) return 1;
  if (/\b(2nd|second)\b/.test(text)) return 2;
  if (/\b(3rd|third)\b/.test(text)) return 3;
  if (/\b(4th|fourth)\b/.test(text)) return 4;
  if (/\b(5th|fifth)\b/.test(text)) return 5;
  const numMatch = text.match(/exit\s*#?\s*(\d+)/);
  if (numMatch) return Math.min(5, Math.max(1, parseInt(numMatch[1], 10)));
  return 2;
}

function ordinal(n) {
  const map = { 1: '1st', 2: '2nd', 3: '3rd', 4: '4th', 5: '5th' };
  return map[n] || `${n}th`;
}

/**
 * Normalize a Google Routes API v2 maneuver enum + instruction text into canonical maneuver key.
 */
export function normalizeManeuver(rawManeuver = '', instruction = '') {
  const m = String(rawManeuver || '').toUpperCase().replace(/-/g, '_');
  const text = String(instruction || '').toLowerCase();

  if (m === 'DEPART') return 'DEPART';
  if (m === 'ARRIVE') return 'ARRIVE';
  if (m.includes('ROUNDABOUT') || text.includes('roundabout') || text.includes('traffic circle')) {
    return m === 'ROUNDABOUT_LEFT' ? 'ROUNDABOUT_LEFT' : 'ROUNDABOUT_RIGHT';
  }
  if (m === 'UTURN_LEFT' || m === 'UTURN_RIGHT' || text.includes('u-turn')) {
    return m === 'UTURN_RIGHT' ? 'UTURN_RIGHT' : 'UTURN_LEFT';
  }
  if (m === 'RAMP_LEFT' || (text.includes('exit') && text.includes('left'))) return 'RAMP_LEFT';
  if (m === 'RAMP_RIGHT' || text.includes('take exit') || text.includes('take the ramp')) return 'RAMP_RIGHT';
  if (m === 'MERGE' || text.includes('merge')) {
    if (text.includes('left')) return 'MERGE_LEFT';
    if (text.includes('right')) return 'MERGE_RIGHT';
    return 'MERGE';
  }
  if (m === 'FORK_LEFT' || text.includes('keep left')) return 'FORK_LEFT';
  if (m === 'FORK_RIGHT' || text.includes('keep right')) return 'FORK_RIGHT';
  if (m === 'TURN_SHARP_LEFT' || text.includes('sharp left')) return 'TURN_SHARP_LEFT';
  if (m === 'TURN_SHARP_RIGHT' || text.includes('sharp right')) return 'TURN_SHARP_RIGHT';
  if (m === 'TURN_SLIGHT_LEFT' || text.includes('slight left') || text.includes('bear left')) return 'TURN_SLIGHT_LEFT';
  if (m === 'TURN_SLIGHT_RIGHT' || text.includes('slight right') || text.includes('bear right')) return 'TURN_SLIGHT_RIGHT';
  if (m === 'TURN_LEFT' || /\bturn left\b/.test(text)) return 'TURN_LEFT';
  if (m === 'TURN_RIGHT' || /\bturn right\b/.test(text)) return 'TURN_RIGHT';
  if (m === 'STRAIGHT' || text.includes('continue')) return 'STRAIGHT';

  return 'STRAIGHT';
}

/**
 * Extract clean street / highway name from a Google navigation instruction.
 */
export function extractRoadName(instruction = '') {
  const clean = String(instruction || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!clean) return '';

  const patterns = [
    /(?:onto|on|via)\s+([^,.\n(]+?)(?:\s+toward\b|\s+Pass\b|\s+Destination\b|$)/i,
    /(?:exit\s+\w+\s+toward\s+)([^,.\n(]+)/i,
    /(?:toward\s+)([^,.\n(]+)/i,
  ];

  for (const re of patterns) {
    const match = clean.match(re);
    if (match && match[1]) {
      return match[1].trim().slice(0, 42);
    }
  }
  return clean.slice(0, 42);
}

/**
 * Translate a maneuver + street instruction into FIA/DMD2 rally shorthand and hazard metadata.
 * @param {string} maneuver
 * @param {string} instruction
 * @param {number} partialMeters
 * @param {number|null} explicitSpeedKmh
 */
export function translateToRallyShorthand(
  maneuver,
  instruction = '',
  partialMeters = 0,
  explicitSpeedKmh = null
) {
  const exitNumber = maneuver.startsWith('ROUNDABOUT') ? parseRoundaboutExit(instruction) : null;
  const roadName = extractRoadName(instruction);
  const textLower = String(instruction).toLowerCase();

  let code = 'STR';
  let hazards = [];

  switch (maneuver) {
    case 'DEPART':
      code = 'DSS · START';
      break;
    case 'ARRIVE':
      code = 'ASS · FINISH';
      break;
    case 'TURN_RIGHT':
      code = 'T R';
      break;
    case 'TURN_LEFT':
      code = 'T L';
      break;
    case 'TURN_SLIGHT_RIGHT':
      code = 'BR R';
      break;
    case 'TURN_SLIGHT_LEFT':
      code = 'BR L';
      break;
    case 'TURN_SHARP_RIGHT':
      code = 'HP R';
      hazards.push({ level: 2, label: '!!', title: 'Danger 2 — Sharp Hairpin Right' });
      break;
    case 'TURN_SHARP_LEFT':
      code = 'HP L';
      hazards.push({ level: 2, label: '!!', title: 'Danger 2 — Sharp Hairpin Left' });
      break;
    case 'FORK_LEFT':
    case 'KEEP_LEFT':
      code = 'KPL';
      break;
    case 'FORK_RIGHT':
    case 'KEEP_RIGHT':
      code = 'KPR';
      break;
    case 'RAMP_RIGHT':
      code = 'EXIT R';
      hazards.push({ level: 1, label: '!', title: 'Danger 1 — Off/On Ramp Transition' });
      break;
    case 'RAMP_LEFT':
      code = 'EXIT L';
      hazards.push({ level: 1, label: '!', title: 'Danger 1 — Left Exit Ramp' });
      break;
    case 'MERGE':
    case 'MERGE_LEFT':
    case 'MERGE_RIGHT':
      code = maneuver === 'MERGE_LEFT' ? 'MRG L' : maneuver === 'MERGE_RIGHT' ? 'MRG R' : 'MRG';
      hazards.push({ level: 1, label: '!', title: 'Danger 1 — High-Speed Merge' });
      break;
    case 'UTURN_LEFT':
      code = 'U-T L';
      hazards.push({ level: 2, label: '!!', title: 'Danger 2 — U-Turn Maneuver' });
      break;
    case 'UTURN_RIGHT':
      code = 'U-T R';
      hazards.push({ level: 2, label: '!!', title: 'Danger 2 — U-Turn Maneuver' });
      break;
    case 'ROUNDABOUT_RIGHT':
    case 'ROUNDABOUT_LEFT':
      code = `RBT ${ordinal(exitNumber)} EXIT`;
      hazards.push({ level: 1, label: '!', title: 'Danger 1 — Roundabout Entry' });
      break;
    case 'STRAIGHT':
    default:
      code = 'STR';
      break;
  }

  // Flag very short back-to-back maneuvers (< 150m) with quick-glance alert
  if (partialMeters > 0 && partialMeters < 150 && maneuver !== 'DEPART' && maneuver !== 'ARRIVE') {
    hazards.push({ level: 1, label: 'SHORT', title: 'Rapid consecutive tulip (<150m)' });
  }

  // Determine speed limit (explicit from route metadata or inferred by road class)
  let speedLimitKmh = explicitSpeedKmh;
  if (!speedLimitKmh) {
    if (/\b(i-\d+|us-\d+|ca-\d+|hwy|fwy|freeway|expressway|pkwy)\b/i.test(roadName) || /\b(i-\d+|freeway|highway)\b/.test(textLower)) {
      speedLimitKmh = maneuver.startsWith('RAMP') ? 55 : 105;
    } else if (maneuver.startsWith('ROUNDABOUT')) {
      speedLimitKmh = 35;
    } else if (/\b(blvd|ave|road|rd|expwy)\b/i.test(roadName)) {
      speedLimitKmh = 55;
    } else {
      speedLimitKmh = 40;
    }
  }

  // FIA DZ (Speed Control Zone) badge for slow urban / roundabout / finish zones
  if (speedLimitKmh <= 40 && maneuver !== 'DEPART') {
    hazards.push({ level: 0, label: 'DZ', title: `Speed Zone ${speedLimitKmh} km/h` });
  }

  return {
    code,
    roadName: roadName.toUpperCase(),
    exitNumber,
    speedLimitKmh,
    hazards,
  };
}

/**
 * Helper to extract {lat, lng} from a Google Routes API v2 Location object.
 */
function extractLatLng(loc) {
  if (!loc) return null;
  if (loc.latLng) {
    return { lat: Number(loc.latLng.latitude), lng: Number(loc.latLng.longitude) };
  }
  if (typeof loc.lat === 'number' && typeof loc.lng === 'number') {
    return { lat: loc.lat, lng: loc.lng };
  }
  if (typeof loc.latitude === 'number' && typeof loc.longitude === 'number') {
    return { lat: loc.latitude, lng: loc.longitude };
  }
  return null;
}

/**
 * Parse a Google Routes API v2 `route` object (from `routes[0]`) into a complete Roadbook Commuter model.
 *
 * Roadbook distance semantics (strict FIA rally standard):
 *  - Tulip #1 (DSS Start): Total 0.00 km, Partial 0.00 km at leg start.
 *  - Tulip #k+1 (Maneuver of step[k]): Total = cumulative distance of steps 0..k-1,
 *    Partial = distance of step[k-1], Waypoint = step[k].startLocation,
 *    Outgoing CAP = outgoing bearing of step[k].
 *  - Final Tulip (ASS Finish): Total = full route distance, Partial = last step distance,
 *    Waypoint = leg endLocation, Outgoing CAP = approach bearing.
 *
 * @param {object} routeObj - Google Routes API v2 route object
 * @param {{ originLabel?: string, destinationLabel?: string, routeName?: string }} [meta]
 */
export function parseGoogleRouteToRoadbook(routeObj, meta = {}) {
  const leg = routeObj?.legs?.[0];
  if (!leg || !Array.isArray(leg.steps) || leg.steps.length === 0) {
    throw new Error('Route contains no turn-by-turn steps.');
  }

  const steps = leg.steps;
  const rows = [];
  const fullPolyline = [];

  // Decode each step's polyline (or fall back to [startLocation, endLocation])
  const decodedStepPoints = steps.map((step) => {
    let pts = [];
    if (step.polyline?.encodedPolyline) {
      pts = decodePolyline(step.polyline.encodedPolyline);
    } else if (Array.isArray(step.points) && step.points.length >= 2) {
      pts = step.points.map((p) => ({ lat: p.lat, lng: p.lng }));
    }
    if (pts.length < 2) {
      const s = extractLatLng(step.startLocation);
      const e = extractLatLng(step.endLocation);
      if (s && e) pts = [s, e];
      else if (s) pts = [s];
    }
    return pts;
  });

  // Assemble full contiguous polyline for map fallback & simulator
  for (const pts of decodedStepPoints) {
    for (const pt of pts) {
      const prev = fullPolyline[fullPolyline.length - 1];
      if (!prev || haversineMeters(prev, pt) > 0.5) {
        fullPolyline.push(pt);
      }
    }
  }

  let cumulativeMeters = 0;

  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    const pts = decodedStepPoints[i];
    const startLoc = extractLatLng(step.startLocation) || pts[0];
    const endLoc = extractLatLng(step.endLocation) || pts[pts.length - 1];
    const rawInstr = step.navigationInstruction?.instructions || step.instruction || '';
    const rawManeuver = step.navigationInstruction?.maneuver || step.maneuver || (i === 0 ? 'DEPART' : 'STRAIGHT');

    const partialMeters = i === 0 ? 0 : Number(steps[i - 1].distanceMeters || 0);
    if (i > 0) {
      cumulativeMeters += partialMeters;
    }

    const maneuver = i === 0 ? 'DEPART' : normalizeManeuver(rawManeuver, rawInstr);
    const outCap = computeOutgoingCap(pts, startLoc, endLoc);
    const explicitSpeed = step.speedLimitKmh || null;

    const rally = translateToRallyShorthand(maneuver, rawInstr, partialMeters, explicitSpeed);
    const tulipSvg = generateTulipSvg({ maneuver, exitNumber: rally.exitNumber });

    rows.push({
      index: rows.length,
      boxNumber: rows.length + 1,
      totalMeters: cumulativeMeters,
      partialMeters,
      totalKm: formatKm(cumulativeMeters),
      partialKm: formatKm(partialMeters),
      maneuver,
      outCap,
      outCapFormatted: formatCap(outCap),
      tulipSvg,
      shorthand: rally.code,
      roadName: rally.roadName || (i === 0 ? (meta.originLabel || 'START').toUpperCase() : ''),
      rawInstruction: rawInstr || (i === 0 ? `Depart from ${meta.originLabel || 'Origin'}` : rally.code),
      speedLimitKmh: rally.speedLimitKmh,
      hazards: rally.hazards,
      waypoint: startLoc,
      passed: false,
    });
  }

  // Append final ASS FINISH tulip at the destination
  const lastStep = steps[steps.length - 1];
  const lastPts = decodedStepPoints[steps.length - 1];
  const lastDist = Number(lastStep.distanceMeters || 0);
  cumulativeMeters += lastDist;

  const finishLoc =
    extractLatLng(leg.endLocation) ||
    extractLatLng(lastStep.endLocation) ||
    lastPts[lastPts.length - 1];
  const finishCap = computeIncomingCap(
    lastPts,
    extractLatLng(lastStep.startLocation),
    finishLoc
  );
  const finishRally = translateToRallyShorthand(
    'ARRIVE',
    meta.destinationLabel || 'Destination',
    lastDist,
    30
  );

  rows.push({
    index: rows.length,
    boxNumber: rows.length + 1,
    totalMeters: cumulativeMeters,
    partialMeters: lastDist,
    totalKm: formatKm(cumulativeMeters),
    partialKm: formatKm(lastDist),
    maneuver: 'ARRIVE',
    outCap: finishCap,
    outCapFormatted: formatCap(finishCap),
    tulipSvg: generateTulipSvg({ maneuver: 'ARRIVE' }),
    shorthand: 'ASS · FINISH',
    roadName: (meta.destinationLabel || 'DESTINATION').toUpperCase(),
    rawInstruction: `Arrive at ${meta.destinationLabel || 'Destination'}`,
    speedLimitKmh: 30,
    hazards: [{ level: 0, label: 'ASS', title: 'Arrival Special Stage — Finish Control' }],
    waypoint: finishLoc,
    passed: false,
  });

  // Parse route duration seconds if provided (e.g. "780s")
  let durationSec = 0;
  const durStr = routeObj.duration || leg.duration;
  if (typeof durStr === 'string' && durStr.endsWith('s')) {
    durationSec = parseInt(durStr.slice(0, -1), 10) || 0;
  } else if (typeof durStr === 'number') {
    durationSec = durStr;
  }

  return {
    id: meta.id || `rb-${Date.now()}`,
    name: meta.routeName || `${meta.originLabel || 'Origin'} → ${meta.destinationLabel || 'Destination'}`,
    originLabel: meta.originLabel || 'Current GPS',
    destinationLabel: meta.destinationLabel || 'Destination',
    totalDistanceMeters: cumulativeMeters,
    totalDistanceKm: formatKm(cumulativeMeters),
    durationSeconds: durationSec,
    rows,
    polyline: fullPolyline,
  };
}
