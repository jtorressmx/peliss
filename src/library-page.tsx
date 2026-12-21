import { LinearGradient } from 'expo-linear-gradient';
import { useCallback, useDeferredValue, useMemo, useState } from 'react';
import { Keyboard, StyleSheet, View } from 'react-native';

import { personalRating, summarize } from '@/src/activity';
import { CatalogControls, CollectionGrid } from '@/src/collection';
import { Poster } from '@/src/films';
import {
   defaultLibraryFilter,
   indexLibrary,
   type LibraryFilter,
   libraryMedia,
   searchLibrary,
} from '@/src/library';
import { LibraryFilterSheet } from '@/src/library-filter-sheet';
import { LibraryShelves } from '@/src/library-shelves';
import { type Entry, libraryKey } from '@/src/model';
import { Sagas } from '@/src/sagas';
import { searchPhrase } from '@/src/search';
import { type List, useSession } from '@/src/session';
import { Sheet } from '@/src/sheets';
import { ink, layout as l, shade, useColors } from '@/src/theme';
import { matchesCatalogFilters } from '@/src/tmdb';
import { Button, CategoryTags, Chip, Icon, Page, Round, SearchField, T, Tap } from '@/src/ui';

const recentSearchLimit = 5;
type Filters = Pick<LibraryFilter, 'genres' | 'rating'>;
const defaults: Filters = {
   genres: defaultLibraryFilter.genres,
   rating: defaultLibraryFilter.rating,
};
const emptyLists = {
   Todo: 'Aún no has guardado películas ni series.',
   Vistas: 'Todavía no hay registros aquí.',
   'Por ver': 'No hay títulos pendientes.',
   Favoritas: 'Aún no has elegido favoritas.',
   'Me gusta': 'Aún no has marcado series con Me gusta.',
};

/**
 * Applies the genre and personal rating filters.
 * @param entries Search results in relevance order.
 * @param filters Active choices.
 * @param filters.genres Accepted genres.
 * @param filters.rating Personal rating status.
 * @returns The matching journal entries.
 */
function filterTitles(entries: Entry[], filters: Filters) {
   return entries.filter(
      (entry) =>
         matchesCatalogFilters(entry.movie, filters.genres) &&
         (filters.rating === 'Todas' ||
            (filters.rating === 'Calificadas') === (personalRating(entry) !== undefined))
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
      <Tap
         label="Favoritos"
         onPress={() => s.open({ name: 'Favoritos' })}
         style={[l.row, l.favoritesLink]}
      >
         {favorite && <Poster movie={favorite} hero />}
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
   const [catalog, setCatalog] = useState<LibraryFilter['media']>();
   const [filters, setFilters] = useState(defaults);
   const [sheet, setSheet] = useState<'filters' | 'recent'>();
   const index = useMemo(() => indexLibrary(s.library), [s.library]);
   const deferred = useDeferredValue(query);
   const term = searchPhrase(deferred);
   const onlySagas = catalog === 'Sagas';
   const media = onlySagas ? undefined : catalog;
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
   const summarizeGenres = filters.genres.length > 2;
   const genreTags = summarizeGenres ? [`${filters.genres.length} géneros`] : filters.genres;
   const tags = filters.rating === 'Todas' ? genreTags : [filters.rating, ...genreTags];
   const filtered = !!tags.length || !!catalog || s.list !== 'Todo';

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
      setFilters(defaults);
   }

   const movies = useMemo(() => matches.map(({ movie }) => movie), [matches]);

   /**
    * Selects groups by name, category or matching installment.
    * @param selection Active journal filters.
    * @returns Matching personal sagas.
    */
   function matchingSagas(selection: LibraryFilter) {
      const keys =
         selection.list === 'Todo'
            ? undefined
            : new Set(
                 searchLibrary(index.titles, '', selection.list).map((entry) =>
                    libraryKey(entry.movie)
                 )
              );
      return s.sagas.filter((group) => {
         const groupMatch = !term || searchPhrase(group.name + ' ' + group.category).includes(term);
         return group.items.some(({ movie }) => {
            const key = libraryKey(movie);
            const entry = s.library[key];
            const title = entry?.movie ?? movie;
            return (
               (!keys || keys.has(key)) &&
               matchesCatalogFilters(title, selection.genres) &&
               (selection.rating === 'Todas' ||
                  (selection.rating === 'Calificadas') ===
                     !!(entry && personalRating(entry) !== undefined)) &&
               (groupMatch ||
                  searchPhrase(
                     [
                        title.title,
                        title.originalTitle,
                        title.year,
                        title.director,
                        title.cast,
                     ].join(' ')
                  ).includes(term))
            );
         });
      });
   }
   const groups =
      onlySagas || (!catalog && !tags.length && s.list === 'Todo')
         ? matchingSagas({ ...filters, list: s.list })
         : [];
   const footer =
      groups.length || onlySagas || (!filtered && !term) ? <Sagas groups={groups} /> : undefined;
   const controls = (
      <View style={l.libraryTools}>
         <CatalogControls
            options={libraryMedia}
            media={catalog}
            onChange={setCatalog}
            openFilters={() => setSheet('filters')}
            showMediaIcons={false}
         >
            <Chip
               compact
               title="Favoritas"
               active={favoritesOnly}
               onPress={() => s.selectList(favoritesOnly ? 'Todo' : 'Favoritas')}
            />
            {s.list !== 'Todo' && !favoritesOnly && (
               <CategoryTags
                  compact
                  names={[s.list]}
                  removeLabel="Quitar filtro"
                  onRemove={() => s.selectList('Todo')}
               />
            )}
         </CatalogControls>
         <CategoryTags
            compact
            names={tags}
            removeLabel="Quitar filtro"
            onRemove={(tag) =>
               setFilters(
                  tag === filters.rating
                     ? { ...filters, rating: 'Todas' }
                     : {
                          ...filters,
                          genres: summarizeGenres
                             ? []
                             : filters.genres.filter((genre) => genre !== tag),
                       }
               )
            }
         />
         {!term && !onlySagas && !favoritesOnly && <FavoritesLink />}
      </View>
   );
   const empty = (
      <View style={[l.center, l.emptyLibrary]}>
         <T kind="label" style={l.centerText} color={c.muted} accessibilityLiveRegion="polite">
            {term
               ? 'No encontramos coincidencias.'
               : media || tags.length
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
            !onlySagas && !term && !favoritesOnly && matches.length ? (
               <LibraryShelves
                  key={JSON.stringify([media, s.list, filters])}
                  entries={matches}
                  media={media}
                  controls={controls}
                  footer={footer}
               />
            ) : (
               <CollectionGrid
                  section="Biblioteca"
                  movies={onlySagas ? [] : movies}
                  footer={footer}
                  controls={controls}
                  empty={onlySagas || groups.length ? null : empty}
                  resetKey={JSON.stringify([term, filters, catalog, s.list])}
                  onOpen={rememberResult}
               />
            )
         }
      >
         <SearchField
            label="Buscar en mi biblioteca"
            placeholder={
               onlySagas
                  ? 'Buscar saga, categoría o título'
                  : recentSearches.length
                    ? 'Buscar'
                    : 'Buscar título, saga, año o persona'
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
         {sheet === 'filters' && (
            <LibraryFilterSheet
               genres={
                  catalog === 'Sagas'
                     ? [
                          ...new Set([
                             ...index.genres,
                             ...s.sagas.flatMap((group) =>
                                group.items.flatMap(({ movie }) => movie.genres ?? [movie.genre])
                             ),
                          ]),
                       ].sort()
                     : index.genres
               }
               media={libraryMedia}
               initial={{ ...filters, list: s.list, media: catalog }}
               countFor={(selection) =>
                  selection.media === 'Sagas'
                     ? matchingSagas(selection).length
                     : filterTitles(
                          searchLibrary(index.titles, term, selection.list, selection.media),
                          selection
                       ).length
               }
               close={() => setSheet(undefined)}
               apply={({ genres, rating, list, media }) => {
                  setFilters({ genres, rating });
                  setCatalog(media);
                  s.selectList(list);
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
