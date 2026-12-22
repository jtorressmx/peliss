import AsyncStorage from '@react-native-async-storage/async-storage';
import { File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';

export type CachedProfilePhoto = { version: string; uri: string };
const cacheName = 'peliss-profile-photos';
const downloadTimeout = 10000;

/**
 * Reads a local photo for the signed-in owner.
 * @param owner Account identifier used to scope the cache.
 * @returns The cached image and its server version, when available.
 */
export async function readProfilePhoto(owner: string): Promise<CachedProfilePhoto | undefined> {
   if (Platform.OS === 'web') {
      if (typeof caches === 'undefined') return undefined;
      const cache = await caches.open(cacheName);
      const saved = await cache.match(`/__peliss_profile_photo__/${owner}`);
      const version = saved?.headers.get('x-photo-version');
      if (!saved || !version) return undefined;
      const image = await saved.blob();
      const uri = await new Promise<string>((resolve, reject) => {
         const reader = new FileReader();
         reader.onload = () => {
            if (typeof reader.result === 'string') resolve(reader.result);
            else reject(new Error('Invalid profile photo'));
         };
         reader.onerror = () => reject(reader.error);
         reader.readAsDataURL(image);
      });
      return { version, uri };
   }

   const version = await AsyncStorage.getItem(`${cacheName}.${owner}`);
   if (!version) return undefined;
   const name = `peliss-profile-${owner}.img`;
   const file = new File(Paths.document, name);
   if (file.exists && file.size > 0) return { version, uri: file.uri };
   const legacy = new File(Paths.cache, name);
   if (!legacy.exists || legacy.size === 0) return undefined;
   try {
      legacy.copy(file, { overwrite: true });
      return { version, uri: file.uri };
   } catch {
      return { version, uri: legacy.uri };
   }
}

/**
 * Saves profile image bytes without persisting the temporary download URL.
 * @param owner Account identifier used to scope the cache.
 * @param version Identity of the current remote image.
 * @param url Temporary download URL for the private image.
 * @param signal Prevents stale downloads from being committed after account changes.
 * @returns The local image, if stored.
 */
export async function downloadProfilePhoto(
   owner: string,
   version: string,
   url: string,
   signal: AbortSignal
): Promise<CachedProfilePhoto | undefined> {
   if (signal.aborted || (Platform.OS === 'web' && typeof caches === 'undefined')) return undefined;
   const download = new AbortController();
   const abort = () => download.abort();
   const timeout = setTimeout(abort, downloadTimeout);
   signal.addEventListener('abort', abort, { once: true });
   let response: Response;
   let bytes: ArrayBuffer;
   try {
      response = await fetch(url, { signal: download.signal, cache: 'no-store' });
      if (!response.ok) return undefined;
      bytes = await response.arrayBuffer();
   } finally {
      clearTimeout(timeout);
      signal.removeEventListener('abort', abort);
   }
   const mime = response.headers.get('content-type')?.split(';')[0];
   if (
      !mime?.startsWith('image/') ||
      !bytes.byteLength ||
      download.signal.aborted ||
      signal.aborted
   )
      return undefined;
   if (Platform.OS === 'web') {
      const cache = await caches.open(cacheName);
      if (signal.aborted) return undefined;
      await cache.put(
         `/__peliss_profile_photo__/${owner}`,
         new Response(bytes, { headers: { 'content-type': mime, 'x-photo-version': version } })
      );
      return readProfilePhoto(owner);
   }

   const file = new File(Paths.document, `peliss-profile-${owner}.img`);
   const temporary = new File(Paths.document, `peliss-profile-${owner}.tmp`);
   temporary.create({ overwrite: true });
   try {
      temporary.write(new Uint8Array(bytes));
      if (file.exists) file.delete();
      temporary.move(file);
      await AsyncStorage.setItem(`${cacheName}.${owner}`, version);
      return { version, uri: file.uri };
   } finally {
      const leftover = new File(Paths.document, `peliss-profile-${owner}.tmp`);
      if (leftover.exists) leftover.delete();
   }
}

/**
 * Removes the local image for the given owner.
 * @param owner Account identifier used to scope the cache.
 * @returns Completion of the cache removal.
 */
export async function clearProfilePhoto(owner: string) {
   if (Platform.OS === 'web') {
      if (typeof caches !== 'undefined') {
         const cache = await caches.open(cacheName);
         await cache.delete(`/__peliss_profile_photo__/${owner}`);
      }
      return;
   }
   const name = `peliss-profile-${owner}.img`;
   for (const directory of [Paths.document, Paths.cache]) {
      const file = new File(directory, name);
      if (file.exists) file.delete();
   }
   await AsyncStorage.removeItem(`${cacheName}.${owner}`);
}
