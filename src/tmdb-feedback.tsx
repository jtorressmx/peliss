import { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { layout as l, useColors } from '@/src/theme';
import type { TmdbProblem } from '@/src/tmdb';
import { Button, T } from '@/src/ui';

export const tmdbMessages = {
   offline: ['Sin conexión a internet', 'Conéctate a internet para volver a consultar TMDB.'],
   key: ['TMDB rechazó la clave', 'Revisa o sustituye tu clave de TMDB.'],
   timeout: ['No recibimos respuesta a tiempo', 'Comprueba tu conexión y vuelve a intentarlo.'],
   limit: [
      'El catálogo recibió demasiadas solicitudes',
      'Espera un momento y vuelve a intentarlo.',
   ],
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
 * @param props.search Search results still available after a request failure.
 * @returns A status panel for the current request.
 */
export function TmdbFeedback({
   problem,
   retry,
   settings,
   local,
   search,
}: {
   problem: TmdbProblem;
   retry?: () => void;
   settings?: () => void;
   local?: boolean;
   search?: 'empty' | 'partial' | 'page';
}) {
   const c = useColors();
   const [title, detail] = tmdbMessages[problem];
   if (search && (problem === 'timeout' || problem === 'limit')) {
      const empty = search === 'empty';
      return (
         <View style={empty ? [l.center, l.emptyLibrary] : l.row}>
            <View style={empty ? [l.center, l.feedback] : l.fill} accessibilityRole="alert">
               {empty && (
                  <T kind="item" style={l.centerText}>
                     No pudimos completar la búsqueda
                  </T>
               )}
               <T color={c.muted} style={empty ? l.centerText : undefined}>
                  {problem === 'limit'
                     ? `${title}. ${detail}`
                     : empty
                       ? 'El catálogo no respondió a tiempo. Puedes volver a intentarlo sin cambiar tu búsqueda.'
                       : search === 'page'
                         ? 'La siguiente página no se cargó a tiempo.'
                         : 'Algunos resultados no llegaron a tiempo.'}
               </T>
            </View>
            {retry && <Button compact variant="soft" title="Reintentar" onPress={retry} />}
         </View>
      );
   }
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
 * @param props.slowLabel Optional update for longer waits.
 * @param props.preview Optional catalog shape to reserve while content loads.
 * @returns A progress message.
 */
export function TmdbLoading({
   label,
   slowLabel,
   preview,
}: {
   label: string;
   slowLabel?: string;
   preview?: 'cover' | 'list';
}) {
   const c = useColors();
   const [slow, setSlow] = useState(false);
   useEffect(() => {
      if (!slowLabel) return;
      const timer = setTimeout(() => setSlow(true), 2500);
      return () => clearTimeout(timer);
   }, [slowLabel]);
   const placeholder = { backgroundColor: c.subtle };
   return (
      <View style={l.feedback} accessibilityLiveRegion="polite">
         <View style={l.row}>
            <ActivityIndicator color={c.accent} />
            <T color={c.muted} style={l.fill}>
               {slow && slowLabel ? slowLabel : label}
            </T>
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
