import { z } from 'zod';

import { readCredential, sessionKey, writeCredential } from '@/src/credentials';
import { type Catalog, type Film, filmSchema, normalize } from '@/src/model';
import { saveAutoRatings, saveTmdbSync } from '@/src/storage';

const genres: Record<number, string> = {
   28: 'Acción',
   12: 'Aventura',
   16: 'Animación',
   35: 'Comedia',
   80: 'Crimen',
   99: 'Documental',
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
   99: 'Documental',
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
   release_date: z.string().optional(),
   genre_ids: z.array(z.number()),
   vote_average: z.number(),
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
const ratedMovie = z.object({
   id: z.number().int().positive(),
   rating: z.number().min(0.5).max(10),
});
const favoriteMovie = ratedMovie.pick({ id: true });
const details = z.object({
   runtime: z.number().nullable(),
   credits: z.object({
      cast: z.array(z.object({ name: z.string() })),
      crew: z.array(z.object({ name: z.string(), job: z.string() })),
   }),
});
const seriesDetails = details.pick({ credits: true }).extend({
   created_by: z.array(z.object({ name: z.string() })),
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

export type TmdbProblem = 'offline' | 'key' | 'timeout' | 'service' | 'network' | 'response';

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
      if (error.status === 429 || (error.status ?? 0) >= 500) return 'service';
   }
   return 'response';
}

type CachedRequest = { data?: unknown; expires: number; pending?: Promise<unknown> };
const cache = new Map<string, CachedRequest>();
const catalogLifetime = 5 * 60_000;
const detailLifetime = 20 * 60_000;
const accountLifetime = 2 * 60_000;
const mexicoReleases = 'region=MX&with_release_type=2%7C3%7C4';
const discover = 'discover/movie?include_adult=false&sort_by=popularity.desc';
const popularInMexico = discover + '&vote_count.gte=500&' + mexicoReleases;
const brazilianMovies = discover + '&with_origin_country=BR&vote_count.gte=50';
export const catalogGenres = { Películas: Object.values(genres), Series: Object.values(tvGenres) };
export const defaultCatalogFilters: string[] = [];

/**
 * Reuses successful reads and shares identical requests already in progress.
 * @param key Catalog credential.
 * @param route Read-only TMDB endpoint.
 * @param lifetime Cache lifetime in milliseconds.
 * @param refresh Whether to bypass completed cached results.
 * @returns A promise for the resource.
 */
function cachedRequest(key: string, route: string, lifetime: number, refresh = false) {
   const id = JSON.stringify([key, route]);
   const previous = cache.get(id);
   if (previous?.pending) return previous.pending;
   if (!refresh && previous && previous.expires > Date.now()) return Promise.resolve(previous.data);
   const entry: CachedRequest = { data: previous?.data, expires: previous?.expires ?? 0 };
   const pending = request(key, route)
      .then(
         (data) => {
            entry.data = data;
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
   entry.pending = pending;
   cache.delete(id);
   cache.set(id, entry);
   if (cache.size > 64) {
      const oldest = [...cache].find(([, item]) => !item.pending);
      if (oldest) cache.delete(oldest[0]);
   }
   return pending;
}

/**
 * Reads a TMDB response and preserves its error status when available.
 * @param url TMDB resource URL.
 * @param options Request method, headers and cancellation signal.
 * @returns A promise for the decoded response.
 */
async function fetchTmdb(url: string, options: RequestInit): Promise<unknown> {
   const response = await fetch(url, options).catch(() => {
      throw new TmdbError(undefined, undefined, 'network');
   });
   if (!response.ok) {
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
 * @returns A promise for the response payload.
 */
async function request(
   key: string,
   route: string,
   payload?: Record<string, string | number>
): Promise<unknown> {
   const token = key.includes('.');
   const url =
      'https://api.themoviedb.org/3/' +
      route +
      '&language=es-MX' +
      (token ? '' : '&api_key=' + encodeURIComponent(key));
   const controller = new AbortController();
   let timeout: ReturnType<typeof setTimeout> | undefined;
   const interruption = new Promise<never>((_, reject) => {
      timeout = setTimeout(() => {
         reject(new TmdbError(undefined, undefined, 'timeout'));
         controller.abort();
      }, 10000);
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
 * @returns A promise that resolves for valid access.
 */
export async function verify(key: string) {
   movieList.parse(await cachedRequest(key, popularInMexico, catalogLifetime, true));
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
      year: movie.release_date?.slice(0, 4) ?? '',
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
 * Reads usable titles from a catalog response.
 * @param data Raw title list.
 * @param eligible Optional inclusion rule for valid summaries.
 * @param catalog Selected media catalog.
 * @returns The usable titles in response order.
 */
function catalogMovies(
   data: unknown,
   eligible: (movie: Film, originalTitle?: string) => boolean = () => true,
   catalog: Catalog = 'Películas'
): Film[] {
   const { results } = movieList.parse(data);
   const movies = results.flatMap((item) => {
      const summaryResult = (catalog === 'Series' ? seriesSummary : summary).safeParse(item);
      if (!summaryResult.success) return [];
      const film = catalogFilm(summaryResult.data, catalog);
      return film.success
         ? [{ film: film.data, originalTitle: summaryResult.data.original_title }]
         : [];
   });
   if (results.length && !movies.length) throw new TmdbError(undefined, undefined, 'response');
   return movies
      .filter(({ film, originalTitle }) => eligible(film, originalTitle))
      .map((movie) => movie.film);
}

/**
 * Resolves the regional discovery or title search routes.
 * @param query Search phrase.
 * @param filters Requested catalog filters.
 * @param catalog Selected media catalog.
 * @returns TMDB endpoints in regional priority order.
 */
function catalogRoutes(query: string, filters: string[], catalog: Catalog) {
   const tv = catalog === 'Series';
   if (query) {
      const root = tv
         ? 'search/tv?include_adult=false'
         : 'search/movie?include_adult=false&region=MX';
      return [root + '&query=' + encodeURIComponent(query)];
   }
   const names = tv ? tvGenres : genres;
   const selected = Object.keys(names).filter((id) => filters.includes(names[Number(id)]));
   const suffix = selected.length ? '&with_genres=' + selected.join('%7C') : '';
   if (tv) return ['discover/tv?include_adult=false&sort_by=popularity.desc' + suffix];
   return [
      discover + '&with_original_language=es' + suffix,
      popularInMexico + suffix,
      brazilianMovies + suffix,
   ];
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
 * Applies regional discovery rules and interleaves independently ranked feeds.
 * @param key Catalog credential.
 * @param query Search phrase.
 * @param filters Selected catalog filters.
 * @param pages Available response pages.
 * @param catalog Selected media catalog.
 * @returns A combined list without duplicates.
 */
function combinedMovies(
   key: string,
   query: string,
   filters: string[],
   pages: unknown[],
   catalog: Catalog
) {
   const regionalHits = query && catalog === 'Películas' ? regionalMovieIds(key) : undefined;
   const title = normalize(query);
   const lists = pages.map((page) =>
      catalogMovies(
         page,
         (movie, originalTitle) =>
            !query ||
            (matchesCatalogFilters(movie, filters) &&
               (!regionalHits ||
                  movie.language === 'es' ||
                  regionalHits.has(movie.id) ||
                  normalize(movie.title) === title ||
                  normalize(originalTitle ?? '') === title)),
         catalog
      )
   );
   const result = new Map<number, Film>();
   for (let index = 0; index < Math.max(0, ...lists.map((movies) => movies.length)); index++) {
      for (const movies of lists) {
         const movie = movies[index];
         if (movie && !result.has(movie.id)) result.set(movie.id, movie);
      }
   }
   return [...result.values()];
}

/**
 * Retrieves the last successful results for a catalog query, if present.
 * @param key Catalog credential.
 * @param query Search phrase.
 * @param filters Selected catalog filters.
 * @param catalog Selected media catalog.
 * @returns Cached titles or undefined when the query has no usable result.
 */
export function cachedMovies(key: string, query: string, filters: string[], catalog: Catalog) {
   const pages = catalogRoutes(query, filters, catalog)
      .map((route) => cachedData(key, route))
      .filter((data) => data !== undefined);
   if (!pages.length) return undefined;
   try {
      return combinedMovies(key, query, filters, pages, catalog);
   } catch {
      return undefined;
   }
}

/**
 * Fetches matching titles or the popular list.
 * @param key Catalog credential.
 * @param query Search phrase.
 * @param filters Selected catalog filters.
 * @param catalog Selected media catalog.
 * @param refresh Whether to request fresh results.
 * @returns A promise for titles in catalog order.
 */
export async function findMovies(
   key: string,
   query: string,
   filters: string[],
   catalog: Catalog,
   refresh = false
): Promise<Film[]> {
   const responses = await Promise.allSettled(
      catalogRoutes(query, filters, catalog).map(async (route) => {
         const data = await cachedRequest(key, route, catalogLifetime, refresh);
         const page = movieList.safeParse(data);
         if (page.success) return page.data;
         cache.delete(JSON.stringify([key, route]));
         throw new TmdbError(undefined, undefined, 'response');
      })
   );
   const pages = responses.flatMap((result) =>
      result.status === 'fulfilled' ? [result.value] : []
   );
   const failed = responses.find((result) => result.status === 'rejected');
   const movies = combinedMovies(key, query, filters, pages, catalog);
   if (failed && !movies.length) throw failed.reason;
   return movies;
}

/**
 * Reads the recent pages from a movie list on a linked account.
 * @param key Catalog credential.
 * @param route Account list endpoint and session query.
 * @param item Schema for each movie's account data.
 * @returns A promise for the entries on the available recent pages.
 */
async function accountMovies<T extends z.ZodType>(key: string, route: string, item: T) {
   const page = z.object({ results: z.array(item), total_pages: z.number().int().nonnegative() });
   const first = page.parse(await cachedRequest(key, route + '&page=1', accountLifetime));
   const remaining = await Promise.allSettled(
      [2, 3]
         .filter((number) => number <= first.total_pages)
         .map(
            async (number) =>
               page.parse(await cachedRequest(key, route + '&page=' + number, accountLifetime))
                  .results
         )
   );
   return [
      ...first.results,
      ...remaining.flatMap((result) => (result.status === 'fulfilled' ? result.value : [])),
   ];
}

/**
 * Reads favorites and ratings with the existing TMDB account session.
 * @param key Catalog credential.
 * @returns A promise for the recent account activity, or null without account access.
 */
export async function accountMovieActivity(key: string) {
   const session = await readCredential(sessionKey);
   if (!session) return null;
   const query = '?session_id=' + encodeURIComponent(session);
   const account = z
      .object({ id: z.number().int().positive() })
      .parse(await cachedRequest(key, 'account' + query, accountLifetime));
   const root = 'account/' + account.id + '/';
   const options = query + '&sort_by=created_at.desc';
   const [favorites, rated] = await Promise.allSettled([
      accountMovies(key, root + 'favorite/movies' + options, favoriteMovie),
      accountMovies(key, root + 'rated/movies' + options, ratedMovie),
   ]);
   return {
      favorites: favorites.status === 'fulfilled' ? favorites.value : [],
      rated: rated.status === 'fulfilled' ? rated.value : [],
   };
}

/**
 * Retrieves suggestions for a movie, falling back to similar titles if needed.
 * @param key Catalog credential.
 * @param id Movie identifier.
 * @returns A promise for recommendations in TMDB order.
 */
export async function movieRecommendations(key: string, id: number) {
   const root = 'movie/' + id + '/';
   const localHits = regionalMovieIds(key);
   const regional = (movie: Film) => movie.language === 'es' || localHits.has(movie.id);
   const movies = catalogMovies(
      await cachedRequest(key, root + 'recommendations?', detailLifetime),
      regional
   );
   return movies.length
      ? movies
      : catalogMovies(await cachedRequest(key, root + 'similar?', detailLifetime), regional);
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
 * Adds credits and running time or season lengths to a title.
 * @param key Catalog credential.
 * @param movie Search result.
 * @param refresh Whether to request fresh movie details.
 * @returns A promise for the complete title.
 */
export async function complete(key: string, movie: Film, refresh = false): Promise<Film> {
   const data = await cachedRequest(
      key,
      (movie.media ?? 'movie') + '/' + movie.id + '?append_to_response=credits',
      detailLifetime,
      refresh
   );
   const info = movie.media === 'tv' ? seriesDetails.parse(data) : details.parse(data);
   const runtimes =
      'seasons' in info ? info.episode_run_time?.filter((value) => value > 0) : undefined;
   const typicalRuntime = runtimes?.length
      ? runtimes.reduce((sum, value) => sum + value, 0) / runtimes.length
      : 'seasons' in info
        ? info.last_episode_to_air?.runtime
        : undefined;
   return {
      ...movie,
      minutes: ('runtime' in info ? info.runtime : typicalRuntime) || movie.minutes,
      seasons: 'seasons' in info ? availableSeasons(info) : undefined,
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
   const session = await readCredential(sessionKey);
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
   const { session_id } = z
      .object({ session_id: z.string().min(1) })
      .parse(await request(key, 'authentication/session/new?', { request_token: token }));
   await saveAutoRatings(automatic);
   await saveTmdbSync(true);
   await writeCredential(sessionKey, session_id);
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
   const session = await readCredential(sessionKey);
   if (!session) return null;
   try {
      return await readRating(key, id, session, refresh);
   } catch (error) {
      if (!(error instanceof TmdbError && error.invalidSession)) throw error;
      if ((await readCredential(sessionKey)) === session) await writeCredential(sessionKey, '');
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
 * Submits a personal score after account approval.
 * @param key App credential.
 * @param id Movie identifier.
 * @param score Rating on the TMDB scale, in half-point steps.
 * @param media Catalog type for the rating.
 * @param cancelled Reports whether the pending upload has been superseded.
 * @returns A promise indicating whether authorization was available.
 */
export async function publish(
   key: string,
   id: number,
   score: number,
   media: 'movie' | 'tv' = 'movie',
   cancelled?: () => boolean
) {
   const session = await readCredential(sessionKey);
   if (!session) return false;
   try {
      if ((await readRating(key, id, session, true, media)) === score) return true;
      if (cancelled?.()) return false;
      z.object({ success: z.literal(true) }).parse(
         await request(
            key,
            media + '/' + id + '/rating?session_id=' + encodeURIComponent(session),
            {
               value: score,
            }
         )
      );
      const query = '?session_id=' + encodeURIComponent(session);
      cache.delete(JSON.stringify([key, media + '/' + id + '/account_states' + query]));
      for (const cacheId of cache.keys()) {
         if (cacheId.includes('/rated/movies' + query)) cache.delete(cacheId);
      }
      return true;
   } catch (error) {
      if (!(error instanceof TmdbError && error.invalidSession)) throw error;
      if ((await readCredential(sessionKey)) === session) await writeCredential(sessionKey, '');
      return false;
   }
}
