import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useMemo, useState } from 'react';
import { Keyboard, StyleSheet, View } from 'react-native';

import { personalRating, type ProfileHighlights } from '@/src/activity';
import { type ArtworkSettled, CardReveal } from '@/src/card-reveal';
import { OrderList } from '@/src/favorite-order';
import { Poster } from '@/src/films';
import { ImageShare } from '@/src/image-share';
import { favoriteGroups, indexLibrary, searchLibrary, shelfPageSize } from '@/src/library';
import {
   type Catalog,
   catalogs,
   type Entry,
   type Film,
   gridColumns,
   libraryKey,
} from '@/src/model';
import { notify } from '@/src/notice';
import { searchPhrase } from '@/src/search';
import { useSession } from '@/src/session';
import { Sheet } from '@/src/sheets';
import { saveTier } from '@/src/storage';
import {
   ColorsContext,
   ink,
   layout as l,
   palettes,
   posterIconSize,
   reelSize,
   useColors,
} from '@/src/theme';
import {
   Button,
   Chip,
   Icon,
   Page,
   RatingValue,
   Round,
   SearchField,
   Segments,
   T,
   Tap,
} from '@/src/ui';

type Tier = keyof ProfileHighlights;
type Collection = { tier: Tier; entries: Entry[] };
const tierKeys: Tier[] = ['movieTier', 'seriesTier'];
const podium = [2, 1, 3];
const limit = 5;
const ranks: Record<Tier, { catalog: Catalog; cover: number; prompt: string }> = {
   movieTier: {
      catalog: 'Películas',
      cover: require('@/assets/film/favorites-movies.jpg'),
      prompt: '¿Cuál volverías a ver mil veces?',
   },
   seriesTier: {
      catalog: 'Series',
      cover: require('@/assets/film/favorites-series.jpg'),
      prompt: '¿Cuál te dejó con ganas de otro capítulo?',
   },
};
const modes = ['Elegir', 'Ordenar'] as const;
const shareCatalogs = ['Ambas', ...catalogs] as const;
const shareSizes = [limit, podium.length, 1];

/**
 * Presents a selectable poster for a ranking or a collection favorite.
 * @param props Selection options.
 * @param props.entry Library record for a ranking option.
 * @param props.position One-based rank or zero for an unranked option.
 * @param props.replacing Whether this ranking option is a replacement target.
 * @param props.movie Collection installment for a single choice.
 * @param props.selected Whether the installment is the draft favorite.
 * @param props.columns Number of poster columns for collection choices.
 * @param props.busy Whether saving prevents changes.
 * @param props.choose Receives the key of the chosen title.
 * @returns An accessible poster selection control.
 */
export function PickPoster(
   props: {
      busy: boolean;
      choose: (id: string) => void;
   } & (
      | { entry: Entry; position: number; replacing: boolean }
      | { movie: Film; selected: boolean; columns: number }
   )
) {
   const c = useColors();
   const { library } = useSession();
   const collection = 'movie' in props;
   const columns = collection ? props.columns : gridColumns;
   const movie = collection ? props.movie : props.entry.movie;
   const entry = collection ? library[libraryKey(movie)] : props.entry;
   const score = entry && personalRating(entry);
   const replacing = !collection && props.replacing;
   const selected = collection ? props.selected : props.position > 0;
   const label = [
      movie.title,
      movie.year,
      !collection && entry?.favorite && 'Favorita',
      score !== undefined && `Tu calificación, ${score} de 10`,
      !collection && selected && `Puesto ${props.position}`,
   ]
      .filter(Boolean)
      .join(', ');
   return (
      <Tap
         label={replacing ? 'Sustituir ' + label : label}
         checked={replacing || collection ? undefined : selected}
         selected={collection ? selected : undefined}
         disabled={props.busy}
         style={[l.favoriteOption, { width: `${100 / columns}%` }]}
         onPress={() => props.choose(libraryKey(movie))}
      >
         <CardReveal key={JSON.stringify([movie.poster, movie.backdrop])} images={1} shape="poster">
            {(settle) => (
               <View style={l.filmStatus}>
                  <View>
                     <Poster
                        movie={movie}
                        tile
                        onSettled={(result) => settle(0, result)}
                        fallback={
                           <T
                              kind="small"
                              color={ink.white}
                              style={l.favoriteFallback}
                              numberOfLines={3}
                           >
                              {movie.year || movie.title}
                           </T>
                        }
                     />
                     {collection && selected && <View style={l.favoriteSelection} />}
                     {collection ? (
                        selected && (
                           <View style={[l.row, l.posterMarks]}>
                              <View style={[l.center, l.favoritePick, l.favoriteStar]}>
                                 <Icon name="personal" size={posterIconSize} color={ink.black} />
                              </View>
                           </View>
                        )
                     ) : (
                        <View style={[l.row, l.posterMarks]}>
                           <View
                              style={[
                                 l.center,
                                 l.favoritePick,
                                 selected && { backgroundColor: c.primary },
                              ]}
                           >
                              {selected ? (
                                 <T kind="label" color={ink.white}>
                                    {props.position}
                                 </T>
                              ) : (
                                 <Icon name="plus" color={ink.white} size={posterIconSize} />
                              )}
                           </View>
                           {entry.favorite && (
                              <View style={[l.center, l.posterMark, l.favoriteMark]}>
                                 <Icon name="heartFilled" color={ink.white} size={posterIconSize} />
                              </View>
                           )}
                        </View>
                     )}
                     {score !== undefined && (
                        <View style={l.favoriteScore}>
                           <RatingValue score={score} poster="personal" />
                        </View>
                     )}
                  </View>
                  <T kind="small" numberOfLines={2} style={collection && l.favoriteOptionTitle}>
                     {movie.title}
                  </T>
                  {collection && (
                     <T kind="small" color={c.muted}>
                        {movie.year}
                     </T>
                  )}
               </View>
            )}
         </CardReveal>
      </Tap>
   );
}

/**
 * Selects library titles for one ranking without changing the journal.
 * @param props Picker options.
 * @param props.tier Ranking being edited.
 * @param props.ids Current title keys in rank order.
 * @param props.close Discards the draft.
 * @param props.save Receives the chosen title keys in order.
 * @param props.busy Whether a save is in progress.
 * @returns A searchable multi-selection sheet.
 */
function Picker({
   tier,
   ids,
   close,
   save,
   busy,
}: {
   tier: Tier;
   ids: string[];
   close: () => void;
   save: (ids: string[]) => void;
   busy: boolean;
}) {
   const { library } = useSession();
   const c = useColors();
   const { catalog } = ranks[tier];
   const [draft, setDraft] = useState(ids);
   const [replacement, setReplacement] = useState<string>();
   const [mode, setMode] = useState<(typeof modes)[number]>('Elegir');
   const [query, setQuery] = useState('');
   const [limits, setLimits] = useState(new Map<string, number>());
   const index = useMemo(() => indexLibrary(library), [library]);
   const matches = useMemo(
      () => searchLibrary(index.titles, searchPhrase(query), 'Todo', catalog),
      [index, query, catalog]
   );
   const groups = useMemo(() => favoriteGroups(matches), [matches]);
   const sections = replacement ? [{ title: '', entries: draft.map((id) => library[id]) }] : groups;
   const canReplace =
      mode === 'Elegir' &&
      draft.length === limit &&
      matches.some(({ movie }) => !draft.includes(libraryKey(movie)));

   /**
    * Adds, removes or swaps a title in the draft.
    * @param id Key of the selected library title.
    * @returns Nothing.
    */
   function choose(id: string) {
      if (replacement) {
         setDraft(draft.map((key) => (key === id ? replacement : key)));
         setReplacement(undefined);
      } else if (draft.includes(id)) {
         setDraft(draft.filter((key) => key !== id));
      } else if (draft.length === limit) {
         Keyboard.dismiss();
         setReplacement(id);
      } else {
         setDraft([...draft, id]);
      }
   }
   return (
      <Sheet
         title={replacement ? 'Sustituir' : catalog}
         close={close}
         back={replacement ? () => setReplacement(undefined) : undefined}
         selfScrolling={mode === 'Ordenar'}
         scrollKey={replacement ? 'swap' : mode + query}
         controls={
            <View style={l.favoriteTools}>
               {replacement ? (
                  <T kind="label" numberOfLines={3}>
                     ¿Qué título quieres sustituir por «{library[replacement].movie.title}»?
                  </T>
               ) : (
                  <>
                     {draft.length > 1 && (
                        <Segments options={modes} value={mode} onChange={setMode} />
                     )}
                     {mode === 'Elegir' && (
                        <SearchField
                           compact
                           label={'Buscar ' + catalog.toLowerCase()}
                           placeholder="Buscar en mi biblioteca"
                           value={query}
                           onChange={(text) => {
                              setQuery(text);
                              setLimits(new Map());
                           }}
                        />
                     )}
                  </>
               )}
            </View>
         }
         footer={
            replacement ? (
               <Button
                  title="Cancelar sustitución"
                  variant="soft"
                  onPress={() => setReplacement(undefined)}
               />
            ) : (
               <View style={l.feedback}>
                  {canReplace && (
                     <T
                        kind="small"
                        style={l.centerText}
                        color={c.muted}
                        accessibilityLiveRegion="polite"
                     >
                        Elige otro título para sustituir uno del top.
                     </T>
                  )}
                  <Button
                     title={busy ? 'Guardando…' : `Guardar selección (${draft.length}/${limit})`}
                     onPress={() => save(draft)}
                     disabled={busy}
                  />
               </View>
            )
         }
      >
         {mode === 'Ordenar' ? (
            <OrderList
               ids={draft}
               commit={(from, to) => {
                  if (busy || from === to || to < 0 || to >= draft.length) return;
                  const ordered = draft.slice();
                  ordered.splice(to, 0, ...ordered.splice(from, 1));
                  setDraft(ordered);
               }}
            />
         ) : (
            <View style={l.group}>
               {!sections.length && (
                  <T color={c.muted} accessibilityLiveRegion="polite">
                     {query
                        ? 'Sin coincidencias.'
                        : 'Todavía no hay ' + catalog.toLowerCase() + ' en tu biblioteca.'}
                  </T>
               )}
               {sections.map(({ title, entries }) => {
                  const visible = replacement
                     ? entries.length
                     : (limits.get(title) ?? shelfPageSize);
                  return (
                     <View key={title} style={l.feedback}>
                        {!!title && (
                           <View style={[l.row, l.shelfHeading]}>
                              <T kind="item" accessibilityRole="header">
                                 {title}
                              </T>
                              <View style={[l.shelfRule, { backgroundColor: c.line }]} />
                           </View>
                        )}
                        <View style={[l.wrap, l.favoriteOptions]}>
                           {entries.slice(0, visible).map((entry) => {
                              const id = libraryKey(entry.movie);
                              return (
                                 <PickPoster
                                    key={id}
                                    entry={entry}
                                    position={draft.indexOf(id) + 1}
                                    replacing={!!replacement}
                                    busy={busy}
                                    choose={choose}
                                 />
                              );
                           })}
                        </View>
                        {entries.length > visible && (
                           <View style={l.moreTitles}>
                              <Button
                                 compact
                                 variant="soft"
                                 title="Ver más"
                                 label={'Ver más en ' + title}
                                 onPress={() =>
                                    setLimits((current) =>
                                       new Map(current).set(title, visible + shelfPageSize)
                                    )
                                 }
                              />
                           </View>
                        )}
                     </View>
                  );
               })}
            </View>
         )}
      </Sheet>
   );
}

/**
 * Renders a ranked title as a detail link or a still image.
 * @param props Poster settings.
 * @param props.entry Ranked library entry.
 * @param props.position One-based rank.
 * @param props.solo Whether to feature the only selection in a shared ranking.
 * @param props.onReady Receives each rendered poster or laurel key during export.
 * @returns A medalist poster or compact title with its rank.
 */
function RankedTitle({
   entry,
   position,
   solo,
   onReady,
}: {
   entry: Entry;
   position: number;
   solo?: boolean;
   onReady?: (key: string) => void;
}) {
   const { open } = useSession();
   const c = useColors();
   const { movie } = entry;
   const id = libraryKey(movie);
   const first = position === 1;
   const medal = c.medals[position - 1];
   const ready = onReady && (() => onReady(id));
   const style = medal
      ? [
           l.favoriteMedalist,
           first && l.favoriteWinner,
           onReady && l.storyMedalist,
           onReady && first && l.storyWinner,
           solo && l.storySolo,
        ]
      : [l.row, l.fill];
   const content = (onSettled?: ArtworkSettled) =>
      medal ? (
         <>
            <View
               style={[
                  l.favoritePrint,
                  position === 2 && l.favoriteLeft,
                  position === 3 && l.favoriteRight,
               ]}
            >
               <Poster
                  movie={movie}
                  tile
                  onReady={ready}
                  onSettled={onSettled}
                  fallback={
                     <T kind="small" color={ink.white} numberOfLines={4} style={l.favoriteFallback}>
                        {movie.title}
                     </T>
                  }
               />
            </View>
            <View style={[l.favoriteCaption, onReady && l.storyCaption]}>
               <View style={l.center}>
                  <View style={[StyleSheet.absoluteFill, l.center]} aria-hidden>
                     <Icon
                        name="laurels"
                        color={medal}
                        size={first ? 60 : 48}
                        onReady={onReady && (() => onReady('medal:' + id))}
                     />
                  </View>
                  <T kind={first ? 'sheet' : 'section'} color={medal}>
                     {position}
                  </T>
               </View>
               <View style={!onReady && l.favoriteTitle}>
                  <T
                     kind={first ? 'label' : 'small'}
                     numberOfLines={onReady ? undefined : 2}
                     style={l.centerText}
                  >
                     {movie.title}
                  </T>
               </View>
            </View>
         </>
      ) : (
         <>
            <T kind="item" color={c.muted}>
               {position}
            </T>
            <Poster movie={movie} {...l.favoriteThumbnail} onReady={ready} onSettled={onSettled} />
            <T kind="small" numberOfLines={onReady ? undefined : 2} style={l.fill}>
               {movie.title}
            </T>
         </>
      );
   return onReady ? (
      <View style={style}>{content()}</View>
   ) : (
      <Tap
         label={`Puesto ${position}, ${movie.title}`}
         onPress={() => open({ name: 'Ficha', movie })}
         style={medal ? style : l.fill}
      >
         <CardReveal
            key={JSON.stringify([movie.poster, movie.backdrop])}
            images={1}
            shape={medal ? 'poster' : 'row'}
         >
            {(settle) => (
               <View style={medal ? [l.center, l.group] : l.row}>
                  {content((result) => settle(0, result))}
               </View>
            )}
         </CardReveal>
      </Tap>
   );
}

/**
 * Lays out a podium and the remaining titles in rank order.
 * @param props Ranking settings.
 * @param props.entries Selected library entries in rank order.
 * @param props.onReady Receives the key of each settled asset for a static image.
 * @returns The ranking for the screen or its export.
 */
function Ranking({ entries, onReady }: { entries: Entry[]; onReady?: (key: string) => void }) {
   const c = useColors();
   const winner = entries[0].movie;
   const track = !onReady && l.favoriteTrack;
   return (
      <View style={!onReady && l.favoriteFrame}>
         <View>
            {!onReady && (winner.poster || winner.backdrop) && (
               <View style={StyleSheet.absoluteFill} pointerEvents="none" aria-hidden>
                  <Poster movie={winner} hero blurRadius={reelSize.blur} />
                  <LinearGradient
                     colors={[c.bg, `${c.bg}88`, c.bg]}
                     locations={[0, 0.36, 0.76]}
                     style={StyleSheet.absoluteFill}
                  />
               </View>
            )}
            <View style={[track, l.favoritePodium, onReady && l.storyPodium]}>
               {podium.map((position) => {
                  const entry = entries[position - 1];
                  return entry ? (
                     <RankedTitle
                        key={libraryKey(entry.movie)}
                        entry={entry}
                        position={position}
                        solo={!!onReady && entries.length === 1}
                        onReady={onReady}
                     />
                  ) : null;
               })}
            </View>
         </View>
         {entries.length > podium.length && (
            <View style={[l.row, track, l.favoriteRunners, onReady && l.storyRunners]}>
               {entries.slice(podium.length).map((entry, index) => (
                  <RankedTitle
                     key={libraryKey(entry.movie)}
                     entry={entry}
                     position={podium.length + index + 1}
                     onReady={onReady}
                  />
               ))}
            </View>
         )}
      </View>
   );
}

/**
 * Presents a catalog's ranked posters or an illustrated invitation.
 * @param props Collection settings.
 * @param props.tier Ranking to display.
 * @param props.entries Saved library entries in rank order.
 * @param props.available Whether this catalog has saved titles.
 * @param props.edit Opens this catalog's selection sheet.
 * @returns One editable gallery.
 */
function Gallery({
   tier,
   entries,
   available,
   edit,
}: Collection & {
   available: boolean;
   edit: () => void;
}) {
   const { connected, selectTab } = useSession();
   const c = useColors();
   const { catalog, cover, prompt } = ranks[tier];
   const category = catalog.toLowerCase();
   const hasTitles = entries.length > 0;
   return (
      <View style={l.feedback}>
         <View style={l.between}>
            <T kind="section" accessibilityRole="header">
               {catalog}
            </T>
            {hasTitles && (
               <Round
                  name="podium"
                  label={'Editar ' + category}
                  appearance="plain"
                  onPress={edit}
               />
            )}
         </View>
         {hasTitles ? (
            <Ranking entries={entries} />
         ) : (
            <View style={l.favoriteInvitation}>
               <View style={l.favoriteFrame}>
                  <Image source={cover} style={l.favoriteStill} contentFit="cover" />
                  <LinearGradient
                     colors={[c.bg, `${c.bg}00`, `${c.bg}00`, c.bg]}
                     locations={[0, 0.18, 0.64, 1]}
                     style={StyleSheet.absoluteFill}
                  />
               </View>
               <T style={l.centerText} color={c.muted}>
                  {available ? prompt : `Guarda ${category} en tu biblioteca para crear tu top.`}
               </T>
               {available ? (
                  <Button compact title={'Elegir ' + category} onPress={edit} />
               ) : (
                  connected && (
                     <Button compact title="Explorar" onPress={() => selectTab('Explorar')} />
                  )
               )}
            </View>
         )}
      </View>
   );
}

/**
 * Selects the catalogs and ranks for a favorites image.
 * @param props Share settings.
 * @param props.collections Nonempty rankings captured when opening the sheet.
 * @param props.close Dismisses the sheet without modifying the saved rankings.
 * @returns The export controls and the selected rankings.
 */
function FavoriteShare({ collections, close }: { collections: Collection[]; close: () => void }) {
   const [catalog, setCatalog] = useState<(typeof shareCatalogs)[number]>(
      collections.length > 1 ? 'Ambas' : ranks[collections[0].tier].catalog
   );
   const [size, setSize] = useState(limit);
   const selected = collections.filter(
      ({ tier }) => catalog === 'Ambas' || ranks[tier].catalog === catalog
   );
   const longest = Math.max(...selected.map(({ entries }) => entries.length));
   const options = shareSizes.filter((option) => option === limit || option < longest);
   const count = options.includes(size) ? size : limit;
   const visible = selected.map(({ tier, entries }) => ({
      tier,
      entries: entries.slice(0, count),
   }));
   const category = catalog === 'Ambas' ? '' : catalog === 'Películas' ? '-peliculas' : '-series';
   const filename = 'favoritos' + category + (count === limit ? '' : '-top' + count);
   const controls = (collections.length > 1 || options.length > 1) && (
      <View style={l.favoriteTools}>
         {collections.length > 1 && (
            <Segments options={shareCatalogs} value={catalog} onChange={setCatalog} />
         )}
         {options.length > 1 && (
            <View style={l.wrap}>
               {options.map((option) => (
                  <Chip
                     key={option}
                     title={option === limit ? 'Lista completa' : `Top ${option}`}
                     active={option === count}
                     onPress={() => setSize(option)}
                     compact
                     onSurface
                  />
               ))}
            </View>
         )}
      </View>
   );
   return (
      <ImageShare
         title="Compartir favoritos"
         heading="Mis favoritos"
         filename={filename}
         controls={controls}
         assetCount={visible.reduce(
            (total, { entries }) =>
               total + entries.length + Math.min(entries.length, podium.length),
            0
         )}
         close={close}
      >
         {(onReady) => (
            <ColorsContext.Provider value={palettes.dark}>
               <View style={l.favoritesContent}>
                  {visible.map(({ tier, entries }) => (
                     <View key={tier}>
                        <T kind="item" color={ink.ice}>
                           {ranks[tier].catalog}
                        </T>
                        <Ranking entries={entries} onReady={onReady} />
                     </View>
                  ))}
               </View>
            </ColorsContext.Provider>
         )}
      </ImageShare>
   );
}

/**
 * Displays both personal rankings. Takes no inputs.
 * @returns The editable favorites screen.
 */
export function Favorites() {
   const s = useSession();
   const [picker, setPicker] = useState<Tier>();
   const [snapshot, setSnapshot] = useState<Collection[]>();
   const [busy, setBusy] = useState(false);
   const { collections, media } = useMemo(() => {
      const { titles, media } = indexLibrary(s.library);
      const active = new Set(titles.map(({ entry }) => libraryKey(entry.movie)));
      return {
         media,
         collections: tierKeys.map((tier) => ({
            tier,
            entries: s.profileHighlights[tier]
               .filter((id) => active.has(id))
               .slice(0, limit)
               .map((id) => s.library[id]),
         })),
      };
   }, [s.library, s.profileHighlights]);
   const selected = collections.find(({ tier }) => tier === picker);
   const populated = collections.filter(({ entries }) => entries.length);

   /**
    * Publishes one saved ranking and keeps the prior order on failure.
    * @param tier Ranking to change.
    * @param ids Selected library keys in display order.
    * @returns A promise that settles after save feedback.
    */
   async function save(tier: Tier, ids: string[]) {
      if (busy) return;
      setBusy(true);
      try {
         await saveTier(tier, ids);
         s.setProfileHighlights({ ...s.profileHighlights, [tier]: ids });
         setPicker(undefined);
      } catch {
         notify('No se pudieron guardar tus favoritos', 'Vuelve a intentarlo.');
      } finally {
         setBusy(false);
      }
   }
   return (
      <Page>
         <View style={l.favoritesContent}>
            <View style={l.row}>
               <Round name="back" label="Volver" onPress={s.back} />
               <T kind="sheet" accessibilityRole="header" style={l.fill}>
                  Mis favoritos
               </T>
               {populated.length > 0 && (
                  <Round
                     name="share"
                     label="Compartir favoritos"
                     onPress={() => setSnapshot(populated)}
                  />
               )}
            </View>
            {collections.map(({ tier, entries }) => (
               <Gallery
                  key={tier}
                  tier={tier}
                  entries={entries}
                  available={media.has(ranks[tier].catalog)}
                  edit={() => setPicker(tier)}
               />
            ))}
         </View>
         {selected && (
            <Picker
               tier={selected.tier}
               ids={selected.entries.map(({ movie }) => libraryKey(movie))}
               close={() => setPicker(undefined)}
               busy={busy}
               save={(ids) => void save(selected.tier, ids)}
            />
         )}
         {snapshot && <FavoriteShare collections={snapshot} close={() => setSnapshot(undefined)} />}
      </Page>
   );
}
