import { useLayoutEffect, useRef, type ReactElement } from 'react';
import { FlatList, View } from 'react-native';

import { CardReveal } from '@/src/card-reveal';
import { posterColumn, ShelfSeparator } from '@/src/collection';
import { FilmTile, Poster } from '@/src/films';
import {
   gridColumns,
   isCatalogTitle,
   type Library,
   libraryKey,
   type SavedCollection,
} from '@/src/model';
import { useTabContentStyle } from '@/src/navigation';
import { useSession } from '@/src/session';
import { layout as l, useColors } from '@/src/theme';
import { TitleRows, useCollection } from '@/src/title-groups';
import { Page, RatingValue, Round, ShelfHeading, T, Tap } from '@/src/ui';

/**
 * Counts watched installments and averages the available personal ratings.
 * @param movies The displayed installments.
 * @param library Saved viewing records.
 * @returns The viewing count, rating count and optional average.
 */
function collectionProgress(movies: SavedCollection['movies'], library: Library) {
   let watched = 0;
   let rated = 0;
   let total = 0;
   for (const movie of movies) {
      const viewing = library[libraryKey(movie)]?.viewing;
      if (!viewing) continue;
      watched++;
      if (viewing.rating === null) continue;
      rated++;
      total += viewing.rating;
   }
   return { watched, rated, score: rated ? total / rated : undefined };
}

/**
 * Summarizes personal activity across the official collection releases.
 * @param props Summary options.
 * @param props.movies Official collection releases shown in the list.
 * @param props.library Saved individual movie records.
 * @returns The viewing count and mean of available personal ratings.
 */
function CollectionSummary({
   movies,
   library,
}: {
   movies: SavedCollection['movies'];
   library: Library;
}) {
   const c = useColors();
   const { watched, rated, score } = collectionProgress(movies, library);
   return (
      <View style={l.between}>
         <View style={[l.fill, l.filmStatus]}>
            <T kind="label">
               {watched} de {movies.length} vistas
            </T>
            <T kind="small" color={c.muted}>
               {rated ? `Promedio de ${rated} ${rated === 1 ? 'nota' : 'notas'}` : 'Sin calificar'}
            </T>
         </View>
         {score !== undefined && <RatingValue score={score} />}
      </View>
   );
}

/**
 * Displays saved TMDB collections among the library shelves.
 * @param props Grid options.
 * @param props.collections Matching saved collections.
 * @param props.controls Library controls above the results.
 * @param props.empty Empty state for the current selection.
 * @param props.resetKey Identifies a search or filter change.
 * @param props.onOpen Records the search when a collection is opened.
 * @returns A virtualized grid of collection posters.
 */
export function LikedCollections({
   collections,
   controls,
   empty,
   resetKey,
   onOpen,
}: {
   collections: SavedCollection[];
   controls: ReactElement;
   empty: ReactElement;
   resetKey: string;
   onOpen: () => void;
}) {
   const s = useSession();
   const c = useColors();
   const contentStyle = useTabContentStyle();
   const list = useRef<FlatList<SavedCollection>>(null);
   useLayoutEffect(() => {
      list.current?.scrollToOffset({ offset: 0, animated: false });
   }, [resetKey]);
   return (
      <FlatList
         ref={list}
         data={collections}
         numColumns={gridColumns}
         columnWrapperStyle={l.gridRow}
         contentContainerStyle={[l.pad, contentStyle]}
         keyboardShouldPersistTaps="handled"
         keyboardDismissMode="on-drag"
         showsVerticalScrollIndicator={false}
         ListHeaderComponent={controls}
         ListEmptyComponent={empty}
         ItemSeparatorComponent={ShelfSeparator}
         keyExtractor={(collection) => String(collection.id)}
         renderItem={({ item: collection }) => {
            const movies = collection.movies.filter(isCatalogTitle);
            const cover = movies[0];
            const { watched, score } = collectionProgress(movies, s.library);
            return (
               <View style={posterColumn}>
                  <CardReveal key={cover?.poster} images={cover ? 1 : 0} shape="poster">
                     {(settle) => (
                        <Tap
                           style={l.filmStatus}
                           onPress={() => {
                              onOpen();
                              s.open({ name: 'Colección', collection });
                           }}
                        >
                           {cover && (
                              <View>
                                 <Poster
                                    movie={cover}
                                    tile
                                    onSettled={(result) => settle(0, result)}
                                 />
                                 {score !== undefined && (
                                    <View style={[l.row, l.posterMarks]}>
                                       <RatingValue score={score} poster="personal" />
                                    </View>
                                 )}
                              </View>
                           )}
                           <T kind="label" numberOfLines={2}>
                              {collection.name}
                           </T>
                           <T kind="small" color={c.muted}>
                              {watched} de {movies.length} vistas
                           </T>
                        </Tap>
                     )}
                  </CardReveal>
               </View>
            );
         }}
      />
   );
}

/**
 * Displays the official installments and individual viewing status.
 * @param props Screen options.
 * @param props.collection Saved collection and its last available titles.
 * @returns The collection detail page.
 */
export function CollectionDetail({ collection }: { collection: SavedCollection }) {
   const s = useSession();
   const c = useColors();
   const { items } = useCollection(collection.id);
   const movies = (items ?? collection.movies).filter(isCatalogTitle);
   const liked = s.savedCollections.some(({ id }) => id === collection.id);
   return (
      <Page
         title={collection.name}
         back={s.back}
         inlineBack
         headerAction={
            <Round
               name={liked ? 'heartFilled' : 'heart'}
               active={liked}
               label={liked ? 'Quitar Me gusta de la colección' : 'Me gusta esta colección'}
               onPress={() => s.setCollectionLiked({ ...collection, movies }, !liked)}
            />
         }
      >
         <View style={[l.group, { paddingTop: l.group.gap }]}>
            <CollectionSummary movies={movies} library={s.library} />
            <ShelfHeading title="Películas" />
            <TitleRows
               movies={movies}
               render={(movie, index) => {
                  const entry = s.library[libraryKey(movie)];
                  return (
                     <Tap style={l.filmStatus} onPress={() => s.open({ name: 'Ficha', movie })}>
                        <FilmTile
                           movie={movie}
                           entry={entry}
                           section="Biblioteca"
                           collectionPosition={index + 1}
                        />
                        <T kind="small" color={entry?.viewing ? c.accent : c.muted}>
                           {entry?.viewing ? 'Vista' : entry?.pending ? 'Por ver' : 'Sin ver'}
                        </T>
                     </Tap>
                  );
               }}
            />
         </View>
      </Page>
   );
}
