import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';

import { titleCount } from '@/src/collection';
import { FilmSummary, Poster } from '@/src/films';
import { type Film, libraryKey, normalize, roles, type Saga, sagaPart } from '@/src/model';
import { useSession } from '@/src/session';
import { Sheet } from '@/src/sheets';
import { ink, layout as l, shade, useColors } from '@/src/theme';
import { TitlePicker } from '@/src/title-picker';
import { Button, Chip, Icon, Page, ShelfHeading, T, Tap } from '@/src/ui';

type Part = Saga['items'][number];

/**
 * Lists personal sagas and starts new groups.
 * @param props Navigation options.
 * @param props.movie Optional title to include.
 * @param props.groups Filtered groups when embedded in the library.
 * @returns The group browser.
 */
export function Sagas({ movie, groups }: { movie?: Film; groups?: Saga[] }) {
   const s = useSession();
   const c = useColors();
   const [filter, setFilter] = useState('');
   const visible = groups ?? s.sagas;
   const categories = [...new Set(visible.map((group) => group.category).filter(Boolean))];
   const canFilter =
      categories.length > 1 ||
      (categories.length === 1 && visible.some((group) => !group.category));
   const active = canFilter && categories.includes(filter) ? filter : '';
   /**
    * Starts a personal draft. Takes no inputs.
    * @returns Nothing.
    */
   function create() {
      s.open({
         name: 'Saga',
         editing: true,
         saga: {
            id: String(Date.now()),
            name: movie?.title ?? '',
            category: '',
            items: movie ? [sagaPart(movie)] : [],
         },
      });
   }
   const createAction = (
      <Button
         compact={!!groups}
         variant={groups ? 'soft' : 'primary'}
         rounded
         icon="plus"
         title="Crear saga"
         onPress={create}
      />
   );
   const content = (
      <View style={l.group}>
         {groups && <ShelfHeading title="Sagas" action={createAction} />}
         {movie && <FilmSummary movie={movie} />}
         {!groups && createAction}
         {canFilter && (
            <View style={l.wrap}>
               {categories.map((category) => (
                  <Chip
                     compact
                     key={category}
                     title={category}
                     active={active === category}
                     onPress={() => setFilter(active === category ? '' : category)}
                  />
               ))}
            </View>
         )}
         {!s.sagas.length && (
            <T color={c.muted}>Reúne películas y series en el orden en que quieres verlas.</T>
         )}
         {!visible.length && !!s.sagas.length && (
            <T color={c.muted}>No hay sagas que coincidan con estos filtros.</T>
         )}
         {visible
            .filter((group) => !active || group.category === active)
            .map((group) => {
               const photos = group.items
                  .filter((item) => item.movie.poster || item.movie.backdrop)
                  .slice(0, 4);
               const watched = group.items.filter(({ movie }) => {
                  const entry = s.library[libraryKey(movie)];
                  return entry?.viewing || entry?.progress?.completed;
               }).length;
               const add =
                  movie &&
                  !group.items.some((item) => libraryKey(item.movie) === libraryKey(movie));
               return (
                  <Tap
                     key={group.id}
                     style={l.filmStatus}
                     onPress={() =>
                        s.open({
                           name: 'Saga',
                           editing: !!add,
                           saga:
                              movie && add
                                 ? { ...group, items: [...group.items, sagaPart(movie)] }
                                 : group,
                        })
                     }
                  >
                     <View style={[l.sagaCover, { backgroundColor: c.artwork }]}>
                        {photos.map(({ movie: photo }) => (
                           <View key={libraryKey(photo)} style={l.fill}>
                              <Poster movie={photo} hero={photos.length === 1} fill />
                           </View>
                        ))}
                        <LinearGradient
                           colors={shade.cover}
                           style={[StyleSheet.absoluteFill, l.sagaCaption]}
                        >
                           <T numberOfLines={2} kind="section" color={ink.white}>
                              {group.name}
                           </T>
                           <T numberOfLines={1} kind="small" color={ink.white}>
                              {[
                                 group.category,
                                 titleCount(group.items.length),
                                 watched ? watched + ' de ' + group.items.length + ' vistos' : '',
                              ]
                                 .filter(Boolean)
                                 .join(' · ')}
                           </T>
                        </LinearGradient>
                     </View>
                     {movie && (
                        <T kind="label" color={c.accent}>
                           {add ? 'Añadir a esta saga' : 'Ver saga'}
                        </T>
                     )}
                  </Tap>
               );
            })}
      </View>
   );
   return groups ? (
      content
   ) : (
      <Page title="Sagas" back={s.back}>
         {content}
      </Page>
   );
}

/**
 * Edits the position and classification of an installment.
 * @param props Editor options.
 * @param props.items Ordered installments.
 * @param props.index Selected position.
 * @param props.update Receives the revised order.
 * @param props.close Dismisses the editor.
 * @returns Installment controls.
 */
function PartEditor({
   items,
   index,
   update,
   close,
}: {
   items: Part[];
   index: number;
   update: (items: Part[]) => void;
   close: () => void;
}) {
   const c = useColors();
   const [item, setItem] = useState(items[index]);
   const [position, setPosition] = useState(index);
   const rest = items.filter((_, i) => i !== index);
   return (
      <Sheet
         title="Editar título"
         close={close}
         footer={
            <Button
               rounded
               title="Aplicar"
               onPress={() => {
                  rest.splice(position, 0, item);
                  update(rest);
               }}
            />
         }
      >
         <View style={l.group}>
            <FilmSummary movie={item.movie} />
            <T kind="label">
               Posición {position + 1} de {items.length}
            </T>
            <View style={l.row}>
               <Button
                  variant="soft"
                  title="Subir"
                  disabled={!position}
                  onPress={() => setPosition(position - 1)}
               />
               <Button
                  variant="soft"
                  title="Bajar"
                  disabled={position === rest.length}
                  onPress={() => setPosition(position + 1)}
               />
            </View>
            <T kind="label">Relación con la saga</T>

            <View style={l.feedback}>
               {roles.map((role) => (
                  <Tap
                     key={role}
                     selected={item.role === role}
                     style={[
                        l.row,
                        l.choiceRow,
                        { backgroundColor: item.role === role ? c.soft : c.bg },
                     ]}
                     onPress={() => setItem({ ...item, role })}
                  >
                     <T kind="label" color={item.role === role ? c.accent : c.text} style={l.fill}>
                        {role}
                     </T>
                     {item.role === role && <Icon name="check" color={c.accent} />}
                  </Tap>
               ))}
            </View>
            <Tap
               checked={item.unofficial}
               style={[l.row, l.choiceRow, { backgroundColor: item.unofficial ? c.soft : c.bg }]}
               onPress={() => setItem({ ...item, unofficial: !item.unofficial })}
            >
               <View style={l.fill}>
                  <T kind="label">No oficial</T>
                  <T kind="small" color={c.muted}>
                     Complementa la historia fuera de la saga oficial.
                  </T>
               </View>
               {item.unofficial && <Icon name="check" color={c.accent} />}
            </Tap>
            <Button danger variant="quiet" title="Quitar de la saga" onPress={() => update(rest)} />
         </View>
      </Sheet>
   );
}

/**
 * Displays an ordered saga or edits its draft.
 * @param props Route parameters.
 * @param props.initial Selected saga or draft.
 * @param props.editing Whether to start in edit mode.
 * @returns A saga screen.
 */
export function SagaPage({ initial, editing }: { initial: Saga; editing?: boolean }) {
   const s = useSession();
   const c = useColors();
   const saved = s.sagas.find((group) => group.id === initial.id);
   const [draft, setDraft] = useState(editing ? initial : undefined);
   const [panel, setPanel] = useState<number | 'add' | 'delete' | 'discard'>();
   const [busy, setBusy] = useState(false);
   const group = draft ?? saved;
   const duplicate = s.sagas.some(
      (other) => other.id !== initial.id && normalize(other.name) === normalize(group?.name ?? '')
   );
   useEffect(
      () =>
         s.registerBackGuard(() => {
            if (busy) return true;
            if (!draft) return false;
            setPanel('discard');
            return true;
         }),
      [s, draft, busy]
   );
   if (!group)
      return (
         <Page title="Saga" back={s.back}>
            <T>Esta saga se eliminó.</T>
         </Page>
      );
   /**
    * Commits the open draft or removes its saved group.
    * @param remove Whether to delete the saga.
    * @returns A promise for the update.
    */
   async function save(remove = false) {
      if (!draft || busy) return;
      setBusy(true);
      const success = await s.changeSaga(
         { ...draft, name: draft.name.trim(), category: draft.category.trim() },
         remove
      );
      setBusy(false);
      if (success) s.back();
   }
   return (
      <Page
         title={draft ? 'Editar saga' : group.name}
         back={() => {
            if (!busy) {
               if (draft) setPanel('discard');
               else s.back();
            }
         }}
         footer={
            draft ? (
               <>
                  <Button
                     variant="soft"
                     title="Añadir título"
                     disabled={busy}
                     onPress={() => setPanel('add')}
                  />
                  <Button
                     title="Guardar"
                     disabled={busy || !group.name.trim() || duplicate || !group.items.length}
                     onPress={() => save()}
                  />
               </>
            ) : (
               <Button rounded title="Editar saga" onPress={() => setDraft(group)} />
            )
         }
      >
         <View style={l.group}>
            {draft ? (
               <View style={l.feedback}>
                  <T kind="label">Nombre de la saga</T>
                  <TextInput
                     accessibilityLabel="Nombre de la saga"
                     style={[l.field, { color: c.text, backgroundColor: c.surface }]}
                     value={group.name}
                     placeholder="Ej. Breaking Bad"
                     placeholderTextColor={c.muted}
                     onChangeText={(name) => setDraft({ ...group, name })}
                  />
                  {duplicate && <T color={c.danger}>Ya tienes una saga con ese nombre.</T>}
                  <T kind="label">Categoría</T>
                  <TextInput
                     accessibilityLabel="Categoría"
                     style={[l.field, { color: c.text, backgroundColor: c.surface }]}
                     value={group.category}
                     placeholder="Ej. Drama criminal"
                     placeholderTextColor={c.muted}
                     onChangeText={(category) => setDraft({ ...group, category })}
                  />
               </View>
            ) : (
               !!group.category && <T color={c.muted}>{group.category}</T>
            )}
            <ShelfHeading title="Orden de visualización" />
            {!group.items.length && <T color={c.muted}>Añade el primer título de la saga.</T>}
            {group.items.map(({ movie, role, unofficial }, i) => {
               const entry = s.library[libraryKey(movie)];
               return (
                  <Tap
                     key={libraryKey(movie)}
                     style={l.feedback}
                     onPress={() => (draft ? setPanel(i) : s.open({ name: 'Ficha', movie }))}
                  >
                     <T kind="label" color={c.muted}>
                        {[
                           i + 1,
                           role,
                           unofficial ? 'No oficial' : '',
                           entry?.viewing || entry?.progress?.completed ? 'Vista' : '',
                        ]
                           .filter(Boolean)
                           .join(' · ')}
                     </T>
                     <FilmSummary
                        movie={movie}
                        action={
                           draft ? (
                              <T kind="label" color={c.accent}>
                                 Editar
                              </T>
                           ) : undefined
                        }
                     />
                  </Tap>
               );
            })}
            {draft && saved && (
               <Button
                  danger
                  variant="quiet"
                  title="Eliminar saga"
                  onPress={() => setPanel('delete')}
               />
            )}
         </View>
         {panel === 'add' && (
            <TitlePicker
               exclude={new Set(group.items.map((item) => libraryKey(item.movie)))}
               summary={(movie) => <FilmSummary movie={movie} />}
               choose={(movie) => {
                  setDraft({ ...group, items: [...group.items, sagaPart(movie)] });
                  setPanel(undefined);
               }}
               close={() => setPanel(undefined)}
            />
         )}
         {typeof panel === 'number' && (
            <PartEditor
               items={group.items}
               index={panel}
               update={(items) => {
                  setDraft({ ...group, items });
                  setPanel(undefined);
               }}
               close={() => setPanel(undefined)}
            />
         )}
         {(panel === 'delete' || panel === 'discard') && (
            <Sheet
               title={panel === 'delete' ? '¿Eliminar saga?' : '¿Descartar cambios?'}
               close={() => setPanel(undefined)}
               footer={
                  <Button
                     danger
                     disabled={busy}
                     title={panel === 'delete' ? 'Eliminar saga' : 'Descartar'}
                     onPress={() => (panel === 'delete' ? save(true) : s.back())}
                  />
               }
            >
               <T>
                  {panel === 'delete'
                     ? 'Los registros de tu biblioteca se conservarán.'
                     : 'Se perderán los cambios sin guardar.'}
               </T>
            </Sheet>
         )}
      </Page>
   );
}
