import { Directory, File as LocalFile } from 'expo-file-system';
import { LinearGradient } from 'expo-linear-gradient';
import { Asset, requestPermissionsAsync } from 'expo-media-library';
import { shareAsync } from 'expo-sharing';
import { type ComponentRef, type ReactNode, useEffect, useRef, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { captureRef, releaseCapture } from 'react-native-view-shot';

import { dayKey } from '@/src/model';
import { Sheet } from '@/src/sheets';
import { ink, layout as l, selectionDuration, shade } from '@/src/theme';
import { Button, FilmEdge, Notice, type NoticeMessage, T } from '@/src/ui';

type Photo = { uri: string; file?: File };
const mime = 'image/png';
const exportWidth = 1080;

/**
 * Saves a PNG to the gallery or starts a browser download.
 * @param photo Prepared image.
 * @returns A promise for the completion or permission notice.
 */
async function downloadImage(photo: Photo): Promise<NoticeMessage> {
   if (!photo.file) {
      if (Platform.OS === 'android' && Platform.Version < 30) {
         const permission = await requestPermissionsAsync(true, []);
         if (!permission.granted) {
            return {
               text: permission.canAskAgain
                  ? 'Permite guardar imágenes para añadirlas a la galería.'
                  : 'Activa el permiso de almacenamiento de la app en Ajustes.',
               error: true,
            };
         }
      }
      await Asset.create(photo.uri);
      return { text: 'Imagen guardada en la galería.' };
   }
   const link = document.createElement('a');
   link.href = photo.uri;
   link.download = photo.file.name;
   link.click();
   return { text: 'Descarga iniciada.' };
}

/**
 * Captures the card independently of the browser preview's zoom level.
 * @param target Mounted card view.
 * @param name File name without its extension.
 * @returns A promise for a local capture or a browser file and its download URL.
 */
async function captureCard(target: ComponentRef<typeof View>, name: string): Promise<Photo> {
   if (Platform.OS !== 'web') {
      const uri = await captureRef(target, {
         format: 'png',
         result: 'tmpfile',
         fileName: `${name}-`,
      });
      return { uri };
   }
   if (!(target instanceof HTMLElement)) throw new Error('Missing share preview');
   const { default: render } = await import('html2canvas-pro');
   await document.fonts.ready;
   const width = target.offsetWidth;
   const canvas = await render(target, {
      scale: exportWidth / width,
      useCORS: true,
      logging: false,
      imageSmoothingQuality: 'high',
      onclone: (page, card) => {
         page.body.replaceChildren(card);
         card.style.width = `${width}px`;
      },
   });
   const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
         (image) => (image ? resolve(image) : reject(new Error('PNG unavailable'))),
         mime
      );
   });
   const file = new File([blob], `${name}.png`, { type: mime });
   return { uri: URL.createObjectURL(file), file };
}

/**
 * Frees an obsolete capture.
 * @param photo Prepared image and its local URL.
 * @returns Nothing.
 */
function releasePhoto(photo: Photo) {
   if (photo.file) URL.revokeObjectURL(photo.uri);
   else releaseCapture(photo.uri);
}

/**
 * Previews and exports a dated Peliss image.
 * @param props Share sheet options.
 * @param props.title Sheet heading.
 * @param props.heading Title printed on the image.
 * @param props.filename Unique stem for the current content before the date and PNG extension.
 * @param props.controls Optional selection controls excluded from the exported image.
 * @param props.assetCount Number of distinct assets required for capture.
 * @param props.children Renders the content with a callback for each settled asset key.
 * @param props.close Dismisses the sheet.
 * @returns The image preview and the available sharing actions.
 */
export function ImageShare({
   title,
   heading,
   filename,
   controls,
   assetCount,
   children,
   close,
}: {
   title: string;
   heading: string;
   filename: string;
   controls?: ReactNode;
   assetCount: number;
   children: (onReady: (key: string) => void) => ReactNode;
   close: () => void;
}) {
   const [date] = useState(() => new Date());
   const name = `Peliss-${filename}-${dayKey(date)}`;
   const [previewName, setPreviewName] = useState(name);
   const preview = useRef<ComponentRef<typeof View>>(null);
   const [settled, setSettled] = useState(() => new Set<string>());
   const ready = settled.size === assetCount;
   const [size, setSize] = useState('');
   const [attempt, setAttempt] = useState(0);
   const exporting = useRef(false);
   const [photo, setPhoto] = useState<Photo>();
   const [busy, setBusy] = useState(false);
   const [failed, setFailed] = useState(false);
   const [offerFolder, setOfferFolder] = useState(false);
   const [notice, setNotice] = useState<NoticeMessage>();
   if (previewName !== name) {
      setPreviewName(name);
      setSettled(new Set());
      setSize('');
      setPhoto(undefined);
      setNotice(undefined);
      setFailed(false);
   }
   const canShare =
      Platform.OS !== 'web' ||
      (!!photo?.file &&
         typeof navigator.share === 'function' &&
         !!navigator.canShare?.({ files: [photo.file] }));

   /**
    * Waits for every asset to display an image or fallback.
    * @param key Unique asset identifier.
    * @returns Nothing.
    */
   function settle(key: string) {
      setSettled((current) => (current.has(key) ? current : new Set(current).add(key)));
   }

   useEffect(() => {
      const target = preview.current;
      if (!ready || !size || !target) return;
      let active = true;
      let result: Photo | undefined;
      setPhoto(undefined);
      setNotice(undefined);
      setFailed(false);
      setOfferFolder(false);

      /**
       * Keeps only the image matching the current layout. Takes no inputs.
       * @returns A promise that resolves when preparation finishes.
       */
      async function prepare() {
         if (!target) return;
         try {
            result = await captureCard(target, name);
            if (active) setPhoto(result);
            else releasePhoto(result);
         } catch {
            if (!active) return;
            setFailed(true);
            setNotice({ text: 'No pudimos preparar la imagen. Inténtalo de nuevo.', error: true });
         }
      }

      const timer = setTimeout(prepare, selectionDuration);
      return () => {
         active = false;
         clearTimeout(timer);
         if (result) releasePhoto(result);
      };
   }, [attempt, name, ready, size]);

   /**
    * Exports the current card through the selected system action.
    * @param action Requested destination for the image.
    * @returns A promise that resolves after saving, sharing or cancelling.
    */
   async function exportImage(action: 'download' | 'folder' | 'share') {
      if (!photo || exporting.current) return;
      exporting.current = true;
      setBusy(true);
      setNotice(undefined);
      try {
         if (action === 'download') {
            const result = await downloadImage(photo);
            setOfferFolder(Platform.OS === 'android' && !!result.error);
            setNotice(result);
            return;
         }
         if (action === 'folder') {
            const folder = await Directory.pickDirectoryAsync();
            await new LocalFile(photo.uri).copy(folder);
            setOfferFolder(false);
            setNotice({ text: 'Imagen guardada en la carpeta elegida.' });
            return;
         }
         const dialogTitle = heading + ' en Peliss';
         if (photo.file) {
            await navigator.share({ title: dialogTitle, files: [photo.file] });
         } else {
            await shareAsync(photo.uri, { mimeType: mime, dialogTitle });
         }
      } catch (error) {
         if (action === 'share' && error instanceof Error && error.name === 'AbortError') return;
         if (action === 'folder') {
            if (error instanceof Error && 'code' in error && error.code === 'ERR_PICKER_CANCELLED')
               return;
            setNotice({ text: 'No pudimos guardar la imagen en esa carpeta.', error: true });
            return;
         }
         if (action === 'download' && Platform.OS === 'android') {
            setOfferFolder(true);
            setNotice({
               text: 'No pudimos guardar en la galería. Puedes elegir una carpeta.',
               error: true,
            });
            return;
         }
         setNotice({
            text:
               action === 'download'
                  ? 'No pudimos guardar la imagen. Inténtalo de nuevo.'
                  : 'No pudimos compartir la imagen. Inténtalo de nuevo.',
            error: true,
         });
      } finally {
         exporting.current = false;
         setBusy(false);
      }
   }

   return (
      <Sheet
         title={title}
         scrollKey={name}
         controls={
            controls && (
               <View pointerEvents={busy ? 'none' : 'auto'} aria-disabled={busy}>
                  {controls}
               </View>
            )
         }
         close={() => {
            if (!exporting.current) close();
         }}
         footer={
            <View style={l.feedback}>
               <View style={l.row}>
                  {!photo && (
                     <Button
                        title={failed ? 'Reintentar' : 'Preparando imagen…'}
                        disabled={!failed || busy}
                        onPress={() => setAttempt(attempt + 1)}
                     />
                  )}
                  {photo && canShare && (
                     <Button
                        title="Compartir"
                        label="Compartir imagen"
                        icon="share"
                        disabled={busy}
                        onPress={() => exportImage('share')}
                     />
                  )}
                  {photo && (
                     <Button
                        title="Descargar"
                        label="Descargar imagen"
                        icon="fileDown"
                        variant={canShare ? 'soft' : 'primary'}
                        disabled={busy}
                        onPress={() => exportImage('download')}
                     />
                  )}
               </View>
               {photo && offerFolder && (
                  <Button
                     title="Guardar en otra carpeta"
                     variant="quiet"
                     disabled={busy}
                     onPress={() => exportImage('folder')}
                  />
               )}
               <Notice message={notice} onDismiss={() => setNotice(undefined)} />
            </View>
         }
      >
         <View style={l.storyFrame}>
            <View
               ref={preview}
               collapsable={false}
               onLayout={({ nativeEvent: { layout } }) =>
                  setSize(`${layout.width}x${layout.height}`)
               }
               style={[l.story, { backgroundColor: ink.navy }]}
            >
               <LinearGradient
                  colors={shade.story}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 0.8, y: 1 }}
                  style={StyleSheet.absoluteFill}
               />
               <FilmEdge color={ink.mist} />
               <View style={l.filmStatus}>
                  <View style={l.between}>
                     <T kind="micro" color={ink.ice}>
                        {date
                           .toLocaleDateString('es-MX', {
                              day: 'numeric',
                              month: 'short',
                              year: 'numeric',
                           })
                           .toUpperCase()}
                     </T>
                     <T kind="item" color={ink.white}>
                        Peliss
                     </T>
                  </View>
                  <T kind="sheet" color={ink.white}>
                     {heading}
                  </T>
               </View>
               {children(settle)}
               <FilmEdge color={ink.mist} />
            </View>
         </View>
      </Sheet>
   );
}
