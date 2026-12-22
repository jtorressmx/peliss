import { StyleSheet, View } from 'react-native';

import { CardReveal } from '@/src/card-reveal';
import { FilmTile, Poster } from '@/src/films';
import { isCatalogTitle, type Library, libraryKey, type SavedCollection } from '@/src/model';
import { useSession } from '@/src/session';
import { layout as l, useColors } from '@/src/theme';
import { TitleRows, useCollection } from '@/src/title-groups';
import { Icon, Page, RatingValue, Round, ShelfHeading, T, Tap } from '@/src/ui';

/**
 * Summarizes personal activity across the official collection releases.
 * @param props Summary options.
 * @param props.movies Official collection releases shown in the list.
 * @param props.library Saved individual movie records.
 * @returns The viewing count and mean of available personal ratings.
 */
function CollectionSummary({
   movies,
   library,
}: {
   movies: SavedCollection['movies'];
   library: Library;
}) {
   const c = useColors();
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
   return (
      <View style={l.between}>
         <View style={[l.fill, l.filmStatus]}>
            <T kind="label">
               {watched} de {movies.length} vistas
            </T>
            <T kind="small" color={c.muted}>
               {rated ? `Promedio de ${rated} ${rated === 1 ? 'nota' : 'notas'}` : 'Sin calificar'}
            </T>
         </View>
         {rated > 0 && <RatingValue score={total / rated} />}
      </View>
   );
}

/**
 * Lists saved TMDB collections. Takes no inputs.
 * @returns The collection favorites page.
 */
export function LikedCollections() {
   const s = useSession();
   const c = useColors();
   return (
      <Page title="Colecciones favoritas" back={s.back} inlineBack>
         <View style={l.libraryTools}>
            {s.savedCollections.map((collection, index) => {
               const movies = collection.movies.filter(isCatalogTitle);
               const cover = movies[0];
               return (
                  <View
                     key={collection.id}
                     style={
                        index > 0 && {
                           borderTopWidth: StyleSheet.hairlineWidth,
                           borderTopColor: c.line,
                           paddingTop: l.libraryTools.gap,
                        }
                     }
                  >
                     <CardReveal images={cover ? 1 : 0} shape="row">
                        {(settle) => (
                           <Tap
                              style={l.recordHeader}
                              label={collection.name}
                              onPress={() => s.open({ name: 'Colección', collection })}
                           >
                              {cover && (
                                 <Poster movie={cover} onSettled={(result) => settle(0, result)} />
                              )}
                              <View style={[l.fill, l.feedback]}>
                                 <T kind="item">{collection.name}</T>
                                 <CollectionSummary movies={movies} library={s.library} />
                              </View>
                              <Icon name="more" color={c.muted} />
                           </Tap>
                        )}
                     </CardReveal>
                  </View>
               );
            })}
            {!s.savedCollections.length && (
               <View style={[l.center, l.emptyLibrary]}>
                  <T kind="label" color={c.muted}>
                     Aún no hay colecciones guardadas.
                  </T>
               </View>
            )}
         </View>
      </Page>
   );
}

/**
 * Displays the official installments and individual viewing status.
 * @param props Screen options.
 * @param props.collection Saved collection and its last available titles.
 * @returns The collection detail page.
 */
export function CollectionDetail({ collection }: { collection: SavedCollection }) {
   const s = useSession();
   const c = useColors();
   const { items } = useCollection(collection.id);
   const movies = (items ?? collection.movies).filter(isCatalogTitle);
   const liked = s.savedCollections.some(({ id }) => id === collection.id);
   return (
      <Page
         title={collection.name}
         back={s.back}
         inlineBack
         headerAction={
            <Round
               name={liked ? 'heartFilled' : 'heart'}
               active={liked}
               label={liked ? 'Quitar Me gusta de la colección' : 'Me gusta esta colección'}
               onPress={() => s.setCollectionLiked({ ...collection, movies }, !liked)}
            />
         }
      >
         <View style={[l.group, { paddingTop: l.group.gap }]}>
            <CollectionSummary movies={movies} library={s.library} />
            <ShelfHeading title="Películas" />
            <TitleRows
               movies={movies}
               render={(movie, index) => {
                  const entry = s.library[libraryKey(movie)];
                  return (
                     <Tap style={l.filmStatus} onPress={() => s.open({ name: 'Ficha', movie })}>
                        <FilmTile
                           movie={movie}
                           entry={entry}
                           section="Biblioteca"
                           collectionPosition={index + 1}
                        />
                        <T kind="small" color={entry?.viewing ? c.accent : c.muted}>
                           {entry?.viewing ? 'Vista' : entry?.pending ? 'Por ver' : 'Sin ver'}
                        </T>
                     </Tap>
                  );
               }}
            />
         </View>
      </Page>
   );
}
