import { useEffect, useRef, useState } from 'react';
import { Linking, Platform, Switch, View } from 'react-native';

import { mergeTmdbLibrary } from '@/src/library';
import type { Library } from '@/src/model';
import { notify } from '@/src/notice';
import { useSession } from '@/src/session';
import { Sheet } from '@/src/sheets';
import { layout as l, useColors } from '@/src/theme';
import {
   accountRating,
   checkTmdbSession,
   connectAccount,
   publish,
   requestApproval,
   syncTmdbLibrary,
   TmdbError,
   type TmdbProblem,
   tmdbProblem,
   tmdbScore,
} from '@/src/tmdb';
import { tmdbMessages } from '@/src/tmdb-feedback';
import { Button, type NoticeMessage, StatusIcon, T } from '@/src/ui';

type Submission = { score: number; onSent?: () => void };
type Approval = { token: string; submission?: Submission };

/**
 * Sends saved scores sequentially and resumes pending work after reconnection.
 * @param library Committed local records.
 * @param credential Catalog credential.
 * @param enabled Whether the account allows automatic uploads.
 * @param connected Whether the network is available.
 * @returns Nothing.
 */
export function useRatingSync(
   library: Library,
   credential: string,
   enabled: boolean,
   connected: boolean
) {
   const sent = useRef(new Map<string, number>());
   const queue = useRef(Promise.resolve());
   const [retry, setRetry] = useState(0);
   useEffect(() => {
      sent.current.clear();
   }, [credential, enabled]);
   useEffect(() => {
      if (!connected || !enabled || !credential) return;
      let cancelled = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      /**
       * Checks remote scores before writing local changes. Takes no inputs.
       * @returns A promise for this pass through the library.
       */
      async function upload() {
         let failed = false;
         for (const [id, entry] of Object.entries(library)) {
            if (cancelled) return;
            if (entry.viewing?.ratingLocalOnly || entry.progress?.ratingLocalOnly) continue;
            const score = tmdbScore(entry.viewing?.rating ?? entry.progress?.rating ?? null);
            if (score === null || sent.current.get(id) === score) continue;
            try {
               const saved = await publish(
                  credential,
                  entry.movie.id,
                  score,
                  entry.movie.media,
                  () => cancelled,
                  { previous: sent.current.get(id), synced: entry.tmdbRatingSync }
               );
               if (saved === null) continue;
               if (!saved) return;
               if (!cancelled) sent.current.set(id, score);
            } catch (error) {
               if (error instanceof TmdbError && error.status === 404) continue;
               failed = true;
               break;
            }
         }
         if (!cancelled && failed) {
            timer = setTimeout(() => setRetry((n) => n + 1), 60000);
         }
      }
      queue.current = queue.current.then(upload);
      return () => {
         cancelled = true;
         clearTimeout(timer);
      };
   }, [library, credential, enabled, connected, retry]);
}

/**
 * Displays the automatic rating permission.
 * @param props Switch settings.
 * @param props.enabled Whether automatic uploads are selected.
 * @param props.busy Whether the preference is being saved.
 * @param props.change Receives the requested permission.
 * @param props.label Optional scope-specific switch label.
 * @param props.description Optional description of the scope and effect.
 * @returns The permission label and switch.
 */
export function AutomaticRatings({
   enabled,
   busy,
   change,
   label = 'Enviar calificaciones automáticamente',
   description = 'Las calificaciones de tu biblioteca pueden reemplazar las de TMDB. Las calificaciones personales se quedan en Peliss.',
}: {
   enabled: boolean;
   busy: boolean;
   change: (enabled: boolean) => void;
   label?: string;
   description?: string;
}) {
   const c = useColors();
   return (
      <View style={l.row}>
         <View style={[l.fill, l.filmStatus]}>
            <T kind="label">{label}</T>
            <T kind="small" color={c.muted}>
               {description}
            </T>
         </View>
         <Switch
            accessibilityLabel={label}
            value={enabled}
            disabled={busy}
            trackColor={{ false: c.faint, true: c.accent }}
            thumbColor={c.surface}
            {...(Platform.OS === 'web' && { activeThumbColor: c.surface })}
            onValueChange={change}
         />
      </View>
   );
}

/**
 * Offers a comparison and transfer with the linked TMDB account.
 * @param props Transfer controls.
 * @param props.disabled Whether another account operation is in progress.
 * @param props.onTransferState Receives whether account settings should be locked during transfer.
 * @param props.onExpired Refreshes the account link status after a rejected session.
 * @returns Transfer actions and their latest result.
 */
export function TmdbLibraryTransfer({
   disabled,
   onTransferState,
   onExpired,
}: {
   disabled: boolean;
   onTransferState: (busy: boolean) => void;
   onExpired: () => void;
}) {
   const s = useSession();
   const c = useColors();
   const request = useRef<AbortController | null>(null);
   const [transfer, setTransfer] = useState(false);
   const [result, setResult] = useState<NoticeMessage>();
   useEffect(() => () => request.current?.abort(), []);

   /**
    * Synchronizes the current library with the linked account. Takes no inputs.
    * @returns A promise that settles after the transfer and feedback.
    */
   async function run() {
      if (disabled || request.current) return;
      const controller = new AbortController();
      const { signal } = controller;
      request.current = controller;
      setTransfer(true);
      setResult(undefined);
      onTransferState(true);
      try {
         const { accountId, items, unavailable, conflicts } = await syncTmdbLibrary(
            s.credential,
            s.account,
            s.library,
            signal
         );
         if (signal.aborted) return;
         const updated = Date.now();
         await s.edit((current) => {
            const library = mergeTmdbLibrary(current.library, items, updated, accountId);
            return library === current.library ? current : { ...current, library };
         });
         if (!signal.aborted)
            setResult({
               text: [
                  'Comparación terminada.',
                  conflicts
                     ? `Se conservaron ambas versiones en ${conflicts === 1 ? '1 calificación' : `${conflicts} calificaciones`}.`
                     : '',
                  unavailable
                     ? `TMDB no encontró ${unavailable === 1 ? '1 título' : `${unavailable} títulos`}.`
                     : '',
               ]
                  .filter(Boolean)
                  .join(' '),
            });
      } catch (error) {
         if (signal.aborted) return;
         if (error instanceof TmdbError && error.invalidSession) {
            onExpired();
            setResult({ text: 'Vuelve a vincular tu cuenta de TMDB y reintenta.', error: true });
         } else {
            const [, recovery] = tmdbMessages[tmdbProblem(error, s.connected)];
            setResult({
               text: `La sincronización no terminó. ${recovery}`,
               error: true,
            });
         }
      } finally {
         request.current = null;
         if (!signal.aborted) setTransfer(false);
         onTransferState(false);
      }
   }

   return (
      <View style={l.group}>
         <View style={[l.center, l.feedback]}>
            <StatusIcon name="data" prominent />
            <T color={c.muted} style={l.centerText}>
               Compara tus calificaciones, favoritas y títulos por ver con TMDB.
            </T>
         </View>
         <View style={l.feedback}>
            <Button
               title={transfer ? 'Sincronizando…' : 'Sincronizar ahora'}
               disabled={disabled || transfer}
               onPress={run}
            />
            {result && (
               <T
                  kind="small"
                  accessibilityLiveRegion="polite"
                  color={result.error ? c.danger : c.muted}
               >
                  {result.text}
               </T>
            )}
         </View>
      </View>
   );
}

/**
 * Looks up and publishes the active account's rating for a movie.
 * @param id Movie identifier, undefined for account checks or null to skip movie ratings.
 * @returns The remote score, submission controls and any account approval in progress.
 */
export function useTmdbRating(id?: number | null) {
   const { connected, credential, tmdbSync, setTmdbSync, setAutoRatings } = useSession();
   const enabled = tmdbSync === 'active';
   const [remote, setRemote] = useState<number | null>();
   const [approval, setApproval] = useState<Approval>();
   const [busy, setBusy] = useState(false);
   const [connection, setConnection] = useState<Awaited<ReturnType<typeof checkTmdbSession>>>();
   const [attempt, setAttempt] = useState(0);
   const [failure, setFailure] = useState<{ attempt: number; problem: TmdbProblem }>();
   const active = useRef(false);
   const sending = useRef(false);
   const revision = useRef(0);
   useEffect(() => {
      active.current = true;
      return () => {
         active.current = false;
      };
   }, []);
   useEffect(() => {
      if (!enabled || !connected || !credential || id === null) return;
      let current = true;
      const version = revision.current;
      if (id === undefined) {
         checkTmdbSession(credential).then(
            (value) => {
               if (current && revision.current === version) {
                  setConnection(value);
                  setFailure(undefined);
               }
            },
            (error: unknown) => {
               if (current && revision.current === version) {
                  setConnection(undefined);
                  setFailure({ attempt, problem: tmdbProblem(error, true) });
               }
            }
         );
         return () => {
            current = false;
         };
      }
      accountRating(credential, id, attempt > 0).then(
         (score) => {
            if (current && revision.current === version) {
               setRemote(score);
               setFailure(undefined);
            }
         },
         (error: unknown) => {
            if (current && revision.current === version) {
               setRemote(undefined);
               setFailure({ attempt, problem: tmdbProblem(error, true) });
            }
         }
      );
      return () => {
         current = false;
      };
   }, [connected, credential, id, attempt, enabled]);

   /**
    * Links an account or sends a rating after approval.
    * @param submission Optional rating and successful submission callback.
    * @param submission.score Rating on the TMDB scale.
    * @param submission.onSent Receives no arguments and runs when the rating is confirmed.
    * @param token Optional token approved by the user.
    * @param automatic Whether the user approved automatic rating uploads.
    * @returns A promise for the submission or approval request.
    */
   async function submit(submission?: Submission, token?: string, automatic = false) {
      if (sending.current || !connected || !credential || tmdbSync === 'paused') return;
      if (submission && !enabled) return;
      sending.current = true;
      setBusy(true);
      try {
         if (token) {
            await connectAccount(credential, token, automatic);
            setAutoRatings(automatic);
            setTmdbSync('active');
            if (!active.current) return;
            revision.current++;
            setApproval(undefined);
            setConnection('linked');
            setFailure(undefined);
            if (!submission) return;
         }
         if (id != null && submission && (await publish(credential, id, submission.score))) {
            if (!active.current) return;
            revision.current++;
            setRemote(submission.score);
            submission.onSent?.();
         } else if (active.current) {
            const nextToken = await requestApproval(credential);
            if (active.current) setApproval({ token: nextToken, submission });
         }
      } catch (error) {
         if (!active.current) return;
         if (error instanceof TmdbError && (error.code === 36 || error.code === 41)) {
            notify('Autoriza Peliss en TMDB y vuelve para confirmar.');
         } else if (error instanceof TmdbError && (error.code === 33 || error.code === 35)) {
            setApproval(undefined);
            notify('La autorización caducó. Vuelve a solicitarla.');
         } else {
            notify(
               submission
                  ? 'No se pudo enviar tu calificación a TMDB. Inténtalo de nuevo.'
                  : 'No se pudo vincular tu cuenta de TMDB. Inténtalo de nuevo.'
            );
         }
      } finally {
         sending.current = false;
         if (active.current) setBusy(false);
      }
   }

   /**
    * Dismisses the pending account approval. Takes no inputs.
    * @returns Nothing.
    */
   function cancelApproval() {
      if (!sending.current) setApproval(undefined);
   }

   return {
      remote: enabled ? remote : undefined,
      approval: connected && tmdbSync !== 'paused' ? approval : undefined,
      busy,
      linked: enabled && connection === 'linked',
      needsLink: tmdbSync === 'unlinked' || connection === 'expired' || connection === 'unlinked',
      expired: enabled && connection === 'expired',
      problem: enabled && connected && failure?.attempt === attempt ? failure.problem : undefined,
      retry: () => setAttempt((n) => n + 1),
      submit,
      cancelApproval,
   };
}

/**
 * Lets the user approve access and resume a requested submission.
 * @param props Approval controls.
 * @param props.rating Active movie rating controls.
 * @returns An account approval sheet, when needed.
 */
export function TmdbApproval({ rating }: { rating: ReturnType<typeof useTmdbRating> }) {
   const { approval, busy, cancelApproval, submit } = rating;
   const [automatic, setAutomatic] = useState(true);
   const [openedApproval, setOpenedApproval] = useState<Approval>();
   const [opening, setOpening] = useState(false);
   const c = useColors();
   if (!approval) return null;
   const confirming = openedApproval === approval;

   /**
    * Opens the current authorization in TMDB.
    * @param current Pending approval whose link is being opened.
    * @returns A promise that settles after opening the link or reporting a failure.
    */
   async function openAuthorization(current: Approval) {
      setOpening(true);
      try {
         await Linking.openURL(
            'https://www.themoviedb.org/authenticate/' + encodeURIComponent(current.token)
         );
         setOpenedApproval(current);
      } catch {
         notify('No pudimos abrir TMDB. Inténtalo más tarde.');
      } finally {
         setOpening(false);
      }
   }

   return (
      <Sheet
         title={confirming ? 'Confirma en Peliss' : 'Autoriza en TMDB'}
         close={cancelApproval}
         back={confirming && !busy ? () => setOpenedApproval(undefined) : undefined}
      >
         <View style={l.group}>
            <T color={c.muted}>
               {confirming
                  ? 'Cuando hayas autorizado a Peliss en TMDB, confirma aquí.'
                  : 'Abre TMDB, permite el acceso a Peliss y vuelve a la app.'}
            </T>
            {confirming && !approval.submission && (
               <View style={[l.panel, { backgroundColor: c.bg }]}>
                  <AutomaticRatings enabled={automatic} busy={busy} change={setAutomatic} />
               </View>
            )}
            {confirming ? (
               <Button
                  disabled={busy}
                  title={
                     busy
                        ? 'Confirmando…'
                        : approval.submission
                          ? 'Confirmar envío'
                          : 'Confirmar vínculo'
                  }
                  onPress={() =>
                     submit(approval.submission, approval.token, !approval.submission && automatic)
                  }
               />
            ) : (
               <Button
                  title={opening ? 'Abriendo TMDB…' : 'Abrir TMDB'}
                  icon="arrow"
                  disabled={opening || busy}
                  onPress={() => openAuthorization(approval)}
               />
            )}
         </View>
      </Sheet>
   );
}
