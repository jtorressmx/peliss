import { Image, type ImageLoadEventData, useImage } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { type ReactNode, useEffect, useEffectEvent, useRef, useState } from 'react';
import { Platform, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { personalRating } from '@/src/activity';
import { androidPreviewEnabled } from '@/src/android-preview';
import { ArtworkSection } from '@/src/artwork-order';
import { type ArtworkResult, type ArtworkSettled, CardReveal } from '@/src/card-reveal';
import { savedTitleGroup } from '@/src/catalog-cache';
import { Loading } from '@/src/loading';
import {
   addRewatch,
   completedSeries,
   durationLabel,
   earliestRewatch,
   type Entry,
   type Film,
   gridColumns,
   hasTitlePreview,
   isWatching,
   libraryKey,
   type Person,
   type Progress,
   recordProgress,
   seriesViewings,
   type Viewing,
   viewingCategories,
} from '@/src/model';
import { ProgressEditor } from '@/src/series';
import { useSession } from '@/src/session';
import { Calendar } from '@/src/sheets';
import {
   detailCoverSize,
   ink,
   layout as l,
   loadingMotion,
   mascotSize,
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
import { WatchHistory } from '@/src/watch-history';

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
 * @param props.priority Whether this is the primary artwork on the screen.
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
   priority,
}: {
   sources: string[];
   fallback?: ReactNode;
   onReady?: () => void;
   onSettled?: ArtworkSettled;
   blurRadius?: number;
   priority?: boolean;
}) {
   const c = useColors();
   const { motionEnabled } = useSession();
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
         <View
            onLayout={fallback == null ? undefined : reportDisplay}
            style={[l.fill, l.center, { backgroundColor: c.artwork }]}
         >
            {fallback ?? (
               <Icon name="popcorn" size={mascotSize.placeholder} onReady={reportDisplay} />
            )}
         </View>
      );
   }
   if (onReady && Platform.OS === 'web') {
      return (
         <ShareArtwork
            key={source}
            source={source}
            onReady={reportDisplay}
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
         priority={priority ? 'high' : 'normal'}
         transition={priority && motionEnabled ? loadingMotion.cardReveal : 0}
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
 * @param props.priority Whether this artwork is the first cover on the screen.
 * @param props.fill Whether to crop the poster to the parent bounds.
 * @param props.tile Whether to fill a portrait grid cell.
 * @param props.collectionPosition Optional one-based position in a collection.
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
   priority = hero,
   fill,
   tile,
   collectionPosition,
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
   priority?: boolean;
   fill?: boolean;
   tile?: boolean;
   collectionPosition?: number;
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
      <View style={[style, { overflow: 'hidden', backgroundColor: hero ? c.artwork : c.subtle }]}>
         <Artwork
            key={sources.join('|')}
            sources={sources}
            fallback={fallback}
            onReady={onReady}
            onSettled={onSettled}
            blurRadius={blurRadius}
            priority={priority}
         />
         {collectionPosition !== undefined && (
            <View style={[l.posterLeadingStatus, l.center, l.favoritePick]}>
               <T
                  kind="label"
                  color={ink.white}
                  accessibilityLabel={'Película ' + collectionPosition + ' de la colección'}
               >
                  {collectionPosition}
               </T>
            </View>
         )}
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
 * @param props.banner Whether to use the journal banner layout.
 * @returns A compact header with the title and its poster.
 */
export function FilmSummary({
   movie,
   action,
   showGenres = false,
   banner = false,
}: {
   movie: Film;
   action?: ReactNode;
   showGenres?: boolean;
   banner?: boolean;
}) {
   const c = useColors();
   const backdrop = banner && !!movie.backdrop;
   return (
      <CardReveal
         key={JSON.stringify([movie.id, movie.poster, movie.backdrop])}
         images={Number(!!(movie.poster || movie.backdrop)) + Number(backdrop)}
         shape="row"
      >
         {(settle) => (
            <View style={banner && [l.recordBanner, { backgroundColor: ink.navy }]}>
               {backdrop && (
                  <View style={StyleSheet.absoluteFill} pointerEvents="none" aria-hidden>
                     <Poster movie={movie} hero onSettled={(result) => settle(1, result)} />
                     <LinearGradient
                        colors={[ink.navy, ink.posterScrim]}
                        start={{ x: 0, y: 0.5 }}
                        end={{ x: 1, y: 0.5 }}
                        style={StyleSheet.absoluteFill}
                     />
                  </View>
               )}
               <View style={[l.recordHeader, banner && l.recordBannerRow]}>
                  {(banner || movie.poster || movie.backdrop) && (
                     <Poster
                        movie={movie}
                        width={banner ? l.recordBannerPoster.width : undefined}
                        height={banner ? l.recordBannerPoster.height : undefined}
                        onSettled={(result) => settle(0, result)}
                     />
                  )}
                  <View style={[l.fill, l.filmStatus]}>
                     <T kind={banner ? 'section' : 'item'} color={banner ? ink.white : undefined}>
                        {movie.title}
                     </T>
                     <T kind="small" color={banner ? ink.ice : c.muted}>
                        {showGenres
                           ? [filmMetadata(movie).medium, movie.year].filter(Boolean).join(' · ')
                           : filmMetadata(movie).caption}
                     </T>
                     {banner && showGenres && (
                        <T kind="small" color={ink.ice}>
                           {viewingCategories(movie).genres.join(' · ')}
                        </T>
                     )}
                     {showGenres && !banner && (
                        <GenreMetadata genres={viewingCategories(movie).genres} />
                     )}
                  </View>
                  {action}
               </View>
            </View>
         )}
      </CardReveal>
   );
}

/**
 * Marks a series or its watching status on the poster.
 * @param props Badge settings.
 * @param props.watching Whether the series is in the watching list.
 * @returns An accessible television indicator.
 */
function SeriesBadge({ watching }: { watching?: boolean }) {
   const c = useColors();
   return (
      <View
         style={[l.center, l.posterMark, watching && { backgroundColor: c.soft }]}
         accessible
         accessibilityLabel={watching ? 'Estoy viendo' : 'Serie'}
      >
         <Icon name="series" size={posterIconSize} color={watching ? c.accent : ink.white} />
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
   const completed = !!completedSeries(entry?.progress);
   const watching = isWatching(entry);
   const viewed = Boolean(entry?.viewing || completed);
   const status = completed
      ? 'Completada'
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
                  <Poster
                     movie={movie}
                     tile
                     collectionPosition={collectionPosition}
                     onSettled={(result) => settle(0, result)}
                  />
                  {movie.media === 'tv' && (exploring || watching) && (
                     <View style={watching ? l.posterStatus : l.posterLeadingStatus}>
                        <SeriesBadge watching={watching} />
                     </View>
                  )}
                  {library && entry?.liked && (
                     <View
                        style={[l.posterLeadingStatus, l.center, l.posterMark]}
                        accessible
                        accessibilityLabel="Me gusta"
                     >
                        <Icon name="like" size={posterIconSize} color={ink.white} />
                     </View>
                  )}
                  {exploring && !watching && status && (
                     <View
                        style={[l.center, l.favoritePick, l.posterStatus]}
                        accessible
                        accessibilityLabel={status}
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
               </View>
            </View>
         )}
      </CardReveal>
   );
}

/**
 * Sizes detail covers for the current viewport and safe area. Takes no inputs.
 * @returns The shared layout for film and collection covers.
 */
export function useDetailCoverStyle() {
   const { width, height } = useWindowDimensions();
   const pageWidth = Platform.OS === 'web' ? Math.min(width, previewWidth) : width;
   const contentWidth = androidPreviewEnabled ? previewWidth : pageWidth;
   const pageHeight = androidPreviewEnabled ? previewHeight : height;
   const safe = useSafeAreaInsets();
   const { min, max, width: widthRatio, height: heightRatio } = detailCoverSize;
   const minHeight = Math.max(
      min,
      Math.min(max, contentWidth * widthRatio, pageHeight * heightRatio)
   );
   return [
      l.detailCover,
      l.pad,
      { minHeight, paddingTop: safe.top + l.circle.height + l.group.gap * 2 },
   ];
}

/**
 * Places a readable title over a film still.
 * @param props Title options.
 * @param props.movie Featured movie.
 * @param props.detail Whether this is the detail page.
 * @param props.random Whether the movie was chosen at random.
 * @param props.personalized Whether the cover is a personalized suggestion.
 * @param props.primary Whether this cover takes priority over the rest of the page.
 * @returns The illustrated heading.
 */
export function Hero({
   movie,
   detail = false,
   random,
   personalized,
   primary = true,
}: {
   movie: Film;
   detail?: boolean;
   random?: boolean;
   personalized?: boolean;
   primary?: boolean;
}) {
   const coverStyle = useDetailCoverStyle();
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
   return (
      <CardReveal
         key={JSON.stringify([movie.id, movie.poster, movie.backdrop, detail])}
         images={Number(hasArtwork || !detail) + Number(detail && !!movie.poster)}
         shape={detail ? 'detailCover' : 'cover'}
         ordered={primary}
         style={detail ? l.detailCoverSurface : undefined}
      >
         {(settle) => (
            <View style={detail ? coverStyle : l.featuredCover}>
               {(hasArtwork || !detail) && (
                  <Poster
                     movie={movie}
                     hero
                     priority={primary}
                     onSettled={(result) => settle(0, result)}
                  />
               )}
               <LinearGradient
                  style={StyleSheet.absoluteFill}
                  colors={detail ? shade.detail : shade.cover}
                  locations={detail ? [0, 0.24, 0.72, 1] : [0, 0.28, 0.65, 1]}
               />
               {!detail && (catalogScore || series) && (
                  <View style={l.featuredScore}>
                     <View style={l.row}>
                        {catalogScore}
                        {series && <SeriesBadge />}
                     </View>
                  </View>
               )}
               <View style={l.coverCaption}>
                  {detail && !!movie.poster && (
                     <View>
                        <Poster
                           movie={movie}
                           {...l.detailPoster}
                           onSettled={(result) => settle(1, result)}
                        />
                     </View>
                  )}
                  <View style={[l.fill, detail ? l.feedback : l.coverTitle]}>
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
                     {detail && catalogScore && <View style={l.row}>{catalogScore}</View>}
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
 * Loads one related catalog group and retains its last results.
 * @param movie Source title.
 * @param series Whether to retrieve similar series instead of movies.
 * @param enabled Whether catalog requests are available.
 * @returns Available titles, loading and recovery state.
 */
function useRelatedTitles(movie: Film, series: boolean, enabled: boolean) {
   const { credential } = useSession();
   const [attempt, retry] = useState(0);
   const [result, setResult] = useState<{ id: string; attempt: number; items?: Film[] }>();
   const id = libraryKey(movie);
   const current = result?.id === id && result.attempt === attempt ? result : undefined;
   const cached = series
      ? savedTitleGroup('similar-series', movie.id)
      : savedTitleGroup('recommended', id);
   const items = current?.items ?? cached;
   useEffect(() => {
      if (!enabled) return;
      const controller = new AbortController();
      const { signal } = controller;
      const request = series
         ? similarSeries(credential, movie.id, signal)
         : recommendedMovies(credential, movie, signal);
      request.then(
         (items) => {
            if (!signal.aborted) setResult({ id, attempt, items });
         },
         () => {
            if (!signal.aborted) setResult({ id, attempt });
         }
      );
      return () => controller.abort();
   }, [credential, enabled, id, movie, series, attempt]);
   return {
      items,
      pending: enabled && !items && !current,
      failed: enabled && !items && !!current,
      retry: () => retry((n) => n + 1),
   };
}

/**
 * Displays related titles once they are available.
 * @param props Section options.
 * @param props.title Section heading.
 * @param props.state Results and recovery action.
 * @param props.exclude Collection members to omit.
 * @returns A catalog grid, loading placeholder or retry action.
 */
function RelatedTitles({
   title,
   state,
   exclude,
}: {
   title: string;
   state: ReturnType<typeof useRelatedTitles>;
   exclude?: Film[];
}) {
   const s = useSession();
   const [limit, setLimit] = useState(gridColumns * 2);
   if (state.pending) return <Loading label="Cargando recomendaciones" preview="posters" />;
   if (state.failed)
      return (
         <Button variant="soft" title="Volver a cargar recomendaciones" onPress={state.retry} />
      );
   const items = state.items?.filter((item) => !exclude?.some((other) => other.id === item.id));
   if (!items?.length) return null;
   return (
      <ArtworkSection>
         <View style={l.group}>
            <ShelfHeading title={title} waitForArtwork />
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
         </View>
      </ArtworkSection>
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
 * @param props.loadingDetails Whether remote metadata is pending.
 * @returns The available catalog sections.
 */
function FilmInfo({ movie, loadingDetails }: { movie: Film; loadingDetails: boolean }) {
   const s = useSession();
   const collection = useCollection(movie.collection?.id);
   const [castExpanded, setCastExpanded] = useState(false);
   const [picker, setPicker] = useState<Person>();
   const online = s.connected && !!s.credential;
   const readyForRelated = online && !loadingDetails;
   const recommendations = useRelatedTitles(movie, false, readyForRelated);
   const similar = useRelatedTitles(movie, true, readyForRelated && movie.media === 'tv');
   const collectionPending =
      !!movie.collection && online && !collection.items && !collection.failed;
   const showLowerSections = !loadingDetails && !collectionPending;
   const { genres, personal } = viewingCategories(
      movie,
      s.library[libraryKey(movie)]?.viewing?.categories
   );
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
         {(genres.length > 0 || personal.length > 0) && (
            <View style={[l.row, l.wrap]}>
               <CategoryTags neutral={personal} />
               <GenreMetadata genres={genres} />
            </View>
         )}
         {!!movie.synopsis.trim() && <Synopsis key={movie.synopsis} text={movie.synopsis} />}
         {(!loadingDetails || !!collection.items) && (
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
         )}
         {loadingDetails && !collection.items && (
            <Loading label="Cargando información de la ficha" preview="controls" />
         )}
         {showLowerSections &&
            credits.map(({ label, people, text }) =>
               text.trim() || people?.length ? (
                  <ArtworkSection key={label}>
                     <View style={l.feedback}>
                        <ShelfHeading title={label} waitForArtwork={!!people?.length} />
                        {people?.length ? (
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
                        ) : (
                           <T color={c.muted}>{text}</T>
                        )}
                     </View>
                  </ArtworkSection>
               ) : null
            )}
         {showLowerSections && (
            <RelatedTitles
               title={movie.media ? 'Películas recomendadas' : 'Películas similares'}
               state={recommendations}
               exclude={collection.items}
            />
         )}
         {showLowerSections && movie.media && !recommendations.pending && (
            <RelatedTitles title="Series similares" state={similar} />
         )}
         {picker && (
            <TitlePicker
               person={picker}
               currentTitle={libraryKey(movie)}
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
 * Displays a movie or series with its viewing history and journal actions.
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
   const watching = isWatching(entry);
   const completed = completedSeries(entry?.progress);
   const [editingProgress, setEditingProgress] = useState(!!editProgress);
   const rating = useTmdbRating(tv ? null : movie.id);
   const localScore = tmdbScore(entry?.viewing?.rating ?? null);
   const remoteScore = rating.remote;
   const tmdbRating = entry?.tmdbRating ?? (!entry?.viewing ? remoteScore : undefined);
   const source = entry?.movie && hasTitlePreview(entry.movie) ? entry.movie : movie;
   const [loaded, setLoaded] = useState<Film>();
   const cached = savedTitleGroup('detail', libraryKey(movie))?.[0];
   const film = loaded ?? cached ?? source;
   const [attempt, setAttempt] = useState(0);
   const [failure, setFailure] = useState<{ attempt: number; problem: TmdbProblem }>();
   useEffect(() => {
      if (!s.credential || !s.connected) return;
      const controller = new AbortController();
      const { signal } = controller;
      complete(s.credential, source, attempt > 0, signal).then(
         (result) => {
            if (!signal.aborted) {
               setLoaded(result);
               setFailure(undefined);
            }
         },
         (error: unknown) => {
            if (!signal.aborted) setFailure({ attempt, problem: tmdbProblem(error, true) });
         }
      );
      return () => controller.abort();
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
            <View style={[l.between, l.pad, l.detailNavigation, { top: safe.top + l.group.gap }]}>
               <Round name="backLight" label="Volver" appearance="translucent" onPress={s.back} />
               <View style={l.row}>
                  {tv && (
                     <Round
                        name="series"
                        label={watching ? 'Quitar de Estoy viendo' : 'Estoy viendo'}
                        appearance={watching ? undefined : 'translucent'}
                        active={watching}
                        onPress={() => s.update(film, { watching: !watching })}
                     />
                  )}
                  {tv && (
                     <Round
                        name="like"
                        label={entry?.liked ? 'Quitar Me gusta' : 'Me gusta'}
                        appearance={entry?.liked ? undefined : 'translucent'}
                        active={!!entry?.liked}
                        onPress={() => s.update(film, { liked: !entry?.liked })}
                     />
                  )}
                  <FavoriteButton
                     overlay
                     favorite={!!entry?.favorite}
                     onPress={() => s.update(film, { favorite: !entry?.favorite })}
                  />
               </View>
            </View>
         </View>
         <View style={[l.pad, l.detailContent, { backgroundColor: c.bg }]}>
            {watching && (
               <T kind="label" color={c.accent}>
                  Estoy viendo
               </T>
            )}
            {completed ? (
               <ViewingRecord
                  movie={film}
                  record={completed}
                  edit={() => setEditingProgress(true)}
               />
            ) : entry?.viewing ? (
               <ViewingRecord
                  movie={film}
                  record={entry.viewing}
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
                     title={tv ? 'Registrar serie vista' : 'Registrar película'}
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
            {entry?.viewing?.rating == null &&
               completed?.rating == null &&
               typeof tmdbRating === 'number' && (
                  <View style={l.feedback}>
                     <View style={l.row}>
                        <T kind="item" style={l.fill}>
                           Tu calificación en TMDB
                        </T>
                        <RatingValue score={tmdbRating} />
                     </View>
                     {!tv && !entry?.viewing && entry?.tmdbRating === undefined && (
                        <Button
                           title="Usar en mi registro"
                           variant="quiet"
                           onPress={() =>
                              s.open({ name: 'Diario', movie: film, initialRating: tmdbRating })
                           }
                        />
                     )}
                  </View>
               )}
            <FilmInfo
               movie={film}
               loadingDetails={
                  s.connected &&
                  !!s.credential &&
                  !loaded &&
                  !cached &&
                  failure?.attempt !== attempt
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
               close={() => setEditingProgress(false)}
            />
         )}
         <TmdbApproval rating={rating} />
      </Page>
   );
}

/**
 * Shows viewing history, personal notes and journal actions.
 * @param props Viewing information.
 * @param props.movie Title being logged.
 * @param props.record Saved movie or completed series.
 * @param props.edit Opens the local record editor.
 * @param props.send Optional action to publish the saved rating.
 * @param props.sending Whether the rating is being submitted.
 * @returns The personal record.
 */
function ViewingRecord({
   movie,
   record,
   edit,
   send,
   sending,
}: {
   movie: Film;
   record: Viewing | Progress;
   edit: () => void;
   send?: () => void;
   sending?: boolean;
}) {
   const s = useSession();
   const dates = 'rewatches' in record ? record : seriesViewings(record);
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
      const updated = addRewatch(dates, date);
      if (!updated) {
         setCalendar(false);
         return;
      }
      writing.current = true;
      setSaving(true);
      try {
         const changes =
            'rewatches' in record
               ? { viewing: { ...record, ...updated } }
               : {
                    progress: recordProgress(
                       s.library[libraryKey(movie)]?.progress,
                       { ...record, saved: Date.now() },
                       updated
                    ),
                    watching: false,
                    pending: false,
                 };
         if (await s.update(movie, changes)) setCalendar(false);
      } finally {
         writing.current = false;
         setSaving(false);
      }
   }

   return (
      <View style={l.feedback}>
         <WatchHistory record={record} />
         {'review' in record && !!record.review.trim() && <T>{record.review}</T>}
         <View style={[l.wrap, l.between]}>
            <Button
               compact
               variant="soft"
               icon="plus"
               title="La volví a ver"
               onPress={() => setCalendar(true)}
            />
            <Button
               compact
               variant="quiet"
               title={record.rating === null ? 'Calificar' : 'Editar'}
               label={record.rating === null ? 'Calificar y editar registro' : 'Editar registro'}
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
               title="Últimos 30 días"
               confirmTitle="Guardar repetición"
               initial={null}
               minDate={earliestRewatch(dates.date)}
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
