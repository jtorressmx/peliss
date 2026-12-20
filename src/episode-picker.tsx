import { useEffect, useState } from 'react';
import { View } from 'react-native';

import type { Film } from '@/src/model';
import { useSession } from '@/src/session';
import { layout as l, useColors } from '@/src/theme';
import { episodeNames } from '@/src/tmdb';
import { Icon, Round, T, Tap } from '@/src/ui';

export type Season = NonNullable<Film['seasons']>[number];
const pageSize = 10;

/**
 * Loads optional titles while keeping numbered choices available offline.
 * @param id Series identifier.
 * @param season Selected season number, if available.
 * @returns The current season's names or undefined when only numbers are available.
 */
export function useEpisodeNames(id: number, season?: number) {
   const { connected, credential } = useSession();
   const [result, setResult] = useState<{
      id: number;
      season: number;
      names: Map<number, string>;
   }>();
   useEffect(() => {
      if (!season || !connected || !credential) return;
      let active = true;
      episodeNames(credential, id, season).then(
         (names) => {
            if (active) setResult({ id, season, names });
         },
         () => {
            if (active) setResult(undefined);
         }
      );
      return () => {
         active = false;
      };
   }, [connected, credential, id, season]);
   return result?.id === id && result.season === season ? result.names : undefined;
}

/**
 * Formats the available episode count.
 * @param count Number of episodes.
 * @returns A localized count.
 */
export function episodeLabel(count: number) {
   return count === 1 ? '1 capítulo' : `${count} capítulos`;
}

/**
 * Displays a selectable season or episode summary.
 * @param props Row options.
 * @param props.title Primary label.
 * @param props.note Secondary label for the selection.
 * @param props.selected Whether this is the active choice.
 * @param props.onPress Opens the next step.
 * @returns A labeled choice row.
 */
export function ChoiceRow({
   title,
   note,
   selected,
   onPress,
}: {
   title: string;
   note?: string;
   selected?: boolean;
   onPress: () => void;
}) {
   const c = useColors();
   return (
      <Tap
         style={[l.row, l.choiceRow, { backgroundColor: selected ? c.soft : c.bg }]}
         onPress={onPress}
         selected={selected}
      >
         <View style={l.fill}>
            <T kind="label" color={selected ? c.accent : c.text}>
               {title}
            </T>
            {!!note && (
               <T kind="small" color={c.muted}>
                  {note}
               </T>
            )}
         </View>
         <Icon name="next" color={c.muted} />
      </Tap>
   );
}

/**
 * Lists episodes in bounded groups, starting at the saved position.
 * @param props Episode choices.
 * @param props.season Selected season and available episode count.
 * @param props.current Currently selected episode, if any.
 * @param props.names Optional titles keyed by episode number.
 * @param props.choose Receives the selected episode number.
 * @returns A numbered episode list with a season completion shortcut.
 */
export function EpisodePicker({
   season,
   current,
   names,
   choose,
}: {
   season: Season;
   current?: number;
   names?: Map<number, string>;
   choose: (episode: number) => void;
}) {
   const c = useColors();
   const count = season.episodes;
   const [offset, setOffset] = useState(
      () => Math.floor(((current || 1) - 1) / pageSize) * pageSize
   );
   const start = offset < count ? offset : 0;
   const end = Math.min(start + pageSize, count);
   return (
      <View style={l.feedback}>
         <Tap style={[l.between, l.ratingHeader]} onPress={() => choose(count)}>
            <T kind="label" color={c.accent}>
               Terminé la temporada
            </T>
            <T kind="small" color={c.muted}>
               {episodeLabel(count)}
            </T>
         </Tap>
         {count > pageSize && (
            <View style={l.between}>
               <Round
                  name="back"
                  label="Capítulos anteriores"
                  disabled={!start}
                  onPress={() => setOffset(start - pageSize)}
               />
               <T kind="label" accessibilityLiveRegion="polite">
                  {start + 1}–{end} de {count}
               </T>
               <Round
                  name="next"
                  label="Capítulos siguientes"
                  disabled={end === count}
                  onPress={() => setOffset(end)}
               />
            </View>
         )}
         {Array.from({ length: end - start }, (_, i) => {
            const number = start + i + 1;
            const name = names?.get(number);
            const selected = current === number;
            return (
               <Tap
                  key={number}
                  label={`Capítulo ${number}${name ? ', ' + name : ''}`}
                  selected={selected}
                  onPress={() => choose(number)}
                  style={[l.choiceRow, l.row, { backgroundColor: selected ? c.soft : c.bg }]}
               >
                  {!!name && (
                     <T kind="item" color={c.accent} style={l.choiceIndex}>
                        {number}
                     </T>
                  )}
                  <T kind="label" style={l.fill}>
                     {name || `Capítulo ${number}`}
                  </T>
                  {selected && <Icon name="check" color={c.accent} />}
               </Tap>
            );
         })}
      </View>
   );
}
