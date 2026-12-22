import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useLayoutEffect, useRef, useState, type ReactElement } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ArtworkSection } from '@/src/artwork-order';
import { type ArtworkSettled, CardReveal } from '@/src/card-reveal';
import { posterColumn, ShelfSeparator } from '@/src/collection';
import { PickPoster } from '@/src/favorites';
import { Poster, useDetailCoverStyle } from '@/src/films';
import {
   dateLabel,
   dayKey,
   type Film,
   gridColumns,
   isCatalogTitle,
   isUpcomingRelease,
   type Library,
   libraryKey,
   normalize,
   type SavedCollection,
} from '@/src/model';
import { useTabContentStyle } from '@/src/navigation';
import { notify } from '@/src/notice';
import { useSession } from '@/src/session';
import { Sheet } from '@/src/sheets';
import { readCollectionHighlight, saveCollectionHighlight } from '@/src/storage';
import { useTabListScroll } from '@/src/tab-scroll';
import { ink, layout as l, posterIconSize, shade, useColors } from '@/src/theme';
import { useCollection } from '@/src/title-groups';
import {
   Button,
   Icon,
   Page,
   RatingValue,
   Round,
   SearchField,
   ShelfHeading,
   T,
   Tap,
} from '@/src/ui';

/**
 * Removes the catalog's redundant collection suffix from the displayed name.
 * @param name Official collection name.
 * @returns The title as shown in the library and collection page.
 */
function collectionTitle(name: string) {
   return (
      name
         .replace(
            /(?:\s*[-–—:]\s*(?:colecci[oó]n|collection)|\s*\((?:colecci[oó]n|collection)\)|\s+(?:colecci[oó]n|collection))\s*$/iu,
            ''
         )
         .trim() || name
   );
}

/**
 * Joins up to four collection posters into a continuous cover.
 * @param props Cover options.
 * @param props.movies Official installments used as the cover.
 * @param props.tile Whether the cover occupies a portrait grid tile.
 * @param props.settle Optional callback receiving the poster index and its loading result.
 * @returns A mosaic filling the cover area.
 */
function CollectionMosaic({
   movies,
   tile,
   settle,
}: {
   movies: Film[];
   tile?: boolean;
   settle?: (index: number, result: Parameters<ArtworkSettled>[0]) => void;
}) {
   const rows = movies.length > 2 ? [movies.slice(0, 2), movies.slice(2)] : [movies];
   return (
      <View
         aria-hidden
         pointerEvents="none"
         style={[tile ? l.posterTile : StyleSheet.absoluteFill, l.collectionMosaic]}
      >
         {rows.map((row, index) => (
            <View key={index} style={l.collectionMosaicRow}>
               {row.map((movie, column) => (
                  <View key={libraryKey(movie)} style={l.fill}>
                     <Poster
                        movie={movie}
                        fill
                        width={tile ? l.loadingPoster.width : l.detailPoster.width}
                        onSettled={settle && ((result) => settle(index * 2 + column, result))}
                     />
                  </View>
               ))}
            </View>
         ))}
      </View>
   );
}

/**
 * Counts watched installments and averages the available personal ratings.
 * @param movies The displayed installments.
 * @param library Saved viewing records.
 * @returns The viewing count, progress label and optional average.
 */
function collectionProgress(movies: SavedCollection['movies'], library: Library) {
   let watched = 0;
   let rated = 0;
   let total = 0;
   for (const movie of movies) {
      const viewing = library[libraryKey(movie)]?.viewing;
      if (!viewing) continue;
      watched++;
      if (viewing.rating === null) continue;
      rated++;
      total += viewing.rating;
   }
   const progress = `${watched} de ${movies.length} ${movies.length === 1 ? 'vista' : 'vistas'}`;
   return { watched, progress, score: rated ? total / rated : undefined };
}

/**
 * Summarizes personal activity across the official collection releases.
 * @param props Summary options.
 * @param props.movies Official collection releases shown in the list.
 * @param props.library Saved individual movie records.
 * @returns Viewing progress and the optional mean personal rating on the cover.
 */
function CollectionSummary({
   movies,
   library,
}: {
   movies: SavedCollection['movies'];
   library: Library;
}) {
   const { watched, progress, score } = collectionProgress(movies, library);
   return (
      <View style={l.feedback}>
         <View style={[l.between, l.wrap]}>
            <T kind="label" color={ink.white}>
               {progress}
            </T>
            {score !== undefined && (
               <T kind="label" color={ink.warm}>
                  Calificación {score.toLocaleString('es-MX', { maximumFractionDigits: 1 })} / 10
               </T>
            )}
         </View>
         <View style={l.collectionProgress} aria-hidden>
            <View
               style={[l.collectionProgressFill, { width: `${(watched / movies.length) * 100}%` }]}
            />
         </View>
      </View>
   );
}

/**
 * Displays a saved collection using the library poster layout.
 * @param props Item options.
 * @param props.collection The collection represented by the mosaic.
 * @param props.onOpen Optional action before navigation.
 * @returns A poster tile with a title, average and viewing progress.
 */
function CollectionCard({
   collection,
   onOpen,
}: {
   collection: SavedCollection;
   onOpen?: () => void;
}) {
   const s = useSession();
   const c = useColors();
   const today = dayKey();
   const parts = collection.movies.filter(isCatalogTitle);
   const movies = parts.filter((movie) => !isUpcomingRelease(movie, today));
   const covers = (movies.length ? movies : parts).slice(0, 4);
   const { progress, score } = collectionProgress(movies, s.library);
   return (
      <View style={posterColumn}>
         <CardReveal
            key={JSON.stringify(covers.map(({ poster }) => poster))}
            images={covers.length}
            shape="poster"
         >
            {(settle) => (
               <Tap
                  style={l.filmStatus}
                  onPress={() => {
                     onOpen?.();
                     s.open({ name: 'Colección', collection });
                  }}
               >
                  <View>
                     <CollectionMosaic movies={covers} tile settle={settle} />
                     {score !== undefined && (
                        <View style={[l.row, l.posterMarks]}>
                           <RatingValue score={score} poster="personal" />
                        </View>
                     )}
                  </View>
                  <T kind="label" numberOfLines={2}>
                     {collectionTitle(collection.name)}
                  </T>
                  {!!movies.length && (
                     <T kind="small" color={c.muted}>
                        {progress}
                     </T>
                  )}
               </Tap>
            )}
         </CardReveal>
      </View>
   );
}

/**
 * Displays saved TMDB collections among the library shelves.
 * @param props Grid options.
 * @param props.collections Matching saved collections.
 * @param props.controls Library controls above the results.
 * @param props.empty Empty state for the current selection.
 * @param props.resetKey Identifies a search or filter change.
 * @param props.onOpen Records the search when a collection is opened.
 * @returns A virtualized grid of collection posters.
 */
export function LikedCollections({
   collections,
   controls,
   empty,
   resetKey,
   onOpen,
}: {
   collections: SavedCollection[];
   controls: ReactElement;
   empty: ReactElement;
   resetKey: string;
   onOpen: () => void;
}) {
   const contentStyle = useTabContentStyle();
   const list = useRef<FlatList<SavedCollection>>(null);
   const trackScroll = useTabListScroll(list, resetKey);
   useLayoutEffect(() => {
      list.current?.scrollToOffset({ offset: 0, animated: false });
   }, [resetKey]);
   return (
      <ArtworkSection key={resetKey}>
         <FlatList
            ref={list}
            onScroll={trackScroll}
            scrollEventThrottle={16}
            data={collections}
            numColumns={gridColumns}
            columnWrapperStyle={l.gridRow}
            contentContainerStyle={[l.pad, contentStyle]}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            showsVerticalScrollIndicator={false}
            ListHeaderComponent={controls}
            ListEmptyComponent={empty}
            ItemSeparatorComponent={ShelfSeparator}
            keyExtractor={(collection) => String(collection.id)}
            renderItem={({ item }) => <CollectionCard collection={item} onOpen={onOpen} />}
         />
      </ArtworkSection>
   );
}

/**
 * Shows a released installment with its year and personal rating.
 * @param props Movie row options.
 * @param props.movie Released movie to open.
 * @param props.position One-based release order.
 * @param props.highlighted Whether this is the collection favorite.
 * @returns A link to the movie detail page.
 */
function CollectionMovie({
   movie,
   position,
   highlighted,
}: {
   movie: Film;
   position: number;
   highlighted: boolean;
}) {
   const s = useSession();
   const c = useColors();
   const entry = s.library[libraryKey(movie)];
   const viewing = entry?.viewing;
   const pending = !viewing && entry?.pending;
   const label = [
      `${position}. ${movie.title}`,
      movie.year,
      pending && 'Por ver',
      viewing?.rating != null && `${viewing.rating} de 10`,
      entry?.favorite && 'Favorita',
      highlighted && 'Mi favorita de la colección',
   ]
      .filter(Boolean)
      .join(', ');

   return (
      <CardReveal key={movie.poster} images={1} shape="row">
         {(settle) => (
            <Tap
               style={l.recordHeader}
               label={label}
               onPress={() => s.open({ name: 'Ficha', movie })}
            >
               <Poster
                  movie={movie}
                  {...l.collectionPoster}
                  collectionPosition={position}
                  onSettled={(result) => settle(0, result)}
               />
               <View style={[l.fill, l.feedback]}>
                  <T kind="item">{movie.title}</T>
                  <View style={[l.wrap, l.collectionFacts]}>
                     <T kind="small" color={c.muted}>
                        {movie.year}
                     </T>
                     {highlighted && (
                        <View style={[l.row, l.genreDetail]}>
                           <Icon name="personal" color={c.goldText} size={posterIconSize} />
                           <T kind="label" color={c.goldText}>
                              Mi favorita
                           </T>
                        </View>
                     )}
                     {pending && (
                        <T kind="small" color={c.accent}>
                           Por ver
                        </T>
                     )}
                     {viewing?.rating != null && <RatingValue score={viewing.rating} />}
                     {entry?.favorite && (
                        <Icon name="heartFilled" color={c.favorite} size={posterIconSize} />
                     )}
                  </View>
                  {!!movie.synopsis.trim() && (
                     <T kind="small" color={c.muted} numberOfLines={2}>
                        {movie.synopsis}
                     </T>
                  )}
               </View>
               <Icon name="more" color={c.muted} />
            </Tap>
         )}
      </CardReveal>
   );
}

/**
 * Displays the announcement for a future installment.
 * @param props Upcoming release details.
 * @param props.movie Installment that has yet to release.
 * @returns A non-interactive preview with its announced release date.
 */
function UpcomingRelease({ movie }: { movie: Film }) {
   const c = useColors();
   return (
      <CardReveal key={movie.poster} images={1} shape="row">
         {(settle) => (
            <View style={l.recordHeader}>
               <Poster
                  movie={movie}
                  {...l.collectionPoster}
                  onSettled={(result) => settle(0, result)}
               />
               <View style={[l.fill, l.feedback]}>
                  <T kind="item">{movie.title}</T>
                  <View style={l.row}>
                     <Icon name="calendar" size={posterIconSize} color={c.accent} />
                     <T kind="label" color={c.accent} style={l.fill}>
                        {movie.releaseDate ? dateLabel(movie.releaseDate) : 'Fecha por confirmar'}
                     </T>
                  </View>
                  {!!movie.synopsis.trim() && (
                     <T kind="small" color={c.muted} numberOfLines={2}>
                        {movie.synopsis}
                     </T>
                  )}
               </View>
            </View>
         )}
      </CardReveal>
   );
}

/**
 * Previews a single favorite before saving it to the collection.
 * @param props Picker options.
 * @param props.movies Released installments in display order.
 * @param props.current Saved favorite key, or null for an empty selection.
 * @param props.busy Whether a write is in progress.
 * @param props.close Dismisses the draft without saving.
 * @param props.save Receives the chosen movie key or null to clear the favorite.
 * @returns A poster picker with a persistent selection summary.
 */
function CollectionFavoritePicker({
   movies,
   current,
   busy,
   close,
   save,
}: {
   movies: Film[];
   current: string | null;
   busy: boolean;
   close: () => void;
   save: (key: string | null) => Promise<void>;
}) {
   const c = useColors();
   const [draft, setDraft] = useState(current);
   const [query, setQuery] = useState('');
   const columns = movies.length === 2 || movies.length === 4 ? 2 : gridColumns;
   const selection = movies.find((movie) => libraryKey(movie) === draft);
   const unchanged = !!selection && current === draft;
   const action = unchanged ? 'Quitar' : 'Guardar';
   const label = unchanged ? 'Quitar mi favorita' : 'Guardar favorita';
   const term = normalize(query);
   const matches = term
      ? movies.filter((movie) =>
           normalize([movie.title, movie.originalTitle, movie.year].join(' ')).includes(term)
        )
      : movies;
   return (
      <Sheet
         title={current ? 'Cambiar favorita' : 'Elegir favorita'}
         close={close}
         scrollKey={query}
         controls={
            movies.length > gridColumns * 3 && (
               <View style={l.favoriteTools}>
                  <SearchField
                     compact
                     label="Buscar película"
                     placeholder="Buscar por título o año"
                     value={query}
                     onChange={setQuery}
                  />
               </View>
            )
         }
         footer={
            <View style={[l.favoriteSummary, l.row]}>
               {selection && (
                  <>
                     <Icon name="personal" color={c.goldText} />
                     <View style={l.fill} accessibilityLiveRegion="polite">
                        <T kind="label" numberOfLines={2}>
                           {selection.title}
                        </T>
                        <T kind="small" color={c.muted}>
                           {selection.year}
                        </T>
                     </View>
                  </>
               )}
               <Button
                  compact={!!selection}
                  title={busy ? 'Guardando…' : selection ? action : label}
                  label={label}
                  variant={unchanged ? 'quiet' : 'primary'}
                  disabled={busy || !selection}
                  onPress={() => save(unchanged ? null : draft)}
               />
            </View>
         }
      >
         <View style={[l.wrap, l.favoriteOptions]}>
            {matches.map((movie) => (
               <PickPoster
                  key={libraryKey(movie)}
                  movie={movie}
                  columns={columns}
                  selected={movie === selection}
                  busy={busy}
                  choose={setDraft}
               />
            ))}
            {!matches.length && (
               <T color={c.muted} accessibilityLiveRegion="polite">
                  Sin coincidencias.
               </T>
            )}
         </View>
      </Sheet>
   );
}

/**
 * Displays collection progress, favorite and releases in order.
 * @param props Screen options.
 * @param props.collection Saved collection and its last available titles.
 * @returns The collection detail page.
 */
export function CollectionDetail({ collection }: { collection: SavedCollection }) {
   const s = useSession();
   const c = useColors();
   const safe = useSafeAreaInsets();
   const coverStyle = useDetailCoverStyle();
   const [savedHighlight, setHighlight] = useState<{ id: number; key: string | null }>();
   const [savingHighlight, setSavingHighlight] = useState(false);
   const [choosingHighlight, setChoosingHighlight] = useState(false);
   const highlightWrite = useRef(false);
   const highlight = savedHighlight?.id === collection.id ? savedHighlight.key : undefined;
   const { items } = useCollection(collection.id);
   const today = dayKey();
   const parts = (items ?? collection.movies).filter(isCatalogTitle);
   const movies = parts.filter((movie) => !isUpcomingRelease(movie, today));
   const upcoming = parts.filter((movie) => isUpcomingRelease(movie, today));
   const available = movies.length ? movies : upcoming;
   const favorite = movies.find((movie) => libraryKey(movie) === highlight);
   const cover = favorite?.backdrop ? favorite : available.find((movie) => movie.backdrop);
   const years = [...new Set([available[0]?.year, available.at(-1)?.year])].join('–');
   const favoriteAction = favorite ? 'Cambiar favorita' : 'Elegir favorita';
   const liked = s.savedCollections.some(({ id }) => id === collection.id);

   useEffect(() => {
      let active = true;
      const id = collection.id;
      void readCollectionHighlight(id).then(
         (key) => {
            if (active) setHighlight({ id, key });
         },
         () => {
            if (active) notify('No se pudo cargar la película destacada.');
         }
      );
      return () => {
         active = false;
      };
   }, [collection.id]);

   /**
    * Saves one highlighted movie independently from the collection's like.
    * @param key Movie key to highlight, or null to clear the selection.
    * @returns A promise for the local preference update.
    */
   async function changeHighlight(key: string | null) {
      if (highlightWrite.current || highlight === undefined) return;
      highlightWrite.current = true;
      setSavingHighlight(true);
      try {
         await saveCollectionHighlight(collection.id, key);
         setHighlight({ id: collection.id, key });
         setChoosingHighlight(false);
      } catch {
         notify('No se pudo guardar la película destacada', 'Vuelve a intentarlo.');
      } finally {
         highlightWrite.current = false;
         setSavingHighlight(false);
      }
   }

   return (
      <Page bleed>
         <View style={[coverStyle, l.group]}>
            {cover ? (
               <Poster movie={cover} hero fallback={<View />} />
            ) : (
               <CollectionMosaic movies={available.slice(0, 4)} />
            )}
            <LinearGradient
               style={StyleSheet.absoluteFill}
               colors={shade.detail}
               locations={[0, 0.42, 0.72, 1]}
            />
            <View style={l.coverTitle}>
               <T kind="micro" color={ink.warm}>
                  {years ? `COLECCIÓN  ·  ${years}` : 'COLECCIÓN'}
               </T>
               <T kind="hero" color={ink.white} accessibilityRole="header">
                  {collectionTitle(collection.name)}
               </T>
            </View>
            {favorite && (
               <Tap
                  style={[l.row, l.ratingHeader]}
                  label={`Abrir mi favorita, ${favorite.title}`}
                  onPress={() => s.open({ name: 'Ficha', movie: favorite })}
               >
                  <Icon name="personal" color={ink.gold} />
                  <View style={l.fill}>
                     <T kind="micro" color={ink.gold}>
                        MI FAVORITA
                     </T>
                     <T kind="item" color={ink.white}>
                        {favorite.title}
                     </T>
                  </View>
                  <Icon name="more" color={ink.white} />
               </Tap>
            )}
            {!!movies.length && <CollectionSummary movies={movies} library={s.library} />}
            <View style={[l.between, l.pad, l.detailNavigation, { top: safe.top + l.group.gap }]}>
               <Round name="backLight" label="Volver" appearance="translucent" onPress={s.back} />
               <Round
                  name={liked ? 'heartFilled' : 'heart'}
                  appearance={liked ? undefined : 'translucent'}
                  active={liked}
                  label={liked ? 'Quitar Me gusta de la colección' : 'Me gusta esta colección'}
                  onPress={() => s.setCollectionLiked({ ...collection, movies: parts }, !liked)}
               />
            </View>
         </View>
         <View style={[l.pad, l.detailContent, { backgroundColor: c.bg }]}>
            {!!movies.length && (
               <ArtworkSection>
                  <View style={l.group}>
                     <ShelfHeading
                        title="Películas"
                        waitForArtwork
                        action={
                           highlight !== undefined && (
                              <Button
                                 compact
                                 variant="gold"
                                 icon="personal"
                                 title={favoriteAction}
                                 onPress={() => setChoosingHighlight(true)}
                              />
                           )
                        }
                     />
                     {movies.map((movie, index) => (
                        <View key={libraryKey(movie)} style={l.group}>
                           {index > 0 && (
                              <View style={[l.recordRule, { backgroundColor: c.line }]} />
                           )}
                           <CollectionMovie
                              movie={movie}
                              position={index + 1}
                              highlighted={movie === favorite}
                           />
                        </View>
                     ))}
                  </View>
               </ArtworkSection>
            )}
            {!!upcoming.length && (
               <ArtworkSection>
                  <View style={l.group}>
                     <ShelfHeading
                        title={upcoming.length === 1 ? 'Próximo estreno' : 'Próximos estrenos'}
                        waitForArtwork
                     />
                     {upcoming.map((movie) => (
                        <UpcomingRelease key={libraryKey(movie)} movie={movie} />
                     ))}
                  </View>
               </ArtworkSection>
            )}
         </View>
         {choosingHighlight && highlight !== undefined && (
            <CollectionFavoritePicker
               movies={movies}
               current={favorite ? highlight : null}
               busy={savingHighlight}
               close={() => {
                  if (!highlightWrite.current) setChoosingHighlight(false);
               }}
               save={changeHighlight}
            />
         )}
      </Page>
   );
}
