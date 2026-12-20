import { type ReactElement, useMemo, useState } from 'react';
import { FlatList, Platform, View } from 'react-native';

import { CollectionItem } from '@/src/browse';
import { libraryShelves, shelfRows } from '@/src/library';
import { type Catalog, type Entry, type Film, gridColumns, libraryKey } from '@/src/model';
import { useSession } from '@/src/session';
import { layout as l, useColors } from '@/src/theme';
import { Button, Round, T } from '@/src/ui';

/**
 * Presents a scrollable watchlist and a draw from its full set of titles.
 * @param props Watchlist options.
 * @param props.title Shelf heading.
 * @param props.catalog Media type for this draw.
 * @param props.movies Eligible pending titles.
 * @returns A swipeable watchlist with a shortcut to the draw.
 */
function Watchlist({
   title,
   catalog,
   movies,
}: {
   title: string;
   catalog: Catalog;
   movies: Film[];
}) {
   const s = useSession();
   const [width, setWidth] = useState(0);
   const { gap } = l.watchTrack;
   const target = l.watchItem.width;
   // Leave half a poster visible beyond the complete titles.
   const visible = Math.max(1, Math.round((width - target / 2) / (target + gap)));
   const itemWidth = width ? (width - visible * gap) / (visible + 0.5) : target;

   return (
      <View style={l.feedback}>
         <View style={l.between}>
            <T kind="section" accessibilityRole="header" style={l.fill}>
               {title}
            </T>
            {movies.length > 1 && (
               <Round
                  name="shuffle"
                  appearance="plain"
                  label={catalog === 'Series' ? 'Ruleta de series' : 'Ruleta de películas'}
                  onPress={() => s.open({ name: 'Ruleta', catalog, movies })}
               />
            )}
         </View>
         <FlatList
            horizontal
            data={movies}
            keyExtractor={libraryKey}
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={l.watchTrack}
            pagingEnabled={Platform.OS === 'web'}
            snapToInterval={itemWidth + gap}
            snapToAlignment="start"
            decelerationRate="fast"
            onLayout={({ nativeEvent }) => {
               if (nativeEvent.layout.width) setWidth(nativeEvent.layout.width);
            }}
            renderItem={({ item }) => (
               <CollectionItem section="Biblioteca" watchWidth={itemWidth} movie={item} />
            )}
         />
      </View>
   );
}

/**
 * Displays the library grouped by media and viewing status.
 * @param props Library options.
 * @param props.entries Filtered records to display.
 * @param props.media Selected catalog filter.
 * @param props.controls Filter controls above the first shelf.
 * @returns A virtualized library with independently expandable shelves.
 */
export function LibraryShelves({
   entries,
   media,
   controls,
}: {
   entries: Entry[];
   media?: Catalog;
   controls: ReactElement;
}) {
   const { display } = useSession();
   const c = useColors();
   const columns = display.mode === 'Cuadrícula' ? gridColumns : 1;
   const [limits, setLimits] = useState(new Map<string, number>());
   const shelves = useMemo(() => libraryShelves(entries, media), [entries, media]);
   const rows = useMemo(() => shelfRows(shelves, columns, limits), [shelves, columns, limits]);
   return (
      <FlatList
         data={rows}
         ListHeaderComponent={controls}
         contentContainerStyle={[l.pad, l.libraryResults]}
         keyboardShouldPersistTaps="handled"
         keyboardDismissMode="on-drag"
         showsVerticalScrollIndicator={false}
         ItemSeparatorComponent={ShelfSeparator}
         renderItem={({ item }) => {
            switch (item.kind) {
               case 'pending':
                  return (
                     <Watchlist title={item.title} catalog={item.catalog} movies={item.movies} />
                  );
               case 'heading':
                  return (
                     <View style={[l.row, l.shelfHeading]}>
                        <T kind="section" accessibilityRole="header">
                           {item.title}
                        </T>
                        <View style={[l.shelfRule, { backgroundColor: c.line }]} />
                     </View>
                  );
               case 'titles':
                  return (
                     <View style={columns > 1 && [l.libraryRow, l.gridRow]}>
                        {item.movies.map((movie) => (
                           <CollectionItem
                              section="Biblioteca"
                              key={libraryKey(movie)}
                              movie={movie}
                           />
                        ))}
                     </View>
                  );
               case 'more':
                  return (
                     <View style={l.moreTitles}>
                        <Button
                           title="Ver más"
                           label={`Ver más ${item.title.toLowerCase()}`}
                           compact
                           variant="soft"
                           onPress={() =>
                              setLimits((current) =>
                                 new Map(current).set(item.title, item.nextLimit)
                              )
                           }
                        />
                     </View>
                  );
            }
         }}
      />
   );
}

/**
 * Separates consecutive library rows. Takes no inputs.
 * @returns The space between rows.
 */
export function ShelfSeparator() {
   return <View style={l.librarySeparator} />;
}
