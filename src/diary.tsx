import { useCallback, useEffect, useRef, useState } from 'react';
import { Keyboard, Platform, TextInput, View } from 'react-native';

import { FavoriteButton, FilmSummary } from '@/src/films';
import {
   dateLabel,
   type Film,
   normalize,
   recent,
   type Viewing,
   viewingCategories,
} from '@/src/model';
import { RatingSlider } from '@/src/rating-slider';
import { useSession } from '@/src/session';
import { Calendar, Categories, ExitActions, Sheet } from '@/src/sheets';
import { layout as l, useColors } from '@/src/theme';
import { tmdbScore } from '@/src/tmdb';
import { TmdbFeedback } from '@/src/tmdb-feedback';
import { TmdbApproval, useTmdbRating } from '@/src/tmdb-rating';
import { Button, CategoryTags, Chip, Icon, Page, Round, T, Tap } from '@/src/ui';

const presetCategories = [
   'Familiar',
   'Para volver a ver',
   'Cine mexicano',
   'Cine latinoamericano',
   'Clásicos',
];

type Draft = Omit<Viewing, 'saved' | 'undatedRewatches'> & {
   favorite: boolean;
   undatedRewatches: string;
};

/**
 * Compares a draft against the last saved values or the initial defaults.
 * @param draft Current form values.
 * @param baseline Values at the last successful save or when the form opened.
 * @returns Whether the form contains an unsaved change.
 */
function hasDraftChanges(draft: Draft, baseline: Draft) {
   return (
      draft.rating !== baseline.rating ||
      draft.date !== baseline.date ||
      draft.rewatches.length !== baseline.rewatches.length ||
      draft.undatedRewatches !== baseline.undatedRewatches ||
      draft.favorite !== baseline.favorite ||
      draft.review.trim() !== baseline.review.trim() ||
      JSON.stringify([...draft.categories].sort()) !==
         JSON.stringify([...baseline.categories].sort())
   );
}

/**
 * Collects or edits a viewing and its rating.
 * @param props Editor options.
 * @param props.movie Movie being logged.
 * @param props.initialRating Optional score copied from TMDB.
 * @returns A viewing form.
 */
export function Diary({ movie, initialRating }: { movie: Film; initialRating?: number }) {
   const s = useSession();
   const { registerBackGuard } = s;
   const c = useColors();
   const entry = s.library[movie.id];
   const previous = entry?.viewing;
   const [baseline, setBaseline] = useState<Draft>(() => ({
      rating: previous?.rating ?? null,
      date: previous ? previous.date : recent(0),
      rewatches: previous?.rewatches ?? [],
      undatedRewatches: previous?.undatedRewatches ? String(previous.undatedRewatches) : '',
      categories: previous?.categories ?? [],
      favorite: entry?.favorite ?? false,
      review: previous?.review ?? '',
   }));
   const [rating, setRating] = useState(initialRating ?? baseline.rating);
   const [originalScore] = useState(() => tmdbScore(baseline.rating));
   const tmdb = useTmdbRating(s.autoRatings || previous?.ratingLocalOnly ? null : movie.id);
   const score = tmdbScore(rating);
   const editedScore = previous !== undefined && score !== originalScore;
   const canSend =
      !s.autoRatings &&
      !previous?.ratingLocalOnly &&
      s.tmdbSync === 'active' &&
      s.connected &&
      score !== null &&
      (editedScore || tmdb.remote !== undefined) &&
      tmdb.remote !== score;
   const sendOnSave = previous !== undefined && canSend;
   const [reviewFocused, setReviewFocused] = useState(false);
   const [date, setDate] = useState(baseline.date);
   const [rewatches, setRewatches] = useState(baseline.rewatches);
   const [undatedRewatches, setUndatedRewatches] = useState(baseline.undatedRewatches);
   const [categories, setCategories] = useState(baseline.categories);
   const { genres, personal } = viewingCategories(movie, categories);
   const [favorite, setFavorite] = useState(baseline.favorite);
   const [review, setReview] = useState(baseline.review);
   const [sheet, setSheet] = useState<'calendar' | 'categories' | 'delete' | 'exit' | null>(null);
   const [saving, setSaving] = useState(false);
   const [removing, setRemoving] = useState(false);
   const writing = useRef(false);
   const busy = saving || removing || tmdb.busy;
   const draft = { rating, date, rewatches, undatedRewatches, categories, favorite, review };
   const estimate = Number(undatedRewatches.trim());
   const invalidEstimate =
      !/^\d*$/.test(undatedRewatches.trim()) || !Number.isSafeInteger(estimate);
   const saveLabel = previous ? 'Guardar cambios' : 'Guardar registro';
   const dirty = hasDraftChanges(draft, baseline);
   const firstRewatch = rewatches[0];
   const knownDates = [recent(0), recent(1), null].filter(
      (day) => !day || !firstRewatch || day <= firstRewatch
   );
   const exactDate = date && !knownDates.includes(date) ? dateLabel(date) : undefined;

   /**
    * Intercepts a back request while the form is dirty or busy. Takes no inputs.
    * @returns Whether the editor handled the request.
    */
   const guardBack = useCallback(() => {
      if (writing.current || tmdb.busy) return true;
      if (!dirty) return false;
      Keyboard.dismiss();
      setSheet('exit');
      return true;
   }, [dirty, tmdb.busy]);

   useEffect(() => registerBackGuard(guardBack), [registerBackGuard, guardBack]);
   useEffect(() => {
      if (Platform.OS !== 'web' || !dirty) return;
      /**
       * Requests the browser's confirmation when leaving the document.
       * @param event Pending document unload.
       * @returns Nothing.
       */
      function preventUnload(event: BeforeUnloadEvent) {
         event.preventDefault();
         event.returnValue = true;
      }
      window.addEventListener('beforeunload', preventUnload);
      return () => window.removeEventListener('beforeunload', preventUnload);
   }, [dirty]);

   /**
    * Persists the completed viewing and optionally submits the rating.
    * @param publishScore Optional TMDB rating to send after saving.
    * @returns A promise for the save operation.
    */
   async function save(publishScore?: number) {
      if (writing.current || tmdb.busy || invalidEstimate) return;
      writing.current = true;
      setSaving(true);
      try {
         const saved = await s.update(movie, {
            favorite,
            pending: false,
            viewing: {
               rating,
               date,
               rewatches,
               undatedRewatches: estimate || undefined,
               categories,
               review: review.trim(),
               saved: previous?.saved ?? Date.now(),
               ratingLocalOnly: previous?.ratingLocalOnly,
            },
         });
         if (!saved) return;
         setBaseline(draft);
         if (publishScore === undefined) {
            s.back();
         } else {
            setSheet(null);
            await tmdb.submit({ score: publishScore, onSent: s.back });
         }
      } finally {
         writing.current = false;
         setSaving(false);
      }
   }
   /**
    * Removes the saved record and returns to the film. Takes no inputs.
    * @returns A promise for the removal.
    */
   async function remove() {
      if (writing.current || tmdb.busy) return;
      writing.current = true;
      setRemoving(true);
      try {
         if (await s.update(movie, { viewing: undefined })) s.back();
      } finally {
         writing.current = false;
         setRemoving(false);
      }
   }

   /**
    * Closes a confirmation when no write is in progress. Takes no inputs.
    * @returns Nothing.
    */
   function closeConfirmation() {
      if (!writing.current) setSheet(null);
   }

   return (
      <Page
         inlineBack
         endInput={!sheet && reviewFocused}
         title={previous ? 'Editar registro' : 'Registrar película'}
         back={() => {
            if (!guardBack()) s.back();
         }}
         footer={
            <View style={[l.row, l.fill]}>
               <Button
                  rounded
                  title={tmdb.busy ? 'Enviando a TMDB…' : saving ? 'Guardando…' : saveLabel}
                  disabled={busy || invalidEstimate}
                  onPress={() => save(sendOnSave ? score : undefined)}
               />
               {!previous && canSend && (
                  <Button
                     rounded
                     title="Guardar y enviar a TMDB"
                     variant="soft"
                     disabled={busy || invalidEstimate}
                     onPress={() => save(score)}
                  />
               )}
            </View>
         }
      >
         <View style={l.recordForm}>
            <View style={[l.recordCard, { backgroundColor: c.surface }]}>
               <FilmSummary
                  movie={movie}
                  action={
                     <FavoriteButton favorite={favorite} onPress={() => setFavorite(!favorite)} />
                  }
               />
               <View style={[l.recordRule, { backgroundColor: c.line }]} />
               <RatingSlider score={rating} onChange={setRating} />
               {score !== null && tmdb.problem && (
                  <TmdbFeedback
                     problem={tmdb.problem}
                     retry={tmdb.problem !== 'key' ? tmdb.retry : undefined}
                  />
               )}
            </View>
            <View style={l.feedback}>
               <T kind="item" accessibilityRole="header">
                  {firstRewatch ? '¿Cuándo la viste por primera vez?' : '¿Cuándo la viste?'}
               </T>
               <View style={l.wrap}>
                  {knownDates.map((value) => (
                     <Chip
                        key={value ?? 'past'}
                        title={dateLabel(value)}
                        active={value === date}
                        onPress={() => setDate(value)}
                        compact
                     />
                  ))}
                  <Chip
                     title={exactDate ?? 'Fecha'}
                     label={exactDate ? `Cambiar fecha, ${exactDate}` : 'Elegir fecha exacta'}
                     active={!!exactDate}
                     onPress={() => setSheet('calendar')}
                     icon="calendar"
                     compact
                  />
               </View>
               {firstRewatch && (
                  <View style={l.feedback}>
                     <T kind="label">Repeticiones</T>
                     <CategoryTags
                        names={rewatches.map(dateLabel)}
                        removeLabel="Quitar repetición,"
                        onRemove={(_, index) =>
                           setRewatches((days) => days.filter((_, i) => i !== index))
                        }
                     />
                  </View>
               )}
               <RewatchEstimate
                  value={undatedRewatches}
                  invalid={invalidEstimate}
                  change={setUndatedRewatches}
               />
            </View>
            <View style={l.feedback}>
               <View style={l.between}>
                  <T kind="item" accessibilityRole="header">
                     Categorías
                  </T>
                  <Button
                     compact
                     variant="soft"
                     title="Añadir"
                     label="Añadir categorías"
                     icon="plus"
                     onPress={() => setSheet('categories')}
                  />
               </View>
               <CategoryTags
                  names={personal}
                  neutral={genres}
                  compact
                  onRemove={(name) =>
                     setCategories((items) =>
                        items.filter((item) => normalize(item) !== normalize(name))
                     )
                  }
               />
            </View>
            <View style={l.feedback}>
               <T kind="item">Reseña personal</T>
               <TextInput
                  multiline
                  textAlignVertical="top"
                  onFocus={() => setReviewFocused(true)}
                  onBlur={() => setReviewFocused(false)}
                  value={review}
                  onChangeText={setReview}
                  placeholder="¿Qué te dejó la película?"
                  accessibilityLabel="Reseña personal"
                  placeholderTextColor={c.muted}
                  style={[l.field, l.recordReview, { backgroundColor: c.surface, color: c.text }]}
               />
            </View>
            {previous && (
               <Button
                  variant="quiet"
                  danger
                  title="Eliminar registro"
                  disabled={busy}
                  onPress={() => setSheet('delete')}
               />
            )}
         </View>
         {sheet === 'exit' && (
            <Sheet
               title={invalidEstimate ? '¿Salir sin guardar?' : '¿Guardar los cambios?'}
               close={closeConfirmation}
            >
               <ExitActions
                  save={invalidEstimate ? undefined : () => save(sendOnSave ? score : undefined)}
                  busy={busy}
                  resume={closeConfirmation}
                  discard={s.back}
               />
            </Sheet>
         )}
         {sheet === 'delete' && (
            <Sheet title="¿Eliminar el registro?" close={closeConfirmation}>
               <View style={l.group}>
                  <T color={c.muted}>
                     Se borrarán las visualizaciones, la calificación, la reseña y las categorías de
                     esta película.
                  </T>
                  <View style={l.row}>
                     <Button
                        title="Cancelar"
                        variant="quiet"
                        disabled={busy}
                        onPress={closeConfirmation}
                     />
                     <Button
                        title={removing ? 'Eliminando…' : 'Eliminar'}
                        danger
                        disabled={busy}
                        onPress={remove}
                     />
                  </View>
               </View>
            </Sheet>
         )}
         {sheet === 'calendar' && (
            <Calendar
               initial={date}
               maxDate={firstRewatch}
               close={() => setSheet(null)}
               apply={(value) => {
                  setDate(value);
                  setSheet(null);
               }}
            />
         )}
         {sheet === 'categories' && (
            <Categories
               initial={personal}
               excluded={genres}
               choices={[
                  ...presetCategories,
                  ...Object.values(s.library).flatMap((e) => e.viewing?.categories ?? []),
               ]}
               close={() => setSheet(null)}
               apply={(values) => {
                  setCategories([
                     ...categories.filter((name) => !personal.includes(name)),
                     ...values,
                  ]);
                  setSheet(null);
               }}
            />
         )}
         <TmdbApproval rating={tmdb} />
      </Page>
   );
}

/**
 * Edits the estimated number of earlier viewings without a known date.
 * @param props Estimate options.
 * @param props.value Current number as entered.
 * @param props.invalid Whether the estimate needs correction.
 * @param props.change Receives the entered estimate or an empty string when removed.
 * @returns An add action or the editable viewing count.
 */
function RewatchEstimate({
   value,
   invalid,
   change,
}: {
   value: string;
   invalid: boolean;
   change: (text: string) => void;
}) {
   const c = useColors();
   const [visible, setVisible] = useState(!!value);
   if (!visible) {
      return (
         <Tap style={[l.row, l.recordLink]} onPress={() => setVisible(true)}>
            <Icon name="plus" color={c.accent} />
            <T kind="label" color={c.accent}>
               Añadir vistas sin fecha
            </T>
         </Tap>
      );
   }
   return (
      <View style={[l.estimateCard, { backgroundColor: c.surface }]}>
         <View style={l.row}>
            <View style={[l.fill, l.filmStatus]}>
               <T kind="label">Vistas sin fecha</T>
               <T kind="small" color={c.muted}>
                  Veces anteriores, aprox.
               </T>
            </View>
            <TextInput
               inputMode="numeric"
               value={value}
               onChangeText={change}
               placeholder="0"
               accessibilityLabel="Vistas sin fecha"
               placeholderTextColor={c.muted}
               style={[
                  l.field,
                  l.compactField,
                  l.estimateInput,
                  { backgroundColor: c.bg, color: c.text },
               ]}
            />
            <Round
               name="close"
               label="Quitar vistas sin fecha"
               onPress={() => {
                  change('');
                  setVisible(false);
               }}
            />
         </View>
         {invalid && (
            <T kind="small" color={c.danger} accessibilityRole="alert">
               Ingresa una cantidad válida, sin decimales.
            </T>
         )}
      </View>
   );
}
