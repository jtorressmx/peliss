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
   viewingCount,
} from '@/src/model';
import { RatingSlider } from '@/src/rating-slider';
import { useSession } from '@/src/session';
import { Calendar, Categories, ExitActions, Sheet } from '@/src/sheets';
import { layout as l, useColors } from '@/src/theme';
import { tmdbScore } from '@/src/tmdb';
import { TmdbFeedback } from '@/src/tmdb-feedback';
import { TmdbApproval, useTmdbRating } from '@/src/tmdb-rating';
import { Button, CategoryTags, Chip, Page, T } from '@/src/ui';

const presetCategories = [
   'Familiar',
   'Para volver a ver',
   'Cine mexicano',
   'Cine latinoamericano',
   'Clásicos',
];

type Draft = Omit<Viewing, 'saved' | 'undatedRewatches'> & {
   favorite: boolean;
   totalViews: string;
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
      draft.totalViews !== baseline.totalViews ||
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
      rating: previous ? previous.rating : (entry?.tmdbRating ?? null),
      date: previous ? previous.date : recent(0),
      rewatches: previous?.rewatches ?? [],
      totalViews: String(previous ? viewingCount(previous) : 1),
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
   const [totalViews, setTotalViews] = useState(baseline.totalViews);
   const dateChosen = useRef(false);
   const [categories, setCategories] = useState(baseline.categories);
   const { genres, personal } = viewingCategories(movie, categories);
   const [favorite, setFavorite] = useState(baseline.favorite);
   const [review, setReview] = useState(baseline.review);
   const [sheet, setSheet] = useState<'calendar' | 'categories' | 'delete' | 'exit' | null>(null);
   const [saving, setSaving] = useState(false);
   const [removing, setRemoving] = useState(false);
   const writing = useRef(false);
   const busy = saving || removing || tmdb.busy;
   const draft = { rating, date, rewatches, totalViews, categories, favorite, review };
   const total = Number(totalViews.trim());
   const recordedCount = 1 + rewatches.length;
   const invalidTotal =
      !/^\d+$/.test(totalViews.trim()) || !Number.isSafeInteger(total) || total < recordedCount;
   const undatedRewatches = invalidTotal ? 0 : total - recordedCount;
   const saveLabel = previous ? 'Guardar cambios' : 'Guardar registro';
   const dirty = hasDraftChanges(draft, baseline);
   const firstRewatch = rewatches[0];
   const knownDates = [recent(0), recent(1), null].filter(
      (day) => !day || !firstRewatch || day <= firstRewatch
   );
   const exactDate = date && !knownDates.includes(date) ? dateLabel(date) : undefined;

   /**
    * Sets the date of the initial viewing, including an unknown date.
    * @param value Selected date or null when the date is unknown.
    * @returns Nothing.
    */
   function chooseDate(value: string | null) {
      dateChosen.current = true;
      setDate(value);
   }

   /**
    * Updates the default date for a new viewing until a date is chosen explicitly.
    * @param value Entered lifetime viewing count.
    * @returns Nothing.
    */
   function changeTotal(value: string) {
      setTotalViews(value);
      if (!previous && !dateChosen.current && /^\d+$/.test(value.trim()) && Number(value) > 0)
         setDate(Number(value) === 1 ? baseline.date : null);
   }

   /**
    * Removes one viewing from the draft and keeps the earliest remaining date first.
    * @param target First viewing, undated repeat, or index of a dated repeat.
    * @returns Nothing.
    */
   function removeView(target: 'first' | 'undated' | number) {
      if (busy) return;
      if (target === 'first') {
         if (!firstRewatch && !undatedRewatches) return;
         chooseDate(firstRewatch ?? null);
         if (firstRewatch) setRewatches(rewatches.slice(1));
      } else if (target === 'undated') {
         if (!undatedRewatches) return;
      } else {
         if (!rewatches[target]) return;
         setRewatches(rewatches.filter((_, index) => index !== target));
      }
      if (!invalidTotal) setTotalViews(String(total - 1));
   }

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
      if (writing.current || tmdb.busy || invalidTotal) return;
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
               undatedRewatches: total > recordedCount ? total - recordedCount : undefined,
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
                  disabled={busy || invalidTotal}
                  onPress={() => save(sendOnSave ? score : undefined)}
               />
               {!previous && canSend && (
                  <Button
                     rounded
                     title="Guardar y enviar a TMDB"
                     variant="soft"
                     disabled={busy || invalidTotal}
                     onPress={() => save(score)}
                  />
               )}
            </View>
         }
      >
         <View style={l.recordForm}>
            <View style={l.group}>
               <FilmSummary
                  movie={movie}
                  showGenres
                  action={
                     <FavoriteButton favorite={favorite} onPress={() => setFavorite(!favorite)} />
                  }
               />
               <RatingSlider score={rating} onChange={setRating} />
               {score !== null && tmdb.problem && (
                  <TmdbFeedback
                     problem={tmdb.problem}
                     retry={tmdb.problem !== 'key' ? tmdb.retry : undefined}
                  />
               )}
            </View>
            <View style={l.feedback}>
               <View style={l.between}>
                  <T kind="item" accessibilityRole="header">
                     Total de vistas
                  </T>
                  <TextInput
                     inputMode="numeric"
                     selectTextOnFocus
                     value={totalViews}
                     onChangeText={changeTotal}
                     accessibilityLabel="Total de vistas"
                     style={[
                        l.field,
                        l.compactField,
                        l.estimateInput,
                        { backgroundColor: c.surface, color: c.text },
                     ]}
                  />
               </View>
               {invalidTotal && (
                  <T kind="small" color={c.danger} accessibilityRole="alert">
                     {recordedCount > 1
                        ? `Ingresa al menos ${recordedCount} vistas, sin decimales.`
                        : 'Ingresa al menos una vista, sin decimales.'}
                  </T>
               )}
               {previous && (
                  <View style={l.between}>
                     <T kind="label">
                        {firstRewatch || undatedRewatches ? 'Primera vista' : 'Fecha de la vista'}
                     </T>
                     {(!!firstRewatch || undatedRewatches > 0) && (
                        <Button
                           compact
                           variant="quiet"
                           title="Quitar"
                           label={`Quitar primera vista, ${date ? dateLabel(date) : 'sin fecha'}`}
                           disabled={busy}
                           onPress={() => removeView('first')}
                        />
                     )}
                  </View>
               )}
               <View style={l.wrap}>
                  {knownDates.map((value) => (
                     <Chip
                        key={value ?? 'past'}
                        title={dateLabel(value)}
                        active={value === date}
                        onPress={() => chooseDate(value)}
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
               {(!!firstRewatch || (previous && undatedRewatches > 0)) && (
                  <View style={l.feedback}>
                     <T kind="label">Repeticiones</T>
                     {rewatches.map((day, index) => (
                        <View
                           key={`${day}-${index}`}
                           style={[l.row, l.choiceRow, { backgroundColor: c.surface }]}
                        >
                           <T kind="label" style={l.fill}>
                              {dateLabel(day)}
                           </T>
                           <Button
                              compact
                              variant="quiet"
                              title="Quitar"
                              label={`Quitar repetición ${index + 1}, ${dateLabel(day)}`}
                              disabled={busy}
                              onPress={() => removeView(index)}
                           />
                        </View>
                     ))}
                     {undatedRewatches > 0 && (
                        <View style={[l.row, l.choiceRow, { backgroundColor: c.surface }]}>
                           <T kind="label" style={l.fill}>
                              {undatedRewatches === 1
                                 ? '1 repetición sin fecha'
                                 : `${undatedRewatches.toLocaleString('es-MX')} repeticiones sin fecha`}
                           </T>
                           <Button
                              compact
                              variant="quiet"
                              title="Quitar una"
                              label="Quitar una repetición sin fecha"
                              disabled={busy}
                              onPress={() => removeView('undated')}
                           />
                        </View>
                     )}
                  </View>
               )}
            </View>
            <View style={l.feedback}>
               <View style={l.between}>
                  <T kind="item" accessibilityRole="header">
                     Etiquetas
                  </T>
                  <Button
                     compact
                     variant="quiet"
                     title="Añadir etiqueta"
                     icon="plus"
                     onPress={() => setSheet('categories')}
                  />
               </View>
               <CategoryTags
                  names={personal}
                  compact
                  removeLabel="Quitar etiqueta"
                  onRemove={(name) =>
                     setCategories((items) =>
                        items.filter((item) => normalize(item) !== normalize(name))
                     )
                  }
               />
            </View>
            <View style={l.feedback}>
               <T kind="item" accessibilityRole="header">
                  Reseña personal
               </T>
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
               title={invalidTotal ? '¿Salir sin guardar?' : '¿Guardar los cambios?'}
               close={closeConfirmation}
            >
               <ExitActions
                  save={invalidTotal ? undefined : () => save(sendOnSave ? score : undefined)}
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
                     Se borrarán las visualizaciones, la calificación, la reseña y las etiquetas de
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
                  chooseDate(value);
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
