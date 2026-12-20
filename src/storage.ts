import AsyncStorage from '@react-native-async-storage/async-storage';

import { keyName, readCredential } from '@/src/credentials';
import { type Library, librarySchema, preferencesSchema } from '@/src/model';

/**
 * Opens the journal and rotates the cover. Takes no inputs.
 * @returns A promise for the cover index, library and catalog access.
 */
export async function load() {
   const [saved, options, key] = await Promise.all([
      AsyncStorage.getItem('library'),
      AsyncStorage.getItem('preferences'),
      readCredential(keyName),
   ]);
   const library: Library = saved ? librarySchema.parse(JSON.parse(saved)) : {};
   const { cover } = options ? preferencesSchema.parse(JSON.parse(options)) : { cover: 0 };
   await AsyncStorage.setItem('preferences', JSON.stringify({ cover: 1 - (cover % 2) }));
   return { cover, library, key: key ?? '' };
}

/**
 * Persists a journal snapshot.
 * @param library Updated entries.
 * @returns A promise for the write.
 */
export function saveLibrary(library: Library) {
   return AsyncStorage.setItem('library', JSON.stringify(library));
}
