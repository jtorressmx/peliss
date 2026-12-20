import { LinearGradient } from 'expo-linear-gradient';
import { type ReactNode, useEffect, useMemo, useState } from 'react';
import { Animated, Easing, Platform, StyleSheet, View } from 'react-native';

import { summarize } from '@/src/activity';
import { Poster } from '@/src/films';
import { durationLabel, type Film, type Library, libraryKey } from '@/src/model';
import { useSession } from '@/src/session';
import { ink, layout as l, shade, statsDuration, useColors } from '@/src/theme';
import { complete } from '@/src/tmdb';
import { Icon, type IconName, Round, StatusIcon, T, Tap } from '@/src/ui';

const months = Array.from({ length: 12 }, (_, index) =>
   new Date(2000, index, 1).toLocaleDateString('es-MX', { month: 'long' })
);
/**
 * Reveals profile data when the displayed value changes.
 * @param value Identity of the displayed data.
 * @param layout Whether the animation changes layout dimensions.
 * @returns Progress from zero to one, respecting reduced motion.
 */
function useReveal(value: string | undefined, layout = false) {
   const { motionEnabled } = useSession();
   const [progress] = useState(() => new Animated.Value(motionEnabled ? 0 : 1));
   useEffect(() => {
      if (!motionEnabled) {
         progress.setValue(1);
         return;
      }
      progress.setValue(0);
      const animation = Animated.timing(progress, {
         toValue: 1,
         duration: statsDuration,
         easing: Easing.out(Easing.cubic),
         useNativeDriver: !layout && Platform.OS !== 'web',
      });
      animation.start();
      return () => animation.stop();
   }, [value, layout, motionEnabled, progress]);
   return progress;
}

/**
 * Slides a statistic into its final position.
 * @param props Display options.
 * @param props.children Value and optional supporting text.
 * @returns The animated content of a statistic.
 */
function StatValue({ children }: { children: ReactNode }) {
   const progress = useReveal(undefined);
   const translateY = progress.interpolate({ inputRange: [0, 1], outputRange: [l.row.gap, 0] });
   return (
      <Animated.View style={[l.filmStatus, { opacity: progress, transform: [{ translateY }] }]}>
         {children}
      </Animated.View>
   );
}

/**
 * Plots monthly watch counts for one active year.
 * @param props Chart data.
 * @param props.activity Monthly counts keyed by year.
 * @returns A chart with year controls or nothing for undated records.
 */
function MonthlyActivity({ activity }: { activity: Map<string, number[]> }) {
   const c = useColors();
   const [selection, setSelection] = useState<string>();
   const years = [...activity.keys()].sort();
   const year = selection && activity.has(selection) ? selection : years.at(-1);
   const counts = year && activity.get(year);
   const progress = useReveal(year, true);
   if (!counts) return null;
   const index = years.indexOf(year);
   const peak = Math.max(...counts);
   return (
      <View style={l.group}>
         <View style={[l.between, l.wrap]}>
            <T kind="label">Películas por mes</T>
            <View style={l.between}>
               {years.length > 1 && (
                  <Round
                     name="back"
                     label="Año anterior"
                     disabled={index === 0}
                     onPress={() => setSelection(years[index - 1])}
                  />
               )}
               <T kind="label" accessibilityLiveRegion="polite">
                  {year}
               </T>
               {years.length > 1 && (
                  <Round
                     name="next"
                     label="Año siguiente"
                     disabled={index === years.length - 1}
                     onPress={() => setSelection(years[index + 1])}
                  />
               )}
            </View>
         </View>
         <View style={[l.between, l.chart]}>
            {counts.map((count, i) => (
               <View
                  key={months[i]}
                  accessible
                  accessibilityLabel={`${months[i]} de ${year}, ${count} ${count === 1 ? 'vista' : 'vistas'}`}
                  style={[l.fill, l.monthColumn]}
               >
                  {count > 0 && (
                     <T kind="tab" numberOfLines={1} adjustsFontSizeToFit>
                        {count}
                     </T>
                  )}
                  <Animated.View
                     style={[
                        l.monthBar,
                        {
                           height: Animated.multiply(
                              progress,
                              (count / peak) * l.monthScale.height
                           ),
                           backgroundColor: count ? c.accent : c.line,
                        },
                     ]}
                  />
                  <T kind="tab" color={c.muted}>
                     {months[i][0].toUpperCase()}
                  </T>
               </View>
            ))}
         </View>
      </View>
   );
}

/**
 * Places a low-contrast icon behind a profile statistic.
 * @param props Symbol options.
 * @param props.name Metric symbol.
 * @param props.light Whether the icon sits on a dark surface.
 * @returns A background hidden from accessibility services.
 */
function Watermark({ name, light }: { name: IconName; light?: boolean }) {
   const c = useColors();
   return (
      <View
         pointerEvents="none"
         aria-hidden
         importantForAccessibility="no-hide-descendants"
         style={l.widgetIcon}
      >
         <Icon name={name} color={light ? ink.white : c.accent} size={l.widgetSymbol.width} />
      </View>
   );
}

/**
 * Displays the combined viewing duration and its breakdown.
 * @param props Viewing summary.
 * @param props.stats Durations and completeness of the movie and series records.
 * @returns A duration widget with coverage feedback.
 */
function WatchTime({ stats }: { stats: ReturnType<typeof summarize> }) {
   const c = useColors();
   const total = stats.minutes + stats.seriesMinutes;
   return (
      <View style={[l.widget, l.widgetWide, { backgroundColor: c.surface }]}>
         <Watermark name="timer" />
         <T kind="small" color={c.muted}>
            Total
         </T>
         <StatValue key={total}>
            <T kind="section">{durationLabel(total) || 'Sin datos'}</T>
         </StatValue>
         <View style={l.feedback}>
            <View style={[l.row, { alignItems: 'flex-start' }]}>
               <View style={l.fill}>
                  <T kind="small" color={c.muted}>
                     Películas
                  </T>
                  <StatValue key={stats.minutes}>
                     <T kind="label">
                        {durationLabel(stats.minutes) ||
                           (stats.missingDuration ? 'Sin datos' : '0 min')}
                     </T>
                  </StatValue>
               </View>
               <View style={[l.fill, l.timeDivider, { borderColor: c.line }]}>
                  <T kind="small" color={c.muted}>
                     Series
                  </T>
                  <StatValue key={stats.seriesMinutes}>
                     <T kind="label">
                        {durationLabel(stats.seriesMinutes) ||
                           (stats.missingSeriesDuration ? 'Sin datos' : '0 min')}
                     </T>
                  </StatValue>
               </View>
            </View>
            {(stats.missingDuration || stats.missingSeriesDuration) && (
               <T kind="small" color={c.muted}>
                  Faltan datos para calcular todo el tiempo.
               </T>
            )}
         </View>
      </View>
   );
}

/**
 * Displays personal highlights and monthly movie activity.
 * @param props Profile data.
 * @param props.library Local movie and series records.
 * @returns The available profile widgets or an empty state.
 */
export function ViewingStats({ library }: { library: Library }) {
   const c = useColors();
   const s = useSession();
   const { connected, credential } = s;
   const [seed] = useState(Math.random);
   const [details, setDetails] = useState(() => new Map<string, Film>());
   useEffect(() => {
      if (!connected || !credential) return;
      let active = true;
      const missing = Object.values(library).filter(
         ({ movie, viewing, progress }) =>
            (viewing || progress) && (movie.minutes <= 0 || (progress && !movie.seasons?.length))
      );

      /**
       * Loads missing catalog metadata while the profile is open. Takes no inputs.
       * @returns A promise for the profile updates.
       */
      async function loadDetails() {
         for (const { movie } of missing) {
            if (!active) return;
            const detail = await complete(credential, movie).catch(() => undefined);
            if (active && detail) {
               setDetails((previous) => new Map(previous).set(libraryKey(movie), detail));
            }
         }
      }

      void loadDetails();
      return () => {
         active = false;
      };
   }, [connected, credential, library]);
   const stats = useMemo(() => summarize(library, seed, details), [library, seed, details]);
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
   return (
      <View style={l.group}>
         {(stats.films > 0 || stats.series > 0) && (
            <View style={[l.panel, l.group, { backgroundColor: c.surface }]}>
               <MonthlyActivity activity={stats.activity} />
               <T kind="small" color={c.muted}>
                  {stats.films === 1 ? '1 película' : `${stats.films} películas`}
                  {' · '}
                  {stats.series === 1 ? '1 serie' : `${stats.series} series`}
               </T>
            </View>
         )}
         <T kind="item" accessibilityRole="header">
            Estadísticas
         </T>
         <View style={l.widgetGrid}>
            {stats.banners.map(({ movie, label, note }, index) => {
               const wide =
                  s.display.stats === 'Una' || (index === 0 && stats.banners.length % 2 === 1);
               return (
                  <Tap
                     key={libraryKey(movie)}
                     onPress={() => s.open({ name: 'Ficha', movie })}
                     style={[
                        l.widget,
                        l.widgetBanner,
                        wide && l.widgetWide,
                        { backgroundColor: c.artwork },
                     ]}
                  >
                     <Watermark name={movie.media === 'tv' ? 'series' : 'film'} light />
                     {!!(movie.backdrop || movie.poster) && <Poster movie={movie} hero />}
                     <LinearGradient colors={shade.widget} style={StyleSheet.absoluteFill} />
                     <T kind="small" color={ink.white}>
                        {label}
                     </T>
                     <StatValue key={note}>
                        <T kind={wide ? 'sheet' : 'section'} color={ink.white} numberOfLines={3}>
                           {movie.title}
                        </T>
                        {note && (
                           <T kind="small" color={ink.warm}>
                              {note}
                           </T>
                        )}
                     </StatValue>
                  </Tap>
               );
            })}
            {(stats.films > 0 || stats.series > 0) && <WatchTime stats={stats} />}
            {stats.metrics.map(({ label, value, icon, note }, index) => (
               <View
                  key={label}
                  style={[
                     l.widget,
                     (s.display.stats === 'Una' ||
                        (index === stats.metrics.length - 1 && index % 2 === 0)) &&
                        l.widgetWide,
                     { backgroundColor: index % 2 === 0 ? c.soft : c.surface },
                  ]}
               >
                  <Watermark name={icon} />
                  <T kind="small" color={c.muted}>
                     {label}
                  </T>
                  <StatValue key={value}>
                     <T kind="section" color={index % 2 === 0 ? c.accent : c.text}>
                        {value}
                     </T>
                     {note && (
                        <T kind="small" color={c.muted}>
                           {note}
                        </T>
                     )}
                  </StatValue>
               </View>
            ))}
         </View>
      </View>
   );
}
