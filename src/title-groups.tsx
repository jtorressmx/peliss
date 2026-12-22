import { type ReactNode, useEffect, useState } from 'react';
import { Platform, ScrollView, View } from 'react-native';

import { ArtworkSection } from '@/src/artwork-order';
import { savedTitleGroup } from '@/src/catalog-cache';
import { Loading } from '@/src/loading';
import { dayKey, type Film, gridColumns, isUpcomingRelease, libraryKey } from '@/src/model';
import { useSession } from '@/src/session';
import { collectionPosterRatio, layout as l } from '@/src/theme';
import { collectionMovies } from '@/src/tmdb';
import { Button, ShelfHeading, T, Tap } from '@/src/ui';

type CollectionTile = (movie: Film, position: number) => ReactNode;

/**
 * Aligns title previews in complete or partial rows.
 * @param props Grid options.
 * @param props.movies Ordered titles.
 * @param props.render Renders a title at its visible index.
 * @returns Equal-width rows.
 */
export function TitleRows({
   movies,
   render,
}: {
   movies: Film[];
   render: (movie: Film, index: number) => ReactNode;
}) {
   return (
      <>
         {Array.from({ length: Math.ceil(movies.length / gridColumns) }, (_, row) => (
            <View key={row} style={l.similarRow}>
               {Array.from({ length: gridColumns }, (_, column) => {
                  const index = row * gridColumns + column;
                  const item = movies[index];
                  return (
                     <View key={item ? libraryKey(item) : 'empty' + column} style={l.fill}>
                        {item && render(item, index)}
                     </View>
                  );
               })}
            </View>
         ))}
      </>
   );
}

/**
 * Displays the collection as a horizontal row in release order.
 * @param props Sequence options.
 * @param props.items Ordered installments.
 * @param props.current Key of the open title.
 * @param props.tile Renders a movie card with its one-based collection position.
 * @returns A horizontally scrollable row with a partial second cover.
 */
function Sequence({
   items,
   current,
   tile,
}: {
   items: Film[];
   current: string;
   tile: CollectionTile;
}) {
   const s = useSession();
   const [width, setWidth] = useState(0);
   const cardWidth = width * collectionPosterRatio;
   return (
      <View onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}>
         {width > 0 && (
            <ScrollView
               horizontal
               nestedScrollEnabled
               directionalLockEnabled
               pagingEnabled={Platform.OS === 'web'}
               keyboardShouldPersistTaps="handled"
               showsHorizontalScrollIndicator={false}
               snapToInterval={cardWidth + l.watchTrack.gap}
               snapToAlignment="start"
               decelerationRate="fast"
               contentContainerStyle={l.watchTrack}
            >
               {items.map((movie, index) => {
                  const id = libraryKey(movie);
                  const preview = tile(movie, index + 1);
                  return (
                     <View key={id} style={{ width: cardWidth }}>
                        {id === current ? (
                           preview
                        ) : (
                           <Tap dimOnPress={false} onPress={() => s.open({ name: 'Ficha', movie })}>
                              {preview}
                           </Tap>
                        )}
                     </View>
                  );
               })}
            </ScrollView>
         )}
      </View>
   );
}

/**
 * Loads a read-only collection in release order.
 * @param id Optional collection identifier.
 * @returns Ordered parts, load status and a retry action.
 */
export function useCollection(id?: number) {
   const { connected, credential, savedCollections } = useSession();
   const [attempt, setAttempt] = useState(0);
   const [result, setResult] = useState<{ id: number; attempt: number; items?: Film[] }>();
   useEffect(() => {
      if (!id || !connected || !credential) return;
      const controller = new AbortController();
      const { signal } = controller;
      collectionMovies(credential, id, signal).then(
         (movies) => {
            if (!signal.aborted) setResult({ id, attempt, items: movies });
         },
         () => {
            if (!signal.aborted) setResult({ id, attempt });
         }
      );
      return () => controller.abort();
   }, [id, attempt, connected, credential]);
   const current = result?.id === id && result?.attempt === attempt ? result : undefined;
   return {
      items:
         current?.items ??
         (id === undefined ? undefined : savedTitleGroup('collection', id)) ??
         savedCollections.find((collection) => collection.id === id)?.movies,
      failed: !!current && !current.items,
      retry: () => setAttempt((value) => value + 1),
   };
}

/**
 * Presents the official releases for a title.
 * @param props Group options.
 * @param props.movie Title being viewed.
 * @param props.tile Renders a movie card with its one-based collection position.
 * @param props.state Collection load result.
 * @param props.state.items Official releases.
 * @param props.state.failed Whether the request failed.
 * @param props.state.retry Repeats a failed request.
 * @returns The read-only collection, when available.
 */
export function MovieCollection({
   movie,
   tile,
   state,
}: {
   movie: Film;
   tile: CollectionTile;
   state: ReturnType<typeof useCollection>;
}) {
   const s = useSession();
   const collection = movie.collection;
   const { items, failed, retry } = state;
   const today = dayKey();
   const released = items?.filter((item) => !isUpcomingRelease(item, today));
   const upcomingCount = (items?.length ?? 0) - (released?.length ?? 0);
   const current = libraryKey(movie);
   const liked = s.savedCollections.some(({ id }) => id === collection?.id);
   if (!collection || items?.length === 0 || (!items && (!s.connected || !s.credential)))
      return null;
   if (!items)
      return failed ? (
         <Button variant="soft" title="Reintentar carga de la colección" onPress={retry} />
      ) : (
         <Loading label="Cargando colección" preview="posters" />
      );
   return (
      <ArtworkSection key={collection.id}>
         <View style={l.feedback}>
            <ShelfHeading
               title="Colección"
               waitForArtwork={!!released?.length}
               action={
                  <Button
                     compact
                     variant={liked ? 'soft' : 'quiet'}
                     title={liked ? 'Te gusta' : 'Me gusta'}
                     icon={liked ? 'heartFilled' : 'heart'}
                     label={liked ? 'Quitar Me gusta de la colección' : 'Me gusta esta colección'}
                     selected={liked}
                     onPress={() => s.setCollectionLiked({ ...collection, movies: items }, !liked)}
                  />
               }
            />
            {!!released?.length && (
               <Sequence key={collection.id} items={released} current={current} tile={tile} />
            )}
            {upcomingCount > 0 && (
               <T kind="small">
                  {upcomingCount === 1 ? '1 próximo estreno' : `${upcomingCount} próximos estrenos`}
               </T>
            )}
            <View style={l.moreTitles}>
               <Button
                  title="Ver colección"
                  compact
                  variant="soft"
                  onPress={() =>
                     s.open({ name: 'Colección', collection: { ...collection, movies: items } })
                  }
               />
            </View>
         </View>
      </ArtworkSection>
   );
}
