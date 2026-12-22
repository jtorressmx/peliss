import 'react-native-url-polyfill/auto';

import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { Platform } from 'react-native';
import { z } from 'zod';

import { hasData, importData } from '@/src/backup-data';
import { accountKey, authKey, readCredential, writeCredential } from '@/src/credentials';
import {
   Conflict,
   editReplica,
   exchangeSchema,
   reconcile,
   type Replica,
   uploadBatch,
} from '@/src/journal';
import {
   type CachedProfilePhoto,
   clearProfilePhoto,
   downloadProfilePhoto,
} from '@/src/profile-photo';
import { type Account, accountSchema, loadReplica, saveReplica } from '@/src/storage';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL ?? 'https://amvwrxhyudilekikbnif.supabase.co';
const publishableKey =
   process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??
   'sb_publishable_w58-G8buW5gHx3OP1R78Pw_K0PZx58m';
export const configured = !!url && !!publishableKey;
const runtime: typeof globalThis & { pelissDevSupabase?: SupabaseClient } = globalThis;
const reuseAcrossRefreshes = __DEV__ && Platform.OS === 'web';
let client: SupabaseClient | undefined;
const profilePhotoBucket = 'profile-photos';
export const profilePhotoLifetime = 300;
const profileRow = z.object({ username: z.string().trim().min(1) });
const profilePhotoRow = z.object({
   bucket_id: z.literal(profilePhotoBucket),
   object_path: z.string().min(1),
   updated_at: z.string().nullable().optional(),
});

export type AccountProfile = { username?: string; photoUrl?: string; photoVersion?: string };

export class AccessDenied extends Error {}
export class SessionExpired extends Error {}
export class InvalidLogin extends Error {}

/**
 * Limits stalled requests and respects cancellation from the SDK.
 * @param input Supabase endpoint.
 * @param init Request options.
 * @returns The response or an abort error.
 */
async function request(input: RequestInfo | URL, init?: RequestInit) {
   const controller = new AbortController();
   const abort = () => controller.abort();
   const timeout = setTimeout(abort, 20000);
   if (init?.signal?.aborted) abort();
   init?.signal?.addEventListener('abort', abort);
   try {
      return await fetch(input, { ...init, signal: controller.signal });
   } finally {
      clearTimeout(timeout);
      init?.signal?.removeEventListener('abort', abort);
   }
}

/**
 * Reuses the project client across calls and web development refreshes. Takes no inputs.
 * @returns The Peliss client with device-local session storage.
 */
function supabase() {
   if (!url || !publishableKey) throw new Error('Missing Supabase configuration');
   if (reuseAcrossRefreshes && runtime.pelissDevSupabase) return runtime.pelissDevSupabase;
   client ??= createClient(url, publishableKey, {
      global: { fetch: request },
      auth: {
         storageKey: authKey,
         storage: {
            getItem: readCredential,
            setItem: writeCredential,
            removeItem: (name) => writeCredential(name, ''),
         },
         persistSession: true,
         autoRefreshToken: false,
         detectSessionInUrl: false,
      },
   });
   if (reuseAcrossRefreshes) runtime.pelissDevSupabase = client;
   return client;
}

/**
 * Exchanges durable changes for the server's next revision.
 * @param account Expected journal owner.
 * @param replica Last persisted journal.
 * @returns A validated acknowledgement or remote changes.
 */
export async function exchange(account: Account, replica: Replica) {
   const api = supabase();
   const { data: auth, error: authError } = await api.auth.getSession();
   if (authError) throw authError;
   if (auth.session?.user.id !== account.id) throw new SessionExpired();
   const { data, error, status } = await api.rpc('peliss_sync', {
      expected_user: account.id,
      since_revision: replica.revision,
      changes: uploadBatch(replica),
   });
   if (status === 401) throw new SessionExpired();
   if (error?.code === '42501') throw new AccessDenied();
   if (error) throw error;
   return exchangeSchema.parse(data);
}

/**
 * Reads the assigned username and refreshes the private photo when it changes.
 * @param accountId Expected signed-in user.
 * @param signal Cancels profile lookups when the account changes or closes.
 * @param cached Previously downloaded photo, when available.
 * @returns Independently updated identity fields for the UI.
 */
export async function readAccountProfile(
   accountId: string,
   signal: AbortSignal,
   cached?: CachedProfilePhoto
): Promise<AccountProfile> {
   const api = supabase();
   const { data: auth, error: authError } = await api.auth.getSession();
   if (authError) throw authError;
   if (auth.session?.user.id !== accountId || signal.aborted) return {};

   const [profile, photo] = await Promise.allSettled([
      api
         .rpc('get_my_profile')
         .abortSignal(signal)
         .maybeSingle()
         .then(({ data, error }) => {
            if (error) throw error;
            return data ? profileRow.parse(data).username : undefined;
         }),
      api
         .rpc('get_my_profile_photo')
         .abortSignal(signal)
         .maybeSingle()
         .then(async ({ data, error }) => {
            if (error) throw error;
            if (signal.aborted) return {};
            if (!data) {
               if (cached) await clearProfilePhoto(accountId).catch(() => undefined);
               return { photoUrl: undefined, photoVersion: undefined };
            }
            const row = profilePhotoRow.parse(data);
            if (!row.object_path.startsWith(accountId + '/')) return {};
            const version = encodeURIComponent(`${row.object_path}:${row.updated_at ?? ''}`);
            if (cached && cached.version === version && row.updated_at) {
               return { photoUrl: cached.uri, photoVersion: version };
            }
            const signed = await api.storage
               .from(row.bucket_id)
               .createSignedUrl(row.object_path, profilePhotoLifetime);
            if (signed.error) throw signed.error;
            const photoUrl = signed.data.signedUrl;
            try {
               const saved = await downloadProfilePhoto(accountId, version, photoUrl, signal);
               if (saved) return { photoUrl: saved.uri, photoVersion: version };
            } catch {
               // An unavailable cache should not prevent the signed image from rendering.
            }
            return { photoUrl, photoVersion: version };
         }),
   ]);
   return {
      ...(profile.status === 'fulfilled' && { username: profile.value }),
      ...(photo.status === 'fulfilled' && photo.value),
   };
}

/**
 * Ends this installation's session while retaining its offline journal.
 * @param online Whether the server can revoke the local session.
 * @returns Completion of device credential removal.
 */
export async function signOut(online: boolean) {
   try {
      if (online && configured)
         await supabase()
            .auth.signOut({ scope: 'local' })
            .catch(() => undefined);
   } finally {
      await writeCredential(authKey, '');
      await writeCredential(accountKey, '');
   }
}

/**
 * Verifies membership, merges the device library and uploads pending changes.
 * @param email Assigned email address.
 * @param password Password used only for this request.
 * @param progress Receives the percentage after each completed sign-in stage.
 * @returns Whether the account still has changes waiting to sync.
 */
export async function signIn(email: string, password: string, progress: (percent: number) => void) {
   const { data, error } = await supabase().auth.signInWithPassword({ email, password });
   if (error?.code === 'invalid_credentials') throw new InvalidLogin();
   if (error) throw error;
   try {
      const account = accountSchema.parse(data.user);
      progress(25);
      const stored = await loadReplica(account);
      const reply = await exchange(account, { ...stored, pending: [] });
      let replica = stored;
      let canUpload = true;
      if (!reply.accepted) {
         try {
            replica = reconcile(stored, stored, reply);
         } catch (problem) {
            if (!(problem instanceof Conflict)) throw problem;
            canUpload = false;
         }
      }
      progress(50);
      if (!replica.guestImported) {
         const { data: guest } = await loadReplica(null);
         if (hasData(guest)) {
            replica = {
               ...editReplica(replica, (current) => importData(current, guest, false, false), true),
               guestImported: true,
            };
         }
      }
      if (replica !== stored) await saveReplica(account, replica);
      await writeCredential(accountKey, JSON.stringify(account));
      if (!replica.pending.length || !canUpload) return !!replica.pending.length;
      progress(75);
      try {
         const uploaded = await exchange(account, replica);
         const next = reconcile(replica, replica, uploaded);
         await saveReplica(account, next);
         return !!next.pending.length;
      } catch {
         return true;
      }
   } catch (problem) {
      await signOut(true);
      throw problem;
   }
}
