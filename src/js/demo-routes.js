/**
 * Realistic San Jose, CA commute routes formatted identically to Google Routes API v2 responses.
 * Enables immediate zero-config testing of the Roadbook Parser, SVG Tulips, 40m Auto-Advance,
 * and Live Rally Cockpit Simulator — even before adding a Google Maps API key.
 */

import { polylineLengthMeters } from './geo.js';

function buildStep(points, maneuver, instructions, speedLimitKmh = null) {
  const distanceMeters = Math.round(polylineLengthMeters(points));
  return {
    distanceMeters,
    startLocation: { latLng: { latitude: points[0].lat, longitude: points[0].lng } },
    endLocation: {
      latLng: {
        latitude: points[points.length - 1].lat,
        longitude: points[points.length - 1].lng,
      },
    },
    points,
    speedLimitKmh,
    navigationInstruction: {
      maneuver,
      instructions,
    },
  };
}

/**
 * Route 1: Santana Row → Downtown San Jose (Diridon / City Hall)
 * Exercises: Depart, T R, KPR ramp, Merge, Exit R, Roundabout 2nd Exit, T L, T R, BR L, T R, Finish.
 */
function createSantanaRowToDowntown() {
  const steps = [
    buildStep(
      [
        { lat: 37.3209, lng: -121.9478 },
        { lat: 37.3222, lng: -121.9478 },
        { lat: 37.3235, lng: -121.9478 },
      ],
      'DEPART',
      'Head north on Olin Ave toward Stevens Creek Blvd',
      35
    ),
    buildStep(
      [
        { lat: 37.3235, lng: -121.9478 },
        { lat: 37.3235, lng: -121.9425 },
        { lat: 37.3235, lng: -121.9362 },
        { lat: 37.3235, lng: -121.9316 },
      ],
      'TURN_RIGHT',
      'Turn right onto Stevens Creek Blvd',
      55
    ),
    buildStep(
      [
        { lat: 37.3235, lng: -121.9316 },
        { lat: 37.3248, lng: -121.9295 },
        { lat: 37.3257, lng: -121.9278 },
      ],
      'FORK_RIGHT',
      'Keep right at the fork onto I-280 E ramp toward Downtown San Jose',
      55
    ),
    buildStep(
      [
        { lat: 37.3257, lng: -121.9278 },
        { lat: 37.3258, lng: -121.9195 },
        { lat: 37.3254, lng: -121.9110 },
        { lat: 37.3245, lng: -121.9032 },
        { lat: 37.3239, lng: -121.8965 },
      ],
      'MERGE',
      'Merge onto I-280 E',
      105
    ),
    buildStep(
      [
        { lat: 37.3239, lng: -121.8965 },
        { lat: 37.3252, lng: -121.8942 },
        { lat: 37.3278, lng: -121.8935 },
      ],
      'RAMP_RIGHT',
      'Take exit 3B onto CA-87 N toward Downtown',
      65
    ),
    buildStep(
      [
        { lat: 37.3278, lng: -121.8935 },
        { lat: 37.3304, lng: -121.8940 },
        { lat: 37.3324, lng: -121.8945 },
      ],
      'ROUNDABOUT_RIGHT',
      'At the roundabout, take the 2nd exit onto Delmas Ave',
      35
    ),
    buildStep(
      [
        { lat: 37.3324, lng: -121.8945 },
        { lat: 37.3321, lng: -121.8910 },
        { lat: 37.3318, lng: -121.8886 },
      ],
      'TURN_RIGHT',
      'Turn right onto W San Carlos St',
      45
    ),
    buildStep(
      [
        { lat: 37.3318, lng: -121.8886 },
        { lat: 37.3342, lng: -121.8899 },
        { lat: 37.3364, lng: -121.8911 },
      ],
      'TURN_LEFT',
      'Turn left onto S Market St',
      40
    ),
    buildStep(
      [
        { lat: 37.3364, lng: -121.8911 },
        { lat: 37.3372, lng: -121.8885 },
        { lat: 37.3379, lng: -121.8861 },
      ],
      'TURN_SLIGHT_RIGHT',
      'Slight right onto E Santa Clara St',
      40
    ),
    buildStep(
      [
        { lat: 37.3379, lng: -121.8861 },
        { lat: 37.3366, lng: -121.8853 },
      ],
      'TURN_RIGHT',
      'Turn right onto S 4th St toward City Hall',
      35
    ),
  ];

  const totalDist = steps.reduce((acc, s) => acc + s.distanceMeters, 0);
  return {
    id: 'sj-santana-downtown',
    name: 'San Jose Commute · Santana Row → Downtown',
    subtitle: 'Santana Row (Olin Ave) → S 4th St / City Hall',
    originLabel: 'Santana Row, San Jose',
    destinationLabel: 'San Jose City Hall',
    route: {
      distanceMeters: totalDist,
      duration: '840s',
      legs: [
        {
          distanceMeters: totalDist,
          duration: '840s',
          startLocation: steps[0].startLocation,
          endLocation: steps[steps.length - 1].endLocation,
          steps,
        },
      ],
    },
  };
}

/**
 * Route 2: Cupertino (Apple Park) → Willow Glen / Campbell Technical Stage
 * Exercises: KPL, HP R (Hairpin), RBT 3rd Exit, U-T L, RAMP L, high-speed transitions.
 */
function createCupertinoTechnicalStage() {
  const steps = [
    buildStep(
      [
        { lat: 37.3346, lng: -122.0090 },
        { lat: 37.3312, lng: -122.0090 },
        { lat: 37.3268, lng: -122.0090 },
      ],
      'DEPART',
      'Head south on N Tantau Ave toward Homestead Rd',
      45
    ),
    buildStep(
      [
        { lat: 37.3268, lng: -122.0090 },
        { lat: 37.3268, lng: -122.0030 },
        { lat: 37.3268, lng: -121.9965 },
      ],
      'TURN_LEFT',
      'Turn left onto Stevens Creek Blvd',
      55
    ),
    buildStep(
      [
        { lat: 37.3268, lng: -121.9965 },
        { lat: 37.3248, lng: -121.9952 },
        { lat: 37.3220, lng: -121.9935 },
      ],
      'TURN_SHARP_RIGHT',
      'Sharp right onto Lawrence Expy S ramp',
      50
    ),
    buildStep(
      [
        { lat: 37.3220, lng: -121.9935 },
        { lat: 37.3145, lng: -121.9935 },
        { lat: 37.3065, lng: -121.9935 },
      ],
      'MERGE',
      'Merge onto Lawrence Expy S',
      80
    ),
    buildStep(
      [
        { lat: 37.3065, lng: -121.9935 },
        { lat: 37.3038, lng: -121.9918 },
        { lat: 37.3012, lng: -121.9885 },
      ],
      'FORK_LEFT',
      'Keep left onto Saratoga Ave toward Campbell',
      65
    ),
    buildStep(
      [
        { lat: 37.3012, lng: -121.9885 },
        { lat: 37.2950, lng: -121.9790 },
        { lat: 37.2895, lng: -121.9702 },
      ],
      'STRAIGHT',
      'Continue straight on Saratoga Ave',
      65
    ),
    buildStep(
      [
        { lat: 37.2895, lng: -121.9702 },
        { lat: 37.2895, lng: -121.9640 },
        { lat: 37.2895, lng: -121.9570 },
      ],
      'ROUNDABOUT_RIGHT',
      'At the roundabout, take the 3rd exit onto W Campbell Ave',
      35
    ),
    buildStep(
      [
        { lat: 37.2895, lng: -121.9570 },
        { lat: 37.2872, lng: -121.9502 },
        { lat: 37.2872, lng: -121.9445 },
      ],
      'TURN_SLIGHT_LEFT',
      'Bear left onto E Campbell Ave',
      45
    ),
    buildStep(
      [
        { lat: 37.2872, lng: -121.9445 },
        { lat: 37.2892, lng: -121.9445 },
        { lat: 37.2932, lng: -121.9445 },
      ],
      'TURN_LEFT',
      'Turn left onto S Bascom Ave',
      55
    ),
    buildStep(
      [
        { lat: 37.2932, lng: -121.9445 },
        { lat: 37.2932, lng: -121.9410 },
        { lat: 37.2932, lng: -121.9360 },
      ],
      'TURN_RIGHT',
      'Turn right onto Dry Creek Rd toward Willow Glen',
      40
    ),
  ];

  const totalDist = steps.reduce((acc, s) => acc + s.distanceMeters, 0);
  return {
    id: 'sj-cupertino-willowglen',
    name: 'South Bay Technical · Cupertino → Willow Glen',
    subtitle: 'Apple Park → Saratoga Ave → Campbell → Willow Glen',
    originLabel: 'Apple Park, Cupertino',
    destinationLabel: 'Willow Glen, San Jose',
    route: {
      distanceMeters: totalDist,
      duration: '1080s',
      legs: [
        {
          distanceMeters: totalDist,
          duration: '1080s',
          startLocation: steps[0].startLocation,
          endLocation: steps[steps.length - 1].endLocation,
          steps,
        },
      ],
    },
  };
}

export const DEMO_ROUTES = [
  createSantanaRowToDowntown(),
  createCupertinoTechnicalStage(),
];
