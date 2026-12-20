import { useMemo, useRef, useState } from 'react';
import { Platform, View } from 'react-native';

import type { ProfileHighlights } from '@/src/activity';
import { Poster } from '@/src/films';
import { indexLibrary, searchLibrary, searchPhrase } from '@/src/library';
import { type Catalog, libraryKey } from '@/src/model';
import { notify } from '@/src/notice';
import { useSession } from '@/src/session';
import { Sheet } from '@/src/sheets';
import { saveTier } from '@/src/storage';
import { layout as l, useColors } from '@/src/theme';
import { Button, Icon, Page, SearchField, T, Tap } from '@/src/ui';

type Tier = keyof ProfileHighlights;
const ranks = {
   movieTier: { catalog: 'Películas', limit: 10 },
   seriesTier: { catalog: 'Series', limit: 5 },
} satisfies Record<Tier, { catalog: Catalog; limit: number }>;
const rowStep = l.favoriteRow.height + l.feedback.gap;
const batch = 30;

/**
 * Selects library titles for one ranking without changing the journal.
 * @param props Picker options.
 * @param props.tier Ranking being edited.
 * @param props.ids Current title keys in rank order.
 * @param props.close Discards the draft.
 * @param props.save Receives the chosen title keys in order.
 * @param props.busy Whether a save is in progress.
 * @returns A searchable multi-selection sheet.
 */
function Picker({
   tier,
   ids,
   close,
   save,
   busy,
}: {
   tier: Tier;
   ids: string[];
   close: () => void;
   save: (ids: string[]) => void;
   busy: boolean;
}) {
   const { library } = useSession();
   const c = useColors();
   const { catalog, limit } = ranks[tier];
   const [draft, setDraft] = useState(ids);
   const [query, setQuery] = useState('');
   const [visible, setVisible] = useState(batch);
   const index = useMemo(() => indexLibrary(library), [library]);
   const matches = useMemo(() => {
      const term = searchPhrase(query);
      const result = searchLibrary(index.titles, term, 'Todo', catalog);
      if (term) return result;
      return result.sort(
         (a, b) =>
            Number(ids.includes(libraryKey(b.movie))) - Number(ids.includes(libraryKey(a.movie))) ||
            Number(b.favorite) - Number(a.favorite)
      );
   }, [index, query, catalog, ids]);
   return (
      <Sheet
         title={catalog}
         close={close}
         footer={
            <Button
               title={busy ? 'Guardando…' : `Guardar selección (${draft.length}/${limit})`}
               onPress={() => save(draft)}
               disabled={busy}
            />
         }
      >
         <View style={l.feedback}>
            <SearchField
               compact
               label={'Buscar ' + catalog.toLowerCase()}
               placeholder="Buscar en mi biblioteca"
               value={query}
               onChange={(text) => {
                  setQuery(text);
                  setVisible(batch);
               }}
            />
            {draft.length === limit && (
               <T kind="small" color={c.muted}>
                  Quita un título para elegir otro.
               </T>
            )}
            {!matches.length && (
               <T color={c.muted}>
                  {query
                     ? 'Sin coincidencias.'
                     : 'Todavía no hay ' + catalog.toLowerCase() + ' en tu biblioteca.'}
               </T>
            )}
            {matches.slice(0, visible).map(({ movie, favorite }) => {
               const id = libraryKey(movie);
               const selected = draft.includes(id);
               return (
                  <Tap
                     key={id}
                     checked={selected}
                     disabled={busy || (!selected && draft.length >= limit)}
                     style={[l.row, l.favoriteOption]}
                     onPress={() =>
                        setDraft(selected ? draft.filter((k) => k !== id) : [...draft, id])
                     }
                  >
                     <Poster movie={movie} {...l.favoriteCover} />
                     <T kind="label" style={l.fill} numberOfLines={2}>
                        {movie.title}
                     </T>
                     {favorite && <Icon name="heartFilled" color={c.favorite} size={16} />}
                     <Icon
                        name={selected ? 'check' : 'plus'}
                        color={selected ? c.accent : c.muted}
                     />
                  </Tap>
               );
            })}
            {matches.length > visible && (
               <Button
                  variant="quiet"
                  title="Ver más"
                  onPress={() => setVisible(visible + batch)}
               />
            )}
         </View>
      </Sheet>
   );
}

type Move = { from: number; offset: number };
type OrderControl = {
   title: string;
   index: number;
   total: number;
   preview: (move?: Move) => void;
   commit: (from: number, to: number) => void;
};

/**
 * Handles direct dragging and single-step position changes.
 * @param props Position control settings.
 * @param props.title Name of the title being moved.
 * @param props.index Current zero-based position.
 * @param props.total Number of ranked titles.
 * @param props.preview Receives the active drag or nothing on cancellation.
 * @param props.commit Receives the source and destination indexes.
 * @returns A touch, pointer and keyboard handle.
 */
function Handle({ title, index, total, preview, commit }: OrderControl) {
   const c = useColors();
   const origin = useRef({ y: 0, scale: 1, step: 1 });
   const label = 'Mover ' + title;
   const arrows = (
      <View style={l.favoriteGrip} pointerEvents="none">
         <View style={l.favoriteUp}>
            <Icon name="next" color={index ? c.muted : c.line} />
         </View>
         <View style={l.favoriteDown}>
            <Icon name="next" color={index < total - 1 ? c.muted : c.line} />
         </View>
      </View>
   );
   /**
    * Starts a drag at the pressed half of the control.
    * @param y Vertical coordinate in screen units.
    * @param local Position within the handle.
    * @param scale Screen units per layout unit.
    * @returns Nothing.
    */
   function begin(y: number, local: number, scale = 1) {
      origin.current = { y, scale, step: local < l.favoriteGrip.height / 2 ? -1 : 1 };
      preview({ from: index, offset: 0 });
   }
   /**
    * Clamps movement to the ranked rows.
    * @param y Current vertical screen coordinate.
    * @returns Translation in layout units.
    */
   function offset(y: number) {
      return Math.max(
         -index * rowStep,
         Math.min((total - index - 1) * rowStep, (y - origin.current.y) / origin.current.scale)
      );
   }
   /**
    * Resolves a tap or drag to its destination.
    * @param y Final vertical screen coordinate.
    * @returns Nothing.
    */
   function finish(y: number) {
      const delta =
         Math.abs(y - origin.current.y) < 4 ? origin.current.step : Math.round(offset(y) / rowStep);
      preview();
      commit(index, index + delta);
   }
   if (Platform.OS === 'web') {
      return (
         <div
            role="slider"
            tabIndex={0}
            aria-label={label}
            aria-orientation="vertical"
            aria-valuemin={1}
            aria-valuemax={total}
            aria-valuenow={index + 1}
            style={{ cursor: 'grab', touchAction: 'none', userSelect: 'none' }}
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
               const scale = rect.height / l.favoriteGrip.height;
               begin(event.clientY, (event.clientY - rect.top) / scale, scale);
            }}
            onPointerMove={(event) => {
               if (event.currentTarget.hasPointerCapture(event.pointerId))
                  preview({ from: index, offset: offset(event.clientY) });
            }}
            onPointerUp={(event) => {
               if (event.currentTarget.hasPointerCapture(event.pointerId)) finish(event.clientY);
            }}
            onLostPointerCapture={() => preview()}
         >
            {arrows}
         </div>
      );
   }
   return (
      <View
         accessible
         accessibilityLabel={label}
         accessibilityRole="adjustable"
         accessibilityValue={{ min: 1, max: total, now: index + 1 }}
         accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
         onAccessibilityAction={({ nativeEvent }) =>
            commit(index, index + (nativeEvent.actionName === 'increment' ? 1 : -1))
         }
         onStartShouldSetResponder={() => true}
         onResponderGrant={({ nativeEvent }) => begin(nativeEvent.pageY, nativeEvent.locationY)}
         onResponderMove={({ nativeEvent }) =>
            preview({ from: index, offset: offset(nativeEvent.pageY) })
         }
         onResponderRelease={({ nativeEvent }) => finish(nativeEvent.pageY)}
         onResponderTerminationRequest={() => false}
         onResponderTerminate={() => preview()}
      >
         {arrows}
      </View>
   );
}

/**
 * Displays personal movie and series rankings. Takes no inputs.
 * @returns The editable favorites screen.
 */
export function Favorites() {
   const s = useSession();
   const c = useColors();
   const [picker, setPicker] = useState<Tier>();
   const [busy, setBusy] = useState(false);
   const [drag, setDrag] = useState<Move & { tier: Tier }>();
   const tiers = useMemo(() => {
      const { movieTier, seriesTier } = s.profileHighlights;
      const active = new Set(
         indexLibrary(s.library).titles.map(({ entry }) => libraryKey(entry.movie))
      );
      return {
         movieTier: movieTier.filter((id) => active.has(id)).slice(0, ranks.movieTier.limit),
         seriesTier: seriesTier.filter((id) => active.has(id)).slice(0, ranks.seriesTier.limit),
      };
   }, [s.library, s.profileHighlights]);

   /**
    * Publishes one saved ranking and keeps the prior order on failure.
    * @param tier Ranking to change.
    * @param ids Selected library keys in display order.
    * @returns A promise that settles after save feedback.
    */
   async function save(tier: Tier, ids: string[]) {
      if (busy) return;
      setBusy(true);
      try {
         await saveTier(tier, ids);
         s.setProfileHighlights({ ...s.profileHighlights, [tier]: ids });
         setPicker(undefined);
      } catch {
         notify('No se pudieron guardar tus favoritos', 'Vuelve a intentarlo.');
      } finally {
         setBusy(false);
      }
   }
   return (
      <Page title="Favoritos" back={s.back} scrollEnabled={!drag}>
         <View style={l.favoritesContent}>
            {(['movieTier', 'seriesTier'] as const).map((tier) => {
               const { catalog, limit } = ranks[tier];
               const ids = tiers[tier];
               const current = drag?.tier === tier ? drag : undefined;
               const destination = current
                  ? current.from + Math.round(current.offset / rowStep)
                  : -1;
               return (
                  <View key={tier} style={l.feedback}>
                     <View style={l.between}>
                        <T kind="section" accessibilityRole="header" style={l.fill}>
                           Top {limit} de {catalog.toLowerCase()}
                        </T>
                        <Button
                           title={ids.length ? 'Editar' : 'Elegir'}
                           label={(ids.length ? 'Editar ' : 'Elegir ') + catalog.toLowerCase()}
                           variant="soft"
                           compact
                           disabled={busy}
                           onPress={() => setPicker(tier)}
                        />
                     </View>
                     {!ids.length && (
                        <Tap
                           style={[l.row, l.choiceRow, { backgroundColor: c.surface }]}
                           onPress={() => setPicker(tier)}
                           disabled={busy}
                        >
                           <Icon name={tier === 'movieTier' ? 'film' : 'series'} color={c.muted} />
                           <T color={c.muted} style={l.fill}>
                              Elige hasta {limit} {catalog.toLowerCase()} de tu biblioteca.
                           </T>
                        </Tap>
                     )}
                     {ids.length > 1 && (
                        <T kind="small" color={c.muted}>
                           Arrastra las flechas para cambiar el orden.
                        </T>
                     )}
                     {ids.map((id, index) => {
                        const { movie } = s.library[id];
                        const active = current?.from === index;
                        let shift = 0;
                        if (current) {
                           if (active) shift = current.offset;
                           else if (index > current.from && index <= destination) shift = -rowStep;
                           else if (index < current.from && index >= destination) shift = rowStep;
                        }
                        return (
                           <View
                              key={id}
                              style={[
                                 l.row,
                                 l.favoriteRow,
                                 {
                                    backgroundColor: active ? c.soft : c.surface,
                                    zIndex: active ? 1 : 0,
                                    transform: [{ translateY: shift }],
                                 },
                              ]}
                           >
                              <T
                                 kind="item"
                                 color={index === 0 ? c.accent : c.muted}
                                 style={l.favoriteNumber}
                              >
                                 {index + 1}
                              </T>
                              <Tap
                                 label={movie.title}
                                 style={[l.fill, l.row]}
                                 onPress={() => s.open({ name: 'Ficha', movie })}
                              >
                                 <Poster movie={movie} {...l.favoriteCover} />
                                 <T kind="label" style={l.fill} numberOfLines={2}>
                                    {movie.title}
                                 </T>
                              </Tap>
                              {ids.length > 1 && (
                                 <Handle
                                    title={movie.title}
                                    index={index}
                                    total={ids.length}
                                    preview={(move) =>
                                       setDrag(move ? { ...move, tier } : undefined)
                                    }
                                    commit={(from, to) => {
                                       if (busy || from === to || to < 0 || to >= ids.length)
                                          return;
                                       const ordered = ids.slice();
                                       ordered.splice(to, 0, ...ordered.splice(from, 1));
                                       void save(tier, ordered);
                                    }}
                                 />
                              )}
                           </View>
                        );
                     })}
                  </View>
               );
            })}
         </View>
         {picker && (
            <Picker
               tier={picker}
               ids={tiers[picker]}
               close={() => setPicker(undefined)}
               busy={busy}
               save={(ids) => void save(picker, ids)}
            />
         )}
      </Page>
   );
}
