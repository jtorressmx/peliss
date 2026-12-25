import { LinearGradient } from 'expo-linear-gradient';
import { useCallback, useDeferredValue, useMemo, useState } from 'react';
import { Keyboard, StyleSheet, View } from 'react-native';

import { summarize } from '@/src/activity';
import { useScaledWidth } from '@/src/android-preview';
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
import { LikedCollections } from '@/src/liked-collections';
import {
   type Catalog,
   catalogs,
   compareTags,
   completedSeries,
   type Entry,
   isCatalogTitle,
   isWatching,
   libraryKey,
   normalize,
   viewingCategories,
} from '@/src/model';
import { useAndroidKeyboard } from '@/src/navigation';
import { searchPhrase } from '@/src/search';
import { type List, useSession } from '@/src/session';
import { Sheet } from '@/src/sheets';
import {
   compactMascotWidth,
   compactSearchWidth,
   ink,
   layout as l,
   mascotSize,
   shade,
} from '@/src/theme';
import { matchesCatalogFilters } from '@/src/tmdb';
import {
   Button,
   CategoryTags,
   Chip,
   EmptyState,
   FilmEdge,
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
   Todo: 'Guarda las películas y series que quieres ver o registra las que ya viste.',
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
   if (!filters.genres.length && !filters.tags.length) return entries;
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
   const width = useScaledWidth();
   const compact = width < compactMascotWidth;
   const { library, data: profileHighlights } = s;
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
               style={l.favoritesLink}
            >
               {favorite ? (
                  <>
                     <Poster movie={favorite} hero onSettled={(result) => settle(0, result)} />
                     <LinearGradient
                        colors={shade.favorites}
                        start={{ x: 0, y: 0.5 }}
                        end={{ x: 1, y: 0.5 }}
                        style={StyleSheet.absoluteFill}
                     />
                  </>
               ) : (
                  <View style={l.favoriteStrip} aria-hidden>
                     <FilmEdge color={ink.mist} />
                     <FilmEdge color={ink.mist} />
                  </View>
               )}
               <View style={[l.row, l.favoriteLinkContent]}>
                  <T kind={compact ? 'section' : 'sheet'} color={ink.white} style={l.fill}>
                     Favoritos
                  </T>
                  {width >= compactSearchWidth && (
                     <View style={l.favoriteMascot} aria-hidden>
                        <Icon
                           name="favoritePopcorn"
                           size={compact ? mascotSize.smallFavorite : mascotSize.favorite}
                        />
                     </View>
                  )}
               </View>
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
                  <EmptyState
                     art="favoritePopcorn"
                     message={
                        choice === 'Favoritas'
                           ? 'Aún no has marcado series como favoritas.'
                           : emptyLists['Me gusta']
                     }
                  />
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
 * Displays journal lists and adapts the search area to the Android keyboard.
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
   const [query, setQuery] = useState('');
   const [catalog, setCatalog] = useState<Catalog>();
   const [showCollections, setShowCollections] = useState(false);
   const narrow = useScaledWidth() < compactSearchWidth;
   const typing = useAndroidKeyboard();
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
      showShelves && matches.some((entry) => isWatching(entry) && !completedSeries(entry.progress));
   const summarizeGenres = filters.genres.length > 2;
   const genreTags = summarizeGenres ? [`${filters.genres.length} géneros`] : filters.genres;
   const hasFilters = !!genreTags.length || !!filters.tags.length;
   const filtered = hasFilters || !!catalog || s.list !== 'Todo';
   const isLibraryHome = !showCollections && !query.trim() && !filtered;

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

   /**
    * Finds saved collections by name, installment and available metadata.
    * @param selection Active genre and tag filters.
    * @param selection.genres Requested genres.
    * @param selection.tags Requested personal tags.
    * @returns Saved collections matching the search and filters.
    */
   function collectionsFor(selection: LibraryFilter) {
      const tags = new Set(selection.tags.map(normalize));
      return s.savedCollections.filter(({ name, movies }) => {
         const parts = movies.filter(isCatalogTitle);
         if (
            term &&
            !searchPhrase(name).includes(term) &&
            !parts.some((movie) =>
               searchPhrase(
                  [movie.title, movie.originalTitle, movie.year].filter(Boolean).join(' ')
               ).includes(term)
            )
         )
            return false;
         if (!selection.genres.length && !tags.size) return true;
         return parts.some(
            (movie) =>
               matchesCatalogFilters(movie, selection.genres) &&
               (!tags.size ||
                  viewingCategories(
                     movie,
                     s.library[libraryKey(movie)]?.viewing?.categories
                  ).personal.some((tag) => tags.has(normalize(tag))))
         );
      });
   }

   const matchingCollections = showCollections ? collectionsFor(filters) : [];
   const collectionGenres =
      showCollections && sheet === 'filters'
         ? [
              ...new Set(
                 s.savedCollections.flatMap(({ movies }) =>
                    movies
                       .filter(isCatalogTitle)
                       .flatMap((movie) => viewingCategories(movie).genres)
                 )
              ),
           ].sort((a, b) => a.localeCompare(b, 'es'))
         : index.genres;

   const controls = (
      <View style={l.libraryTools}>
         <CategoryTags
            compact
            names={[...filters.tags].sort(compareTags)}
            removeLabel="Quitar etiqueta"
            onRemove={(tag) =>
               setFilters((current) => ({
                  ...current,
                  tags: current.tags.filter((item) => normalize(item) !== normalize(tag)),
               }))
            }
         />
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
         {isLibraryHome && <FavoritesLink />}
         {showCollections && matchingCollections.length > 0 && (
            <ShelfHeading title="Colecciones" waitForArtwork />
         )}
         {!showCollections && showSeriesFavorites && !hasSeriesShelf && (
            <ShelfHeading title="Series" action={<SeriesFavoritesButton />} />
         )}
      </View>
   );
   const empty = (
      <EmptyState
         compact={typing}
         art={
            term || media || hasFilters
               ? 'searchPopcorn'
               : favoritesOnly
                 ? 'favoritePopcorn'
                 : 'journalPopcorn'
         }
         title={isLibraryHome ? 'Empieza tu colección' : undefined}
         message={
            term
               ? 'No encontramos coincidencias.'
               : media || hasFilters
                 ? 'No hay títulos con estos filtros.'
                 : emptyLists[s.list]
         }
      >
         {filtered ? (
            <Button
               compact
               variant="soft"
               title={term ? 'Buscar en toda la biblioteca' : 'Ver toda la biblioteca'}
               onPress={resetFilters}
            />
         ) : term ? (
            <Button compact variant="soft" title="Limpiar búsqueda" onPress={() => setQuery('')} />
         ) : (
            <Button compact title="Explorar títulos" onPress={() => s.selectTab('Explorar')} />
         )}
      </EmptyState>
   );

   return (
      <Page
         title={typing ? undefined : 'Mi biblioteca'}
         list={
            showCollections ? (
               <LikedCollections
                  collections={matchingCollections}
                  controls={controls}
                  empty={
                     <EmptyState
                        compact={typing}
                        art={s.savedCollections.length ? 'searchPopcorn' : 'journalPopcorn'}
                        message={
                           s.savedCollections.length
                              ? 'No hay colecciones que coincidan.'
                              : 'Marca una colección con Me gusta desde la ficha de una película para verla aquí.'
                        }
                     />
                  }
                  resetKey={JSON.stringify([term, filters])}
                  onOpen={rememberResult}
               />
            ) : showShelves ? (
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
            placeholder={
               narrow || recentSearches.length
                  ? 'Buscar'
                  : showCollections
                    ? 'Buscar colección o película'
                    : 'Buscar título, año o persona'
            }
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
               media={showCollections ? undefined : catalog}
               onChange={(next) => {
                  setShowCollections(false);
                  setCatalog(next);
               }}
               openFilters={() => setSheet('filters')}
               showIcons={false}
               extra={[
                  {
                     id: 'collections',
                     active: showCollections,
                     content: (
                        <Chip
                           compact
                           active={showCollections}
                           title="Colecciones"
                           onPress={() => setShowCollections(!showCollections)}
                        />
                     ),
                  },
                  {
                     id: 'favorites',
                     active: !showCollections && favoritesOnly,
                     content: (
                        <Chip
                           compact
                           title="Favoritas"
                           active={!showCollections && favoritesOnly}
                           onPress={() => {
                              setShowCollections(false);
                              s.selectList(
                                 !showCollections && favoritesOnly ? 'Todo' : 'Favoritas'
                              );
                           }}
                        />
                     ),
                  },
                  ...(!showCollections && s.list !== 'Todo' && !favoritesOnly
                     ? [
                          {
                             id: 'list',
                             active: true,
                             content: (
                                <Chip
                                   compact
                                   active
                                   title={s.list}
                                   label={`Quitar filtro ${s.list}`}
                                   onPress={() => s.selectList('Todo')}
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
               collections={showCollections}
               genres={collectionGenres}
               tags={index.tags}
               initial={filters}
               countFor={(selection) =>
                  showCollections
                     ? collectionsFor(selection).length
                     : filterTitles(entries, selection).length
               }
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
