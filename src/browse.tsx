import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';

import { type CollectionSection, FilmRow, Hero } from '@/src/films';
import { type Catalog, catalogs, type Film, gridColumns, libraryKey, normalize } from '@/src/model';
import { recommendationsFor } from '@/src/recommendations';
import { useSession } from '@/src/session';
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
   T,
   Tap,
} from '@/src/ui';

/**
 * Displays one title and its available actions.
 * @param props Collection item options.
 * @param props.section Section providing the title and actions.
 * @param props.movie Title to display.
 * @param props.watchWidth Optional poster width for a horizontal watchlist.
 * @param props.onOpen Optional action before opening the title.
 * @returns An interactive title in the selected layout.
 */
export const CollectionItem = memo(function CollectionItem({
   section,
   movie,
   watchWidth,
   onOpen,
}: {
   section: CollectionSection;
   movie: Film;
   watchWidth?: number;
   onOpen?: () => void;
}) {
   const s = useSession();
   const c = useColors();
   const mode = watchWidth !== undefined ? 'Cuadrícula' : s.display.mode;
   const grid = mode === 'Cuadrícula';
   const card = mode === 'Fichas';
   const library = section === 'Biblioteca';
   const homeList = section === 'Inicio' && mode === 'Lista';
   const id = libraryKey(movie);
   const entry = s.library[id];
   const viewing = entry?.viewing;
   const progress = entry?.progress;
   return (
      <View
         style={
            watchWidth !== undefined
               ? { width: watchWidth }
               : grid
                 ? {
                      width: `${100 / gridColumns}%`,
                      paddingHorizontal: -l.gridRow.marginHorizontal,
                   }
                 : card
                   ? [library ? l.libraryCard : l.movieCard, { backgroundColor: c.surface }]
                   : l.row
         }
      >
         <Tap
            style={[
               !grid && !card && l.fill,
               homeList && [
                  l.row,
                  { paddingBottom: l.group.gap, borderBottomWidth: 1, borderColor: c.line },
               ],
            ]}
            onPress={() => {
               onOpen?.();
               s.open({ name: 'Ficha', movie });
            }}
         >
            <View style={homeList && l.fill}>
               <FilmRow movie={movie} entry={entry} section={section} mode={mode} />
            </View>
            {homeList && <Icon name="next" color={c.muted} />}
         </Tap>
         {library && (viewing?.rating === null || progress?.rating === null) && (
            <Tap
               style={[l.center, { minHeight: grid ? l.chip.minHeight : l.circle.height }]}
               label={`Calificar ${movie.title}`}
               onPress={() =>
                  s.open(
                     progress
                        ? { name: 'Ficha', movie, editProgress: true }
                        : { name: 'Diario', movie }
                  )
               }
            >
               <T kind={grid ? 'small' : 'label'} color={c.accent}>
                  Calificar
               </T>
            </Tap>
         )}
      </View>
   );
});

/**
 * Displays a short catalog collection in the selected layout.
 * @param props Collection options.
 * @param props.section Catalog providing the titles.
 * @param props.movies Ordered titles.
 * @returns A collection of interactive titles.
 */
function Collection({ section, movies }: { section: 'Inicio' | 'Explorar'; movies: Film[] }) {
   const { display } = useSession();
   const grid = display.mode === 'Cuadrícula';
   const gap = display.mode === 'Fichas' ? l.panel.padding : l.group.gap;
   return (
      <View style={grid ? [l.wrap, l.gridRow, { columnGap: 0, rowGap: l.row.gap }] : { gap }}>
         {movies.map((movie) => (
            <CollectionItem key={libraryKey(movie)} movie={movie} section={section} />
         ))}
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
   const problem = loading ? undefined : current?.problem;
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
                  <GenreChoices genres={catalogGenres[catalog]} value={draft} onChange={setDraft} />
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
 * Selects multiple genres from a catalog or library.
 * @param props Genre choices.
 * @param props.genres Available labels.
 * @param props.value Selected labels.
 * @param props.compact Whether to group choices more tightly on a sheet.
 * @param props.onChange Receives the updated selection.
 * @returns A group of genre filters.
 */
export function GenreChoices({
   genres,
   value,
   compact,
   onChange,
}: {
   genres: string[];
   value: string[];
   compact?: boolean;
   onChange: (selection: string[]) => void;
}) {
   return (
      <View style={l.feedback}>
         <T kind="item">Géneros</T>
         <View style={l.wrap}>
            {genres.map((genre) => (
               <Chip
                  key={genre}
                  title={genre}
                  active={value.includes(genre)}
                  compact={compact}
                  onSurface={compact}
                  onPress={() =>
                     onChange(
                        value.includes(genre)
                           ? value.filter((item) => item !== genre)
                           : [...value, genre]
                     )
                  }
               />
            ))}
         </View>
      </View>
   );
}
