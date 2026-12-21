/**
 * Free, zero-API-key live routing and address autocomplete powered by OpenStreetMap:
 *  - Photon (Komoot) + Nominatim fallback for address autocomplete & geocoding
 *  - OSRM (Open Source Routing Machine) for turn-by-turn driving steps & polylines
 *
 * Converts OSRM responses directly into the Google Routes API v2 schema expected by
 * `parseGoogleRouteToRoadbook`, so every tulip, CAP heading, and shorthand rule works identically.
 */

const PHOTON_URL = 'https://photon.komoot.io/api/';
const NOMINATIM_URL = 'https://nominatim.openstreetmap.org/search';
const OSRM_URL = 'https://router.project-osrm.org/route/v1/driving';

function ordinal(n) {
  const num = Number(n) || 1;
  const map = { 1: '1st', 2: '2nd', 3: '3rd', 4: '4th', 5: '5th' };
  return map[num] || `${num}th`;
}

function formatPhotonFeature(feature) {
  const props = feature?.properties || {};
  const coords = feature?.geometry?.coordinates || [];
  if (coords.length < 2) return null;

  const streetPart = [props.housenumber, props.street].filter(Boolean).join(' ');
  const primary = props.name || streetPart || props.city || props.county || 'Location';
  const subParts = [];
  if (streetPart && streetPart !== primary) subParts.push(streetPart);
  if (props.city && props.city !== primary) subParts.push(props.city);
  if (props.state) subParts.push(props.state);
  if (props.country && props.country !== 'United States') subParts.push(props.country);

  const subtitle = subParts.join(', ');
  const label = subtitle ? `${primary}, ${subtitle}` : primary;

  return {
    label,
    primary,
    subtitle,
    latLng: { lat: Number(coords[1]), lng: Number(coords[0]) },
  };
}

/**
 * Search for matching places/addresses via Photon (with Nominatim fallback).
 * @param {string} query
 * @param {{ lat: number, lng: number }|null} [biasLatLng]
 * @returns {Promise<Array<{ label: string, primary: string, subtitle: string, latLng: { lat: number, lng: number } }>>}
 */
export async function searchOsmPlaces(query, biasLatLng = null) {
  const trimmed = String(query || '').trim();
  if (trimmed.length < 2) return [];

  try {
    const params = new URLSearchParams({ q: trimmed, limit: '5', lang: 'en' });
    if (biasLatLng && typeof biasLatLng.lat === 'number' && typeof biasLatLng.lng === 'number') {
      params.set('lat', biasLatLng.lat.toFixed(5));
      params.set('lon', biasLatLng.lng.toFixed(5));
    }
    const res = await fetch(`${PHOTON_URL}?${params.toString()}`);
    if (res.ok) {
      const data = await res.json();
      const features = Array.isArray(data?.features) ? data.features : [];
      const results = features.map(formatPhotonFeature).filter(Boolean);
      if (results.length > 0) return results;
    }
  } catch {
    // Fall through to Nominatim
  }

  // Fallback to Nominatim
  try {
    const params = new URLSearchParams({
      q: trimmed,
      format: 'json',
      addressdetails: '1',
      limit: '5',
    });
    const res = await fetch(`${NOMINATIM_URL}?${params.toString()}`, {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return [];
    const items = await res.json();
    if (!Array.isArray(items)) return [];
    return items.map((item) => {
      const parts = String(item.display_name || '').split(',').map((s) => s.trim());
      const primary = parts[0] || trimmed;
      const subtitle = parts.slice(1, 4).join(', ');
      return {
        label: subtitle ? `${primary}, ${subtitle}` : primary,
        primary,
        subtitle,
        latLng: { lat: Number(item.lat), lng: Number(item.lon) },
      };
    });
  } catch {
    return [];
  }
}

/**
 * Resolve a free-form address string (or "lat, lng" coordinate pair) into { lat, lng, label }.
 */
export async function geocodeOsmAddress(query, biasLatLng = null) {
  const trimmed = String(query || '').trim();
  if (!trimmed) throw new Error('Please enter an address.');

  // Support direct "lat, lng" input
  const coordMatch = trimmed.match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/);
  if (coordMatch) {
    const lat = Number(coordMatch[1]);
    const lng = Number(coordMatch[2]);
    if (lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
      return { latLng: { lat, lng }, label: `${lat.toFixed(4)}, ${lng.toFixed(4)}` };
    }
  }

  const results = await searchOsmPlaces(trimmed, biasLatLng);
  if (!results.length) {
    throw new Error(`Could not locate "${trimmed}". Try adding a city or street name.`);
  }
  return results[0];
}

/**
 * Map an OSRM step maneuver `{ type, modifier, exit }` to our canonical Google Routes API maneuver enum.
 */
export function mapOsrmManeuver(maneuver = {}) {
  const type = String(maneuver.type || '').toLowerCase();
  const mod = String(maneuver.modifier || '').toLowerCase();

  if (type === 'depart') return 'DEPART';
  if (type === 'arrive') return 'ARRIVE';
  if (type === 'roundabout' || type === 'rotary' || type === 'roundabout turn') {
    return 'ROUNDABOUT_RIGHT';
  }
  if (type === 'off ramp') {
    return mod.includes('left') ? 'RAMP_LEFT' : 'RAMP_RIGHT';
  }
  if (type === 'on ramp') {
    if (mod.includes('left')) return 'RAMP_LEFT';
    return 'RAMP_RIGHT';
  }
  if (type === 'merge') {
    if (mod.includes('left')) return 'MERGE_LEFT';
    if (mod.includes('right')) return 'MERGE_RIGHT';
    return 'MERGE';
  }
  if (type === 'fork') {
    return mod.includes('left') ? 'FORK_LEFT' : 'FORK_RIGHT';
  }

  // Standard turns, end-of-road, continue, new name
  if (mod === 'uturn') return 'UTURN_LEFT';
  if (mod === 'sharp left') return 'TURN_SHARP_LEFT';
  if (mod === 'sharp right') return 'TURN_SHARP_RIGHT';
  if (mod === 'left') return 'TURN_LEFT';
  if (mod === 'right') return 'TURN_RIGHT';
  if (mod === 'slight left') return 'TURN_SLIGHT_LEFT';
  if (mod === 'slight right') return 'TURN_SLIGHT_RIGHT';
  return 'STRAIGHT';
}

/**
 * Build a clear natural-language instruction string from an OSRM step so the rally parser
 * extracts street names, highway refs, destinations, and roundabout exit numbers cleanly.
 */
function buildOsrmInstruction(step, canonicalManeuver) {
  const road = [step.ref, step.name].filter(Boolean).join(' / ') || step.name || step.ref || '';
  const dest = step.destinations ? ` toward ${step.destinations}` : '';
  const onto = road ? ` onto ${road}` : '';

  switch (canonicalManeuver) {
    case 'DEPART':
      return road ? `Head out on ${road}${dest}` : 'Depart from start';
    case 'ROUNDABOUT_RIGHT': {
      const exitOrd = ordinal(step.maneuver?.exit || 2);
      return `At the roundabout, take the ${exitOrd} exit${onto}${dest}`;
    }
    case 'TURN_RIGHT':
      return `Turn right${onto}${dest}`;
    case 'TURN_LEFT':
      return `Turn left${onto}${dest}`;
    case 'TURN_SLIGHT_RIGHT':
      return `Slight right${onto}${dest}`;
    case 'TURN_SLIGHT_LEFT':
      return `Slight left${onto}${dest}`;
    case 'TURN_SHARP_RIGHT':
      return `Sharp right${onto}${dest}`;
    case 'TURN_SHARP_LEFT':
      return `Sharp left${onto}${dest}`;
    case 'FORK_LEFT':
      return `Keep left at the fork${onto}${dest}`;
    case 'FORK_RIGHT':
      return `Keep right at the fork${onto}${dest}`;
    case 'RAMP_RIGHT':
      return `Take exit ramp right${onto}${dest}`;
    case 'RAMP_LEFT':
      return `Take exit ramp left${onto}${dest}`;
    case 'MERGE':
    case 'MERGE_LEFT':
    case 'MERGE_RIGHT':
      return `Merge${onto}${dest}`;
    case 'UTURN_LEFT':
    case 'UTURN_RIGHT':
      return `Make a U-turn${onto}`;
    case 'STRAIGHT':
    default:
      return road ? `Continue straight on ${road}${dest}` : 'Continue straight';
  }
}

/**
 * Convert an OSRM route object (`data.routes[0]`) into the exact Google Routes API v2 route schema
 * expected by `parseGoogleRouteToRoadbook`.
 */
export function convertOsrmRouteToGoogleSchema(osrmRoute) {
  const leg = osrmRoute?.legs?.[0];
  if (!leg || !Array.isArray(leg.steps) || leg.steps.length === 0) {
    throw new Error('OSRM returned a route with no turn-by-turn steps.');
  }

  const rawSteps = leg.steps;
  const convertedSteps = [];
  let finishLatLng = null;

  for (let i = 0; i < rawSteps.length; i++) {
    const s = rawSteps[i];
    const mType = String(s.maneuver?.type || '').toLowerCase();
    const loc = s.maneuver?.location; // [lng, lat]
    const startPt = loc && loc.length >= 2 ? { lat: Number(loc[1]), lng: Number(loc[0]) } : null;

    // OSRM appends a zero-distance 'arrive' step at the destination.
    // Capture its location as leg.endLocation so parseGoogleRouteToRoadbook generates a single ASS FINISH box.
    if (mType === 'arrive') {
      if (startPt) finishLatLng = startPt;
      continue;
    }

    // OSRM emits an extra 'exit roundabout' step right after 'roundabout' — merge its distance into previous step
    // so the roadbook doesn't show duplicate tulips for the same roundabout.
    if ((mType === 'exit roundabout' || mType === 'exit rotary') && convertedSteps.length > 0) {
      convertedSteps[convertedSteps.length - 1].distanceMeters += Math.round(Number(s.distance || 0));
      continue;
    }

    // Skip silent 'notification' steps with negligible distance
    if (mType === 'notification' && Number(s.distance || 0) < 15 && convertedSteps.length > 0) {
      convertedSteps[convertedSteps.length - 1].distanceMeters += Math.round(Number(s.distance || 0));
      continue;
    }

    const nextLoc = rawSteps[i + 1]?.maneuver?.location;
    const endPt =
      nextLoc && nextLoc.length >= 2
        ? { lat: Number(nextLoc[1]), lng: Number(nextLoc[0]) }
        : startPt;

    const canonical = convertedSteps.length === 0 ? 'DEPART' : mapOsrmManeuver(s.maneuver);
    const instructions = buildOsrmInstruction(s, canonical);

    convertedSteps.push({
      distanceMeters: Math.round(Number(s.distance || 0)),
      staticDuration: `${Math.round(Number(s.duration || 0))}s`,
      startLocation: startPt
        ? { latLng: { latitude: startPt.lat, longitude: startPt.lng } }
        : undefined,
      endLocation: endPt
        ? { latLng: { latitude: endPt.lat, longitude: endPt.lng } }
        : undefined,
      polyline: s.geometry ? { encodedPolyline: s.geometry } : undefined,
      navigationInstruction: {
        maneuver: canonical,
        instructions,
      },
    });
  }

  if (convertedSteps.length === 0) {
    throw new Error('Could not parse any driving steps from the route.');
  }

  const firstStart = convertedSteps[0].startLocation;
  const lastEnd = finishLatLng
    ? { latLng: { latitude: finishLatLng.lat, longitude: finishLatLng.lng } }
    : convertedSteps[convertedSteps.length - 1].endLocation;

  const totalMeters = Math.round(Number(osrmRoute.distance || leg.distance || 0));
  const durationSec = Math.round(Number(osrmRoute.duration || leg.duration || 0));

  return {
    distanceMeters: totalMeters,
    duration: `${durationSec}s`,
    polyline: osrmRoute.geometry ? { encodedPolyline: osrmRoute.geometry } : undefined,
    legs: [
      {
        distanceMeters: totalMeters,
        duration: `${durationSec}s`,
        startLocation: firstStart,
        endLocation: lastEnd,
        steps: convertedSteps,
      },
    ],
  };
}

/**
 * Fetch live turn-by-turn driving directions using the free public OSRM server.
 * When `heading` (0-359°) is supplied during live off-route recalculation, biases the
 * starting road segment forward along the vehicle's current direction of travel.
 * @param {{ origin: { lat: number, lng: number }, destination: { lat: number, lng: number }, heading?: number|null }} params
 */
export async function fetchOsmRoute({ origin, destination, heading = null }) {
  if (!origin || !destination) {
    throw new Error('Both origin and destination coordinates are required.');
  }

  const coords = `${origin.lng},${origin.lat};${destination.lng},${destination.lat}`;
  const baseUrl = `${OSRM_URL}/${coords}?steps=true&geometries=polyline&overview=full&annotations=false`;

  const hasHeading = typeof heading === 'number' && !Number.isNaN(heading);
  const bearingParam = hasHeading
    ? `&bearings=${((Math.round(heading) % 360) + 360) % 360},65;`
    : '';

  let res = await fetch(`${baseUrl}${bearingParam}`);
  let data = res.ok ? await res.json() : null;

  // If heading-constrained routing fails (e.g., dead-end or one-way), retry unconstrained cleanly
  if (hasHeading && (!res.ok || data?.code !== 'Ok' || !data?.routes?.length)) {
    res = await fetch(baseUrl);
    data = res.ok ? await res.json() : null;
  }

  if (!res.ok) {
    throw new Error(`Free routing service returned HTTP ${res.status}. Please try again.`);
  }
  if (data?.code !== 'Ok' || !data?.routes?.length) {
    throw new Error(data?.message || 'No driving route found between those locations.');
  }

  return convertOsrmRouteToGoogleSchema(data.routes[0]);
}
