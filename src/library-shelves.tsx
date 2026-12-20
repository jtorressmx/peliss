import { type ReactElement, useMemo, useRef, useState } from 'react';
import { FlatList, Platform, View } from 'react-native';

import { CollectionItem } from '@/src/browse';
import { libraryShelves, shelfRows } from '@/src/library';
import { type Catalog, type Entry, type Film, gridColumns, libraryKey } from '@/src/model';
import { useSession } from '@/src/session';
import { layout as l, useColors } from '@/src/theme';
import { Button, Round, T } from '@/src/ui';

const stride = l.watchItem.width + l.watchTrack.gap;
const maxDots = 8;

/**
 * Presents a scrollable watchlist and a draw from its full set of titles.
 * @param props Watchlist options.
 * @param props.title Shelf heading.
 * @param props.catalog Media type for this draw.
 * @param props.movies Eligible pending titles.
 * @returns The watchlist carousel and its controls.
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
   const c = useColors();
   const track = useRef<FlatList<Film>>(null);
   const [width, setWidth] = useState(0);
   const [offset, setOffset] = useState(0);
   const step = Math.max(1, Math.floor((width + l.watchTrack.gap) / stride)) * stride;
   const end = width ? Math.max(0, movies.length * stride - l.watchTrack.gap - width) : 0;
   const pages = Math.ceil(end / step) + 1;
   const page = offset >= end - 1 ? pages - 1 : Math.min(pages - 2, Math.round(offset / step));

   /**
    * Moves the watchlist to a visible group of titles.
    * @param next Target page index.
    * @returns Nothing.
    */
   function move(next: number) {
      track.current?.scrollToOffset({
         offset: Math.min(end, next * step),
         animated: s.motionEnabled,
      });
   }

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
            ref={track}
            horizontal
            data={movies}
            keyExtractor={libraryKey}
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={l.watchTrack}
            pagingEnabled={Platform.OS === 'web'}
            snapToInterval={stride}
            decelerationRate="fast"
            onLayout={({ nativeEvent }) => {
               if (nativeEvent.layout.width) setWidth(nativeEvent.layout.width);
            }}
            onScroll={({ nativeEvent }) => setOffset(nativeEvent.contentOffset.x)}
            scrollEventThrottle={32}
            renderItem={({ item }) => (
               <CollectionItem section="Biblioteca" horizontal movie={item} />
            )}
         />
         {pages > 1 && (
            <View style={[l.row, l.center]}>
               <Round
                  name="back"
                  appearance="plain"
                  label={title + ', anteriores'}
                  disabled={offset <= 1}
                  onPress={() => move(Math.ceil((offset - 1) / step) - 1)}
               />
               <View
                  style={l.watchDots}
                  accessible
                  accessibilityLabel={`Página ${page + 1} de ${pages}`}
               >
                  {pages <= maxDots ? (
                     Array.from({ length: pages }, (_, i) => (
                        <View
                           key={i}
                           style={[
                              l.watchDot,
                              i === page && l.watchCurrentDot,
                              { backgroundColor: i === page ? c.accent : c.faint },
                           ]}
                        />
                     ))
                  ) : (
                     <T kind="small" color={c.muted}>
                        {page + 1} / {pages}
                     </T>
                  )}
               </View>
               <Round
                  name="next"
                  appearance="plain"
                  label={title + ', siguientes'}
                  disabled={offset >= end - 1}
                  onPress={() => move(Math.floor((offset + 1) / step) + 1)}
               />
            </View>
         )}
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
