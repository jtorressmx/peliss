import { type Film, libraryKey, normalize } from '@/src/model';

/**
 * Splits searchable text at punctuation and whitespace.
 * @param text Title, metadata or search input.
 * @returns A normalized phrase with single spaces between words.
 */
export function searchPhrase(text: string) {
   return normalize(text)
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim();
}

/**
 * Prepares a title or query for word and spacing comparisons.
 * @param text Title or search input.
 * @returns The normalized phrase, words and compact spelling.
 */
export function indexPhrase(text: string) {
   const title = searchPhrase(text);
   const words = title.split(' ');
   return { title, words, joined: words.join('') };
}

type Phrase = ReturnType<typeof indexPhrase>;
const indexedNames = new WeakMap<Film, Phrase[]>();

/**
 * Collects distinct searchable names for a catalog entry.
 * @param movie Movie or series to index.
 * @returns Its normalized local and original names.
 */
export function titleNames(movie: Film) {
   const cached = indexedNames.get(movie);
   if (cached) return cached;
   const names = [indexPhrase(movie.title)];
   if (movie.originalTitle && movie.originalTitle !== movie.title) {
      names.push(indexPhrase(movie.originalTitle));
   }
   indexedNames.set(movie, names);
   return names;
}

/**
 * Compares a typed fragment with a title prefix within a small edit budget.
 * @param term Remaining input.
 * @param word Remaining title text.
 * @param edits Allowed insertions, deletions, substitutions or adjacent swaps.
 * @returns Whether the prefix matches within the budget.
 */
function matchesPrefix(term: string, word: string, edits: number): boolean {
   if (!edits) return word.startsWith(term);
   if (term.length > word.length + edits) return false;
   let i = 0;
   while (i < term.length && term[i] === word[i]) i++;
   if (i === term.length) return true;
   const rest = term.slice(i + 1);
   const suffix = word.slice(i + 1);
   return (
      matchesPrefix(rest, word.slice(i), edits - 1) ||
      matchesPrefix(rest, suffix, edits - 1) ||
      matchesPrefix(term.slice(i), suffix, edits - 1) ||
      (term[i] === word[i + 1] &&
         term[i + 1] === word[i] &&
         matchesPrefix(term.slice(i + 2), word.slice(i + 2), edits - 1))
   );
}

/**
 * Checks a title word for a minor spelling mistake.
 * @param term Typed fragment.
 * @param word Candidate title word.
 * @param multiple Whether other terms narrow the search.
 * @returns Whether the word or prefix is a close spelling match.
 */
function nearMatch(term: string, word: string, multiple: boolean) {
   if (!multiple && word.length < 4) return false;
   const sharedStart = word.startsWith(term.slice(0, 2));
   if (word.length > term.length + 1 && !sharedStart) return false;
   return matchesPrefix(term, word, sharedStart && term.length >= 8 ? 2 : 1);
}

/**
 * Scores one spelling against all query fragments.
 * @param item Indexed title spelling.
 * @param query Indexed search input.
 * @param year Release or first air year.
 * @param details Additional searchable library terms.
 * @returns A relevance score or zero for an unrelated title.
 */
function relevance(item: Phrase, query: Phrase, year: string, details: string[]) {
   const { title: phrase, joined, words: terms } = query;
   if (item.joined === joined) return 100;
   if (item.title.startsWith(phrase)) return 90;
   if (item.title.includes(' ' + phrase)) return 80;
   if (item.title.includes(phrase)) return 70;
   if (joined.length >= 4 && item.joined.includes(joined)) return 65;

   let score = 0;
   for (const term of terms) {
      if (item.words.includes(term)) score += 60;
      else if (item.words.some((word) => word.startsWith(term))) score += 50;
      else if (term.length > 1 && item.title.includes(term)) score += 40;
      else if (term.length >= 4 && item.joined.includes(term)) score += 35;
      else if (term.length >= 3 && year.startsWith(term)) score += 30;
      else if (
         term.length >= (terms.length > 1 ? 2 : 3) &&
         details.some((word) => word.startsWith(term))
      )
         score += 20;
      else if (
         term.length >= 4 &&
         !/\d/.test(term) &&
         (item.words.some((word) => nearMatch(term, word, terms.length > 1)) ||
            (terms.length === 1 && term.length >= 5 && nearMatch(term, item.joined, false)))
      )
         score += 10;
      else return 0;
   }
   return score / terms.length;
}

/**
 * Finds the best match across a title's available names.
 * @param names Indexed title spellings.
 * @param query Indexed search input.
 * @param year Release or first air year.
 * @param details Optional library metadata words.
 * @returns The strongest relevance score or zero.
 */
export function titleScore(names: Phrase[], query: Phrase, year: string, details: string[] = []) {
   if (!query.title) return 0;
   return Math.max(...names.map((name) => relevance(name, query, year, details)));
}

/**
 * Ranks direct catalog hits and adds relevant matches from broader sources.
 * @param text Current search input.
 * @param direct Provider results, including translated and alternative titles.
 * @param candidates Additional titles to check against the query.
 * @returns Unique titles in relevance order, preserving source order for ties.
 */
export function rankTitles(text: string, direct: Film[], candidates: Film[]) {
   const query = indexPhrase(text);
   const seen = new Set<string>();
   const matches: { movie: Film; score: number }[] = [];
   for (const [index, movie] of [...direct, ...candidates].entries()) {
      const id = libraryKey(movie);
      if (seen.has(id)) continue;
      seen.add(id);
      const score = titleScore(titleNames(movie), query, movie.year);
      if (score || index < direct.length) matches.push({ movie, score });
   }
   return matches.sort((a, b) => b.score - a.score).map(({ movie }) => movie);
}

/**
 * Selects broader queries when the full title has no matches.
 * @param text Original catalog search input.
 * @returns Up to two distinct queries for candidate retrieval.
 */
export function searchAlternatives(text: string) {
   const { title, words } = indexPhrase(text);
   const alternatives = new Set<string>();
   const withoutYear = words.filter((word) => !/^(?:18|19|20)\d{2}$/.test(word));
   if (withoutYear.length && withoutYear.length !== words.length) {
      alternatives.add(withoutYear.join(' '));
   }
   if (title !== text.toLowerCase()) alternatives.add(title);
   if (words.length > 1) {
      for (const word of withoutYear.sort((a, b) => b.length - a.length)) {
         if (word.length >= 3) alternatives.add(word);
      }
      alternatives.add(words.join(''));
   } else if (title.length >= 4 && !/\d/.test(title)) {
      alternatives.add(title.slice(0, Math.min(6, Math.ceil(title.length * 0.6))));
      alternatives.add(title.slice(0, 3));
   }
   alternatives.delete('');
   return [...alternatives].slice(0, 2);
}
