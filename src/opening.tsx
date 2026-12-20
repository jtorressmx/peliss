import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Platform, StyleSheet } from 'react-native';

import { layout as l, useColors } from '@/src/theme';
import { T } from '@/src/ui';

const styles = StyleSheet.create({
   mark: { width: 88, height: 88 },
});

/**
 * Presents the brand during the transition from the native launch screen.
 * @param props Opening options.
 * @param props.onFinish Receives no arguments and runs after the opening completes.
 * @returns The animated opening overlay.
 */
export function Opening({ onFinish }: { onFinish: () => void }) {
   const c = useColors();
   const [wordmark] = useState(() => new Animated.Value(0));
   const [opacity] = useState(() => new Animated.Value(1));

   useEffect(() => {
      let active = true;
      let animation: Animated.CompositeAnimation | undefined;
      const web = Platform.OS === 'web';
      const preference =
         web && typeof matchMedia === 'function'
            ? Promise.resolve(matchMedia('(prefers-reduced-motion: reduce)').matches)
            : AccessibilityInfo.isReduceMotionEnabled();
      preference.then(
         (reduced) => {
            if (!active) return;
            if (reduced) wordmark.setValue(1);
            animation = reduced
               ? Animated.delay(320)
               : Animated.sequence([
                    Animated.timing(wordmark, {
                       toValue: 1,
                       duration: 280,
                       easing: Easing.out(Easing.cubic),
                       useNativeDriver: !web,
                    }),
                    Animated.delay(200),
                    Animated.timing(opacity, {
                       toValue: 0,
                       duration: 250,
                       easing: Easing.inOut(Easing.quad),
                       useNativeDriver: !web,
                    }),
                 ]);
            animation.start(({ finished }) => {
               if (active && finished) onFinish();
            });
         },
         () => {
            if (active) onFinish();
         }
      );
      return () => {
         active = false;
         animation?.stop();
      };
   }, [onFinish, opacity, wordmark]);

   return (
      <Animated.View
         style={[StyleSheet.absoluteFill, l.center, { backgroundColor: c.surface, opacity }]}
      >
         <Image source={require('@/assets/mark.png')} style={styles.mark} contentFit="contain" />
         <Animated.View
            style={[
               {
                  position: 'absolute',
                  top: '50%',
                  marginTop: styles.mark.height / 2,
                  opacity: wordmark,
                  transform: [
                     {
                        translateY: wordmark.interpolate({
                           inputRange: [0, 1],
                           outputRange: [8, 0],
                        }),
                     },
                  ],
               },
            ]}
         >
            <T kind="display">Peliss</T>
         </Animated.View>
      </Animated.View>
   );
}
