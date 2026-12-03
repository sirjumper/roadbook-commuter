/**
 * Google Maps Platform integration:
 *  - Dynamic Google Maps JS API loader (Places Autocomplete + optional Map view)
 *  - Google Routes API v2 (directions/v2:computeRoutes) turn-by-turn fetcher
 */

const STORAGE_KEY = 'roadbook_commuter_gmaps_api_key';
let mapsLoaderPromise = null;

export function getSavedApiKey() {
  try {
    return localStorage.getItem(STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

export function saveApiKey(key) {
  try {
    const trimmed = String(key || '').trim();
    if (trimmed) localStorage.setItem(STORAGE_KEY, trimmed);
    else localStorage.removeItem(STORAGE_KEY);
    return trimmed;
  } catch {
    return '';
  }
}

/**
 * Dynamically load Google Maps JS API with Places library if an API key is configured.
 * @param {string} apiKey
 * @returns {Promise<typeof google.maps>}
 */
export function loadGoogleMapsJs(apiKey) {
  if (!apiKey) {
    return Promise.reject(new Error('No Google Maps API key configured.'));
  }
  if (window.google?.maps?.places) {
    return Promise.resolve(window.google.maps);
  }
  if (mapsLoaderPromise) return mapsLoaderPromise;

  mapsLoaderPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(apiKey)}&libraries=places&v=weekly`;
    script.async = true;
    script.defer = true;
    script.onload = () => {
      if (window.google?.maps?.places) {
        resolve(window.google.maps);
      } else {
        mapsLoaderPromise = null;
        reject(new Error('Google Maps Places library failed to initialize.'));
      }
    };
    script.onerror = () => {
      mapsLoaderPromise = null;
      reject(new Error('Failed to load Google Maps JS API. Check your API key & network.'));
    };
    document.head.appendChild(script);
  });

  return mapsLoaderPromise;
}

/**
 * Attach Google Places Autocomplete to an HTML input element.
 * Calls `onPlaceSelected({ label, placeId, latLng })` when user selects a suggestion.
 */
export async function attachPlacesAutocomplete(inputEl, apiKey, onPlaceSelected) {
  const gmaps = await loadGoogleMapsJs(apiKey);
  const autocomplete = new gmaps.places.Autocomplete(inputEl, {
    fields: ['formatted_address', 'name', 'geometry', 'place_id'],
  });

  autocomplete.addListener('place_changed', () => {
    const place = autocomplete.getPlace();
    if (!place) return;
    const lat = place.geometry?.location?.lat?.();
    const lng = place.geometry?.location?.lng?.();
    onPlaceSelected({
      label: place.name || place.formatted_address || inputEl.value,
      address: place.formatted_address || place.name || inputEl.value,
      placeId: place.place_id || null,
      latLng: typeof lat === 'number' && typeof lng === 'number' ? { lat, lng } : null,
    });
  });

  return autocomplete;
}

/**
 * Build a Google Routes API v2 Waypoint object from coordinates, placeId, or address string.
 */
function buildWaypoint(input) {
  if (!input) throw new Error('Missing origin or destination waypoint.');
  if (input.latLng && typeof input.latLng.lat === 'number' && typeof input.latLng.lng === 'number') {
    return {
      location: {
        latLng: {
          latitude: input.latLng.lat,
          longitude: input.latLng.lng,
        },
      },
    };
  }
  if (input.placeId) {
    return { placeId: input.placeId };
  }
  if (typeof input.address === 'string' && input.address.trim()) {
    return { address: input.address.trim() };
  }
  if (typeof input === 'string' && input.trim()) {
    return { address: input.trim() };
  }
  throw new Error('Invalid waypoint format.');
}

/**
 * Fetch turn-by-turn driving directions from the Google Routes API v2 (`computeRoutes`).
 * @param {{ origin: object|string, destination: object|string, apiKey: string }} params
 * @returns {Promise<object>} First route object from `data.routes[0]`
 */
export async function fetchGoogleRoute({ origin, destination, apiKey }) {
  if (!apiKey) {
    throw new Error('Google Maps API key is required to fetch live routes.');
  }

  const endpoint = 'https://routes.googleapis.com/directions/v2:computeRoutes';
  const fieldMask = [
    'routes.distanceMeters',
    'routes.duration',
    'routes.polyline.encodedPolyline',
    'routes.legs.distanceMeters',
    'routes.legs.duration',
    'routes.legs.startLocation',
    'routes.legs.endLocation',
    'routes.legs.steps.distanceMeters',
    'routes.legs.steps.staticDuration',
    'routes.legs.steps.polyline.encodedPolyline',
    'routes.legs.steps.startLocation',
    'routes.legs.steps.endLocation',
    'routes.legs.steps.navigationInstruction',
    'routes.legs.steps.travelAdvisory',
  ].join(',');

  const body = {
    origin: buildWaypoint(origin),
    destination: buildWaypoint(destination),
    travelMode: 'DRIVE',
    routingPreference: 'TRAFFIC_AWARE',
    computeAlternativeRoutes: false,
    languageCode: 'en-US',
    units: 'METRIC',
  };

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': apiKey,
      'X-Goog-FieldMask': fieldMask,
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    let errDetail = `HTTP ${res.status}`;
    try {
      const errJson = await res.json();
      errDetail = errJson?.error?.message || errDetail;
    } catch {
      // ignore json parse failure
    }
    throw new Error(`Google Routes API error: ${errDetail}`);
  }

  const data = await res.json();
  if (!data?.routes?.length) {
    throw new Error('No driving route returned for those locations.');
  }
  return data.routes[0];
}
