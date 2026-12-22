import { type ReactNode, useEffect, useState } from 'react';
import { FlatList, View } from 'react-native';

import { Loading } from '@/src/loading';
import { type Film, libraryKey, normalize, type Person } from '@/src/model';
import { useSession } from '@/src/session';
import { Sheet } from '@/src/sheets';
import { layout as l, useColors } from '@/src/theme';
import { personTitles } from '@/src/tmdb';
import { Button, SearchField, T, Tap } from '@/src/ui';

/**
 * Filters a person's filmography by title or year.
 * @param props Picker options.
 * @param props.person Credit to explore.
 * @param props.summary Renders a result for the supplied title.
 * @param props.choose Receives the selected title.
 * @param props.close Dismisses the picker without selection.
 * @returns A searchable title sheet.
 */
export function TitlePicker({
   person,
   summary,
   choose,
   close,
}: {
   person: Person;
   summary: (movie: Film) => ReactNode;
   choose: (movie: Film) => void;
   close: () => void;
}) {
   const { connected, credential } = useSession();
   const c = useColors();
   const [query, setQuery] = useState('');
   const [attempt, retry] = useState(0);

   const [response, setResponse] = useState<{ attempt: number; items?: Film[] }>();
   const current = response?.attempt === attempt ? response : undefined;
   const status = !connected || current?.items ? 'ready' : current ? 'error' : 'loading';
   useEffect(() => {
      if (!connected) return;
      const controller = new AbortController();
      const { signal } = controller;
      personTitles(credential, person.id, signal).then(
         (items) => {
            if (!signal.aborted) setResponse({ attempt, items });
         },
         () => {
            if (!signal.aborted) setResponse({ attempt });
         }
      );
      return () => controller.abort();
   }, [connected, credential, person.id, attempt]);
   const term = normalize(query);
   const matches =
      current?.items?.filter((item) =>
         normalize([item.title, item.originalTitle, item.year].join(' ')).includes(term)
      ) ?? [];
   return (
      <Sheet
         title={person.name}
         close={close}
         selfScrolling
         controls={
            <View style={l.favoriteTools}>
               <SearchField
                  compact
                  label="Buscar título"
                  placeholder="Filtrar por título o año"
                  value={query}
                  onChange={setQuery}
               />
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
            data={matches}
            keyExtractor={libraryKey}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={l.group}
            ListEmptyComponent={
               status === 'loading' ? (
                  <Loading label="Cargando filmografía" preview="list" rows={3} />
               ) : status === 'ready' ? (
                  <T color={c.muted}>
                     {!connected ? 'Conéctate para explorar estos títulos.' : 'Sin resultados.'}
                  </T>
               ) : undefined
            }
            renderItem={({ item }) => <Tap onPress={() => choose(item)}>{summary(item)}</Tap>}
         />
      </Sheet>
   );
}
