import { useCallback, useEffect, useMemo, useState } from 'react';
import { Platform, View } from 'react-native';

import {
   CatalogControls,
   CollectionGrid,
   CollectionPreview,
   GenreChoices,
   ShelfHeading,
   titleCount,
} from '@/src/collection';
import { Hero } from '@/src/films';
import { indexLibrary, searchLibrary } from '@/src/library';
import { type Catalog, catalogs, type Film, libraryKey } from '@/src/model';
import { recommendationsFor } from '@/src/recommendations';
import { rankTitles, searchPhrase } from '@/src/search';
import { useSession } from '@/src/session';
import { Sheet } from '@/src/sheets';
import { layout as l, useColors } from '@/src/theme';
import {
   allGenres,
   catalogGenres,
   defaultCatalogFilters,
   matchesCatalogFilters,
   type TmdbProblem,
} from '@/src/tmdb';
import { TmdbFeedback, TmdbLoading } from '@/src/tmdb-feedback';
import { Button, CategoryTags, Icon, Page, SearchField, T, Tap } from '@/src/ui';
import { useCatalog } from '@/src/use-catalog';

/**
 * Loads personalized picks while the unfiltered catalog is visible.
 * @param enabled Whether to request suggestions.
 * @returns Suggestions for the current account, if available.
 */
function useRecommendations(enabled: boolean) {
   const { credential, library, tmdbSync } = useSession();
   const syncEnabled = tmdbSync === 'active';
   const [recommended, setRecommended] = useState<{
      credential: string;
      syncEnabled: boolean;
      results: Awaited<ReturnType<typeof recommendationsFor>>;
   }>();
   useEffect(() => {
      if (!enabled) return;
      const controller = new AbortController();
      const { signal } = controller;
      recommendationsFor(credential, library, syncEnabled, signal).then(
         (results) => {
            if (!signal.aborted) setRecommended({ credential, syncEnabled, results });
         },
         () => {
            if (!signal.aborted) setRecommended(undefined);
         }
      );
      return () => controller.abort();
   }, [enabled, credential, library, syncEnabled]);
   return recommended?.credential === credential && recommended.syncEnabled === syncEnabled
      ? recommended.results
      : undefined;
}

/**
 * Selects an illustrated cover from the strongest available candidates.
 * @param movies Eligible titles in rank order.
 * @param index Current cover rotation.
 * @returns A featured title or undefined without artwork.
 */
function pickCover(movies: Film[], index: number) {
   const backdrops = movies.filter((movie) => movie.backdrop);
   const covers = backdrops.length ? backdrops : movies.filter((movie) => movie.poster);
   return covers.length ? covers[index % covers.length] : undefined;
}

/**
 * Promotes one title while keeping the other grid positions stable.
 * @param results Visible titles across all pages.
 * @param firstPage Visible titles from the original page.
 * @param index Current cover rotation.
 * @param suggestion Optional personalized cover.
 * @returns The featured title and the remaining grid without duplicates.
 */
function featureTitle(results: Film[], firstPage: Film[], index: number, suggestion?: Film) {
   const popular = pickCover(firstPage, index);
   const cover = suggestion ?? popular;
   if (!cover) return { movies: results };

   const coverKey = libraryKey(cover);
   const reservedKey = popular ? libraryKey(popular) : coverKey;
   const movies = results.filter((movie) => libraryKey(movie) !== reservedKey);
   if (popular && reservedKey !== coverKey) {
      const slot = movies.findIndex((movie) => libraryKey(movie) === coverKey);
      if (slot >= 0) movies[slot] = popular;
      else movies.splice(firstPage.length - 1, 0, popular);
   }
   return { cover, personalized: !!suggestion, movies };
}

/**
 * Edits the genre selection without changing the active results.
 * @param props Filter sheet options.
 * @param props.catalog Optional media restriction.
 * @param props.initial Applied genres.
 * @param props.close Dismisses pending changes.
 * @param props.apply Receives the confirmed genre selection.
 * @returns A scrollable selection sheet.
 */
function ExploreFilters({
   catalog,
   initial,
   close,
   apply,
}: {
   catalog?: Catalog;
   initial: string[];
   close: () => void;
   apply: (genres: string[]) => void;
}) {
   const [draft, setDraft] = useState(initial);
   return (
      <Sheet
         title="Filtros"
         close={close}
         footer={
            <View style={l.row}>
               {!!draft.length && (
                  <View style={l.filterReset}>
                     <Button
                        title="Limpiar"
                        variant="soft"
                        onPress={() => setDraft(defaultCatalogFilters)}
                     />
                  </View>
               )}
               <Button title="Ver resultados" onPress={() => apply(draft)} />
            </View>
         }
      >
         <GenreChoices
            genres={catalog ? catalogGenres[catalog] : allGenres}
            value={draft}
            onChange={setDraft}
         />
      </Sheet>
   );
}

/**
 * Displays pagination and recovery controls below the current results.
 * @param props Page controls.
 * @param props.empty Whether the loaded pages have no matching titles.
 * @param props.loading Whether another page is being requested.
 * @param props.problem Failure of the most recent page request.
 * @param props.load Requests the next page.
 * @returns The grid footer.
 */
function MoreResults({
   empty,
   loading,
   problem,
   load,
}: {
   empty: boolean;
   loading?: boolean;
   problem?: TmdbProblem;
   load: () => void;
}) {
   const c = useColors();
   const s = useSession();
   return (
      <View style={l.libraryTools}>
         {problem ? (
            <TmdbFeedback
               problem={problem}
               search="page"
               retry={problem !== 'key' ? load : undefined}
               settings={problem === 'limit' ? undefined : () => s.open({ name: 'TMDB' })}
            />
         ) : loading ? (
            <TmdbLoading
               label="Cargando más títulos…"
               slowLabel="La siguiente página está tardando más de lo habitual…"
            />
         ) : (
            <View style={[l.moreTitles, l.feedback]}>
               {empty && (
                  <T
                     kind="label"
                     color={c.muted}
                     style={l.centerText}
                     accessibilityLiveRegion="polite"
                  >
                     No hay coincidencias en los títulos cargados.
                  </T>
               )}
               <Button compact variant="soft" title="Ver más" onPress={load} />
            </View>
         )}
      </View>
   );
}

/**
 * Presents featured titles and searches local and connected catalogs.
 * @param props Discovery options.
 * @param props.active Whether the catalog is the visible screen.
 * @returns The discovery screen.
 */
export function Explore({ active }: { active: boolean }) {
   const c = useColors();
   const s = useSession();
   const [query, setQuery] = useState('');
   const [catalog, setCatalog] = useState<Catalog>();
   const [selection, setSelection] = useState(defaultCatalogFilters);
   const [filtering, setFiltering] = useState(false);
   const term = query.trim().replace(/\s+/g, ' ');
   const feed = useCatalog(term, selection, catalog);
   const filtered = !!catalog || !!selection.length;
   const discover = !term && !filtered && !feed.problem;
   const profile = useRecommendations(active && discover && !feed.loading && !!feed.movies.length);
   const index = useMemo(() => indexLibrary(s.library), [s.library]);
   const local = useMemo(() => {
      if (!term && !feed.problem) return [];
      const phrase = searchPhrase(term);
      if (term && !phrase) return [];
      return searchLibrary(index.titles, phrase, 'Todo', catalog)
         .map(({ movie }) => movie)
         .filter((movie) => matchesCatalogFilters(movie, selection));
   }, [index, term, catalog, selection, feed.problem]);
   /**
    * Checks whether a title is eligible for discovery or a search.
    * @param movie Catalog title.
    * @returns Whether to display the title.
    */
   const visible = useCallback(
      (movie: Film) => {
         if (term) return true;
         if (movie.media !== 'tv' && profile?.ratedIds.has(movie.id)) return false;
         const entry = s.library[libraryKey(movie)];
         return !entry?.viewing && !entry?.progress && !entry?.pending;
      },
      [term, s.library, profile]
   );

   const results = useMemo(() => {
      if (term)
         return local.length ? rankTitles(term, [...feed.movies, ...local], []) : feed.movies;
      return (feed.movies.length ? feed.movies : local).filter(visible);
   }, [term, feed.movies, local, visible]);

   const { cover, personalized, movies } = useMemo(() => {
      if (!discover || results.length < 2) return { movies: results };
      const suggestion = profile && pickCover(profile.movies.filter(visible), s.cover);
      const firstPage = feed.firstPage?.filter(visible) ?? results;
      return featureTitle(results, firstPage, s.cover, suggestion);
   }, [discover, results, profile, visible, s.cover, feed.firstPage]);
   const count = movies.length + (cover ? 1 : 0);

   /**
    * Loads the next batch for the current results. Takes no inputs.
    * @returns Nothing.
    */
   function loadMore() {
      void feed.loadMore?.(visible);
   }

   const searchLabel = catalog ? 'Buscar ' + catalog.toLowerCase() : 'Buscar películas y series';
   const summarizeGenres = selection.length > 2;
   const resetKey = JSON.stringify([term, catalog, selection]);
   const loadingLabel = feed.refreshing
      ? 'Actualizando títulos…'
      : !term
        ? 'Cargando títulos…'
        : feed.stage === 'similar'
          ? 'Buscando títulos similares…'
          : results.length
            ? 'Buscando más resultados…'
            : 'Buscando…';
   const shuffle = !term && movies.length > 1 && (
      <Tap
         style={[l.row, l.fieldAction]}
         onPress={() =>
            s.open({
               name: 'Ficha',
               movie: movies[Math.floor(Math.random() * movies.length)],
               random: true,
            })
         }
      >
         <Icon name="shuffle" color={c.accent} />
         <T kind="label" color={c.accent}>
            Al azar
         </T>
      </Tap>
   );
   const controls = (
      <View style={l.libraryTools}>
         <CatalogControls
            options={catalogs}
            media={catalog}
            onChange={(media) => {
               setCatalog(media);
               if (media)
                  setSelection(selection.filter((genre) => catalogGenres[media].includes(genre)));
            }}
            openFilters={() => setFiltering(true)}
         />
         <CategoryTags
            compact
            names={summarizeGenres ? [`${selection.length} géneros`] : selection}
            removeLabel="Quitar filtro"
            onRemove={(genre) =>
               setSelection(
                  summarizeGenres
                     ? defaultCatalogFilters
                     : selection.filter((item) => item !== genre)
               )
            }
         />
         {feed.problem && (
            <TmdbFeedback
               problem={feed.problem}
               search={results.length ? 'partial' : 'empty'}
               retry={s.connected && feed.problem !== 'key' ? feed.retry : undefined}
               settings={
                  s.connected && feed.problem !== 'limit'
                     ? () => s.open({ name: 'TMDB' })
                     : undefined
               }
               local={!!results.length && !feed.movies.length}
            />
         )}
         {cover && (
            <Tap
               label={personalized ? `Para ti, ${cover.title}` : cover.title}
               onPress={() => s.open({ name: 'Ficha', movie: cover })}
            >
               <Hero movie={cover} personalized={personalized} />
            </Tap>
         )}
         {feed.loading ? (
            <View style={l.shelfHeading}>
               <TmdbLoading
                  key={resetKey}
                  label={loadingLabel}
                  slowLabel="El catálogo está tardando más de lo habitual…"
                  preview={discover && !results.length ? 'cover' : undefined}
               />
            </View>
         ) : (
            !!results.length && (
               <ShelfHeading
                  action={shuffle}
                  title={
                     feed.problem && !feed.movies.length
                        ? 'Mi biblioteca'
                        : term || selection.length
                          ? 'Resultados'
                          : 'Populares'
                  }
               />
            )
         )}
      </View>
   );

   const footer = feed.loadMore ? (
      <MoreResults
         empty={!results.length}
         loading={feed.expanding}
         problem={feed.pageProblem}
         load={loadMore}
      />
   ) : undefined;
   const empty = feed.loading ? (
      <CollectionPreview />
   ) : feed.problem || footer ? null : (
      <View style={[l.center, l.emptyLibrary]}>
         <T kind="label" color={c.muted} style={l.centerText} accessibilityLiveRegion="polite">
            {filtered
               ? 'No hay títulos con estos filtros.'
               : term
                 ? 'No encontramos coincidencias. Prueba con otra palabra del título.'
                 : 'No hay títulos disponibles por ahora.'}
         </T>
         {filtered ? (
            <Button
               compact
               variant="soft"
               title={term ? 'Buscar en todo el catálogo' : 'Quitar filtros'}
               onPress={() => {
                  setCatalog(undefined);
                  setSelection(defaultCatalogFilters);
               }}
            />
         ) : term ? (
            <Button compact variant="soft" title="Limpiar búsqueda" onPress={() => setQuery('')} />
         ) : (
            <Button compact variant="soft" title="Reintentar" onPress={feed.retry} />
         )}
      </View>
   );

   return (
      <Page
         title="Explorar"
         headerAction={
            <View style={l.row}>
               {!!count && (
                  <T kind="label" color={c.muted} accessibilityLiveRegion="polite">
                     {titleCount(count)}
                  </T>
               )}
               {Platform.OS === 'web' && (
                  <Button
                     compact
                     title="Actualizar"
                     variant="soft"
                     disabled={feed.loading}
                     onPress={feed.refresh}
                  />
               )}
            </View>
         }
         list={
            <CollectionGrid
               section="Explorar"
               movies={movies}
               controls={controls}
               empty={empty}
               footer={footer}
               resetKey={resetKey}
               onEndReached={feed.loadMore && feed.autoPaging ? loadMore : undefined}
               onRefresh={feed.refresh}
               refreshing={feed.refreshing}
            />
         }
      >
         <SearchField
            compact
            label={searchLabel}
            placeholder={searchLabel}
            value={query}
            onChange={setQuery}
            onSubmit={feed.submit}
         />
         {filtering && (
            <ExploreFilters
               catalog={catalog}
               initial={selection}
               close={() => setFiltering(false)}
               apply={(genres) => {
                  setSelection(genres);
                  setFiltering(false);
               }}
            />
         )}
      </Page>
   );
}
