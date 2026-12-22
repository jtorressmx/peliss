import AsyncStorage from '@react-native-async-storage/async-storage';
import { z } from 'zod';

import { type Film, filmSchema, isCatalogTitle } from '@/src/model';

const storageKey = 'peliss.catalogPages.v2';
const maxPages = 100;
const maxStoredCharacters = 500_000;
const titleGroupPrefix = 'peliss:titles:';
const hour = 60 * 60_000;
const retention = 14 * 24 * hour;
const positiveLifetime = 6 * hour;
const emptyLifetime = 15 * 60_000;
const titleGroupLifetime = 20 * 60_000;
type TitleGroup = 'detail' | 'collection' | 'person' | 'recommended' | 'similar-series';

const pageSchema = z.object({
   route: z.string(),
   saved: z.number(),
   total: z.number().int().nonnegative(),
   movies: z.array(filmSchema),
});
type CachedPage = z.infer<typeof pageSchema>;
const pages = new Map<string, CachedPage>();
let hydration: Promise<void> | undefined;
let saveTimer: ReturnType<typeof setTimeout> | undefined;
let writes = Promise.resolve();

/**
 * Restores recent public catalog pages once. Takes no inputs.
 * @returns A promise that settles with an empty cache if storage is unavailable.
 */
export function restoreCatalogPages() {
   hydration ??= (async () => {
      try {
         const stored = await AsyncStorage.getItem(storageKey);
         if (!stored) return;
         const decoded = z.array(z.unknown()).safeParse(JSON.parse(stored));
         for (const raw of decoded.data?.slice(-maxPages) ?? []) {
            const page = pageSchema.safeParse(raw).data;
            if (page && Date.now() - page.saved < retention && !pages.has(page.route)) {
               pages.set(page.route, {
                  ...page,
                  movies: page.route.startsWith(titleGroupPrefix)
                     ? page.movies
                     : page.movies.filter(isCatalogTitle),
               });
            }
         }
      } catch {
         return;
      }
   })();
   return hydration;
}

/**
 * Looks up a public catalog page.
 * @param route Catalog endpoint and query without credentials.
 * @param stale Whether to include expired pages still within the retention window.
 * @param newerThan Earliest allowed save time, in epoch milliseconds.
 * @returns The saved page if it can be reused.
 */
export function savedCatalogPage(route: string, stale = false, newerThan = 0) {
   const page = pages.get(route);
   if (!page || page.saved < newerThan) return undefined;
   const lifetime = stale
      ? retention
      : !page.movies.length
        ? emptyLifetime
        : route.startsWith(titleGroupPrefix)
          ? titleGroupLifetime
          : positiveLifetime;
   if (Date.now() - page.saved >= lifetime) return undefined;
   pages.delete(route);
   pages.set(route, page);
   return page;
}

/**
 * Retains a decoded public response and schedules a batched write.
 * @param route Catalog endpoint and query without credentials.
 * @param movies Validated movie or series summaries.
 * @param total Number of pages reported by the catalog.
 * @returns Nothing.
 */
export function saveCatalogPage(route: string, movies: CachedPage['movies'], total: number) {
   pages.delete(route);
   pages.set(route, { route, movies, total, saved: Date.now() });
   for (const [key, page] of pages) {
      if (pages.size <= maxPages && Date.now() - page.saved < retention) continue;
      pages.delete(key);
   }
   if (saveTimer !== undefined) return;
   saveTimer = setTimeout(() => {
      saveTimer = undefined;
      const entries: string[] = [];
      let size = 2;
      for (const page of [...pages.values()].reverse()) {
         const encoded = JSON.stringify(page);
         if (size + encoded.length + 1 > maxStoredCharacters) continue;
         entries.push(encoded);
         size += encoded.length + 1;
      }
      const snapshot = '[' + entries.reverse().join(',') + ']';
      writes = writes.then(async () => {
         try {
            await AsyncStorage.setItem(storageKey, snapshot);
         } catch {
            return;
         }
      });
   }, 400);
}

/**
 * Reads persistent public title data for immediate display.
 * @param kind Catalog resource type.
 * @param id Public catalog identifier, including media when needed.
 * @returns The last usable titles, including stale data within retention.
 */
export function savedTitleGroup(kind: TitleGroup, id: string | number) {
   return savedCatalogPage(titleGroupPrefix + kind + ':' + id, true)?.movies;
}

/**
 * Reuses recent public title data or saves a validated replacement.
 * @param kind Catalog resource type.
 * @param id Public catalog identifier, including media when needed.
 * @param load Fetches and validates the titles.
 * @param refresh Whether to bypass a fresh cached entry.
 * @returns The cached or newly loaded titles.
 */
export async function readTitleGroup(
   kind: TitleGroup,
   id: string | number,
   load: () => Promise<Film[]>,
   refresh = false
) {
   await restoreCatalogPages();
   const route = titleGroupPrefix + kind + ':' + id;
   const saved = !refresh && savedCatalogPage(route);
   if (saved) return saved.movies;
   const movies = await load();
   saveCatalogPage(route, movies, 1);
   return movies;
}
