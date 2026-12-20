import { type Catalog, type Entry, type Library, normalize } from '@/src/model';
import type { List } from '@/src/session';

type IndexedTitle = {
   entry: Entry;
   title: string;
   joined: string;
   words: string[];
   details: string[];
};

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
 * Prepares saved titles and their available filters for repeated searches.
 * @param library Local journal including removed entries.
 * @returns Searchable titles and the media and genres present in the library.
 */
export function indexLibrary(library: Library) {
   const titles: IndexedTitle[] = [];
   const genres = new Set<string>();
   const media = new Set<Catalog>();
   for (const entry of Object.values(library)) {
      const { movie, viewing, progress, favorite, pending } = entry;
      if (!viewing && !progress && !favorite && !pending) continue;
      media.add(movie.media === 'tv' ? 'Series' : 'Películas');
      const names = movie.genres ?? [movie.genre];
      for (const genre of names) {
         if (genre && genre !== 'Cine' && genre !== 'Serie') genres.add(genre);
      }
      const title = searchPhrase(movie.title);
      const details = [movie.director, movie.cast, ...names, ...(viewing?.categories ?? [])];
      titles.push({
         entry,
         title,
         joined: title.split(' ').join(''),
         words: title.split(' '),
         details: searchPhrase(details.join(' ')).split(' '),
      });
   }
   return { titles, media, genres: [...genres].sort((a, b) => a.localeCompare(b, 'es')) };
}

/**
 * Checks for one missing, extra, substituted or transposed letter.
 * @param term Typed fragment.
 * @param word Candidate title word.
 * @param multiple Whether other terms narrow the search.
 * @returns Whether the word or prefix differs by at most one edit.
 */
function nearMatch(term: string, word: string, multiple: boolean) {
   if (term.length > word.length + 1) return false;
   if (!multiple && word.length < 4) return false;
   if (word.length > term.length + 1 && !word.startsWith(term.slice(0, 2))) return false;
   let i = 0;
   while (i < term.length && term[i] === word[i]) i++;
   const rest = term.slice(i + 1);
   return (
      word.startsWith(rest, i) ||
      word.startsWith(rest, i + 1) ||
      word.startsWith(term.slice(i), i + 1) ||
      (term[i] === word[i + 1] &&
         term[i + 1] === word[i] &&
         word.startsWith(term.slice(i + 2), i + 2))
   );
}

/**
 * Ranks a match, requiring every fragment to contribute.
 * @param item Indexed library title.
 * @param phrase Normalized query.
 * @param joined Query without spaces.
 * @param terms Individual query fragments.
 * @returns A relevance score or zero for an unrelated title.
 */
function relevance(item: IndexedTitle, phrase: string, joined: string, terms: string[]) {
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
      else if (term.length >= 3 && item.entry.movie.year.startsWith(term)) score += 30;
      else if (
         term.length >= (terms.length > 1 ? 2 : 3) &&
         item.details.some((word) => word.startsWith(term))
      )
         score += 20;
      else if (
         term.length >= 4 &&
         !/\d/.test(term) &&
         item.words.some((word) => nearMatch(term, word, terms.length > 1))
      )
         score += 10;
      else return 0;
   }
   return score / terms.length;
}

/**
 * Searches a saved list and applies its chronological order to relevance ties.
 * @param titles Indexed entries.
 * @param phrase Normalized search input.
 * @param list Selected journal list.
 * @param catalog Optional media restriction.
 * @returns Matching entries in display order.
 */
export function searchLibrary(
   titles: IndexedTitle[],
   phrase: string,
   list: List,
   catalog?: Catalog
) {
   const terms = phrase.split(' ');
   const joined = terms.join('');
   const matches: { entry: Entry; rank: number; date: number }[] = [];
   for (const item of titles) {
      const { entry } = item;
      const { movie, viewing, progress, favorite, pending, updated } = entry;
      if (catalog && (catalog === 'Series') !== (movie.media === 'tv')) continue;
      if (list === 'Vistas' && !viewing && !progress) continue;
      if (list === 'Favoritas' && !favorite) continue;
      if (list === 'Por ver' && !pending) continue;
      const rank = phrase ? relevance(item, phrase, joined, terms) : 1;
      if (!rank) continue;
      const date = list === 'Vistas' ? (viewing?.saved ?? progress?.saved ?? updated) : updated;
      matches.push({ entry, rank, date });
   }
   return matches.sort((a, b) => b.rank - a.rank || b.date - a.date).map(({ entry }) => entry);
}
