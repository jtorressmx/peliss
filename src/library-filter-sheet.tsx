import { useState } from 'react';
import { View } from 'react-native';

import { GenreChoices, titleCount } from '@/src/collection';
import { defaultLibraryFilter, type LibraryFilter } from '@/src/library';
import { compareTags, normalize } from '@/src/model';
import { Sheet } from '@/src/sheets';
import { layout as l, useColors } from '@/src/theme';
import { Button, Chip, T } from '@/src/ui';

/**
 * Previews temporary filters applied to the personal library.
 * @param props Filter sheet options.
 * @param props.genres Genres available in the library.
 * @param props.tags Personal labels available in the library.
 * @param props.initial Current library selection.
 * @param props.countFor Counts titles matching the supplied selection and current search.
 * @param props.collections Whether the result count refers to saved collections.
 * @param props.close Dismisses pending changes.
 * @param props.apply Receives the selection to apply.
 * @returns A bottom sheet for tags and genres.
 */
export function LibraryFilterSheet({
   genres,
   tags,
   initial,
   countFor,
   collections = false,
   close,
   apply,
}: {
   genres: string[];
   tags: string[];
   initial: LibraryFilter;
   countFor: (filter: LibraryFilter) => number;
   collections?: boolean;
   close: () => void;
   apply: (filter: LibraryFilter) => void;
}) {
   const c = useColors();
   const [draft, setDraft] = useState(initial);
   const canClear = !!(draft.tags.length || draft.genres.length);
   const count = countFor(draft);
   const resultLabel = collections
      ? `${count} ${count === 1 ? 'colección' : 'colecciones'}`
      : titleCount(count);
   const genreOptions = [...new Set([...genres, ...draft.genres])];
   const tagOptions = [
      ...new Map([...tags, ...draft.tags].map((tag) => [normalize(tag), tag])).values(),
   ].sort(compareTags);
   return (
      <Sheet
         title="Filtros"
         close={close}
         footer={
            <View style={l.row}>
               {canClear && (
                  <View style={l.filterReset}>
                     <Button
                        title="Limpiar"
                        variant="soft"
                        onPress={() => setDraft(defaultLibraryFilter)}
                     />
                  </View>
               )}
               <Button
                  title={count ? 'Ver ' + resultLabel : 'Aplicar filtros'}
                  onPress={() => apply(draft)}
               />
            </View>
         }
      >
         <View style={l.filterSections}>
            <View style={l.feedback}>
               <T kind="item" accessibilityRole="header">
                  Etiquetas
               </T>
               {tagOptions.length ? (
                  <View style={l.wrap}>
                     {tagOptions.map((tag) => {
                        const key = normalize(tag);
                        const selected = draft.tags.some((item) => normalize(item) === key);
                        return (
                           <Chip
                              key={key}
                              onSurface
                              compact
                              title={tag}
                              active={selected}
                              onPress={() =>
                                 setDraft({
                                    ...draft,
                                    tags: selected
                                       ? draft.tags.filter((item) => normalize(item) !== key)
                                       : [...draft.tags, tag],
                                 })
                              }
                           />
                        );
                     })}
                  </View>
               ) : (
                  <T color={c.muted}>Las etiquetas que añadas a tus registros aparecerán aquí.</T>
               )}
            </View>
            {!!genreOptions.length && (
               <GenreChoices
                  genres={genreOptions}
                  value={draft.genres}
                  onChange={(selection) => setDraft({ ...draft, genres: selection })}
               />
            )}
         </View>
      </Sheet>
   );
}
