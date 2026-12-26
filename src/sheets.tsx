import { type ReactNode, useState } from 'react';
import {
   KeyboardAvoidingView,
   Modal,
   Platform,
   Pressable,
   ScrollView,
   TextInput,
   View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AndroidPreview, androidPreviewEnabled } from '@/src/android-preview';
import { OrderedArtwork } from '@/src/artwork-order';
import {
   compareTags,
   dateLabel,
   dayKey,
   firstViewingStatus,
   normalize,
   recent,
   type ViewingDates,
} from '@/src/model';
import { useSession } from '@/src/session';
import { ink, layout as l, previewWidth, useColors } from '@/src/theme';
import { Button, CategoryTags, Chip, FilterScroll, Round, T, Tap } from '@/src/ui';

/**
 * Displays a dismissible dialog named after its heading.
 * @param props Sheet properties.
 * @param props.title Heading.
 * @param props.close Dismiss action.
 * @param props.back Optional action to return to the previous sheet step.
 * @param props.controls Optional fixed controls for an expanded results sheet.
 * @param props.children Scrollable controls.
 * @param props.scrollKey Identifies the results that should start at the top.
 * @param props.selfScrolling Whether the content manages its own scrolling.
 * @param props.compact Whether the panel opens at the standard reduced height.
 * @param props.centered Whether to center the panel instead of anchoring it to the bottom.
 * @param props.footer Optional actions pinned below the scroll area.
 * @returns A modal sheet.
 */
export function Sheet({
   title,
   close,
   back,
   controls,
   children,
   scrollKey,
   selfScrolling,
   compact,
   centered,
   footer,
}: {
   title: string;
   close: () => void;
   back?: () => void;
   controls?: ReactNode;
   children: ReactNode;
   scrollKey?: string;
   selfScrolling?: boolean;
   compact?: boolean;
   centered?: boolean;
   footer?: ReactNode;
}) {
   const c = useColors();
   const safe = useSafeAreaInsets();
   const { motionEnabled } = useSession();
   const sheet = (
      <KeyboardAvoidingView
         behavior="padding"
         style={[
            l.fill,
            centered && l.pad,
            {
               justifyContent: centered ? 'center' : 'flex-end',
               backgroundColor: c.sheetScrim,
               paddingTop: safe.top + l.feedback.gap,
               paddingBottom: centered ? safe.bottom + l.feedback.gap : undefined,
            },
         ]}
      >
         <Pressable accessibilityLabel="Cerrar" style={l.sheetBackdrop} onPress={close} />
         <View
            style={[
               l.pad,
               compact ? l.compactSheet : !!controls && l.fill,
               Platform.OS === 'web' && {
                  alignSelf: 'center',
                  width: '100%',
                  maxWidth: previewWidth,
               },
               {
                  maxHeight: '100%',
                  backgroundColor: c.surface,
                  borderTopLeftRadius: 28,
                  borderTopRightRadius: 28,
                  paddingBottom: safe.bottom + 16,
               },
               centered && [l.centeredSheet, { paddingVertical: l.group.gap }],
            ]}
         >
            {!centered && (
               <View
                  style={{
                     alignSelf: 'center',
                     backgroundColor: c.line,
                     width: 40,
                     height: 4,
                     borderRadius: 3,
                     marginVertical: 9,
                  }}
               />
            )}
            <View style={[l.between, { marginBottom: 10 }]}>
               {back && <Round name="back" label="Volver al paso anterior" onPress={back} />}
               <T kind="sheet" accessibilityRole="header" style={l.fill}>
                  {title}
               </T>
               <Round name="close" label="Cerrar" onPress={close} />
            </View>
            {controls}
            {selfScrolling ? (
               children
            ) : (
               <ScrollView
                  style={compact ? l.fill : centered ? l.centeredSheetScroll : undefined}
                  key={scrollKey ?? title}
                  keyboardShouldPersistTaps="handled"
                  showsVerticalScrollIndicator={false}
               >
                  {children}
               </ScrollView>
            )}
            {footer && <View style={{ paddingTop: l.group.gap }}>{footer}</View>}
         </View>
      </KeyboardAvoidingView>
   );

   return (
      <Modal
         accessibilityLabel={title}
         transparent
         animationType={motionEnabled ? 'fade' : 'none'}
         statusBarTranslucent
         navigationBarTranslucent
         onRequestClose={back ?? close}
      >
         <OrderedArtwork>
            {androidPreviewEnabled ? <AndroidPreview overlay>{sheet}</AndroidPreview> : sheet}
         </OrderedArtwork>
      </Modal>
   );
}

/**
 * Offers the available ways to leave a changed journal draft.
 * @param props Exit options.
 * @param props.save Commits the draft when it is valid.
 * @param props.resume Returns to the editor.
 * @param props.discard Exits without saving.
 * @param props.busy Whether a write is in progress.
 * @returns Save, resume and discard actions.
 */
export function ExitActions({
   save,
   resume,
   discard,
   busy,
}: {
   save?: () => void;
   resume: () => void;
   discard: () => void;
   busy: boolean;
}) {
   return (
      <View style={l.feedback}>
         {save && (
            <Button
               rounded
               title={busy ? 'Guardando…' : 'Guardar y salir'}
               disabled={busy}
               onPress={save}
            />
         )}
         <Button
            title="Seguir editando"
            variant={save ? 'soft' : 'primary'}
            rounded
            disabled={busy}
            onPress={resume}
         />
         <Button
            title="Salir sin guardar"
            variant="quiet"
            danger
            disabled={busy}
            onPress={discard}
         />
      </View>
   );
}

/**
 * Records the type and date of the earliest viewing and removes individual repeat dates.
 * @param props Date selection options.
 * @param props.value Draft viewings, if a viewing type has been selected.
 * @param props.change Receives the updated viewing type and draft dates.
 * @param props.busy Whether a save is in progress.
 * @param props.openCalendar Opens the exact date picker.
 * @returns Viewing type and date choices followed by the history.
 */
export function ViewingDateChoices({
   value,
   change,
   busy,
   openCalendar,
}: {
   value: ViewingDates | undefined;
   change: (dates: ViewingDates) => void;
   busy: boolean;
   openCalendar: () => void;
}) {
   const c = useColors();
   const { date = null, rewatches = [] } = value ?? {};
   const firstViewing = value && firstViewingStatus(value);
   const maxDate = rewatches[0];
   const today = new Date();
   const monthEnd = new Date(today.getFullYear(), today.getMonth(), 0);
   const lastMonth = new Date(
      monthEnd.getFullYear(),
      monthEnd.getMonth(),
      Math.min(today.getDate(), monthEnd.getDate())
   );
   const choices = [
      { day: dayKey(today), label: 'Hoy' },
      { day: recent(1), label: 'Ayer' },
      ...(firstViewing !== true
         ? []
         : [
              { day: recent(7), label: 'La semana pasada' },
              { day: dayKey(lastMonth), label: 'El mes pasado' },
              { day: null, label: 'Hace mucho' },
           ]),
   ].filter(({ day }) => !day || !maxDate || day <= maxDate);
   const exactDate = date && !choices.some(({ day }) => day === date) ? dateLabel(date) : undefined;
   const history =
      value && (date || firstViewing !== false || rewatches.length) ? [date, ...rewatches] : [];

   /**
    * Changes the kind of the earliest viewing while preserving any known date.
    * @param first Whether the viewing was the first time.
    * @returns Nothing.
    */
   function chooseType(first: boolean) {
      change({
         date: value ? date : first ? dayKey(today) : null,
         firstViewing: first,
         rewatches,
      });
   }

   return (
      <View style={l.feedback}>
         <T kind="label">{rewatches.length ? 'Tipo de la vista más antigua' : 'Tipo de vista'}</T>
         <View style={l.wrap}>
            <Chip
               title="Primera vez"
               active={firstViewing === true}
               disabled={busy}
               onPress={() => chooseType(true)}
               compact="tight"
            />
            <Chip
               title="Repetición"
               active={firstViewing === false}
               disabled={busy}
               onPress={() => chooseType(false)}
               compact="tight"
            />
         </View>
         {value && (
            <>
               <T kind="label">
                  {firstViewing === true
                     ? 'Fecha de la primera vista'
                     : firstViewing === false
                       ? 'Fecha de la repetición'
                       : 'Fecha de la vista'}
               </T>
               <View style={l.row}>
                  <FilterScroll>
                     <View style={[l.libraryFilters, l.dateChoices]}>
                        {choices.map(({ day, label }) => (
                           <Chip
                              key={label}
                              title={label}
                              active={date === day}
                              disabled={busy}
                              onPress={() => change({ date: day, firstViewing, rewatches })}
                              compact="tight"
                           />
                        ))}
                     </View>
                  </FilterScroll>
                  <Tap
                     label={exactDate ? `Cambiar fecha, ${exactDate}` : 'Elegir fecha exacta'}
                     disabled={busy}
                     onPress={openCalendar}
                     style={[l.row, l.filterLink]}
                  >
                     <T kind="label" color={c.accent}>
                        Fecha
                     </T>
                  </Tap>
               </View>
               {firstViewing === false && date === null && (
                  <T kind="small" color={c.muted}>
                     Elige una fecha para la repetición.
                  </T>
               )}
            </>
         )}
         {history.length > 0 && (
            <View style={l.viewingTimeline}>
               {history.map((day, index) => {
                  const repeat = index + Number(firstViewing === false);
                  const label = repeat
                     ? `Repetición ${repeat}`
                     : firstViewing === true
                       ? 'Primera vez'
                       : undefined;
                  const dayLabel =
                     day === null && firstViewing === false ? 'Fecha pendiente' : dateLabel(day);
                  return (
                     <View key={`${day}-${index}`} style={l.historyEvent}>
                        <View style={l.historyRail} aria-hidden>
                           <View
                              style={[
                                 l.historyDot,
                                 { backgroundColor: index === 0 ? c.accent : c.faint },
                              ]}
                           />
                           {index < history.length - 1 && (
                              <View style={[l.historyLine, { backgroundColor: c.line }]} />
                           )}
                        </View>
                        <View
                           style={[l.row, l.fill, index < history.length - 1 && l.historySpacing]}
                        >
                           <View style={l.fill}>
                              <T kind="item">{dayLabel}</T>
                              {label && (
                                 <T kind="small" color={c.muted}>
                                    {label}
                                 </T>
                              )}
                           </View>
                           {rewatches.length > 0 && (
                              <Button
                                 compact
                                 variant="quiet"
                                 title="Quitar"
                                 label={`Quitar ${label?.toLowerCase() ?? 'vista'}, ${dayLabel}`}
                                 disabled={busy}
                                 onPress={() =>
                                    change(
                                       index === 0
                                          ? {
                                               date: rewatches[0],
                                               firstViewing: false,
                                               rewatches: rewatches.slice(1),
                                            }
                                          : {
                                               date,
                                               firstViewing,
                                               rewatches: rewatches.filter(
                                                  (_, i) => i !== index - 1
                                               ),
                                            }
                                    )
                                 }
                              />
                           )}
                        </View>
                     </View>
                  );
               })}
            </View>
         )}
      </View>
   );
}

/**
 * Confirms a past or current date selected in the displayed month.
 * @param props Calendar options.
 * @param props.initial Previously selected date.
 * @param props.minDate Earliest allowed day, if known.
 * @param props.maxDate Latest allowed day, defaulting to today.
 * @param props.title Optional sheet heading.
 * @param props.confirmTitle Optional confirmation label.
 * @param props.busy Whether the selected date is being saved.
 * @param props.close Dismiss without saving.
 * @param props.apply Receives the selected date.
 * @returns A calendar sheet.
 */
export function Calendar({
   initial,
   minDate,
   maxDate,
   title = 'Fecha exacta',
   confirmTitle = 'Usar esta fecha',
   busy,
   close,
   apply,
}: {
   initial: string | null;
   minDate?: string | null;
   maxDate?: string;
   title?: string;
   confirmTitle?: string;
   busy?: boolean;
   close: () => void;
   apply: (date: string) => void;
}) {
   const c = useColors();
   const today = dayKey();
   const last = maxDate && maxDate < today ? maxDate : today;
   const firstMonth = minDate?.slice(0, 7) ?? '1000-01';
   const lastMonth = last.slice(0, 7);
   const [date, setDate] = useState(initial && initial <= last ? initial : last);
   const [month, setMonth] = useState(new Date(date.slice(0, 7) + '-01T12:00:00'));
   const [jump, setJump] = useState(false);
   const [yearInput, setYearInput] = useState('');
   const start = (month.getDay() + 6) % 7;
   const year = month.getFullYear();
   const index = month.getMonth();
   const count = new Date(year, index + 1, 0).getDate();
   const label = month.toLocaleDateString('es-MX', { month: 'long', year: 'numeric' });
   const monthKey = dayKey(month).slice(0, 7);
   const selectedDay = date.startsWith(monthKey) && (!minDate || date >= minDate) && date <= last;
   const jumpYear = Number(yearInput);
   const validYear =
      jumpYear >= Number(firstMonth.slice(0, 4)) && jumpYear <= Number(last.slice(0, 4));
   return (
      <Sheet
         title={title}
         back={jump ? () => setJump(false) : undefined}
         close={close}
         footer={
            !jump && (
               <Button
                  rounded
                  title={busy ? 'Guardando…' : confirmTitle}
                  icon="check"
                  disabled={busy || !selectedDay}
                  onPress={() => apply(date)}
               />
            )
         }
      >
         <View style={l.row}>
            <Tap
               label={jump ? 'Volver al calendario' : 'Cambiar mes y año'}
               style={[l.fill, { paddingVertical: 12 }]}
               onPress={() => {
                  setYearInput(String(year));
                  setJump(!jump);
               }}
            >
               <T kind="item" color={c.accent}>
                  {jump ? 'Volver al calendario' : label[0].toUpperCase() + label.slice(1)}
               </T>
            </Tap>
            {!jump && (
               <>
                  <Round
                     name="back"
                     label="Mes anterior"
                     disabled={monthKey <= firstMonth}
                     onPress={() => setMonth(new Date(year, index - 1, 1))}
                  />
                  <Round
                     name="next"
                     label="Mes siguiente"
                     disabled={monthKey >= lastMonth}
                     onPress={() => setMonth(new Date(year, index + 1, 1))}
                  />
               </>
            )}
         </View>
         {jump ? (
            <View style={{ gap: 12, marginBottom: 16 }}>
               <TextInput
                  accessibilityLabel="Año"
                  placeholder="Año"
                  placeholderTextColor={c.muted}
                  value={yearInput}
                  onChangeText={(value) => setYearInput(value.replace(/\D/g, ''))}
                  maxLength={4}
                  keyboardType="number-pad"
                  style={[l.field, { backgroundColor: c.bg, color: c.text }]}
               />
               <View style={l.wrap}>
                  {Array.from({ length: 12 }, (_, index) => {
                     const candidate = new Date(validYear ? jumpYear : year, index, 1);
                     const key = dayKey(candidate).slice(0, 7);
                     const name = candidate.toLocaleDateString('es-MX', { month: 'short' });
                     const selected = validYear && jumpYear === year && index === month.getMonth();
                     return (
                        <Tap
                           key={index}
                           disabled={!validYear || key < firstMonth || key > lastMonth}
                           selected={selected}
                           style={[l.chip, { backgroundColor: selected ? c.soft : c.bg }]}
                           onPress={() => {
                              setMonth(candidate);
                              setJump(false);
                           }}
                        >
                           <T kind="small" color={selected ? c.accent : c.text}>
                              {name}
                           </T>
                        </Tap>
                     );
                  })}
               </View>
            </View>
         ) : (
            <View style={l.calendarGrid}>
               {Array.from('LMXJVSD').map((letter) => (
                  <View key={letter} style={[l.center, { width: '14.285%', height: 32 }]}>
                     <T kind="small" color={c.muted}>
                        {letter}
                     </T>
                  </View>
               ))}
               {Array.from({ length: start + count }, (_, i) => {
                  const number = i + 1 - start;
                  const key = dayKey(new Date(year, index, number));
                  return (
                     <View key={i} style={[l.center, { width: '14.285%', height: 46 }]}>
                        {number > 0 &&
                           (key > last || (minDate && key < minDate) ? (
                              <T kind="label" color={c.faint}>
                                 {number}
                              </T>
                           ) : (
                              <Tap
                                 label={new Date(year, index, number).toLocaleDateString('es-MX', {
                                    dateStyle: 'full',
                                 })}
                                 selected={key === date}
                                 onPress={() => setDate(key)}
                                 style={[
                                    l.center,
                                    {
                                       backgroundColor:
                                          key === date
                                             ? c.primary
                                             : key === today
                                               ? c.soft
                                               : undefined,
                                       width: 38,
                                       height: 38,
                                       borderRadius: 19,
                                    },
                                 ]}
                              >
                                 <T
                                    kind="label"
                                    color={
                                       key === date
                                          ? ink.white
                                          : key === today
                                            ? c.accent
                                            : undefined
                                    }
                                 >
                                    {number}
                                 </T>
                              </Tap>
                           ))}
                     </View>
                  );
               })}
            </View>
         )}
      </Sheet>
   );
}

/**
 * Edits the categories attached to a viewing.
 * @param props Category options.
 * @param props.choices Known category names.
 * @param props.initial Active categories.
 * @param props.excluded Catalog genres already shown on the form.
 * @param props.questions Optional prompts that toggle short personal tags.
 * @param props.questions[].question Prompt displayed beside the selection control.
 * @param props.questions[].tag Tag selected when the answer is affirmative.
 * @param props.close Dismiss without saving.
 * @param props.apply Receives the selected names.
 * @returns A category picker.
 */
export function Categories({
   choices,
   initial,
   excluded = [],
   questions = [],
   apply,
   close,
}: {
   choices: string[];
   initial: string[];
   excluded?: string[];
   questions?: readonly { question: string; tag: string }[];
   apply: (values: string[]) => void;
   close: () => void;
}) {
   const c = useColors();
   const [options, setOptions] = useState(() =>
      [
         ...new Map(
            [...choices, ...questions.map(({ tag }) => tag), ...initial].map((item) => [
               normalize(item),
               item,
            ])
         ).values(),
      ].sort(compareTags)
   );
   const [selected, setSelected] = useState(() => [...new Set(initial.map(normalize))]);
   const [name, setName] = useState('');
   const query = normalize(name);
   const excludedKeys = new Set(excluded.map(normalize));
   const questionKeys = new Set(questions.map(({ tag }) => normalize(tag)));
   const catalogMatch = excludedKeys.has(query);
   const selectedNames = options.filter((item) => selected.includes(normalize(item)));
   const suggestions = options.filter((item) => {
      const key = normalize(item);
      return (
         !excludedKeys.has(key) &&
         !selected.includes(key) &&
         key.includes(query) &&
         (!!query || !questionKeys.has(key))
      );
   });
   const exact = options.find((item) => normalize(item) === query);

   /**
    * Adds a category and clears the search.
    * @param item Existing or new category name.
    * @returns Nothing.
    */
   function add(item: string) {
      const label = item.trim();
      const key = normalize(label);
      if (!key || excludedKeys.has(key)) return;
      if (!options.some((option) => normalize(option) === key)) {
         setOptions((items) => [...items, label].sort(compareTags));
      }
      setSelected((items) => (items.includes(key) ? items : [...items, key]));
      setName('');
   }

   /**
    * Changes the selection of a tag from a question or a selected chip.
    * @param item Existing tag label.
    * @returns Nothing.
    */
   function remove(item: string) {
      setSelected((items) => items.filter((key) => key !== normalize(item)));
   }

   return (
      <Sheet
         title="Etiquetas"
         close={close}
         footer={<Button rounded title="Listo" onPress={() => apply(selectedNames)} />}
      >
         <View style={{ gap: 14, paddingTop: 8 }}>
            <TextInput
               style={[l.field, { backgroundColor: c.bg, color: c.text }]}
               placeholderTextColor={c.muted}
               placeholder="Buscar o crear una etiqueta"
               accessibilityLabel="Buscar o crear una etiqueta"
               value={name}
               onChangeText={setName}
               onSubmitEditing={() => add(exact ?? name)}
            />
            {!!selectedNames.length && (
               <View style={{ gap: 8 }}>
                  <T kind="label">Seleccionadas</T>
                  <CategoryTags
                     names={selectedNames}
                     removeLabel="Quitar etiqueta"
                     onRemove={remove}
                  />
               </View>
            )}
            {suggestions.length > 0 && (
               <View style={{ gap: 8 }}>
                  <T kind="label">Sugerencias</T>
                  <View style={l.wrap}>
                     {suggestions.map((item) => (
                        <Chip
                           key={item}
                           title={item}
                           active={false}
                           onSurface
                           onPress={() => add(item)}
                        />
                     ))}
                  </View>
               </View>
            )}
            {!query &&
               questions
                  .filter(({ tag }) => !excludedKeys.has(normalize(tag)))
                  .map(({ question, tag }) => {
                     const active = selected.includes(normalize(tag));
                     return (
                        <View key={tag} style={l.row}>
                           <T kind="label" style={l.fill}>
                              {question}
                           </T>
                           <Chip
                              title="Sí"
                              label={question + ' Sí'}
                              compact
                              onSurface
                              active={active}
                              onPress={() => (active ? remove(tag) : add(tag))}
                           />
                        </View>
                     );
                  })}
            {catalogMatch && (
               <T kind="small" color={c.muted} accessibilityLiveRegion="polite">
                  Este género ya aparece en la película.
               </T>
            )}
            {query && !exact && !catalogMatch ? (
               <Button title={`Crear «${name.trim()}»`} variant="soft" onPress={() => add(name)} />
            ) : null}
         </View>
      </Sheet>
   );
}
