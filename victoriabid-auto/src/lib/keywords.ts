import { CATEGORIES, CATEGORY_KEYS, CLASSIFICATION_CODES, EXCLUDE_WORDS, type CategoryKey } from "./constants";

export interface Classification {
  relevant: boolean;
  categories: CategoryKey[];
  codes: string[];
  matchedWords: string[];
  excludedBy: string | null;
}

/**
 * Keyword + CPV/UNSPSC filter. A notice is relevant when its title, summary or
 * classification codes name groundskeeping-type work, unless the title is
 * clearly about something else (paving, janitorial...).
 */
export function classify(title: string, body: string, codes: string[] = []): Classification {
  const text = `${title}\n${body}`.toLowerCase();
  const categories = new Set<CategoryKey>();
  const matchedWords: string[] = [];
  for (const key of CATEGORY_KEYS) {
    for (const word of CATEGORIES[key].words) {
      if (text.includes(word)) {
        categories.add(key);
        matchedWords.push(word);
      }
    }
  }
  const foundCodes = new Set<string>();
  for (const code of [...codes, ...(text.match(/\b\d{8}\b/g) ?? [])]) {
    const cat = CLASSIFICATION_CODES[code];
    if (cat) {
      categories.add(cat);
      foundCodes.add(code);
    }
  }
  const titleLower = title.toLowerCase();
  const excludedBy = EXCLUDE_WORDS.find((w) => titleLower.includes(w)) ?? null;
  // A title keyword or a code is strong evidence; body-only matches need two words.
  const titleHit = CATEGORY_KEYS.some((k) => CATEGORIES[k].words.some((w) => titleLower.includes(w)));
  const relevant = !excludedBy && (titleHit || foundCodes.size > 0 || matchedWords.length >= 2);
  return { relevant, categories: [...categories], codes: [...foundCodes], matchedWords, excludedBy };
}
