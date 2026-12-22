import { LinearGradient } from 'expo-linear-gradient';
import { useCallback, useDeferredValue, useMemo, useState } from 'react';
import { Keyboard, StyleSheet, View } from 'react-native';

import { summarize } from '@/src/activity';
import { CardReveal } from '@/src/card-reveal';
import { CatalogControls, CollectionGrid } from '@/src/collection';
import { Poster } from '@/src/films';
import {
   defaultLibraryFilter,
   indexLibrary,
   type LibraryFilter,
   searchLibrary,
} from '@/src/library';
import { LibraryFilterSheet } from '@/src/library-filter-sheet';
import { LibraryShelves, SeriesFavoritesButton } from '@/src/library-shelves';
import { type Catalog, catalogs, type Entry, normalize, viewingCategories } from '@/src/model';
import { searchPhrase } from '@/src/search';
import { type List, useSession } from '@/src/session';
import { Sheet } from '@/src/sheets';
import { ink, layout as l, shade, useColors } from '@/src/theme';
import { matchesCatalogFilters } from '@/src/tmdb';
import {
   Button,
   CategoryTags,
   Chip,
   Icon,
   Page,
   Round,
   SearchField,
   Segments,
   ShelfHeading,
   T,
   Tap,
} from '@/src/ui';

const recentSearchLimit = 5;
const emptyLists = {
   Todo: 'Aún no has guardado películas ni series.',
   Vistas: 'Todavía no hay registros aquí.',
   'Por ver': 'No hay títulos pendientes.',
   Favoritas: 'Aún no has elegido favoritas.',
   'Me gusta': 'Aún no has marcado series con Me gusta.',
};

/**
 * Applies catalog genres and personal tags.
 * @param entries Search results in relevance order.
 * @param filters Active choices.
 * @param filters.genres Accepted genres.
 * @param filters.tags Personal tags to match.
 * @returns The matching journal entries.
 */
function filterTitles(entries: Entry[], filters: LibraryFilter) {
   const tags = new Set(filters.tags.map(normalize));
   return entries.filter(
      (entry) =>
         matchesCatalogFilters(entry.movie, filters.genres) &&
         (!tags.size ||
            viewingCategories(entry.movie, entry.viewing?.categories).personal.some((tag) =>
               tags.has(normalize(tag))
            ))
   );
}

/**
 * Opens the personal rankings from the library. Takes no inputs.
 * @returns A shortcut featuring the profile's favorite title.
 */
function FavoritesLink() {
   const s = useSession();
   const { library, profileHighlights } = s;
   const favorite = useMemo(() => {
      const { banners } = summarize(library, profileHighlights, new Map());
      return banners.find(({ favorite, movie }) => favorite && (movie.backdrop || movie.poster))
         ?.movie;
   }, [library, profileHighlights]);
   return (
      <CardReveal
         key={JSON.stringify([favorite?.id, favorite?.poster, favorite?.backdrop])}
         images={favorite ? 1 : 0}
         shape="cover"
      >
         {(settle) => (
            <Tap
               label="Favoritos"
               onPress={() => s.open({ name: 'Favoritos' })}
               style={[l.row, l.favoritesLink]}
            >
               {favorite && (
                  <Poster movie={favorite} hero onSettled={(result) => settle(0, result)} />
               )}
               <LinearGradient
                  colors={shade.favorites}
                  start={{ x: 0, y: 0.5 }}
                  end={{ x: 1, y: 0.5 }}
                  style={StyleSheet.absoluteFill}
               />
               <T kind="sheet" color={ink.white} style={l.fill}>
                  Favoritos
               </T>
               <LinearGradient
                  colors={shade.favoriteHeart}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 0.7, y: 1 }}
                  style={[l.circle, l.favoriteLens]}
                  pointerEvents="none"
                  aria-hidden
               >
                  <View style={[StyleSheet.absoluteFill, l.center, l.favoriteHalo]}>
                     <Icon name="heartFilled" size={l.favoriteHeart.width} color={ink.ice} />
                  </View>
                  <Icon name="heart" size={l.favoriteHeart.width} color={ink.white} />
               </LinearGradient>
            </Tap>
         )}
      </CardReveal>
   );
}

/**
 * Displays favorite and liked series as separate lists. Takes no inputs.
 * @returns The dedicated library list.
 */
export function SeriesFavorites() {
   const { library, back } = useSession();
   const c = useColors();
   const lists = useMemo(() => {
      const { titles } = indexLibrary(library);
      return {
         Favoritas: searchLibrary(titles, '', 'Favoritas', 'Series').map(({ movie }) => movie),
         'Me gusta': searchLibrary(titles, '', 'Me gusta', 'Series').map(({ movie }) => movie),
      };
   }, [library]);
   const [choice, setChoice] = useState<keyof typeof lists>(
      lists.Favoritas.length ? 'Favoritas' : 'Me gusta'
   );
   return (
      <Page
         title="Series guardadas"
         back={back}
         list={
            <CollectionGrid
               section="Biblioteca"
               movies={lists[choice]}
               resetKey={choice}
               empty={
                  <View style={[l.center, l.emptyLibrary]}>
                     <T kind="label" color={c.muted} style={l.centerText}>
                        {choice === 'Favoritas'
                           ? 'Aún no has marcado series como favoritas.'
                           : emptyLists['Me gusta']}
                     </T>
                  </View>
               }
            />
         }
      >
         <View style={l.libraryTools}>
            <Segments
               options={['Favoritas', 'Me gusta'] as const}
               value={choice}
               onChange={setChoice}
            />
         </View>
      </Page>
   );
}

/**
 * Displays journal lists and searches saved titles across them.
 * @param props Library screen settings.
 * @param props.recentSearches Saved search terms in recency order.
 * @param props.updateRecentSearches Applies a function to the current saved searches.
 * @returns The personal library.
 */
export function LibraryPage({
   recentSearches,
   updateRecentSearches,
}: {
   recentSearches: readonly string[];
   updateRecentSearches: (update: (current: readonly string[]) => string[]) => void;
}) {
   const s = useSession();
   const c = useColors();
   const [query, setQuery] = useState('');
   const [catalog, setCatalog] = useState<Catalog>();
   const [filters, setFilters] = useState(defaultLibraryFilter);
   const [sheet, setSheet] = useState<'filters' | 'recent'>();
   const index = useMemo(() => indexLibrary(s.library), [s.library]);
   const deferred = useDeferredValue(query);
   const term = searchPhrase(deferred);
   const media = catalog;
   const favoritesOnly = s.list === 'Favoritas';
   /**
    * Searches a list using the current query and media selection.
    * @param list Library list to search.
    * @returns Saved entries ordered by relevance.
    */
   const entriesFor = useCallback(
      (list: List) => searchLibrary(index.titles, term, list, media),
      [index, term, media]
   );
   const entries = useMemo(() => entriesFor(s.list), [entriesFor, s.list]);
   const matches = useMemo(() => filterTitles(entries, filters), [entries, filters]);
   const showShelves = !term && !favoritesOnly && matches.length > 0;
   const showSeriesFavorites =
      media === 'Series' &&
      index.titles.some(
         ({ entry }) => entry.movie.media === 'tv' && (entry.favorite || entry.liked)
      );
   const hasSeriesShelf =
      showShelves && matches.some(({ progress }) => progress && !progress.completed);
   const summarizeGenres = filters.genres.length > 2;
   const genreTags = summarizeGenres ? [`${filters.genres.length} géneros`] : filters.genres;
   const hasFilters = !!genreTags.length || !!filters.tags.length;
   const filtered = hasFilters || !!catalog || s.list !== 'Todo';

   /**
    * Records an intentional search in recency order.
    * @param search Search text to remember.
    * @returns Nothing.
    */
   const rememberSearch = useCallback(
      (search: string) => {
         const key = searchPhrase(search);
         if (!key) return;
         updateRecentSearches((current) =>
            [search.trim(), ...current.filter((saved) => searchPhrase(saved) !== key)].slice(
               0,
               recentSearchLimit
            )
         );
      },
      [updateRecentSearches]
   );

   /**
    * Saves the query associated with the opened result. Takes no inputs.
    * @returns Nothing.
    */
   const rememberResult = useCallback(() => rememberSearch(deferred), [deferred, rememberSearch]);

   /**
    * Clears all filters while retaining the current query. Takes no inputs.
    * @returns Nothing.
    */
   function resetFilters() {
      s.selectList('Todo');
      setCatalog(undefined);
      setFilters(defaultLibraryFilter);
   }

   const movies = useMemo(() => matches.map(({ movie }) => movie), [matches]);

   const controls = (
      <View style={l.libraryTools}>
         <CategoryTags
            compact
            names={genreTags}
            removeLabel="Quitar filtro"
            onRemove={(tag) =>
               setFilters((current) => ({
                  ...current,
                  genres: summarizeGenres ? [] : current.genres.filter((genre) => genre !== tag),
               }))
            }
         />
         <CategoryTags
            compact
            names={filters.tags}
            removeLabel="Quitar etiqueta"
            onRemove={(tag) =>
               setFilters((current) => ({
                  ...current,
                  tags: current.tags.filter((item) => normalize(item) !== normalize(tag)),
               }))
            }
         />
         {!term && !favoritesOnly && <FavoritesLink />}
         {showSeriesFavorites && !hasSeriesShelf && (
            <ShelfHeading title="Series" action={<SeriesFavoritesButton />} />
         )}
      </View>
   );
   const empty = (
      <View style={[l.center, l.emptyLibrary]}>
         <T kind="label" style={l.centerText} color={c.muted} accessibilityLiveRegion="polite">
            {term
               ? 'No encontramos coincidencias.'
               : media || hasFilters
                 ? 'No hay títulos con estos filtros.'
                 : emptyLists[s.list]}
         </T>
         {filtered ? (
            <Button
               compact
               variant="soft"
               title={term ? 'Buscar en toda la biblioteca' : 'Ver toda la biblioteca'}
               onPress={resetFilters}
            />
         ) : term ? (
            <Button compact variant="soft" title="Limpiar búsqueda" onPress={() => setQuery('')} />
         ) : null}
      </View>
   );

   return (
      <Page
         title="Mi biblioteca"
         list={
            showShelves ? (
               <LibraryShelves
                  key={JSON.stringify([media, s.list, filters])}
                  entries={matches}
                  media={media}
                  showSeriesFavorites={showSeriesFavorites}
                  controls={controls}
               />
            ) : (
               <CollectionGrid
                  section="Biblioteca"
                  movies={movies}
                  controls={controls}
                  empty={empty}
                  resetKey={JSON.stringify([term, filters, catalog, s.list])}
                  onOpen={rememberResult}
               />
            )
         }
      >
         <SearchField
            label="Buscar en mi biblioteca"
            placeholder={recentSearches.length ? 'Buscar' : 'Buscar título, año o persona'}
            compact
            value={query}
            onChange={setQuery}
            onSubmit={() => rememberSearch(query)}
            onRecent={
               recentSearches.length
                  ? () => {
                       Keyboard.dismiss();
                       setSheet('recent');
                    }
                  : undefined
            }
         />
         <View style={l.libraryFilterHeader}>
            <CatalogControls
               options={catalogs}
               media={catalog}
               onChange={setCatalog}
               openFilters={() => setSheet('filters')}
               showMediaIcons={false}
               mediaActions={
                  s.savedCollections.length
                     ? {
                          Series: (
                             <Chip
                                compact
                                active={false}
                                title="Colecciones"
                                label="Colecciones favoritas"
                                icon="library"
                                onPress={() => s.open({ name: 'Colecciones favoritas' })}
                             />
                          ),
                       }
                     : undefined
               }
               extra={[
                  {
                     id: 'favorites',
                     active: favoritesOnly,
                     content: (
                        <Chip
                           compact
                           title="Favoritas"
                           active={favoritesOnly}
                           onPress={() => s.selectList(favoritesOnly ? 'Todo' : 'Favoritas')}
                        />
                     ),
                  },
                  ...(s.list !== 'Todo' && !favoritesOnly
                     ? [
                          {
                             id: 'list',
                             active: true,
                             content: (
                                <CategoryTags
                                   compact
                                   names={[s.list]}
                                   removeLabel="Quitar filtro"
                                   onRemove={() => s.selectList('Todo')}
                                />
                             ),
                          },
                       ]
                     : []),
               ]}
            />
         </View>
         {sheet === 'filters' && (
            <LibraryFilterSheet
               genres={index.genres}
               tags={index.tags}
               initial={filters}
               countFor={(selection) => filterTitles(entries, selection).length}
               close={() => setSheet(undefined)}
               apply={(selection) => {
                  setFilters(selection);
                  setSheet(undefined);
               }}
            />
         )}
         {sheet === 'recent' && recentSearches.length > 0 && (
            <Sheet title="Recientes" close={() => setSheet(undefined)}>
               {recentSearches.map((search) => (
                  <View key={search} style={l.row}>
                     <Tap
                        label={`Buscar ${search}`}
                        style={[l.fill, l.fieldAction]}
                        onPress={() => {
                           setQuery(search);
                           rememberSearch(search);
                           setSheet(undefined);
                        }}
                     >
                        <T numberOfLines={1}>{search}</T>
                     </Tap>
                     <Round
                        name="close"
                        appearance="plain"
                        label={`Eliminar búsqueda ${search}`}
                        onPress={() => {
                           updateRecentSearches((current) =>
                              current.filter((saved) => saved !== search)
                           );
                           if (recentSearches.length === 1) setSheet(undefined);
                        }}
                     />
                  </View>
               ))}
            </Sheet>
         )}
      </Page>
   );
}
