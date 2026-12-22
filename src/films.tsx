import { Image, type ImageLoadEventData, useImage } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { type ReactNode, useEffect, useEffectEvent, useRef, useState } from 'react';
import { Platform, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { personalRating } from '@/src/activity';
import { androidPreviewEnabled } from '@/src/android-preview';
import { type ArtworkResult, type ArtworkSettled, CardReveal } from '@/src/card-reveal';
import { Loading } from '@/src/loading';
import {
   durationLabel,
   type Entry,
   type Film,
   gridColumns,
   hasTitlePreview,
   libraryKey,
   type Person,
   progressLabel,
   seriesWatchLabel,
   type Viewing,
   viewingCount,
   viewingCategories,
   viewingLabel,
} from '@/src/model';
import { ProgressEditor } from '@/src/series';
import { useSession } from '@/src/session';
import { Calendar } from '@/src/sheets';
import {
   detailCoverSize,
   ink,
   layout as l,
   posterIconSize,
   previewHeight,
   previewWidth,
   shade,
   useColors,
} from '@/src/theme';
import { MovieCollection, TitleRows, useCollection } from '@/src/title-groups';
import { TitlePicker } from '@/src/title-picker';
import {
   complete,
   recommendedMovies,
   similarSeries,
   type TmdbProblem,
   tmdbProblem,
   tmdbScore,
} from '@/src/tmdb';
import { TmdbFeedback } from '@/src/tmdb-feedback';
import { TmdbApproval, useTmdbRating } from '@/src/tmdb-rating';
import {
   Button,
   CategoryTags,
   GenreMetadata,
   Icon,
   Page,
   RatingValue,
   Round,
   ShelfHeading,
   T,
   Tap,
} from '@/src/ui';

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
const displayedSources = new Set<string>();
const displayedSourceLimit = 512;

/**
 * Checks whether the browser served an image from its local cache.
 * @param source Artwork URL.
 * @returns Whether resource timing confirms a cache hit.
 */
function wasBrowserCached(source: string) {
   return (
      Platform.OS === 'web' &&
      performance
         .getEntriesByName(source, 'resource')
         .some(
            (entry) =>
               ('deliveryType' in entry && entry.deliveryType === 'cache') ||
               (entry instanceof PerformanceResourceTiming &&
                  entry.transferSize === 0 &&
                  entry.decodedBodySize > 0)
         )
   );
}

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
 * @param props.onReady Reports when the image or placeholder displays for export.
 * @param props.onSettled Reports when the visible artwork or fallback is ready.
 * @returns A cached image or the library placeholder.
 */
function Artwork({
   sources,
   fallback,
   onReady,
   onSettled,
   blurRadius,
}: {
   sources: string[];
   fallback?: ReactNode;
   onReady?: () => void;
   onSettled?: ArtworkSettled;
   blurRadius?: number;
}) {
   const c = useColors();
   const [index, setIndex] = useState(0);
   const source = sources[index];
   const loadedSource = useRef<{ source: string; result: ArtworkResult }>(undefined);
   const reportCached = useEffectEvent(() => onSettled?.('cached-pending'));
   const tracksCard = !!onSettled;
   useEffect(() => {
      if (!tracksCard || !source) return;
      if (Platform.OS === 'web') {
         if (displayedSources.has(source)) reportCached();
         return;
      }
      let active = true;
      void Image.getCachePathAsync(source).then(
         (path) => {
            if (active && path) reportCached();
         },
         () => undefined
      );
      return () => {
         active = false;
      };
   }, [source, tracksCard]);

   /**
    * Records whether the current bitmap needed a network request.
    * @param event Image loader metadata.
    * @returns Nothing.
    */
   function identifyLoad(event: ImageLoadEventData) {
      if (!source) return;
      const cached =
         event.cacheType !== 'none' ||
         (Platform.OS === 'web' && (displayedSources.has(source) || wasBrowserCached(source)));
      loadedSource.current = { source, result: cached ? 'cached' : 'new' };
   }

   /**
    * Releases the card after its bitmap is displayed.
    * Takes no inputs.
    * @returns Nothing.
    */
   function reportDisplay() {
      if (source) {
         const load = loadedSource.current;
         const result = load?.source === source ? load.result : 'cached';
         if (Platform.OS === 'web') {
            if (displayedSources.size >= displayedSourceLimit && !displayedSources.has(source)) {
               const oldest = displayedSources.values().next().value;
               if (oldest) displayedSources.delete(oldest);
            }
            displayedSources.add(source);
         }
         onSettled?.(result);
      } else onSettled?.('fallback');
      onReady?.();
   }
   if (!source) {
      return (
         <View onLayout={reportDisplay} style={[l.fill, l.center, { backgroundColor: c.artwork }]}>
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
         onLoad={identifyLoad}
         onDisplay={reportDisplay}
         onError={() => setIndex((current) => (current === index ? index + 1 : current))}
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
 * @param props.fill Whether to crop the poster to the parent bounds.
 * @param props.tile Whether to fill a portrait grid cell.
 * @param props.fallback Content to display when no artwork is available.
 * @param props.blurRadius Optional blur applied to background artwork.
 * @param props.onReady Reports when the artwork or fallback is ready for capture.
 * @param props.onSettled Reports when the visible artwork or fallback is ready.
 * @returns A poster or backdrop.
 */
export function Poster({
   movie,
   width = 58,
   height = 82,
   borderRadius = l.loadingPoster.borderRadius,
   hero = false,
   fill,
   tile,
   fallback,
   blurRadius,
   onReady,
   onSettled,
}: {
   movie: Film;
   width?: number;
   height?: number;
   borderRadius?: number;
   hero?: boolean;
   fill?: boolean;
   tile?: boolean;
   fallback?: ReactNode;
   blurRadius?: number;
   onReady?: () => void;
   onSettled?: ArtworkSettled;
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
      hero || fill || blurRadius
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
            onSettled={onSettled}
            blurRadius={blurRadius}
         />
      </View>
   );
}

/**
 * Formats the media type, release year and genre for compact covers.
 * @param movie Catalog title.
 * @returns The media type, optional genre and compact caption.
 */
function filmMetadata(movie: Film) {
   const medium = movie.media === 'tv' ? 'Serie' : 'Película';
   const genre = movie.genre !== 'Serie' && movie.genre !== 'Cine' ? movie.genre : undefined;
   return { medium, genre, caption: [medium, movie.year, genre].filter(Boolean).join('  ·  ') };
}

/**
 * Identifies a film or series in a journal editor.
 * @param props Header options.
 * @param props.movie Title being recorded.
 * @param props.action Optional action beside the title.
 * @param props.showGenres Whether to show all genres with their icons.
 * @returns A compact header with the title and its poster.
 */
export function FilmSummary({
   movie,
   action,
   showGenres = false,
}: {
   movie: Film;
   action?: ReactNode;
   showGenres?: boolean;
}) {
   const c = useColors();
   return (
      <CardReveal
         key={JSON.stringify([movie.id, movie.poster, movie.backdrop])}
         images={movie.poster || movie.backdrop ? 1 : 0}
         shape="row"
      >
         {(settle) => (
            <View style={l.recordHeader}>
               {(movie.poster || movie.backdrop) && (
                  <Poster movie={movie} onSettled={(result) => settle(0, result)} />
               )}
               <View style={[l.fill, l.filmStatus]}>
                  <T kind="item">{movie.title}</T>
                  <T kind="small" color={c.muted}>
                     {showGenres
                        ? [filmMetadata(movie).medium, movie.year].filter(Boolean).join(' · ')
                        : filmMetadata(movie).caption}
                  </T>
                  {showGenres && <GenreMetadata genres={viewingCategories(movie).genres} />}
               </View>
               {action}
            </View>
         )}
      </CardReveal>
   );
}

/**
 * Marks a series on an exploration poster. Takes no inputs.
 * @returns An accessible television indicator.
 */
function SeriesBadge() {
   return (
      <View style={[l.center, l.posterMark]} accessible accessibilityLabel="Serie">
         <Icon name="series" size={posterIconSize} color={ink.white} />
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
 * @param props.collectionPosition Optional one-based position in the collection.
 * @returns A film summary in a poster tile.
 */
export function FilmTile({
   movie,
   entry,
   section,
   collectionPosition,
}: {
   movie: Film;
   entry?: Entry;
   section: CollectionSection;
   collectionPosition?: number;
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
   const { genre } = filmMetadata(movie);
   const caption = [movie.year, genre].filter(Boolean).join(' · ');
   return (
      <CardReveal
         key={JSON.stringify([movie.id, movie.poster, movie.backdrop])}
         images={1}
         shape="poster"
      >
         {(settle) => (
            <View style={l.filmStatus}>
               <View>
                  <Poster movie={movie} tile onSettled={(result) => settle(0, result)} />
                  {collectionPosition !== undefined && (
                     <View style={[l.posterLeadingStatus, l.center, l.favoritePick]}>
                        <T
                           kind="label"
                           color={ink.white}
                           accessibilityLabel={
                              'Película ' + collectionPosition + ' de la colección'
                           }
                        >
                           {collectionPosition}
                        </T>
                     </View>
                  )}
                  {exploring && movie.media === 'tv' && (
                     <View style={l.posterLeadingStatus}>
                        <SeriesBadge />
                     </View>
                  )}
                  {exploring && status && (
                     <View
                        style={[l.center, l.favoritePick, l.posterStatus]}
                        accessible
                        accessibilityLabel={
                           entry?.progress && !entry.progress.completed ? 'En curso' : status
                        }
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
                  {exploring && !!caption && (
                     <T kind="small" color={c.muted} numberOfLines={2}>
                        {caption}
                     </T>
                  )}
                  {entry?.progress && (exploring || entry.progress.completed) && (
                     <T kind="small" color={c.muted}>
                        {status}
                     </T>
                  )}
                  {library && entry?.liked && (
                     <T kind="small" color={c.accent}>
                        Me gusta
                     </T>
                  )}
               </View>
            </View>
         )}
      </CardReveal>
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
   const series = movie.media === 'tv';
   const { medium, genre } = filmMetadata(movie);
   const count = movie.seasons?.length;
   const duration = series
      ? count
         ? `${count} ${count === 1 ? 'temporada' : 'temporadas'}`
         : undefined
      : durationLabel(movie.minutes);
   const subtitle = detail
      ? [medium, movie.year, duration].filter(Boolean).join('  ·  ')
      : [movie.year, genre].filter(Boolean).join('  ·  ');
   const hasArtwork = !!movie.poster || !!movie.backdrop;
   const catalogScore = movie.score > 0 && <RatingValue score={movie.score} poster="catalog" />;
   const { min, max, width: widthRatio, height: heightRatio } = detailCoverSize;
   const minHeight = Math.max(
      min,
      Math.min(max, contentWidth * widthRatio, pageHeight * heightRatio)
   );
   return (
      <CardReveal
         key={JSON.stringify([movie.id, movie.poster, movie.backdrop, detail])}
         images={Number(hasArtwork || !detail) + Number(detail && !!movie.poster)}
         shape="cover"
      >
         {(settle) => (
            <View
               style={
                  detail
                     ? [
                          l.detailCover,
                          l.pad,
                          {
                             minHeight: hasArtwork ? minHeight : undefined,
                             paddingTop: safe.top + l.circle.height + l.group.gap * 2,
                          },
                       ]
                     : l.featuredCover
               }
            >
               {(hasArtwork || !detail) && (
                  <Poster movie={movie} hero onSettled={(result) => settle(0, result)} />
               )}
               {!detail && (
                  <LinearGradient
                     style={StyleSheet.absoluteFill}
                     colors={shade.cover}
                     locations={[0, 0.28, 0.65, 1]}
                  />
               )}
               {!detail && (catalogScore || series) && (
                  <View style={l.featuredScore}>
                     <View style={l.row}>
                        {catalogScore}
                        {series && <SeriesBadge />}
                     </View>
                  </View>
               )}
               <View style={l.coverCaption}>
                  {detail && (
                     <LinearGradient
                        style={l.detailShade}
                        colors={shade.detail}
                        locations={[0, 0.24, 0.72, 1]}
                     />
                  )}
                  {detail && !!movie.poster && (
                     <View>
                        <Poster
                           movie={movie}
                           {...l.detailPoster}
                           onSettled={(result) => settle(1, result)}
                        />
                        {catalogScore && <View style={[l.row, l.posterMarks]}>{catalogScore}</View>}
                     </View>
                  )}
                  <View style={[l.fill, detail ? l.feedback : l.coverTitle]}>
                     {detail && !movie.poster && catalogScore && (
                        <View style={l.row}>{catalogScore}</View>
                     )}
                     {(detail ? random : personalized) && (
                        <T kind="micro" color={ink.warm}>
                           {detail ? 'HALLAZGO AL AZAR' : 'PARA TI'}
                        </T>
                     )}
                     <T
                        kind={detail ? 'hero' : 'sheet'}
                        color={ink.white}
                        accessibilityRole={detail ? 'header' : undefined}
                        numberOfLines={detail ? undefined : 2}
                        adjustsFontSizeToFit={!detail}
                        minimumFontScale={0.65}
                     >
                        {movie.title}
                     </T>
                     {!!subtitle && (
                        <T kind="small" color={ink.warm}>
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
         )}
      </CardReveal>
   );
}

/**
 * Groups the saved date or episode with the personal rating.
 * @param props Record options.
 * @param props.title Optional label for the journal section.
 * @param props.subtitle Viewing date or episode description.
 * @param props.score Personal rating, if set.
 * @returns A journal summary.
 */
function RecordSummary({
   title,
   subtitle,
   score,
}: {
   title?: string;
   subtitle: string;
   score: number | null;
}) {
   const c = useColors();
   return (
      <View style={l.feedback}>
         {title && (
            <T kind="small" color={c.muted} accessibilityRole="header">
               {title}
            </T>
         )}
         <View style={l.row}>
            <T kind="item" style={l.fill}>
               {subtitle}
            </T>
            {score !== null && (
               <View style={l.row}>
                  <View aria-hidden>
                     <Icon name="personal" size={posterIconSize} color={c.accent} />
                  </View>
                  <RatingValue score={score} prominent />
               </View>
            )}
         </View>
      </View>
   );
}

/**
 * Displays inline recommendations without repeating official collection members.
 * @param props Recommendation settings.
 * @param props.movie Source movie or series.
 * @param props.series Whether to request similar series.
 * @param props.exclude Official collection members to omit.
 * @returns Related titles and loading controls.
 */
function RelatedTitles({
   movie,
   series = false,
   exclude,
}: {
   movie: Film;
   series?: boolean;
   exclude?: Film[];
}) {
   const s = useSession();
   const [attempt, retry] = useState(0);
   const [result, setResult] = useState<{ attempt: number; items?: Film[] }>();
   const [limit, setLimit] = useState(gridColumns * 2);
   useEffect(() => {
      const controller = new AbortController();
      const { signal } = controller;
      const request = series
         ? similarSeries(s.credential, movie.id, signal)
         : recommendedMovies(s.credential, movie, signal);
      request.then(
         (items) => {
            if (!signal.aborted) setResult({ attempt, items });
         },
         () => {
            if (!signal.aborted) setResult({ attempt });
         }
      );
      return () => controller.abort();
   }, [s.credential, movie, series, attempt]);
   const items = result?.items?.filter((item) => !exclude?.some((other) => other.id === item.id));
   if (items && !items.length) return null;
   return (
      <View style={l.group}>
         <ShelfHeading
            title={
               series
                  ? 'Series similares'
                  : movie.media
                    ? 'Películas recomendadas'
                    : 'Películas similares'
            }
         />
         {result?.attempt !== attempt ? (
            <Loading label="Cargando recomendaciones" preview="posters" />
         ) : !items ? (
            <Button
               variant="soft"
               title="Volver a cargar recomendaciones"
               onPress={() => retry((n) => n + 1)}
            />
         ) : (
            <>
               <TitleRows
                  movies={items.slice(0, limit)}
                  render={(item) => (
                     <Tap onPress={() => s.open({ name: 'Ficha', movie: item })}>
                        <FilmTile
                           movie={item}
                           section="Explorar"
                           entry={s.library[libraryKey(item)]}
                        />
                     </Tap>
                  )}
               />
               {items.length > limit && (
                  <Button
                     variant="quiet"
                     title="Ver más"
                     onPress={() => setLimit(limit + gridColumns * 2)}
                  />
               )}
            </>
         )}
      </View>
   );
}

/**
 * Reveals a group of credits after every portrait has loaded.
 * @param props Credits options.
 * @param props.people People in display order.
 * @param props.choose Receives the person whose filmography to open.
 * @returns A two-column grid of credits.
 */
function CreditGrid({ people, choose }: { people: Person[]; choose: (person: Person) => void }) {
   const c = useColors();
   return (
      <CardReveal
         key={JSON.stringify(people.map((person) => [person.id, person.profile_path]))}
         images={people.length}
         shape="people"
      >
         {(settle) => (
            <View style={l.credits}>
               {people.map((person, index) => (
                  <View key={person.id + '-' + index} style={l.credit}>
                     <Tap
                        label={'Ver filmografía de ' + person.name}
                        style={l.row}
                        onPress={() => choose(person)}
                     >
                        <View style={l.creditPhoto}>
                           <Artwork
                              onSettled={(result) => settle(index, result)}
                              sources={
                                 person.profile_path ? [artwork + 'w185' + person.profile_path] : []
                              }
                              fallback={<Icon name="profile" color={ink.white} />}
                           />
                        </View>
                        <View style={l.fill}>
                           <T kind="label" numberOfLines={2}>
                              {person.name}
                           </T>
                           {!!person.character && (
                              <T kind="small" color={c.muted} numberOfLines={2}>
                                 {person.character}
                              </T>
                           )}
                        </View>
                     </Tap>
                  </View>
               ))}
            </View>
         )}
      </CardReveal>
   );
}

/**
 * Collapses the synopsis when its rendered text exceeds the preview.
 * @param props Synopsis options.
 * @param props.text Full text returned by the catalog.
 * @returns A synopsis with an expansion control only when needed.
 */
function Synopsis({ text }: { text: string }) {
   const c = useColors();
   const [expanded, setExpanded] = useState(false);
   const [fullHeight, setFullHeight] = useState(0);
   const [previewHeight, setPreviewHeight] = useState(0);
   const canExpand = fullHeight > previewHeight + 1 && previewHeight > 0;
   return (
      <View style={l.filmStatus}>
         <View style={l.synopsisText}>
            <T
               numberOfLines={expanded ? undefined : 5}
               onLayout={(event) => {
                  if (!expanded) setPreviewHeight(event.nativeEvent.layout.height);
               }}
            >
               {text}
            </T>
            <T
               aria-hidden
               importantForAccessibility="no-hide-descendants"
               style={l.synopsisMeasure}
               onLayout={(event) => setFullHeight(event.nativeEvent.layout.height)}
            >
               {text}
            </T>
         </View>
         {(canExpand || expanded) && (
            <Tap
               expanded={expanded}
               onPress={() => setExpanded(!expanded)}
               style={[l.recordLink, l.row]}
            >
               <T kind="label" color={c.accent}>
                  {expanded ? 'Leer menos' : 'Leer sinopsis completa'}
               </T>
            </Tap>
         )}
      </View>
   );
}

/**
 * Displays a title's synopsis, collections, credits and similar releases.
 * @param props Credit options.
 * @param props.movie Current film or series.
 * @param props.loadingCredits Whether updated credits are pending.
 * @returns The available catalog sections.
 */
function FilmInfo({ movie, loadingCredits }: { movie: Film; loadingCredits: boolean }) {
   const s = useSession();
   const collection = useCollection(movie.collection?.id);
   const [castExpanded, setCastExpanded] = useState(false);
   const [picker, setPicker] = useState<Person>();
   const online = s.connected && !!s.credential;
   const { genres } = viewingCategories(movie);
   const credits = [
      {
         label: movie.media ? 'Creada por' : 'Dirección',
         people: movie.directors,
         text: movie.director,
      },
      { label: 'Reparto', people: movie.actors, text: movie.cast },
   ];
   const c = useColors();
   return (
      <>
         <GenreMetadata genres={genres} />
         {!!movie.synopsis.trim() && <Synopsis key={movie.synopsis} text={movie.synopsis} />}
         <MovieCollection
            movie={movie}
            state={collection}
            tile={(item, position) => (
               <FilmTile
                  movie={item}
                  section="Explorar"
                  entry={s.library[libraryKey(item)]}
                  collectionPosition={position}
               />
            )}
         />
         {credits.map(({ label, people, text }) =>
            text ? (
               <View key={label} style={l.feedback}>
                  <ShelfHeading title={label} />
                  {online && people?.length ? (
                     <>
                        <CreditGrid
                           people={people === movie.actors ? people.slice(0, 4) : people}
                           choose={setPicker}
                        />
                        {people === movie.actors && people.length > 4 && (
                           <>
                              {castExpanded && (
                                 <CreditGrid people={people.slice(4)} choose={setPicker} />
                              )}
                              <Tap
                                 expanded={castExpanded}
                                 style={[l.row, l.recordLink]}
                                 onPress={() => setCastExpanded(!castExpanded)}
                              >
                                 <T kind="label" color={c.accent}>
                                    {castExpanded ? 'Mostrar menos' : 'Ver más reparto'}
                                 </T>
                              </Tap>
                           </>
                        )}
                     </>
                  ) : loadingCredits ? (
                     <Loading label={'Cargando ' + label.toLowerCase()} preview="controls" />
                  ) : (
                     <T color={c.muted}>{text}</T>
                  )}
               </View>
            ) : null
         )}
         {online && <RelatedTitles movie={movie} exclude={collection.items} />}
         {online && movie.media && <RelatedTitles movie={movie} series />}
         {picker && (
            <TitlePicker
               person={picker}
               summary={(item) => <FilmSummary movie={item} />}
               close={() => setPicker(undefined)}
               choose={(item) => {
                  setPicker(undefined);
                  if (libraryKey(movie) !== libraryKey(item))
                     s.open({ name: 'Ficha', movie: item });
               }}
            />
         )}
      </>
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
   const [liking, setLiking] = useState(false);
   const likeWrite = useRef(false);
   const [editingProgress, setEditingProgress] = useState(!!editProgress);
   const rating = useTmdbRating(tv ? null : movie.id);
   const localScore = tmdbScore(entry?.viewing?.rating ?? null);
   const remoteScore = rating.remote;
   const source = entry?.movie && hasTitlePreview(entry.movie) ? entry.movie : movie;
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

   /**
    * Persists a series preference without changing its progress or rating.
    * @returns A promise for the library update.
    */
   async function toggleLike() {
      if (likeWrite.current) return;
      likeWrite.current = true;
      setLiking(true);
      try {
         await s.update(film, { liked: !entry?.liked });
      } finally {
         likeWrite.current = false;
         setLiking(false);
      }
   }

   return (
      <Page bleed>
         <View>
            <Hero movie={film} detail random={random} />
            <View style={[l.between, l.pad, l.detailNavigation, { top: safe.top + l.group.gap }]}>
               <Round name="backLight" label="Volver" appearance="translucent" onPress={s.back} />
               <FavoriteButton
                  overlay
                  favorite={!!entry?.favorite}
                  onPress={() => s.update(film, { favorite: !entry?.favorite })}
               />
            </View>
         </View>
         <View style={[l.pad, l.detailContent, { backgroundColor: c.bg }]}>
            {entry?.progress ? (
               <View style={l.group}>
                  <RecordSummary
                     title="Mi avance"
                     subtitle={[progressLabel(entry.progress), seriesWatchLabel(entry.progress)]
                        .filter(Boolean)
                        .join(' · ')}
                     score={entry.progress.rating}
                  />
                  <View style={l.wrap}>
                     <Button
                        compact
                        variant="soft"
                        title="Actualizar avance"
                        onPress={() => setEditingProgress(true)}
                     />
                  </View>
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
                     title={tv ? 'Registrar avance' : 'Registrar película'}
                     icon="plus"
                     rounded
                     onPress={() =>
                        tv ? setEditingProgress(true) : s.open({ name: 'Diario', movie: film })
                     }
                  />
                  <Button
                     variant="soft"
                     rounded
                     icon={entry?.pending ? 'bookmarkFilled' : 'bookmark'}
                     selected={!!entry?.pending}
                     label={entry?.pending ? 'Quitar de Por ver' : 'Quiero verla'}
                     onPress={() => s.update(film, { pending: !entry?.pending })}
                  />
               </View>
            )}
            {!entry?.viewing && s.connected && typeof remoteScore === 'number' && (
               <View style={l.feedback}>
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
            {tv && (
               <View style={l.wrap}>
                  <Button
                     compact
                     title={entry?.liked ? 'Te gusta' : 'Me gusta'}
                     label={entry?.liked ? 'Quitar Me gusta' : 'Guardar en Me gusta'}
                     variant={entry?.liked ? 'soft' : 'quiet'}
                     selected={!!entry?.liked}
                     disabled={liking}
                     onPress={toggleLike}
                  />
               </View>
            )}

            <FilmInfo
               movie={film}
               loadingCredits={
                  s.connected && !!s.credential && !loaded && failure?.attempt !== attempt
               }
            />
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
               summary={<FilmSummary movie={film} />}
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
   const s = useSession();
   const { personal } = viewingCategories(movie, viewing.categories);
   const c = useColors();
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
      <View style={l.feedback}>
         <RecordSummary
            subtitle={
               viewingCount(viewing) === 1
                  ? `Vista · ${viewingLabel(viewing)}`
                  : viewingLabel(viewing)
            }
            score={viewing.rating}
         />
         {!!viewing.review.trim() && <T>{viewing.review}</T>}
         <CategoryTags names={personal} />
         <View style={[l.wrap, l.between]}>
            <Tap style={[l.row, l.recordLink]} onPress={() => setCalendar(true)}>
               <Icon name="calendar" size={posterIconSize} color={c.accent} />
               <T kind="label" color={c.accent}>
                  La volví a ver
               </T>
            </Tap>
            <Button
               compact
               variant="quiet"
               title={viewing.rating === null ? 'Calificar' : 'Editar'}
               label={viewing.rating === null ? 'Calificar y editar registro' : 'Editar registro'}
               onPress={edit}
            />
         </View>
         {send && (
            <Button
               variant="quiet"
               title={sending ? 'Enviando…' : 'Enviar a TMDB'}
               disabled={sending}
               onPress={send}
            />
         )}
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
