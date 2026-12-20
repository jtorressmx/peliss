import { useEffect, useRef, useState } from 'react';
import { Linking, View } from 'react-native';

import { notify } from '@/src/notice';
import { useSession } from '@/src/session';
import { Sheet } from '@/src/sheets';
import { layout as l } from '@/src/theme';
import {
   accountRating,
   checkTmdbSession,
   connectAccount,
   publish,
   requestApproval,
   TmdbError,
   type TmdbProblem,
   tmdbProblem,
} from '@/src/tmdb';
import { Button } from '@/src/ui';

type Submission = { score: number; onSent?: () => void };
type Approval = { token: string; submission?: Submission };

/**
 * Looks up and publishes the active account's rating for a movie.
 * @param id Movie identifier, undefined for account checks or null to skip movie ratings.
 * @returns The remote score, submission controls and any account approval in progress.
 */
export function useTmdbRating(id?: number | null) {
   const { connected, credential } = useSession();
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
      if (!connected || !credential || id === null) return;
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
   }, [connected, credential, id, attempt]);

   /**
    * Links an account or sends a rating after approval.
    * @param submission Optional rating and successful submission callback.
    * @param submission.score Rating on the TMDB scale.
    * @param submission.onSent Receives no arguments and runs when the rating is confirmed.
    * @param token Optional token approved by the user.
    * @returns A promise for the submission or approval request.
    */
   async function submit(submission?: Submission, token?: string) {
      if (sending.current) return;
      if (!connected) {
         notify('Conéctate a internet para continuar con TMDB.');
         return;
      }
      sending.current = true;
      setBusy(true);
      try {
         if (token) {
            await connectAccount(credential, token);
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
      remote,
      approval,
      busy,
      linked: connection === undefined ? undefined : connection === 'linked',
      expired: connection === 'expired',
      problem: connected && failure?.attempt === attempt ? failure.problem : undefined,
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
   if (!approval) return null;
   return (
      <Sheet title="Vincular con TMDB" close={cancelApproval}>
         <View style={l.row}>
            <Button
               title="Autorizar en TMDB"
               variant="soft"
               onPress={() => {
                  Linking.openURL(
                     'https://www.themoviedb.org/authenticate/' + encodeURIComponent(approval.token)
                  ).catch(() => notify('No pudimos abrir TMDB. Inténtalo de nuevo.'));
               }}
            />
            <Button
               title={
                  busy
                     ? 'Un momento…'
                     : approval.submission
                       ? 'Confirmar envío'
                       : 'Confirmar vínculo'
               }
               onPress={() => submit(approval.submission, approval.token)}
            />
         </View>
      </Sheet>
   );
}
