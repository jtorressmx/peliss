import { type ReactNode, useEffect, useState } from 'react';
import { SectionList, View } from 'react-native';

import { savedTitleGroup } from '@/src/catalog-cache';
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
 * @param props.currentTitle Library key of the title that opened the picker.
 * @param props.summary Renders a result for the supplied title.
 * @param props.choose Receives the selected title.
 * @param props.close Dismisses the picker without selection.
 * @returns A searchable title sheet.
 */
export function TitlePicker({
   person,
   currentTitle,
   summary,
   choose,
   close,
}: {
   person: Person;
   currentTitle: string;
   summary: (movie: Film) => ReactNode;
   choose: (movie: Film) => void;
   close: () => void;
}) {
   const { connected, credential, library } = useSession();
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
   const catalog = current?.items ?? savedTitleGroup('person', person.id) ?? [];
   const creditKeys = new Set(catalog.map(libraryKey));
   const favorites = Object.values(library)
      .filter(
         ({ movie, favorite, liked }) =>
            (favorite || liked) &&
            (creditKeys.has(libraryKey(movie)) ||
               [movie.directors, movie.writers, movie.actors].some((people) =>
                  people?.some(({ id }) => id === person.id)
               ))
      )
      .map(({ movie }) => movie)
      .sort((a, b) => b.year.localeCompare(a.year));
   const favoriteKeys = new Set(favorites.map(libraryKey));
   const sections = [
      { title: 'Me gustan en mi biblioteca', data: favorites },
      {
         title: 'Filmografía',
         data: catalog.filter((movie) => !favoriteKeys.has(libraryKey(movie))),
      },
   ]
      .map(({ title, data }) => ({
         title,
         data: data.filter(
            (item) =>
               libraryKey(item) !== currentTitle &&
               normalize([item.title, item.originalTitle, item.year].join(' ')).includes(term)
         ),
      }))
      .filter(({ data }) => data.length > 0);
   return (
      <Sheet
         title={person.name}
         close={close}
         compact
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
         <SectionList
            key={query}
            style={l.fill}
            sections={sections}
            keyExtractor={libraryKey}
            keyboardShouldPersistTaps="handled"
            stickySectionHeadersEnabled={false}
            showsVerticalScrollIndicator={false}
            ItemSeparatorComponent={() => <View style={l.librarySeparator} />}
            renderSectionHeader={({ section }) => (
               <View style={l.favoriteTools}>
                  <T kind="label" accessibilityRole="header">
                     {section.title}
                  </T>
               </View>
            )}
            SectionSeparatorComponent={() => <View style={l.librarySeparator} />}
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
