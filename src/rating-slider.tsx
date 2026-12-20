import { useEffect, useRef, useState } from 'react';
import {
   AccessibilityInfo,
   Animated,
   type GestureResponderEvent,
   Platform,
   View,
} from 'react-native';

import { layout as l, selectionDuration, useColors } from '@/src/theme';
import { RatingValue, Round, T } from '@/src/ui';

const maximum = 10;
const step = 0.5;
const ticks = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

/**
 * Edits a rating on a labeled scale from zero to ten.
 * @param props Rating options.
 * @param props.score Current score, or null if unrated.
 * @param props.onChange Receives the selected score or null when cleared.
 * @returns Peliss's rating slider with touch and keyboard controls.
 */
export function RatingSlider({
   score,
   onChange,
}: {
   score: number | null;
   onChange: (score: number | null) => void;
}) {
   const c = useColors();
   const width = useRef(0);
   const [active, setActive] = useState(false);
   const [pressed, setPressed] = useState(false);
   const [motion, setMotion] = useState(false);
   const [scale] = useState(() => new Animated.Value(1));
   const [feedback] = useState(() => new Animated.Value(1));
   const value = score ?? 0;
   const position = `${(value / maximum) * 100}%` as const;
   const label = 'Mi calificación';
   const valueText = score === null ? 'Sin calificar' : `${value.toLocaleString('es-MX')} de 10`;
   const web = Platform.OS === 'web';

   useEffect(() => {
      if (web && typeof matchMedia === 'function') {
         const preference = matchMedia('(prefers-reduced-motion: reduce)');
         const update = () => setMotion(!preference.matches);
         update();
         preference.addEventListener('change', update);
         return () => preference.removeEventListener('change', update);
      }
      let mounted = true;
      void AccessibilityInfo.isReduceMotionEnabled().then(
         (reduced) => {
            if (mounted) setMotion(!reduced);
         },
         () => {
            if (mounted) setMotion(false);
         }
      );
      const listener = AccessibilityInfo.addEventListener('reduceMotionChanged', (reduced) =>
         setMotion(!reduced)
      );
      return () => {
         mounted = false;
         listener.remove();
      };
   }, [web]);

   useEffect(() => {
      const size = pressed && motion ? 1.2 : 1;
      if (!motion) {
         scale.setValue(size);
         return;
      }
      const animation = Animated.timing(scale, {
         toValue: size,
         duration: selectionDuration,
         useNativeDriver: !web,
      });
      animation.start();
      return () => animation.stop();
   }, [motion, pressed, scale, web]);

   useEffect(() => {
      if (!motion || score === null || pressed) {
         feedback.setValue(1);
         return;
      }
      feedback.setValue(0.76);
      const animation = Animated.timing(feedback, {
         toValue: 1,
         duration: selectionDuration,
         useNativeDriver: !web,
      });
      animation.start();
      return () => animation.stop();
   }, [feedback, motion, pressed, score, web]);

   /**
    * Selects the half-point nearest the touch position.
    * @param event Responder event relative to the slider's touch area.
    * @returns Nothing.
    */
   function selectAt({ nativeEvent }: GestureResponderEvent) {
      const inset = l.ratingGutter.marginHorizontal;
      const span = width.current - 2 * inset;
      if (span <= 0) return;
      const fraction = Math.max(0, Math.min(1, (nativeEvent.locationX - inset) / span));
      onChange(Math.round((fraction * maximum) / step) * step);
   }

   return (
      <View>
         <View style={[l.between, l.ratingHeader]}>
            <T kind="item">{label}</T>
            {score === null ? (
               <T kind="small" color={c.muted}>
                  {valueText}
               </T>
            ) : (
               <View style={l.row}>
                  <Animated.View
                     style={[l.ratingValue, { backgroundColor: c.soft, opacity: feedback }]}
                  >
                     <RatingValue score={score} />
                  </Animated.View>
                  <Round
                     name="close"
                     appearance="plain"
                     label="Quitar calificación"
                     onPress={() => onChange(null)}
                  />
               </View>
            )}
         </View>
         <View
            style={l.ratingSlider}
            accessible={!web}
            accessibilityRole={web ? undefined : 'adjustable'}
            accessibilityLabel={web ? undefined : label}
            accessibilityValue={
               web ? undefined : { min: 0, max: maximum, now: value, text: valueText }
            }
            accessibilityActions={web ? undefined : [{ name: 'increment' }, { name: 'decrement' }]}
            onAccessibilityAction={
               web
                  ? undefined
                  : ({ nativeEvent }) => {
                       const units = value / step;
                       if (nativeEvent.actionName === 'increment')
                          onChange(Math.min(maximum, (Math.floor(units) + 1) * step));
                       if (nativeEvent.actionName === 'decrement')
                          onChange(Math.max(0, (Math.ceil(units) - 1) * step));
                    }
            }
            onLayout={({ nativeEvent }) => {
               width.current = nativeEvent.layout.width;
            }}
            onStartShouldSetResponder={web ? undefined : () => true}
            onResponderGrant={
               web
                  ? undefined
                  : (event) => {
                       setPressed(true);
                       selectAt(event);
                    }
            }
            onResponderMove={web ? undefined : selectAt}
            onResponderRelease={web ? undefined : () => setPressed(false)}
            onResponderTerminate={web ? undefined : () => setPressed(false)}
         >
            <View
               pointerEvents="none"
               importantForAccessibility="no-hide-descendants"
               style={l.ratingGutter}
            >
               <View style={[l.ratingTrack, { backgroundColor: c.line }]}>
                  <View style={[l.ratingFill, { width: position, backgroundColor: c.accent }]} />
                  <Animated.View
                     style={[
                        l.ratingThumb,
                        l.center,
                        {
                           left: position,
                           backgroundColor: active || pressed ? c.soft : c.surface,
                           borderColor: c.accent,
                           transform: [{ scale }],
                        },
                     ]}
                  >
                     <View style={[l.ratingThumbDot, { backgroundColor: c.accent }]} />
                  </Animated.View>
               </View>
               <View style={[l.between, l.ratingTicks]}>
                  {ticks.map((tick) => (
                     <View
                        key={tick}
                        style={[
                           l.ratingTick,
                           tick % 5 === 0 && l.ratingTickMajor,
                           {
                              backgroundColor: tick <= value && score !== null ? c.accent : c.faint,
                           },
                        ]}
                     />
                  ))}
               </View>
            </View>
            {web && (
               <input
                  type="range"
                  min={0}
                  max={maximum}
                  step={step}
                  value={value}
                  aria-label={label}
                  aria-valuetext={valueText}
                  style={{
                     position: 'absolute',
                     inset: 0,
                     width: '100%',
                     height: '100%',
                     margin: 0,
                     opacity: 0,
                     cursor: 'pointer',
                  }}
                  onFocus={() => setActive(true)}
                  onBlur={() => {
                     setActive(false);
                     setPressed(false);
                  }}
                  onChange={({ currentTarget }) => onChange(currentTarget.valueAsNumber)}
                  onPointerDown={() => setPressed(true)}
                  onPointerCancel={() => setPressed(false)}
                  onPointerUp={({ currentTarget }) => {
                     setPressed(false);
                     if (score === null) onChange(currentTarget.valueAsNumber);
                  }}
                  onKeyUp={({ key }) => {
                     if (score === null && key === 'Home') onChange(0);
                  }}
               />
            )}
         </View>
         <View style={[l.between, l.ratingGutter]} importantForAccessibility="no-hide-descendants">
            {[0, 5, maximum].map((mark) => (
               <T key={mark} kind="tab" color={c.muted}>
                  {mark}
               </T>
            ))}
         </View>
      </View>
   );
}
