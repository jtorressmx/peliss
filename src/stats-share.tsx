import { Directory, File as LocalFile, Paths } from 'expo-file-system';
import { LinearGradient } from 'expo-linear-gradient';
import { shareAsync } from 'expo-sharing';
import { type ComponentRef, useEffect, useRef, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { captureRef } from 'react-native-view-shot';

import type { Stats } from '@/src/activity';
import { dayKey } from '@/src/model';
import { Sheet } from '@/src/sheets';
import { ActivityChart, StatsGrid } from '@/src/stats-graphics';
import { ink, layout as l, selectionDuration, shade } from '@/src/theme';
import { Button, FilmEdge, Notice, type NoticeMessage, T } from '@/src/ui';

type Photo = { file: File; uri: string } | { file?: never; base64: string; cache: LocalFile };
const mime = 'image/png';
const exportWidth = 1080;

/**
 * Saves a PNG in the selected folder or starts a browser download.
 * @param photo Prepared image.
 * @param filename Name including the PNG extension.
 * @returns A promise for the download status.
 */
async function downloadImage(photo: Photo, filename: string) {
   if (!photo.file) {
      const folder = await Directory.pickDirectoryAsync();
      const destination = folder.createFile(filename, mime);
      try {
         await destination.write(photo.base64, { encoding: 'base64' });
      } catch (error) {
         destination.delete();
         throw error;
      }
      return 'Imagen guardada en la carpeta elegida.';
   }
   const link = document.createElement('a');
   link.href = photo.uri;
   link.download = filename;
   link.click();
   return 'Descarga iniciada.';
}

/**
 * Captures the card independently of the browser preview's zoom level.
 * @param target Mounted card view.
 * @param name File name without its extension.
 * @returns A promise for a local capture or a browser file and its download URL.
 */
async function captureCard(target: ComponentRef<typeof View>, name: string): Promise<Photo> {
   if (Platform.OS !== 'web') {
      const base64 = await captureRef(target, { format: 'png', result: 'base64' });
      const cache = new LocalFile(Paths.cache, `${name}-${Date.now()}.png`);
      return { base64, cache };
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
   else if (photo.cache.exists) photo.cache.delete();
}

/**
 * Previews and exports an image of the profile statistics.
 * @param props Share sheet options.
 * @param props.stats Highlights and metrics to include in the image.
 * @param props.year Year selected for the monthly chart.
 * @param props.close Dismisses the sheet.
 * @returns The image preview and the available sharing actions.
 */
export function StatsShare({
   stats,
   year,
   close,
}: {
   stats: Stats;
   year?: string;
   close: () => void;
}) {
   const [snapshot] = useState({ stats, year, date: new Date() });
   const name = `Peliss-estadisticas-${dayKey(snapshot.date)}`;
   const preview = useRef<ComponentRef<typeof View>>(null);
   const settled = useRef(new Set<string>());
   const [ready, setReady] = useState(false);
   const [size, setSize] = useState('');
   const [attempt, setAttempt] = useState(0);
   const exporting = useRef(false);
   const [photo, setPhoto] = useState<Photo>();
   const [busy, setBusy] = useState(false);
   const [failed, setFailed] = useState(false);
   const [notice, setNotice] = useState<NoticeMessage>();
   const canShare =
      Platform.OS !== 'web' ||
      (!!photo?.file &&
         typeof navigator.share === 'function' &&
         !!navigator.canShare?.({ files: [photo.file] }));

   /**
    * Waits for every metric and title to display an image or fallback.
    * @param key Unique asset identifier.
    * @returns Nothing.
    */
   function settle(key: string) {
      settled.current.add(key);
      const { banners, genres, metrics } = snapshot.stats;
      if (settled.current.size === metrics.length + banners.length + genres.length) {
         setReady(true);
      }
   }

   useEffect(() => {
      const target = preview.current;
      if (!ready || !size || !target) return;
      let active = true;
      let result: Photo | undefined;
      setPhoto(undefined);
      setNotice(undefined);
      setFailed(false);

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
   async function exportImage(action: 'download' | 'share') {
      if (!photo || exporting.current) return;
      exporting.current = true;
      setBusy(true);
      setNotice(undefined);
      try {
         if (action === 'download') {
            setNotice({ text: await downloadImage(photo, `${name}.png`) });
            return;
         }
         const title = 'Mi perfil cinéfilo en Peliss';
         if (photo.file) {
            await navigator.share({ title, files: [photo.file] });
         } else {
            await photo.cache.write(photo.base64, { encoding: 'base64' });
            await shareAsync(photo.cache.uri, { mimeType: mime, dialogTitle: title });
         }
      } catch (error) {
         if (
            error instanceof Error &&
            (error.name === 'AbortError' ||
               ('code' in error && error.code === 'ERR_PICKER_CANCELLED'))
         )
            return;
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
         title="Compartir estadísticas"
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
                        {snapshot.date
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
                     Mi perfil cinéfilo
                  </T>
               </View>
               <StatsGrid stats={snapshot.stats} onReady={settle} />
               <ActivityChart activity={snapshot.stats.activity} year={snapshot.year} />
               <FilmEdge color={ink.mist} />
            </View>
         </View>
      </Sheet>
   );
}
