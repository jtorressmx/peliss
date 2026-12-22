import { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';

import { type Stats, summarize } from '@/src/activity';
import { savedTitleGroup } from '@/src/catalog-cache';
import { ImageShare } from '@/src/image-share';
import { type Film, type Library, libraryKey } from '@/src/model';
import { useSession } from '@/src/session';
import { ActivityChart, StatsGrid } from '@/src/stats-graphics';
import { layout as l, useColors } from '@/src/theme';
import { complete } from '@/src/tmdb';
import { Button, StatusIcon, T } from '@/src/ui';

/**
 * Displays personal highlights and monthly movie activity.
 * @param props Profile data.
 * @param props.library Local movie and series records.
 * @returns The available profile widgets or an empty state.
 */
export function ViewingStats({ library }: { library: Library }) {
   const c = useColors();
   const s = useSession();
   const { connected, credential, data: profileHighlights } = s;
   const [details, setDetails] = useState(() => {
      const restored = new Map<string, Film>();
      for (const id of Object.keys(library)) {
         const [movie] = savedTitleGroup('detail', id) ?? [];
         if (movie) restored.set(id, movie);
      }
      return restored;
   });
   const [selection, setSelection] = useState<string>();
   const [snapshot, setSnapshot] = useState<{ stats: Stats; year?: string }>();
   useEffect(() => {
      if (!connected || !credential) return;
      const controller = new AbortController();
      const { signal } = controller;
      const missing = Object.values(library).filter(
         ({ movie, viewing, progress }) =>
            (viewing && movie.minutes <= 0) ||
            (progress && (movie.minutes <= 0 || !movie.seasons?.length))
      );

      /**
       * Loads missing catalog metadata while the profile is open. Takes no inputs.
       * @returns A promise for the profile updates.
       */
      async function loadDetails() {
         const batch = new Map<string, Film>();
         for (const { movie } of missing) {
            if (signal.aborted) return;
            const detail = await complete(credential, movie, false, signal).catch(() => undefined);
            if (detail) batch.set(libraryKey(movie), detail);
         }
         if (!signal.aborted && batch.size)
            setDetails((previous) => new Map([...previous, ...batch]));
      }

      void loadDetails();
      return () => controller.abort();
   }, [connected, credential, library]);
   const stats = useMemo(
      () => summarize(library, profileHighlights, details),
      [library, profileHighlights, details]
   );
   if (!stats.films && !stats.series && !stats.banners.length) {
      return (
         <View style={[l.center, l.group, { paddingVertical: l.panel.padding }]}>
            <StatusIcon name="calendar" />
            <View style={[l.center, l.feedback]}>
               <T kind="section" accessibilityRole="header" style={{ textAlign: 'center' }}>
                  Aún no hay actividad
               </T>
               <T color={c.muted} style={{ textAlign: 'center' }}>
                  Registra una película vista o el avance de una serie.
               </T>
            </View>
         </View>
      );
   }
   const year =
      selection && stats.activity.has(selection)
         ? selection
         : [...stats.activity.keys()].sort().at(-1);
   return (
      <View style={l.group}>
         <View style={[l.between, l.wrap]}>
            <T kind="section" accessibilityRole="header">
               {stats.banners.length ? 'Mis gustos' : 'Estadísticas'}
            </T>
            <Button
               title="Compartir"
               label="Compartir estadísticas"
               compact
               icon="share"
               onPress={() => setSnapshot({ stats, year })}
            />
         </View>
         <StatsGrid stats={stats} />
         <ActivityChart
            key={year}
            activity={stats.activity}
            year={year}
            onYearChange={setSelection}
         />
         {snapshot && (
            <ImageShare
               title="Compartir estadísticas"
               heading="Mi perfil cinéfilo"
               filename="estadisticas"
               assetCount={
                  snapshot.stats.metrics.length +
                  snapshot.stats.banners.length +
                  snapshot.stats.genres.length
               }
               close={() => setSnapshot(undefined)}
            >
               {(onReady) => (
                  <>
                     <StatsGrid stats={snapshot.stats} onReady={onReady} />
                     <ActivityChart activity={snapshot.stats.activity} year={snapshot.year} />
                  </>
               )}
            </ImageShare>
         )}
      </View>
   );
}
