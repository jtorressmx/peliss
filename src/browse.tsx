import {
   type ComponentRef,
   useCallback,
   useEffect,
   useLayoutEffect,
   useMemo,
   useRef,
   useState,
} from 'react';
import { ScrollView, View } from 'react-native';

import { CatalogControls, CollectionGrid, CollectionPreview, GenreChoices } from '@/src/collection';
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
import {
   Button,
   CategoryTags,
   Icon,
   Page,
   Round,
   SearchField,
   ShelfHeading,
   T,
   Tap,
} from '@/src/ui';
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
 * Pages through illustrated catalog titles.
 * @param props Carousel options.
 * @param props.covers Titles in display order.
 * @param props.personalized Whether the first title is a personalized suggestion.
 * @returns Featured cards and their paging controls.
 */
function FeaturedCarousel({ covers, personalized }: { covers: Film[]; personalized: boolean }) {
   const c = useColors();
   const s = useSession();
   const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
   const current = useRef(0);
   const [page, setPage] = useState(0);
   const [width, setWidth] = useState(0);
   const last = covers.length - 1;

   useLayoutEffect(() => {
      if (width && current.current)
         scroll.current?.scrollTo({ x: width * current.current, animated: false });
   }, [width]);

   /**
    * Scrolls to the requested neighboring title.
    * @param index Destination page.
    * @returns Nothing.
    */
   function goTo(index: number) {
      scroll.current?.scrollTo({ x: width * index, animated: s.motionEnabled });
   }

   return (
      <View
         style={l.loadingCover}
         onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
      >
         {width > 0 && (
            <ScrollView
               ref={scroll}
               horizontal
               pagingEnabled
               scrollEnabled={last > 0}
               showsHorizontalScrollIndicator={false}
               keyboardShouldPersistTaps="handled"
               scrollEventThrottle={16}
               onScroll={({ nativeEvent }) => {
                  const index = Math.max(
                     0,
                     Math.min(last, Math.round(nativeEvent.contentOffset.x / width))
                  );
                  if (index !== current.current) {
                     current.current = index;
                     setPage(index);
                  }
               }}
            >
               {covers.map((movie, index) => {
                  const suggested = index === 0 && personalized;
                  const hero = <Hero movie={movie} personalized={suggested} />;
                  return (
                     <View key={libraryKey(movie)} style={[l.carouselSlide, { width }]}>
                        {index === page ? (
                           <Tap
                              label={[
                                 suggested ? 'Para ti' : '',
                                 movie.title,
                                 movie.media === 'tv' ? 'Serie' : '',
                              ]
                                 .filter(Boolean)
                                 .join(', ')}
                              onPress={() => s.open({ name: 'Ficha', movie })}
                           >
                              {hero}
                           </Tap>
                        ) : (
                           <View aria-hidden importantForAccessibility="no-hide-descendants">
                              {hero}
                           </View>
                        )}
                     </View>
                  );
               })}
            </ScrollView>
         )}
         {last > 0 && (
            <View style={[l.row, l.center]}>
               <Round
                  name="back"
                  appearance="plain"
                  label="Destacado anterior"
                  disabled={!width || page === 0}
                  onPress={() => goTo(page - 1)}
               />
               <View
                  style={l.row}
                  accessibilityRole="text"
                  accessibilityLabel={`Destacado ${page + 1} de ${covers.length}`}
                  accessibilityLiveRegion="polite"
               >
                  {covers.map((movie, index) => (
                     <View
                        key={libraryKey(movie)}
                        style={[
                           l.carouselDot,
                           { backgroundColor: index === page ? c.accent : c.faint },
                           index === page && l.carouselCurrentDot,
                        ]}
                     />
                  ))}
               </View>
               <Round
                  name="next"
                  appearance="plain"
                  label="Siguiente destacado"
                  disabled={!width || page === last}
                  onPress={() => goTo(page + 1)}
               />
            </View>
         )}
      </View>
   );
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

   const { covers, personalized, movies } = useMemo(() => {
      if (!discover || results.length < 2)
         return { covers: [], personalized: false, movies: results };
      const suggestion = profile && pickCover(profile.movies.filter(visible), s.cover);
      const firstPage = feed.firstPage?.filter(visible) ?? results;
      const featured = featureTitle(results, firstPage, s.cover, suggestion);
      if (!featured.cover) return { covers: [], personalized: false, movies: results };
      const coverKey = libraryKey(featured.cover);
      const additional = firstPage
         .filter((movie) => movie.backdrop && libraryKey(movie) !== coverKey)
         .slice(0, 4);
      return { ...featured, covers: [featured.cover, ...additional] };
   }, [discover, results, profile, visible, s.cover, feed.firstPage]);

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
   const candidates = useMemo(() => {
      if (term) return [];
      const films = results.filter((movie) => !movie.media);
      return films.length ? films : results;
   }, [results, term]);
   const shuffle = candidates.length > 1 && (
      <Tap
         style={[l.row, l.fieldAction]}
         onPress={() => s.open({ name: 'Ruleta', catalog: 'Explorar', movies: candidates })}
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
         {!!covers.length && (
            <FeaturedCarousel
               key={JSON.stringify(covers.map(libraryKey))}
               covers={covers}
               personalized={personalized}
            />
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
