import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useState } from 'react';
import {
   Animated,
   Easing,
   Platform,
   ScrollView,
   StyleSheet,
   useWindowDimensions,
   View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { androidPreviewEnabled } from '@/src/android-preview';
import { Poster } from '@/src/films';
import { drawWheel } from '@/src/library';
import { type Catalog, type Film, libraryKey } from '@/src/model';
import { useSession } from '@/src/session';
import {
   ColorsContext,
   ink,
   layout as l,
   palettes,
   previewHeight,
   previewWidth,
   reelSize,
   shade,
   spinDuration,
} from '@/src/theme';
import { Button, RatingValue, Round, T } from '@/src/ui';

const nativeDriver = Platform.OS !== 'web';
const globalReelBlur =
   Platform.OS === 'web' || (Platform.OS === 'android' && Platform.Version >= 31);
const reelBlurStyle = globalReelBlur ? { filter: [{ blur: reelSize.backgroundBlur }] } : undefined;
const posterBlur = globalReelBlur ? undefined : reelSize.blur;
type Spin = NonNullable<ReturnType<typeof drawWheel>> & { position: Animated.Value };

/**
 * Replaces the blurred title mosaic with the selected title's still.
 * @param props Background options.
 * @param props.movies Participating titles.
 * @param props.winner Selected title after the reel stops.
 * @param props.intro Entrance animation progress.
 * @returns A darkened full-screen backdrop.
 */
function ReelBackground({
   movies,
   winner,
   intro,
}: {
   movies: Film[];
   winner?: Film;
   intro: Animated.Value;
}) {
   const { motionEnabled } = useSession();
   const [reveal] = useState(() => new Animated.Value(0));
   useEffect(() => {
      if (!winner) {
         reveal.setValue(0);
         return;
      }
      const fade = Animated.timing(reveal, {
         toValue: 1,
         duration: motionEnabled ? reelSize.entrance : 0,
         useNativeDriver: nativeDriver,
      });
      fade.start();
      return () => fade.stop();
   }, [winner, motionEnabled, reveal]);
   const images = movies.filter((movie) => movie.poster || movie.backdrop);
   const columns = Math.max(3, Math.round(Math.sqrt(images.length * 0.75)));
   const rows = Math.max(4, Math.ceil(images.length / columns));
   return (
      <Animated.View
         pointerEvents="none"
         aria-hidden
         importantForAccessibility="no-hide-descendants"
         style={[
            StyleSheet.absoluteFill,
            !winner && l.reelBackdrop,
            {
               transform: [
                  { scale: intro.interpolate({ inputRange: [0, 1], outputRange: [1.25, 1] }) },
               ],
            },
         ]}
      >
         {winner ? (
            <Animated.View style={[l.fill, { opacity: reveal }]}>
               <View style={[StyleSheet.absoluteFill, reelBlurStyle]}>
                  <Poster movie={winner} hero blurRadius={posterBlur} fallback={<View />} />
               </View>
               <LinearGradient colors={shade.detail} style={StyleSheet.absoluteFill} />
               <View style={[StyleSheet.absoluteFill, { backgroundColor: ink.scrim }]} />
            </Animated.View>
         ) : (
            images.length > 0 && (
               <View style={[l.reelCollage, reelBlurStyle]}>
                  {Array.from({ length: rows }, (_, row) => (
                     <View key={row} style={l.reelStrip}>
                        {Array.from({ length: columns }, (_, col) => (
                           <View key={col} style={l.fill}>
                              <Poster
                                 movie={images[(row * columns + col) % images.length]}
                                 fill
                                 blurRadius={posterBlur}
                              />
                           </View>
                        ))}
                     </View>
                  ))}
               </View>
            )
         )}
      </Animated.View>
   );
}

/**
 * Positions the posters around the center of the reel.
 * @param props Reel presentation.
 * @param props.posters Titles in traversal order.
 * @param props.position Current position measured in poster intervals.
 * @param props.selected Index of the highlighted result, if settled.
 * @returns Perspective cards with a fixed central landing point.
 */
function Reel({
   posters,
   position,
   selected,
}: {
   posters: Film[];
   position: Animated.Value;
   selected?: number;
}) {
   const window = useWindowDimensions();
   const width = androidPreviewEnabled ? previewWidth : window.width;
   const height = androidPreviewEnabled ? previewHeight : window.height;
   const size = Math.min(reelSize.max, width * reelSize.width, (height * reelSize.height) / 1.5);
   const gap = size * 0.96;
   return (
      <View
         style={[l.reelStage, { height: size * 1.5 + l.group.gap }]}
         aria-hidden
         importantForAccessibility="no-hide-descendants"
      >
         {posters.map((movie, index) => {
            const inputRange = [index - 2, index - 1, index];
            const center = selected === index;
            return (
               <Animated.View
                  key={index}
                  style={[
                     l.reelPoster,
                     center && { borderColor: ink.gold },
                     {
                        opacity: position.interpolate({
                           inputRange,
                           outputRange: [0.42, 1, 0.42],
                           extrapolate: 'clamp',
                        }),
                        transform: [
                           {
                              translateX: position.interpolate({
                                 inputRange,
                                 outputRange: [gap, 0, -gap],
                              }),
                           },
                           { perspective: reelSize.perspective },
                           {
                              rotateY: position.interpolate({
                                 inputRange,
                                 outputRange: ['-32deg', '0deg', '32deg'],
                                 extrapolate: 'clamp',
                              }),
                           },
                           {
                              scale: position.interpolate({
                                 inputRange,
                                 outputRange: [0.78, 1, 0.78],
                                 extrapolate: 'clamp',
                              }),
                           },
                        ],
                     },
                  ]}
               >
                  <Poster
                     movie={movie}
                     width={size}
                     height={size * 1.5}
                     fallback={
                        <T kind="item" style={[l.pad, l.centerText]} numberOfLines={3}>
                           {movie.title}
                        </T>
                     }
                     borderRadius={l.reelPoster.borderRadius - l.reelPoster.borderWidth}
                  />
               </Animated.View>
            );
         })}
      </View>
   );
}

/**
 * Initializes an animated draw from the supplied candidates.
 * @param pool Eligible titles.
 * @param animated Whether to start at the first poster.
 * @param previous Index to exclude from the next result.
 * @returns A new reel or nothing if there is no choice.
 */
function prepareSpin(pool: Film[], animated: boolean, previous?: number): Spin | undefined {
   const draw = drawWheel(pool, previous);
   if (!draw) return undefined;
   if (!animated)
      return {
         ...draw,
         posters: draw.posters.slice(draw.steps),
         steps: 0,
         position: new Animated.Value(0),
      };
   return { ...draw, position: new Animated.Value(0) };
}

/**
 * Summarizes the selected title before opening its page.
 * @param props Result options.
 * @param props.movie Selected movie or series.
 * @returns The title, release details and synopsis.
 */
function DiscoveryResult({ movie }: { movie: Film }) {
   const genre = movie.genres?.[0] ?? movie.genre;
   const metadata = [movie.year, genre === 'Cine' || genre === 'Serie' ? undefined : genre]
      .filter(Boolean)
      .join(' · ');
   return (
      <>
         <View style={l.row}>
            {!!metadata && (
               <T kind="label" color={ink.warm}>
                  {metadata}
               </T>
            )}
            {movie.score > 0 && <RatingValue score={movie.score} poster="catalog" />}
         </View>
         <T kind="sheet" style={l.centerText} numberOfLines={2}>
            {movie.title}
         </T>
         {!!movie.synopsis.trim() && (
            <T numberOfLines={3} style={l.centerText} color={ink.warm}>
               {movie.synopsis}
            </T>
         )}
      </>
   );
}

/**
 * Presents a full-screen draw for discovery or a watchlist.
 * @param props Draw options.
 * @param props.catalog Discovery mode or media type of the watchlist.
 * @param props.movies Candidates supplied by the active catalog or library shelf.
 * @returns The interactive reel and its result.
 */
export function Roulette({ catalog, movies }: { catalog: Catalog | 'Explorar'; movies: Film[] }) {
   const s = useSession();
   const safe = useSafeAreaInsets();
   const discovery = catalog === 'Explorar';
   const series = catalog === 'Series';
   const [pool] = useState(() =>
      discovery
         ? movies
         : movies.filter((movie) => {
              const entry = s.library[libraryKey(movie)];
              return (
                 (movie.media === 'tv') === series &&
                 entry?.pending &&
                 !entry.progress &&
                 !entry.viewing
              );
           })
   );
   const [intro] = useState(() => new Animated.Value(s.motionEnabled ? 0 : 1));
   const [rest] = useState(() => new Animated.Value(0));
   const [spin, setSpin] = useState<Spin | undefined>(() =>
      discovery ? prepareSpin(pool, s.motionEnabled) : undefined
   );
   const [landed, setLanded] = useState(discovery && !s.motionEnabled);
   const moving = !!spin && !landed;
   const winner = spin && landed ? pool[spin.winner] : undefined;
   useEffect(() => {
      if (!s.motionEnabled) {
         intro.setValue(1);
         return;
      }
      const entrance = Animated.timing(intro, {
         toValue: 1,
         duration: reelSize.entrance,
         easing: Easing.out(Easing.cubic),
         useNativeDriver: nativeDriver,
      });
      entrance.start();
      return () => entrance.stop();
   }, [intro, s.motionEnabled]);
   useEffect(() => {
      if (!spin || !moving) return;
      const animation = Animated.timing(spin.position, {
         toValue: spin.steps,
         duration: s.motionEnabled ? (discovery ? reelSize.discoveryDuration : spinDuration) : 0,
         easing: Easing.bezier(0.19, 0.02, 0.14, 1),
         useNativeDriver: nativeDriver,
      });
      animation.start(({ finished }) => {
         if (finished) setLanded(true);
      });
      return () => animation.stop();
   }, [spin, moving, s.motionEnabled, discovery]);

   /**
    * Starts a new draw from the current center. Takes no inputs.
    * @returns Nothing.
    */
   function start() {
      if (moving) return;
      const draw = prepareSpin(pool, s.motionEnabled, spin?.winner);
      if (!draw) return;
      setLanded(!s.motionEnabled);
      setSpin(draw);
   }
   /**
    * Settles the current draw without changing its destination. Takes no inputs.
    * @returns Nothing.
    */
   function skip() {
      if (!spin || !moving) return;
      spin.position.setValue(spin.steps);
      setLanded(true);
   }

   const ready = pool.length > 1;
   const mosaic = discovery ? pool.slice(0, reelSize.mosaicLimit) : pool;
   return (
      <ColorsContext.Provider value={palettes.dark}>
         <View style={l.reelScreen}>
            {ready && <ReelBackground movies={mosaic} winner={winner} intro={intro} />}
            <ScrollView
               showsVerticalScrollIndicator={false}
               contentContainerStyle={[
                  l.reelContent,
                  {
                     paddingTop: safe.top + l.group.gap,
                     paddingBottom: safe.bottom + l.pad.paddingHorizontal,
                  },
               ]}
            >
               <View style={[l.reelHeader, l.pad]}>
                  <T kind="section" accessibilityRole="header">
                     {discovery ? 'Al azar' : series ? 'Ruleta de series' : 'Ruleta de películas'}
                  </T>
                  <Round
                     name="close"
                     label={discovery ? 'Cerrar selección' : 'Cerrar ruleta'}
                     appearance="translucent"
                     onPress={s.back}
                  />
               </View>
               {ready && (
                  <Animated.View
                     style={{
                        opacity: intro,
                        transform: [
                           {
                              scale: intro.interpolate({
                                 inputRange: [0, 1],
                                 outputRange: [0.7, 1],
                              }),
                           },
                        ],
                     }}
                  >
                     <Reel
                        posters={spin?.posters ?? [pool[pool.length - 1], pool[0], pool[1]]}
                        position={spin?.position ?? rest}
                        selected={winner && spin ? spin.steps + 1 : undefined}
                     />
                  </Animated.View>
               )}
               <View style={[l.pad, l.group]}>
                  <View
                     style={[l.reelResult, discovery && l.discoveryResult]}
                     accessibilityLiveRegion="polite"
                  >
                     {discovery && winner ? (
                        <DiscoveryResult movie={winner} />
                     ) : (
                        <>
                           {winner && (
                              <T kind="label" color={ink.gold}>
                                 {series ? 'Tu serie' : 'Tu película'}
                              </T>
                           )}
                           <T kind="sheet" style={l.centerText}>
                              {!ready
                                 ? 'Necesitas al menos dos títulos pendientes'
                                 : (winner?.title ??
                                   (moving
                                      ? discovery
                                         ? 'Eligiendo…'
                                         : 'Girando…'
                                      : '¿Qué vemos hoy?'))}
                           </T>
                        </>
                     )}
                  </View>
                  {ready && (
                     <View style={l.reelActions}>
                        {winner && (
                           <Button
                              title="Ver ficha"
                              onPress={() => {
                                 s.back();
                                 s.open({ name: 'Ficha', movie: winner, random: true });
                              }}
                           />
                        )}
                        <View>
                           {discovery && moving ? (
                              <Button title="Saltar animación" variant="quiet" onPress={skip} />
                           ) : (
                              <Button
                                 title={
                                    discovery ? 'Elegir otra' : winner ? 'Volver a girar' : 'Girar'
                                 }
                                 variant={winner ? 'quiet' : 'primary'}
                                 icon="shuffle"
                                 disabled={moving}
                                 onPress={start}
                              />
                           )}
                        </View>
                     </View>
                  )}
               </View>
            </ScrollView>
         </View>
      </ColorsContext.Provider>
   );
}
