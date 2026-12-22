import { type ReactNode, useRef, useState } from 'react';
import { Keyboard, TextInput, View } from 'react-native';

import {
   ChoiceRow,
   episodeLabel,
   EpisodePicker,
   type Season,
   useEpisodeNames,
} from '@/src/episode-picker';
import type { Film, Progress } from '@/src/model';
import { RatingSlider } from '@/src/rating-slider';
import { useSession } from '@/src/session';
import { ExitActions, Sheet } from '@/src/sheets';
import { layout as l, useColors } from '@/src/theme';
import { Loading } from '@/src/loading';
import { Button, Segments, T } from '@/src/ui';

type Step = 'form' | 'seasons' | 'remove' | 'exit' | { number: number; from: 'seasons' | 'form' };
const viewingStatuses = ['En curso', 'Completada'] as const;

/**
 * Edits the last watched episode and overall series rating.
 * @param props Editor options.
 * @param props.movie Selected series with available season lengths.
 * @param props.summary Header identifying the current series.
 * @param props.previous Saved progress, if present.
 * @param props.loading Whether season lengths are being fetched.
 * @param props.retry Requests another attempt to load season lengths.
 * @param props.close Dismisses the editor.
 * @returns A progress sheet with save, exit and removal actions.
 */
export function ProgressEditor({
   movie,
   summary,
   previous,
   loading,
   retry,
   close,
}: {
   movie: Film;
   summary: ReactNode;
   previous?: Progress;
   loading: boolean;
   retry?: () => void;
   close: () => void;
}) {
   const s = useSession();
   const c = useColors();
   const initialSeason = previous?.season?.toString() ?? '';
   const initialEpisode = previous?.episode?.toString() ?? '';
   const initialWatches = previous?.watches?.toString() ?? (previous?.completed ? '1' : '');
   const [seasonText, setSeason] = useState(initialSeason);
   const [episodeText, setEpisode] = useState(initialEpisode);
   const [completed, setCompleted] = useState(previous?.completed === true);
   const [watchesText, setWatches] = useState(initialWatches);
   const [rating, setRating] = useState(previous?.rating ?? null);
   const [showRating, setShowRating] = useState(previous?.rating != null);
   const [step, setStep] = useState<Step>('form');
   const [busy, setBusy] = useState(false);
   const writing = useRef(false);
   const seasons = movie.seasons?.filter((item) => item.episodes > 0) ?? [];
   const season = Number(seasonText || seasons[0]?.number);
   const episode = Number(episodeText);
   const selected = seasons.find((item) => item.number === season);
   const picking =
      typeof step === 'object' ? seasons.find((item) => item.number === step.number) : undefined;
   const names = useEpisodeNames(movie.id, picking?.number ?? selected?.number);
   const manual = !movie.seasons?.length && !loading;
   const validPosition =
      season > 0 && episode > 0 && (manual || (!!selected && episode <= selected.episodes));
   const watches = watchesText.trim() ? Number(watchesText) : completed ? 1 : 0;
   const validWatches =
      /^\d*$/.test(watchesText.trim()) &&
      Number.isSafeInteger(watches) &&
      (!completed || watches > 0);
   const valid = validWatches && (completed || validPosition);
   const removing = step === 'remove';
   const exiting = step === 'exit';
   const dirty =
      rating !== (previous?.rating ?? null) ||
      completed !== (previous?.completed === true) ||
      watchesText !== initialWatches ||
      seasonText !== initialSeason ||
      episodeText !== initialEpisode;

   /**
    * Handles dismissal without losing an edited draft. Takes no inputs.
    * @returns Nothing.
    */
   function dismiss() {
      if (writing.current) return;
      Keyboard.dismiss();
      if (removing || exiting) setStep('form');
      else if (dirty) setStep('exit');
      else close();
   }

   /**
    * Applies a complete selection to the draft.
    * @param number Season number.
    * @param chapter Last watched episode number.
    * @returns Nothing.
    */
   function choose(number: number, chapter: number) {
      setSeason(String(number));
      setEpisode(String(chapter));
      setStep('form');
   }

   /**
    * Changes whether the current viewing is complete.
    * @param status Requested viewing status.
    * @returns Nothing.
    */
   function changeStatus(status: (typeof viewingStatuses)[number]) {
      if (status === 'Completada' && watchesText.trim() === '0') setWatches('');
      setCompleted(status === 'Completada');
   }

   /**
    * Saves or removes the current progress. Takes no inputs.
    * @returns A promise for the library update.
    */
   async function save() {
      if (writing.current || (!removing && !valid)) return;
      writing.current = true;
      setBusy(true);
      try {
         const fields = {
            rating,
            saved: Date.now(),
            ratingLocalOnly: previous?.ratingLocalOnly,
            watches,
         };
         let progress: Progress | undefined;
         if (!removing) {
            if (completed) {
               const last = previous?.completed ? undefined : seasons.at(-1);
               const lastSeason = previous?.completed ? previous.season : last?.number;
               const lastEpisode = previous?.completed ? previous.episode : last?.episodes;
               progress =
                  lastSeason && lastEpisode
                     ? { ...fields, completed: true, season: lastSeason, episode: lastEpisode }
                     : { ...fields, completed: true };
            } else {
               progress = { ...fields, season, episode };
            }
         }
         if (await s.update(movie, { progress, pending: false })) close();
      } finally {
         writing.current = false;
         setBusy(false);
      }
   }

   const headings = {
      exit: valid ? '¿Guardar los cambios?' : '¿Salir sin guardar?',
      remove: '¿Eliminar registro?',
      seasons: 'Temporadas',
      form: previous ? 'Actualizar avance' : 'Registrar avance',
   };
   const current = typeof step === 'object' && !picking ? 'form' : step;
   const returnTo =
      typeof current === 'object' ? current.from : current === 'seasons' ? 'form' : undefined;
   return (
      <Sheet
         title={typeof current === 'object' ? `Temporada ${current.number}` : headings[current]}
         back={returnTo && (() => setStep(returnTo))}
         close={dismiss}
         footer={
            current === 'form' && (
               <Button
                  rounded
                  title={busy ? 'Guardando…' : 'Guardar avance'}
                  disabled={busy || !valid}
                  onPress={save}
               />
            )
         }
      >
         {exiting ? (
            <ExitActions
               save={valid ? save : undefined}
               resume={dismiss}
               busy={busy}
               discard={close}
            />
         ) : step === 'seasons' ? (
            <View style={l.feedback}>
               {seasons.map((item) => (
                  <ChoiceRow
                     key={item.number}
                     title={`Temporada ${item.number}`}
                     note={episodeLabel(item.episodes)}
                     selected={item.number === season}
                     onPress={() => setStep({ number: item.number, from: 'seasons' })}
                  />
               ))}
            </View>
         ) : picking ? (
            <EpisodePicker
               key={picking.number}
               season={picking}
               names={names}
               current={picking.number === season && validPosition ? episode : undefined}
               choose={(chapter) => choose(picking.number, chapter)}
            />
         ) : removing ? (
            <View style={l.group}>
               <T color={c.muted}>
                  Se borrarán el avance, las veces vistas y la calificación de {movie.title}.
               </T>
               <View style={l.row}>
                  <Button
                     title="Cancelar"
                     variant="quiet"
                     disabled={busy}
                     onPress={() => setStep('form')}
                  />
                  <Button title="Eliminar" danger disabled={busy} onPress={save} />
               </View>
            </View>
         ) : (
            <View style={l.group}>
               {summary}
               <View style={[l.recordRule, { backgroundColor: c.line }]} />
               <View style={l.feedback}>
                  <T kind="item" accessibilityRole="header">
                     Estado
                  </T>
                  <Segments
                     options={viewingStatuses}
                     value={completed ? 'Completada' : 'En curso'}
                     onChange={changeStatus}
                  />
               </View>
               {!completed && (
                  <View style={l.feedback}>
                     <T kind="item" accessibilityRole="header">
                        Último capítulo visto
                     </T>
                     {loading ? (
                        <Loading label="Cargando temporadas" preview="controls" rows={2} />
                     ) : seasons.length ? (
                        <ProgressChoices
                           seasons={seasons}
                           selected={selected}
                           episode={validPosition ? episode : undefined}
                           name={names?.get(episode)}
                           open={setStep}
                           choose={choose}
                        />
                     ) : manual ? (
                        <View style={l.feedback}>
                           <T color={c.muted}>
                              No pudimos consultar las temporadas. Puedes indicar tu avance
                              manualmente.
                           </T>
                           <View style={[l.row, l.libraryRow]}>
                              <ProgressNumber
                                 label="Temporada"
                                 value={seasonText}
                                 change={setSeason}
                              />
                              <ProgressNumber
                                 label="Capítulo"
                                 value={episodeText}
                                 change={setEpisode}
                              />
                           </View>
                           {retry && (
                              <Button
                                 title="Volver a cargar temporadas"
                                 variant="quiet"
                                 onPress={retry}
                              />
                           )}
                        </View>
                     ) : (
                        <T color={c.muted}>Todavía no hay capítulos disponibles.</T>
                     )}
                  </View>
               )}
               <View style={l.feedback}>
                  <View style={[l.row, l.choiceRow, { backgroundColor: c.bg }]}>
                     <T kind="label" style={l.fill}>
                        Veces que la terminaste
                     </T>
                     <TextInput
                        accessibilityLabel="Veces que la terminaste"
                        inputMode="numeric"
                        selectTextOnFocus
                        value={watchesText}
                        onChangeText={setWatches}
                        placeholder={completed ? '1' : '0'}
                        placeholderTextColor={c.muted}
                        style={[
                           l.field,
                           l.compactField,
                           l.estimateInput,
                           { color: c.text, backgroundColor: c.surface },
                        ]}
                     />
                  </View>
                  {!validWatches && (
                     <T kind="small" color={c.danger} accessibilityRole="alert">
                        {completed
                           ? 'Ingresa al menos una vez, sin decimales.'
                           : 'Ingresa una cantidad válida, sin decimales.'}
                     </T>
                  )}
               </View>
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
               {previous && (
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

/**
 * Offers chapter choices and shortcuts for available seasons.
 * @param props Selection options.
 * @param props.seasons Seasons in broadcast order with available episodes.
 * @param props.selected Current season, if available.
 * @param props.episode Last watched episode in the draft.
 * @param props.name Display name of that episode.
 * @param props.open Receives the requested picker step.
 * @param props.choose Receives the chosen season and episode numbers.
 * @returns The current selection and available shortcuts.
 */
function ProgressChoices({
   seasons,
   selected,
   episode,
   name,
   open,
   choose,
}: {
   seasons: Season[];
   selected?: Season;
   episode?: number;
   name?: string;
   open: (step: Step) => void;
   choose: (season: number, episode: number) => void;
}) {
   const c = useColors();
   const last = seasons.at(-1);
   if (!last) return null;
   const season = selected?.number;
   const caughtUp = season === last.number && episode === last.episodes;
   const nextSeason = seasons.find((item) => season !== undefined && item.number > season);
   const next =
      episode && selected && episode < selected.episodes
         ? { season: selected.number, episode: episode + 1 }
         : episode && nextSeason
           ? { season: nextSeason.number, episode: 1 }
           : undefined;
   return (
      <View style={l.feedback}>
         {(seasons.length > 1 || !selected) && (
            <ChoiceRow
               title={selected ? `Temporada ${season}` : 'Elegir temporada'}
               note={selected && episodeLabel(selected.episodes)}
               onPress={() => open('seasons')}
            />
         )}
         {selected && (
            <ChoiceRow
               title={episode ? `Capítulo ${episode} de ${selected.episodes}` : 'Elegir capítulo'}
               note={
                  episode
                     ? name
                     : seasons.length === 1
                       ? episodeLabel(selected.episodes)
                       : undefined
               }
               onPress={() => open({ number: selected.number, from: 'form' })}
            />
         )}
         {caughtUp ? (
            <T kind="label" color={c.accent} accessibilityLiveRegion="polite">
               Estás al día
            </T>
         ) : (
            <View style={l.wrap}>
               {next && (next.season !== last.number || next.episode !== last.episodes) && (
                  <Button
                     title="Siguiente capítulo"
                     compact
                     variant="soft"
                     onPress={() => choose(next.season, next.episode)}
                  />
               )}
               <Button
                  title={`Estoy al día · T${last.number} C${last.episodes}`}
                  label={`Estoy al día, temporada ${last.number}, capítulo ${last.episodes}`}
                  compact
                  variant="soft"
                  onPress={() => choose(last.number, last.episodes)}
               />
            </View>
         )}
      </View>
   );
}

/**
 * Collects a season or chapter number when the catalog is unavailable.
 * @param props Input options.
 * @param props.label Number to enter.
 * @param props.value Current input.
 * @param props.change Receives the digits of the new input.
 * @returns A labeled numeric field and any validation feedback.
 */
function ProgressNumber({
   label,
   value,
   change,
}: {
   label: 'Temporada' | 'Capítulo';
   value: string;
   change: (text: string) => void;
}) {
   const c = useColors();
   return (
      <View style={[l.fill, l.feedback]}>
         <T kind="label">{label}</T>
         <TextInput
            accessibilityLabel={label}
            inputMode="numeric"
            selectTextOnFocus
            value={value}
            onChangeText={(text) => change(text.replace(/\D/g, ''))}
            maxLength={label === 'Temporada' ? 4 : 5}
            style={[l.field, { color: c.text, backgroundColor: c.bg }]}
         />
         {!!value && Number(value) === 0 && (
            <T kind="small" color={c.danger} accessibilityRole="alert">
               Ingresa un número mayor que cero.
            </T>
         )}
      </View>
   );
}
