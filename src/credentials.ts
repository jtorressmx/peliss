import AsyncStorage from '@react-native-async-storage/async-storage';
import { deleteItemAsync, getItemAsync, setItemAsync } from 'expo-secure-store';
import { Platform } from 'react-native';

export const accountKey = 'peliss.account';
export const authKey = 'peliss.auth';
export const keyName = 'peliss.tmdb';
export const sessionKey = 'peliss.session';
const browserCredentials = new Map<string, string>();

/**
 * Checks whether development web storage can be used for a credential.
 * @param name Credential name.
 * @returns Whether the preview can remember this credential across reloads.
 */
function rememberOnWeb(name: string) {
   return (
      __DEV__ &&
      name.startsWith('peliss.') &&
      typeof window !== 'undefined' &&
      ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname)
   );
}

/**
 * Reads a credential.
 * @param name Credential name.
 * @returns A promise for the stored value, if present.
 */
export async function readCredential(name: string) {
   if (Platform.OS !== 'web') return getItemAsync(name);
   return rememberOnWeb(name) ? AsyncStorage.getItem(name) : (browserCredentials.get(name) ?? null);
}

/**
 * Stores or clears a credential.
 * @param name Credential name.
 * @param value Credential value, or an empty string to clear it.
 * @returns A promise for the update.
 */
export async function writeCredential(name: string, value: string) {
   if (Platform.OS === 'web') {
      if (rememberOnWeb(name)) {
         return value ? AsyncStorage.setItem(name, value) : AsyncStorage.removeItem(name);
      }
      if (value) browserCredentials.set(name, value);
      else browserCredentials.delete(name);
   } else if (value) {
      await setItemAsync(name, value);
   } else {
      await deleteItemAsync(name);
   }
}
