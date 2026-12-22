import {
   type ComponentRef,
   memo,
   type ReactElement,
   type ReactNode,
   useLayoutEffect,
   useRef,
   useState,
} from 'react';
import {
   Animated,
   Easing,
   FlatList,
   Keyboard,
   Platform,
   RefreshControl,
   ScrollView,
   useWindowDimensions,
   View,
   type ViewStyle,
} from 'react-native';

import { ArtworkSection } from '@/src/artwork-order';
import { type CollectionSection, FilmTile } from '@/src/films';
import { type Catalog, completedSeries, type Film, gridColumns, libraryKey } from '@/src/model';
import { useTabContentStyle } from '@/src/navigation';
import { useSession } from '@/src/session';
import { useTabListScroll } from '@/src/tab-scroll';
import { layout as l, selectionDuration, useColors } from '@/src/theme';
import { Chip, Icon, T, Tap } from '@/src/ui';

export const posterColumn: ViewStyle = {
   width: `${100 / gridColumns}%`,
   paddingHorizontal: -l.gridRow.marginHorizontal,
};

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
   const progress = completedSeries(entry?.progress);
   return (
      <View style={watchWidth !== undefined ? { width: watchWidth } : posterColumn}>
         <Tap
            onPress={() => {
               onOpen?.();
               s.open({ name: 'Ficha', movie });
            }}
         >
            <FilmTile movie={movie} entry={entry} section={section} />
         </Tap>
         {library && (viewing?.rating === null || (progress?.rating === null && !entry?.liked)) && (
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
 * Separates consecutive library rows. Takes no inputs.
 * @returns The space between rows.
 */
export function ShelfSeparator() {
   return <View style={l.librarySeparator} />;
}

type FilterItem = { id: string; active: boolean; content: ReactNode };
type FilterGroup = ComponentRef<typeof View>;

/**
 * Slides a filter from its previous location when the group is reordered.
 * @param props Animation options.
 * @param props.group Parent used to measure the filter position.
 * @param props.order Current order of filter identifiers.
 * @param props.children Filter control to display.
 * @returns The same filter control with a layout transition.
 */
function MovingFilter({
   group,
   order,
   children,
}: {
   group: React.RefObject<FilterGroup | null>;
   order: string;
   children: ReactNode;
}) {
   const { motionEnabled } = useSession();
   const { width } = useWindowDimensions();
   const item = useRef<FilterGroup>(null);
   const previous = useRef<{ x: number; y: number }>(null);
   const [offset] = useState(() => new Animated.ValueXY({ x: 0, y: 0 }));
   useLayoutEffect(() => {
      let active = true;
      const frame = requestAnimationFrame(() => {
         if (!group.current || !item.current) return;
         item.current.measureLayout(group.current, (x, y) => {
            if (!active) return;
            const from = previous.current;
            previous.current = { x, y };
            if (!from || !motionEnabled || (from.x === x && from.y === y)) return;
            offset.setValue({ x: from.x - x, y: from.y - y });
            Animated.timing(offset, {
               toValue: { x: 0, y: 0 },
               duration: selectionDuration,
               easing: Easing.out(Easing.cubic),
               useNativeDriver: Platform.OS !== 'web',
               isInteraction: false,
            }).start();
         });
      });
      return () => {
         cancelAnimationFrame(frame);
         active = false;
         offset.stopAnimation();
         offset.setValue({ x: 0, y: 0 });
      };
   }, [group, order, offset, motionEnabled, width]);
   return (
      <View ref={item} collapsable={false}>
         <Animated.View style={{ transform: offset.getTranslateTransform() }}>
            {children}
         </Animated.View>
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
 * @param props.showIcons Whether the media chips and filter action include icons.
 * @param props.horizontal Whether to keep filters in a scrollable row.
 * @param props.extra Additional filters with stable identifiers and their selection state.
 * @returns Media chips and a filter action.
 */
export function CatalogControls({
   options,
   media,
   onChange,
   openFilters,
   showIcons = true,
   horizontal = false,
   extra = [],
}: {
   options: readonly Catalog[];
   media?: Catalog;
   onChange: (media?: Catalog) => void;
   openFilters: () => void;
   showIcons?: boolean;
   horizontal?: boolean;
   extra?: FilterItem[];
}) {
   const c = useColors();
   const group = useRef<FilterGroup>(null);
   const items: FilterItem[] = [
      ...options.map((item) => ({
         id: item,
         active: media === item,
         content: (
            <View style={horizontal ? l.filterStrip : l.wrap}>
               <Chip
                  title={item}
                  icon={showIcons ? (item === 'Series' ? 'series' : 'film') : undefined}
                  active={media === item}
                  onPress={() => onChange(media === item ? undefined : item)}
                  compact
               />
            </View>
         ),
      })),
      ...extra,
   ];
   const ordered = [
      ...items.filter((item) => item.active),
      ...items.filter((item) => !item.active),
   ];
   const order = JSON.stringify(ordered.map((item) => item.id));
   const chips = (
      <View ref={group} collapsable={false} style={horizontal ? l.filterStrip : [l.fill, l.wrap]}>
         {ordered.map((item) => (
            <MovingFilter key={item.id} group={group} order={order}>
               {item.content}
            </MovingFilter>
         ))}
      </View>
   );
   return (
      <View style={horizontal ? l.row : l.libraryFilters}>
         {horizontal ? (
            <ScrollView
               horizontal
               style={l.fill}
               showsHorizontalScrollIndicator={false}
               keyboardShouldPersistTaps="handled"
            >
               {chips}
            </ScrollView>
         ) : (
            chips
         )}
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
            {showIcons && <Icon name="next" color={c.accent} />}
         </Tap>
      </View>
   );
}

/**
 * Displays a scrollable result grid below the pinned search field.
 * @param props Grid options.
 * @param props.section Source of the titles.
 * @param props.movies Ordered results.
 * @param props.controls Optional filters and heading above the grid.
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
   controls?: ReactElement;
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
   const trackScroll = useTabListScroll(results, resetKey);
   useLayoutEffect(() => {
      results.current?.scrollToOffset({ offset: 0, animated: false });
   }, [resetKey]);

   return (
      <ArtworkSection key={resetKey}>
         <FlatList
            ref={results}
            onScroll={trackScroll}
            scrollEventThrottle={16}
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
      </ArtworkSection>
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
