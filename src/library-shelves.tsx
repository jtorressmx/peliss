import { type ReactElement, useMemo, useState } from 'react';
import { FlatList, Platform, View } from 'react-native';

import { ArtworkSection } from '@/src/artwork-order';
import { CollectionItem, posterListProps, ShelfSeparator } from '@/src/collection';
import { libraryShelves, shelfRows } from '@/src/library';
import { type Catalog, type Entry, type Film, libraryKey } from '@/src/model';
import { useTabContentStyle } from '@/src/navigation';
import { useSession } from '@/src/session';
import { layout as l } from '@/src/theme';
import { Button, Round, ShelfHeading } from '@/src/ui';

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
      <ArtworkSection key={movies[0] && libraryKey(movies[0])}>
         <View style={l.feedback}>
            <ShelfHeading
               title={title}
               waitForArtwork
               action={
                  movies.length > 1 ? (
                     <Round
                        name="shuffle"
                        appearance="plain"
                        label={catalog === 'Series' ? 'Ruleta de series' : 'Ruleta de películas'}
                        onPress={() => s.open({ name: 'Ruleta', catalog, movies })}
                     />
                  ) : undefined
               }
            />
            <FlatList
               {...posterListProps}
               horizontal
               data={movies}
               keyExtractor={libraryKey}
               getItemLayout={(_, index) => ({
                  length: itemWidth,
                  offset: index * (itemWidth + gap),
                  index,
               })}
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
      </ArtworkSection>
   );
}

/**
 * Opens the favorite and liked series lists. Takes no inputs.
 * @returns A shortcut to the dedicated list.
 */
export function SeriesFavoritesButton() {
   const { open } = useSession();
   return (
      <Button
         compact
         variant="quiet"
         title="Series guardadas"
         onPress={() => open({ name: 'Series favoritas' })}
      />
   );
}

/**
 * Displays the library grouped by media and viewing status.
 * @param props Library options.
 * @param props.entries Filtered records to display.
 * @param props.media Selected catalog filter.
 * @param props.showSeriesFavorites Whether the series heading offers the favorites shortcut.
 * @param props.controls Filter controls above the first shelf.
 * @returns A virtualized library with independently expandable shelves.
 */
export function LibraryShelves({
   entries,
   media,
   showSeriesFavorites,
   controls,
}: {
   entries: Entry[];
   media?: Catalog;
   showSeriesFavorites: boolean;
   controls: ReactElement;
}) {
   const [limits, setLimits] = useState(new Map<string, number>());
   const contentStyle = useTabContentStyle();
   const shelves = useMemo(() => libraryShelves(entries, media), [entries, media]);
   const rows = useMemo(() => shelfRows(shelves, limits), [shelves, limits]);
   return (
      <FlatList
         {...posterListProps}
         data={rows}
         ListHeaderComponent={controls}
         contentContainerStyle={[l.pad, contentStyle]}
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
               case 'titles': {
                  const posters = (
                     <View style={[l.libraryRow, l.gridRow]}>
                        {item.movies.map((movie) => (
                           <CollectionItem
                              section="Biblioteca"
                              key={libraryKey(movie)}
                              movie={movie}
                           />
                        ))}
                     </View>
                  );
                  if (!item.title) return posters;
                  return (
                     <ArtworkSection key={item.movies[0] && libraryKey(item.movies[0])}>
                        <View style={l.feedback}>
                           <ShelfHeading
                              title={item.title}
                              waitForArtwork
                              action={
                                 showSeriesFavorites && item.title === 'Series' ? (
                                    <SeriesFavoritesButton />
                                 ) : undefined
                              }
                           />
                           {posters}
                        </View>
                     </ArtworkSection>
                  );
               }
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
