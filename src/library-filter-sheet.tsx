import { useEffect, useRef, useState } from 'react';
import { Keyboard, TextInput, View } from 'react-native';

import { GenreChoices, titleCount } from '@/src/collection';
import {
   defaultLibraryFilter,
   filterNameLimit,
   type LibraryFilter,
   libraryRatings,
   type SavedLibraryFilter,
} from '@/src/library';
import { normalize } from '@/src/model';
import { lists } from '@/src/session';
import { Sheet } from '@/src/sheets';
import { loadLibraryFilters, saveLibraryFilters } from '@/src/storage';
import { layout as l, useColors } from '@/src/theme';
import { Button, Chip, Round, Segments, T, Tap } from '@/src/ui';

type Editor = { kind: 'create' } | { kind: 'delete'; name: string };

/**
 * Previews and manages filters applied to the personal library.
 * @param props Filter sheet options.
 * @param props.genres Genres available in the library.
 * @param props.media Media types available in the library.
 * @param props.initial Current library selection.
 * @param props.countFor Counts titles matching the supplied selection and current search.
 * @param props.close Dismisses pending changes.
 * @param props.apply Receives the selection to apply.
 * @returns A bottom sheet with saved filters and draft controls.
 */
export function LibraryFilterSheet({
   genres,
   media,
   initial,
   countFor,
   close,
   apply,
}: {
   genres: string[];
   media: readonly NonNullable<LibraryFilter['media']>[];
   initial: LibraryFilter;
   countFor: (filter: LibraryFilter) => number;
   close: () => void;
   apply: (filter: LibraryFilter) => void;
}) {
   const c = useColors();
   const [draft, setDraft] = useState(initial);
   const [saved, setSaved] = useState<SavedLibraryFilter[]>();
   const [editor, setEditor] = useState<Editor>();
   const [name, setName] = useState('');
   const [error, setError] = useState<string>();
   const [readingFailed, setReadingFailed] = useState(false);
   const [readingAttempt, setReadingAttempt] = useState(0);
   const [busy, setBusy] = useState(false);
   const writing = useRef(false);
   const hasFilters =
      draft.list !== 'Todo' || !!draft.media || draft.genres.length > 0 || draft.rating !== 'Todas';
   const count = countFor(draft);
   const normalizedName = normalize(name);
   const duplicate =
      !!normalizedName && saved?.some((item) => normalize(item.name) === normalizedName);
   const genreOptions = [...new Set([...genres, ...draft.genres])];
   const mediaOptions = draft.media ? [...new Set([...media, draft.media])] : media;

   useEffect(() => {
      let current = true;
      loadLibraryFilters().then(
         (filters) => {
            if (current) setSaved(filters);
         },
         () => {
            if (current) setReadingFailed(true);
         }
      );
      return () => {
         current = false;
      };
   }, [readingAttempt]);

   /**
    * Dismisses the preset form and restores the current draft. Takes no inputs.
    * @returns Nothing.
    */
   function back() {
      if (writing.current) return;
      Keyboard.dismiss();
      setEditor(undefined);
      setName('');
      setError(undefined);
   }

   /**
    * Confirms preset creation or removal and preserves the editor if storage fails. Takes no inputs.
    * @returns A promise that settles after the save attempt.
    */
   async function confirm() {
      if (!saved || !editor || writing.current) return;
      if (editor.kind === 'create' && (!normalizedName || duplicate)) return;
      const next =
         editor.kind === 'create'
            ? [...saved, { name: name.trim(), filter: draft }]
            : saved.filter((item) => item.name !== editor.name);
      writing.current = true;
      setBusy(true);
      setError(undefined);
      try {
         await saveLibraryFilters(next);
         setSaved(next);
         setEditor(undefined);
         setName('');
         Keyboard.dismiss();
      } catch {
         setError('No pudimos guardar el cambio. Vuelve a intentarlo.');
      } finally {
         writing.current = false;
         setBusy(false);
      }
   }

   return (
      <Sheet
         title={
            editor?.kind === 'create'
               ? 'Guardar filtro'
               : editor?.kind === 'delete'
                 ? 'Eliminar filtro'
                 : 'Filtros'
         }
         back={editor ? back : undefined}
         close={() => {
            if (!writing.current) close();
         }}
         footer={
            editor ? (
               <View style={l.feedback}>
                  {error && (
                     <T color={c.danger} accessibilityRole="alert">
                        {error}
                     </T>
                  )}
                  <Button
                     title={editor.kind === 'create' ? 'Guardar' : 'Eliminar'}
                     danger={editor.kind === 'delete'}
                     disabled={
                        busy || (editor.kind === 'create' && (!normalizedName || !!duplicate))
                     }
                     onPress={() => void confirm()}
                  />
               </View>
            ) : (
               <View style={l.row}>
                  {hasFilters && (
                     <View style={l.filterReset}>
                        <Button
                           title="Limpiar"
                           variant="soft"
                           onPress={() => setDraft(defaultLibraryFilter)}
                        />
                     </View>
                  )}
                  <Button
                     title={
                        count
                           ? 'Ver ' +
                             (draft.media === 'Sagas'
                                ? count === 1
                                   ? '1 saga'
                                   : count + ' sagas'
                                : titleCount(count))
                           : 'Aplicar filtros'
                     }
                     onPress={() => apply(draft)}
                  />
               </View>
            )
         }
      >
         {editor?.kind === 'create' ? (
            <View style={l.feedback}>
               <T kind="label">Nombre del filtro</T>
               <TextInput
                  accessibilityLabel="Nombre del filtro"
                  style={[l.field, { color: c.text, backgroundColor: c.bg }]}
                  placeholder="Ej. Ciencia ficción pendiente"
                  placeholderTextColor={c.muted}
                  maxLength={filterNameLimit}
                  value={name}
                  onChangeText={setName}
                  onSubmitEditing={() => void confirm()}
                  returnKeyType="done"
                  editable={!busy}
                  autoFocus
               />
               {duplicate && (
                  <T color={c.danger} accessibilityLiveRegion="polite">
                     Ya tienes un filtro con ese nombre.
                  </T>
               )}
            </View>
         ) : editor?.kind === 'delete' ? (
            <T>¿Eliminar el filtro «{editor.name}»?</T>
         ) : (
            <View style={l.filterSections}>
               <View style={l.feedback}>
                  <View style={[l.row, l.between]}>
                     <T kind="item" accessibilityRole="header" style={l.fill}>
                        Filtros guardados
                     </T>
                     {!!saved && (
                        <Button
                           compact
                           title="Guardar filtro"
                           variant="soft"
                           disabled={!hasFilters}
                           onPress={() => setEditor({ kind: 'create' })}
                        />
                     )}
                  </View>
                  {readingFailed && (
                     <View style={l.feedback}>
                        <T color={c.muted} accessibilityRole="alert">
                           No pudimos cargar tus filtros guardados.
                        </T>
                        <Button
                           compact
                           title="Reintentar"
                           variant="soft"
                           onPress={() => {
                              setReadingFailed(false);
                              setReadingAttempt((attempt) => attempt + 1);
                           }}
                        />
                     </View>
                  )}
                  {saved?.map(({ name, filter }) => (
                     <View
                        key={name}
                        style={[
                           l.row,
                           l.choiceRow,
                           { backgroundColor: draft === filter ? c.soft : c.bg },
                        ]}
                     >
                        <Tap
                           style={[l.fill, l.fieldAction]}
                           label={`Cargar filtro ${name}`}
                           selected={draft === filter}
                           onPress={() => setDraft(filter)}
                        >
                           <T kind="label" numberOfLines={1}>
                              {name}
                           </T>
                        </Tap>
                        <Round
                           name="close"
                           label={`Eliminar filtro ${name}`}
                           appearance="plain"
                           onPress={() => setEditor({ kind: 'delete', name })}
                        />
                     </View>
                  ))}
               </View>
               {!!mediaOptions.length && (
                  <View style={l.feedback}>
                     <T kind="item" accessibilityRole="header">
                        Tipo de título
                     </T>
                     <View style={l.wrap}>
                        {mediaOptions.map((item) => (
                           <Chip
                              key={item}
                              title={item}
                              active={draft.media === item}
                              compact
                              onSurface
                              onPress={() =>
                                 setDraft({
                                    ...draft,
                                    media: draft.media === item ? undefined : item,
                                 })
                              }
                           />
                        ))}
                     </View>
                  </View>
               )}
               <View style={l.feedback}>
                  <T kind="item" accessibilityRole="header">
                     Lista
                  </T>
                  <View style={l.wrap}>
                     {lists
                        .filter((list) => list !== 'Todo')
                        .map((list) => (
                           <Chip
                              key={list}
                              title={list}
                              active={draft.list === list}
                              compact
                              onSurface
                              onPress={() =>
                                 setDraft({ ...draft, list: draft.list === list ? 'Todo' : list })
                              }
                           />
                        ))}
                  </View>
               </View>
               <View style={l.feedback}>
                  <T kind="item" accessibilityRole="header">
                     Mi calificación
                  </T>
                  <Segments
                     options={libraryRatings}
                     value={draft.rating}
                     onChange={(rating) => setDraft({ ...draft, rating })}
                  />
               </View>
               {!!genreOptions.length && (
                  <GenreChoices
                     genres={genreOptions}
                     value={draft.genres}
                     onChange={(selection) => setDraft({ ...draft, genres: selection })}
                  />
               )}
            </View>
         )}
      </Sheet>
   );
}
