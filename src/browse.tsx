import { useCallback, useEffect, useMemo, useState } from 'react';
import { Platform, View } from 'react-native';

import {
   CatalogControls,
   CollectionGrid,
   CollectionItem,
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
import { Button, CategoryTags, Icon, Page, Round, SearchField, T, Tap } from '@/src/ui';
import { useCatalog } from '@/src/use-catalog';

/**
 * Displays a short catalog collection in a grid.
 * @param props Collection options.
 * @param props.section Catalog providing the titles.
 * @param props.movies Ordered titles.
 * @returns A collection of interactive titles.
 */
function Collection({ section, movies }: { section: 'Inicio' | 'Explorar'; movies: Film[] }) {
   return (
      <View style={[l.wrap, l.gridRow, { columnGap: 0, rowGap: l.row.gap }]}>
         {movies.map((movie) => (
            <CollectionItem key={libraryKey(movie)} movie={movie} section={section} />
         ))}
      </View>
   );
}

/**
 * Presents the cover and personalized suggestions.
 * @param props Home options.
 * @param props.active Whether the home screen is visible.
 * @returns The home screen.
 */
export function Home({ active }: { active: boolean }) {
   const c = useColors();
   const s = useSession();
   const { connected, credential, library } = s;
   const syncEnabled = s.tmdbSync === 'active';
   const feed = useCatalog('', defaultCatalogFilters, 'Películas', false);
   const catalog = feed.movies;
   const hasCatalog = catalog.length > 0;
   const [recommended, setRecommended] = useState<{
      credential: string;
      syncEnabled: boolean;
      results: Awaited<ReturnType<typeof recommendationsFor>>;
   }>();
   const attempt = feed.attempt;
   useEffect(() => {
      if (!active || !connected || !hasCatalog) return;
      let current = true;
      recommendationsFor(credential, library, syncEnabled).then(
         (results) => {
            if (current) setRecommended({ credential, syncEnabled, results });
         },
         () => {
            if (current) setRecommended(undefined);
         }
      );
      return () => {
         current = false;
      };
   }, [active, connected, credential, library, hasCatalog, attempt, syncEnabled]);
   const profile =
      recommended?.credential === credential && recommended.syncEnabled === syncEnabled
         ? recommended.results
         : undefined;
   const unseen = catalog.filter(
      (movie) => !library[movie.id]?.viewing && !profile?.ratedIds.has(movie.id)
   );
   const covers = unseen.length ? unseen : catalog;
   const cover = covers.length ? covers[s.cover % covers.length] : undefined;
   const personal = (profile?.movies ?? []).filter(
      (movie) =>
         movie.id !== cover?.id && !library[movie.id]?.viewing && !library[movie.id]?.favorite
   );
   const popular = [...new Map(unseen.map((movie) => [movie.id, movie])).values()].filter(
      (movie) => movie.id !== cover?.id
   );
   const entries = Object.values(library);
   const saved = !catalog.length && !personal.length && !!feed.problem;
   const suggestions = (
      saved ? entries.map(({ movie }) => movie) : personal.length ? personal : popular
   ).slice(0, 5);
   const options = entries.filter((entry) => entry.pending).map((entry) => entry.movie);
   const pool = options.length ? options : personal.length ? personal : catalog;
   return (
      <Page>
         <View style={l.between}>
            <T kind="display" accessibilityRole="header">
               Inicio
            </T>
            <Round
               name="find"
               label="Buscar películas y series"
               appearance="plain"
               onPress={() => s.selectTab('Explorar')}
            />
         </View>

         {cover && (
            <Tap
               style={{ marginTop: 16 }}
               label={cover.title}
               onPress={() => s.open({ name: 'Ficha', movie: cover })}
            >
               <Hero movie={cover} />
            </Tap>
         )}
         <View style={{ marginTop: 16, gap: 12 }}>
            {feed.loading && !cover && <TmdbLoading label="Cargando películas…" preview="cover" />}
            {feed.problem && (
               <TmdbFeedback
                  problem={feed.problem}
                  retry={connected && feed.problem !== 'key' ? feed.retry : undefined}
                  settings={connected ? () => s.open({ name: 'TMDB' }) : undefined}
                  local={saved && !!suggestions.length}
               />
            )}
            {!feed.loading && !feed.problem && !cover && !suggestions.length && (
               <View style={l.feedback}>
                  <T>No hay películas disponibles por ahora.</T>
                  <Button title="Reintentar" variant="soft" onPress={feed.retry} />
               </View>
            )}
         </View>
         {(!!suggestions.length || !!pool.length) && (
            <View style={[l.between, { marginVertical: 15 }]}>
               {suggestions.length ? (
                  <T kind="section" accessibilityRole="header">
                     {saved ? 'Mi biblioteca' : personal.length ? 'Para ti' : 'Populares'}
                  </T>
               ) : (
                  <View />
               )}
               {!!pool.length && (
                  <Tap
                     onPress={() =>
                        s.open({
                           name: 'Ficha',
                           movie: pool[Math.floor(Math.random() * pool.length)],
                           random: true,
                        })
                     }
                     style={[
                        l.row,
                        l.center,
                        { minWidth: 96, height: 44, borderRadius: l.circle.borderRadius },
                     ]}
                  >
                     <Icon name="shuffle" color={c.accent} />
                     <T kind="small" color={c.accent}>
                        Al azar
                     </T>
                  </Tap>
               )}
            </View>
         )}
         <Collection section="Inicio" movies={suggestions} />
      </Page>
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
 * Searches local and connected film and series catalogs. Takes no inputs.
 * @returns The discovery screen.
 */
export function Explore() {
   const c = useColors();
   const s = useSession();
   const [query, setQuery] = useState('');
   const [catalog, setCatalog] = useState<Catalog>();
   const [selection, setSelection] = useState(defaultCatalogFilters);
   const [filtering, setFiltering] = useState(false);
   const term = query.trim().replace(/\s+/g, ' ');
   const feed = useCatalog(term, selection, catalog);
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
         const entry = s.library[libraryKey(movie)];
         return !entry?.viewing && !entry?.progress && !entry?.pending;
      },
      [term, s.library]
   );

   const results = useMemo(() => {
      if (term)
         return local.length ? rankTitles(term, [...feed.movies, ...local], []) : feed.movies;
      return (feed.movies.length ? feed.movies : local).filter(visible);
   }, [term, feed.movies, local, visible]);

   /**
    * Loads the next batch for the current results. Takes no inputs.
    * @returns Nothing.
    */
   function loadMore() {
      void feed.loadMore?.(visible);
   }

   const filtered = !!catalog || !!selection.length;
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
         {feed.loading ? (
            <View style={l.shelfHeading}>
               <TmdbLoading
                  key={resetKey}
                  label={loadingLabel}
                  slowLabel="El catálogo está tardando más de lo habitual…"
               />
            </View>
         ) : (
            !!results.length && (
               <ShelfHeading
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
               {!!results.length && (
                  <T kind="label" color={c.muted} accessibilityLiveRegion="polite">
                     {titleCount(results.length)}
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
               movies={results}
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
