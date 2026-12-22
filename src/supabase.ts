import 'react-native-url-polyfill/auto';

import { createClient, type SupabaseClient } from '@supabase/supabase-js';

import { accountKey, authKey, readCredential, writeCredential } from '@/src/credentials';
import { Conflict, exchangeSchema, reconcile, type Replica, uploadBatch } from '@/src/journal';
import { type Account, accountSchema, loadReplica, saveReplica } from '@/src/storage';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL ?? 'https://amvwrxhyudilekikbnif.supabase.co';
const publishableKey =
   process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??
   'sb_publishable_w58-G8buW5gHx3OP1R78Pw_K0PZx58m';
export const configured = !!url && !!publishableKey;
let client: SupabaseClient | undefined;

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
 * Creates a single project client on first use. Takes no inputs.
 * @returns The Peliss client with device-local session storage.
 */
function supabase() {
   if (!url || !publishableKey) throw new Error('Missing Supabase configuration');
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
 * Verifies membership before switching libraries. Pending edits are never uploaded here.
 * @param email Assigned email address.
 * @param password Password used only for this request.
 * @returns Completion of the account switch.
 */
export async function signIn(email: string, password: string) {
   const { data, error } = await supabase().auth.signInWithPassword({ email, password });
   if (error?.code === 'invalid_credentials') throw new InvalidLogin();
   if (error) throw error;
   try {
      const account = accountSchema.parse(data.user);
      const replica = await loadReplica(account);
      const reply = await exchange(account, { ...replica, pending: [] });
      if (!reply.accepted) {
         try {
            await saveReplica(account, reconcile(replica, replica, reply));
         } catch (problem) {
            if (!(problem instanceof Conflict)) throw problem;
         }
      }
      await writeCredential(accountKey, JSON.stringify(account));
   } catch (problem) {
      await signOut(true);
      throw problem;
   }
}
