import {
  askMenu,
  filterMenu,
  loadMenu,
  type Allergen,
  type AskLanguage,
  type DietaryTag,
  type MenuItem,
} from './menuAssistant';
import { formatAsk, getAskStrings } from './askKaioI18n';

/**
 * Shared Ask Kaio question logic for the full Ask page and the floating
 * chat. Approved menu items only — unapproved items are never shown or
 * answered from, and every answer carries the severe-allergy warning.
 * Pure functions (no storage/DOM) so they are unit-testable.
 */

/* ------------------------------------------------------------------ */
/* Quick filters                                                       */
/* ------------------------------------------------------------------ */

export interface QuickFilter {
  id: string;
  /** filterMenu arguments this chip contributes */
  allergenFree?: Allergen[];
  dietary?: DietaryTag[];
  /** 'caffeine' tag means *contains* caffeine, so this chip excludes it */
  excludeCaffeine?: boolean;
}

export const QUICK_FILTERS: QuickFilter[] = [
  { id: 'gluten-free', allergenFree: ['gluten'], dietary: ['gluten-free'] },
  { id: 'dairy-free', allergenFree: ['dairy'], dietary: ['dairy-free'] },
  { id: 'nut-free', allergenFree: ['peanut', 'tree-nut'], dietary: ['nut-free'] },
  { id: 'vegan', dietary: ['vegan'] },
  { id: 'vegetarian', dietary: ['vegetarian'] },
  { id: 'halal-friendly', dietary: ['halal-friendly'] },
  { id: 'kids', dietary: ['kids'] },
  { id: 'no-caffeine', excludeCaffeine: true },
];

/** Only explicitly approved items are ever shown. */
export const approvedOnly = (items: MenuItem[]): MenuItem[] =>
  items.filter((i) => i.approved);

/** Apply quick filter chips through the lib. */
export function filterApprovedMenu(items: MenuItem[], active: QuickFilter[]): MenuItem[] {
  if (active.length === 0) return approvedOnly(items);
  const allergenFree = [...new Set(active.flatMap((f) => f.allergenFree ?? []))];
  const dietary = [...new Set(active.flatMap((f) => f.dietary ?? []))];
  let result: MenuItem[];
  try {
    result = filterMenu(items, { allergenFree, dietary });
  } catch {
    result = items;
  }
  if (active.some((f) => f.excludeCaffeine)) {
    result = result.filter((i) => !i.dietary.includes('caffeine'));
  }
  return approvedOnly(result);
}

export interface AskResult {
  answer: string;
  matches: MenuItem[];
  warning: string;
  unanswered: boolean;
}

const NO_CAFFEINE_INTENT =
  /\b(no|without|avoid|free of)\s+caffeine\b|\bcaffeine[-\s]?free\b|\bdecaf\b|sin cafeína|kore caffeine|kore kawhe|बिना कैफीन|कैफीन नहीं/i;

/** Ask the lib a question over approved items, in the chosen language. */
export function askApprovedMenu(
  items: MenuItem[],
  question: string,
  language: AskLanguage,
): AskResult {
  const approved = approvedOnly(items);
  const s = getAskStrings(language);
  // askMenu answers "no caffeine" itself now; this shortcut keeps the
  // chip-combined question shape working the same way.
  if (
    NO_CAFFEINE_INTENT.test(question) &&
    !/\b(without|remove|make)\b[^.]*\b(?!caffeine\b)[a-z]+/i.test(
      question.replace(/no caffeine|without caffeine/gi, ''),
    )
  ) {
    const matches = approved.filter((i) => !i.dietary.includes('caffeine'));
    if (matches.length === 0) {
      return {
        answer: formatAsk(s.noMatchAnswer, { wanted: ` ${s.wantedNoCaffeine}` }),
        matches,
        warning: s.warning,
        unanswered: true,
      };
    }
    return {
      answer: formatAsk(matches.length === 1 ? s.optionsAnswerOne : s.optionsAnswerMany, {
        count: matches.length,
        wanted: ` ${s.wantedNoCaffeine}`,
        items: matches.map((i) => i.name).join(', '),
      }),
      matches,
      warning: s.warning,
      unanswered: false,
    };
  }
  try {
    const result = askMenu(approved, question, { language });
    return {
      answer: result.answer,
      matches: approvedOnly(result.matches),
      warning: result.warning,
      unanswered: result.unanswered,
    };
  } catch {
    return {
      answer:
        "Sorry, I couldn't answer that from the approved menu. Try asking about a dish, an allergen, or tap a filter below.",
      matches: [],
      warning: s.warning,
      unanswered: true,
    };
  }
}

/* ------------------------------------------------------------------ */
/* Chat turn                                                           */
/* ------------------------------------------------------------------ */

export interface ChatAnswer extends AskResult {
  /** True when the owner should see this in the unanswered log. */
  logUnanswered: boolean;
}

/**
 * One chat turn: a typed/spoken question and/or active filter chips,
 * answered from the approved menu. Mirrors the full Ask page behaviour:
 * chips narrow the items first and are added to the question as English
 * parser keywords, whatever the UI language.
 */
export function answerChatQuestion(
  items: MenuItem[],
  question: string,
  activeFilterIds: string[],
  language: AskLanguage,
): ChatAnswer | null {
  const q = question.trim();
  const s = getAskStrings(language);
  const activeFilters = QUICK_FILTERS.filter((f) => activeFilterIds.includes(f.id));
  if (!q && activeFilters.length === 0) return null;

  const approved = approvedOnly(items);
  const filtered = filterApprovedMenu(approved, activeFilters);

  if (activeFilters.length > 0 && filtered.length === 0) {
    const chipLabels = activeFilters.map((f) => s.filters[f.id] ?? f.id);
    return {
      answer: formatAsk(s.noMatchAnswer, { wanted: ` (${chipLabels.join(' + ')})` }),
      matches: [],
      warning: s.warning,
      unanswered: true,
      logUnanswered: Boolean(q),
    };
  }

  const chipWords = activeFilters.filter((f) => !f.excludeCaffeine).map((f) => f.id);
  const fullQuestion = q
    ? chipWords.length
      ? `${q} (must be ${chipWords.join(' and ')})`
      : q
    : `What ${chipWords.length ? `${chipWords.join(' and ')} ` : ''}options do you have?`;

  const result = askApprovedMenu(filtered, fullQuestion, language);
  return { ...result, logUnanswered: Boolean(q) && result.unanswered };
}

/* ------------------------------------------------------------------ */
/* Display + device helpers shared by the Ask page and floating chat   */
/* ------------------------------------------------------------------ */

export function safeLoadMenu(): MenuItem[] {
  try {
    return loadMenu();
  } catch {
    return [];
  }
}

export const allergenLabels = (list: Allergen[], language: AskLanguage): string[] => {
  const s = getAskStrings(language);
  return list.map((a) => s.allergens[a] ?? a);
};

export const dietaryLabels = (item: MenuItem, language: AskLanguage): string[] => {
  const s = getAskStrings(language);
  return item.dietary.map((tag) => {
    const labelText = s.dietary[tag] ?? tag;
    return labelText.charAt(0).toUpperCase() + labelText.slice(1);
  });
};

export const priceLabel = (item: MenuItem): string =>
  item.price === undefined ? '' : `$${item.price.toFixed(2)}`;

/** Web Speech recognition (one-shot, en-NZ pattern; Chrome/Android). */
export interface RecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  onresult:
    | ((e: {
        results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }>;
      }) => void)
    | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
}

export function recognitionCtor(): (new () => RecognitionLike) | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as Record<string, unknown>;
  const ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  return typeof ctor === 'function' ? (ctor as new () => RecognitionLike) : null;
}
