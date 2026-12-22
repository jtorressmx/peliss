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
import { useSession } from '@/src/session';
import {
   AccessDenied,
   configured,
   exchange,
   SessionExpired,
   signIn,
   signOut,
} from '@/src/supabase';

interface Cloud {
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
 * Runs one foreground exchange at a time, retrying after reconnect and resume.
 * @param props Replication options.
 * @param props.replica Last durable journal.
 * @param props.commit Queues changes with local writes.
 * @param props.reload Reopens storage after authentication changes.
 * @param props.children Application views.
 * @returns Views with owner-specific replication controls.
 */
export function SyncProvider({
   replica,
   commit,
   reload,
   children,
}: {
   replica: Replica;
   commit: (update: (value: Replica) => Replica) => Promise<void>;
   reload: () => void;
   children: ReactNode;
}) {
   const { account, connected } = useSession();
   const running = useRef(false);
   const [busy, setBusy] = useState(false);
   const [checked, setChecked] = useState<number>();
   const [problem, setProblem] = useState<string>();
   const [conflict, setConflict] = useState<{ error: Conflict; replica: Replica }>();
   const pending = replica.pending.length;
   const active = !!account && connected && configured;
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
         if (credentials) await signIn(credentials.email, credentials.password);
         else await signOut(connected);
         reload();
      } catch (error) {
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
