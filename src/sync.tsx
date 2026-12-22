import {
   createContext,
   type ReactNode,
   useCallback,
   useContext,
   useEffect,
   useRef,
   useState,
} from 'react';
import { AppState } from 'react-native';

import { Conflict, reconcile, type Replica, type Resolution } from '@/src/journal';
import { clearProfilePhoto, readProfilePhoto } from '@/src/profile-photo';
import { complete, completeCollection } from '@/src/tmdb';
import { useSession } from '@/src/session';
import {
   AccessDenied,
   type AccountProfile,
   configured,
   exchange,
   profilePhotoLifetime,
   readAccountProfile,
   SessionExpired,
   signIn,
   signOut,
} from '@/src/supabase';
import type { NoticeMessage } from '@/src/ui';

interface Cloud {
   profile?: AccountProfile;
   profileLoading: boolean;
   status: string;
   problem?: string;
   busy: boolean;
   pending: number;
   conflicts: string[];
   syncedAt?: number;
   sync: (decision?: Resolution) => Promise<void>;
   switchAccount: (credentials?: { email: string; password: string }) => Promise<void>;
}
const CloudContext = createContext<Cloud | null>(null);

/**
 * Reads replication state without changing the journal context. Takes no inputs.
 * @returns Status and actions for the current owner.
 */
export function useCloud() {
   const cloud = useContext(CloudContext);
   if (!cloud) throw new Error('Missing sync provider');
   return cloud;
}

/**
 * Shares the signed-in user's display identity across account screens.
 * @param accountId Current owner, when signed in.
 * @param active Whether remote profile reads are available.
 * @returns Current identity and whether its first lookup is pending.
 */
function useAccountProfile(accountId: string | undefined, active: boolean) {
   const [profile, setProfile] = useState<{ id: string; data: AccountProfile }>();
   useEffect(() => {
      if (!active || !accountId) return;
      const owner = accountId;
      const controller = new AbortController();
      const { signal } = controller;
      let running = false;
      let refreshAt = 0;

      /**
       * Refreshes the identity and renews its signed photo link. Takes no inputs.
       * @returns Completion of the optional profile lookup.
       */
      async function refresh() {
         if (running || signal.aborted || Date.now() < refreshAt) return;
         running = true;
         try {
            const cached = await readProfilePhoto(owner).catch(() => undefined);
            if (signal.aborted) return;
            if (cached) {
               setProfile((previous) =>
                  previous?.id === owner && previous.data.photoVersion === cached.version
                     ? previous
                     : { id: owner, data: { photoUrl: cached.uri, photoVersion: cached.version } }
               );
            }
            const data = await readAccountProfile(owner, signal, cached);
            if (!signal.aborted) {
               setProfile((previous) => ({
                  id: owner,
                  data: { ...(previous?.id === owner ? previous.data : undefined), ...data },
               }));
            }
            refreshAt = Date.now() + (profilePhotoLifetime - 60) * 1000;
         } catch {
            if (!signal.aborted)
               setProfile((previous) =>
                  previous?.id === owner ? previous : { id: owner, data: {} }
               );
            refreshAt = Date.now() + 60000;
         } finally {
            running = false;
         }
      }

      void refresh();
      const timer = setInterval(() => {
         if (AppState.currentState === 'active' || AppState.currentState === null) void refresh();
      }, 30000);
      const listener = AppState.addEventListener('change', (state) => {
         if (state === 'active') void refresh();
      });
      return () => {
         controller.abort();
         clearInterval(timer);
         listener.remove();
      };
   }, [accountId, active]);
   const current = profile?.id === accountId ? profile : undefined;
   return { profile: current?.data, profileLoading: active && !current };
}

/**
 * Resolves synced identifiers through TMDB and stores only local catalog details.
 * @param replica Durable snapshot containing unresolved identifiers.
 * @param commit Queues metadata with other journal changes.
 * @param credential Local TMDB key, empty while offline.
 * @returns Nothing.
 */
function useLocalCatalog(
   replica: Replica,
   commit: (update: (value: Replica) => Replica) => Promise<void>,
   credential: string
) {
   const latest = useRef(replica);
   useEffect(() => {
      latest.current = replica;
   }, [replica]);
   useEffect(() => {
      if (!credential) return;
      const controller = new AbortController();
      let loading = false;
      /**
       * Resolves pending records with at most two concurrent requests.
       * @returns Completion of the queued lookups.
       */
      async function load() {
         if (loading || controller.signal.aborted) return;
         loading = true;
         const { data } = latest.current;
         const tasks = [
            ...Object.entries(data.library)
               .filter(([, entry]) => entry.movie.catalogPending)
               .map(([id, entry]) => async () => {
                  const movie = await complete(credential, entry.movie, false, controller.signal);
                  if (controller.signal.aborted || movie.catalogPending) return;
                  await commit((current) => {
                     const saved = current.data.library[id];
                     if (!saved?.movie.catalogPending) return current;
                     return {
                        ...current,
                        data: {
                           ...current.data,
                           library: { ...current.data.library, [id]: { ...saved, movie } },
                        },
                     };
                  });
               }),
            ...data.savedCollections
               .filter((group) => group.catalogPending)
               .map((group) => async () => {
                  const collection = await completeCollection(
                     credential,
                     group.id,
                     controller.signal
                  );
                  if (controller.signal.aborted) return;
                  await commit((current) => ({
                     ...current,
                     data: {
                        ...current.data,
                        savedCollections: current.data.savedCollections.map((saved) =>
                           saved.id === group.id && saved.catalogPending ? collection : saved
                        ),
                     },
                  }));
               }),
         ];
         try {
            for (let index = 0; index < tasks.length && !controller.signal.aborted; index += 2)
               await Promise.allSettled(tasks.slice(index, index + 2).map((task) => task()));
         } finally {
            loading = false;
         }
      }
      void load();
      const retry = setInterval(() => {
         if (AppState.currentState === 'active' || AppState.currentState === null) void load();
      }, 120000);
      return () => {
         clearInterval(retry);
         controller.abort();
      };
   }, [credential, replica.revision, commit]);
}

/**
 * Runs one foreground exchange at a time, retrying after reconnect and resume.
 * @param props Replication options.
 * @param props.replica Last durable journal.
 * @param props.commit Queues changes with local writes.
 * @param props.reload Reopens storage after authentication changes.
 * @param props.onAccountNotice Updates the sign-in synchronization notification.
 * @param props.children Application views.
 * @returns Views with owner-specific replication controls.
 */
export function SyncProvider({
   replica,
   commit,
   reload,
   onAccountNotice,
   children,
}: {
   replica: Replica;
   commit: (update: (value: Replica) => Replica) => Promise<void>;
   reload: () => void;
   onAccountNotice: (notice: NoticeMessage | undefined) => void;
   children: ReactNode;
}) {
   const { account, connected, credential } = useSession();
   useLocalCatalog(replica, commit, connected ? credential : '');
   const running = useRef(false);
   const [busy, setBusy] = useState(false);
   const [signingOut, setSigningOut] = useState(false);
   const [checked, setChecked] = useState<number>();
   const [problem, setProblem] = useState<string>();
   const [conflict, setConflict] = useState<{ error: Conflict; replica: Replica }>();
   const pending = replica.pending.length;
   const active = !!account && connected && configured;
   const { profile, profileLoading } = useAccountProfile(account?.id, active && !signingOut);
   /**
    * Exchanges a snapshot and acknowledges only its unchanged records.
    * @param decision Explicit choice for the previously observed conflict.
    * @returns Completion of the exchange and local persistence.
    */
   const sync = useCallback(
      async (decision?: Resolution) => {
         if (!account || !active || running.current || (!decision && conflict)) return;
         running.current = true;
         setBusy(true);
         setProblem(undefined);
         try {
            const reply = await exchange(account, replica);
            await commit((current) => {
               const confirmed =
                  conflict?.replica === current && conflict.error.revision === reply.revision;
               return reconcile(current, replica, reply, confirmed ? decision : undefined);
            });
            setChecked(Date.now());
            setConflict(undefined);
         } catch (error) {
            if (error instanceof Conflict) setConflict({ error, replica });
            else if (error instanceof AccessDenied)
               setProblem('Esta cuenta ya no tiene acceso a Peliss.');
            else if (error instanceof SessionExpired)
               setProblem('La sesión caducó. Cierra sesión y vuelve a entrar con la misma cuenta.');
            else
               setProblem(
                  'No se pudo sincronizar. Tus datos siguen en este dispositivo. Se reintentará automáticamente.'
               );
         } finally {
            running.current = false;
            setBusy(false);
         }
      },
      [account, active, replica, commit, conflict]
   );

   useEffect(() => {
      if (!active || conflict) return;
      const refresh = () => {
         if (AppState.currentState === 'active' || AppState.currentState === null) void sync();
      };
      const timer = setTimeout(refresh, pending ? 900 : 100);
      const interval = setInterval(refresh, 120000);
      const listener = AppState.addEventListener('change', (state) => {
         if (state === 'active') void sync();
      });
      return () => {
         clearTimeout(timer);
         clearInterval(interval);
         listener.remove();
      };
   }, [active, sync, conflict, pending]);

   /**
    * Switches journals only after authentication and membership checks.
    * @param credentials Assigned login, omitted when returning to guest mode.
    * @returns Completion of the credential change.
    */
   async function switchAccount(credentials?: { email: string; password: string }) {
      if (running.current) return;
      running.current = true;
      setBusy(true);
      try {
         if (credentials) {
            onAccountNotice({ text: 'Conectando tu cuenta…', progress: 0 });
            const pending = await signIn(credentials.email, credentials.password, (progress) => {
               onAccountNotice({ text: 'Sincronizando tu biblioteca…', progress });
            });
            onAccountNotice(
               pending
                  ? { text: 'Sincronización pendiente. Revisa el estado en Cuenta de Peliss.' }
                  : { text: 'Biblioteca sincronizada', progress: 100 }
            );
         } else {
            setSigningOut(true);
            onAccountNotice(undefined);
            await signOut(connected);
            if (account) await clearProfilePhoto(account.id).catch(() => undefined);
         }
         reload();
      } catch (error) {
         setSigningOut(false);
         onAccountNotice(undefined);
         running.current = false;
         setBusy(false);
         throw error;
      }
   }
   let status = checked ? 'Al día' : 'Comprobando cambios…';
   if (!configured) status = 'Sin configurar';
   else if (!connected) status = 'Sin conexión';
   else if (busy) status = 'Sincronizando…';
   else if (conflict) status = 'Cambios en conflicto';
   else if (problem) status = 'Sincronización pendiente';
   else if (pending) status = 'Cambios pendientes';
   return (
      <CloudContext.Provider
         value={{
            profile,
            profileLoading,
            busy,
            pending,
            status,
            conflicts: conflict?.error.keys ?? [],
            problem,
            syncedAt: checked ?? replica.syncedAt,
            sync,
            switchAccount,
         }}
      >
         {children}
      </CloudContext.Provider>
   );
}
