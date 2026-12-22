import { Image } from 'expo-image';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect, useState } from 'react';
import {
   AccessibilityInfo,
   Animated,
   Easing,
   Platform,
   StyleSheet,
   useWindowDimensions,
} from 'react-native';

import { androidPreviewEnabled } from '@/src/android-preview';
import { layout as l, openingMotion, previewHeight, previewWidth, useColors } from '@/src/theme';
import { T } from '@/src/ui';

const { duration, reducedDuration, logoSize } = openingMotion;
const kernels: number[] = [
   require('@/assets/opening/kernel-1.png'),
   require('@/assets/opening/kernel-2.png'),
   require('@/assets/opening/kernel-3.png'),
];
const backRow = [
   { image: 2, x: 0, y: 0.12, size: 0.43, angle: 15, landing: 770 },
   { image: 0, x: -0.26, y: 0.04, size: 0.42, angle: -34, landing: 820 },
   { image: 1, x: 0.27, y: 0.03, size: 0.42, angle: 16, landing: 875 },
   { image: 2, x: -0.16, y: -0.09, size: 0.43, angle: -18, landing: 930 },
   { image: 0, x: 0.19, y: -0.11, size: 0.44, angle: 48, landing: 985 },
   { image: 2, x: 0, y: 0.06, size: 0.47, angle: 12, landing: 1090 },
];
const frontRow = [
   { image: 1, fromX: -0.48, x: -0.24, y: 0.04, size: 0.44, angle: -65, landing: 1005 },
   { image: 0, fromX: 0.48, x: 0.25, y: 0.045, size: 0.45, angle: 31, landing: 1050 },
];
const styles = StyleSheet.create({
   layer: { position: 'absolute' },
   mark: { position: 'absolute', width: logoSize, height: logoSize, overflow: 'hidden' },
   face: { width: logoSize, height: logoSize },
   name: { position: 'absolute', top: '50%', marginTop: logoSize / 2 },
   inside: { width: '100%', aspectRatio: 980 / 210 },
   bowl: { width: '100%', aspectRatio: 980 / 612 },
});

/**
 * Maps elapsed milliseconds to a value held constant outside its keyframes.
 * @param time Opening clock in milliseconds.
 * @param inputRange Ordered frame times.
 * @param outputRange Numeric values at the corresponding frames.
 * @returns The interpolated animation value.
 */
function track(time: Animated.Value, inputRange: number[], outputRange: number[]) {
   return time.interpolate({ inputRange, outputRange, extrapolate: 'clamp' });
}

/**
 * Plays the popcorn cascade over the native launch mark.
 * @param props Opening options.
 * @param props.onFinish Receives no arguments and runs after the opening completes.
 * @returns The animated opening overlay.
 */
export function Opening({ onFinish }: { onFinish: () => void }) {
   const c = useColors();
   const [time] = useState(() => new Animated.Value(0));
   const [markReady, setMarkReady] = useState(false);
   const windowSize = useWindowDimensions();
   const width = androidPreviewEnabled ? previewWidth : Math.min(windowSize.width, previewWidth);
   const height = androidPreviewEnabled ? previewHeight : windowSize.height;
   const bowl = Math.min(width * 0.88, height * 0.45, 360);
   const bowlTop = Math.min(height * 0.36, bowl * 0.9) - bowl * 0.625;
   const restingY = bowlTop - bowl * 0.31;
   const rise = track(time, [410, 500, 590, 670], [height / 2, height * 0.18, height * 0.035, 0]);

   useEffect(() => {
      if (!markReady) {
         const timeout = setTimeout(() => setMarkReady(true), 800);
         return () => clearTimeout(timeout);
      }
      SplashScreen.hide();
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
            if (reduced) time.setValue(260);
            animation = reduced
               ? Animated.delay(reducedDuration)
               : Animated.timing(time, {
                    toValue: duration,
                    duration,
                    easing: Easing.linear,
                    useNativeDriver: !web,
                 });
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
   }, [markReady, onFinish, time]);

   /**
    * Places one tumbling kernel relative to the top of the bowl.
    * @param kernel Landing pose and timing.
    * @param kernel.image Index of the kernel artwork.
    * @param kernel.x Horizontal offset from center in bowl widths.
    * @param kernel.y Vertical offset from the bowl top in bowl widths.
    * @param kernel.size Diameter in bowl widths.
    * @param kernel.angle Final rotation in degrees.
    * @param kernel.landing First impact time in milliseconds.
    * @param kernel.fromX Horizontal starting offset in bowl widths.
    * @returns The falling kernel and its settling bounce.
    */
   function fallingKernel({
      image,
      x,
      y,
      size,
      angle,
      landing,
      fromX,
   }: (typeof backRow)[number] & { fromX?: number }) {
      const diameter = bowl * size;
      const start = -height / 2 - diameter / 2;
      const end = bowlTop + bowl * y;
      const distance = end - start;
      const translateX =
         fromX === undefined
            ? x * bowl
            : track(
                 time,
                 [landing - 380, landing - 95, landing],
                 [fromX * bowl, x * bowl * 1.4, x * bowl]
              );
      const translateY = track(
         time,
         [
            landing - 380,
            landing - 285,
            landing - 190,
            landing - 95,
            landing,
            landing + 50,
            landing + 110,
         ],
         [
            start,
            start + distance * 0.1,
            start + distance * 0.3,
            start + distance * 0.6,
            end,
            end - diameter * 0.12,
            end,
         ]
      );
      const rotate = time.interpolate({
         inputRange: [landing - 380, landing, landing + 110],
         outputRange: [`${-angle * 2}deg`, `${angle + 9}deg`, `${angle}deg`],
         extrapolate: 'clamp',
      });
      return (
         <Animated.View
            key={landing}
            style={[
               styles.layer,
               {
                  width: diameter,
                  height: diameter,
                  transform: [{ translateX }, { translateY }, { rotate }],
               },
            ]}
         >
            <Image source={kernels[image]} style={l.fill} />
         </Animated.View>
      );
   }

   const bowlPosition = [
      styles.layer,
      { width: bowl, top: height / 2 + bowlTop, transform: [{ translateY: rise }] },
   ];
   const peak = restingY - bowl * 0.52;
   return (
      <Animated.View
         style={[
            StyleSheet.absoluteFill,
            l.center,
            {
               backgroundColor: c.openingBackground,
               opacity: track(time, [duration - 95, duration], [1, 0]),
            },
         ]}
      >
         <Animated.View
            style={[
               StyleSheet.absoluteFill,
               l.center,
               { opacity: track(time, [duration - 215, duration - 95], [1, 0]) },
            ]}
         >
            <Animated.View
               style={[
                  styles.name,
                  {
                     opacity: track(time, [0, 200, 390, 540], [0, 1, 1, 0]),
                     transform: [{ translateY: track(time, [0, 200], [0, -32]) }],
                  },
               ]}
            >
               <T kind="huge" color={c.openingText} maxFontSizeMultiplier={1.2}>
                  Peliss
               </T>
            </Animated.View>
            <Animated.View style={bowlPosition}>
               <Image source={require('@/assets/opening/inside.png')} style={styles.inside} />
            </Animated.View>
            {backRow.map(fallingKernel)}
            <Animated.View
               style={[
                  styles.mark,
                  {
                     transform: [
                        {
                           translateY: track(
                              time,
                              [0, 200, 420, 570, 720, 816, 912, 1008, 1104, 1160, 1230],
                              [
                                 0,
                                 -32,
                                 -32,
                                 peak * 0.78,
                                 peak,
                                 peak + bowl * 0.0325,
                                 peak + bowl * 0.13,
                                 peak + bowl * 0.2925,
                                 restingY,
                                 restingY - bowl * 0.055,
                                 restingY,
                              ]
                           ),
                        },
                        {
                           rotate: time.interpolate({
                              inputRange: [420, 730, 1104, 1230],
                              outputRange: ['0deg', '-16deg', '6deg', '0deg'],
                              extrapolate: 'clamp',
                           }),
                        },
                        {
                           scale: track(
                              time,
                              [420, 720, 1104],
                              [1, (bowl * 0.64) / logoSize, (bowl * 0.58) / logoSize]
                           ),
                        },
                     ],
                  },
               ]}
            >
               <Animated.View
                  style={{ transform: [{ translateY: track(time, [1103, 1104], [0, -logoSize]) }] }}
               >
                  <Image
                     source={require('@/assets/mark.png')}
                     style={styles.face}
                     priority="high"
                     onLoadEnd={() => setMarkReady(true)}
                  />
                  <Image source={require('@/assets/opening/happy.png')} style={styles.face} />
               </Animated.View>
            </Animated.View>
            {frontRow.map(fallingKernel)}
            <Animated.View style={bowlPosition}>
               <Image source={require('@/assets/opening/bowl.png')} style={styles.bowl} />
            </Animated.View>
         </Animated.View>
      </Animated.View>
   );
}
