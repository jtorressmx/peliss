import { useCallback, useEffect, useRef, useState } from 'react';
import { Keyboard, Platform, TextInput, View } from 'react-native';

import { FavoriteButton, FilmSummary } from '@/src/films';
import {
   canSaveViewingDates,
   type Film,
   normalize,
   sameViewingDates,
   suggestedCategories,
   type Viewing,
   viewingCategories,
   type ViewingDates,
} from '@/src/model';
import { RatingSlider } from '@/src/rating-slider';
import { useSession } from '@/src/session';
import { Calendar, Categories, ExitActions, Sheet, ViewingDateChoices } from '@/src/sheets';
import { layout as l, useColors } from '@/src/theme';
import { tmdbScore } from '@/src/tmdb';
import { TmdbFeedback } from '@/src/tmdb-feedback';
import { TmdbApproval, useTmdbRating } from '@/src/tmdb-rating';
import { Button, CategoryTags, Page, T } from '@/src/ui';

type Draft = Pick<Viewing, 'rating' | 'categories' | 'review'> & {
   dates: ViewingDates | undefined;
   favorite: boolean;
};

const shorterTags = new Map([
   ['volver a ver el proximo ano', 'Repetir en un año'],
   ['para ver en familia', 'Familiar'],
]);
const tagQuestions = [
   { question: '¿La volverías a ver el próximo año?', tag: 'Repetir en un año' },
   { question: '¿La verías en familia?', tag: 'Familiar' },
   { question: '¿Tiene contenido sensible?', tag: 'Contenido sensible' },
] as const;

/**
 * Converts the earlier viewing suggestions to their shorter labels.
 * @param names Personal tags from a saved or in-progress viewing.
 * @returns Tags with unique names and the preferred labels.
 */
function shortenTags(names: readonly string[]) {
   const tags = names.map((name) => shorterTags.get(normalize(name)) ?? name);
   return [...new Map(tags.map((name) => [normalize(name), name])).values()];
}

/**
 * Compares a draft against the last saved values or the initial defaults.
 * @param draft Current form values.
 * @param baseline Values at the last successful save or when the form opened.
 * @returns Whether the form contains an unsaved change.
 */
function hasDraftChanges(draft: Draft, baseline: Draft) {
   return (
      draft.rating !== baseline.rating ||
      !sameViewingDates(baseline.dates, draft.dates) ||
      draft.favorite !== baseline.favorite ||
      draft.review.trim() !== baseline.review.trim() ||
      JSON.stringify([...draft.categories].sort()) !==
         JSON.stringify(shortenTags(baseline.categories).sort())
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
      dates: previous && {
         date: previous.date,
         firstViewing: previous.firstViewing,
         rewatches: previous.rewatches,
      },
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
   const [dates, setDates] = useState(baseline.dates);
   const [draftCategories, setCategories] = useState(baseline.categories);
   const categories = shortenTags(draftCategories);
   const { genres, personal } = viewingCategories(movie, categories);
   const [favorite, setFavorite] = useState(baseline.favorite);
   const [review, setReview] = useState(baseline.review);
   const [sheet, setSheet] = useState<'calendar' | 'categories' | 'delete' | 'exit' | null>(null);
   const [saving, setSaving] = useState(false);
   const [removing, setRemoving] = useState(false);
   const writing = useRef(false);
   const busy = saving || removing || tmdb.busy;
   const draft = { rating, dates, categories, favorite, review };
   const canSave = canSaveViewingDates(dates);
   const saveLabel = previous ? 'Guardar cambios' : 'Guardar registro';
   const dirty = hasDraftChanges(draft, baseline);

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
   }, [dirty, setSheet, tmdb.busy]);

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
      if (writing.current || tmdb.busy || !canSave) return;
      writing.current = true;
      setSaving(true);
      try {
         const saved = await s.update(movie, {
            favorite,
            pending: false,
            viewing: {
               ...dates,
               rating,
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
                  disabled={busy || !canSave}
                  onPress={() => save(sendOnSave ? score : undefined)}
               />
               {!previous && canSend && (
                  <Button
                     rounded
                     title="Guardar y enviar a TMDB"
                     variant="soft"
                     disabled={busy || !canSave}
                     onPress={() => save(score)}
                  />
               )}
            </View>
         }
      >
         <View style={l.recordForm}>
            <View style={l.group}>
               <FilmSummary
                  banner
                  movie={movie}
                  showGenres
                  action={
                     <FavoriteButton
                        overlay
                        favorite={favorite}
                        onPress={() => setFavorite(!favorite)}
                     />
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
            <ViewingDateChoices
               value={dates}
               change={setDates}
               busy={busy}
               openCalendar={() => setSheet('calendar')}
            />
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
                        shortenTags(items).filter((item) => normalize(item) !== normalize(name))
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
            <Sheet centered title="¿Guardar los cambios?" close={closeConfirmation}>
               <ExitActions
                  save={canSave ? () => save(sendOnSave ? score : undefined) : undefined}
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
         {sheet === 'calendar' && dates && (
            <Calendar
               initial={dates.date}
               maxDate={dates.rewatches[0]}
               close={() => setSheet(null)}
               apply={(value) => {
                  setDates({ ...dates, date: value });
                  setSheet(null);
               }}
            />
         )}
         {sheet === 'categories' && (
            <Categories
               questions={tagQuestions}
               initial={personal}
               excluded={genres}
               choices={[
                  ...suggestedCategories,
                  ...Object.values(s.library).flatMap(({ movie, viewing }) =>
                     viewing
                        ? shortenTags(viewingCategories(movie, viewing.categories).personal)
                        : []
                  ),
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
