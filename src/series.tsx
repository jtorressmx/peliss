import { useRef, useState } from 'react';
import { TextInput, View } from 'react-native';

import { ChoiceRow, episodeLabel, EpisodePicker, useEpisodeNames } from '@/src/episode-picker';
import type { Film, Progress } from '@/src/model';
import { RatingSlider } from '@/src/rating-slider';
import { useSession } from '@/src/session';
import { Sheet } from '@/src/sheets';
import { layout as l, useColors } from '@/src/theme';
import { TmdbLoading } from '@/src/tmdb-feedback';
import { Button, T, Tap } from '@/src/ui';

type Step = 'form' | 'seasons' | 'remove' | { number: number; from: 'seasons' | 'form' };

/**
 * Edits the last watched episode and overall series rating.
 * @param props Editor options.
 * @param props.movie Selected series with available season lengths.
 * @param props.previous Saved progress, if present.
 * @param props.loading Whether season lengths are being fetched.
 * @param props.retry Requests another attempt to load season lengths.
 * @param props.close Dismisses the editor.
 * @returns A progress sheet with an optional removal confirmation.
 */
export function ProgressEditor({
   movie,
   previous,
   loading,
   retry,
   close,
}: {
   movie: Film;
   previous?: Progress;
   loading: boolean;
   retry?: () => void;
   close: () => void;
}) {
   const s = useSession();
   const c = useColors();
   const [seasonText, setSeason] = useState(previous ? String(previous.season) : '');
   const [episodeText, setEpisode] = useState(previous ? String(previous.episode) : '');
   const [rating, setRating] = useState(previous?.rating ?? null);
   const [step, setStep] = useState<Step>('form');
   const [busy, setBusy] = useState(false);
   const writing = useRef(false);
   const seasons = movie.seasons?.filter((item) => item.episodes > 0) ?? [];
   const last = seasons.at(-1);
   const season = Number(seasonText || seasons[0]?.number);
   const episode = Number(episodeText);
   const selected = seasons.find((item) => item.number === season);
   const picking =
      typeof step === 'object' ? seasons.find((item) => item.number === step.number) : undefined;
   const names = useEpisodeNames(movie.id, picking?.number ?? selected?.number);
   const manual = !movie.seasons?.length && !loading;
   const valid =
      season > 0 && episode > 0 && (manual || (!!selected && episode <= selected.episodes));
   const removing = step === 'remove';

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
    * Saves or removes the current progress. Takes no inputs.
    * @returns A promise for the library update.
    */
   async function save() {
      if (writing.current || (!removing && !valid)) return;
      writing.current = true;
      setBusy(true);
      try {
         const progress = removing
            ? undefined
            : {
                 season,
                 episode,
                 rating,
                 saved: Date.now(),
                 ratingLocalOnly: previous?.ratingLocalOnly,
              };
         if (await s.update(movie, { progress, pending: false })) close();
      } finally {
         writing.current = false;
         setBusy(false);
      }
   }

   const title = removing
      ? '¿Eliminar avance?'
      : step === 'seasons'
        ? 'Temporadas'
        : picking
          ? `Temporada ${picking.number}`
          : 'Mi avance';
   return (
      <Sheet
         title={title}
         back={
            step === 'form' || removing
               ? undefined
               : () => setStep(typeof step === 'object' ? step.from : 'form')
         }
         close={() => {
            if (!writing.current) close();
         }}
      >
         {step === 'seasons' ? (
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
               current={picking.number === season && valid ? episode : undefined}
               choose={(chapter) => choose(picking.number, chapter)}
            />
         ) : removing ? (
            <View style={l.group}>
               <T color={c.muted}>Se borrarán el avance y la calificación de {movie.title}.</T>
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
               <T kind="item">¿En qué capítulo te quedaste?</T>
               {loading ? (
                  <TmdbLoading label="Cargando temporadas…" />
               ) : last ? (
                  <View style={l.feedback}>
                     <ChoiceRow
                        title={selected ? `Temporada ${season}` : 'Elegir temporada'}
                        note={selected && episodeLabel(selected.episodes)}
                        onPress={() => setStep('seasons')}
                     />
                     {selected && (
                        <ChoiceRow
                           title={
                              valid
                                 ? `Capítulo ${episode} de ${selected.episodes}`
                                 : 'Elegir capítulo'
                           }
                           note={valid ? names?.get(episode) : undefined}
                           onPress={() => setStep({ number: season, from: 'form' })}
                        />
                     )}
                     <Tap
                        style={[l.between, l.ratingHeader]}
                        onPress={() => choose(last.number, last.episodes)}
                     >
                        <T kind="label" color={c.accent}>
                           Estoy al día
                        </T>
                        <T kind="small" color={c.muted}>
                           T{last.number} · C{last.episodes}
                        </T>
                     </Tap>
                  </View>
               ) : manual ? (
                  <View style={l.feedback}>
                     <T color={c.muted}>
                        No pudimos consultar las temporadas. Puedes indicar tu avance manualmente.
                     </T>
                     <View style={l.row}>
                        <View style={[l.fill, l.feedback]}>
                           <T kind="label">Temporada</T>
                           <TextInput
                              accessibilityLabel="Temporada"
                              keyboardType="number-pad"
                              selectTextOnFocus
                              value={seasonText}
                              onChangeText={(text) => setSeason(text.replace(/\D/g, ''))}
                              maxLength={4}
                              style={[l.field, { color: c.text, backgroundColor: c.bg }]}
                           />
                        </View>
                        <View style={[l.fill, l.feedback]}>
                           <T kind="label">Capítulo</T>
                           <TextInput
                              accessibilityLabel="Capítulo"
                              keyboardType="number-pad"
                              selectTextOnFocus
                              value={episodeText}
                              onChangeText={(text) => setEpisode(text.replace(/\D/g, ''))}
                              maxLength={5}
                              style={[l.field, { color: c.text, backgroundColor: c.bg }]}
                           />
                        </View>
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
               <RatingSlider score={rating} onChange={setRating} />
               <Button
                  title={busy ? 'Guardando…' : 'Guardar avance'}
                  disabled={busy || !valid}
                  onPress={save}
               />
               {previous && (
                  <Button
                     title="Eliminar avance"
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
