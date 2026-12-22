import { type ReactNode, useEffect, useState } from 'react';
import { View } from 'react-native';

import { type ArtworkSettled, CardReveal } from '@/src/card-reveal';
import { Loading } from '@/src/loading';
import { type Film, gridColumns, libraryKey } from '@/src/model';
import { useSession } from '@/src/session';
import { layout as l, useColors } from '@/src/theme';
import { collectionMovies } from '@/src/tmdb';
import { Button, T, Tap } from '@/src/ui';

type Cover = (movie: Film, onSettled: ArtworkSettled) => ReactNode;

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
 * Shows the current installment and its neighbors in viewing order.
 * @param props Sequence options.
 * @param props.items Ordered installments.
 * @param props.current Key of the open title.
 * @param props.cover Renders the poster and reports when it settles.
 * @returns A preview expandable to the full sequence.
 */
function Sequence({ items, current, cover }: { items: Film[]; current: string; cover: Cover }) {
   const s = useSession();
   const c = useColors();
   const [expanded, setExpanded] = useState(false);
   const position = items.findIndex((item) => libraryKey(item) === current);
   const start = expanded ? 0 : Math.max(0, Math.min(position - 1, items.length - gridColumns));
   const visible = expanded ? items : items.slice(start, start + gridColumns);
   return (
      <>
         <TitleRows
            movies={visible}
            render={(movie, offset) => {
               const index = start + offset;
               const selected = index === position;
               const next = position >= 0 && index === position + 1;
               const entry = s.library[libraryKey(movie)];
               const watched = entry?.viewing || entry?.progress?.completed;
               const caption = [movie.year, watched ? 'Vista' : ''].filter(Boolean).join(' · ');
               const preview = (
                  <CardReveal
                     key={JSON.stringify([movie.poster, movie.backdrop])}
                     images={1}
                     shape="poster"
                  >
                     {(settle) => (
                        <View style={l.filmStatus}>
                           {cover(movie, (result) => settle(0, result))}
                           <T kind="small" color={selected || next ? c.accent : c.muted}>
                              {index + 1}
                              {selected
                                 ? ' · Actual'
                                 : next
                                   ? ' · Sigue'
                                   : index === position - 1
                                     ? ' · Anterior'
                                     : ''}
                           </T>
                           <T kind="label" numberOfLines={2}>
                              {movie.title}
                           </T>
                           {!!caption && (
                              <T kind="small" color={c.muted}>
                                 {caption}
                              </T>
                           )}
                        </View>
                     )}
                  </CardReveal>
               );
               return selected ? (
                  preview
               ) : (
                  <Tap onPress={() => s.open({ name: 'Ficha', movie })}>{preview}</Tap>
               );
            }}
         />
         {items.length > gridColumns && (
            <Button
               compact
               variant="quiet"
               title={expanded ? 'Mostrar menos' : 'Ver los ' + items.length + ' títulos'}
               onPress={() => setExpanded(!expanded)}
            />
         )}
      </>
   );
}

/**
 * Loads a read-only collection in release order.
 * @param id Optional collection identifier.
 * @returns Ordered parts, load status and a retry action.
 */
export function useCollection(id?: number) {
   const { connected, credential } = useSession();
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
      items: current?.items,
      failed: !!current && !current.items,
      retry: () => setAttempt((value) => value + 1),
   };
}

/**
 * Presents the official releases for a title.
 * @param props Group options.
 * @param props.movie Title being viewed.
 * @param props.cover Renders the poster and reports when it settles.
 * @param props.state Collection load result.
 * @param props.state.items Official releases.
 * @param props.state.failed Whether the request failed.
 * @param props.state.retry Repeats a failed request.
 * @returns The read-only collection, when available.
 */
export function MovieCollection({
   movie,
   cover,
   state,
}: {
   movie: Film;
   cover: Cover;
   state: ReturnType<typeof useCollection>;
}) {
   const s = useSession();
   const c = useColors();
   const collection = movie.collection;
   const { items, failed, retry } = state;
   const current = libraryKey(movie);
   const index = items?.findIndex((part) => libraryKey(part) === current) ?? -1;
   if (!collection || items?.length === 0 || (!items && (!s.connected || !s.credential)))
      return null;
   return (
      <View style={l.feedback}>
         <View style={l.filmStatus}>
            <T kind="micro" color={c.muted}>
               COLECCIÓN · ORDEN DE ESTRENO
            </T>
            <T kind="section" accessibilityRole="header">
               {collection.name}
            </T>
            {items && index >= 0 && (
               <T kind="small" color={c.muted}>
                  Película {index + 1} de {items.length}
               </T>
            )}
         </View>
         {items ? (
            <Sequence key={collection.id} items={items} current={current} cover={cover} />
         ) : failed ? (
            <Button variant="soft" title="Reintentar carga de la colección" onPress={retry} />
         ) : (
            <Loading label="Cargando colección" preview="posters" />
         )}
      </View>
   );
}
