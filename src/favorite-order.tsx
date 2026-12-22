import { type ComponentRef, memo, useEffect, useRef, useState } from 'react';
import { Animated, Platform, ScrollView, type ScrollViewProps, View } from 'react-native';

import { CardReveal } from '@/src/card-reveal';
import { Poster } from '@/src/films';
import { useSession } from '@/src/session';
import { layout as l, selectionDuration, useColors } from '@/src/theme';
import { Icon, T, Tap } from '@/src/ui';

const rowStep = l.favoriteRow.height + l.feedback.gap;
const slop = 5;
type MoveTitle = (from: number, to: number) => void;
type Gesture = {
   from: number;
   start: number;
   scale: number;
   scroll: number;
   distance: number;
   to?: number;
   timer?: ReturnType<typeof setTimeout>;
   frame?: number;
};

/**
 * Releases pending activation and edge scrolling.
 * @param gesture Pointer interaction to stop.
 * @returns Nothing.
 */
function stop(gesture?: Gesture) {
   if (gesture?.timer !== undefined) clearTimeout(gesture.timer);
   if (gesture?.frame !== undefined) cancelAnimationFrame(gesture.frame);
}

/**
 * Tracks a row gesture and the scrolling viewport.
 * @param count Number of titles in the ranking.
 * @param commit Receives the original and final indexes on release.
 * @returns The list references, drag preview and pointer handlers.
 */
function useOrderDrag(count: number, commit: MoveTitle) {
   const list = useRef<ComponentRef<typeof ScrollView>>(null);
   const viewport = useRef({ height: 0, scroll: 0 });
   const current = useRef<Gesture | undefined>(undefined);
   const [translation] = useState(() => new Animated.Value(0));
   const [drag, setDrag] = useState<{ from: number; to: number }>();
   useEffect(() => () => stop(current.current), []);

   /**
    * Scrolls within the available ranking.
    * @param y Requested vertical content offset.
    * @returns Whether the scroll position changed.
    */
   function scrollTo(y: number) {
      const area = viewport.current;
      const max = count * rowStep - l.feedback.gap - area.height;
      const next = Math.max(0, Math.min(y, max));
      if (next === area.scroll) return false;
      area.scroll = next;
      list.current?.scrollTo({ y: next, animated: false });
      return true;
   }

   /**
    * Clamps a drag to the first and last ranked positions.
    * @param gesture Active row interaction.
    * @returns Vertical translation in layout units.
    */
   function offset(gesture: Gesture) {
      const delta = gesture.distance + viewport.current.scroll - gesture.scroll;
      return Math.max(
         -gesture.from * rowStep,
         Math.min((count - 1 - gesture.from) * rowStep, delta)
      );
   }

   /**
    * Moves the row with the pointer and reveals further rows at either edge.
    * @param gesture Active row interaction.
    * @returns Nothing.
    */
   function preview(gesture: Gesture) {
      const shift = offset(gesture);
      translation.setValue(shift);
      const to = gesture.from + Math.round(shift / rowStep);
      if (gesture.to !== to) {
         gesture.to = to;
         setDrag({ from: gesture.from, to });
      }
      if (gesture.frame !== undefined) return;
      const area = viewport.current;
      const top = gesture.from * rowStep + gesture.distance - gesture.scroll;
      const bottom = top + l.favoriteRow.height;
      const direction = top < 0 ? -1 : bottom > area.height ? 1 : 0;
      if (direction * gesture.distance <= slop) return;
      gesture.frame = requestAnimationFrame(() => {
         gesture.frame = undefined;
         if (scrollTo(area.scroll + direction * l.feedback.gap)) preview(gesture);
      });
   }

   /**
    * Starts a pointer drag or waits for a touch hold to distinguish scrolling.
    * @param from Source rank index.
    * @param y Vertical pointer position on screen.
    * @param touch Whether the input is a finger.
    * @param scale Screen units per layout unit.
    * @returns Nothing.
    */
   function begin(from: number, y: number, touch: boolean, scale = 1) {
      if (current.current) return;
      const gesture: Gesture = {
         from,
         start: y,
         scale,
         scroll: viewport.current.scroll,
         distance: 0,
      };
      current.current = gesture;
      if (touch) gesture.timer = setTimeout(() => preview(gesture), selectionDuration);
      else preview(gesture);
   }

   /**
    * Updates pointer travel or scrolls an unheld touch on the web.
    * @param y Current vertical screen position.
    * @returns Nothing.
    */
   function move(y: number) {
      const gesture = current.current;
      if (!gesture) return;
      gesture.distance = (y - gesture.start) / gesture.scale;
      if (gesture.to !== undefined) preview(gesture);
      else if (Math.abs(gesture.distance) >= slop) {
         clearTimeout(gesture.timer);
         if (Platform.OS === 'web') scrollTo(gesture.scroll - gesture.distance);
      }
   }

   /**
    * Ends the interaction and commits only a released drag.
    * @param y Final screen position, omitted when canceled.
    * @returns Nothing.
    */
   function finish(y?: number) {
      const gesture = current.current;
      if (!gesture) return;
      stop(gesture);
      current.current = undefined;
      setDrag(undefined);
      if (gesture.to === undefined || y === undefined) return;
      gesture.distance = (y - gesture.start) / gesture.scale;
      const delta = Math.round(offset(gesture) / rowStep);
      if (delta) commit(gesture.from, gesture.from + delta);
   }

   const events: Pick<ScrollViewProps, 'onScroll' | 'onLayout'> = {
      onScroll: ({ nativeEvent }) => {
         if (!current.current) viewport.current.scroll = nativeEvent.contentOffset.y;
      },
      onLayout: ({ nativeEvent: { layout } }) => {
         viewport.current.height = layout.height;
      },
   };
   return { list, events, current, drag, translation, begin, move, finish };
}

/**
 * Displays the title and current rank in a draggable row.
 * @param props Title settings.
 * @param props.id Library key of the title.
 * @param props.position One-based preview position.
 * @returns The rank, cover and title.
 */
const OrderTitle = memo(function OrderTitle({ id, position }: { id: string; position: number }) {
   const { library } = useSession();
   const { movie } = library[id];
   const c = useColors();
   return (
      <CardReveal key={JSON.stringify([movie.poster, movie.backdrop])} images={1} shape="row">
         {(settle) => (
            <View pointerEvents="none" style={[l.row, { height: l.favoriteRow.height }]}>
               <T kind="item" color={position === 1 ? c.accent : c.muted} style={l.favoriteNumber}>
                  {position}
               </T>
               <Poster
                  movie={movie}
                  {...l.favoriteCover}
                  onSettled={(result) => settle(0, result)}
               />
               <T kind="label" style={l.fill} numberOfLines={2}>
                  {movie.title}
               </T>
            </View>
         )}
      </CardReveal>
   );
});

/**
 * Previews ranking changes from a drag, arrow tap or keyboard action.
 * @param props Ranking settings.
 * @param props.ids Draft title keys in rank order.
 * @param props.commit Receives the source and destination indexes after a move.
 * @returns A scrollable list of adjustable rows.
 */
export function OrderList({ ids, commit }: { ids: string[]; commit: MoveTitle }) {
   const { library } = useSession();
   const c = useColors();
   const { list, events, current, drag, translation, begin, move, finish } = useOrderDrag(
      ids.length,
      commit
   );
   return (
      <View style={[l.fill, l.feedback]}>
         <T kind="small" color={c.muted}>
            Mantén pulsada una fila y arrástrala para cambiar el orden.
         </T>
         <ScrollView
            ref={list}
            removeClippedSubviews={false}
            scrollEnabled={!drag}
            scrollEventThrottle={16}
            {...events}
            contentContainerStyle={l.feedback}
            showsVerticalScrollIndicator={false}
         >
            {ids.map((id, index) => {
               const { movie } = library[id];
               const label = 'Mover ' + movie.title;
               const active = drag?.from === index;
               let position = index + 1;
               if (drag) {
                  if (active) position = drag.to + 1;
                  else if (index > drag.from && index <= drag.to) position--;
                  else if (index < drag.from && index >= drag.to) position++;
               }
               const translateY = active ? translation : (position - index - 1) * rowStep;
               const row = <OrderTitle id={id} position={position} />;
               return (
                  <Animated.View
                     key={id}
                     style={[
                        l.row,
                        l.favoriteRow,
                        {
                           backgroundColor: active ? c.soft : c.surface,
                           zIndex: active ? 1 : 0,
                           transform: [{ translateY }],
                        },
                     ]}
                  >
                     {Platform.OS === 'web' ? (
                        <div
                           role="slider"
                           tabIndex={0}
                           aria-label={label}
                           aria-orientation="vertical"
                           aria-valuemin={1}
                           aria-valuemax={ids.length}
                           aria-valuenow={position}
                           style={{
                              flex: 1,
                              minWidth: 0,
                              cursor: active ? 'grabbing' : 'grab',
                              touchAction: 'none',
                              userSelect: 'none',
                           }}
                           onKeyDown={(event) => {
                              if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
                                 event.preventDefault();
                                 commit(index, index + (event.key === 'ArrowUp' ? -1 : 1));
                              }
                           }}
                           onPointerDown={(event) => {
                              if (!event.isPrimary || event.button !== 0) return;
                              event.currentTarget.setPointerCapture(event.pointerId);
                              const rect = event.currentTarget.getBoundingClientRect();
                              const scale = rect.height / l.favoriteRow.height;
                              begin(index, event.clientY, event.pointerType === 'touch', scale);
                           }}
                           onPointerMove={(event) => {
                              if (event.currentTarget.hasPointerCapture(event.pointerId))
                                 move(event.clientY);
                           }}
                           onPointerUp={(event) => {
                              if (event.currentTarget.hasPointerCapture(event.pointerId))
                                 finish(event.clientY);
                           }}
                           onLostPointerCapture={() => finish()}
                        >
                           {row}
                        </div>
                     ) : (
                        <View
                           style={l.fill}
                           accessible
                           accessibilityLabel={label}
                           accessibilityRole="adjustable"
                           accessibilityValue={{ min: 1, max: ids.length, now: position }}
                           accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
                           onAccessibilityAction={({ nativeEvent }) =>
                              commit(
                                 index,
                                 index + (nativeEvent.actionName === 'increment' ? 1 : -1)
                              )
                           }
                           onStartShouldSetResponder={() => true}
                           onResponderGrant={({ nativeEvent }) =>
                              begin(index, nativeEvent.pageY, true)
                           }
                           onResponderMove={({ nativeEvent }) => move(nativeEvent.pageY)}
                           onResponderRelease={({ nativeEvent }) => finish(nativeEvent.pageY)}
                           onResponderTerminationRequest={() => current.current?.to === undefined}
                           onResponderTerminate={() => finish()}
                        >
                           {row}
                        </View>
                     )}
                     {position > 1 ? (
                        <Tap
                           label={`Subir ${movie.title} un puesto`}
                           style={l.favoriteGrip}
                           onPress={() => commit(index, index - 1)}
                           disabled={!!drag}
                        >
                           <View style={l.favoriteUp}>
                              <Icon name="next" color={c.muted} />
                           </View>
                        </Tap>
                     ) : (
                        <View style={l.favoriteGrip} />
                     )}
                  </Animated.View>
               );
            })}
         </ScrollView>
      </View>
   );
}
