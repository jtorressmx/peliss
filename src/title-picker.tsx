import { type ReactNode, useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, View } from 'react-native';

import { type Film, libraryKey, normalize, type Person } from '@/src/model';
import { useSession } from '@/src/session';
import { Sheet } from '@/src/sheets';
import { layout as l, useColors } from '@/src/theme';
import { findMovies, relatedTitles } from '@/src/tmdb';
import { Button, SearchField, T, Tap } from '@/src/ui';

/**
 * Searches the library and catalog or filters related titles.
 * @param props Picker options.
 * @param props.movie Source title for discovery.
 * @param props.person Credit to explore.
 * @param props.exclude Keys already in the group.
 * @param props.summary Renders a result for the supplied title.
 * @param props.choose Receives the selected title.
 * @param props.close Dismisses the picker without selection.
 * @returns A searchable title sheet.
 */
export function TitlePicker({
   movie,
   person,
   exclude,
   summary,
   choose,
   close,
}: {
   movie?: Film;
   person?: Person;
   exclude?: Set<string>;
   summary: (movie: Film) => ReactNode;
   choose: (movie: Film) => void;
   close: () => void;
}) {
   const { library, connected, credential } = useSession();
   const c = useColors();
   const [query, setQuery] = useState('');
   const [attempt, retry] = useState(0);

   const search = movie ? '' : query.trim();
   const enabled = !!(connected && credential && (movie || search));
   const [response, setResponse] = useState<{ search: string; attempt: number; items?: Film[] }>();
   const current =
      enabled && response?.search === search && response.attempt === attempt ? response : undefined;
   const results = current?.items ?? [];
   const status = !enabled || current?.items ? 'ready' : current ? 'error' : 'loading';
   useEffect(() => {
      if (!enabled) return;
      const controller = new AbortController();
      const { signal } = controller;

      const timer = setTimeout(
         () => {
            const request = movie
               ? relatedTitles(credential, movie, person?.id, signal)
               : findMovies(credential, search, [], undefined, { signal });
            request.then(
               (items) => {
                  if (signal.aborted) return;
                  setResponse({ search, attempt, items });
               },
               () => {
                  if (!signal.aborted) setResponse({ search, attempt });
               }
            );
         },
         movie ? 0 : 350
      );
      return () => {
         clearTimeout(timer);
         controller.abort();
      };
   }, [movie, person, search, enabled, credential, attempt]);
   const matches = new Map<string, Film>();
   const term = normalize(query);
   for (const item of movie ? results : Object.values(library).map((entry) => entry.movie)) {
      if (normalize([item.title, item.originalTitle, item.year].join(' ')).includes(term))
         matches.set(libraryKey(item), item);
   }
   if (!movie)
      for (const item of results)
         if (!matches.has(libraryKey(item))) matches.set(libraryKey(item), item);
   exclude?.forEach((key) => matches.delete(key));
   const title = person?.name ?? 'Añadir título';
   return (
      <Sheet
         title={title}
         close={close}
         selfScrolling
         controls={
            <View style={l.favoriteTools}>
               <SearchField
                  compact
                  label="Buscar título"
                  placeholder={
                     movie
                        ? 'Filtrar por título o año'
                        : connected
                          ? 'Buscar película o serie'
                          : 'Buscar en mi biblioteca'
                  }
                  value={query}
                  onChange={setQuery}
               />
               {status === 'loading' && <ActivityIndicator color={c.accent} />}
               {status === 'error' && (
                  <Button
                     variant="soft"
                     title="No se pudo cargar. Reintentar"
                     onPress={() => retry((n) => n + 1)}
                  />
               )}
            </View>
         }
      >
         <FlatList
            key={query}
            data={[...matches.values()]}
            keyExtractor={libraryKey}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={l.group}
            ListEmptyComponent={
               status === 'ready' ? (
                  <T color={c.muted}>
                     {!connected && movie
                        ? 'Conéctate para explorar estos títulos.'
                        : !movie && !term
                          ? 'Busca un título para añadirlo a la saga.'
                          : 'Sin resultados.'}
                  </T>
               ) : undefined
            }
            renderItem={({ item }) => <Tap onPress={() => choose(item)}>{summary(item)}</Tap>}
         />
      </Sheet>
   );
}
