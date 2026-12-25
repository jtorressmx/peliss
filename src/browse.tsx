import { Image } from 'expo-image';
import {
   type ComponentRef,
   memo,
   useCallback,
   useEffect,
   useLayoutEffect,
   useMemo,
   useRef,
   useState,
} from 'react';
import { Platform, ScrollView, View } from 'react-native';

import { useScaledWidth } from '@/src/android-preview';
import { CatalogControls, CollectionGrid, GenreChoices } from '@/src/collection';
import { Hero } from '@/src/films';
import { indexLibrary, searchLibrary } from '@/src/library';
import { Loading } from '@/src/loading';
import {
   type Catalog,
   catalogs,
   type Film,
   isCatalogTitle,
   type Library,
   libraryKey,
} from '@/src/model';
import { useAndroidKeyboard } from '@/src/navigation';
import { recommendationsFor } from '@/src/recommendations';
import { rankTitles, searchPhrase } from '@/src/search';
import { useSession } from '@/src/session';
import { Sheet } from '@/src/sheets';
import {
   compactMascotWidth,
   compactSearchWidth,
   layout as l,
   mascotSize,
   useColors,
} from '@/src/theme';
import {
   allGenres,
   catalogGenres,
   defaultCatalogFilters,
   matchesCatalogFilters,
   type TmdbProblem,
} from '@/src/tmdb';
import { TmdbFeedback } from '@/src/tmdb-feedback';
import {
   Button,
   CategoryTags,
   EmptyState,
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
 * @param library Library snapshot from the last catalog refresh.
 * @returns Suggestions for the current account, if available.
 */
function useRecommendations(enabled: boolean, library: Library) {
   const { credential, tmdbSync } = useSession();
   const syncEnabled = tmdbSync === 'active';
   const [recommended, setRecommended] = useState<{
      credential: string;
      syncEnabled: boolean;
      library: Library;
      results: Awaited<ReturnType<typeof recommendationsFor>>;
   }>();
   const current =
      recommended?.credential === credential &&
      recommended.syncEnabled === syncEnabled &&
      recommended.library === library
         ? recommended.results
         : undefined;
   useEffect(() => {
      if (!enabled || current) return;
      const controller = new AbortController();
      const { signal } = controller;
      recommendationsFor(credential, library, syncEnabled, signal).then(
         (results) => {
            if (!signal.aborted) setRecommended({ credential, syncEnabled, library, results });
         },
         () => {
            if (!signal.aborted) setRecommended(undefined);
         }
      );
      return () => controller.abort();
   }, [enabled, credential, library, syncEnabled, current]);
   return current;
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
 * Moves the primary cover out of the grid and keeps the remaining positions stable.
 * @param results Visible titles across all pages.
 * @param firstPage Visible titles from the original page.
 * @param index Current cover rotation.
 * @returns The featured title and the remaining grid.
 */
function featureTitle(results: Film[], firstPage: Film[], index: number) {
   const cover = pickCover(firstPage, index);
   if (!cover) return { movies: results };
   const coverKey = libraryKey(cover);
   return { cover, movies: results.filter((movie) => libraryKey(movie) !== coverKey) };
}

/**
 * Pages through illustrated catalog titles.
 * @param props Carousel options.
 * @param props.covers Titles in display order.
 * @param props.suggestion Key of the personalized suggestion, if available.
 * @returns Featured cards with swipe and button navigation.
 */
const FeaturedCarousel = memo(function FeaturedCarousel({
   covers,
   suggestion,
}: {
   covers: Film[];
   suggestion?: string;
}) {
   const s = useSession();
   const c = useColors();
   const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
   const [current, setCurrent] = useState(0);
   const [width, setWidth] = useState(0);
   const last = covers.length - 1;
   if (current > last) setCurrent(last);
   const previousWidth = useRef(0);

   useLayoutEffect(() => {
      if (width && width !== previousWidth.current) {
         scroll.current?.scrollTo({ x: width * current, animated: false });
         previousWidth.current = width;
      }
   }, [width, current]);

   /**
    * Navigates to a featured title using the active motion preference.
    * @param index Zero-based destination in the visible cover set.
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
               removeClippedSubviews={false}
               scrollEnabled={last > 0}
               showsHorizontalScrollIndicator={false}
               keyboardShouldPersistTaps="handled"
               scrollEventThrottle={16}
               onScroll={({ nativeEvent }) => {
                  const index = Math.max(
                     0,
                     Math.min(last, Math.round(nativeEvent.contentOffset.x / width))
                  );
                  if (index !== current) setCurrent(index);
               }}
            >
               {covers.map((movie, index) => {
                  const suggested = libraryKey(movie) === suggestion;
                  return (
                     <View
                        key={libraryKey(movie)}
                        style={[l.carouselSlide, { width }]}
                        aria-hidden={current !== index}
                        importantForAccessibility={
                           current === index ? 'auto' : 'no-hide-descendants'
                        }
                     >
                        <Tap
                           tabIndex={current === index ? 0 : -1}
                           dimOnPress={false}
                           label={[
                              suggested ? 'Para ti' : '',
                              movie.title,
                              movie.media === 'tv' ? 'Serie' : '',
                           ]
                              .filter(Boolean)
                              .join(', ')}
                           onPress={() => s.open({ name: 'Ficha', movie })}
                        >
                           <Hero movie={movie} personalized={suggested} primary={index === 0} />
                        </Tap>
                     </View>
                  );
               })}
            </ScrollView>
         )}
         {width > 0 && last > 0 && (
            <View style={[l.row, l.center]}>
               <Round
                  name="back"
                  appearance="plain"
                  label="Portada anterior"
                  disabled={current === 0}
                  onPress={() => goTo(current - 1)}
               />
               <View
                  accessible
                  accessibilityLiveRegion="polite"
                  accessibilityLabel={`Portada ${current + 1} de ${covers.length}`}
                  style={[l.row, l.carouselSteps]}
               >
                  {covers.map((movie, index) => (
                     <View
                        key={libraryKey(movie)}
                        style={[
                           l.carouselDot,
                           current === index && l.carouselCurrent,
                           { backgroundColor: current === index ? c.accent : c.faint },
                        ]}
                     />
                  ))}
               </View>
               <Round
                  name="next"
                  appearance="plain"
                  label="Portada siguiente"
                  disabled={current === last}
                  onPress={() => goTo(current + 1)}
               />
            </View>
         )}
      </View>
   );
});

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
            <Loading
               preview="posters"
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
 * Presents featured titles and searches local and connected catalogs in the available space.
 * @param props Discovery options.
 * @param props.active Whether the catalog is the visible screen.
 * @param props.popularLibrary Library snapshot from the last catalog refresh.
 * @param props.onRefresh Receives notice of a manual catalog refresh.
 * @returns The discovery screen.
 */
export function Explore({
   active,
   popularLibrary,
   onRefresh,
}: {
   active: boolean;
   popularLibrary: Library;
   onRefresh: () => void;
}) {
   const c = useColors();
   const s = useSession();
   const [query, setQuery] = useState('');
   const [catalog, setCatalog] = useState<Catalog>();
   const [selection, setSelection] = useState(defaultCatalogFilters);
   const [filtering, setFiltering] = useState(false);
   const width = useScaledWidth();
   const narrow = width < compactSearchWidth;
   const compactMascot = width < compactMascotWidth;
   const typing = useAndroidKeyboard();
   const term = query.trim().replace(/\s+/g, ' ');
   const feed = useCatalog(term, selection, catalog);
   const filtered = !!catalog || !!selection.length;
   const discover = !term && !filtered && !feed.problem;
   const profile = useRecommendations(
      s.connected && !!s.credential && discover && !feed.loading && !!feed.movies.length,
      popularLibrary
   );
   const local = useMemo(() => {
      if (!term && !feed.problem) return [];
      const phrase = searchPhrase(term);
      if (term && !phrase) return [];
      const { titles } = indexLibrary(s.library);
      return searchLibrary(titles, phrase, 'Todo', catalog)
         .map(({ movie }) => movie)
         .filter((movie) => isCatalogTitle(movie) && matchesCatalogFilters(movie, selection));
   }, [s.library, term, catalog, selection, feed.problem]);
   /**
    * Checks whether a title is eligible for discovery or a search.
    * @param movie Catalog title.
    * @returns Whether to display the title.
    */
   const visible = useCallback(
      (movie: Film) => {
         if (term) return true;
         const key = libraryKey(movie);
         const entry = s.library[key];
         if (movie.media === 'tv') return !entry?.progress && !entry?.pending;
         const previous = popularLibrary[key];
         const newlyRated = entry?.viewing?.rating != null && !previous?.viewing;
         if (newlyRated) return !previous?.pending;
         return !profile?.ratedIds.has(movie.id) && !entry?.viewing && !entry?.pending;
      },
      [term, s.library, profile, popularLibrary]
   );

   const results = useMemo(() => {
      if (term)
         return local.length ? rankTitles(term, [...feed.movies, ...local], []) : feed.movies;
      return (feed.movies.length ? feed.movies : local).filter(visible);
   }, [term, feed.movies, local, visible]);

   const { covers, suggestionKey, movies } = useMemo<{
      covers: Film[];
      movies: Film[];
      suggestionKey?: string;
   }>(() => {
      if (!discover || results.length < 2) return { covers: [], movies: results };
      const suggestion = profile && pickCover(profile.movies.filter(visible), s.cover);
      const firstPage = feed.firstPage?.filter(visible) ?? results;
      const featured = featureTitle(results, firstPage, s.cover);
      if (!featured.cover) return { covers: [], movies: results };
      const coverKey = libraryKey(featured.cover);
      const additional = firstPage
         .filter((movie) => movie.backdrop && libraryKey(movie) !== coverKey)
         .slice(0, 4);
      const covers = [featured.cover, ...additional];
      const suggestionKey = suggestion ? libraryKey(suggestion) : undefined;
      if (suggestion && !covers.some((movie) => libraryKey(movie) === suggestionKey))
         covers.push(suggestion);
      return { ...featured, covers, suggestionKey };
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
   const nativeRefreshing = feed.refreshing && Platform.OS !== 'web';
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
            showIcons={!narrow}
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
         {!!covers.length && <FeaturedCarousel covers={covers} suggestion={suggestionKey} />}

         {!covers.length &&
            !term &&
            !filtered &&
            feed.loading &&
            !nativeRefreshing &&
            !results.length && <Loading label="Cargando destacados" preview="cover" />}
         {!!results.length && (
            <ShelfHeading
               waitForArtwork
               action={shuffle}
               title={
                  feed.problem && !feed.movies.length
                     ? 'Mi biblioteca'
                     : term || selection.length
                       ? 'Resultados'
                       : 'Populares'
               }
            />
         )}
         {feed.loading && !nativeRefreshing && !!results.length && (
            <Loading
               key={resetKey}
               label={loadingLabel}
               slowLabel="La actualización está tardando más de lo habitual."
            />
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
   const empty = nativeRefreshing ? null : feed.loading ? (
      <Loading
         key={resetKey}
         label={loadingLabel}
         preview="posters"
         rows={2}
         slowLabel="El catálogo está tardando más de lo habitual."
      />
   ) : feed.problem || footer ? null : (
      <EmptyState
         art="searchPopcorn"
         compact={typing}
         title={term && !filtered ? 'No encontramos coincidencias' : undefined}
         message={
            filtered
               ? 'No hay títulos con estos filtros.'
               : term
                 ? 'Prueba con otra palabra del título.'
                 : 'No hay títulos disponibles por ahora.'
         }
      >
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
      </EmptyState>
   );

   return (
      <Page
         title={typing ? undefined : 'Explorar'}
         headerAction={
            !narrow &&
            (!!results.length || feed.loading) && (
               <View
                  style={[l.marquee, compactMascot && l.compactMarquee]}
                  aria-hidden
                  pointerEvents="none"
               >
                  {!compactMascot && (
                     <>
                        <Image
                           source={require('@/assets/opening/kernel-1.png')}
                           style={l.kernelLeft}
                        />
                        <Image
                           source={require('@/assets/opening/kernel-2.png')}
                           style={l.kernelRight}
                        />
                     </>
                  )}
                  <View style={[l.peek, compactMascot && l.compactPeek]}>
                     <Icon
                        name={term ? 'searchPopcorn' : 'popcorn'}
                        size={compactMascot ? mascotSize.smallPeek : mascotSize.peek}
                     />
                  </View>
               </View>
            )
         }
         list={
            <CollectionGrid
               section="Explorar"
               movies={movies}
               controls={controls}
               empty={empty}
               footer={footer}
               resetKey={resetKey}
               onEndReached={active && feed.loadMore && feed.autoPaging ? loadMore : undefined}
               onRefresh={() => {
                  if (feed.refresh()) onRefresh();
               }}
               refreshing={feed.refreshing}
            />
         }
      >
         <SearchField
            compact
            label={searchLabel}
            placeholder={narrow && !catalog ? 'Buscar título' : searchLabel}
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
