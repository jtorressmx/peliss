import { Platform, type TurboModule, TurboModuleRegistry } from 'react-native';
import { z } from 'zod';

import { type Library, librarySchema } from '@/src/model';
import { mergeLibraries } from '@/src/storage';

const scope = 'https://www.googleapis.com/auth/drive.appdata';
const filesUrl = 'https://www.googleapis.com/drive/v3/files';
const uploadUrl = 'https://www.googleapis.com/upload/drive/v3/files';
const backupName = 'Peliss.json';
const driveFile = z.object({ id: z.string().regex(/^[\w-]+$/), size: z.string().optional() });
const driveAccount = z.object({ scopes: z.array(z.string()) });
interface DriveAccountModule extends TurboModule {
   getCurrentUser(): unknown;
}
const driveModule =
   Platform.OS === 'android' ? TurboModuleRegistry.get<DriveAccountModule>('RNGoogleSignin') : null;
let googleSignIn: typeof import('@react-native-google-signin/google-signin') | undefined;
export const driveAvailable = driveModule !== null;

export class DriveSyncError extends Error {
   override readonly name = 'DriveSyncError';
}

/**
 * Gets the native sign-in library. Takes no inputs.
 * @returns A promise for the configured Google sign-in library.
 */
async function nativeSignIn() {
   if (!driveAvailable) throw new DriveSyncError('Abre Peliss para usar Google Drive.');
   if (!googleSignIn) {
      const library = await import('@react-native-google-signin/google-signin');
      if (!googleSignIn) library.GoogleSignin.configure({ scopes: [scope] });
      googleSignIn = library;
   }
   return googleSignIn;
}

/**
 * Unlinks the current Google account. Takes no inputs.
 * @returns A promise for the sign-out operation.
 */
export async function disconnectDrive() {
   const { GoogleSignin } = await nativeSignIn();
   await GoogleSignin.signOut();
}

/**
 * Resolves a message for a failed Drive operation.
 * @param error Failure reported by the Drive or sign-in operation.
 * @returns User-facing recovery guidance.
 */
export function driveErrorMessage(error: unknown) {
   if (error instanceof DriveSyncError) return error.message;
   if (googleSignIn?.isErrorWithCode(error)) {
      if (error.code === '10') return 'Google no reconoce esta versión de Peliss.';
      if (error.code === googleSignIn.statusCodes.PLAY_SERVICES_NOT_AVAILABLE) {
         return 'Actualiza los Servicios de Google Play y vuelve a intentarlo.';
      }
   }
   return 'Vuelve a intentarlo.';
}

/**
 * Checks whether this device has granted Peliss access to Drive. Takes no inputs.
 * @returns Whether the saved Google account has granted Drive access.
 */
export function isDriveLinked() {
   const account = driveAccount.safeParse(driveModule?.getCurrentUser());
   return account.data?.scopes.includes(scope) === true;
}

/**
 * Signs in and requests access to the app's folder. Takes no inputs.
 * @returns Whether the account authorized access.
 */
async function authorizeDrive() {
   const { GoogleSignin } = await nativeSignIn();
   await GoogleSignin.hasPlayServices();
   const saved = await GoogleSignin.signInSilently();
   const account = saved.type === 'success' ? saved : await GoogleSignin.signIn();

   if (account.type !== 'success') return false;
   if (account.data.scopes.includes(scope)) return true;

   const granted = await GoogleSignin.addScopes({ scopes: [scope] });
   if (!granted || granted.type !== 'success') return false;
   if (granted.data.scopes.includes(scope)) return true;
   throw new DriveSyncError('Autoriza el acceso a Google Drive y vuelve a intentarlo.');
}

/**
 * Wraps a Drive request with authorization and a single retry for expired credentials.
 * @param url Drive API URL.
 * @param options Optional request options.
 * @returns A promise for the successful Drive response.
 */
async function driveRequest(url: string, options?: RequestInit) {
   const { GoogleSignin } = await nativeSignIn();
   const headers = new Headers(options?.headers);
   const { accessToken } = await GoogleSignin.getTokens();
   headers.set('Authorization', 'Bearer ' + accessToken);
   let response = await fetch(url, { ...options, headers });
   if (response.status === 401) {
      await GoogleSignin.clearCachedAccessToken(accessToken);
      const refreshed = await GoogleSignin.getTokens();
      headers.set('Authorization', 'Bearer ' + refreshed.accessToken);
      response = await fetch(url, { ...options, headers });
   }
   if (response.status === 401) {
      throw new DriveSyncError('Desvincula tu cuenta de Google y vuelve a vincularla.');
   }
   if (response.status === 403) {
      throw new DriveSyncError(
         'Google no dio acceso a Drive. Comprueba el permiso de Peliss y que tu cuenta tenga acceso.'
      );
   }
   if (!response.ok) throw new Error('Drive request failed');
   return response;
}

/**
 * Creates a backup with its full content in a single request.
 * @param library Journal snapshot to upload.
 * @returns A promise for the finished upload.
 */
async function createBackup(library: Library) {
   const boundary = 'peliss_drive_backup';
   const body = [
      '--' + boundary,
      'Content-Type: application/json; charset=UTF-8',
      '',
      JSON.stringify({
         name: backupName,
         parents: ['appDataFolder'],
         mimeType: 'application/json',
      }),
      '--' + boundary,
      'Content-Type: application/json; charset=UTF-8',
      '',
      JSON.stringify(library),
      '--' + boundary + '--',
      '',
   ].join('\r\n');
   await driveRequest(uploadUrl + '?uploadType=multipart', {
      method: 'POST',
      headers: { 'Content-Type': 'multipart/related; boundary=' + boundary },
      body,
   });
}

/**
 * Exchanges journal entries with the signed-in account.
 * @param library The current journal.
 * @returns A promise for the merged library or null on cancellation.
 */
export async function sync(library: Library): Promise<Library | null> {
   const { isErrorWithCode, statusCodes } = await nativeSignIn();
   try {
      if (!(await authorizeDrive())) return null;
   } catch (error) {
      if (isErrorWithCode(error) && error.code === statusCodes.SIGN_IN_CANCELLED) return null;
      throw error;
   }

   const query = new URLSearchParams({
      spaces: 'appDataFolder',
      q: "name='" + backupName + "' and trashed=false",
      fields: 'files(id,size)',
      orderBy: 'modifiedTime desc',
   });
   const list = await driveRequest(filesUrl + '?' + query);
   const { files } = z.object({ files: z.array(driveFile) }).parse(await list.json());
   const found = files.find((file) => Number(file.size) > 0) ?? files[0];
   if (!found) {
      await createBackup(library);
      return library;
   }

   let merged = library;
   if (found.size !== '0') {
      const data = await driveRequest(filesUrl + '/' + found.id + '?alt=media');
      const remote = librarySchema.parse(await data.json());
      merged = mergeLibraries(library, remote);
   }
   await driveRequest(uploadUrl + '/' + found.id + '?uploadType=media', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json; charset=UTF-8' },
      body: JSON.stringify(merged),
   });
   return merged;
}
