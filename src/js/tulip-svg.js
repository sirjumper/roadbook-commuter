/**
 * Dynamic high-contrast black-on-white SVG Tulip Diagram Generator.
 * Follows FIA Rally Raid / Dakar / DMD2 conventions:
 *  - Vehicle always enters from the bottom center (black entry dot).
 *  - Primary maneuver path in bold solid black (#0a0a0a) terminating in a crisp exit arrowhead.
 *  - Rejected secondary roads / cross streets shown as thin dashed/muted ghost geometry.
 */

const INK = '#0a0a0a';
const GHOST = '#b0b5bd';
const GHOST_DARK = '#7c828d';

/**
 * Helper to compute a crisp triangular arrowhead polygon centered at (x, y) pointing along angleDeg.
 * angleDeg: 0 = up (north), 90 = right (east), 180 = down (south), 270 = left (west).
 */
function arrowHead(x, y, angleDeg, size = 14) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  const tipX = x + Math.cos(rad) * (size * 0.65);
  const tipY = y + Math.sin(rad) * (size * 0.65);
  const backX = x - Math.cos(rad) * (size * 0.45);
  const backY = y - Math.sin(rad) * (size * 0.45);
  const perpX = -Math.sin(rad) * (size * 0.52);
  const perpY = Math.cos(rad) * (size * 0.52);

  const p1 = `${tipX.toFixed(1)},${tipY.toFixed(1)}`;
  const p2 = `${(backX + perpX).toFixed(1)},${(backY + perpY).toFixed(1)}`;
  const p3 = `${(backX - perpX).toFixed(1)},${(backY - perpY).toFixed(1)}`;
  return `<polygon points="${p1} ${p2} ${p3}" fill="${INK}" />`;
}

/**
 * Render an authentic FIA roundabout SVG fragment.
 * Supports right-hand drive (counter-clockwise, default US/EU) or left-hand drive (clockwise).
 */
function renderRoundabout(exitNumber = 2, clockwise = false) {
  const cx = 60;
  const cy = 56;
  const r = 18;
  const exit = Math.max(1, Math.min(4, Number(exitNumber) || 2));

  // Exit angles in standard compass degrees (0 = up/12 o'clock, 90 = right/3 o'clock, 270 = left/9 o'clock)
  // For counter-clockwise (US/EU): 1st = 90° (right), 2nd = 0° (straight), 3rd = 270° (left), 4th = 215° (return)
  // For clockwise (UK/AU/JP): 1st = 270° (left), 2nd = 0° (straight), 3rd = 90° (right), 4th = 145° (return)
  const exitAngles = clockwise ? [270, 0, 90, 145] : [90, 0, 270, 215];
  const targetAngle = exitAngles[exit - 1];

  const toXY = (deg, radius) => {
    const rad = ((deg - 90) * Math.PI) / 180;
    return {
      x: cx + Math.cos(rad) * radius,
      y: cy + Math.sin(rad) * radius,
    };
  };

  // Ghost stubs for unused exits
  const ghostStubs = exitAngles
    .filter((a) => a !== targetAngle)
    .map((a) => {
      const p1 = toXY(a, r + 1);
      const p2 = toXY(a, r + 16);
      return `<line x1="${p1.x.toFixed(1)}" y1="${p1.y.toFixed(1)}" x2="${p2.x.toFixed(1)}" y2="${p2.y.toFixed(1)}" stroke="${GHOST}" stroke-width="3" stroke-linecap="round" />`;
    })
    .join('');

  // Arc from bottom (180°) around the circle to targetAngle
  const entryPt = toXY(180, r);
  const exitPt = toXY(targetAngle, r);
  const exitTip = toXY(targetAngle, r + 20);

  // Determine SVG arc flags (largeArc, sweep)
  // SVG sweep=0 is counter-clockwise, sweep=1 is clockwise
  const sweepFlag = clockwise ? 1 : 0;
  const deltaCCW = (180 - targetAngle + 360) % 360;
  const deltaCW = (targetAngle - 180 + 360) % 360;
  const travelDeg = clockwise ? deltaCW : deltaCCW;
  const largeArc = travelDeg > 180 ? 1 : 0;

  return `
    <!-- Ghost roundabout ring & unused exits -->
    <circle cx="${cx}" cy="${cy}" r="${r}" fill="#ffffff" stroke="${GHOST}" stroke-width="3.5" />
    ${ghostStubs}
    <!-- Entry stem from bottom dot -->
    <line x1="60" y1="102" x2="60" y2="${(cy + r).toFixed(1)}" stroke="${INK}" stroke-width="6.5" stroke-linecap="round" />
    <!-- Active arc around central island -->
    <path d="M ${entryPt.x.toFixed(1)} ${entryPt.y.toFixed(1)} A ${r} ${r} 0 ${largeArc} ${sweepFlag} ${exitPt.x.toFixed(1)} ${exitPt.y.toFixed(1)}"
          fill="none" stroke="${INK}" stroke-width="6.5" stroke-linecap="round" />
    <!-- Active exit arm -->
    <line x1="${exitPt.x.toFixed(1)}" y1="${exitPt.y.toFixed(1)}" x2="${exitTip.x.toFixed(1)}" y2="${exitTip.y.toFixed(1)}"
          stroke="${INK}" stroke-width="6.5" stroke-linecap="round" />
    ${arrowHead(exitTip.x, exitTip.y, targetAngle, 14)}
    <!-- Central island exit indicator -->
    <circle cx="${cx}" cy="${cy}" r="9.5" fill="#ffffff" stroke="${INK}" stroke-width="2" />
    <text x="${cx}" y="${cy + 4}" text-anchor="middle" font-family="monospace" font-weight="900" font-size="11" fill="${INK}">${exit}</text>
    <!-- Entry dot -->
    <circle cx="60" cy="102" r="6.5" fill="${INK}" />
  `;
}

/**
 * Generate a complete, high-contrast black-on-white SVG Tulip diagram string.
 * @param {{ maneuver: string, exitNumber?: number }} options
 * @returns {string} SVG markup
 */
export function generateTulipSvg({ maneuver = 'STRAIGHT', exitNumber = 2 } = {}) {
  const m = String(maneuver || 'STRAIGHT').toUpperCase();
  let body = '';

  switch (m) {
    case 'DEPART':
    case 'START':
      body = `
        <line x1="60" y1="98" x2="60" y2="26" stroke="${INK}" stroke-width="6.5" stroke-linecap="round" />
        ${arrowHead(60, 22, 0, 15)}
        <circle cx="60" cy="98" r="10" fill="#ffffff" stroke="${INK}" stroke-width="3.5" />
        <circle cx="60" cy="98" r="4.5" fill="${INK}" />
        <line x1="34" y1="84" x2="86" y2="84" stroke="${GHOST_DARK}" stroke-width="2" stroke-dasharray="4 3" />
      `;
      break;

    case 'ARRIVE':
    case 'FINISH':
      body = `
        <line x1="60" y1="102" x2="60" y2="44" stroke="${INK}" stroke-width="6.5" stroke-linecap="round" />
        ${arrowHead(60, 42, 0, 14)}
        <!-- Checkered FIA Finish Bar -->
        <rect x="26" y="16" width="68" height="16" fill="#ffffff" stroke="${INK}" stroke-width="2.5" />
        <rect x="27" y="17" width="11" height="7" fill="${INK}" />
        <rect x="49" y="17" width="11" height="7" fill="${INK}" />
        <rect x="71" y="17" width="11" height="7" fill="${INK}" />
        <rect x="38" y="24" width="11" height="7" fill="${INK}" />
        <rect x="60" y="24" width="11" height="7" fill="${INK}" />
        <rect x="82" y="24" width="11" height="7" fill="${INK}" />
        <circle cx="60" cy="102" r="6.5" fill="${INK}" />
      `;
      break;

    case 'TURN_RIGHT':
      body = `
        <!-- Ghost straight & left cross street -->
        <line x1="60" y1="58" x2="60" y2="20" stroke="${GHOST}" stroke-width="3" stroke-dasharray="5 4" stroke-linecap="round" />
        <line x1="60" y1="58" x2="24" y2="58" stroke="${GHOST}" stroke-width="3" stroke-linecap="round" />
        <!-- Primary turn right -->
        <path d="M 60 102 L 60 64 Q 60 58 66 58 L 94 58" fill="none" stroke="${INK}" stroke-width="6.5" stroke-linecap="round" stroke-linejoin="round" />
        ${arrowHead(98, 58, 90, 15)}
        <circle cx="60" cy="102" r="6.5" fill="${INK}" />
      `;
      break;

    case 'TURN_LEFT':
      body = `
        <!-- Ghost straight & right cross street -->
        <line x1="60" y1="58" x2="60" y2="20" stroke="${GHOST}" stroke-width="3" stroke-dasharray="5 4" stroke-linecap="round" />
        <line x1="60" y1="58" x2="96" y2="58" stroke="${GHOST}" stroke-width="3" stroke-linecap="round" />
        <!-- Primary turn left -->
        <path d="M 60 102 L 60 64 Q 60 58 54 58 L 26 58" fill="none" stroke="${INK}" stroke-width="6.5" stroke-linecap="round" stroke-linejoin="round" />
        ${arrowHead(22, 58, 270, 15)}
        <circle cx="60" cy="102" r="6.5" fill="${INK}" />
      `;
      break;

    case 'TURN_SLIGHT_RIGHT':
      body = `
        <line x1="60" y1="62" x2="60" y2="20" stroke="${GHOST}" stroke-width="3" stroke-dasharray="5 4" stroke-linecap="round" />
        <path d="M 60 102 L 60 66 Q 60 58 66 52 L 88 28" fill="none" stroke="${INK}" stroke-width="6.5" stroke-linecap="round" />
        ${arrowHead(91, 25, 42, 15)}
        <circle cx="60" cy="102" r="6.5" fill="${INK}" />
      `;
      break;

    case 'TURN_SLIGHT_LEFT':
      body = `
        <line x1="60" y1="62" x2="60" y2="20" stroke="${GHOST}" stroke-width="3" stroke-dasharray="5 4" stroke-linecap="round" />
        <path d="M 60 102 L 60 66 Q 60 58 54 52 L 32 28" fill="none" stroke="${INK}" stroke-width="6.5" stroke-linecap="round" />
        ${arrowHead(29, 25, 318, 15)}
        <circle cx="60" cy="102" r="6.5" fill="${INK}" />
      `;
      break;

    case 'TURN_SHARP_RIGHT':
      body = `
        <line x1="60" y1="42" x2="60" y2="16" stroke="${GHOST}" stroke-width="3" stroke-dasharray="5 4" stroke-linecap="round" />
        <path d="M 52 102 L 52 44 Q 52 34 62 42 L 90 76" fill="none" stroke="${INK}" stroke-width="6.5" stroke-linecap="round" stroke-linejoin="round" />
        ${arrowHead(93, 80, 140, 15)}
        <circle cx="52" cy="102" r="6.5" fill="${INK}" />
      `;
      break;

    case 'TURN_SHARP_LEFT':
      body = `
        <line x1="60" y1="42" x2="60" y2="16" stroke="${GHOST}" stroke-width="3" stroke-dasharray="5 4" stroke-linecap="round" />
        <path d="M 68 102 L 68 44 Q 68 34 58 42 L 30 76" fill="none" stroke="${INK}" stroke-width="6.5" stroke-linecap="round" stroke-linejoin="round" />
        ${arrowHead(27, 80, 220, 15)}
        <circle cx="68" cy="102" r="6.5" fill="${INK}" />
      `;
      break;

    case 'UTURN_LEFT':
      body = `
        <line x1="74" y1="44" x2="74" y2="16" stroke="${GHOST}" stroke-width="3" stroke-dasharray="5 4" stroke-linecap="round" />
        <path d="M 74 102 L 74 44 A 18 18 0 0 0 38 44 L 38 82" fill="none" stroke="${INK}" stroke-width="6.5" stroke-linecap="round" />
        ${arrowHead(38, 86, 180, 15)}
        <circle cx="74" cy="102" r="6.5" fill="${INK}" />
      `;
      break;

    case 'UTURN_RIGHT':
      body = `
        <line x1="46" y1="44" x2="46" y2="16" stroke="${GHOST}" stroke-width="3" stroke-dasharray="5 4" stroke-linecap="round" />
        <path d="M 46 102 L 46 44 A 18 18 0 0 1 82 44 L 82 82" fill="none" stroke="${INK}" stroke-width="6.5" stroke-linecap="round" />
        ${arrowHead(82, 86, 180, 15)}
        <circle cx="46" cy="102" r="6.5" fill="${INK}" />
      `;
      break;

    case 'FORK_LEFT':
    case 'KEEP_LEFT':
      body = `
        <!-- Rejected right fork branch -->
        <path d="M 60 66 Q 60 56 68 46 L 88 24" fill="none" stroke="${GHOST}" stroke-width="3.5" stroke-linecap="round" />
        <!-- Active left fork branch -->
        <path d="M 60 102 L 60 66 Q 60 56 52 46 L 32 24" fill="none" stroke="${INK}" stroke-width="6.5" stroke-linecap="round" />
        ${arrowHead(29, 21, 318, 15)}
        <circle cx="60" cy="102" r="6.5" fill="${INK}" />
      `;
      break;

    case 'FORK_RIGHT':
    case 'KEEP_RIGHT':
      body = `
        <!-- Rejected left fork branch -->
        <path d="M 60 66 Q 60 56 52 46 L 32 24" fill="none" stroke="${GHOST}" stroke-width="3.5" stroke-linecap="round" />
        <!-- Active right fork branch -->
        <path d="M 60 102 L 60 66 Q 60 56 68 46 L 88 24" fill="none" stroke="${INK}" stroke-width="6.5" stroke-linecap="round" />
        ${arrowHead(91, 21, 42, 15)}
        <circle cx="60" cy="102" r="6.5" fill="${INK}" />
      `;
      break;

    case 'RAMP_RIGHT':
      body = `
        <!-- Main highway continuing straight on the left -->
        <line x1="42" y1="102" x2="42" y2="18" stroke="${GHOST}" stroke-width="4" stroke-linecap="round" />
        <line x1="50" y1="96" x2="50" y2="24" stroke="${GHOST}" stroke-width="1.5" stroke-dasharray="6 5" />
        <!-- Sweeping exit ramp to the right -->
        <path d="M 54 102 L 54 74 Q 54 54 70 42 L 90 28" fill="none" stroke="${INK}" stroke-width="6.5" stroke-linecap="round" />
        ${arrowHead(93, 25, 52, 15)}
        <circle cx="54" cy="102" r="6.5" fill="${INK}" />
      `;
      break;

    case 'RAMP_LEFT':
      body = `
        <!-- Main highway continuing straight on the right -->
        <line x1="78" y1="102" x2="78" y2="18" stroke="${GHOST}" stroke-width="4" stroke-linecap="round" />
        <line x1="70" y1="96" x2="70" y2="24" stroke="${GHOST}" stroke-width="1.5" stroke-dasharray="6 5" />
        <!-- Sweeping exit ramp to the left -->
        <path d="M 66 102 L 66 74 Q 66 54 50 42 L 30 28" fill="none" stroke="${INK}" stroke-width="6.5" stroke-linecap="round" />
        ${arrowHead(27, 25, 308, 15)}
        <circle cx="66" cy="102" r="6.5" fill="${INK}" />
      `;
      break;

    case 'MERGE':
    case 'MERGE_LEFT':
    case 'MERGE_RIGHT': {
      const fromRight = m === 'MERGE_LEFT' || m === 'MERGE';
      const entryX = fromRight ? 82 : 38;
      const ghostX = fromRight ? 46 : 74;
      body = `
        <!-- Main highway lane merging into -->
        <line x1="${ghostX}" y1="102" x2="60" y2="52" stroke="${GHOST}" stroke-width="4" stroke-linecap="round" />
        <!-- Vehicle ramp merging into main flow -->
        <path d="M ${entryX} 102 Q ${entryX} 74 60 54 L 60 24" fill="none" stroke="${INK}" stroke-width="6.5" stroke-linecap="round" />
        ${arrowHead(60, 20, 0, 15)}
        <circle cx="${entryX}" cy="102" r="6.5" fill="${INK}" />
      `;
      break;
    }

    case 'ROUNDABOUT_RIGHT':
    case 'ROUNDABOUT':
      body = renderRoundabout(exitNumber, false);
      break;

    case 'ROUNDABOUT_LEFT':
      body = renderRoundabout(exitNumber, true);
      break;

    case 'STRAIGHT':
    default:
      body = `
        <!-- Cross intersection ticks -->
        <line x1="26" y1="58" x2="94" y2="58" stroke="${GHOST}" stroke-width="3" stroke-linecap="round" />
        <!-- Straight arrow -->
        <line x1="60" y1="102" x2="60" y2="24" stroke="${INK}" stroke-width="6.5" stroke-linecap="round" />
        ${arrowHead(60, 20, 0, 15)}
        <circle cx="60" cy="102" r="6.5" fill="${INK}" />
      `;
      break;
  }

  return `<svg class="tulip-svg" viewBox="0 0 120 120" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Rally tulip ${m}">
    <rect x="0" y="0" width="120" height="120" fill="#ffffff" />
    ${body}
  </svg>`;
}
