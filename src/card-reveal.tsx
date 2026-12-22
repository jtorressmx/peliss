import { type ReactNode, useEffect, useState } from 'react';
import { Animated, Platform, type StyleProp, StyleSheet, View, type ViewStyle } from 'react-native';

import { useArtworkOrder, useSectionArtworkReveal } from '@/src/artwork-order';
import { useSession } from '@/src/session';
import { layout as l, loadingMotion, useColors } from '@/src/theme';

export type ArtworkResult = 'new' | 'cached' | 'fallback' | 'cached-pending';
export type ArtworkSettled = (result: ArtworkResult) => void;

/**
 * Reveals cards after image loading while keeping poster labels available to assistive tools.
 * @param props Card options.
 * @param props.images Number of images that must display or reach their fallback.
 * @param props.shape Placeholder layout.
 * @param props.style Optional layout of the card container.
 * @param props.ordered Whether the card participates in the page reveal order.
 * @param props.children Renders the card with a callback that receives the image index and result.
 * @returns An animated card with a placeholder during image loading.
 */
export function CardReveal({
   images,
   shape,
   style,
   ordered = true,
   children,
}: {
   images: number;
   shape: 'poster' | 'row' | 'cover' | 'people' | 'detailCover';
   style?: StyleProp<ViewStyle>;
   ordered?: boolean;
   children: (settled: (index: number, result: ArtworkResult) => void) => ReactNode;
}) {
   const c = useColors();
   const { motionEnabled } = useSession();
   const [loaded, setLoaded] = useState<ReadonlyMap<number, ArtworkResult>>(() => new Map());
   const [waitingVisible, setWaitingVisible] = useState(false);
   const states = [...loaded.values()];
   const artworkReady = states.filter((result) => result !== 'cached-pending').length >= images;
   const canReveal = useArtworkOrder(artworkReady, ordered && images > 0);
   const ready = artworkReady && canReveal;
   useSectionArtworkReveal(ready && shape !== 'cover' && shape !== 'detailCover');
   const keepContentVisible = shape === 'detailCover';
   const accessible = ready || keepContentVisible || shape === 'poster';
   const waitingForNew = loaded.size < images;
   const animate = waitingVisible && states.includes('new');
   const [opacity] = useState(() => new Animated.Value(0));
   const [pulse] = useState(() => new Animated.Value(1));

   useEffect(() => {
      if (!ready || !animate) return;
      if (!motionEnabled) {
         opacity.setValue(1);
         return;
      }
      const reveal = Animated.timing(opacity, {
         toValue: 1,
         duration: loadingMotion.cardReveal,
         isInteraction: false,
         useNativeDriver: Platform.OS !== 'web',
      });
      reveal.start();
      return () => reveal.stop();
   }, [ready, motionEnabled, opacity, animate]);

   useEffect(() => {
      if (ready) return;
      const timer = setTimeout(() => setWaitingVisible(true), loadingMotion.previewDelay);
      return () => clearTimeout(timer);
   }, [ready]);

   useEffect(() => {
      if (shape === 'detailCover' || ready || !waitingVisible || !waitingForNew || !motionEnabled)
         return;
      const waiting = Animated.loop(
         Animated.sequence(
            [0.55, 1].map((toValue) =>
               Animated.timing(pulse, {
                  toValue,
                  duration: loadingMotion.duration,
                  isInteraction: false,
                  useNativeDriver: Platform.OS !== 'web',
               })
            )
         )
      );
      waiting.start();
      return () => waiting.stop();
   }, [shape, ready, waitingVisible, waitingForNew, motionEnabled, pulse]);

   /**
    * Marks one image as finished once its artwork or fallback is on screen.
    * @param index Position of the image within the card.
    * @param result Whether the artwork was downloaded, cached or unavailable.
    * @returns Nothing.
    */
   function settle(index: number, result: ArtworkResult) {
      setLoaded((current) =>
         (current.has(index) && current.get(index) !== 'cached-pending') ||
         current.get(index) === result
            ? current
            : new Map(current).set(index, result)
      );
   }

   const fill = { backgroundColor: c.line };
   return (
      <View style={[l.cardReveal, style]} accessibilityState={{ busy: !ready }}>
         <Animated.View
            pointerEvents={ready || keepContentVisible ? 'auto' : 'none'}
            aria-hidden={!accessible}
            importantForAccessibility={accessible ? 'auto' : 'no-hide-descendants'}
            style={{
               opacity: keepContentVisible
                  ? 1
                  : ready
                    ? motionEnabled && animate
                       ? opacity
                       : 1
                    : 0,
            }}
         >
            {children(settle)}
         </Animated.View>
         {!ready && waitingVisible && shape !== 'detailCover' && (
            <Animated.View
               pointerEvents="none"
               aria-hidden
               importantForAccessibility="no-hide-descendants"
               style={[
                  StyleSheet.absoluteFill,
                  l.filmStatus,
                  { opacity: motionEnabled && waitingForNew ? pulse : 1 },
               ]}
            >
               {shape === 'cover' ? (
                  <View style={[l.fill, l.cardCoverPlaceholder, fill]} />
               ) : shape === 'people' ? (
                  <View style={l.credits}>
                     {Array.from({ length: images }, (_, index) => (
                        <View key={index} style={[l.row, l.credit]}>
                           <View style={[l.creditPhoto, fill]} />
                           <View style={[l.fill, l.feedback]}>
                              <View style={[l.loadingLine, l.loadingTitle, fill]} />
                              <View style={[l.loadingLine, l.loadingSubtitle, fill]} />
                           </View>
                        </View>
                     ))}
                  </View>
               ) : shape === 'row' ? (
                  <View style={l.recordHeader}>
                     <View style={[l.loadingPoster, fill]} />
                     <View style={[l.fill, l.feedback]}>
                        <View style={[l.loadingLine, l.loadingTitle, fill]} />
                        <View style={[l.loadingLine, l.loadingSubtitle, fill]} />
                     </View>
                  </View>
               ) : (
                  <>
                     <View style={[l.posterTile, fill]} />
                     <View style={[l.loadingLine, l.loadingTitle, fill]} />
                     <View style={[l.loadingLine, l.loadingSubtitle, fill]} />
                  </>
               )}
            </Animated.View>
         )}
      </View>
   );
}
