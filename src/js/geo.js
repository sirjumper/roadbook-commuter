/**
 * Geospatial utilities for Roadbook Commuter.
 * Haversine distance, CAP bearings (000°-359°), polyline decoding, and simulation sampling.
 */

const EARTH_RADIUS_M = 6371008.8;
const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

/**
 * Compute great-circle distance in meters between two lat/lng coordinates.
 * @param {{lat: number, lng: number}} a
 * @param {{lat: number, lng: number}} b
 * @returns {number}
 */
export function haversineMeters(a, b) {
  if (!a || !b) return Infinity;
  const dLat = (b.lat - a.lat) * DEG_TO_RAD;
  const dLng = (b.lng - a.lng) * DEG_TO_RAD;
  const lat1 = a.lat * DEG_TO_RAD;
  const lat2 = b.lat * DEG_TO_RAD;

  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h = sinLat * sinLat + Math.cos(lat1) * Math.cos(lat2) * sinLng * sinLng;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Compute forward azimuth / CAP heading (0–359 degrees) from point a to point b.
 * 0° = North, 90° = East, 180° = South, 270° = West.
 * @param {{lat: number, lng: number}} a
 * @param {{lat: number, lng: number}} b
 * @returns {number} Integer degrees in [0, 359]
 */
export function bearingDeg(a, b) {
  if (!a || !b) return 0;
  const lat1 = a.lat * DEG_TO_RAD;
  const lat2 = b.lat * DEG_TO_RAD;
  const dLng = (b.lng - a.lng) * DEG_TO_RAD;

  const y = Math.sin(dLng) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);

  const raw = (Math.atan2(y, x) * RAD_TO_DEG + 360) % 360;
  return Math.round(raw) % 360;
}

/**
 * Compute shortest signed angular delta (-180..+180) from heading a to heading b.
 * Positive = clockwise (right turn), Negative = counter-clockwise (left turn).
 */
export function angleDeltaDeg(fromDeg, toDeg) {
  let delta = ((toDeg - fromDeg + 540) % 360) - 180;
  if (delta === -180) delta = 180;
  return delta;
}

/**
 * Format bearing as 3-digit rally CAP heading (e.g. "008°", "284°").
 * @param {number|null|undefined} deg
 * @returns {string}
 */
export function formatCap(deg) {
  if (deg === null || deg === undefined || Number.isNaN(deg)) return '---°';
  const normalized = ((Math.round(deg) % 360) + 360) % 360;
  return `${String(normalized).padStart(3, '0')}°`;
}

export const METERS_PER_MILE = 1609.344;
export const KMH_TO_MPH = 0.621371;

/**
 * Format meters as kilometers with 2 decimal places (e.g. "12.45").
 * @param {number} meters
 * @returns {string}
 */
export function formatKm(meters) {
  const km = Math.max(0, Number(meters || 0)) / 1000;
  return km.toFixed(2);
}

/**
 * Format meters as either km or miles with 2 decimal places.
 * @param {number} meters
 * @param {'km'|'mi'} [units='km']
 * @returns {string}
 */
export function formatDistance(meters, units = 'km') {
  const divisor = units === 'mi' ? METERS_PER_MILE : 1000;
  return (Math.max(0, Number(meters || 0)) / divisor).toFixed(2);
}

/**
 * Convert a speed in km/h to integer km/h or mph.
 * @param {number} kmh
 * @param {'km'|'mi'} [units='km']
 * @returns {number}
 */
export function convertSpeed(kmh, units = 'km') {
  const v = Math.max(0, Number(kmh || 0));
  return units === 'mi' ? Math.round(v * KMH_TO_MPH) : Math.round(v);
}

/**
 * Convert a roadbook speed limit (km/h) to clean metric or nearest-5 US mph sign value.
 * @param {number|null|undefined} kmh
 * @param {'km'|'mi'} [units='km']
 * @returns {number|null}
 */
export function formatSpeedLimit(kmh, units = 'km') {
  if (!kmh) return null;
  if (units !== 'mi') return Math.round(kmh);
  return Math.max(15, Math.round((kmh * KMH_TO_MPH) / 5) * 5);
}

/**
 * Format short waypoint countdown distance ("289m" / "1.42km" or "948ft" / "0.45mi").
 * @param {number} meters
 * @param {'km'|'mi'} [units='km']
 * @returns {string}
 */
export function formatShortDistance(meters, units = 'km') {
  const m = Math.max(0, Number(meters || 0));
  if (units === 'mi') {
    if (m >= 322) return `${(m / METERS_PER_MILE).toFixed(2)}mi`;
    return `${Math.round(m * 3.28084)}ft`;
  }
  if (m >= 1000) return `${(m / 1000).toFixed(2)}km`;
  return `${Math.round(m)}m`;
}

/**
 * Decode a Google Encoded Polyline string into an array of {lat, lng} points.
 * Supports standard 1e5 precision (Google Maps / Routes API default).
 * @param {string} encoded
 * @param {number} [precision=5]
 * @returns {Array<{lat: number, lng: number}>}
 */
export function decodePolyline(encoded, precision = 5) {
  if (!encoded || typeof encoded !== 'string') return [];
  const factor = Math.pow(10, precision);
  const points = [];
  let index = 0;
  let lat = 0;
  let lng = 0;

  while (index < encoded.length) {
    let shift = 0;
    let result = 0;
    let byte;
    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20 && index < encoded.length);
    const dLat = result & 1 ? ~(result >> 1) : result >> 1;
    lat += dLat;

    shift = 0;
    result = 0;
    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20 && index < encoded.length);
    const dLng = result & 1 ? ~(result >> 1) : result >> 1;
    lng += dLng;

    points.push({ lat: lat / factor, lng: lng / factor });
  }
  return points;
}

/**
 * Encode an array of {lat, lng} points into a Google Encoded Polyline string.
 * @param {Array<{lat: number, lng: number}>} points
 * @param {number} [precision=5]
 * @returns {string}
 */
export function encodePolyline(points, precision = 5) {
  const factor = Math.pow(10, precision);
  let output = '';
  let prevLat = 0;
  let prevLng = 0;

  const encodeValue = (val) => {
    let v = val < 0 ? ~(val << 1) : val << 1;
    let chunk = '';
    while (v >= 0x20) {
      chunk += String.fromCharCode((0x20 | (v & 0x1f)) + 63);
      v >>= 5;
    }
    chunk += String.fromCharCode(v + 63);
    return chunk;
  };

  for (const pt of points) {
    const lat = Math.round(pt.lat * factor);
    const lng = Math.round(pt.lng * factor);
    output += encodeValue(lat - prevLat) + encodeValue(lng - prevLng);
    prevLat = lat;
    prevLng = lng;
  }
  return output;
}

/**
 * Compute outgoing exit CAP heading for a route step.
 * Looks ~35 meters down the step's outgoing polyline to stabilize against intersection curve jitter.
 * @param {Array<{lat: number, lng: number}>} stepPoints
 * @param {{lat: number, lng: number}} [fallbackStart]
 * @param {{lat: number, lng: number}} [fallbackEnd]
 * @returns {number}
 */
export function computeOutgoingCap(stepPoints, fallbackStart, fallbackEnd) {
  if (stepPoints && stepPoints.length >= 2) {
    const start = stepPoints[0];
    let accum = 0;
    for (let i = 1; i < stepPoints.length; i++) {
      accum += haversineMeters(stepPoints[i - 1], stepPoints[i]);
      if (accum >= 35 || i === stepPoints.length - 1) {
        if (haversineMeters(start, stepPoints[i]) > 2) {
          return bearingDeg(start, stepPoints[i]);
        }
      }
    }
    return bearingDeg(stepPoints[0], stepPoints[stepPoints.length - 1]);
  }
  if (fallbackStart && fallbackEnd) {
    return bearingDeg(fallbackStart, fallbackEnd);
  }
  return 0;
}

/**
 * Compute approach heading coming INTO the end of a step.
 */
export function computeIncomingCap(stepPoints, fallbackStart, fallbackEnd) {
  if (stepPoints && stepPoints.length >= 2) {
    const end = stepPoints[stepPoints.length - 1];
    let accum = 0;
    for (let i = stepPoints.length - 2; i >= 0; i--) {
      accum += haversineMeters(stepPoints[i], stepPoints[i + 1]);
      if (accum >= 35 || i === 0) {
        if (haversineMeters(stepPoints[i], end) > 2) {
          return bearingDeg(stepPoints[i], end);
        }
      }
    }
    return bearingDeg(stepPoints[0], end);
  }
  if (fallbackStart && fallbackEnd) {
    return bearingDeg(fallbackStart, fallbackEnd);
  }
  return 0;
}

/**
 * Total length in meters of a polyline point array.
 * @param {Array<{lat: number, lng: number}>} points
 * @returns {number}
 */
export function polylineLengthMeters(points) {
  if (!points || points.length < 2) return 0;
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    total += haversineMeters(points[i - 1], points[i]);
  }
  return total;
}

/**
 * Sample an interpolated {lat, lng, heading} at a given distance (meters) along a polyline.
 * @param {Array<{lat: number, lng: number}>} points
 * @param {number} targetMeters
 * @returns {{lat: number, lng: number, heading: number, done: boolean}}
 */
export function sampleAlongPolyline(points, targetMeters) {
  if (!points || points.length === 0) {
    return { lat: 0, lng: 0, heading: 0, done: true };
  }
  if (points.length === 1 || targetMeters <= 0) {
    const heading = points.length > 1 ? bearingDeg(points[0], points[1]) : 0;
    return { lat: points[0].lat, lng: points[0].lng, heading, done: false };
  }

  let accum = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const segLen = haversineMeters(a, b);
    if (accum + segLen >= targetMeters && segLen > 0) {
      const t = (targetMeters - accum) / segLen;
      return {
        lat: a.lat + (b.lat - a.lat) * t,
        lng: a.lng + (b.lng - a.lng) * t,
        heading: bearingDeg(a, b),
        done: false,
      };
    }
    accum += segLen;
  }

  const last = points[points.length - 1];
  const prev = points[points.length - 2];
  return { lat: last.lat, lng: last.lng, heading: bearingDeg(prev, last), done: true };
}

/**
 * Shortest distance in meters from point `p` to line segment `a`–`b`
 * using a local equirectangular tangent-plane projection (sub-meter accuracy for road segments).
 * @param {{lat: number, lng: number}} p
 * @param {{lat: number, lng: number}} a
 * @param {{lat: number, lng: number}} b
 * @returns {number}
 */
export function pointToSegmentMeters(p, a, b) {
  if (!p || !a || !b) return Infinity;
  const refLatRad = ((a.lat + b.lat) * 0.5) * DEG_TO_RAD;
  const mPerDegLat = 111132.954;
  const mPerDegLng = 111132.954 * Math.cos(refLatRad);

  const ax = 0;
  const ay = 0;
  const bx = (b.lng - a.lng) * mPerDegLng;
  const by = (b.lat - a.lat) * mPerDegLat;
  const px = (p.lng - a.lng) * mPerDegLng;
  const py = (p.lat - a.lat) * mPerDegLat;

  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-6) {
    return Math.hypot(px, py);
  }
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  const projX = ax + t * dx;
  const projY = ay + t * dy;
  return Math.hypot(px - projX, py - projY);
}

/**
 * Shortest distance in meters from point `p` to any segment along a polyline.
 * @param {{lat: number, lng: number}} p
 * @param {Array<{lat: number, lng: number}>} points
 * @returns {number}
 */
export function distanceToPolylineMeters(p, points) {
  if (!p || !points || points.length === 0) return Infinity;
  if (points.length === 1) return haversineMeters(p, points[0]);
  let best = Infinity;
  for (let i = 1; i < points.length; i++) {
    const d = pointToSegmentMeters(p, points[i - 1], points[i]);
    if (d < best) {
      best = d;
      if (best < 1) return best;
    }
  }
  return best;
}

