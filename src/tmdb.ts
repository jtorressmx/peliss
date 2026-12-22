import { z } from 'zod';

import {
   readTitleGroup,
   restoreCatalogPages,
   saveCatalogPage,
   savedCatalogPage,
} from '@/src/catalog-cache';
import { readCredential, sessionKey, writeCredential } from '@/src/credentials';
import {
   type Catalog,
   catalogs,
   documentaryGenre,
   type Entry,
   type Film,
   filmSchema,
   isCatalogTitle,
   type Library,
   libraryKey,
   personSchema,
   referenceSchema,
} from '@/src/model';
import { rankTitles, searchAlternatives } from '@/src/search';
import { type Account, currentAccount, saveAutoRatings, saveTmdbSync, scoped } from '@/src/storage';

const genres: Record<number, string> = {
   28: 'Acción',
   12: 'Aventura',
   16: 'Animación',
   35: 'Comedia',
   80: 'Crimen',
   99: documentaryGenre,
   18: 'Drama',
   10751: 'Familia',
   14: 'Fantasía',
   36: 'Historia',
   27: 'Terror',
   10402: 'Música',
   9648: 'Misterio',
   10749: 'Romance',
   878: 'Ciencia ficción',
   10770: 'Televisión',
   53: 'Suspenso',
   10752: 'Bélica',
   37: 'Western',
};
const tvGenres: Record<number, string> = {
   16: 'Animación',
   18: 'Drama',
   35: 'Comedia',
   37: 'Western',
   80: 'Crimen',
   99: documentaryGenre,
   9648: 'Misterio',
   10751: 'Familia',
   10759: 'Acción y aventura',
   10762: 'Infantil',
   10763: 'Noticias',
   10764: 'Reality',
   10765: 'Ciencia ficción y fantasía',
   10766: 'Telenovela',
   10767: 'Entrevistas',
   10768: 'Guerra y política',
};
const summary = z.object({
   id: z.number(),
   title: z.string(),
   original_title: z.string().optional(),
   original_language: z.string().optional(),
   release_date: z.string().nullish(),
   genre_ids: z.array(z.number()).default([]),
   vote_average: z.number().default(0),
   poster_path: z.string().nullish(),
   backdrop_path: z.string().nullish(),
   overview: z.string().nullish(),
});
const seriesSummary = summary
   .omit({ title: true, original_title: true, release_date: true })
   .extend({
      name: z.string(),
      original_name: z.string().optional(),
      first_air_date: z.string().nullish(),
   })
   .transform(({ name, original_name, first_air_date, ...item }) => ({
      ...item,
      title: name,
      original_title: original_name,
      release_date: first_air_date ?? undefined,
   }));
const movieList = z.object({ results: z.array(z.unknown()) });
const pageCount = z.object({ total_pages: z.number().int().nonnegative() });
const ratedMovie = z.object({
   id: z.number().int().positive(),
   rating: z.number().min(0.5).max(10),
});
const favoriteMovie = ratedMovie.pick({ id: true });
const details = z.object({
   belongs_to_collection: referenceSchema.nullish(),
   runtime: z.number().nullable(),
   credits: z.object({
      cast: z.array(personSchema),
      crew: z.array(personSchema.extend({ job: z.string() })),
   }),
});
const seriesDetails = details.pick({ credits: true }).extend({
   created_by: z.array(personSchema),
   episode_run_time: z.array(z.number().int().nonnegative()).optional(),
   last_episode_to_air: z
      .object({
         season_number: z.number().int().nonnegative(),
         episode_number: z.number().int().nonnegative(),
         runtime: z.number().int().nonnegative().nullish(),
      })
      .nullish(),
   seasons: z.array(
      z.object({
         season_number: z.number().int().nonnegative(),
         episode_count: z.number().int().nonnegative(),
      })
   ),
});
const seasonDetails = z.object({
   episodes: z.array(
      z.object({
         episode_number: z.number().int().nonnegative(),
         name: z.string().nullish(),
      })
   ),
});
export class TmdbError extends Error {
   /**
    * Describes a rejected TMDB request.
    * @param code TMDB error code, when provided.
    * @param status HTTP status, when provided.
    * @param reason Failure detected before a provider status could be used.
    * @returns A request error.
    */
   constructor(
      readonly code?: number,
      readonly status?: number,
      readonly reason?: 'timeout' | 'network' | 'response'
   ) {
      super('TMDB request failed');
   }

   /**
    * Checks whether the user session was rejected. Takes no inputs.
    * @returns Whether the session can no longer be used.
    */
   get invalidSession() {
      return this.code === 17 || this.code === 37;
   }
}

export type TmdbProblem =
   'offline' | 'key' | 'timeout' | 'limit' | 'service' | 'network' | 'response';

/**
 * Identifies the recovery category for a catalog or account request.
 * @param error Request failure.
 * @param connected Whether the device reports an internet connection.
 * @returns A safe problem category for the interface.
 */
export function tmdbProblem(error: unknown, connected: boolean): TmdbProblem {
   if (!connected) return 'offline';
   if (error instanceof TmdbError) {
      if (error.reason === 'timeout' || error.status === 504) return 'timeout';
      if (error.reason === 'network') return 'network';
      if (
         error.code === 7 ||
         error.code === 10 ||
         (error.status === 401 && (error.code == null || error.code === 3 || error.code === 14))
      )
         return 'key';
      if (error.status === 429) return 'limit';
      if ((error.status ?? 0) >= 500) return 'service';
   }
   return 'response';
}

type PendingRead = {
   promise: Promise<unknown>;
   controller: AbortController;
   readers: number;
};
type CachedRequest = {
   data?: unknown;
   expires: number;
   pending?: PendingRead;
   titles?: { key: string; catalog: Catalog; movies: Film[] };
};
const cache = new Map<string, CachedRequest>();
const searchTimeout = 7000;
const catalogPageLimit = 500;
const siblingWait = 300;
const catalogLifetime = 15 * 60_000;
const requestSpacing = 200;
const defaultCooldown = 30_000;
let nextRequestAt = 0;
let blockedUntil = 0;
const detailLifetime = 20 * 60_000;
const accountLifetime = 2 * 60_000;
const mexicoReleases = 'region=MX&with_release_type=2%7C3%7C4';
const discover = 'discover/movie?include_adult=false&sort_by=popularity.desc';
const popularInMexico = discover + '&vote_count.gte=500&' + mexicoReleases;
const brazilianMovies = discover + '&with_origin_country=BR&vote_count.gte=50';
export const catalogGenres = {
   Películas: Object.values(genres).filter((genre) => genre !== documentaryGenre),
   Series: Object.values(tvGenres).filter((genre) => genre !== documentaryGenre),
};
export const allGenres = [...new Set([...catalogGenres.Películas, ...catalogGenres.Series])].sort(
   (a, b) => a.localeCompare(b, 'es')
);
export const defaultCatalogFilters: string[] = [];

/**
 * Keeps a shared fetch alive while at least one consumer needs it.
 * @param pending Active request.
 * @param signal Optional cancellation signal for this consumer.
 * @returns A promise for the shared response.
 */
function readPending(pending: PendingRead, signal?: AbortSignal) {
   pending.readers++;
   if (!signal) return pending.promise;
   /**
    * Releases this consumer when cancelled. Takes no inputs.
    * @returns Nothing.
    */
   function release() {
      pending.readers--;
      if (!pending.readers) pending.controller.abort();
   }
   signal.addEventListener('abort', release, { once: true });
   return pending.promise.finally(() => signal.removeEventListener('abort', release));
}

type ReadOptions = { signal?: AbortSignal; deadline?: number };

/**
 * Reuses successful reads and shares identical requests already in progress.
 * @param key Catalog credential.
 * @param route Read-only TMDB endpoint.
 * @param lifetime Cache lifetime in milliseconds.
 * @param refresh Whether to bypass completed cached results.
 * @param options Optional request limits.
 * @param options.signal Cancellation signal for this consumer.
 * @param options.deadline Latest completion time in milliseconds since the epoch.
 * @returns A promise for the resource.
 */
function cachedRequest(
   key: string,
   route: string,
   lifetime: number,
   refresh = false,
   options: ReadOptions = {}
) {
   const { signal, deadline } = options;
   if (signal?.aborted) return Promise.reject(new TmdbError(undefined, undefined, 'network'));
   const id = JSON.stringify([key, route]);
   const previous = cache.get(id);
   if (previous?.pending && !previous.pending.controller.signal.aborted)
      return readPending(previous.pending, signal);
   if (!refresh && previous && previous.expires > Date.now()) {
      cache.delete(id);
      cache.set(id, previous);
      return Promise.resolve(previous.data);
   }
   const remaining = deadline === undefined ? undefined : deadline - Date.now();
   if (remaining !== undefined && remaining <= 0)
      return Promise.reject(new TmdbError(undefined, undefined, 'timeout'));
   const entry: CachedRequest = {
      data: previous?.data,
      expires: previous?.expires ?? 0,
      titles: previous?.titles,
   };
   const controller = new AbortController();
   const promise = request(key, route, undefined, controller, remaining)
      .then(
         (data) => {
            entry.data = data;
            entry.titles = undefined;
            entry.expires = Date.now() + lifetime;
            return data;
         },
         (error: unknown) => {
            if (cache.get(id) === entry && entry.data === undefined) cache.delete(id);
            throw error;
         }
      )
      .finally(() => {
         entry.pending = undefined;
      });
   entry.pending = { promise, controller, readers: 0 };
   cache.delete(id);
   cache.set(id, entry);
   if (cache.size > 64) {
      const oldest = [...cache].find(([, item]) => !item.pending);
      if (oldest) cache.delete(oldest[0]);
   }
   return readPending(entry.pending, signal);
}

/**
 * Reads a TMDB response and preserves its error status when available.
 * @param url TMDB resource URL.
 * @param options Request method, headers and cancellation signal.
 * @returns A promise for the decoded response.
 */
async function fetchTmdb(url: string, options: RequestInit): Promise<unknown> {
   if (options.signal?.aborted) throw new TmdbError(undefined, undefined, 'network');
   const now = Date.now();
   if (blockedUntil > now) throw new TmdbError(undefined, 429);
   const wait = Math.max(0, nextRequestAt - now);
   nextRequestAt = now + wait + requestSpacing;
   if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
   if (options.signal?.aborted) throw new TmdbError(undefined, undefined, 'network');
   if (blockedUntil > Date.now()) throw new TmdbError(undefined, 429);
   const response = await fetch(url, options).catch(() => {
      throw new TmdbError(undefined, undefined, 'network');
   });
   if (!response.ok) {
      if (response.status === 429) {
         const retryAfter = response.headers.get('Retry-After');
         const seconds = Number(retryAfter);
         const now = Date.now();
         const resumeAt = !retryAfter
            ? now + defaultCooldown
            : Number.isFinite(seconds)
              ? now + seconds * 1000
              : Date.parse(retryAfter);
         blockedUntil = Math.max(
            blockedUntil,
            Number.isFinite(resumeAt) && resumeAt > now ? resumeAt : now + defaultCooldown
         );
      }
      const error = z
         .object({ status_code: z.number() })
         .safeParse(await response.json().catch(() => undefined));
      throw new TmdbError(error.data?.status_code, response.status);
   }
   return response.json().catch(() => {
      throw new TmdbError(undefined, response.status, 'response');
   });
}

/**
 * Requests a Spanish catalog resource.
 * @param key Personal read token or API key.
 * @param route Relative endpoint with query parameters.
 * @param payload Optional POST body.
 * @param controller Controller shared with active readers.
 * @param timeoutMs Maximum time to wait in milliseconds.
 * @returns A promise for the response payload.
 */
async function request(
   key: string,
   route: string,
   payload?: Record<string, string | number | boolean>,
   controller = new AbortController(),
   timeoutMs = 10000
): Promise<unknown> {
   const token = key.includes('.');
   const url =
      'https://api.themoviedb.org/3/' +
      route +
      '&language=es-MX' +
      (token ? '' : '&api_key=' + encodeURIComponent(key));
   let timeout: ReturnType<typeof setTimeout> | undefined;
   const interruption = new Promise<never>((_, reject) => {
      timeout = setTimeout(() => {
         reject(new TmdbError(undefined, undefined, 'timeout'));
         controller.abort();
      }, timeoutMs);
   });
   try {
      return await Promise.race([
         interruption,
         fetchTmdb(url, {
            method: payload ? 'POST' : 'GET',
            body: payload ? JSON.stringify(payload) : undefined,
            headers: {
               Accept: 'application/json',
               ...(payload ? { 'Content-Type': 'application/json' } : {}),
               ...(token ? { Authorization: 'Bearer ' + key } : {}),
            },
            signal: controller.signal,
         }),
      ]);
   } finally {
      clearTimeout(timeout);
   }
}

/**
 * Checks catalog access.
 * @param key Candidate credential.
 * @param signal Optional cancellation signal for the connection check.
 * @returns A promise that resolves for valid access.
 */
export async function verify(key: string, signal?: AbortSignal) {
   movieList.parse(await cachedRequest(key, popularInMexico, catalogLifetime, true, { signal }));
}

/**
 * Converts a TMDB title summary into a catalog entry.
 * @param movie Normalized summary from TMDB.
 * @param catalog Selected media catalog.
 * @returns The catalog entry.
 */
function catalogFilm(movie: z.infer<typeof summary>, catalog: Catalog) {
   const tv = catalog === 'Series';
   const names = tv ? tvGenres : genres;
   return filmSchema.safeParse({
      id: movie.id,
      media: tv ? 'tv' : undefined,
      title: movie.title,
      originalTitle: movie.original_title,
      year: movie.release_date?.slice(0, 4) ?? '',
      releaseDate: z.iso.date().safeParse(movie.release_date).data,
      genre: names[movie.genre_ids[0]] ?? (tv ? 'Serie' : 'Cine'),
      genres: movie.genre_ids.map((id) => names[id]).filter(Boolean),
      language: movie.original_language,
      score: movie.vote_average,
      poster: movie.poster_path ?? undefined,
      backdrop: movie.backdrop_path ?? undefined,
      minutes: 0,
      director: '',
      cast: '',
      synopsis: movie.overview ?? '',
   });
}

/**
 * Checks explicit media types while allowing single-type endpoints to omit the field.
 * @param item Raw catalog result.
 * @param catalog Expected media catalog.
 * @returns Whether the item belongs to the requested catalog.
 */
function matchesMedia(item: unknown, catalog: Catalog) {
   return typeof item === 'object' && item !== null && 'media_type' in item
      ? item.media_type === (catalog === 'Series' ? 'tv' : 'movie')
      : true;
}

/**
 * Reads usable titles from a catalog response.
 * @param data Raw title list.
 * @param eligible Optional inclusion rule for valid summaries.
 * @param catalog Selected media catalog.
 * @returns The usable titles in response order.
 */
function catalogMovies(
   data: unknown,
   eligible: (movie: Film) => boolean = () => true,
   catalog: Catalog = 'Películas'
): Film[] {
   const { results } = movieList.parse(data);
   const titles = results.filter((item) => matchesMedia(item, catalog));
   const movies = titles.flatMap((item) => {
      const summaryResult = (catalog === 'Series' ? seriesSummary : summary).safeParse(item);
      if (!summaryResult.success) return [];
      const film = catalogFilm(summaryResult.data, catalog);
      return film.success ? [film.data] : [];
   });
   return movies.filter((movie) => isCatalogTitle(movie) && eligible(movie));
}

type CatalogRoute = { route: string; catalog: Catalog };

/**
 * Resolves regional discovery feeds or unrestricted title searches.
 * @param query Search phrase.
 * @param filters Requested genres.
 * @param media Optional media restriction.
 * @returns Endpoints paired with their media type.
 */
function catalogRoutes(query: string, filters: string[], media?: Catalog): CatalogRoute[] {
   return (media ? [media] : catalogs).flatMap((catalog) => {
      const tv = catalog === 'Series';
      const names = tv ? tvGenres : genres;
      const selected = Object.keys(names).filter((id) => filters.includes(names[Number(id)]));
      if (filters.length && !selected.length) return [];
      if (query) {
         const root = tv ? 'search/tv' : 'search/movie';
         return [
            {
               catalog,
               route:
                  root + '?include_adult=false&query=' + encodeURIComponent(query.toLowerCase()),
            },
         ];
      }
      const suffix = selected.length ? '&with_genres=' + selected.join('%7C') : '';
      const feeds = tv
         ? ['discover/tv?include_adult=false&sort_by=popularity.desc']
         : [discover + '&with_original_language=es', popularInMexico, brazilianMovies];
      return feeds.map((feed) => ({ catalog, route: feed + suffix }));
   });
}

/**
 * Checks the filters against a catalog or locally saved movie.
 * @param movie Movie metadata.
 * @param filters Selected genres.
 * @returns Whether the movie matches the selected filters.
 */
export function matchesCatalogFilters(movie: Film, filters: string[]) {
   return (
      !filters.length || filters.some((genre) => (movie.genres ?? [movie.genre]).includes(genre))
   );
}

/**
 * Reads a cached response without changing its expiry.
 * @param key Catalog credential.
 * @param route TMDB endpoint.
 * @returns The last successful response, if any.
 */
function cachedData(key: string, route: string) {
   return cache.get(JSON.stringify([key, route]))?.data;
}

/**
 * Recognizes popular films from the cached Mexican release and Brazilian feeds.
 * @param key Catalog credential.
 * @returns Movie IDs with regional catalog evidence.
 */
function regionalMovieIds(key: string) {
   const ids = z.object({ id: z.number() });
   return new Set(
      [popularInMexico, brazilianMovies].flatMap((route) => {
         const page = movieList.safeParse(cachedData(key, route));
         return (page.data?.results ?? []).flatMap((item) => {
            const entry = ids.safeParse(item);
            return entry.success ? [entry.data.id] : [];
         });
      })
   );
}

/**
 * Interleaves feeds and removes duplicates without conflating movies and series.
 * @param pages Lists of titles in provider order.
 * @param filters Selected genres.
 * @returns Distinct titles matching the active filters.
 */
function combinedMovies(pages: Film[][], filters: string[]) {
   const result = new Map<string, Film>();
   for (let index = 0; index < Math.max(0, ...pages.map((movies) => movies.length)); index++) {
      for (const movies of pages) {
         const movie = movies[index];
         if (!movie || !matchesCatalogFilters(movie, filters)) continue;
         const id = libraryKey(movie);
         if (!result.has(id)) result.set(id, movie);
      }
   }
   return [...result.values()];
}

/**
 * Collects possible matches from recent requests for the same catalog.
 * @param key Catalog credential.
 * @param query Search phrase.
 * @param filters Selected genres.
 * @param catalog Optional media restriction.
 * @returns Titles available for local comparison.
 */
function recentTitles(key: string, query: string, filters: string[], catalog?: Catalog) {
   const candidates: Film[] = [];
   if (query.length < 3) return candidates;
   const now = Date.now();
   for (const { titles, expires } of cache.values()) {
      if (!titles || titles.key !== key || expires <= now) continue;
      if (catalog && titles.catalog !== catalog) continue;
      candidates.push(...titles.movies.filter((movie) => matchesCatalogFilters(movie, filters)));
   }
   return candidates;
}

/**
 * Looks up direct results and related titles from recent catalog requests.
 * @param key Catalog credential.
 * @param query Search phrase.
 * @param filters Selected genres.
 * @param catalog Optional media restriction.
 * @returns Cached titles or undefined when no usable result is available.
 */
export function cachedMovies(key: string, query: string, filters: string[], catalog?: Catalog) {
   const pages = catalogRoutes(query, filters, catalog).flatMap(({ route }) => {
      const movies =
         savedCatalogPage(route, true)?.movies ??
         cache.get(JSON.stringify([key, route]))?.titles?.movies;
      return movies ? [movies] : [];
   });
   const direct = combinedMovies(pages, filters);
   if (!query) return pages.length ? direct : undefined;
   const related = direct.length
      ? []
      : searchAlternatives(query).flatMap((term) =>
           catalogRoutes(term, filters, catalog).flatMap(({ route }) =>
              (savedCatalogPage(route, true)?.movies ?? []).filter((movie) =>
                 matchesCatalogFilters(movie, filters)
              )
           )
        );
   const matches = rankTitles(query, direct, [
      ...recentTitles(key, query, filters, catalog),
      ...related,
   ]);
   return pages.length || matches.length ? matches : undefined;
}

/**
 * Checks whether an active catalog query has expired pages.
 * @param query Search phrase or an empty string for discovery.
 * @param filters Selected genres.
 * @param catalog Optional media restriction.
 * @returns Whether the query needs to be revalidated.
 */
export function catalogNeedsRefresh(query: string, filters: string[], catalog?: Catalog) {
   return catalogRoutes(query, filters, catalog).some(({ route }) => !savedCatalogPage(route));
}

/**
 * Decodes one catalog page and retains its titles for subsequent searches.
 * @param key Catalog credential.
 * @param target Endpoint to read.
 * @param target.route Catalog route without pagination.
 * @param target.catalog Media type for decoding.
 * @param refresh Whether to bypass a completed request.
 * @param limits Request limits.
 * @param limits.signal Optional consumer cancellation signal.
 * @param limits.deadline Optional latest completion time in epoch milliseconds.
 * @param page Optional additional results page.
 * @param newerThan Earliest acceptable cached page timestamp.
 * @returns A promise for the decoded titles.
 */
async function catalogPage(
   key: string,
   target: CatalogRoute,
   refresh: boolean,
   limits: ReadOptions,
   page?: number,
   newerThan = 0
) {
   const { catalog } = target;
   const route = page ? target.route + '&page=' + page : target.route;
   if (limits.signal?.aborted) throw new TmdbError(undefined, undefined, 'network');
   const saved = !refresh && savedCatalogPage(route, false, newerThan);
   if (saved) return saved.movies;
   const data = await cachedRequest(key, route, catalogLifetime, refresh || newerThan > 0, limits);
   const id = JSON.stringify([key, route]);
   const entry = cache.get(id);
   if (entry?.data === data && entry?.titles) return entry.titles.movies;
   try {
      const movies = catalogMovies(data, undefined, catalog);
      if (!page && entry && entry.data === data) entry.titles = { key, catalog, movies };
      saveCatalogPage(route, movies, pageCount.safeParse(data).data?.total_pages ?? 1);
      return movies;
   } catch {
      if (entry && entry.data === data) cache.delete(id);
      throw new TmdbError(undefined, undefined, 'response');
   }
}

export type CatalogStage = 'searching' | 'similar';
type CatalogOptions = {
   signal?: AbortSignal;
   refresh?: boolean;
   onProgress?: (movies: Film[], stage: CatalogStage) => void;
};

/**
 * Publishes each available set of titles without waiting for slower catalogs.
 * @param key Catalog credential.
 * @param query Search phrase or an empty string for discovery.
 * @param filters Selected genres.
 * @param catalog Optional media restriction.
 * @param options Request settings.
 * @param options.signal Cancels obsolete reads.
 * @param options.refresh Whether to bypass completed requests.
 * @param options.onProgress Receives current titles and the active search stage.
 * @returns A promise for unique matching titles in relevance order.
 */
export async function findMovies(
   key: string,
   query: string,
   filters: string[],
   catalog?: Catalog,
   options: CatalogOptions = {}
): Promise<Film[]> {
   const { signal, refresh = false, onProgress } = options;
   await restoreCatalogPages();
   if (signal?.aborted) return [];
   const routes = catalogRoutes(query, filters, catalog);
   const limits = { signal, deadline: query ? Date.now() + searchTimeout : undefined };
   const saved = cachedMovies(key, query, filters, catalog);
   if (saved?.length) onProgress?.(saved, 'searching');
   const pages: Film[][] = routes.map(() => []);
   const requests = routes.map((target) => catalogPage(key, target, refresh, limits));
   const directDone = Promise.allSettled(requests);
   const candidates = query
      ? rankTitles(query, [], recentTitles(key, query, filters, catalog))
      : [];
   let movies = candidates;
   let matched = false;
   let broadening = false;

   /**
    * Merges titles in source order without reshuffling the visible grid between requests.
    * @param index Position of the feed in the original request.
    * @param titles Matching titles from that feed.
    * @returns Nothing.
    */
   function publish(index: number, titles: Film[]) {
      if (signal?.aborted || !titles.length) return;
      pages[index] = titles;
      matched = true;
      const direct = combinedMovies(pages, filters);
      movies = query ? rankTitles(query, direct, candidates) : direct;
   }

   const responses = await Promise.allSettled(
      requests.map(async (request, index) => {
         const direct = await request;
         if (signal?.aborted) return;
         const titles = direct.filter((movie) => matchesCatalogFilters(movie, filters));
         if (titles.length || !query) {
            publish(index, titles);
            return;
         }
         if (matched || query.trim().length < 4) return;
         const alternatives = searchAlternatives(query);
         if (!alternatives.length) return;
         if (routes.length > 1) {
            await Promise.race([
               directDone,
               new Promise((resolve) => setTimeout(resolve, siblingWait)),
            ]);
         }
         for (const term of alternatives) {
            if (signal?.aborted || matched) return;
            if (!broadening) {
               broadening = true;
               onProgress?.(movies, 'similar');
            }
            const [broader] = catalogRoutes(term, filters, routes[index].catalog);
            const page = await catalogPage(key, broader, refresh, limits);
            if (signal?.aborted) return;
            const eligible = page.filter((movie) => matchesCatalogFilters(movie, filters));
            publish(index, rankTitles(query, [], eligible));
         }
      })
   );
   const failed =
      responses.find(
         (result): result is PromiseRejectedResult =>
            result.status === 'rejected' && tmdbProblem(result.reason, true) === 'limit'
      ) ?? responses.find((result) => result.status === 'rejected');
   if (failed && (!matched || onProgress)) {
      if (matched) onProgress?.(movies, 'searching');
      throw failed.reason;
   }
   return movies;
}

export type NextSearchPage = (
   signal?: AbortSignal
) => Promise<{ movies: Film[]; next?: NextSearchPage }>;

/**
 * Prepares on-demand requests for additional discovery or search pages.
 * @param key Catalog credential.
 * @param query Search phrase.
 * @param filters Selected genres.
 * @param catalog Optional media restriction.
 * @param newerThan Earliest acceptable save time for subsequent pages.
 * @returns A loader for the next page, or undefined at the end of the results.
 */
export function nextSearchPage(
   key: string,
   query: string,
   filters: string[],
   catalog?: Catalog,
   newerThan = 0
): NextSearchPage | undefined {
   const feeds = catalogRoutes(query, filters, catalog).map(({ route, catalog }) => ({
      route,
      catalog,
      pages: Math.min(
         catalogPageLimit,
         savedCatalogPage(route, true)?.total ??
            pageCount.safeParse(cachedData(key, route)).data?.total_pages ??
            1
      ),
   }));

   /**
    * Selects the feeds that still have titles to load.
    * @param number Requested page number.
    * @returns A page loader or undefined when all feeds are exhausted.
    */
   function loader(number: number): NextSearchPage | undefined {
      const routes = feeds.filter(({ pages }) => pages >= number);
      if (!routes.length) return undefined;
      return async (signal) => {
         const limits = { signal, deadline: Date.now() + searchTimeout };
         const pages = await Promise.all(
            routes.map((target) => catalogPage(key, target, false, limits, number, newerThan))
         );
         return { movies: combinedMovies(pages, filters), next: loader(number + 1) };
      };
   }
   return loader(2);
}

/**
 * Reads the recent pages from a movie list on a linked account.
 * @param key Catalog credential.
 * @param route Account list endpoint and session query.
 * @param item Schema for each movie's account data.
 * @param signal Cancels the remaining account pages.
 * @returns A promise for the entries on the available recent pages.
 */
async function accountMovies<T extends z.ZodType>(
   key: string,
   route: string,
   item: T,
   signal: AbortSignal
) {
   const page = z.object({ results: z.array(item), total_pages: z.number().int().nonnegative() });
   /**
    * Loads one page of account activity.
    * @param number One-based page number.
    * @returns A promise for the validated page.
    */
   async function loadPage(number: number) {
      return page.parse(
         await cachedRequest(key, route + '&page=' + number, accountLifetime, false, { signal })
      );
   }
   const first = await loadPage(1);
   const remaining = await Promise.allSettled(
      [2, 3].filter((number) => number <= first.total_pages).map(loadPage)
   );
   return [
      ...first.results,
      ...remaining.flatMap((result) => (result.status === 'fulfilled' ? result.value.results : [])),
   ];
}

/**
 * Reads favorites and ratings with the existing TMDB account session.
 * @param key Catalog credential.
 * @param signal Cancels the account and activity requests.
 * @returns A promise for the recent account activity, or null without account access.
 */
export async function accountMovieActivity(key: string, signal: AbortSignal) {
   const sessionName = scoped(sessionKey, await currentAccount());
   const session = await readCredential(sessionName);
   if (!session) return null;
   const query = '?session_id=' + encodeURIComponent(session);
   const account = z
      .object({ id: z.number().int().positive() })
      .parse(await cachedRequest(key, 'account' + query, accountLifetime, false, { signal }));
   const root = 'account/' + account.id + '/';
   const options = query + '&sort_by=created_at.desc';
   const [favorites, rated] = await Promise.allSettled([
      accountMovies(key, root + 'favorite/movies' + options, favoriteMovie, signal),
      accountMovies(key, root + 'rated/movies' + options, ratedMovie, signal),
   ]);
   return {
      favorites: favorites.status === 'fulfilled' ? favorites.value : [],
      rated: rated.status === 'fulfilled' ? rated.value : [],
   };
}

export type TmdbLibraryEntry = Pick<Entry, 'movie' | 'favorite' | 'pending' | 'tmdbRating'>;
type TmdbList = 'rated' | 'favorite' | 'watchlist';
const accountLists: TmdbList[] = ['rated', 'favorite', 'watchlist'];

/**
 * Reads all pages for one media type and account list.
 * @param key Catalog credential.
 * @param route Account list endpoint with session query.
 * @param catalog Media type of the results.
 * @param list Account list being read.
 * @param signal Cancels this operation.
 * @returns The titles and their account values.
 */
async function readAccountList(
   key: string,
   route: string,
   catalog: Catalog,
   list: TmdbList,
   signal: AbortSignal
) {
   const pageSchema = movieList.extend(pageCount.shape);
   const schema = catalog === 'Series' ? seriesSummary : summary;
   const entries: TmdbLibraryEntry[] = [];
   let totalPages = 1;
   for (let page = 1; page <= totalPages; page++) {
      const data = pageSchema.parse(
         await cachedRequest(key, route + '&page=' + page, accountLifetime, true, { signal })
      );
      totalPages = data.total_pages;
      for (const item of data.results) {
         const parsed = schema.parse(item);
         const movie = catalogFilm(parsed, catalog);
         if (!movie.success) throw new TmdbError(undefined, undefined, 'response');
         entries.push({
            movie: movie.data,
            favorite: list === 'favorite',
            pending: list === 'watchlist',
            tmdbRating: list === 'rated' ? ratedMovie.parse(item).rating : undefined,
         });
      }
   }
   return entries;
}

/**
 * Fetches the account's recoverable data using the active Peliss library's link.
 * @param key Catalog credential.
 * @param owner Peliss account, or null for the local library.
 * @param signal Cancels the account and list reads.
 * @returns The account endpoints and titles indexed by media type and ID.
 */
async function readTmdbLibrary(key: string, owner: Account | null, signal: AbortSignal) {
   const session = await readCredential(scoped(sessionKey, owner));
   if (!session) throw new TmdbError(17);
   const query = '?session_id=' + encodeURIComponent(session);
   const { id } = z
      .object({ id: z.number().int().positive() })
      .parse(await cachedRequest(key, 'account' + query, accountLifetime, true, { signal }));
   const root = 'account/' + id + '/';
   const titles = new Map<string, TmdbLibraryEntry>();
   for (const catalog of catalogs) {
      const media = catalog === 'Series' ? 'tv' : 'movies';
      for (const list of accountLists) {
         const route = root + list + '/' + media + query + '&sort_by=created_at.asc';
         for (const item of await readAccountList(key, route, catalog, list, signal)) {
            const itemKey = libraryKey(item.movie);
            const previous = titles.get(itemKey);
            titles.set(itemKey, {
               movie: previous?.movie ?? item.movie,
               favorite: !!previous?.favorite || item.favorite,
               pending: !!previous?.pending || item.pending,
               tmdbRating: previous?.tmdbRating ?? item.tmdbRating,
            });
         }
      }
   }
   return { accountId: id, root, query, session, titles };
}

/**
 * Confirms either form of success returned by TMDB account writes.
 * @param response Decoded write response.
 * @returns Nothing when TMDB confirms the update.
 */
function confirmAccountWrite(response: unknown) {
   const { success, status_code } = z
      .object({ success: z.boolean().optional(), status_code: z.number().optional() })
      .parse(response);
   if (success === true || (success === undefined && (status_code === 1 || status_code === 12)))
      return;
   throw new TmdbError(status_code);
}

/**
 * Adds a title to an account list and invalidates cached reads of that list.
 * @param key Catalog credential.
 * @param root Account endpoint prefix.
 * @param query Authorized session query.
 * @param list Favorite or watchlist membership.
 * @param movie Title to add.
 * @returns A promise for the confirmed addition.
 */
async function addAccountListItem(
   key: string,
   root: string,
   query: string,
   list: 'favorite' | 'watchlist',
   movie: Film
) {
   const media = movie.media ?? 'movie';
   confirmAccountWrite(
      await request(key, root + list + query, {
         media_type: media,
         media_id: movie.id,
         [list]: true,
      })
   );
   const endpoint = root + list + '/' + (media === 'tv' ? 'tv' : 'movies') + query;
   for (const cacheId of cache.keys()) {
      if (cacheId.includes(endpoint)) cache.delete(cacheId);
   }
}

/**
 * Compares library activity and sends changes that have no competing TMDB edit.
 * @param key Catalog credential.
 * @param owner Peliss account, or null for the local library.
 * @param library Saved local titles at the start of the transfer.
 * @param signal Stops remaining requests when the transfer is canceled.
 * @returns Confirmed TMDB activity, the linked account and transfer counts.
 */
export async function syncTmdbLibrary(
   key: string,
   owner: Account | null,
   library: Library,
   signal: AbortSignal
) {
   const { accountId, root, query, session, titles } = await readTmdbLibrary(key, owner, signal);
   let unavailable = 0;
   let conflicts = 0;
   for (const [id, entry] of Object.entries(library)) {
      const previous = titles.get(id);
      const media = entry.movie.media ?? 'movie';
      const addFavorite = entry.favorite && !previous?.favorite;
      const addPending = entry.pending && !previous?.pending;
      const rating = entry.viewing ?? entry.progress;
      const score = rating?.ratingLocalOnly ? null : tmdbScore(rating?.rating ?? null);
      const remoteScore = previous?.tmdbRating;
      const baseline =
         entry.tmdbRatingSync?.accountId === accountId ? entry.tmdbRatingSync.score : undefined;
      const different = score !== null && remoteScore !== undefined && score !== remoteScore;
      if (different && score !== baseline && remoteScore !== baseline) conflicts++;
      const writeScore = score !== null && score !== remoteScore && remoteScore === baseline;
      if (!addFavorite && !addPending && !writeScore) continue;
      try {
         if (addFavorite) {
            if (signal.aborted) throw new TmdbError(undefined, undefined, 'network');
            await addAccountListItem(key, root, query, 'favorite', entry.movie);
         }
         if (addPending) {
            if (signal.aborted) throw new TmdbError(undefined, undefined, 'network');
            await addAccountListItem(key, root, query, 'watchlist', entry.movie);
         }
         if (writeScore) {
            if (signal.aborted) throw new TmdbError(undefined, undefined, 'network');
            const latest =
               (await readRating(key, entry.movie.id, session, true, media)) ?? undefined;
            if (signal.aborted) throw new TmdbError(undefined, undefined, 'network');
            if (latest === remoteScore) {
               await writeRating(key, entry.movie.id, media, query, score);
            } else if (latest !== score) {
               conflicts++;
               titles.set(id, {
                  movie: entry.movie,
                  favorite: !!previous?.favorite,
                  pending: !!previous?.pending,
                  tmdbRating: latest,
               });
               continue;
            }
            titles.set(id, {
               movie: entry.movie,
               favorite: !!previous?.favorite,
               pending: !!previous?.pending,
               tmdbRating: score,
            });
         }
      } catch (error) {
         if (!(error instanceof TmdbError) || error.status !== 404) throw error;
         unavailable++;
      }
   }
   return { accountId, items: [...titles.values()], unavailable, conflicts };
}

/**
 * Retrieves suggestions for a movie, falling back to similar titles if needed.
 * @param key Catalog credential.
 * @param id Movie identifier.
 * @param signal Cancels the suggestion requests.
 * @returns A promise for recommendations in TMDB order.
 */
export async function movieRecommendations(key: string, id: number, signal: AbortSignal) {
   const root = 'movie/' + id + '/';
   const localHits = regionalMovieIds(key);
   const regional = (movie: Film) => movie.language === 'es' || localHits.has(movie.id);
   const movies = catalogMovies(
      await cachedRequest(key, root + 'recommendations?', detailLifetime, false, { signal }),
      regional
   );
   return movies.length
      ? movies
      : catalogMovies(
           await cachedRequest(key, root + 'similar?', detailLifetime, false, { signal }),
           regional
        );
}

/**
 * Lists regular seasons through the most recently aired episode.
 * @param info Series details from the catalog.
 * @returns Ordered season lengths for the progress editor.
 */
function availableSeasons(info: z.infer<typeof seriesDetails>) {
   const last = info.last_episode_to_air;
   return info.seasons
      .filter(
         ({ season_number }) =>
            season_number > 0 && (!last?.season_number || season_number <= last.season_number)
      )
      .map(({ season_number, episode_count }) => ({
         number: season_number,
         episodes: last?.season_number === season_number ? last.episode_number : episode_count,
      }))
      .sort((a, b) => a.number - b.number);
}

/**
 * Downloads credits and running time or season lengths for a title.
 * @param key Catalog credential.
 * @param movie Search result.
 * @param refresh Whether to request fresh movie details.
 * @param signal Cancels the details request.
 * @returns A promise for the complete title.
 */
async function downloadDetails(
   key: string,
   movie: Film,
   refresh: boolean,
   signal?: AbortSignal
): Promise<Film> {
   const data = await cachedRequest(
      key,
      (movie.media ?? 'movie') + '/' + movie.id + '?append_to_response=credits',
      detailLifetime,
      refresh,
      { signal }
   );
   const info = movie.media === 'tv' ? seriesDetails.parse(data) : details.parse(data);
   const runtimes =
      'seasons' in info ? info.episode_run_time?.filter((value) => value > 0) : undefined;
   const typicalRuntime = runtimes?.length
      ? runtimes.reduce((sum, value) => sum + value, 0) / runtimes.length
      : 'seasons' in info
        ? info.last_episode_to_air?.runtime
        : undefined;
   const catalog = movie.media === 'tv' ? 'Series' : 'Películas';
   const rawGenres = z.object({ genres: z.array(referenceSchema) }).safeParse(data);
   const summaryData = (movie.media === 'tv' ? seriesSummary : summary).safeParse(data);
   const base = summaryData.success
      ? catalogFilm(
           {
              ...summaryData.data,
              genre_ids: rawGenres.data?.genres.map(({ id }) => id) ?? summaryData.data.genre_ids,
           },
           catalog
        ).data
      : undefined;
   if (movie.catalogPending && !base) return movie;
   return {
      ...movie,
      ...base,
      catalogPending: undefined,
      minutes: ('runtime' in info ? info.runtime : typicalRuntime) || movie.minutes,
      seasons: 'seasons' in info ? availableSeasons(info) : undefined,
      collection:
         'belongs_to_collection' in info ? (info.belongs_to_collection ?? undefined) : undefined,
      directors:
         'created_by' in info
            ? info.created_by
            : info.credits.crew.filter((p) => p.job === 'Director'),
      writers: [
         ...new Map(
            info.credits.crew
               .filter((p) => ['Writer', 'Screenplay', 'Story', 'Novel'].includes(p.job))
               .map((p) => [p.id, p])
         ).values(),
      ],
      actors: info.credits.cast.slice(0, 8),
      director:
         'created_by' in info
            ? info.created_by.map((creator) => creator.name).join(', ')
            : info.credits.crew
                 .filter((p) => p.job === 'Director')
                 .map((p) => p.name)
                 .join(' · '),
      cast: info.credits.cast
         .slice(0, 4)
         .map((p) => p.name)
         .join(' · '),
   };
}

/**
 * Loads a title with cached credits, runtime and season details.
 * @param key Catalog credential.
 * @param movie Base title to enrich.
 * @param refresh Whether to request fresh movie details.
 * @param signal Cancels the details request.
 * @returns The complete title.
 */
export async function complete(key: string, movie: Film, refresh = false, signal?: AbortSignal) {
   const [detail] = await readTitleGroup(
      'detail',
      libraryKey(movie),
      async () => [await downloadDetails(key, movie, refresh, signal)],
      refresh
   );
   return detail ?? movie;
}
/**
 * Reads localized episode names for one season.
 * @param key Catalog credential.
 * @param id Series identifier.
 * @param season Regular season number.
 * @returns A promise for episode names indexed by episode number.
 */
export async function episodeNames(key: string, id: number, season: number) {
   const route = `tv/${id}/season/${season}?`;
   const data = await cachedRequest(key, route, detailLifetime);
   const { episodes } = seasonDetails.parse(data);
   const names = new Map<number, string>();
   for (const item of episodes) {
      const title = item.name?.trim();
      if (title) names.set(item.episode_number, title);
   }
   return names;
}

/**
 * Requests a token for the TMDB approval page.
 * @param key App credential.
 * @returns A promise for the pending token.
 */
export async function requestApproval(key: string) {
   const { request_token } = z
      .object({ request_token: z.string() })
      .parse(await request(key, 'authentication/token/new?'));
   return request_token;
}

/**
 * Reads the account associated with a session.
 * @param key App credential.
 * @param query Session query string.
 * @returns A promise for the account identifier.
 */
async function readAccount(key: string, query: string) {
   return z
      .object({ id: z.number().int().positive() })
      .parse(await request(key, 'account' + query));
}

/**
 * Validates the linked TMDB account session.
 * @param key App credential.
 * @returns A promise for the account link status.
 */
export async function checkTmdbSession(key: string) {
   const sessionName = scoped(sessionKey, await currentAccount());
   const session = await readCredential(sessionName);
   if (!session) return 'unlinked';
   try {
      await readAccount(key, '?session_id=' + encodeURIComponent(session));
      return 'linked';
   } catch (error) {
      if (error instanceof TmdbError && error.invalidSession) return 'expired';
      throw error;
   }
}

/**
 * Exchanges a user-approved token and activates sync for the new account session.
 * @param key App credential.
 * @param token Approved request token.
 * @param automatic Whether the user approved automatic uploads.
 * @returns A promise for the sync preference and session writes.
 */
export async function connectAccount(key: string, token: string, automatic: boolean) {
   const owner = await currentAccount();
   const { session_id } = z
      .object({ session_id: z.string().min(1) })
      .parse(await request(key, 'authentication/session/new?', { request_token: token }));
   await saveAutoRatings(owner, automatic);
   await saveTmdbSync(owner, true);
   await writeCredential(scoped(sessionKey, owner), session_id);
}

/**
 * Looks up the rating in an authorized TMDB account.
 * @param key App credential.
 * @param id Movie identifier.
 * @param session Authorized TMDB session.
 * @param refresh Whether to check the latest rating from TMDB.
 * @param media Catalog type for the rating.
 * @returns A promise for the account rating, or null when the movie is unrated.
 */
async function readRating(
   key: string,
   id: number,
   session: string,
   refresh = false,
   media: 'movie' | 'tv' = 'movie'
) {
   const { rated } = z
      .object({
         rated: z.union([z.literal(false), z.object({ value: z.number().min(0.5).max(10) })]),
      })
      .parse(
         await cachedRequest(
            key,
            media + '/' + id + '/account_states?session_id=' + encodeURIComponent(session),
            accountLifetime,
            refresh
         )
      );
   return rated === false ? null : rated.value;
}

/**
 * Reads a movie's rating using the saved account session.
 * @param key App credential.
 * @param id Movie identifier.
 * @param refresh Whether to bypass an existing cached rating.
 * @returns A promise for the rating, or null if unrated or approval is required.
 */
export async function accountRating(key: string, id: number, refresh = false) {
   const sessionName = scoped(sessionKey, await currentAccount());
   const session = await readCredential(sessionName);
   if (!session) return null;
   try {
      return await readRating(key, id, session, refresh);
   } catch (error) {
      if (!(error instanceof TmdbError && error.invalidSession)) throw error;
      if ((await readCredential(sessionName)) === session) await writeCredential(sessionName, '');
      return null;
   }
}

/**
 * Converts a journal score to a supported TMDB rating.
 * @param score Journal score, or null when unrated.
 * @returns The closest supported rating, or null when no score can be submitted.
 */
export function tmdbScore(score: number | null) {
   return score === null || score === 0 ? null : Math.max(0.5, Math.round(score * 2) / 2);
}

/**
 * Updates a rating for the authorized account and invalidates related reads.
 * @param key Catalog credential.
 * @param id TMDB title identifier.
 * @param media Movie or series.
 * @param query Authorized session query.
 * @param score Score on the TMDB scale.
 * @returns A promise for the confirmed update.
 */
async function writeRating(
   key: string,
   id: number,
   media: 'movie' | 'tv',
   query: string,
   score: number
) {
   confirmAccountWrite(await request(key, media + '/' + id + '/rating' + query, { value: score }));
   cache.delete(JSON.stringify([key, media + '/' + id + '/account_states' + query]));
   const list = media === 'tv' ? 'tv' : 'movies';
   for (const cacheId of cache.keys()) {
      if (cacheId.includes('/rated/' + list + query)) cache.delete(cacheId);
   }
}

/**
 * Submits a personal score after account approval.
 * @param key App credential.
 * @param id Movie identifier.
 * @param score Rating on the TMDB scale, in half-point steps.
 * @param media Catalog type for the rating.
 * @param cancelled Reports whether the pending upload has been superseded.
 * @param automatic Last confirmed score for automatic uploads, when applicable.
 * @param automatic.previous Previously confirmed remote score, if known.
 * @param automatic.synced Optional durable comparison score scoped to a TMDB account.
 * @returns Whether the score was confirmed, or null for an automatic conflict.
 */
export async function publish(
   key: string,
   id: number,
   score: number,
   media: 'movie' | 'tv' = 'movie',
   cancelled?: () => boolean,
   automatic?: { previous?: number; synced?: Entry['tmdbRatingSync'] }
) {
   const sessionName = scoped(sessionKey, await currentAccount());
   const session = await readCredential(sessionName);
   if (!session) return false;
   try {
      const remote = await readRating(key, id, session, true, media);
      if (remote === score) return true;
      if (automatic) {
         let previous = automatic.previous;
         if (previous === undefined && automatic.synced) {
            const query = '?session_id=' + encodeURIComponent(session);
            const account = z
               .object({ id: z.number().int().positive() })
               .parse(await cachedRequest(key, 'account' + query, accountLifetime));
            if (account.id === automatic.synced.accountId) previous = automatic.synced.score;
         }
         if (remote !== (previous ?? null)) return null;
      }
      if (cancelled?.()) return false;
      await writeRating(key, id, media, '?session_id=' + encodeURIComponent(session), score);
      return true;
   } catch (error) {
      if (!(error instanceof TmdbError && error.invalidSession)) throw error;
      if ((await readCredential(sessionName)) === session) await writeCredential(sessionName, '');
      return false;
   }
}

/**
 * Loads a collection name and its dated entries in release order.
 * @param key Catalog credential.
 * @param id Collection identifier.
 * @param signal Cancels the collection request.
 * @returns The collection and its ordered movies.
 */
export async function completeCollection(key: string, id: number, signal: AbortSignal) {
   const data = await cachedRequest(key, 'collection/' + id + '?', detailLifetime, false, {
      signal,
   });
   const raw = z.object({ name: z.string(), parts: z.array(z.unknown()) }).parse(data);
   const datedPart = summary.extend({ release_date: z.iso.date() });
   const parts = raw.parts.flatMap((item) => {
      if (!matchesMedia(item, 'Películas')) return [];
      const part = datedPart.safeParse(item);
      return part.success ? [part.data] : [];
   });
   return {
      id,
      name: raw.name,
      movies: catalogMovies({
         results: parts.sort((a, b) => a.release_date.localeCompare(b.release_date)),
      }),
   };
}

/**
 * Reads cached or fresh collection entries in release order.
 * @param key Catalog credential.
 * @param id Collection identifier.
 * @param signal Cancels the collection request.
 * @returns Ordered collection entries.
 */
export function collectionMovies(key: string, id: number, signal: AbortSignal) {
   return readTitleGroup(
      'collection',
      id,
      async () => (await completeCollection(key, id, signal)).movies
   );
}

/**
 * Reads movie and series credits for a person.
 * @param key Catalog credential.
 * @param personId Person identifier.
 * @param signal Cancellation signal.
 * @returns A promise for distinct titles.
 */
async function downloadPersonTitles(key: string, personId: number, signal: AbortSignal) {
   const data = await cachedRequest(
      key,
      'person/' + personId + '/combined_credits?',
      detailLifetime,
      false,
      { signal }
   );
   const rows = z.array(
      z.object({ media_type: z.string(), adult: z.boolean().optional() }).passthrough()
   );
   const { cast, crew } = z.object({ cast: rows, crew: rows }).parse(data);
   const credits = [...crew, ...cast].filter((item) => !item.adult);
   const titles = catalogs.flatMap((catalog) =>
      catalogMovies(
         {
            results: credits.filter(
               (item) => item.media_type === (catalog === 'Series' ? 'tv' : 'movie')
            ),
         },
         undefined,
         catalog
      )
   );
   return [...new Map(titles.map((item) => [libraryKey(item), item])).values()].sort((a, b) =>
      b.year.localeCompare(a.year)
   );
}

/**
 * Reads cached or fresh movie and series credits for a person.
 * @param key Catalog credential.
 * @param personId Person identifier.
 * @param signal Cancels the credit request.
 * @returns Distinct filmography titles.
 */
export function personTitles(key: string, personId: number, signal: AbortSignal) {
   return readTitleGroup('person', personId, () => downloadPersonTitles(key, personId, signal));
}

const seriesConnections = new Map<number, number[]>([
   [1396, [559969]],
   [60059, [559969]],
   [1437, [16320]],
   [33907, [535544]],
]);
const collectionConnections = new Map<number, number[]>([
   [10, [330459, 348350]],
   [119, [49051]],
   [121938, [120]],
   [1241, [259316]],
   [435259, [671]],
]);
const movieConnections = new Map<number, number[]>([
   [330459, [11]],
   [348350, [11]],
   [49051, [120]],
   [120, [49051]],
   [259316, [671]],
   [671, [259316]],
]);

/**
 * Reads a linked movie using the same cached details as its page.
 * @param key Catalog credential.
 * @param id Linked movie identifier.
 * @param signal Cancellation signal.
 * @returns A promise for the eligible movie summary.
 */
async function linkedMovie(key: string, id: number, signal: AbortSignal) {
   const data = await cachedRequest(
      key,
      'movie/' + id + '?append_to_response=credits',
      detailLifetime,
      false,
      { signal }
   );
   if (!matchesMedia(data, 'Películas')) return [];
   const movie = summary
      .omit({ genre_ids: true })
      .extend({ adult: z.boolean().optional(), genres: z.array(z.object({ id: z.number() })) })
      .parse(data);
   if (movie.adult || movie.id !== id) return [];
   return catalogMovies({
      results: [{ ...movie, genre_ids: movie.genres.map((genre) => genre.id) }],
   });
}

/**
 * Builds movie searches for a series by name and shared cast or genres.
 * @param movie Source series.
 * @returns Ordered movie queries.
 */
function seriesMovieRoutes(movie: Film) {
   const title = movie.originalTitle || movie.title;
   const routes = title.trim()
      ? catalogRoutes(title, [], 'Películas').map((target) => target.route)
      : [];
   const actors = movie.actors?.slice(0, 4).map((person) => person.id) ?? [];
   const names = new Set(movie.genres?.length ? movie.genres : [movie.genre]);
   if (names.has('Ciencia ficción y fantasía')) {
      names.add('Fantasía');
      names.add('Ciencia ficción');
   }
   if (names.has('Acción y aventura')) {
      names.add('Acción');
      names.add('Aventura');
   }
   if (names.has('Infantil')) names.add('Familia');
   const ids = Object.entries(genres)
      .filter(([, name]) => names.has(name))
      .map(([id]) => id);
   if (ids.length || actors.length) {
      const genreQuery = ids.length ? '&with_genres=' + ids.join('%7C') : '';
      const castQuery = actors.length ? '&with_cast=' + actors.join('%7C') : '';
      routes.push(discover + '&vote_count.gte=30' + genreQuery + castQuery);
   }
   return routes;
}

/**
 * Combines explicit movie links with recommendations, preserving priority across partial failures.
 * @param key Catalog credential.
 * @param movie Source title.
 * @param signal Cancellation signal.
 * @returns A promise for unique movie suggestions.
 */
async function downloadRecommendations(key: string, movie: Film, signal: AbortSignal) {
   const ids = movie.media
      ? (seriesConnections.get(movie.id) ?? [])
      : [
           ...new Set([
              ...(movieConnections.get(movie.id) ?? []),
              ...(collectionConnections.get(movie.collection?.id ?? 0) ?? []),
           ]),
        ];
   const routes = movie.media
      ? seriesMovieRoutes(movie)
      : ['movie/' + movie.id + '/recommendations?', 'movie/' + movie.id + '/similar?'];
   const requests = ids.map((id) => linkedMovie(key, id, signal));
   for (const route of routes) {
      requests.push(
         cachedRequest(key, route, detailLifetime, false, { signal }).then((data) =>
            catalogMovies(data, (item) => !!movie.media || item.id !== movie.id)
         )
      );
   }
   const results = await Promise.allSettled(requests);
   const movies = new Map<number, Film>();
   for (const result of results) {
      if (result.status !== 'fulfilled') continue;
      for (const item of result.value) {
         if (!movies.has(item.id)) movies.set(item.id, item);
      }
   }
   if (!movies.size) {
      const failure = results.find((result) => result.status === 'rejected');
      if (failure) throw failure.reason;
   }
   return [...movies.values()];
}

/**
 * Reads cached or fresh movie suggestions for a title.
 * @param key Catalog credential.
 * @param movie Source title.
 * @param signal Cancels the suggestion requests.
 * @returns Unique movie suggestions in display order.
 */
export function recommendedMovies(key: string, movie: Film, signal: AbortSignal) {
   return readTitleGroup('recommended', libraryKey(movie), () =>
      downloadRecommendations(key, movie, signal)
   );
}

/**
 * Finds similar series.
 * @param key Catalog credential.
 * @param id Series identifier.
 * @param signal Cancellation signal.
 * @returns A promise for similar series.
 */
export function similarSeries(key: string, id: number, signal: AbortSignal) {
   return readTitleGroup('similar-series', id, async () =>
      catalogMovies(
         await cachedRequest(key, 'tv/' + id + '/similar?', detailLifetime, false, { signal }),
         (item) => item.id !== id,
         'Series'
      )
   );
}
