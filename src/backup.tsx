import { Directory, File as LocalFile, Paths } from 'expo-file-system';
import { shareAsync } from 'expo-sharing';
import { useCallback, useMemo, useRef, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import {
   backupContents,
   parseBackup,
   importData,
   type BackupData,
   hasData,
} from '@/src/backup-data';
import { dayKey } from '@/src/model';
import { useSession } from '@/src/session';
import { Sheet } from '@/src/sheets';
import { ink, layout as l, useColors } from '@/src/theme';
import { AutomaticRatings } from '@/src/tmdb-rating';
import { Button, Icon, Notice, type NoticeMessage, Page, Segments, T, Tap } from '@/src/ui';

const mime = 'application/json';
const importModes = ['Añadir', 'Reemplazar'] as const;
type ExportAction = 'download' | 'share';
type ImportMode = (typeof importModes)[number];

/**
 * Formats the number of distinct titles in a snapshot.
 * @param count The number of titles.
 * @returns A localized title count.
 */
function titleCount(count: number) {
   return `${count.toLocaleString('es-MX')} ${count === 1 ? 'título' : 'títulos'}`;
}

/**
 * Formats a file size using decimal units.
 * @param bytes Number of bytes in the file.
 * @returns A localized size with its unit.
 */
function fileSize(bytes: number) {
   const units = ['B', 'KB', 'MB', 'GB'];
   const unit = Math.min(Math.floor(Math.log10(Math.max(bytes, 1)) / 3), units.length - 1);
   const amount = (bytes / 1000 ** unit).toLocaleString('es-MX', { maximumFractionDigits: 1 });
   return `${amount} ${units[unit]}`;
}

/**
 * Counts the bytes of a string when encoded as UTF-8.
 * @param contents Text to measure.
 * @returns Its encoded size in bytes.
 */
function utf8Size(contents: string) {
   let bytes = 0;
   for (const character of contents) {
      const code = character.codePointAt(0) ?? 0;
      bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
   }
   return bytes;
}

/**
 * Downloads a backup or saves it in the device folder selected by the user.
 * @param contents Serialized library backup.
 * @param name Dated filename stem without an extension.
 * @returns A promise for the download status message.
 */
async function downloadBackup(contents: string, name: string) {
   const filename = `${name}.json`;
   if (Platform.OS !== 'web') {
      const directory = await Directory.pickDirectoryAsync();
      const file = directory.createFile(filename, mime);
      try {
         file.write(contents);
      } catch (error) {
         file.delete();
         throw error;
      }
      return 'Copia guardada en la carpeta elegida.';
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
   return 'Descarga iniciada.';
}

/**
 * Opens the system sharing options for a library backup.
 * @param contents Serialized library backup.
 * @param name Dated filename stem without an extension.
 * @returns A promise for the unsupported-browser message, if sharing is unavailable.
 */
async function shareBackup(contents: string, name: string): Promise<NoticeMessage | undefined> {
   const title = 'Copia de Peliss';
   const filename = `${name}.json`;
   if (Platform.OS !== 'web') {
      const file = new LocalFile(Paths.cache, filename);
      file.create({ overwrite: true });
      file.write(contents);
      await shareAsync(file.uri, { mimeType: mime, dialogTitle: title });
      return;
   }

   if (typeof navigator.share === 'function' && typeof navigator.canShare === 'function') {
      let files = [new File([contents], filename, { type: mime })];
      if (!navigator.canShare({ files })) {
         files = [new File([contents], `${name}.txt`, { type: 'text/plain' })];
      }
      if (navigator.canShare({ files })) {
         await navigator.share({ title, files });
         return;
      }
   }
   return {
      text: 'Este navegador no permite compartir archivos. Descarga la copia para enviarla.',
   };
}

/**
 * Presents an entry point to a backup operation.
 * @param props Action options.
 * @param props.title Visible and accessible action label.
 * @param props.icon File operation symbol.
 * @param props.primary Whether to emphasize the action.
 * @param props.disabled Whether the action is unavailable.
 * @param props.onPress Action to invoke.
 * @returns A large button with an icon and label.
 */
function BackupAction({
   title,
   icon,
   primary,
   disabled,
   onPress,
}: {
   title: string;
   icon: 'fileUp' | 'fileDown';
   primary: boolean;
   disabled: boolean;
   onPress: () => void;
}) {
   const c = useColors();
   return (
      <Tap
         label={title}
         disabled={disabled}
         onPress={onPress}
         style={[l.widget, { backgroundColor: primary ? c.primary : c.surface }]}
      >
         <Icon name={icon} size={24} color={primary ? ink.white : c.accent} />
         <T kind="item" color={primary ? ink.white : c.text}>
            {title}
         </T>
      </Tap>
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
   const [operation, setOperation] = useState<'read' | 'import' | ExportAction>();
   const [importMode, setImportMode] = useState<ImportMode>('Añadir');
   const [syncImportedRatings, setSyncImportedRatings] = useState(false);
   const [backup, setBackup] = useState<{
      name: string;
      data: BackupData;
      hasRatings: boolean;
      size: number;
   }>();
   const [showExport, setShowExport] = useState(false);
   const [showContents, setShowContents] = useState(false);
   const [confirmReplace, setConfirmReplace] = useState(false);
   const [feedback, setFeedback] = useState<NoticeMessage>();
   const hasLibrary = hasData(s.data);
   const exportSize = useMemo(
      () => (hasLibrary ? fileSize(utf8Size(backupContents(s.data, new Date()))) : undefined),
      [hasLibrary, s.data]
   );
   const disabled = !!operation;
   const divider = { borderTopColor: c.line, borderTopWidth: StyleSheet.hairlineWidth };

   /**
    * Clears the current notice. Takes no inputs.
    * @returns Nothing.
    */
   const dismissFeedback = useCallback(() => setFeedback(undefined), []);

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
         dismissFeedback();
         const data = parseBackup(await file.text());
         if (!data) {
            setFeedback({
               text: 'Elige un archivo de respaldo válido de Peliss.',
               error: true,
            });
            return;
         }
         setImportMode('Añadir');
         setSyncImportedRatings(false);
         const hasRatings = Object.values(data.library).some(
            ({ viewing, progress }) => (viewing?.rating ?? progress?.rating ?? null) !== null
         );
         const size = file.size || (await file.arrayBuffer()).byteLength;
         setBackup({ name: file.name, data, hasRatings, size });
      } catch {
         setFeedback({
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
      dismissFeedback();
      try {
         await s.edit((current) =>
            importData(current, backup.data, mode === 'Reemplazar', syncImportedRatings)
         );
         setBackup(undefined);
         setFeedback({
            text: mode === 'Añadir' ? 'Copia añadida a tu biblioteca.' : 'Biblioteca reemplazada.',
         });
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
    * Downloads or shares a complete library snapshot.
    * @param action The handoff requested by the user.
    * @returns A promise for the export.
    */
   async function exportFile(action: ExportAction) {
      if (!hasLibrary || busy.current) return;
      busy.current = true;
      setOperation(action);
      dismissFeedback();
      try {
         const date = new Date();
         const name = `Peliss-${dayKey(date)}`;
         const contents = backupContents(s.data, date);
         const result =
            action === 'download'
               ? { text: await downloadBackup(contents, name) }
               : await shareBackup(contents, name);
         setFeedback(result);
         if (action === 'download' || !result) setShowExport(false);
      } catch (error) {
         if (
            (Platform.OS === 'web' &&
               error instanceof DOMException &&
               error.name === 'AbortError') ||
            (Platform.OS !== 'web' &&
               error instanceof Error &&
               'code' in error &&
               error.code === 'ERR_PICKER_CANCELLED')
         ) {
            return;
         }
         setFeedback({
            text:
               action === 'download'
                  ? 'No pudimos guardar la copia. Inténtalo de nuevo.'
                  : 'No pudimos compartir la copia. Inténtalo de nuevo.',
            error: true,
         });
      } finally {
         busy.current = false;
         setOperation(undefined);
      }
   }

   return (
      <Page
         title="Importar y exportar"
         back={s.back}
         notice={!showExport && <Notice message={feedback} onDismiss={dismissFeedback} floating />}
      >
         <View style={[l.group, { marginTop: l.group.gap }]}>
            <View style={l.widgetGrid}>
               <BackupAction
                  title={operation === 'read' ? 'Leyendo…' : 'Importar'}
                  icon="fileUp"
                  primary={!hasLibrary}
                  disabled={disabled}
                  onPress={() => readFile()}
               />
               <BackupAction
                  title="Exportar"
                  icon="fileDown"
                  primary={hasLibrary}
                  disabled={disabled || !hasLibrary}
                  onPress={() => {
                     dismissFeedback();
                     setShowExport(true);
                  }}
               />
            </View>
            {hasLibrary ? (
               <View style={[l.feedback, divider, { paddingTop: l.feedback.gap }]}>
                  <Tap
                     expanded={showContents}
                     onPress={() => setShowContents((visible) => !visible)}
                     style={[l.between, l.row, { minHeight: l.circle.height }]}
                  >
                     <T kind="item" style={l.fill}>
                        Qué incluye la copia
                     </T>
                     <View style={showContents && { transform: [{ rotate: '90deg' }] }} aria-hidden>
                        <Icon name="more" color={c.muted} />
                     </View>
                  </Tap>
                  {showContents && (
                     <View style={l.feedback}>
                        <T color={c.muted}>
                           Películas y series guardadas, incluidas Por ver y Favoritas.
                        </T>
                        <T color={c.muted}>
                           Historial de vistas, calificaciones, reseñas y etiquetas.
                        </T>
                        <T color={c.muted}>Colecciones y preferencias de favoritos.</T>
                     </View>
                  )}
                  <View style={[l.between, l.row, { paddingTop: l.feedback.gap }]}>
                     <T kind="label">Tamaño de la copia</T>
                     <T kind="small" color={c.muted}>
                        {exportSize}
                     </T>
                  </View>
               </View>
            ) : (
               <T color={c.muted}>Tu biblioteca está vacía.</T>
            )}
            {backup && (
               <View
                  style={[
                     l.group,
                     divider,
                     { marginTop: l.feedback.gap, paddingTop: l.pad.paddingHorizontal },
                  ]}
               >
                  <View style={l.feedback}>
                     <T kind="section" accessibilityRole="header" aria-level={2}>
                        Revisar importación
                     </T>
                     <View style={[l.row, l.choiceRow, { backgroundColor: c.surface }]}>
                        <Icon name="fileUp" color={c.muted} />
                        <View style={[l.fill, l.coverTitle]}>
                           <T kind="label" numberOfLines={2}>
                              {backup.name}
                           </T>
                           <T kind="small" color={c.muted}>
                              {[
                                 titleCount(Object.keys(backup.data.library).length),
                                 'savedCollections' in backup.data &&
                                 backup.data.savedCollections.length
                                    ? backup.data.savedCollections.length === 1
                                       ? '1 colección'
                                       : `${backup.data.savedCollections.length} colecciones`
                                    : undefined,
                                 fileSize(backup.size),
                              ]
                                 .filter(Boolean)
                                 .join(' · ')}
                           </T>
                        </View>
                     </View>
                  </View>
                  <View style={l.feedback}>
                     <Segments options={importModes} value={importMode} onChange={setImportMode} />
                     <T color={importMode === 'Reemplazar' ? c.danger : c.muted}>
                        {importMode === 'Añadir'
                           ? 'Añade los títulos y datos que te faltan, conservando tus registros actuales.'
                           : 'savedCollections' in backup.data
                             ? 'Reemplaza tus títulos, colecciones, películas destacadas y orden de favoritos por los de la copia.'
                             : 'Reemplaza tus títulos y conserva las colecciones, las películas destacadas y el orden de favoritos.'}
                     </T>
                  </View>
                  {backup.hasRatings && (
                     <View style={[divider, { paddingTop: l.group.gap }]}>
                        <AutomaticRatings
                           label="Incluir calificaciones importadas en TMDB"
                           description={
                              syncImportedRatings
                                 ? 'Podrán reemplazar tus calificaciones de TMDB si activas el envío automático.'
                                 : 'Las calificaciones importadas se guardarán solo en Peliss.'
                           }
                           enabled={syncImportedRatings}
                           busy={disabled}
                           change={setSyncImportedRatings}
                        />
                     </View>
                  )}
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
                        importMode === 'Reemplazar' ? setConfirmReplace(true) : importFile('Añadir')
                     }
                  />
               </View>
            )}
         </View>
         {showExport && (
            <Sheet
               title="Exportar biblioteca"
               close={() => {
                  if (busy.current) return;
                  setShowExport(false);
                  dismissFeedback();
               }}
            >
               <View style={l.feedback}>
                  <T kind="small" color={c.muted}>
                     Tamaño de la copia: {exportSize}
                  </T>
                  <Button
                     title={operation === 'download' ? 'Guardando…' : 'Descargar copia'}
                     icon="fileDown"
                     disabled={disabled}
                     onPress={() => exportFile('download')}
                  />
                  <Button
                     title={operation === 'share' ? 'Abriendo opciones…' : 'Compartir copia'}
                     icon="share"
                     variant="soft"
                     disabled={disabled}
                     onPress={() => exportFile('share')}
                  />
                  <Notice message={feedback} onDismiss={dismissFeedback} />
               </View>
            </Sheet>
         )}
         {confirmReplace && backup && (
            <Sheet title="¿Reemplazar tu biblioteca?" close={() => setConfirmReplace(false)}>
               <View style={l.group}>
                  <T color={c.muted}>
                     Los {titleCount(Object.keys(backup.data.library).length)} de la copia
                     sustituirán los títulos y registros actuales.
                  </T>
                  {s.account && (
                     <T color={c.danger}>
                        El reemplazo también afectará a los demás dispositivos de tu cuenta.
                     </T>
                  )}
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
               accept=".json,.txt,application/json,text/plain"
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
