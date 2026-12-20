import { useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { type Catalog, type Film, libraryKey } from '@/src/model';
import { rankTitles } from '@/src/search';
import { useSession } from '@/src/session';
import {
   cachedMovies,
   catalogNeedsRefresh,
   type CatalogStage,
   findMovies,
   type NextSearchPage,
   nextSearchPage,
   type TmdbProblem,
   tmdbProblem,
} from '@/src/tmdb';

const typingDelay = 420;
const pagesPerLoad = 2;
const cacheCheckInterval = 15 * 60_000;

type CatalogResult = {
   query: string;
   attempt: number;
   movies: Film[];
   stage?: CatalogStage;
   problem?: TmdbProblem;
   next?: NextSearchPage;
   expanding?: boolean;
   pageProblem?: TmdbProblem;
   pauseAutoPaging?: boolean;
};

/**
 * Loads a catalog query and publishes results as they arrive.
 * @param term Search phrase.
 * @param filters Active genre filters.
 * @param catalog Optional media restriction.
 * @param progressive Whether to display individual feeds before all requests finish.
 * @returns Current titles, status, submission, retry and pagination controls.
 */
export function useCatalog(term: string, filters: string[], catalog?: Catalog, progressive = true) {
   const { credential, connected } = useSession();
   const [request, setRequest] = useState<{ attempt: number; query?: string; force?: boolean }>({
      attempt: 0,
   });
   const { attempt } = request;
   const [result, setResult] = useState<CatalogResult>();
   const paging = useRef<CatalogResult | undefined>(undefined);
   const pending = useRef<(() => void) | undefined>(undefined);
   const active = useRef<AbortSignal | undefined>(undefined);
   const dispatched = useRef(0);
   const query = JSON.stringify([credential, term, filters, catalog]);
   const forced = request.query === query && !!request.force;
   const current = result?.query === query ? result : undefined;
   const cached = useMemo(
      () => cachedMovies(credential, term, filters, catalog),
      [credential, term, filters, catalog]
   );

   useEffect(() => {
      if (!credential || !connected) return;
      const controller = new AbortController();
      const { signal } = controller;
      active.current = signal;
      const immediate = request.query === query && attempt > dispatched.current;
      const refresh = immediate && forced;

      /**
       * Shows available matches while remaining requests are pending.
       * @param movies Titles available for the current query.
       * @param stage Active search step.
       * @returns Nothing.
       */
      function update(movies: Film[], stage: CatalogStage) {
         if (signal.aborted) return;
         setResult((previous) => {
            const retained = previous?.query === query ? previous.movies : undefined;
            return {
               query,
               attempt,
               stage,
               next: previous?.query === query ? previous.next : undefined,
               movies: retained?.length ? rankTitles(term, [...movies, ...retained], []) : movies,
            };
         });
      }

      /**
       * Dispatches the pending search once. Takes no inputs.
       * @returns Nothing.
       */
      function start() {
         clearTimeout(timer);
         pending.current = undefined;
         if (immediate) dispatched.current = attempt;
         const newerThan = refresh ? Date.now() : 0;
         findMovies(credential, term, filters, catalog, {
            refresh,
            signal,
            onProgress: progressive ? update : undefined,
         }).then(
            (movies) => {
               if (signal.aborted) return;
               setResult({
                  query,
                  attempt,
                  movies,
                  next: nextSearchPage(credential, term, filters, catalog, newerThan),
               });
            },
            (error: unknown) => {
               if (signal.aborted) return;
               const problem = tmdbProblem(error, connected);
               const next = nextSearchPage(credential, term, filters, catalog);
               const saved = cachedMovies(credential, term, filters, catalog) ?? cached ?? [];
               setResult((previous) => ({
                  query,
                  attempt,
                  movies: previous?.query === query ? previous.movies : saved,
                  problem,
                  next: previous?.query === query ? (previous.next ?? next) : next,
               }));
            }
         );
      }

      pending.current = start;
      const delay =
         term && !immediate && catalogNeedsRefresh(term, filters, catalog) ? typingDelay : 0;
      const timer = setTimeout(start, delay);
      return () => {
         pending.current = undefined;
         clearTimeout(timer);
         controller.abort();
      };
   }, [
      credential,
      connected,
      term,
      filters,
      query,
      attempt,
      cached,
      catalog,
      progressive,
      forced,
      request.query,
   ]);

   const loading = !!credential && connected && (current?.attempt !== attempt || !!current.stage);
   const problem = loading ? undefined : current?.problem;

   useEffect(() => {
      if (!credential || !connected || !progressive || loading || current?.expanding) return;

      /**
       * Reopens the current query if its saved pages are due for an update. Takes no inputs.
       * @returns Nothing.
       */
      function revalidate() {
         if (AppState.currentState !== 'active' || !catalogNeedsRefresh(term, filters, catalog))
            return;
         setRequest((previous) => ({ attempt: previous.attempt + 1, query }));
      }

      const timer = setInterval(revalidate, cacheCheckInterval);
      const subscription = AppState.addEventListener('change', revalidate);
      return () => {
         clearInterval(timer);
         subscription.remove();
      };
   }, [
      credential,
      connected,
      progressive,
      loading,
      current?.expanding,
      term,
      filters,
      catalog,
      query,
   ]);

   /**
    * Runs the current query again.
    * @param force Whether to request a new copy of the cached pages.
    * @returns Nothing.
    */
   function repeat(force: boolean) {
      if (loading || !connected || !credential) return;
      setRequest((previous) => ({ attempt: previous.attempt + 1, query, force }));
   }

   /**
    * Appends pages in order until new visible titles arrive or the batch is exhausted.
    * @param visible Optional predicate for titles displayed in the grid.
    * @returns A promise that settles after updating pagination state.
    */
   async function loadMore(visible?: (movie: Film) => boolean) {
      if (!current?.next || current.expanding || loading || paging.current === current) return;
      paging.current = current;
      const signal = active.current;
      const page = { ...current, expanding: true, pageProblem: undefined };
      setResult(page);
      const entries = new Map(current.movies.map((movie) => [libraryKey(movie), movie]));
      let next: NextSearchPage | undefined = current.next;
      let added = false;
      let pageProblem: TmdbProblem | undefined;
      try {
         for (let count = 0; next && !added && count < pagesPerLoad; count++) {
            const batch = await next(signal);
            if (signal?.aborted) return;
            next = batch.next;
            for (const movie of batch.movies) {
               const id = libraryKey(movie);
               if (entries.has(id)) continue;
               entries.set(id, movie);
               if (!visible || visible(movie)) added = true;
            }
         }
      } catch (error: unknown) {
         if (signal?.aborted) return;
         pageProblem = tmdbProblem(error, connected);
      }
      setResult((previous) =>
         previous === page
            ? {
                 ...current,
                 movies: [...entries.values()],
                 next,
                 pageProblem,
                 pauseAutoPaging: !added,
              }
            : previous
      );
   }

   return {
      movies: current?.movies ?? cached ?? [],
      loading,
      refreshing: loading && forced,
      stage: current?.stage,
      submit: () => pending.current?.(),
      problem,
      attempt,
      loadMore: !loading && current?.next ? loadMore : undefined,
      expanding: current?.expanding,
      pageProblem: current?.pageProblem,
      autoPaging:
         !problem && !current?.pauseAutoPaging && !current?.pageProblem && !current?.expanding,
      retry: () => repeat(false),
      refresh: () => repeat(true),
   };
}
