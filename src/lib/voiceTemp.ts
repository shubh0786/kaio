import type { Unit } from '../temp-log/types';

/**
 * Voice temperature parsing: "Main fridge 3.2", "freezer minus 18",
 * "chiller three point five". Pure and unit-testable; the caller MUST show
 * the parsed result for confirmation — voice never saves a record alone.
 */

export interface VoiceParse {
  unit: Unit | null;
  temperature: number | null;
  transcript: string;
}

const WORD_NUMBERS: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7,
  eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13,
  fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18,
  nineteen: 19, twenty: 20, thirty: 30, forty: 40,
};

const GENERIC_WORDS = ['fridge', 'chiller', 'freezer', 'refrigerator', 'coolroom', 'unit'];

function normalise(text: string): string {
  return text.toLowerCase().replace(/[°]/g, ' ').replace(/,/g, '.').replace(/\s+/g, ' ').trim();
}

/** Extract a temperature from normalised speech, or null. */
export function extractTemperature(text: string): number | null {
  const t = normalise(text);
  const negative = /\b(minus|negative|below zero)\b/.test(t) || /-\s*\d/.test(t);

  // Numeric form: 3.2, 3 point 2, -18
  const numeric = t.match(/-?\d+(?:\s*(?:point|dot)\s*\d+|\.\d+)?/);
  if (numeric) {
    const cleaned = numeric[0].replace(/\s*(point|dot)\s*/, '.');
    const value = Math.abs(parseFloat(cleaned));
    if (!isNaN(value)) return negative ? -value : value;
  }

  // Word form: "three point five", "minus eighteen", "twenty one"
  const tokens = t.split(' ');
  for (let i = 0; i < tokens.length; i++) {
    if (!(tokens[i] in WORD_NUMBERS)) continue;
    let value = WORD_NUMBERS[tokens[i]];
    let j = i + 1;
    // "twenty one"
    if (value >= 20 && tokens[j] in WORD_NUMBERS && WORD_NUMBERS[tokens[j]] < 10) {
      value += WORD_NUMBERS[tokens[j]];
      j++;
    }
    // "point five"
    if ((tokens[j] === 'point' || tokens[j] === 'dot') && tokens[j + 1] in WORD_NUMBERS) {
      const frac = WORD_NUMBERS[tokens[j + 1]];
      value += frac / (frac >= 10 ? 100 : 10);
    }
    return negative ? -value : value;
  }
  return null;
}

/** Fuzzy-match a spoken phrase to an equipment unit. */
export function matchUnit(text: string, units: Unit[]): Unit | null {
  if (!units.length) return null;
  const t = ` ${normalise(text)} `;
  let best: Unit | null = null;
  let bestScore = 0;

  for (const unit of units) {
    const name = normalise(unit.name);
    let score = 0;
    if (t.includes(` ${name} `) || t.includes(name)) score += 10;
    for (const token of name.split(' ')) {
      if (token.length > 2 && t.includes(token)) score += GENERIC_WORDS.includes(token) ? 1 : 3;
    }
    if (score > bestScore) {
      bestScore = score;
      best = unit;
    }
  }
  if (bestScore > 0) return best;
  // No name match: a lone unit is the only sensible guess.
  return units.length === 1 ? units[0] : null;
}

export function parseVoiceTemp(transcript: string, units: Unit[]): VoiceParse {
  return {
    unit: matchUnit(transcript, units),
    temperature: extractTemperature(transcript),
    transcript,
  };
}

/** Web Speech API availability (Chrome/Android yes; iOS Safari generally no). */
export function speechSupported(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as unknown as Record<string, unknown>;
  return Boolean(w.SpeechRecognition || w.webkitSpeechRecognition);
}

export interface SpeechHandle {
  stop: () => void;
}

/**
 * Start one-shot speech recognition. Calls onResult with the transcript,
 * onError with a plain-English message. Returns null if unsupported.
 */
export function listenOnce(
  onResult: (transcript: string) => void,
  onError: (message: string) => void,
): SpeechHandle | null {
  if (!speechSupported()) return null;
  const w = window as unknown as Record<string, new () => {
    lang: string;
    interimResults: boolean;
    maxAlternatives: number;
    start: () => void;
    stop: () => void;
    onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
    onerror: ((e: { error: string }) => void) | null;
    onend: (() => void) | null;
  }>;
  const Recognition = w.SpeechRecognition || w.webkitSpeechRecognition;
  const rec = new Recognition();
  rec.lang = 'en-NZ';
  rec.interimResults = false;
  rec.maxAlternatives = 1;
  let settled = false;
  rec.onresult = (e) => {
    if (settled) return;
    settled = true;
    const transcript = e.results?.[0]?.[0]?.transcript ?? '';
    if (transcript) onResult(transcript);
    else onError("Didn't catch that — try again, e.g. “Main fridge 3.2”.");
  };
  rec.onerror = (e) => {
    if (settled) return;
    settled = true;
    onError(
      e.error === 'not-allowed'
        ? 'Microphone access was blocked. Allow mic access, or type the temperature instead.'
        : "Didn't catch that — try again, e.g. “Main fridge 3.2”.",
    );
  };
  rec.onend = () => {
    if (!settled) {
      settled = true;
      onError("Didn't catch that — try again, e.g. “Main fridge 3.2”.");
    }
  };
  try {
    rec.start();
  } catch {
    return null;
  }
  return { stop: () => { settled = true; try { rec.stop(); } catch { /* already stopped */ } } };
}
