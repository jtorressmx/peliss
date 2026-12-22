import { LinearGradient } from 'expo-linear-gradient';
import { type ReactNode, useEffect, useState } from 'react';
import { Animated, Easing, Platform, StyleSheet, View } from 'react-native';

import type { Stats } from '@/src/activity';
import { useScaledWidth } from '@/src/android-preview';
import { type ArtworkSettled, CardReveal } from '@/src/card-reveal';
import { Poster } from '@/src/films';
import { libraryKey } from '@/src/model';
import { ratingExpression, RatingFace } from '@/src/rating-face';
import { useSession } from '@/src/session';
import {
   ink,
   layout as l,
   palettes,
   shade,
   statStartScale,
   statsBreakpoints,
   statsDuration,
   useColors,
} from '@/src/theme';
import { Icon, Round, T, Tap, Watermark } from '@/src/ui';

const months = Array.from({ length: 12 }, (_, index) =>
   new Date(2000, index, 1).toLocaleDateString('es-MX', { month: 'long' })
);

/**
 * Reveals profile data when the displayed value changes.
 * @param value Identity of the displayed data.
 * @param layout Whether the animation changes layout dimensions.
 * @param still Whether to skip transitions for a static export.
 * @returns Progress from zero to one, respecting reduced motion.
 */
function useReveal(value: string | undefined, layout = false, still = false) {
   const motionEnabled = useSession().motionEnabled && !still;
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
 * Enlarges a value in place while keeping its final layout reserved.
 * @param props Value options.
 * @param props.children Statistic to reveal.
 * @param props.fill Whether to occupy the space beside an illustration.
 * @returns A value anchored to its leading edge.
 */
function StatValue({ children, fill }: { children: ReactNode; fill?: boolean }) {
   const progress = useReveal(undefined);
   const scale = progress.interpolate({ inputRange: [0, 1], outputRange: [statStartScale, 1] });
   return (
      <Animated.View
         style={[fill && l.fill, { transformOrigin: 'left center', transform: [{ scale }] }]}
      >
         {children}
      </Animated.View>
   );
}

/**
 * Renders an annual chart or a static version for the shared image.
 * @param props Chart options.
 * @param props.activity Monthly counts by year, including repeat viewings.
 * @param props.year Active year.
 * @param props.onYearChange Receives the requested year on the interactive chart.
 * @returns A chart, or nothing when no movies have dates.
 */
export function ActivityChart({
   activity,
   year,
   onYearChange,
}: {
   activity: Stats['activity'];
   year?: string;
   onYearChange?: (year: string) => void;
}) {
   const [month, selectMonth] = useState<number>();
   const progress = useReveal(year, true, !onYearChange);
   const narrow = useScaledWidth() < statsBreakpoints.months;
   const counts = year && activity.get(year);
   if (!counts) return null;
   const years = [...activity.keys()].sort();
   const index = years.indexOf(year);
   const peak = Math.max(1, ...counts);
   const value = month === undefined ? counts.reduce((sum, n) => sum + n, 0) : counts[month];
   const controls = onYearChange && years.length > 1;
   const trackHeight = onYearChange ? l.monthTrack.height : l.storyTrack.height;
   return (
      <View style={[l.chart, onYearChange && [l.panel, l.chartPanel]]}>
         {onYearChange && (
            <LinearGradient
               colors={shade.chart}
               start={{ x: 0, y: 0 }}
               end={{ x: 1, y: 1 }}
               style={StyleSheet.absoluteFill}
            />
         )}
         <View style={l.between}>
            <View style={l.fill}>
               <T kind={onYearChange ? 'label' : 'small'} color={ink.ice}>
                  Películas por mes
               </T>
               {onYearChange && (
                  <View style={[l.row, l.chartSummary]} accessibilityLiveRegion="polite">
                     <StatValue key={value}>
                        <T kind="sheet" color={ink.white}>
                           {value.toLocaleString('es-MX')}
                        </T>
                     </StatValue>
                     <T kind="label" color={ink.white} style={l.fill}>
                        {month === undefined
                           ? value === 1
                              ? 'reproducción'
                              : 'reproducciones'
                           : `${value === 1 ? 'vista' : 'vistas'} en ${months[month]}`}
                     </T>
                  </View>
               )}
            </View>
            <View style={l.between}>
               {controls && (
                  <Round
                     name="backLight"
                     label="Año anterior"
                     appearance="bare"
                     disabled={index === 0}
                     onPress={() => onYearChange(years[index - 1])}
                  />
               )}
               <T
                  kind={onYearChange ? 'item' : 'small'}
                  color={ink.white}
                  accessibilityLiveRegion="polite"
               >
                  {year}
               </T>
               {controls && (
                  <Round
                     name="next"
                     label="Año siguiente"
                     appearance="bare"
                     disabled={index === years.length - 1}
                     onPress={() => onYearChange(years[index + 1])}
                  />
               )}
            </View>
         </View>
         <View style={l.between}>
            {counts.map((count, i) => {
               const selected = month === i;
               const height = (count / peak) * trackHeight;
               const label = `${months[i]} de ${year}, ${count} ${count === 1 ? 'vista' : 'vistas'}`;
               const content = (
                  <>
                     <T
                        kind="tab"
                        color={ink.white}
                        style={l.monthCount}
                        numberOfLines={1}
                        adjustsFontSizeToFit
                     >
                        {count || selected ? count : ''}
                     </T>
                     <View
                        style={[
                           l.monthTrack,
                           !onYearChange && l.storyTrack,
                           selected && { backgroundColor: ink.mist },
                        ]}
                     >
                        {count ? (
                           <Animated.View
                              style={[
                                 l.monthBar,
                                 {
                                    height: onYearChange
                                       ? Animated.multiply(progress, height)
                                       : height,
                                 },
                              ]}
                           >
                              <LinearGradient colors={shade.bar} style={StyleSheet.absoluteFill} />
                           </Animated.View>
                        ) : (
                           <View style={l.monthTick} />
                        )}
                     </View>
                     <T
                        kind={narrow ? 'micro' : 'tab'}
                        color={count || selected ? ink.white : ink.ice}
                        style={selected && { textDecorationLine: 'underline' }}
                        numberOfLines={1}
                        adjustsFontSizeToFit
                     >
                        {months[i][0].toUpperCase() + months[i].slice(1, 3)}
                     </T>
                  </>
               );
               return onYearChange ? (
                  <Tap
                     key={label}
                     style={[l.fill, l.monthColumn]}
                     label={label}
                     selected={selected}
                     onPress={() => selectMonth(selected ? undefined : i)}
                  >
                     {content}
                  </Tap>
               ) : (
                  <View key={label} style={[l.fill, l.monthColumn]}>
                     {content}
                  </View>
               );
            })}
         </View>
      </View>
   );
}

/**
 * Displays the leading movie genres with their illustrations.
 * @param props Genre options.
 * @param props.genres Ranked genre names.
 * @param props.onReady Receives the key of each settled illustration in the export.
 * @returns A row of movie preferences or nothing for unrated histories.
 */
function GenreFavorites({
   genres,
   onReady,
}: {
   genres: Stats['genres'];
   onReady?: (key: string) => void;
}) {
   const colors = useColors();
   if (!genres.length) return null;
   const c = onReady ? palettes.light : colors;
   return (
      <View
         style={[
            l.widget,
            l.widgetWide,
            l.genrePanel,
            onReady && l.storyCard,
            { backgroundColor: c.surface },
         ]}
      >
         <LinearGradient
            colors={[c.surface, c.crystal]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={StyleSheet.absoluteFill}
         />
         <T kind="label" color={c.text}>
            {genres.length === 1 ? 'Mi género favorito' : 'Mis géneros favoritos'}
         </T>
         <View style={l.genreRow}>
            {genres.map((name) => {
               const label = (
                  <T kind={onReady ? 'small' : 'label'} color={c.text} style={l.genreName}>
                     {name}
                  </T>
               );
               return (
                  <View key={name} style={[l.fill, l.genreItem]}>
                     <Icon
                        name="genreGlass"
                        genre={name}
                        size={onReady ? l.compactIcon.width : l.genreIcon.width}
                        onReady={onReady && (() => onReady(`genre:${name}`))}
                     />
                     {onReady ? label : <StatValue>{label}</StatValue>}
                  </View>
               );
            })}
         </View>
      </View>
   );
}

/**
 * Pairs a viewing figure with its illustration or rating reaction.
 * @param props Metric options.
 * @param props.metric Display label, value and optional note.
 * @param props.metric.label Metric name.
 * @param props.metric.value Localized value.
 * @param props.metric.icon Metric identifier.
 * @param props.metric.average Numeric average for the score metric.
 * @param props.metric.note Optional context for the figure.
 * @param props.wide Whether to span both columns.
 * @param props.onReady Receives the rendered metric key for a static image.
 * @returns A responsive statistic card.
 */
function MetricCard({
   metric,
   wide,
   onReady,
}: {
   metric: Stats['metrics'][number];
   wide: boolean;
   onReady?: (key: string) => void;
}) {
   const { label, value, icon, note } = metric;
   const colors = useColors();
   const c = onReady ? palettes.light : colors;
   const compact = useScaledWidth() < statsBreakpoints.metrics;
   const small = compact || !!onReady;
   const stacked = value.length > 3;
   const size = onReady ? l.storyIcon.width : small ? l.compactIcon.width : l.crystalIcon.width;
   const ready = onReady && (() => onReady(icon));
   const symbol = (
      <View style={!small && { marginVertical: l.crystalIcon.marginVertical }} aria-hidden>
         {icon === 'score' ? (
            <RatingFace
               frame={ratingExpression(metric.average).frame}
               size={size}
               onReady={ready}
            />
         ) : (
            <Icon
               name={icon === 'favorite' ? 'favoritePopcorn' : `${icon}Glass`}
               size={size}
               onReady={ready}
            />
         )}
      </View>
   );
   const title = (
      <T kind={onReady ? 'tab' : 'small'} color={c.muted} style={stacked && l.fill}>
         {label}
      </T>
   );
   const text = (
      <T
         kind={
            stacked ? (small ? 'item' : 'section') : onReady ? 'section' : small ? 'sheet' : 'hero'
         }
         color={c.text}
         style={!!onReady && !stacked && l.fill}
         adjustsFontSizeToFit
         numberOfLines={stacked ? 3 : 1}
      >
         {value}
      </T>
   );
   const figure = onReady ? (
      text
   ) : (
      <StatValue key={value} fill={!stacked}>
         {text}
      </StatValue>
   );
   const body = (
      <>
         {stacked ? (
            <View style={l.metricValue}>
               {title}
               {symbol}
            </View>
         ) : (
            title
         )}
         {stacked ? (
            figure
         ) : (
            <View style={l.metricValue}>
               {figure}
               {symbol}
            </View>
         )}
         {note && (
            <T kind={onReady ? 'tab' : 'small'} color={c.muted}>
               {note}
            </T>
         )}
      </>
   );
   return (
      <View
         style={[
            l.widget,
            l.metric,
            onReady && l.storyCard,
            wide && l.widgetWide,
            { backgroundColor: c.surface },
         ]}
      >
         <LinearGradient
            colors={[c.surface, c.crystal]}
            start={{ x: 0.1, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={StyleSheet.absoluteFill}
         />
         {onReady ? body : <View style={l.filmStatus}>{body}</View>}
      </View>
   );
}

/**
 * Renders title artwork and glass metrics on the profile or in its export.
 * @param props Grid options.
 * @param props.stats Profile totals and notable titles.
 * @param props.onReady Receives the key of each settled asset in the static grid.
 * @returns Metric and highlight cards.
 */
export function StatsGrid({ stats, onReady }: { stats: Stats; onReady?: (key: string) => void }) {
   const session = useSession();
   const colors = useColors();
   const c = onReady ? palettes.light : colors;
   return (
      <View style={[l.widgetGrid, onReady && l.storyGrid]}>
         {stats.banners.map(({ movie, label, note }, index) => {
            const id = libraryKey(movie);
            const wide = index === 0 && stats.banners.length % 2 === 1;
            const style = [
               l.widget,
               l.widgetBanner,
               onReady && l.storyBanner,
               wide && l.widgetWide,
               { backgroundColor: c.artwork },
            ];
            const ready = onReady && (() => onReady(id));
            const caption = (
               <>
                  <T
                     kind={onReady ? 'item' : wide ? 'sheet' : 'section'}
                     color={ink.white}
                     numberOfLines={3}
                  >
                     {movie.title}
                  </T>
                  {note && (
                     <T kind={onReady ? 'tab' : 'small'} color={ink.warm}>
                        {note}
                     </T>
                  )}
               </>
            );
            const body = (onSettled?: ArtworkSettled) => (
               <>
                  {movie.backdrop || movie.poster ? (
                     <Poster movie={movie} hero onReady={ready} onSettled={onSettled} />
                  ) : (
                     <Watermark
                        name={movie.media === 'tv' ? 'series' : 'film'}
                        light
                        onReady={ready}
                     />
                  )}
                  <LinearGradient colors={shade.widget} style={StyleSheet.absoluteFill} />
                  <T kind={onReady ? 'tab' : 'small'} color={ink.white}>
                     {label}
                  </T>
                  <View style={l.filmStatus}>{caption}</View>
               </>
            );
            return onReady ? (
               <View key={id} style={style}>
                  {body()}
               </View>
            ) : (
               <CardReveal
                  key={JSON.stringify([id, movie.poster, movie.backdrop])}
                  images={movie.backdrop || movie.poster ? 1 : 0}
                  shape="cover"
                  style={[l.widgetPlacement, wide && l.widgetWide]}
               >
                  {(settle) => (
                     <Tap onPress={() => session.open({ name: 'Ficha', movie })} style={style}>
                        {body((result) => settle(0, result))}
                     </Tap>
                  )}
               </CardReveal>
            );
         })}
         <GenreFavorites genres={stats.genres} onReady={onReady} />
         {stats.metrics.map((metric, index) => (
            <MetricCard
               key={metric.icon}
               metric={metric}
               wide={index === stats.metrics.length - 1 && index % 2 === 0}
               onReady={onReady}
            />
         ))}
      </View>
   );
}
