/**
 * Terse Rally Co-Driver Voice Callout Engine (Web Speech API).
 * Speaks crisp, non-spammy pace notes before braking zones (~220m and ~65m)
 * in metric (meters) or US imperial (feet), plus CAP bearing digits ("cap zero nine zero").
 */

import { WAYPOINT_TRIGGER_METERS } from './cockpit.js';

export const EARLY_CALLOUT_METERS = 220;
export const FINAL_CALLOUT_METERS = 65;

const DIGIT_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];

/**
 * Format a numeric CAP heading (0-359) into crisp radio/rally spoken digits,
 * e.g., 90 -> "zero nine zero", 5 -> "zero zero five".
 */
export function formatSpokenCap(deg) {
  if (deg === null || deg === undefined || Number.isNaN(deg)) return '';
  const norm = ((Math.round(deg) % 360) + 360) % 360;
  return String(norm)
    .padStart(3, '0')
    .split('')
    .map((d) => DIGIT_WORDS[Number(d)] || d)
    .join(' ');
}

/**
 * Expand common road abbreviations so Web Speech API pronounces street names naturally.
 */
export function expandRoadForSpeech(roadName = '') {
  return String(roadName || '')
    .trim()
    .replace(/\bBLVD\b/gi, 'Boulevard')
    .replace(/\bAVE\b/gi, 'Avenue')
    .replace(/\bST\b/gi, 'Street')
    .replace(/\bRD\b/gi, 'Road')
    .replace(/\bDR\b/gi, 'Drive')
    .replace(/\bLN\b/gi, 'Lane')
    .replace(/\bPKWY\b/gi, 'Parkway')
    .replace(/\bEXPWY\b/gi, 'Expressway')
    .replace(/\bHWY\b/gi, 'Highway')
    .replace(/\bFWY\b/gi, 'Freeway')
    .replace(/\bI-(\d+)\b/gi, 'Interstate $1')
    .replace(/\bUS-(\d+)\b/gi, 'US $1')
    .replace(/\bCA-(\d+)\b/gi, 'Highway $1')
    .replace(/\b([NSEW])\b/g, (m) => ({ N: 'North', S: 'South', E: 'East', W: 'West' }[m.toUpperCase()] || m))
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Translate FIA rally shorthand / maneuver key into terse co-driver phrasing.
 */
export function shorthandToSpeech(row) {
  const m = String(row?.maneuver || '').toUpperCase();
  const short = String(row?.shorthand || '').toUpperCase();

  switch (m) {
    case 'DEPART':
      return 'Start stage';
    case 'ARRIVE':
      return 'Finish ahead';
    case 'TURN_RIGHT':
      return 'Turn right';
    case 'TURN_LEFT':
      return 'Turn left';
    case 'TURN_SLIGHT_RIGHT':
      return 'Bear right';
    case 'TURN_SLIGHT_LEFT':
      return 'Bear left';
    case 'TURN_SHARP_RIGHT':
      return 'Caution, hairpin right';
    case 'TURN_SHARP_LEFT':
      return 'Caution, hairpin left';
    case 'FORK_LEFT':
    case 'KEEP_LEFT':
      return 'Keep left';
    case 'FORK_RIGHT':
    case 'KEEP_RIGHT':
      return 'Keep right';
    case 'RAMP_RIGHT':
      return 'Exit right';
    case 'RAMP_LEFT':
      return 'Exit left';
    case 'MERGE_LEFT':
      return 'Merge left';
    case 'MERGE_RIGHT':
      return 'Merge right';
    case 'MERGE':
      return 'Merge';
    case 'UTURN_LEFT':
    case 'UTURN_RIGHT':
      return 'Caution, U-turn';
    case 'ROUNDABOUT_RIGHT':
    case 'ROUNDABOUT_LEFT': {
      const exitMatch = short.match(/(\d+(?:ST|ND|RD|TH))/i);
      return exitMatch ? `Roundabout, ${exitMatch[1].toLowerCase()} exit` : 'Roundabout';
    }
    default:
      return 'Continue straight';
  }
}

/**
 * Format approach distance into a rounded natural spoken phrase ("In 200 meters" / "In 600 feet").
 */
export function formatSpokenDistance(meters, units = 'km') {
  const m = Math.max(0, Number(meters || 0));
  if (units === 'mi') {
    const feet = Math.max(50, Math.round((m * 3.28084) / 50) * 50);
    return `In ${feet} feet`;
  }
  const roundedM = Math.max(20, Math.round(m / 20) * 20);
  return `In ${roundedM} meters`;
}

/**
 * Build the exact terse co-driver pace-note string for a waypoint callout stage.
 * @param {object} row - Roadbook row
 * @param {{ stage: 'early'|'final'|'manual', distMeters?: number|null, units?: 'km'|'mi' }} opts
 * @returns {string}
 */
export function buildCalloutPhrase(row, { stage = 'early', distMeters = null, units = 'km' } = {}) {
  if (!row) return '';
  const action = shorthandToSpeech(row);
  const road = expandRoadForSpeech(row.roadName);
  const capWords = formatSpokenCap(row.outCap);

  if (stage === 'final') {
    if (row.maneuver === 'ARRIVE') return 'Finish ahead.';
    return road ? `${action}, ${road}.` : `${action}.`;
  }

  if (stage === 'manual') {
    const parts = [`Waypoint ${row.boxNumber}`, action];
    if (road) parts.push(road);
    if (capWords && row.maneuver !== 'ARRIVE') parts.push(`cap ${capWords}`);
    return `${parts.join(', ')}.`;
  }

  // 'early' pre-braking zone callout (~220m)
  const parts = [];
  if (typeof distMeters === 'number' && distMeters > 0) {
    parts.push(formatSpokenDistance(distMeters, units));
  }
  parts.push(action);
  if (road && row.maneuver !== 'ARRIVE') {
    parts.push(`onto ${road}`);
  }
  if (capWords && row.maneuver !== 'ARRIVE') {
    parts.push(`cap ${capWords}`);
  }
  return `${parts.join(', ')}.`;
}

export class CoDriverVoice {
  constructor({ synth = null } = {}) {
    this._synth = synth;
    this.enabled = false;
    this._spokenKeys = new Set();
    this._roadbookId = null;
  }

  _getSynth() {
    if (this._synth) return this._synth;
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      return window.speechSynthesis;
    }
    return null;
  }

  isSupported() {
    return Boolean(this._getSynth());
  }

  setEnabled(enabled, { announce = false } = {}) {
    const next = Boolean(enabled);
    this.enabled = next;
    if (!next) {
      this.cancel();
      return;
    }
    if (announce) {
      // Speaking inside the user tap gesture unlocks Android Chrome / iOS Safari speech queue
      this.speak('Co-driver voice active.');
    }
  }

  /**
   * Silently prime Web Speech API inside a user tap gesture (e.g., tapping GPS/SIM)
   * so iOS Safari allows automated voice callouts when VOX was saved ON from a prior session.
   */
  unlockOnGesture() {
    if (!this.enabled) return false;
    const synth = this._getSynth();
    if (!synth || typeof synth.speak !== 'function') return false;
    try {
      const Utterance =
        typeof window !== 'undefined' && typeof window.SpeechSynthesisUtterance === 'function'
          ? window.SpeechSynthesisUtterance
          : null;
      const utt = Utterance ? new Utterance(' ') : { text: ' ' };
      utt.volume = 0;
      utt.rate = 2;
      utt.lang = 'en-US';
      synth.speak(utt);
      return true;
    } catch {
      return false;
    }
  }

  resetForRoadbook(roadbookId) {
    this._roadbookId = roadbookId || 'stage';
    this._spokenKeys.clear();
    this.cancel();
  }

  cancel() {
    const synth = this._getSynth();
    try {
      synth?.cancel?.();
    } catch {
      // Ignore synthesis cancel errors
    }
  }

  speak(text) {
    if (!this.enabled || !text) return false;
    const synth = this._getSynth();
    if (!synth || typeof synth.speak !== 'function') return false;

    try {
      synth.cancel?.();
      const Utterance =
        typeof window !== 'undefined' && typeof window.SpeechSynthesisUtterance === 'function'
          ? window.SpeechSynthesisUtterance
          : null;
      const utt = Utterance ? new Utterance(text) : { text };
      utt.rate = 1.08;
      utt.pitch = 1.0;
      utt.volume = 1.0;
      utt.lang = 'en-US';
      synth.speak(utt);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Speak a newly manually selected waypoint (Skip / Prev Waypoint) if voice is ON.
   */
  announceManualRow(row, units = 'km') {
    if (!this.enabled || !row) return false;
    const phrase = buildCalloutPhrase(row, { stage: 'manual', units });
    return this.speak(phrase);
  }

  /**
   * Evaluate live cockpit telemetry and fire non-duplicate pre-braking (~220m)
   * and turn-in (~65m) co-driver pace notes.
   */
  handleTelemetry(t, units = 'km') {
    if (!this.enabled || !t || !t.activeRow) return null;
    if (t.mode === 'idle' || t.simPaused) return null;
    if (t.distToWaypoint === null || t.distToWaypoint === undefined) return null;

    const row = t.activeRow;
    const dist = t.distToWaypoint;
    const rowKeyBase = `${this._roadbookId || 'stage'}:${row.index}`;

    // Turn-in callout (<= 65m and > 40m capture ring)
    if (dist <= FINAL_CALLOUT_METERS && dist > WAYPOINT_TRIGGER_METERS) {
      const finalKey = `${rowKeyBase}:final`;
      if (!this._spokenKeys.has(finalKey)) {
        this._spokenKeys.add(finalKey);
        this._spokenKeys.add(`${rowKeyBase}:early`);
        const phrase = buildCalloutPhrase(row, { stage: 'final', distMeters: dist, units });
        this.speak(phrase);
        return phrase;
      }
      return null;
    }

    // Pre-braking approach callout (<= 220m and > 65m)
    if (dist <= EARLY_CALLOUT_METERS && dist > FINAL_CALLOUT_METERS) {
      const earlyKey = `${rowKeyBase}:early`;
      if (!this._spokenKeys.has(earlyKey)) {
        this._spokenKeys.add(earlyKey);
        const phrase = buildCalloutPhrase(row, { stage: 'early', distMeters: dist, units });
        this.speak(phrase);
        return phrase;
      }
    }

    return null;
  }
}
