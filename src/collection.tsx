import { memo, type ReactElement, type ReactNode, useLayoutEffect, useRef } from 'react';
import { FlatList, Keyboard, Platform, RefreshControl, View, type ViewStyle } from 'react-native';

import { type CollectionSection, FilmTile } from '@/src/films';
import { type Catalog, type Film, gridColumns, libraryKey } from '@/src/model';
import { useTabContentStyle } from '@/src/navigation';
import { useSession } from '@/src/session';
import { layout as l, useColors } from '@/src/theme';
import { Chip, Icon, T, Tap } from '@/src/ui';

const columnStyle: ViewStyle = {
   width: `${100 / gridColumns}%`,
   paddingHorizontal: -l.gridRow.marginHorizontal,
};
const columns = Array.from({ length: gridColumns }, (_, index) => index);

/**
 * Counts titles with Spanish singular and plural labels.
 * @param count Result count.
 * @returns A localized count.
 */
export function titleCount(count: number) {
   return count === 1 ? '1 título' : `${count} títulos`;
}

/**
 * Displays one title and its available actions.
 * @param props Collection item options.
 * @param props.section Section providing the title and actions.
 * @param props.movie Title to display.
 * @param props.watchWidth Optional poster width for a horizontal watchlist.
 * @param props.onOpen Optional action before opening the title.
 * @returns An interactive poster tile.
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
   const library = section === 'Biblioteca';
   const id = libraryKey(movie);
   const entry = s.library[id];
   const viewing = entry?.viewing;
   const progress = entry?.progress;
   return (
      <View style={watchWidth !== undefined ? { width: watchWidth } : columnStyle}>
         <Tap
            onPress={() => {
               onOpen?.();
               s.open({ name: 'Ficha', movie });
            }}
         >
            <FilmTile movie={movie} entry={entry} section={section} />
         </Tap>
         {library && (viewing?.rating === null || progress?.rating === null) && (
            <Tap
               style={[l.center, { minHeight: l.chip.minHeight }]}
               label={`Calificar ${movie.title}`}
               onPress={() =>
                  s.open(
                     progress
                        ? { name: 'Ficha', movie, editProgress: true }
                        : { name: 'Diario', movie }
                  )
               }
            >
               <T kind="small" color={c.accent}>
                  Calificar
               </T>
            </Tap>
         )}
      </View>
   );
});

/**
 * Reserves the first two poster rows while results are pending. Takes no inputs.
 * @returns A noninteractive preview of the collection grid.
 */
export function CollectionPreview() {
   const c = useColors();
   const placeholder = { backgroundColor: c.line };
   return (
      <View aria-hidden importantForAccessibility="no-hide-descendants">
         {[0, 1].map((row) => (
            <View key={row} style={[l.libraryRow, l.gridRow]}>
               {columns.map((column) => (
                  <View key={column} style={[columnStyle, l.feedback, l.libraryResults]}>
                     <View style={[l.posterTile, placeholder]} />
                     <View style={[l.loadingLine, l.loadingTitle, placeholder]} />
                     <View style={[l.loadingLine, l.loadingSubtitle, placeholder]} />
                  </View>
               ))}
            </View>
         ))}
      </View>
   );
}

/**
 * Separates consecutive library rows. Takes no inputs.
 * @returns The space between rows.
 */
export function ShelfSeparator() {
   return <View style={l.librarySeparator} />;
}

/**
 * Displays a title above a collection of posters.
 * @param props Heading options.
 * @param props.title Section label.
 * @param props.action Optional action for the collection.
 * @returns A heading with a divider and optional action.
 */
export function ShelfHeading({ title, action }: { title: string; action?: ReactNode }) {
   const c = useColors();
   return (
      <View style={[l.row, l.shelfHeading]}>
         <T kind="section" accessibilityRole="header">
            {title}
         </T>
         <View style={[l.shelfRule, { backgroundColor: c.line }]} />
         {action}
      </View>
   );
}

/**
 * Provides media selection and access to the filter sheet.
 * @param props Filter controls.
 * @param props.options Available media choices.
 * @param props.media Selected media type, if restricted.
 * @param props.onChange Receives the requested media type or clears the restriction.
 * @param props.openFilters Opens the filter sheet.
 * @param props.leading Optional choice before the media chips.
 * @param props.showMediaIcons Whether media chips include their icons.
 * @param props.children Additional active filters.
 * @returns Media chips and a filter action.
 */
export function CatalogControls({
   options,
   media,
   onChange,
   openFilters,
   leading,
   showMediaIcons = true,
   children,
}: {
   options: readonly Catalog[];
   media?: Catalog;
   onChange: (media?: Catalog) => void;
   openFilters: () => void;
   leading?: ReactNode;
   showMediaIcons?: boolean;
   children?: ReactNode;
}) {
   const c = useColors();
   return (
      <View style={l.libraryFilters}>
         <View style={[l.fill, l.wrap]}>
            {leading}
            {options.map((item) => (
               <Chip
                  key={item}
                  title={item}
                  icon={showMediaIcons ? (item === 'Series' ? 'series' : 'film') : undefined}
                  active={media === item}
                  onPress={() => onChange(media === item ? undefined : item)}
                  compact
               />
            ))}
            {children}
         </View>
         <Tap
            style={[l.row, l.filterLink]}
            label="Filtros"
            onPress={() => {
               Keyboard.dismiss();
               openFilters();
            }}
         >
            <T kind="label" color={c.accent}>
               Filtros
            </T>
            <Icon name="next" color={c.accent} />
         </Tap>
      </View>
   );
}

/**
 * Displays a scrollable result grid below the pinned search field.
 * @param props Grid options.
 * @param props.section Source of the titles.
 * @param props.movies Ordered results.
 * @param props.controls Filters and heading above the grid.
 * @param props.empty Content to show when the result set is empty.
 * @param props.footer Optional controls after the last visible row.
 * @param props.resetKey Identifies a change of search or filters.
 * @param props.onOpen Optional action before opening a result.
 * @param props.onEndReached Optional action when approaching the last row.
 * @param props.onRefresh Optional action when pulling down from the top.
 * @param props.refreshing Whether the catalog is being refreshed.
 * @returns A virtualized grid of posters.
 */
export function CollectionGrid({
   section,
   movies,
   controls,
   empty,
   footer,
   resetKey,
   onOpen,
   onEndReached,
   onRefresh,
   refreshing = false,
}: {
   section: CollectionSection;
   movies: Film[];
   controls: ReactElement;
   empty: ReactElement | null;
   footer?: ReactElement;
   resetKey: string;
   onOpen?: () => void;
   onEndReached?: () => void;
   onRefresh?: () => void;
   refreshing?: boolean;
}) {
   const c = useColors();
   const contentStyle = useTabContentStyle();
   const results = useRef<FlatList<Film>>(null);
   useLayoutEffect(() => {
      results.current?.scrollToOffset({ offset: 0, animated: false });
   }, [resetKey]);

   return (
      <FlatList
         ref={results}
         data={movies}
         numColumns={gridColumns}
         columnWrapperStyle={l.gridRow}
         contentContainerStyle={[l.pad, contentStyle]}
         keyboardShouldPersistTaps="handled"
         keyboardDismissMode="on-drag"
         showsVerticalScrollIndicator={false}
         ListHeaderComponent={controls}
         ListEmptyComponent={empty ?? undefined}
         ListFooterComponent={footer}
         onEndReached={onEndReached}
         onEndReachedThreshold={0.65}
         refreshControl={
            onRefresh && Platform.OS !== 'web' ? (
               <RefreshControl
                  refreshing={refreshing}
                  onRefresh={onRefresh}
                  tintColor={c.accent}
                  colors={[c.accent]}
                  progressBackgroundColor={c.surface}
               />
            ) : undefined
         }
         ItemSeparatorComponent={ShelfSeparator}
         keyExtractor={libraryKey}
         renderItem={({ item }) => (
            <CollectionItem section={section} movie={item} onOpen={onOpen} />
         )}
      />
   );
}

/**
 * Selects multiple genres from a catalog or library.
 * @param props Genre choices.
 * @param props.genres Available labels.
 * @param props.value Selected labels.
 * @param props.onChange Receives the updated selection.
 * @returns A group of genre filters.
 */
export function GenreChoices({
   genres,
   value,
   onChange,
}: {
   genres: string[];
   value: string[];
   onChange: (selection: string[]) => void;
}) {
   return (
      <View style={l.feedback}>
         <T kind="item" accessibilityRole="header">
            Géneros
         </T>
         <View style={l.wrap}>
            {genres.map((genre) => (
               <Chip
                  key={genre}
                  title={genre}
                  icon="genreGlass"
                  active={value.includes(genre)}
                  compact
                  onSurface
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
