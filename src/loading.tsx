import { useEffect, useState } from 'react';
import { AccessibilityInfo, Animated, Platform, View } from 'react-native';

import { gridColumns } from '@/src/model';
import { layout as l, loadingMotion, useColors } from '@/src/theme';
import { T } from '@/src/ui';

type Preview = 'cover' | 'posters' | 'list' | 'controls';

/**
 * Animates pending feedback when the system allows motion. Takes no inputs.
 * @returns An animated value ranging from zero to one.
 */
function useLoadingAnimation() {
   const [position] = useState(() => new Animated.Value(0));
   useEffect(() => {
      const animation = Animated.loop(
         Animated.sequence(
            [1, 0].map((toValue) =>
               Animated.timing(position, {
                  toValue,
                  duration: loadingMotion.duration,
                  isInteraction: false,
                  useNativeDriver: Platform.OS !== 'web',
               })
            )
         )
      );
      let mounted = true;
      /**
       * Applies the current motion preference.
       * @param reduced Whether the system requests reduced motion.
       * @returns Nothing.
       */
      function update(reduced: boolean) {
         if (!mounted) return;
         animation.stop();
         position.setValue(0);
         if (!reduced) animation.start();
      }
      const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', update);
      void AccessibilityInfo.isReduceMotionEnabled().then(update, () => update(true));
      return () => {
         mounted = false;
         subscription.remove();
         animation.stop();
      };
   }, [position]);
   return position;
}

/**
 * Indicates a pending request without moving the surrounding content. Takes no inputs.
 * @returns A small progress bar that respects reduced motion.
 */
function PendingBar() {
   const c = useColors();
   const position = useLoadingAnimation();
   return (
      <View aria-hidden style={[l.loadingTrack, { backgroundColor: c.line }]}>
         <Animated.View
            style={[
               l.loadingSegment,
               {
                  backgroundColor: c.accent,
                  transform: [
                     {
                        translateX: position.interpolate({
                           inputRange: [0, 1],
                           outputRange: [0, loadingMotion.travel],
                        }),
                     },
                  ],
               },
            ]}
         />
      </View>
   );
}

/**
 * Reserves space matching the incoming content.
 * @param props Placeholder options.
 * @param props.preview Layout to reserve.
 * @param props.rows Number of rows to draw.
 * @returns Placeholders hidden from assistive technology.
 */
function LoadingPreview({ preview, rows }: { preview: Preview; rows: number }) {
   const c = useColors();
   const position = useLoadingAnimation();
   const opacity = position.interpolate({ inputRange: [0, 1], outputRange: [1, 0.6] });
   const fill = { backgroundColor: c.line };
   if (preview === 'cover')
      return <Animated.View aria-hidden style={[l.loadingCover, fill, { opacity }]} />;
   return (
      <Animated.View
         aria-hidden
         importantForAccessibility="no-hide-descendants"
         style={[l.group, { opacity }]}
      >
         {Array.from({ length: rows }, (_, row) => (
            <View key={row} style={preview === 'posters' ? l.similarRow : l.row}>
               {preview === 'posters' ? (
                  Array.from({ length: gridColumns }, (_, column) => (
                     <View key={column} style={[l.fill, l.filmStatus]}>
                        <View style={[l.posterTile, fill]} />
                        <View style={[l.loadingLine, l.loadingTitle, fill]} />
                        <View style={[l.loadingLine, l.loadingSubtitle, fill]} />
                     </View>
                  ))
               ) : preview === 'list' ? (
                  <>
                     <View style={[l.loadingPoster, fill]} />
                     <View style={[l.fill, l.feedback]}>
                        <View style={[l.loadingLine, l.loadingTitle, fill]} />
                        <View style={[l.loadingLine, l.loadingSubtitle, fill]} />
                     </View>
                  </>
               ) : (
                  <View style={[l.fill, l.choiceRow, l.row, { backgroundColor: c.surface }]}>
                     <View style={[l.loadingLine, l.loadingSubtitle, fill]} />
                  </View>
               )}
            </View>
         ))}
      </Animated.View>
   );
}

/**
 * Announces a pending operation and reserves room for its result.
 * @param props Loading options.
 * @param props.label Description for assistive technology.
 * @param props.preview Optional placeholder layout.
 * @param props.rows How many placeholder rows to draw.
 * @param props.slowLabel Message to show during prolonged waits.
 * @returns Loading feedback sized for the operation.
 */
export function Loading({
   label,
   preview,
   rows = 1,
   slowLabel,
}: {
   label: string;
   preview?: Preview;
   rows?: number;
   slowLabel?: string;
}) {
   const c = useColors();
   const [slow, setSlow] = useState(false);
   useEffect(() => {
      if (!slowLabel) return;
      const timer = setTimeout(() => setSlow(true), loadingMotion.slowDelay);
      return () => clearTimeout(timer);
   }, [slowLabel]);
   return (
      <View style={l.feedback}>
         <View
            accessibilityRole="progressbar"
            accessibilityLabel={label}
            accessibilityState={{ busy: true }}
         >
            {preview ? (
               <LoadingPreview preview={preview} rows={rows} />
            ) : (
               <View style={[l.center, l.loadingStatus]}>
                  <PendingBar />
               </View>
            )}
         </View>
         {slow && slowLabel && (
            <T kind="small" color={c.muted} accessibilityLiveRegion="polite">
               {slowLabel}
            </T>
         )}
      </View>
   );
}
