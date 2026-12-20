import { personalRating } from '@/src/activity';
import {
   type Catalog,
   catalogs,
   type Entry,
   type Film,
   gridColumns,
   type Library,
   normalize,
} from '@/src/model';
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

type Shelf = { title: string; movies: Film[]; pending?: Catalog; viewedFilms?: boolean };

/**
 * Orders recorded views by their latest known day, then by journal time.
 * @param first First viewed film or started series.
 * @param second Second viewed film or started series.
 * @returns A descending comparison, placing unknown days last.
 */
function latestFirst(first: Entry, second: Entry) {
   const a = first.viewing;
   const b = second.viewing;
   const firstDay = a?.rewatches.at(-1) ?? a?.date ?? '';
   const secondDay = b?.rewatches.at(-1) ?? b?.date ?? '';
   if (firstDay !== secondDay) return firstDay > secondDay ? -1 : 1;
   return (b?.saved ?? second.progress?.saved ?? 0) - (a?.saved ?? first.progress?.saved ?? 0);
}

/**
 * Groups matching records without duplicating favorites or mixing media.
 * @param entries Saved records ordered by their latest update.
 * @param media Active catalog filter, if selected.
 * @returns Nonempty shelves, with movie shelves first.
 */
export function libraryShelves(entries: Entry[], media?: Catalog) {
   const shelves: Shelf[] = [];
   for (const catalog of catalogs) {
      const series = catalog === 'Series';
      const pending: Film[] = [];
      const watched: Entry[] = [];
      const favorites: Film[] = [];
      for (const entry of entries) {
         if ((entry.movie.media === 'tv') !== series) continue;
         if (entry.viewing || entry.progress) watched.push(entry);
         else if (entry.pending) pending.push(entry.movie);
         else if (entry.favorite) favorites.push(entry.movie);
      }
      const history = watched.sort(latestFirst).map(({ movie }) => movie);
      if (series && media !== 'Series') {
         const movies = [...history, ...pending, ...favorites];
         if (movies.length) shelves.push({ title: catalog, movies });
         continue;
      }
      if (pending.length) {
         shelves.push({ title: catalog + ' por ver', pending: catalog, movies: pending });
      }
      if (history.length) {
         shelves.push({
            title: series ? catalog : 'Películas vistas',
            movies: history,
            viewedFilms: !series,
         });
      }
      if (favorites.length) shelves.push({ title: catalog + ' favoritas', movies: favorites });
   }
   return shelves;
}

/**
 * Groups ranking candidates by the strongest available personal preference.
 * @param entries Matching titles in search or recency order.
 * @returns Nonempty groups with each title assigned once.
 */
export function favoriteGroups(entries: Entry[]) {
   const favorites: Entry[] = [];
   const rated: Entry[] = [];
   const pending: Entry[] = [];
   const unrated: Entry[] = [];
   for (const entry of entries) {
      if (entry.favorite) favorites.push(entry);
      else if (personalRating(entry) !== undefined) rated.push(entry);
      else if (entry.pending) pending.push(entry);
      else unrated.push(entry);
   }
   rated.sort((a, b) => (personalRating(b) ?? 0) - (personalRating(a) ?? 0));
   return [
      { title: 'Favoritas', entries: favorites },
      { title: 'Mejor calificadas', entries: rated },
      { title: 'Por ver', entries: pending },
      { title: 'Sin calificar', entries: unrated },
   ].filter((group) => group.entries.length > 0);
}

export const shelfPageSize = 6;
type ShelfRow =
   | { key: string; kind: 'pending'; title: string; catalog: Catalog; movies: Film[] }
   | { key: string; kind: 'heading'; title: string }
   | { key: string; kind: 'titles'; movies: Film[] }
   | { key: string; kind: 'more'; title: string; nextLimit: number };

/**
 * Builds independently paged rows for a virtualized library.
 * @param shelves Ordered groups of library titles.
 * @param limits Visible title counts keyed by shelf.
 * @returns The ordered rows for the grid.
 */
export function shelfRows(shelves: Shelf[], limits: ReadonlyMap<string, number>) {
   const rows: ShelfRow[] = [];
   for (const { title, pending, movies, viewedFilms } of shelves) {
      if (pending) {
         rows.push({ key: title, kind: 'pending', title, catalog: pending, movies });
         continue;
      }
      rows.push({ key: title, kind: 'heading', title });
      const initial = shelfPageSize + (viewedFilms ? 2 * gridColumns : 0);
      const limit = Math.min(limits.get(title) ?? initial, movies.length);
      for (let i = 0; i < limit; i += gridColumns) {
         rows.push({
            key: title + i,
            kind: 'titles',
            movies: movies.slice(i, Math.min(i + gridColumns, limit)),
         });
      }
      if (limit < movies.length)
         rows.push({ key: title + '-more', kind: 'more', title, nextLimit: limit + shelfPageSize });
   }
   return rows;
}

/**
 * Builds a poster reel from the current title to a uniformly selected title.
 * @param movies Eligible titles from one watchlist.
 * @param previous Last winner to exclude from a repeat draw.
 * @returns The reel and winning index, or nothing without a choice.
 */
export function drawWheel(movies: Film[], previous?: number) {
   const count = movies.length;
   if (count < 2) return undefined;
   const start = previous ?? 0;
   const distance =
      previous === undefined
         ? Math.floor(Math.random() * count)
         : 1 + Math.floor(Math.random() * (count - 1));
   const winner = (start + distance) % count;
   const steps = count <= 12 ? Math.ceil(12 / count) * count + distance : 18;
   const posters = Array.from({ length: steps + 3 }, (_, index) => {
      const offset = index - 1;
      const origin = offset < steps / 2 ? start : winner - steps;
      return movies[(((origin + offset) % count) + count) % count];
   });
   return { posters, winner, steps };
}
