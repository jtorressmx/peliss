import { LinearGradient } from 'expo-linear-gradient';
import { useCallback, useDeferredValue, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Keyboard, StyleSheet, View } from 'react-native';

import { personalRating, summarize } from '@/src/activity';
import { CollectionItem, GenreChoices } from '@/src/browse';
import { Poster } from '@/src/films';
import { indexLibrary, searchLibrary, searchPhrase } from '@/src/library';
import { LibraryShelves, ShelfSeparator } from '@/src/library-shelves';
import { type Catalog, catalogs, type Entry, gridColumns, libraryKey } from '@/src/model';
import { type List, lists, useSession } from '@/src/session';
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
   T,
   Tap,
} from '@/src/ui';

const recentSearchLimit = 5;
const ratings = ['Todas', 'Calificadas', 'Sin calificar'] as const;
type Filters = { genres: string[]; rating: (typeof ratings)[number] };
const defaults: Filters = { genres: [], rating: 'Todas' };
const emptyLists = {
   Todo: 'Aún no has guardado películas ni series.',
   Vistas: 'Todavía no hay registros aquí.',
   'Por ver': 'No hay títulos pendientes.',
   Favoritas: 'Aún no has elegido favoritas.',
};

/**
 * Counts titles with Spanish singular and plural labels.
 * @param count Result count.
 * @returns A localized count.
 */
function titleCount(count: number) {
   return count === 1 ? '1 título' : `${count} títulos`;
}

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
 * Previews filter changes before applying them.
 * @param props Filter sheet options.
 * @param props.entriesFor Returns search results for the requested list.
 * @param props.genres Genres in the library.
 * @param props.initial Applied filters.
 * @param props.close Dismisses the pending changes.
 * @param props.apply Receives the confirmed filters and selected list.
 * @returns The filter sheet.
 */
function FilterSheet({
   entriesFor,
   genres,
   initial,
   close,
   apply,
}: {
   entriesFor: (list: List) => Entry[];
   genres: string[];
   initial: Filters;
   close: () => void;
   apply: (filters: Filters, list: List) => void;
}) {
   const s = useSession();
   const [list, setList] = useState(s.list);
   const [draft, setDraft] = useState(initial);
   const entries = useMemo(() => entriesFor(list), [entriesFor, list]);
   const count = filterTitles(entries, draft).length;
   const hasFilters = list !== 'Todo' || draft.genres.length > 0 || draft.rating !== 'Todas';
   return (
      <Sheet
         title="Filtros"
         close={close}
         footer={
            <View style={l.row}>
               {hasFilters && (
                  <View style={l.filterReset}>
                     <Button
                        title="Limpiar"
                        variant="soft"
                        onPress={() => {
                           setList('Todo');
                           setDraft(defaults);
                        }}
                     />
                  </View>
               )}
               <Button
                  title={count ? 'Ver ' + titleCount(count) : 'Sin resultados'}
                  disabled={!count}
                  onPress={() => apply(draft, list)}
               />
            </View>
         }
      >
         <View style={l.filterSections}>
            <View style={l.feedback}>
               <T kind="item" accessibilityRole="header">
                  Lista
               </T>
               <Segments options={lists} value={list} onChange={setList} />
            </View>
            <View style={l.feedback}>
               <T kind="item" accessibilityRole="header">
                  Mi calificación
               </T>
               <Segments
                  options={ratings}
                  value={draft.rating}
                  onChange={(rating) => setDraft({ ...draft, rating })}
               />
            </View>
            {!!genres.length && (
               <GenreChoices
                  illustrated
                  genres={genres}
                  value={draft.genres}
                  onChange={(selection) => setDraft({ ...draft, genres: selection })}
               />
            )}
         </View>
      </Sheet>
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
   const [catalog, setCatalog] = useState<Catalog>();
   const [filters, setFilters] = useState(defaults);
   const [sheet, setSheet] = useState<'filters' | 'recent'>();
   const index = useMemo(() => indexLibrary(s.library), [s.library]);
   const deferred = useDeferredValue(query);
   const term = searchPhrase(deferred);
   const showCatalogs = index.media.has('Series');
   const media = catalog && index.media.has(catalog) ? catalog : undefined;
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
   const filtered = !!tags.length || !!media || s.list !== 'Todo';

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

   const results = useRef<FlatList<Entry>>(null);
   useLayoutEffect(() => {
      results.current?.scrollToOffset({ offset: 0, animated: false });
   }, [term, filters, media, s.list]);

   const controls = (
      <View style={l.libraryTools}>
         {!!index.titles.length && (
            <View style={l.libraryFilters}>
               <View style={[l.fill, l.wrap]}>
                  {showCatalogs &&
                     catalogs
                        .filter((item) => index.media.has(item))
                        .map((item) => (
                           <Chip
                              key={item}
                              title={item}
                              icon={item === 'Series' ? 'series' : 'film'}
                              active={media === item}
                              onPress={() => setCatalog(media === item ? undefined : item)}
                              compact
                           />
                        ))}
                  {s.list !== 'Todo' && (
                     <CategoryTags
                        compact
                        names={[s.list]}
                        removeLabel="Quitar filtro"
                        onRemove={() => s.selectList('Todo')}
                     />
                  )}
               </View>
               <Tap
                  style={[l.row, l.filterLink]}
                  label="Filtros"
                  onPress={() => {
                     Keyboard.dismiss();
                     setSheet('filters');
                  }}
               >
                  <T kind="label" color={c.accent}>
                     Filtros
                  </T>
                  <Icon name="next" color={c.accent} />
               </Tap>
            </View>
         )}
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
         {!term && <FavoritesLink />}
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
         headerAction={
            <T kind="label" color={c.muted} accessibilityLiveRegion="polite">
               {titleCount(matches.length)}
            </T>
         }
         list={
            !term && matches.length ? (
               <LibraryShelves
                  key={JSON.stringify([media, s.list, filters])}
                  entries={matches}
                  media={media}
                  controls={controls}
               />
            ) : (
               <FlatList
                  ref={results}
                  data={matches}
                  numColumns={gridColumns}
                  columnWrapperStyle={l.gridRow}
                  contentContainerStyle={[l.pad, l.libraryResults]}
                  keyboardShouldPersistTaps="handled"
                  keyboardDismissMode="on-drag"
                  showsVerticalScrollIndicator={false}
                  ListHeaderComponent={controls}
                  ListEmptyComponent={empty}
                  ItemSeparatorComponent={ShelfSeparator}
                  keyExtractor={({ movie }) => libraryKey(movie)}
                  renderItem={({ item }) => (
                     <CollectionItem
                        section="Biblioteca"
                        movie={item.movie}
                        onOpen={rememberResult}
                     />
                  )}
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
         {sheet === 'filters' && (
            <FilterSheet
               entriesFor={entriesFor}
               genres={index.genres}
               initial={filters}
               close={() => setSheet(undefined)}
               apply={(selection, list) => {
                  setFilters(selection);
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
