import { type ReactNode, useRef, useState } from 'react';
import { View } from 'react-native';

import {
   canSaveViewingDates,
   completedSeries,
   type Film,
   isWatching,
   libraryKey,
   type Progress,
   recordProgress,
   sameViewingDates,
   seriesViewings,
} from '@/src/model';
import { RatingSlider } from '@/src/rating-slider';
import { useSession } from '@/src/session';
import { Calendar, ExitActions, Sheet, ViewingDateChoices } from '@/src/sheets';
import { layout as l, useColors } from '@/src/theme';
import { Button, T } from '@/src/ui';

/**
 * Records completed series viewings and confirms unsaved edits before dismissal.
 * @param props Editor options.
 * @param props.movie Series being registered.
 * @param props.summary Header identifying the current series.
 * @param props.previous Saved record, including legacy episode progress.
 * @param props.close Dismisses the editor.
 * @returns A sheet for saving or removing a completed viewing record.
 */
export function ProgressEditor({
   movie,
   summary,
   previous,
   close,
}: {
   movie: Film;
   summary: ReactNode;
   previous?: Progress;
   close: () => void;
}) {
   const s = useSession();
   const c = useColors();
   const completed = completedSeries(previous);
   const [initialDates] = useState(() => (completed ? seriesViewings(previous) : undefined));
   const [dates, setDates] = useState(initialDates);
   const initialRating = previous
      ? previous.rating
      : (s.library[libraryKey(movie)]?.tmdbRating ?? null);
   const [rating, setRating] = useState(initialRating);
   const [showRating, setShowRating] = useState(initialRating !== null);
   const [step, setStep] = useState<'form' | 'calendar' | 'remove' | 'exit'>('form');
   const [busy, setBusy] = useState(false);
   const writing = useRef(false);
   const dirty = rating !== initialRating || !sameViewingDates(initialDates, dates);
   const canSave = canSaveViewingDates(dates);

   /**
    * Dismisses the editor or offers to save pending changes.
    * @returns Nothing.
    */
   function dismiss() {
      if (writing.current) return;
      if (step !== 'form') setStep('form');
      else if (dirty) setStep('exit');
      else close();
   }

   /**
    * Saves a completed viewing or removes the existing record.
    * @returns A promise for the library update.
    */
   async function save() {
      const removing = step === 'remove';
      if (writing.current) return;
      writing.current = true;
      setBusy(true);
      try {
         const watching = isWatching(s.library[libraryKey(movie)]);
         if (removing) {
            if (await s.update(movie, { progress: undefined, watching })) close();
            return;
         }
         if (!canSave) return;
         const last = movie.seasons?.filter(({ episodes }) => episodes > 0).at(-1);
         const season = completed?.season ?? last?.number;
         const episode = completed?.episode ?? last?.episodes;
         const position = season && episode ? { season, episode } : {};
         const progress = recordProgress(
            previous,
            {
               ...position,
               completed: true,
               rating,
               ratingLocalOnly: previous?.ratingLocalOnly,
               saved: Date.now(),
            },
            dates
         );
         if (await s.update(movie, { progress, pending: false, watching: !!completed && watching }))
            close();
      } finally {
         writing.current = false;
         setBusy(false);
      }
   }

   if (step === 'calendar' && dates) {
      return (
         <Calendar
            initial={dates.date}
            maxDate={dates.rewatches[0]}
            close={dismiss}
            apply={(day) => {
               setDates({ ...dates, date: day });
               setStep('form');
            }}
         />
      );
   }

   const title = completed ? 'Editar registro' : 'Registrar serie vista';
   return (
      <Sheet
         title={
            step === 'exit'
               ? '¿Guardar los cambios?'
               : step === 'remove'
                 ? '¿Eliminar registro?'
                 : title
         }
         close={dismiss}
         footer={
            step === 'form' && (
               <Button
                  rounded
                  title={busy ? 'Guardando…' : completed ? 'Guardar cambios' : 'Guardar registro'}
                  disabled={busy || !canSave}
                  onPress={save}
               />
            )
         }
      >
         {step === 'exit' ? (
            <ExitActions
               save={canSave ? save : undefined}
               resume={dismiss}
               busy={busy}
               discard={close}
            />
         ) : step === 'remove' ? (
            <View style={l.group}>
               <T color={c.muted}>Se borrarán las vistas y la calificación de {movie.title}.</T>
               <View style={l.row}>
                  <Button title="Cancelar" variant="quiet" disabled={busy} onPress={dismiss} />
                  <Button title="Eliminar" danger disabled={busy} onPress={save} />
               </View>
            </View>
         ) : (
            <View style={l.group}>
               {summary}
               <ViewingDateChoices
                  value={dates}
                  change={setDates}
                  busy={busy}
                  openCalendar={() => setStep('calendar')}
               />
               {showRating ? (
                  <RatingSlider score={rating} onChange={setRating} />
               ) : (
                  <Button
                     title="Añadir calificación"
                     icon="plus"
                     variant="quiet"
                     onPress={() => setShowRating(true)}
                  />
               )}
               {completed && (
                  <Button
                     title="Eliminar registro"
                     variant="quiet"
                     danger
                     disabled={busy}
                     onPress={() => setStep('remove')}
                  />
               )}
            </View>
         )}
      </Sheet>
   );
}
