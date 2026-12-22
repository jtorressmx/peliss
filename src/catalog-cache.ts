import AsyncStorage from '@react-native-async-storage/async-storage';
import { z } from 'zod';

import { filmSchema, isCatalogTitle } from '@/src/model';

const storageKey = 'peliss.catalogPages.v2';
const maxPages = 100;
const hour = 60 * 60_000;
const retention = 14 * 24 * hour;
const positiveLifetime = 6 * hour;
const emptyLifetime = 15 * 60_000;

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
         const decoded = z.array(pageSchema).safeParse(JSON.parse(stored));
         for (const page of decoded.data?.slice(-maxPages) ?? []) {
            if (Date.now() - page.saved < retention) {
               pages.set(page.route, { ...page, movies: page.movies.filter(isCatalogTitle) });
            }
         }
      } catch {
         pages.clear();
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
   const lifetime = stale ? retention : page.movies.length ? positiveLifetime : emptyLifetime;
   return Date.now() - page.saved < lifetime ? page : undefined;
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
      const snapshot = JSON.stringify([...pages.values()]);
      writes = writes.then(async () => {
         try {
            await AsyncStorage.setItem(storageKey, snapshot);
         } catch {
            return;
         }
      });
   }, 400);
}
