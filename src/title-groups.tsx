import { type ReactNode, useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { type Film, gridColumns, libraryKey, type Saga, sagaPart } from '@/src/model';
import { useSession } from '@/src/session';
import { layout as l, useColors } from '@/src/theme';
import { collectionMovies } from '@/src/tmdb';
import { Button, Icon, T, Tap } from '@/src/ui';

type Part = Saga['items'][number];
type Cover = (movie: Film) => ReactNode;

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
 * @param props.cover Renders the supplied title's poster.
 * @returns A preview expandable to the full sequence.
 */
function Sequence({ items, current, cover }: { items: Part[]; current: string; cover: Cover }) {
   const s = useSession();
   const c = useColors();
   const [expanded, setExpanded] = useState(false);
   const position = items.findIndex((item) => libraryKey(item.movie) === current);
   const start = expanded ? 0 : Math.max(0, Math.min(position - 1, items.length - gridColumns));
   const visible = expanded ? items : items.slice(start, start + gridColumns);
   return (
      <>
         <TitleRows
            movies={visible.map((item) => item.movie)}
            render={(movie, offset) => {
               const index = start + offset;
               const selected = index === position;
               const next = position >= 0 && index === position + 1;
               const entry = s.library[libraryKey(movie)];
               const watched = entry?.viewing || entry?.progress?.completed;
               const part = visible[offset];
               const caption = [
                  movie.year,
                  part.role === 'Principal' ? '' : part.role,
                  part.unofficial ? 'No oficial' : '',
                  watched ? 'Vista' : '',
               ]
                  .filter(Boolean)
                  .join(' · ');
               const preview = (
                  <View style={l.filmStatus}>
                     {cover(movie)}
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
 * Loads an official collection without changing personal groups.
 * @param id Optional collection identifier.
 * @returns Ordered parts, load status and a retry action.
 */
function useCollection(id?: number) {
   const { connected, credential } = useSession();
   const [attempt, setAttempt] = useState(0);
   const [result, setResult] = useState<{ id: number; attempt: number; items?: Part[] }>();
   useEffect(() => {
      if (!id || !connected || !credential) return;
      const controller = new AbortController();
      const { signal } = controller;
      collectionMovies(credential, id, signal).then(
         (movies) => {
            if (!signal.aborted) setResult({ id, attempt, items: movies.map(sagaPart) });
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
 * Presents official releases and custom viewing orders for a title.
 * @param props Group options.
 * @param props.movie Title being viewed.
 * @param props.cover Renders a poster for the supplied title.
 * @returns Inline collections and personal saga actions.
 */
export function TitleGroups({ movie, cover }: { movie: Film; cover: Cover }) {
   const s = useSession();
   const c = useColors();
   const collection = movie.collection;
   const { items, failed, retry } = useCollection(collection?.id);
   const current = libraryKey(movie);
   const saved = collection
      ? s.sagas.find((group) => group.collectionId === collection.id)
      : undefined;
   const groups = s.sagas.filter((group) =>
      group.items.some((item) => libraryKey(item.movie) === current)
   );
   const identical =
      items &&
      saved &&
      items.length === saved.items.length &&
      items.every(({ movie }, index) => {
         const part = saved.items[index];
         return (
            libraryKey(movie) === libraryKey(part.movie) &&
            part.role === 'Principal' &&
            !part.unofficial
         );
      });
   const index = items?.findIndex((part) => libraryKey(part.movie) === current) ?? -1;
   return (
      <View style={l.group}>
         {collection && (items || (s.connected && !!s.credential)) && (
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
                  <ActivityIndicator color={c.accent} />
               )}
            </View>
         )}
         {groups.map((saga) => (
            <View key={saga.id} style={l.feedback}>
               <Tap style={l.row} onPress={() => s.open({ name: 'Saga', saga })}>
                  <View style={[l.fill, l.filmStatus]}>
                     <T kind="micro" color={c.muted}>
                        MI SAGA
                     </T>
                     <T kind="item">{saga.name}</T>
                  </View>
                  <Icon name="next" color={c.accent} />
               </Tap>
               {saga.items.length > 1 && !(identical && saga === saved) && (
                  <Sequence items={saga.items} current={current} cover={cover} />
               )}
            </View>
         ))}
         <View style={l.wrap}>
            {collection && items && !saved && (
               <Tap
                  style={[l.row, l.recordLink]}
                  onPress={() =>
                     s.open({
                        name: 'Saga',
                        editing: true,
                        saga: {
                           id: String(Date.now()),
                           name: collection.name,
                           collectionId: collection.id,
                           category: '',
                           items: index < 0 ? [...items, sagaPart(movie)] : items,
                        },
                     })
                  }
               >
                  <Icon name="plus" color={c.accent} />
                  <T kind="label" color={c.accent}>
                     Crear saga con la colección
                  </T>
               </Tap>
            )}

            <Tap style={[l.row, l.recordLink]} onPress={() => s.open({ name: 'Sagas', movie })}>
               <Icon name="library" color={c.accent} />
               <T kind="label" color={c.accent}>
                  {groups.length ? 'Mis sagas' : 'Añadir a una saga'}
               </T>
            </Tap>
         </View>
      </View>
   );
}
