import { ActivityIndicator, View } from 'react-native';

import { layout as l, useColors } from '@/src/theme';
import type { TmdbProblem } from '@/src/tmdb';
import { Button, T } from '@/src/ui';

export const tmdbMessages = {
   offline: ['Sin conexión a internet', 'Conéctate a internet para volver a consultar TMDB.'],
   key: ['TMDB rechazó la clave', 'Revisa o sustituye tu clave de TMDB.'],
   timeout: ['TMDB tardó en responder', 'Vuelve a intentarlo en un momento.'],
   service: ['TMDB no está disponible por ahora', 'Vuelve a intentarlo en un momento.'],
   network: ['No pudimos conectar con TMDB', 'Comprueba tu conexión y vuelve a intentarlo.'],
   response: ['No pudimos cargar los datos de TMDB', 'Vuelve a intentarlo.'],
};

/**
 * Shows the current catalog problem and its recovery actions.
 * @param props Feedback options.
 * @param props.problem Problem affecting the request.
 * @param props.retry Optional action to repeat the request.
 * @param props.settings Optional action to open the TMDB connection screen.
 * @param props.local Whether the screen is showing library results.
 * @returns A status panel for the current request.
 */
export function TmdbFeedback({
   problem,
   retry,
   settings,
   local,
}: {
   problem: TmdbProblem;
   retry?: () => void;
   settings?: () => void;
   local?: boolean;
}) {
   const c = useColors();
   const [title, detail] = tmdbMessages[problem];
   return (
      <View style={[l.panel, l.feedback, { backgroundColor: c.surface }]}>
         <View accessibilityRole="alert" style={l.feedback}>
            <T kind="item">{title}</T>
            <T color={c.muted}>{local ? 'Puedes seguir consultando tu biblioteca.' : detail}</T>
         </View>
         {(retry || settings) && (
            <View style={l.row}>
               {retry && (
                  <Button
                     title="Reintentar"
                     variant={settings ? 'quiet' : 'soft'}
                     onPress={retry}
                  />
               )}
               {settings && <Button title="Revisar conexión" variant="soft" onPress={settings} />}
            </View>
         )}
      </View>
   );
}

/**
 * Announces a request in progress.
 * @param props Status options.
 * @param props.label Visible description of the pending request.
 * @param props.preview Optional catalog shape to reserve while content loads.
 * @returns A progress message.
 */
export function TmdbLoading({ label, preview }: { label: string; preview?: 'cover' | 'list' }) {
   const c = useColors();
   const placeholder = { backgroundColor: c.subtle };
   return (
      <View style={l.feedback} accessibilityLiveRegion="polite">
         <View style={l.row}>
            <ActivityIndicator color={c.accent} />
            <T color={c.muted}>{label}</T>
         </View>
         {preview === 'cover' && <View style={[l.loadingCover, placeholder]} />}
         {preview === 'list' && (
            <View style={l.row}>
               <View style={[l.loadingPoster, placeholder]} />
               <View style={[l.fill, l.feedback]}>
                  <View style={[l.loadingLine, placeholder, { width: '66%' }]} />
                  <View style={[l.loadingLine, placeholder, { width: '39%' }]} />
               </View>
            </View>
         )}
      </View>
   );
}
