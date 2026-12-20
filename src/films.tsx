import { Image, useImage } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { Platform, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { personalRating } from '@/src/activity';
import { androidPreviewEnabled } from '@/src/android-preview';
import {
   durationLabel,
   type Entry,
   type Film,
   libraryKey,
   progressLabel,
   type Viewing,
   viewingLabel,
} from '@/src/model';
import { ProgressEditor } from '@/src/series';
import { useSession } from '@/src/session';
import { Calendar } from '@/src/sheets';
import {
   ink,
   layout as l,
   posterIconSize,
   previewHeight,
   previewWidth,
   shade,
   useColors,
} from '@/src/theme';
import { complete, type TmdbProblem, tmdbProblem, tmdbScore } from '@/src/tmdb';
import { TmdbFeedback } from '@/src/tmdb-feedback';
import { TmdbApproval, useTmdbRating } from '@/src/tmdb-rating';
import { Button, CategoryTags, Icon, Page, RatingValue, Round, T, Tap } from '@/src/ui';

/**
 * Toggles a film's favorite status.
 * @param props Button options.
 * @param props.favorite Whether the film is a favorite.
 * @param props.onPress Action to toggle the favorite.
 * @param props.overlay Whether the control sits on movie artwork.
 * @returns An accessible heart button.
 */
export function FavoriteButton({
   favorite,
   onPress,
   overlay,
}: {
   favorite: boolean;
   onPress: () => void;
   overlay?: boolean;
}) {
   const c = useColors();
   return (
      <Tap
         label={favorite ? 'Quitar de favoritas' : 'Añadir a favoritas'}
         selected={favorite}
         style={[l.circle, overlay && { backgroundColor: ink.scrim }]}
         onPress={onPress}
      >
         <Icon
            name={favorite ? 'heartFilled' : 'heart'}
            size={28}
            color={overlay && !favorite ? ink.white : c.favorite}
         />
      </Tap>
   );
}

const artwork = 'https://image.tmdb.org/t/p/';

/**
 * Loads a browser-readable copy for both the preview and PNG renderer.
 * @param props Artwork options.
 * @param props.source Catalog image URL.
 * @param props.onReady Reports when the local image displays.
 * @param props.onError Requests the next source when this one is unavailable.
 * @returns The decoded image, or nothing while it loads.
 */
function ShareArtwork({
   source,
   onReady,
   onError,
}: {
   source: string;
   onReady: () => void;
   onError: () => void;
}) {
   const image = useImage(`${source}?share=1`, { onError });
   if (!image) return null;
   return (
      <Image
         style={StyleSheet.absoluteFill}
         source={image}
         contentFit="cover"
         loading="eager"
         onDisplay={onReady}
         onError={onError}
      />
   );
}

/**
 * Tries the original artwork and any previously cached alternatives in order.
 * @param props Image options.
 * @param props.sources Poster or backdrop URLs ordered by preference.
 * @param props.fallback Content to display when all image sources fail.
 * @param props.blurRadius Optional blur applied to background artwork.
 * @param props.onReady Reports when the image or placeholder displays.
 * @returns A cached image or the library placeholder.
 */
function Artwork({
   sources,
   fallback,
   onReady,
   blurRadius,
}: {
   sources: string[];
   fallback?: ReactNode;
   onReady?: () => void;
   blurRadius?: number;
}) {
   const c = useColors();
   const [index, setIndex] = useState(0);
   const source = sources[index];
   if (!source) {
      return (
         <View onLayout={onReady} style={[l.fill, l.center, { backgroundColor: c.artwork }]}>
            {fallback ?? (
               <T kind="section" color={ink.white}>
                  P
               </T>
            )}
         </View>
      );
   }
   if (onReady && Platform.OS === 'web') {
      return (
         <ShareArtwork
            key={source}
            source={source}
            onReady={onReady}
            onError={() => setIndex(index + 1)}
         />
      );
   }
   return (
      <Image
         style={StyleSheet.absoluteFill}
         source={source}
         contentFit="cover"
         cachePolicy="memory-disk"
         blurRadius={blurRadius}
         recyclingKey={source}
         onDisplay={onReady}
         onError={() => setIndex(index + 1)}
      />
   );
}

/**
 * Shares the same cached poster between library rows and detail screens.
 * @param props Image settings.
 * @param props.movie Featured movie.
 * @param props.width Poster width.
 * @param props.height Poster height.
 * @param props.borderRadius Corner radius for a fixed-size poster.
 * @param props.hero Whether to use a full-bleed still.
 * @param props.tile Whether to fill a portrait grid cell.
 * @param props.fallback Content to display when no artwork is available.
 * @param props.blurRadius Optional blur applied to background artwork.
 * @param props.onReady Reports when the artwork or fallback is ready for capture.
 * @returns A poster or backdrop.
 */
export function Poster({
   movie,
   width = 58,
   height = 82,
   borderRadius = l.loadingPoster.borderRadius,
   hero = false,
   tile,
   fallback,
   blurRadius,
   onReady,
}: {
   movie: Film;
   width?: number;
   height?: number;
   borderRadius?: number;
   hero?: boolean;
   tile?: boolean;
   fallback?: ReactNode;
   blurRadius?: number;
   onReady?: () => void;
}) {
   const c = useColors();
   const { connected, library } = useSession();
   const sources: string[] = [];
   const backdrop = movie.backdrop && artwork + 'w780' + movie.backdrop;
   if (hero && backdrop) sources.push(backdrop);
   if (movie.poster) {
      const large = artwork + 'w342' + movie.poster;
      const small = artwork + 'w185' + movie.poster;
      const thumbnail =
         !!blurRadius || (!hero && !tile && width <= 58 && !library[libraryKey(movie)]);
      sources.push(thumbnail ? small : large);
      if (!connected) {
         sources.push(thumbnail ? large : small);
         if (!backdrop) sources.push(artwork + 'w780' + movie.poster);
      }
   }
   if (!hero && backdrop && (!connected || !movie.poster)) sources.push(backdrop);
   const style =
      hero || blurRadius
         ? StyleSheet.absoluteFill
         : tile
           ? l.posterTile
           : { width, height, borderRadius };
   return (
      <View style={[style, { overflow: 'hidden', backgroundColor: c.subtle }]}>
         <Artwork
            key={sources.join('|')}
            sources={sources}
            fallback={fallback}
            onReady={onReady}
            blurRadius={blurRadius}
         />
      </View>
   );
}

/**
 * Shows a score badge.
 * @param props Score options.
 * @param props.value Numeric rating.
 * @returns A catalog rating.
 */
function Badge({ value }: { value: number }) {
   const c = useColors();
   return (
      <View
         style={[
            l.row,
            l.center,
            {
               backgroundColor: c.subtle,
               paddingHorizontal: 10,
               borderRadius: 18,
               minHeight: 32,
               gap: 4,
            },
         ]}
      >
         <T kind="small">{`TMDB · ${value.toFixed(1)} / 10`}</T>
      </View>
   );
}

export type CollectionSection = 'Explorar' | 'Biblioteca';

/**
 * Shows a title with catalog details or library indicators.
 * @param props Tile options.
 * @param props.movie Selected movie.
 * @param props.entry Saved journal record, when available.
 * @param props.section Collection determining the metadata.
 * @returns A film summary in a poster tile.
 */
export function FilmTile({
   movie,
   entry,
   section,
}: {
   movie: Film;
   entry?: Entry;
   section: CollectionSection;
}) {
   const c = useColors();
   const library = section === 'Biblioteca';
   const exploring = !library;
   const viewed = Boolean(entry?.viewing || entry?.progress);
   const status = entry?.progress
      ? progressLabel(entry.progress, true)
      : viewed
        ? 'Vista'
        : entry?.pending
          ? 'Por ver'
          : undefined;
   const score =
      library && entry
         ? personalRating(entry)
         : exploring && movie.score > 0
           ? movie.score
           : undefined;
   const medium = movie.media === 'tv' ? 'Serie' : 'Película';
   const caption = [medium, movie.year].filter(Boolean).join(' · ');
   return (
      <View style={l.filmStatus}>
         <View>
            <Poster movie={movie} tile />
            {exploring && status && (
               <View
                  style={[l.center, l.favoritePick, l.posterStatus]}
                  accessible
                  accessibilityLabel={entry?.progress ? 'En curso' : status}
               >
                  <Icon
                     name={viewed ? 'check' : 'bookmark'}
                     size={posterIconSize}
                     color={ink.white}
                  />
               </View>
            )}
            {(score !== undefined || (library && entry?.favorite)) && (
               <View style={[l.row, l.posterMarks]}>
                  {score !== undefined && (
                     <RatingValue score={score} poster={library ? 'personal' : 'catalog'} />
                  )}
                  {library && entry?.favorite && (
                     <View
                        style={[l.center, l.posterMark, l.favoriteMark]}
                        accessible
                        accessibilityLabel="Favorita"
                     >
                        <Icon name="heartFilled" color={ink.white} size={posterIconSize} />
                     </View>
                  )}
               </View>
            )}
         </View>
         <View style={l.filmStatus}>
            <T kind="label" numberOfLines={2}>
               {movie.title}
            </T>
            {exploring && (
               <T kind="small" color={c.muted} numberOfLines={2}>
                  {caption}
                  {movie.genre !== 'Serie' && movie.genre !== 'Cine' && '\n' + movie.genre}
               </T>
            )}
            {exploring && entry?.progress && <T kind="small">{status}</T>}
         </View>
      </View>
   );
}

/**
 * Places a readable title over a film still.
 * @param props Title options.
 * @param props.movie Featured movie.
 * @param props.detail Whether this is the detail page.
 * @param props.random Whether the movie was chosen at random.
 * @param props.personalized Whether the cover is a personalized suggestion.
 * @returns The illustrated heading.
 */
export function Hero({
   movie,
   detail = false,
   random,
   personalized,
}: {
   movie: Film;
   detail?: boolean;
   random?: boolean;
   personalized?: boolean;
}) {
   const { width, height } = useWindowDimensions();
   const pageWidth = Platform.OS === 'web' ? Math.min(width, previewWidth) : width;
   const contentWidth = androidPreviewEnabled ? previewWidth : pageWidth;
   const pageHeight = androidPreviewEnabled ? previewHeight : height;
   const safe = useSafeAreaInsets();
   const label = random ? 'HALLAZGO AL AZAR' : movie.genre.toUpperCase();
   const count = movie.seasons?.length;
   const duration =
      movie.media === 'tv'
         ? count
            ? `${count} ${count === 1 ? 'temporada' : 'temporadas'}`
            : 'Serie'
         : durationLabel(movie.minutes);
   const medium = movie.media === 'tv' ? 'Serie' : 'Película';
   const genre = movie.genre !== 'Serie' && movie.genre !== 'Cine' ? movie.genre : undefined;
   const subtitle = (detail ? [movie.year, duration] : [medium, movie.year, genre])
      .filter(Boolean)
      .join('  ·  ');
   return (
      <View
         style={
            detail
               ? {
                    minHeight: Math.min(
                       420,
                       Math.max(304, contentWidth * 0.98),
                       Math.max(pageHeight * 0.56, 300)
                    ),
                    backgroundColor: ink.black,
                    overflow: 'hidden',
                    justifyContent: 'flex-end',
                    paddingHorizontal: 24,
                    paddingBottom: 46,
                    paddingTop: safe.top + 75,
                 }
               : l.featuredCover
         }
      >
         <Poster movie={movie} hero />
         <LinearGradient
            style={StyleSheet.absoluteFill}
            colors={detail ? shade.detail : shade.cover}
            locations={detail ? [0, 0.28, 0.48, 0.75, 1] : [0, 0.28, 0.65, 1]}
         />
         {!detail && movie.score > 0 && (
            <View style={l.featuredScore}>
               <RatingValue score={movie.score} poster="catalog" />
            </View>
         )}
         <View style={[l.row, { alignItems: 'flex-end', gap: 14 }]}>
            {detail && <Poster movie={movie} width={81} height={122} />}
            <View style={[l.fill, { gap: 3 }]}>
               {(detail || personalized) && (
                  <T kind="micro" color={ink.warm}>
                     {detail ? label : 'PARA TI'}
                  </T>
               )}
               <T
                  kind={detail ? 'hero' : 'sheet'}
                  color={ink.white}
                  numberOfLines={detail ? 3 : 2}
                  adjustsFontSizeToFit
                  minimumFontScale={0.65}
               >
                  {movie.title}
               </T>
               {!!subtitle && (
                  <T kind="small" color={ink.warm} style={{ marginTop: detail ? 6 : 0 }}>
                     {subtitle}
                  </T>
               )}
            </View>
            {!detail && (
               <View style={[l.circle, l.featuredLink]}>
                  <Icon name="arrow" color={ink.black} />
               </View>
            )}
         </View>
      </View>
   );
}

/**
 * Displays a movie or series and its journal actions.
 * @param props Screen parameters.
 * @param props.movie Current movie.
 * @param props.random Whether the movie is a random pick.
 * @param props.editProgress Whether to open the series editor immediately.
 * @returns A detail page.
 */
export function Detail({
   movie,
   random,
   editProgress,
}: {
   movie: Film;
   random?: boolean;
   editProgress?: boolean;
}) {
   const c = useColors();
   const s = useSession();
   const safe = useSafeAreaInsets();
   const entry = s.library[libraryKey(movie)];
   const tv = movie.media === 'tv';
   const [editingProgress, setEditingProgress] = useState(!!editProgress);
   const rating = useTmdbRating(tv ? null : movie.id);
   const localScore = tmdbScore(entry?.viewing?.rating ?? null);
   const remoteScore = rating.remote;
   const source = entry?.movie ?? movie;
   const [loaded, setLoaded] = useState<Film>();
   const film = loaded ?? source;
   const [attempt, setAttempt] = useState(0);
   const [failure, setFailure] = useState<{ attempt: number; problem: TmdbProblem }>();
   useEffect(() => {
      if (!s.credential || !s.connected) return;
      let active = true;
      complete(s.credential, source, attempt > 0).then(
         (result) => {
            if (active) {
               setLoaded(result);
               setFailure(undefined);
            }
         },
         (error: unknown) => {
            if (active) setFailure({ attempt, problem: tmdbProblem(error, true) });
         }
      );
      return () => {
         active = false;
      };
   }, [source, s.credential, s.connected, attempt]);
   const problem = s.connected
      ? failure?.attempt === attempt
         ? failure.problem
         : rating.problem
      : undefined;
   return (
      <Page bleed>
         <View>
            <Hero movie={film} detail random={random} />
            <View
               style={[
                  l.between,
                  l.pad,
                  { position: 'absolute', top: safe.top + 16, left: 0, right: 0 },
               ]}
            >
               <Round name="backLight" label="Volver" appearance="translucent" onPress={s.back} />
            </View>
         </View>
         <View
            style={[
               l.pad,
               {
                  backgroundColor: c.bg,
                  borderTopLeftRadius: l.panel.borderRadius,
                  borderTopRightRadius: l.panel.borderRadius,
                  gap: 20,
                  marginTop: -24,
                  paddingTop: 17,
               },
            ]}
         >
            <View style={l.row}>
               <T kind="item" style={l.fill}>
                  {film.director || film.genre}
               </T>
               {film.score > 0 && <Badge value={film.score} />}
               <FavoriteButton
                  favorite={!!entry?.favorite}
                  onPress={() => s.update(film, { favorite: !entry?.favorite })}
               />
            </View>
            {entry?.progress ? (
               <View style={l.feedback}>
                  <View style={l.row}>
                     <T kind="item" style={l.fill}>
                        {progressLabel(entry.progress)}
                     </T>
                     {entry.progress.rating !== null && (
                        <RatingValue score={entry.progress.rating} />
                     )}
                  </View>
                  <Button
                     title={entry.progress.rating === null ? 'Calificar' : 'Actualizar avance'}
                     onPress={() => setEditingProgress(true)}
                  />
               </View>
            ) : entry?.viewing ? (
               <ViewingRecord
                  movie={film}
                  viewing={entry.viewing}
                  edit={() => s.open({ name: 'Diario', movie: film })}
                  send={
                     !s.autoRatings &&
                     !entry.viewing.ratingLocalOnly &&
                     s.connected &&
                     localScore !== null &&
                     remoteScore !== undefined &&
                     remoteScore !== localScore
                        ? () => rating.submit({ score: localScore })
                        : undefined
                  }
                  sending={rating.busy}
               />
            ) : (
               <View style={l.row}>
                  <Button
                     title={tv ? 'Registrar avance' : 'Ya la vi'}
                     icon="check"
                     onPress={() =>
                        tv ? setEditingProgress(true) : s.open({ name: 'Diario', movie: film })
                     }
                  />
                  <Button
                     variant="soft"
                     icon={entry?.pending ? 'close' : 'bookmark'}
                     title={entry?.pending ? 'Quitar de Por ver' : 'Quiero verla'}
                     onPress={() => s.update(film, { pending: !entry?.pending })}
                  />
               </View>
            )}
            {s.connected && typeof remoteScore === 'number' && remoteScore !== localScore && (
               <View style={{ gap: 8 }}>
                  <View style={l.row}>
                     <T kind="item" style={l.fill}>
                        Tu calificación en TMDB
                     </T>
                     <RatingValue score={remoteScore} />
                  </View>
                  <Button
                     title="Usar en mi registro"
                     variant="quiet"
                     onPress={() =>
                        s.open({ name: 'Diario', movie: film, initialRating: remoteScore })
                     }
                  />
               </View>
            )}
            {!!film.synopsis.trim() && (
               <View style={{ borderTopWidth: 1, borderColor: c.line, paddingTop: 18, gap: 12 }}>
                  <T kind="section">Sinopsis</T>
                  <T color={c.muted}>{film.synopsis}</T>
               </View>
            )}
            {!!film.cast && (
               <View style={{ gap: 8, marginTop: 10 }}>
                  <T kind="item">Reparto</T>
                  <T kind="small" color={c.muted}>
                     {film.cast}
                  </T>
               </View>
            )}
            {problem && (
               <TmdbFeedback
                  problem={problem}
                  retry={
                     problem !== 'key'
                        ? () => {
                             setAttempt((n) => n + 1);
                             rating.retry();
                          }
                        : undefined
                  }
                  settings={() => s.open({ name: 'TMDB' })}
               />
            )}
         </View>
         {editingProgress && (
            <ProgressEditor
               movie={film}
               previous={entry?.progress}
               loading={s.connected && !loaded && !problem && !film.seasons?.length}
               retry={
                  s.connected && problem && problem !== 'key'
                     ? () => setAttempt((n) => n + 1)
                     : undefined
               }
               close={() => setEditingProgress(false)}
            />
         )}
         <TmdbApproval rating={rating} />
      </Page>
   );
}

/**
 * Shows the saved viewing and its available actions on the film page.
 * @param props Viewing information.
 * @param props.movie Movie being logged.
 * @param props.viewing Saved dates, review, rating and categories.
 * @param props.edit Opens the local record editor.
 * @param props.send Optional action to publish the saved rating.
 * @param props.sending Whether the rating is being submitted.
 * @returns The personal record.
 */
function ViewingRecord({
   movie,
   viewing,
   edit,
   send,
   sending,
}: {
   movie: Film;
   viewing: Viewing;
   edit: () => void;
   send?: () => void;
   sending: boolean;
}) {
   const c = useColors();
   const s = useSession();
   const personal = viewing.rating ?? undefined;
   const [calendar, setCalendar] = useState(false);
   const [saving, setSaving] = useState(false);
   const writing = useRef(false);

   /**
    * Adds a dated watch to the existing record.
    * @param date Selected local day.
    * @returns A promise for the journal update.
    */
   async function rewatch(date: string) {
      if (writing.current) return;
      writing.current = true;
      setSaving(true);
      try {
         const rewatches = [...viewing.rewatches, date].sort();
         if (await s.update(movie, { viewing: { ...viewing, rewatches } })) setCalendar(false);
      } finally {
         writing.current = false;
         setSaving(false);
      }
   }

   return (
      <View
         style={{
            borderTopWidth: StyleSheet.hairlineWidth,
            borderColor: c.line,
            gap: 8,
            paddingTop: 12,
         }}
      >
         <View style={l.between}>
            <T kind="item" accessibilityRole="header">
               Mi registro
            </T>
            {personal !== undefined && <RatingValue score={personal} />}
         </View>
         <T kind="small" color={c.muted}>
            {viewingLabel(viewing)}
         </T>
         {!!viewing.review.trim() && <T>{viewing.review}</T>}
         <CategoryTags names={viewing.categories} />
         <View style={l.wrap}>
            <Button title="La volví a ver" icon="calendar" onPress={() => setCalendar(true)} />
            <Button
               variant="quiet"
               title={personal === undefined ? 'Calificar' : 'Editar'}
               onPress={edit}
            />
            {send && (
               <Button
                  variant="quiet"
                  title={sending ? 'Enviando…' : 'Enviar a TMDB'}
                  onPress={send}
               />
            )}
         </View>
         {calendar && (
            <Calendar
               title="La volví a ver"
               confirmTitle="Guardar fecha"
               initial={null}
               minDate={viewing.date}
               busy={saving}
               close={() => {
                  if (!writing.current) setCalendar(false);
               }}
               apply={rewatch}
            />
         )}
      </View>
   );
}
