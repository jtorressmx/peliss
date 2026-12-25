import { personalRating } from '@/src/activity';
import {
   type Catalog,
   catalogs,
   compareTags,
   completedSeries,
   type Entry,
   type Film,
   gridColumns,
   isWatching,
   type Library,
   libraryKey,
   normalize,
   seriesWatchDate,
   viewingCategories,
} from '@/src/model';
import { indexPhrase, searchPhrase, titleNames, titleScore } from '@/src/search';
import type { List } from '@/src/session';
import { type TmdbLibraryEntry, tmdbScore } from '@/src/tmdb';

export type LibraryFilter = { genres: string[]; tags: string[] };
export const defaultLibraryFilter: LibraryFilter = { genres: [], tags: [] };

/**
 * Combines TMDB activity while preserving unresolvable local edits.
 * @param current Saved library.
 * @param incoming Ratings and list memberships from TMDB.
 * @param updated Time assigned to restored changes.
 * @param accountId Linked TMDB account providing the activity.
 * @returns The merged library, or the same library when it already has these values.
 */
export function mergeTmdbLibrary(
   current: Library,
   incoming: readonly TmdbLibraryEntry[],
   updated: number,
   accountId: number
): Library {
   let next = current;
   for (const item of incoming) {
      const id = libraryKey(item.movie);
      const existing = current[id];
      const favorite = !!existing?.favorite || item.favorite;
      const pending =
         !!existing?.pending ||
         (item.pending && !existing?.viewing && !completedSeries(existing?.progress));
      const tmdbRating = item.tmdbRating ?? existing?.tmdbRating;
      const record = existing?.viewing ?? existing?.progress;
      const localScore = tmdbScore(record?.rating ?? null);
      const previousSync = existing?.tmdbRatingSync;
      const remoteScore = item.tmdbRating;
      const takeRemote =
         remoteScore !== undefined &&
         localScore !== null &&
         localScore !== remoteScore &&
         !record?.ratingLocalOnly &&
         previousSync?.accountId === accountId &&
         localScore === previousSync.score;
      const reconciled =
         remoteScore !== undefined &&
         !record?.ratingLocalOnly &&
         (localScore === null || localScore === remoteScore || takeRemote);
      const ratingSync =
         reconciled && (previousSync?.accountId !== accountId || previousSync.score !== remoteScore)
            ? { accountId, score: remoteScore }
            : previousSync;
      if (
         existing &&
         favorite === existing.favorite &&
         pending === existing.pending &&
         tmdbRating === existing.tmdbRating &&
         ratingSync === previousSync &&
         !takeRemote
      )
         continue;
      if (next === current) next = { ...current };
      next[id] = {
         ...existing,
         movie: existing?.movie ?? item.movie,
         favorite,
         pending,
         tmdbRating,
         tmdbRatingSync: ratingSync,
         ...(takeRemote &&
            existing?.viewing && { viewing: { ...existing.viewing, rating: remoteScore } }),
         ...(takeRemote &&
            existing?.progress && { progress: { ...existing.progress, rating: remoteScore } }),
         updated,
      };
   }
   return next;
}

type IndexedTitle = {
   entry: Entry;
   names: ReturnType<typeof titleNames>;
   details: string[];
   tags: { key: string; label: string }[];
};

const indexedEntries = new WeakMap<Entry, IndexedTitle>();
const libraryIndexes = new WeakMap<Library, ReturnType<typeof buildLibraryIndex>>();

/**
 * Reuses the searchable metadata of an unchanged journal entry.
 * @param entry Saved record to index.
 * @returns Search terms and normalized personal tags for this record.
 */
function indexEntry(entry: Entry) {
   const cached = indexedEntries.get(entry);
   if (cached) return cached;
   const { movie, viewing } = entry;
   const genres = movie.genres ?? [movie.genre];
   const details = [movie.director, movie.cast, ...genres, ...(viewing?.categories ?? [])];
   const indexed = {
      entry,
      names: titleNames(movie),
      details: searchPhrase(details.join(' ')).split(' '),
      tags: viewingCategories(movie, viewing?.categories).personal.map((tag) => ({
         key: normalize(tag),
         label: tag.trim(),
      })),
   };
   indexedEntries.set(entry, indexed);
   return indexed;
}

/**
 * Prepares saved titles and their available filters for repeated searches.
 * @param library Local journal including removed entries.
 * @returns Searchable titles, media types, genres and personal tags present in the library.
 */
function buildLibraryIndex(library: Library) {
   const titles: IndexedTitle[] = [];
   const genres = new Set<string>();
   const tags = new Map<string, string>();
   const media = new Set<Catalog>();
   for (const entry of Object.values(library)) {
      const { movie, viewing, progress, favorite, liked, pending } = entry;
      if (
         !viewing &&
         !completedSeries(progress) &&
         !isWatching(entry) &&
         !favorite &&
         !liked &&
         !pending &&
         entry.tmdbRating === undefined
      )
         continue;
      if (!movie.title.trim()) continue;
      media.add(movie.media === 'tv' ? 'Series' : 'Películas');
      const names = movie.genres ?? [movie.genre];
      for (const genre of names) {
         if (genre && genre !== 'Cine' && genre !== 'Serie') genres.add(genre);
      }
      const indexed = indexEntry(entry);
      for (const { key, label } of indexed.tags) {
         if (key && !tags.has(key)) tags.set(key, label);
      }
      titles.push(indexed);
   }
   return {
      titles,
      media,
      genres: [...genres].sort((a, b) => a.localeCompare(b, 'es')),
      tags: [...tags.values()].sort(compareTags),
   };
}

/**
 * Shares a search index across screens reading the same library snapshot.
 * @param library Immutable journal entries for the current account.
 * @returns The titles and filters available in this snapshot.
 */
export function indexLibrary(library: Library) {
   const cached = libraryIndexes.get(library);
   if (cached) return cached;
   const index = buildLibraryIndex(library);
   libraryIndexes.set(library, index);
   return index;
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
   const query = indexPhrase(phrase);
   const matches: { entry: Entry; rank: number; date: number }[] = [];
   for (const item of titles) {
      const { entry } = item;
      const { movie, viewing, progress, favorite, liked, pending, updated } = entry;
      if (catalog && (catalog === 'Series') !== (movie.media === 'tv')) continue;
      if (list === 'Vistas' && !viewing && !completedSeries(progress)) continue;
      if (list === 'Favoritas' && !favorite) continue;
      if (list === 'Me gusta' && !liked) continue;
      if (list === 'Por ver' && !pending) continue;
      const rank = phrase ? titleScore(item.names, query, movie.year, item.details) : 1;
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
   const firstDay = a?.rewatches.at(-1) ?? a?.date ?? seriesWatchDate(first.progress) ?? '';
   const secondDay = b?.rewatches.at(-1) ?? b?.date ?? seriesWatchDate(second.progress) ?? '';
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
   const seriesPriority = new Map(
      entries
         .filter(({ movie }) => movie.media === 'tv')
         .map(({ movie, favorite, liked }) => [libraryKey(movie), favorite ? 2 : liked ? 1 : 0])
   );

   /**
    * Orders series by preference while keeping the original order on ties.
    * @param movies Series in their normal shelf order.
    * @returns The same series ordered by preference.
    */
   function prioritize(movies: Film[]) {
      return movies.sort(
         (a, b) =>
            (seriesPriority.get(libraryKey(b)) ?? 0) - (seriesPriority.get(libraryKey(a)) ?? 0)
      );
   }

   for (const catalog of catalogs) {
      const series = catalog === 'Series';
      const pending: Film[] = [];
      const watched: Entry[] = [];
      const completed: Entry[] = [];
      const watching: Film[] = [];
      const favorites: Film[] = [];
      const liked: Film[] = [];
      const rated: Film[] = [];
      for (const entry of entries) {
         if ((entry.movie.media === 'tv') !== series) continue;
         if (completedSeries(entry.progress)) completed.push(entry);
         else if (entry.viewing) watched.push(entry);
         else if (isWatching(entry)) watching.push(entry.movie);
         else if (entry.pending) pending.push(entry.movie);
         else if (entry.favorite) favorites.push(entry.movie);
         else if (entry.liked) liked.push(entry.movie);
         else if (entry.tmdbRating !== undefined) rated.push(entry.movie);
      }
      const history = watched.sort(latestFirst).map(({ movie }) => movie);
      const finished = completed.sort(latestFirst).map(({ movie }) => movie);
      if (series && media !== 'Series') {
         const movies = [
            ...watching,
            ...history,
            ...finished,
            ...pending,
            ...favorites,
            ...liked,
            ...rated,
         ];
         if (movies.length) shelves.push({ title: catalog, movies: prioritize(movies) });
         continue;
      }
      if (watching.length) shelves.push({ title: 'Series', movies: watching });
      if (pending.length) {
         shelves.push({
            title: catalog + ' por ver',
            pending: catalog,
            movies: series ? prioritize(pending) : pending,
         });
      }
      if (history.length) {
         shelves.push({
            title: 'Películas vistas',
            movies: series ? prioritize(history) : history,
            viewedFilms: !series,
         });
      }
      if (finished.length) {
         shelves.push({ title: 'Series completadas', movies: prioritize(finished) });
      }
      if (favorites.length) shelves.push({ title: catalog + ' favoritas', movies: favorites });
      if (liked.length) shelves.push({ title: 'Series que te gustan', movies: liked });
      if (rated.length) shelves.push({ title: catalog + ' calificadas en TMDB', movies: rated });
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
   | { key: string; kind: 'titles'; movies: Film[]; title?: string }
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
      const initial = shelfPageSize + (viewedFilms ? 2 * gridColumns : 0);
      const limit = Math.min(limits.get(title) ?? initial, movies.length);
      for (let i = 0; i < limit; i += gridColumns) {
         rows.push({
            key: title + i,
            kind: 'titles',
            title: i === 0 ? title : undefined,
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
 * @param movies Eligible titles from a catalog or watchlist.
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
