import { File as LocalFile, Paths } from 'expo-file-system';
import { shareAsync } from 'expo-sharing';
import { useRef, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { z } from 'zod';

import { type Library, librarySchema } from '@/src/model';
import { useSession } from '@/src/session';
import { mergeLibraries } from '@/src/storage';
import { layout as l, useColors } from '@/src/theme';
import { Button, Icon, type IconName, Page, T } from '@/src/ui';

const filename = 'Peliss.json';
const mime = 'application/json';
const backupSchema = z.union([
   z.object({ version: z.literal(1), library: librarySchema }).transform(({ library }) => library),
   librarySchema,
]);

/**
 * Summarizes the visible library data included in a backup.
 * @param library Current library snapshot.
 * @returns An icon and count for each nonempty library list.
 */
function summarizeLibrary(library: Library) {
   const entries = Object.values(library);
   const lists: { title: string; icon: IconName; count: number }[] = [
      {
         title: 'Películas vistas',
         icon: 'check',
         count: entries.filter(({ viewing }) => viewing).length,
      },
      { title: 'Series', icon: 'series', count: entries.filter(({ progress }) => progress).length },
      {
         title: 'Por ver',
         icon: 'bookmark',
         count: entries.filter(({ pending }) => pending).length,
      },
      {
         title: 'Favoritas',
         icon: 'heart',
         count: entries.filter(({ favorite }) => favorite).length,
      },
   ];
   return lists.filter(({ count }) => count > 0);
}

/**
 * Reads a versioned Peliss backup or a legacy library snapshot.
 * @param contents The selected backup's text.
 * @returns The validated library, or null for an invalid backup.
 */
export function parseBackup(contents: string): Library | null {
   try {
      const result = backupSchema.safeParse(JSON.parse(contents.replace(/^\uFEFF/, '')));
      return result.success ? result.data : null;
   } catch (error) {
      if (error instanceof SyntaxError) return null;
      throw error;
   }
}

/**
 * Offers a file download in the browser or opens the system share sheet.
 * @param library Movies and personal records to export.
 * @returns A promise for handing off the file.
 */
async function exportLibrary(library: Library) {
   const contents = JSON.stringify({ version: 1, library }, null, 2);
   if (Platform.OS !== 'web') {
      const file = new LocalFile(Paths.cache, filename);
      file.create({ overwrite: true });
      file.write(contents);
      await shareAsync(file.uri, { mimeType: mime, dialogTitle: 'Exportar datos de Peliss' });
      return;
   }
   const url = URL.createObjectURL(new Blob([contents], { type: mime }));
   const link = document.createElement('a');
   link.href = url;
   link.download = filename;
   link.click();
   setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Imports and exports a local copy of the movie library. Takes no inputs.
 * @returns Library backup controls.
 */
export function Backup() {
   const s = useSession();
   const c = useColors();
   const input = useRef<HTMLInputElement>(null);
   const busy = useRef(false);
   const [operation, setOperation] = useState<'import' | 'export'>();
   const [feedback, setFeedback] = useState<{ text: string; error?: boolean }>();
   const lists = summarizeLibrary(s.library);
   const canExport = lists.length > 0;

   /**
    * Opens or processes a file selected for import.
    * @param webFile Optional file selected using the browser picker.
    * @returns A promise for the import.
    */
   async function importFile(webFile?: File) {
      if (busy.current) return;
      if (Platform.OS === 'web' && !webFile) {
         input.current?.click();
         return;
      }
      busy.current = true;
      setOperation('import');
      setFeedback(undefined);
      try {
         const picked = webFile ? undefined : await LocalFile.pickFileAsync({});
         const file = webFile ?? picked?.result;
         if (!file) return;
         const library = parseBackup(await file.text());
         if (!library) {
            setFeedback({ text: 'Elige un archivo de respaldo válido de Peliss.', error: true });
            return;
         }
         await s.commit((current) => mergeLibraries(current, library));
         setFeedback({ text: 'Biblioteca importada.' });
      } catch {
         setFeedback({
            text: 'No pudimos importar la biblioteca. Inténtalo de nuevo.',
            error: true,
         });
      } finally {
         busy.current = false;
         setOperation(undefined);
      }
   }

   /**
    * Creates a file when the library contains saved movies. Takes no inputs.
    * @returns A promise for the export.
    */
   async function exportFile() {
      if (!canExport || busy.current) return;
      busy.current = true;
      setOperation('export');
      setFeedback(undefined);
      try {
         await exportLibrary(s.library);
         if (Platform.OS === 'web') setFeedback({ text: 'Copia lista para descargar.' });
      } catch {
         setFeedback({
            text: 'No pudimos exportar la biblioteca. Inténtalo de nuevo.',
            error: true,
         });
      } finally {
         busy.current = false;
         setOperation(undefined);
      }
   }

   return (
      <Page title="Copias de seguridad" back={s.back}>
         <View style={{ gap: l.panel.padding, marginTop: l.row.gap }}>
            {canExport ? (
               <View style={l.feedback}>
                  <T kind="item" accessibilityRole="header">
                     Contenido de la copia
                  </T>
                  <View
                     style={{
                        backgroundColor: c.surface,
                        borderRadius: l.field.borderRadius,
                        paddingHorizontal: l.field.paddingHorizontal,
                     }}
                  >
                     {lists.map(({ title, icon, count }, index) => (
                        <View
                           key={title}
                           style={[
                              l.row,
                              { minHeight: l.action.minHeight },
                              index > 0 && {
                                 borderTopWidth: StyleSheet.hairlineWidth,
                                 borderColor: c.line,
                              },
                           ]}
                        >
                           <Icon name={icon} size={20} color={c.muted} />
                           <T kind="label" style={l.fill}>
                              {title}
                           </T>
                           <T kind="item" style={{ fontVariant: ['tabular-nums'] }}>
                              {count.toLocaleString('es-MX')}
                           </T>
                        </View>
                     ))}
                  </View>
               </View>
            ) : (
               <T color={c.muted}>Tu biblioteca está vacía.</T>
            )}
            <View style={l.feedback}>
               {canExport && (
                  <Button
                     title={operation === 'export' ? 'Exportando…' : 'Exportar biblioteca'}
                     disabled={!!operation}
                     onPress={exportFile}
                  />
               )}
               <Button
                  title={operation === 'import' ? 'Importando…' : 'Importar una copia'}
                  variant={canExport ? 'quiet' : 'primary'}
                  disabled={!!operation}
                  onPress={() => importFile()}
               />
               {feedback && (
                  <T
                     accessibilityRole={feedback.error ? 'alert' : undefined}
                     accessibilityLiveRegion="polite"
                     color={feedback.error ? c.danger : c.muted}
                     style={{ textAlign: 'center' }}
                  >
                     {feedback.text}
                  </T>
               )}
            </View>
         </View>
         {Platform.OS === 'web' && (
            <input
               ref={input}
               type="file"
               accept=".json,application/json"
               hidden
               onChange={({ currentTarget }) => {
                  const file = currentTarget.files?.[0];
                  currentTarget.value = '';
                  if (file) void importFile(file);
               }}
            />
         )}
      </Page>
   );
}
