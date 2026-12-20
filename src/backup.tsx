import { File as LocalFile, Paths } from 'expo-file-system';
import { shareAsync } from 'expo-sharing';
import { useRef, useState } from 'react';
import { Platform, View } from 'react-native';
import { z } from 'zod';

import { type Library, librarySchema } from '@/src/model';
import { useSession } from '@/src/session';
import { Sheet } from '@/src/sheets';
import { layout as l, useColors } from '@/src/theme';
import { Button, Icon, Page, Segments, T, Tap } from '@/src/ui';

const filename = 'Peliss.json';
const mime = 'application/json';
const backupSchema = z.union([
   z.object({ version: z.literal(1), library: librarySchema }).transform(({ library }) => library),
   librarySchema,
]);
const sections = [
   { field: 'viewing', title: 'Películas vistas' },
   { field: 'progress', title: 'Progreso de series' },
   { field: 'pending', title: 'Por ver' },
   { field: 'favorite', title: 'Favoritas' },
] as const;
const exportModes = ['Todo', 'Por listas'] as const;
const importModes = ['Añadir', 'Reemplazar'] as const;
type Section = (typeof sections)[number]['field'];
type ExportMode = (typeof exportModes)[number];
type ImportMode = (typeof importModes)[number];
type Feedback = { text: string; error?: boolean };

/**
 * Builds a library snapshot restricted to the selected sections.
 * @param library The current library.
 * @param selected Sections to include.
 * @returns A snapshot with selected list memberships and records.
 */
function selectSections(library: Library, selected: ReadonlySet<Section>): Library {
   const snapshot: Library = {};
   for (const [id, { movie, updated, viewing, progress, pending, favorite }] of Object.entries(
      library
   )) {
      const entry = {
         movie,
         updated,
         viewing: selected.has('viewing') ? viewing : undefined,
         progress: selected.has('progress') ? progress : undefined,
         pending: selected.has('pending') && pending,
         favorite: selected.has('favorite') && favorite,
      };
      if (entry.viewing || entry.progress || entry.pending || entry.favorite) snapshot[id] = entry;
   }
   return snapshot;
}

/**
 * Adds a backup's titles, list memberships and missing records to the library.
 * @param current The current library.
 * @param incoming The validated backup.
 * @returns A library that preserves existing viewing and progress records.
 */
function addToLibrary(current: Library, incoming: Library): Library {
   const combined = { ...current };
   for (const [id, entry] of Object.entries(incoming)) {
      const existing = current[id];
      combined[id] = existing
         ? {
              ...existing,
              updated: Math.max(existing.updated, entry.updated),
              viewing: existing.viewing ?? entry.viewing,
              progress: existing.progress ?? entry.progress,
              pending: existing.pending || entry.pending,
              favorite: existing.favorite || entry.favorite,
           }
         : entry;
   }
   return combined;
}

/**
 * Formats the number of distinct titles in a snapshot.
 * @param count The number of titles.
 * @returns A localized title count.
 */
function titleCount(count: number) {
   return `${count.toLocaleString('es-MX')} ${count === 1 ? 'título' : 'títulos'}`;
}

/**
 * Reads a versioned Peliss backup or a legacy library snapshot.
 * @param contents The selected backup's text.
 * @returns The validated library, or null for an invalid backup.
 */
function parseBackup(contents: string): Library | null {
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
   link.hidden = true;
   try {
      document.body.append(link);
      link.click();
   } finally {
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
   }
}

/**
 * Announces the result of a backup operation.
 * @param props Status properties.
 * @param props.feedback Message and optional error state.
 * @returns A status message when feedback is available.
 */
function BackupStatus({ feedback }: { feedback?: Feedback }) {
   const c = useColors();
   if (!feedback) return null;
   return (
      <T
         accessibilityRole={feedback.error ? 'alert' : undefined}
         accessibilityLiveRegion="polite"
         color={feedback.error ? c.danger : c.muted}
         style={{ textAlign: 'center' }}
      >
         {feedback.text}
      </T>
   );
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
   const [operation, setOperation] = useState<'read' | 'import' | 'export'>();
   const [exportMode, setExportMode] = useState<ExportMode>('Todo');
   const [selected, setSelected] = useState<ReadonlySet<Section>>(() => new Set());
   const [importMode, setImportMode] = useState<ImportMode>('Añadir');
   const [backup, setBackup] = useState<{ name: string; library: Library }>();
   const [confirmReplace, setConfirmReplace] = useState(false);
   const [exportFeedback, setExportFeedback] = useState<Feedback>();
   const [importFeedback, setImportFeedback] = useState<Feedback>();
   const entries = Object.values(s.library);
   const snapshot = exportMode === 'Todo' ? s.library : selectSections(s.library, selected);
   const exportCount = Object.keys(snapshot).length;
   const disabled = !!operation;

   /**
    * Toggles a library section for the next export.
    * @param section The section to toggle.
    * @returns Nothing.
    */
   function toggleSection(section: Section) {
      setExportFeedback(undefined);
      setSelected((current) => {
         const next = new Set(current);
         if (next.has(section)) next.delete(section);
         else next.add(section);
         return next;
      });
   }

   /**
    * Reads a selected backup before the user confirms the import.
    * @param webFile Optional file selected using the browser picker.
    * @returns A promise for loading the preview.
    */
   async function readFile(webFile?: File) {
      if (busy.current) return;
      if (Platform.OS === 'web' && !webFile) {
         input.current?.click();
         return;
      }
      busy.current = true;
      setOperation('read');
      try {
         const picked = webFile ? undefined : await LocalFile.pickFileAsync({});
         const file = webFile ?? picked?.result;
         if (!file) return;
         setBackup(undefined);
         setImportFeedback(undefined);
         const library = parseBackup(await file.text());
         if (!library) {
            setImportFeedback({
               text: 'Elige un archivo de respaldo válido de Peliss.',
               error: true,
            });
            return;
         }
         setImportMode('Añadir');
         setBackup({ name: file.name, library });
      } catch {
         setImportFeedback({
            text: 'No pudimos leer el archivo. Vuelve a seleccionarlo.',
            error: true,
         });
      } finally {
         busy.current = false;
         setOperation(undefined);
      }
   }

   /**
    * Saves a validated backup using the confirmed import mode.
    * @param mode Whether to add to or replace the current library.
    * @returns A promise for the library update.
    */
   async function importFile(mode: ImportMode) {
      if (!backup || busy.current) return;
      busy.current = true;
      setConfirmReplace(false);
      setOperation('import');
      setImportFeedback(undefined);
      try {
         await s.commit((current) =>
            mode === 'Añadir' ? addToLibrary(current, backup.library) : backup.library
         );
         setBackup(undefined);
         setImportFeedback({
            text: mode === 'Añadir' ? 'Copia añadida a tu biblioteca.' : 'Biblioteca reemplazada.',
         });
      } catch {
         setImportFeedback({
            text: 'No pudimos importar la biblioteca. Inténtalo de nuevo.',
            error: true,
         });
      } finally {
         busy.current = false;
         setOperation(undefined);
      }
   }

   /**
    * Downloads or shares the selected library snapshot. Takes no inputs.
    * @returns A promise for the export.
    */
   async function exportFile() {
      if (!exportCount || busy.current) return;
      busy.current = true;
      setOperation('export');
      setExportFeedback(undefined);
      try {
         await exportLibrary(snapshot);
         if (Platform.OS === 'web') setExportFeedback({ text: 'Descarga iniciada.' });
      } catch {
         setExportFeedback({
            text: 'No pudimos exportar la biblioteca. Inténtalo de nuevo.',
            error: true,
         });
      } finally {
         busy.current = false;
         setOperation(undefined);
      }
   }

   return (
      <Page title="Importar y exportar" back={s.back}>
         <View style={[l.group, { marginTop: l.row.gap }]}>
            <View style={[l.panel, l.group, { backgroundColor: c.surface }]}>
               <T kind="section" accessibilityRole="header" aria-level={2}>
                  Exportar biblioteca
               </T>
               {entries.length > 0 ? (
                  <>
                     <View style={l.feedback}>
                        <T kind="label">¿Qué quieres exportar?</T>
                        <Segments
                           options={exportModes}
                           value={exportMode}
                           onChange={(mode) => {
                              setExportMode(mode);
                              setExportFeedback(undefined);
                           }}
                        />
                     </View>
                     {exportMode === 'Por listas' && (
                        <View style={l.feedback}>
                           {sections.map(({ field, title }) => {
                              const count = entries.filter((entry) => entry[field]).length;
                              const checked = selected.has(field) && count > 0;
                              return (
                                 <Tap
                                    key={field}
                                    checked={checked}
                                    disabled={disabled || !count}
                                    onPress={() => toggleSection(field)}
                                    style={[
                                       l.choiceRow,
                                       l.row,
                                       { backgroundColor: checked ? c.soft : c.bg },
                                    ]}
                                 >
                                    <T kind="label" style={l.fill}>
                                       {title}
                                    </T>
                                    <T kind="small" color={c.muted}>
                                       {count.toLocaleString('es-MX')}
                                    </T>
                                    {checked && <Icon name="check" color={c.accent} size={16} />}
                                 </Tap>
                              );
                           })}
                        </View>
                     )}
                     <T color={c.muted} accessibilityLiveRegion="polite">
                        {exportCount
                           ? `${titleCount(exportCount)} en la copia`
                           : 'Selecciona al menos una lista con títulos.'}
                     </T>
                     <Button
                        title={operation === 'export' ? 'Exportando…' : 'Exportar copia'}
                        disabled={disabled || !exportCount}
                        onPress={exportFile}
                     />
                     <BackupStatus feedback={exportFeedback} />
                  </>
               ) : (
                  <T color={c.muted}>Tu biblioteca está vacía.</T>
               )}
            </View>

            <View style={[l.panel, l.group, { backgroundColor: c.surface }]}>
               <T kind="section" accessibilityRole="header" aria-level={2}>
                  Importar una copia
               </T>
               {backup ? (
                  <View style={[l.choiceRow, l.feedback, { backgroundColor: c.bg }]}>
                     <T kind="label" numberOfLines={2}>
                        {backup.name}
                     </T>
                     <T kind="small" color={c.muted}>
                        {titleCount(Object.keys(backup.library).length)} en el archivo
                     </T>
                  </View>
               ) : (
                  <T color={c.muted}>Selecciona un archivo de respaldo de Peliss (.json).</T>
               )}
               <Button
                  title={
                     operation === 'read'
                        ? 'Leyendo archivo…'
                        : backup
                          ? 'Cambiar archivo'
                          : 'Elegir archivo'
                  }
                  variant={backup ? 'quiet' : 'primary'}
                  disabled={disabled}
                  onPress={() => readFile()}
               />
               {backup && (
                  <>
                     <View style={l.feedback}>
                        <T kind="label">¿Cómo quieres importar la copia?</T>
                        <Segments
                           options={importModes}
                           value={importMode}
                           onChange={setImportMode}
                        />
                        <T color={importMode === 'Reemplazar' ? c.danger : c.muted}>
                           {importMode === 'Añadir'
                              ? 'Conserva tus listas, historial y progreso actuales. La copia aporta los títulos y datos que te faltan.'
                              : 'Borra la biblioteca actual y conserva únicamente el contenido del archivo.'}
                        </T>
                     </View>
                     <Button
                        title={
                           operation === 'import'
                              ? 'Importando…'
                              : importMode === 'Añadir'
                                ? 'Añadir a mi biblioteca'
                                : 'Revisar reemplazo'
                        }
                        disabled={disabled}
                        onPress={() =>
                           importMode === 'Reemplazar'
                              ? setConfirmReplace(true)
                              : importFile('Añadir')
                        }
                     />
                  </>
               )}
               <BackupStatus feedback={importFeedback} />
            </View>
         </View>
         {confirmReplace && backup && (
            <Sheet title="¿Reemplazar tu biblioteca?" close={() => setConfirmReplace(false)}>
               <View style={l.group}>
                  <T color={c.muted}>
                     Se eliminará el contenido actual. Tu biblioteca quedará con{' '}
                     {titleCount(Object.keys(backup.library).length)} de la copia.
                  </T>
                  <View style={l.row}>
                     <Button
                        title="Cancelar"
                        variant="quiet"
                        onPress={() => setConfirmReplace(false)}
                     />
                     <Button
                        title="Reemplazar biblioteca"
                        danger
                        onPress={() => importFile('Reemplazar')}
                     />
                  </View>
               </View>
            </Sheet>
         )}
         {Platform.OS === 'web' && (
            <input
               ref={input}
               type="file"
               accept=".json,application/json"
               hidden
               onChange={({ currentTarget }) => {
                  const file = currentTarget.files?.[0];
                  currentTarget.value = '';
                  if (file) void readFile(file);
               }}
            />
         )}
      </Page>
   );
}
