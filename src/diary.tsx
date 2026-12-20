import { LinearGradient } from 'expo-linear-gradient';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Keyboard, Platform, StyleSheet, TextInput, View } from 'react-native';

import { FavoriteButton, Poster } from '@/src/films';
import { dateLabel, type Film, normalize, recent, type Viewing } from '@/src/model';
import { RatingSlider } from '@/src/rating-slider';
import { useSession } from '@/src/session';
import { Calendar, Categories, Sheet } from '@/src/sheets';
import { ink, layout as l, shade, useColors } from '@/src/theme';
import { tmdbScore } from '@/src/tmdb';
import { TmdbFeedback } from '@/src/tmdb-feedback';
import { TmdbApproval, useTmdbRating } from '@/src/tmdb-rating';
import { Button, CategoryTags, Chip, Page, Round, T, Tap } from '@/src/ui';

const presetCategories = [
   'Familiar',
   'Para volver a ver',
   'Cine mexicano',
   'Cine latinoamericano',
   'Clásicos',
];

type Draft = Omit<Viewing, 'saved'> & { favorite: boolean };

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
      draft.favorite !== baseline.favorite ||
      draft.review.trim() !== baseline.review.trim() ||
      JSON.stringify([...draft.categories].sort()) !==
         JSON.stringify([...baseline.categories].sort())
   );
}

/**
 * Identifies the movie being recorded with its artwork.
 * @param props Cover options.
 * @param props.movie Movie being recorded.
 * @param props.favorite Whether the movie is marked as a favorite in the form.
 * @param props.onToggleFavorite Action to toggle the mark.
 * @returns The movie cover.
 */
function DiaryCover({
   movie,
   favorite,
   onToggleFavorite,
}: {
   movie: Film;
   favorite: boolean;
   onToggleFavorite: () => void;
}) {
   const c = useColors();
   return (
      <View
         style={{
            minHeight: 172,
            justifyContent: 'flex-end',
            borderRadius: l.panel.borderRadius,
            overflow: 'hidden',
            backgroundColor: c.artwork,
            paddingTop: l.circle.height + l.row.gap,
         }}
      >
         <Poster movie={movie} hero />
         <LinearGradient colors={shade.detail} style={StyleSheet.absoluteFill} />
         <View style={{ position: 'absolute', top: l.row.gap, right: l.row.gap }}>
            <FavoriteButton favorite={favorite} onPress={onToggleFavorite} overlay />
         </View>
         <View style={[l.row, { padding: 14, alignItems: 'flex-end' }]}>
            {!!movie.poster && <Poster movie={movie} width={46} height={66} />}
            <View style={[l.fill, { gap: 2 }]}>
               <T kind="section" color={ink.white}>
                  {movie.title}
               </T>
               <T kind="small" color={ink.warm}>
                  {[movie.year, movie.genre].filter(Boolean).join(' · ')}
               </T>
            </View>
         </View>
      </View>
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
      categories: previous?.categories ?? (movie.genre !== 'Cine' ? [movie.genre] : []),
      favorite: entry?.favorite ?? false,
      review: previous?.review ?? '',
   }));
   const [rating, setRating] = useState(initialRating ?? baseline.rating);
   const tmdb = useTmdbRating(s.autoRatings || previous?.ratingLocalOnly ? null : movie.id);
   const score = tmdbScore(rating);
   const canSend =
      !s.autoRatings &&
      !previous?.ratingLocalOnly &&
      s.connected &&
      score !== null &&
      tmdb.remote !== undefined &&
      tmdb.remote !== score;
   const [reviewFocused, setReviewFocused] = useState(false);
   const [date, setDate] = useState(baseline.date);
   const [rewatches, setRewatches] = useState(baseline.rewatches);
   const [categories, setCategories] = useState(baseline.categories);
   const [favorite, setFavorite] = useState(baseline.favorite);
   const [review, setReview] = useState(baseline.review);
   const [sheet, setSheet] = useState<'calendar' | 'categories' | 'delete' | 'exit' | null>(null);
   const [saving, setSaving] = useState(false);
   const [removing, setRemoving] = useState(false);
   const writing = useRef(false);
   const busy = saving || removing || tmdb.busy;
   const draft = { rating, date, rewatches, categories, favorite, review };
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
      if (writing.current || tmdb.busy) return;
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
               categories,
               review: review.trim(),
               saved: previous?.saved ?? Date.now(),
               ratingLocalOnly: previous?.ratingLocalOnly,
            },
         });
         if (!saved) return;
         setBaseline(draft);
         if (publishScore === undefined) s.back();
         else await tmdb.submit({ score: publishScore, onSent: s.back });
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
         endInput={!sheet && reviewFocused}
         title={previous ? 'Editar registro' : 'Registrar película'}
         back={() => {
            if (!guardBack()) s.back();
         }}
         footer={
            <View style={[l.row, l.fill]}>
               <Button
                  title={saving ? 'Guardando…' : 'Guardar registro'}
                  disabled={busy}
                  onPress={() => save()}
               />
               {canSend && (
                  <Button
                     title={tmdb.busy ? 'Enviando…' : 'Guardar y enviar a TMDB'}
                     variant="soft"
                     disabled={busy}
                     onPress={() => save(score)}
                  />
               )}
            </View>
         }
      >
         <View style={{ marginTop: 17, marginBottom: 24, gap: 16 }}>
            <DiaryCover
               movie={movie}
               favorite={favorite}
               onToggleFavorite={() => setFavorite((value) => !value)}
            />
            <View style={{ gap: 4 }}>
               <RatingSlider score={rating} onChange={setRating} />
               {score !== null && tmdb.problem && (
                  <TmdbFeedback
                     problem={tmdb.problem}
                     retry={tmdb.problem !== 'key' ? tmdb.retry : undefined}
                  />
               )}
            </View>
         </View>
         <T kind="section">
            {firstRewatch ? '¿Cuándo la viste por primera vez?' : '¿Cuándo la viste?'}
         </T>
         <View style={[l.wrap, { marginTop: 12 }]}>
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
            <View style={[l.feedback, { marginTop: l.group.gap }]}>
               <T kind="item">Repeticiones</T>
               <CategoryTags
                  names={rewatches.map(dateLabel)}
                  removeLabel="Quitar repetición,"
                  onRemove={(_, index) =>
                     setRewatches((days) => days.filter((_, i) => i !== index))
                  }
               />
            </View>
         )}
         <View style={[l.between, { marginTop: 18, marginBottom: 4 }]}>
            <T kind="item">Categorías</T>
            <Round name="plus" label="Añadir categorías" onPress={() => setSheet('categories')} />
         </View>
         <CategoryTags
            names={categories}
            onRemove={(name) =>
               setCategories((items) => items.filter((item) => normalize(item) !== normalize(name)))
            }
         />
         <T kind="item" style={{ marginTop: 16, marginBottom: 10 }}>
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
            style={[l.field, { minHeight: 106, backgroundColor: c.surface, color: c.text }]}
         />
         {previous && (
            <Tap
               onPress={() => setSheet('delete')}
               disabled={busy}
               style={{
                  minHeight: 44,
                  marginTop: 14,
                  justifyContent: 'center',
                  alignSelf: 'flex-start',
               }}
            >
               <T kind="small" color={c.muted}>
                  Eliminar registro
               </T>
            </Tap>
         )}
         {sheet === 'exit' && (
            <Sheet title="¿Guardar los cambios?" close={closeConfirmation}>
               <View style={l.feedback}>
                  <Button
                     title={saving ? 'Guardando…' : 'Guardar y salir'}
                     disabled={busy}
                     onPress={() => save()}
                  />
                  <View style={[l.wrap, l.between]}>
                     <Button
                        title="Seguir editando"
                        variant="quiet"
                        disabled={busy}
                        onPress={closeConfirmation}
                     />
                     <Button
                        title="Salir sin guardar"
                        variant="quiet"
                        danger
                        disabled={busy}
                        onPress={() => {
                           if (!writing.current) s.back();
                        }}
                     />
                  </View>
               </View>
            </Sheet>
         )}
         {sheet === 'delete' && (
            <Sheet title="¿Eliminar el registro?" close={closeConfirmation}>
               <View style={{ gap: 14, paddingVertical: 8 }}>
                  <T color={c.muted}>
                     Se borrarán todas las fechas, la calificación, la reseña y las categorías de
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
               initial={categories}
               choices={[
                  movie.genre,
                  ...presetCategories,
                  ...Object.values(s.library).flatMap((e) => e.viewing?.categories ?? []),
               ]}
               close={() => setSheet(null)}
               apply={(values) => {
                  setCategories(values);
                  setSheet(null);
               }}
            />
         )}
         <TmdbApproval rating={tmdb} />
      </Page>
   );
}
