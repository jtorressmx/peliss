import { useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';

import { FilmRow, Hero } from '@/src/films';
import {
   type Catalog,
   catalogs,
   type Film,
   libraryKey,
   normalize,
   progressLabel,
   viewingLabel,
} from '@/src/model';
import { recommendationsFor } from '@/src/recommendations';
import { lists, useSession } from '@/src/session';
import { Sheet } from '@/src/sheets';
import { layout as l, useColors } from '@/src/theme';
import {
   cachedMovies,
   catalogGenres,
   defaultCatalogFilters,
   findMovies,
   matchesCatalogFilters,
   type TmdbProblem,
   tmdbProblem,
} from '@/src/tmdb';
import { TmdbFeedback, TmdbLoading } from '@/src/tmdb-feedback';
import {
   Button,
   CategoryTags,
   Chip,
   Icon,
   Page,
   Round,
   SearchField,
   Segments,
   StatusIcon,
   T,
   Tap,
} from '@/src/ui';

const recentSearchLimit = 5;

/**
 * Displays a section's titles using the selected layout and metadata.
 * @param props Collection options.
 * @param props.section Section providing the titles and their actions.
 * @param props.movies Ordered titles.
 * @param props.history Whether to show watch dates and rating shortcuts.
 * @param props.onOpen Optional action before opening a title.
 * @returns The interactive collection.
 */
function Collection({
   section,
   movies,
   history = false,
   onOpen,
}: {
   section: 'Inicio' | 'Explorar' | 'Biblioteca';
   movies: Film[];
   history?: boolean;
   onOpen?: () => void;
}) {
   const s = useSession();
   const c = useColors();
   const mode = s.display.mode;
   const grid = mode === 'Cuadrícula';
   const card = mode === 'Fichas';
   const library = section === 'Biblioteca';
   const homeList = section === 'Inicio' && mode === 'Lista';
   const normal = grid ? l.row.gap : homeList ? 14 : l.panel.padding;
   const gap =
      s.display.density === 'Compacto'
         ? l.filmStatus.gap
         : s.display.density === 'Amplio'
           ? normal + l.feedback.gap
           : normal;
   const columns = Number(s.display.columns);
   return (
      <View
         style={
            grid ? [l.wrap, { marginHorizontal: -gap / 2, columnGap: 0, rowGap: gap }] : { gap }
         }
      >
         {movies.map((movie) => {
            const id = libraryKey(movie);
            const entry = s.library[id];
            const viewing = entry?.viewing;
            const progress = entry?.progress;
            const personal =
               library && (history || s.list !== 'Por ver')
                  ? (viewing?.rating ?? progress?.rating ?? undefined)
                  : undefined;
            const note =
               library && progress
                  ? progressLabel(progress, true)
                  : history && viewing
                    ? viewingLabel(viewing)
                    : undefined;
            return (
               <View
                  key={id}
                  style={
                     grid
                        ? { width: `${100 / columns}%`, paddingHorizontal: gap / 2 }
                        : card
                          ? [l.movieCard, { backgroundColor: c.surface }]
                          : l.row
                  }
               >
                  <Tap
                     style={[
                        !grid && !card && l.fill,
                        homeList && [
                           l.row,
                           { paddingBottom: gap, borderBottomWidth: 1, borderColor: c.line },
                        ],
                     ]}
                     onPress={() => {
                        onOpen?.();
                        s.open({ name: 'Ficha', movie });
                     }}
                  >
                     <View style={homeList && l.fill}>
                        <FilmRow
                           movie={movie}
                           entry={library ? undefined : entry}
                           popular={section === 'Explorar'}
                           personal={personal}
                           note={note}
                        />
                     </View>
                     {homeList && <Icon name="next" color={c.muted} />}
                  </Tap>
                  {history && (viewing?.rating === null || progress?.rating === null) && (
                     <Tap
                        style={[l.center, { minHeight: l.circle.height }]}
                        label={`Calificar ${movie.title}`}
                        onPress={() =>
                           s.open(
                              progress
                                 ? { name: 'Ficha', movie, editProgress: true }
                                 : { name: 'Diario', movie }
                           )
                        }
                     >
                        <T kind="label" color={c.accent}>
                           Calificar
                        </T>
                     </Tap>
                  )}
               </View>
            );
         })}
      </View>
   );
}

/**
 * Loads a catalog query and keeps its last results available during retry.
 * @param term Search phrase.
 * @param filters Active genre filters.
 * @param delay Delay before sending a request, in milliseconds.
 * @param catalog Selected media catalog.
 * @returns Results, request status and retry controls.
 */
function useCatalog(
   term: string,
   filters: string[],
   delay: number,
   catalog: Catalog = 'Películas'
) {
   const { credential, connected } = useSession();
   const [attempt, setAttempt] = useState(0);
   const refreshQuery = useRef<string | null>(null);
   const [result, setResult] = useState<{
      query: string;
      attempt: number;
      movies: Film[];
      problem?: TmdbProblem;
   }>();
   const query = JSON.stringify([credential, term, filters, catalog]);
   const current = result?.query === query ? result : undefined;
   const cached = useMemo(
      () => cachedMovies(credential, term, filters, catalog),
      [credential, term, filters, catalog]
   );
   useEffect(() => {
      if (!credential || !connected) return;
      let active = true;
      const timer = setTimeout(() => {
         const refresh = refreshQuery.current === query;
         refreshQuery.current = null;
         findMovies(credential, term, filters, catalog, refresh).then(
            (movies) => {
               if (active) setResult({ query, attempt, movies });
            },
            (error: unknown) => {
               if (active) {
                  setResult((previous) => ({
                     query,
                     attempt,
                     movies: previous?.query === query ? previous.movies : (cached ?? []),
                     problem: tmdbProblem(error, true),
                  }));
               }
            }
         );
      }, delay);
      return () => {
         active = false;
         clearTimeout(timer);
      };
   }, [credential, connected, term, filters, delay, query, attempt, cached, catalog]);
   const loading = !!credential && connected && current?.attempt !== attempt;
   const problem = !connected ? 'offline' : loading ? undefined : current?.problem;
   return {
      movies: current?.movies ?? cached ?? [],
      loading,
      problem,
      attempt,
      retry: () => {
         refreshQuery.current = query;
         setAttempt((n) => n + 1);
      },
   };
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
   const feed = useCatalog('', defaultCatalogFilters, 0);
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
 * Searches local and connected film and series catalogs. Takes no inputs.
 * @returns The discovery screen.
 */
export function Explore() {
   const c = useColors();
   const s = useSession();
   const [query, setQuery] = useState('');
   const [catalog, setCatalog] = useState<Catalog>('Películas');
   const tv = catalog === 'Series';
   const searchLabel = tv ? 'Buscar series' : 'Buscar películas';
   const [selection, setSelection] = useState(defaultCatalogFilters);
   const [draft, setDraft] = useState<string[] | null>(null);
   const term = query.trim();
   const feed = useCatalog(term, selection, term ? 450 : selection.length ? 260 : 0, catalog);
   const local = Object.values(s.library)
      .map(({ movie }) => movie)
      .filter(
         (movie) =>
            (movie.media === 'tv') === tv &&
            matchesCatalogFilters(movie, selection) &&
            normalize(movie.title).includes(normalize(term))
      );
   const matches = new Map(feed.movies.map((movie) => [movie.id, movie]));
   if (term || feed.problem) {
      for (const movie of local) if (!matches.has(movie.id)) matches.set(movie.id, movie);
   }
   const results = [...matches.values()];
   if (!term)
      results.sort((a, b) => {
         const first = s.library[libraryKey(a)];
         const second = s.library[libraryKey(b)];
         return (
            Number(!!(first?.viewing || first?.progress)) -
            Number(!!(second?.viewing || second?.progress))
         );
      });

   /**
    * Toggles a genre in the pending selection.
    * @param genre Genre to add or remove.
    * @returns Nothing.
    */
   function toggleGenre(genre: string) {
      setDraft((current) => {
         if (!current) return current;
         return current.includes(genre)
            ? current.filter((item) => item !== genre)
            : [...current, genre];
      });
   }

   return (
      <Page title="Explorar">
         <Segments
            options={catalogs}
            value={catalog}
            onChange={(value) => {
               setCatalog(value);
               setSelection(defaultCatalogFilters);
            }}
         />
         <View style={[l.row, { marginTop: l.group.gap }]}>
            <View style={l.fill}>
               <SearchField
                  label={searchLabel}
                  placeholder={searchLabel}
                  value={query}
                  onChange={setQuery}
               />
            </View>
            <Button title="Filtros" variant="quiet" onPress={() => setDraft(selection)} />
         </View>
         {!!selection.length && (
            <View style={{ marginTop: 10 }}>
               <CategoryTags
                  names={selection}
                  onRemove={(genre) =>
                     setSelection((current) => current.filter((item) => item !== genre))
                  }
                  removeLabel="Quitar filtro"
               />
            </View>
         )}
         <View style={[l.between, { marginTop: 16, marginBottom: 18 }]}>
            <T kind="section" style={l.fill}>
               {term
                  ? 'Resultados de «' + term + '»'
                  : selection.length
                    ? 'Resultados'
                    : 'Populares'}
            </T>
         </View>
         <View style={{ gap: 20 }}>
            {feed.loading && !results.length && (
               <TmdbLoading label={term ? 'Buscando…' : 'Cargando…'} preview="list" />
            )}
            {feed.problem && (
               <TmdbFeedback
                  problem={feed.problem}
                  retry={s.connected && feed.problem !== 'key' ? feed.retry : undefined}
                  settings={s.connected ? () => s.open({ name: 'TMDB' }) : undefined}
                  local={!!local.length && !feed.movies.length}
               />
            )}
            {!!results.length && <Collection section="Explorar" movies={results} />}
            {!feed.loading && !feed.problem && !results.length && (
               <T color={c.muted}>
                  No encontramos resultados. Prueba otro título o ajusta los filtros.
               </T>
            )}
         </View>
         {draft && (
            <Sheet title="Filtros" close={() => setDraft(null)}>
               <View style={{ gap: 12 }}>
                  <T kind="item">Géneros</T>
                  <View style={l.wrap}>
                     {catalogGenres[catalog].map((genre) => (
                        <Chip
                           key={genre}
                           title={genre}
                           active={draft.includes(genre)}
                           onPress={() => toggleGenre(genre)}
                        />
                     ))}
                  </View>
                  <Button
                     title={tv ? 'Ver series' : 'Ver películas'}
                     onPress={() => {
                        setSelection(draft);
                        setDraft(null);
                     }}
                  />
               </View>
            </Sheet>
         )}
      </Page>
   );
}

/**
 * Displays journal lists and searches saved titles across them.
 * @param props Library screen settings.
 * @param props.active Whether the library is visible.
 * @param props.recentSearches Saved search terms in recency order.
 * @param props.updateRecentSearches Applies a function to the current saved searches.
 * @returns The personal library.
 */
export function LibraryPage({
   active,
   recentSearches,
   updateRecentSearches,
}: {
   active: boolean;
   recentSearches: readonly string[];
   updateRecentSearches: (update: (current: readonly string[]) => string[]) => void;
}) {
   const s = useSession();
   const c = useColors();
   const seen = s.list === 'Vistas';
   const [query, setQuery] = useState('');
   const [filter, setFilter] = useState<Catalog | 'Todo'>('Todo');
   const term = normalize(query);
   const searching = term.length > 0;
   const showHistory = searching || seen;
   const searchLabel = 'Buscar en mi biblioteca';
   const library = Object.values(s.library);
   const hasSeries = library.some(
      (entry) => entry.movie.media === 'tv' && (entry.progress || entry.favorite || entry.pending)
   );
   const entries = library
      .filter(
         ({ movie }) =>
            searching ||
            !hasSeries ||
            filter === 'Todo' ||
            (filter === 'Series') === (movie.media === 'tv')
      )
      .filter((entry) =>
         searching
            ? (entry.viewing || entry.progress || entry.pending || entry.favorite) &&
              normalize(entry.movie.title).includes(term)
            : seen
              ? entry.viewing || entry.progress
              : s.list === 'Por ver'
                ? entry.pending
                : entry.favorite
      )
      .sort((a, b) =>
         !searching && seen
            ? (b.viewing?.saved ?? b.progress?.saved ?? 0) -
              (a.viewing?.saved ?? a.progress?.saved ?? 0)
            : b.updated - a.updated
      );

   /**
    * Records a nonempty search at the front of the history.
    * @param search Search text to remember.
    * @returns Nothing.
    */
   function rememberSearch(search: string) {
      const key = normalize(search);
      if (!key) return;
      updateRecentSearches((current) =>
         [search.trim(), ...current.filter((saved) => normalize(saved) !== key)].slice(
            0,
            recentSearchLimit
         )
      );
   }

   return (
      <Page title="Mi biblioteca" scrollToTop={active && searching}>
         <View style={[l.feedback, { marginBottom: l.group.gap }]}>
            <T kind="label">{searchLabel}</T>
            <SearchField
               label={searchLabel}
               placeholder="Título de película o serie"
               value={query}
               onChange={setQuery}
               onSubmit={() => rememberSearch(query)}
               onClear={() => {
                  rememberSearch(query);
                  setQuery('');
               }}
            />
            {!query && recentSearches.length > 0 && (
               <View>
                  <T kind="label">Búsquedas recientes</T>
                  {recentSearches.map((search) => (
                     <View key={search} style={l.row}>
                        <Tap
                           label={`Buscar ${search}`}
                           style={[l.fill, { paddingVertical: l.field.paddingVertical }]}
                           onPress={() => {
                              setQuery(search);
                              rememberSearch(search);
                           }}
                        >
                           <T numberOfLines={1}>{search}</T>
                        </Tap>
                        <Round
                           name="close"
                           appearance="plain"
                           label={`Eliminar búsqueda ${search}`}
                           onPress={() =>
                              updateRecentSearches((current) =>
                                 current.filter((saved) => saved !== search)
                              )
                           }
                        />
                     </View>
                  ))}
               </View>
            )}
         </View>
         {!searching && <Segments options={lists} value={s.list} onChange={s.selectList} />}
         {!searching && hasSeries && (
            <View style={[l.wrap, { marginTop: l.group.gap }]}>
               {(['Todo', ...catalogs] as const).map((item) => (
                  <Chip
                     key={item}
                     title={item}
                     active={filter === item}
                     onPress={() => setFilter(item)}
                     compact
                  />
               ))}
            </View>
         )}
         {!s.connected && (
            <View
               style={[l.row, { paddingVertical: 22, borderBottomWidth: 1, borderColor: c.line }]}
            >
               <Icon name="offline" color={c.accent} />
               <View style={l.fill}>
                  <T kind="label" color={c.accent}>
                     Sin conexión
                  </T>
               </View>
            </View>
         )}
         <T kind="section" style={{ marginTop: 24, marginBottom: 18 }}>
            {searching
               ? 'Resultados'
               : seen
                 ? hasSeries
                    ? 'Historial'
                    : 'Películas vistas'
                 : s.list === 'Por ver'
                   ? 'Pendientes'
                   : 'Tus favoritas'}
         </T>
         <View style={{ gap: 20 }}>
            <Collection
               section="Biblioteca"
               movies={entries.map(({ movie }) => movie)}
               history={showHistory}
               onOpen={searching ? () => rememberSearch(query) : undefined}
            />
            {!entries.length &&
               (searching ? (
                  <T color={c.muted} accessibilityLiveRegion="polite">
                     No hay títulos guardados que coincidan con la búsqueda.
                  </T>
               ) : (
                  <View style={[l.center, { minHeight: 220, gap: 14 }]}>
                     <StatusIcon
                        name={seen ? 'check' : s.list === 'Por ver' ? 'bookmark' : 'heart'}
                     />
                     <T color={c.muted} style={{ textAlign: 'center' }}>
                        {seen
                           ? 'Todavía no hay registros aquí.'
                           : s.list === 'Por ver'
                             ? 'No hay títulos pendientes.'
                             : 'Aún no has elegido favoritas.'}
                     </T>
                  </View>
               ))}
         </View>
      </Page>
   );
}
