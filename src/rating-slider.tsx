import { type PointerEvent, useEffect, useRef, useState } from 'react';
import { Animated, type GestureResponderEvent, Platform, View } from 'react-native';

import { useSession } from '@/src/session';
import { layout as l, selectionDuration, useColors } from '@/src/theme';
import { RatingValue, Round, T, Tap } from '@/src/ui';

const maximum = 10;
const step = 0.5;
const ticks = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

/**
 * Edits a rating on a labeled scale from zero to ten.
 * @param props Rating options.
 * @param props.score Current score, or null if unrated.
 * @param props.onChange Receives the selected score or null when cleared.
 * @returns A rating slider with touch, keyboard, and quick score controls.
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
   const { motionEnabled: motion } = useSession();
   const [scale] = useState(() => new Animated.Value(1));
   const [feedback] = useState(() => new Animated.Value(1));
   const value = score ?? 0;
   const position = `${(value / maximum) * 100}%` as const;
   const label = 'Mi calificación';
   const valueText = score === null ? 'Sin calificar' : `${value.toLocaleString('es-MX')} de 10`;
   const web = Platform.OS === 'web';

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
    * @param x Horizontal position relative to the slider's touch area.
    * @param areaWidth Total width of the slider's touch area.
    * @returns Nothing.
    */
   function selectAt(x: number, areaWidth: number) {
      const inset = l.ratingGutter.marginHorizontal;
      const span = areaWidth - 2 * inset;
      if (span <= 0) return;
      const fraction = Math.max(0, Math.min(1, (x - inset) / span));
      onChange(Math.round((fraction * maximum) / step) * step);
   }

   /**
    * Selects a rating from a native touch event.
    * @param event Responder event on the slider's touch area.
    * @returns Nothing.
    */
   function selectTouch({ nativeEvent }: GestureResponderEvent) {
      selectAt(nativeEvent.locationX, width.current);
   }

   /**
    * Selects a rating from a pointer event in the browser.
    * @param event Pointer event on the range input.
    * @returns Nothing.
    */
   function selectPointer({ clientX, currentTarget }: PointerEvent<HTMLInputElement>) {
      const bounds = currentTarget.getBoundingClientRect();
      const areaWidth = currentTarget.clientWidth;
      if (bounds.width > 0)
         selectAt(((clientX - bounds.left) / bounds.width) * areaWidth, areaWidth);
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
                       selectTouch(event);
                    }
            }
            onResponderMove={web ? undefined : selectTouch}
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
                     touchAction: 'pan-y',
                  }}
                  onFocus={() => setActive(true)}
                  onBlur={() => {
                     setActive(false);
                     setPressed(false);
                  }}
                  onChange={({ currentTarget }) => onChange(currentTarget.valueAsNumber)}
                  onPointerDown={(event) => {
                     if (event.button !== 0) return;
                     event.preventDefault();
                     const { currentTarget, pointerId } = event;
                     currentTarget.focus();
                     currentTarget.setPointerCapture(pointerId);
                     setPressed(true);
                     selectPointer(event);
                  }}
                  onPointerMove={(event) => {
                     if (event.currentTarget.hasPointerCapture(event.pointerId))
                        selectPointer(event);
                  }}
                  onPointerCancel={() => setPressed(false)}
                  onLostPointerCapture={() => setPressed(false)}
                  onKeyUp={({ key }) => {
                     if (score === null && key === 'Home') onChange(0);
                  }}
               />
            )}
         </View>
         <View style={l.between}>
            {[0, 5, maximum].map((mark) => (
               <Tap
                  key={mark}
                  label={`Calificar con ${mark} de ${maximum}`}
                  selected={score === mark}
                  style={l.circle}
                  onPress={() => onChange(mark)}
               >
                  <T kind="label" color={score === mark ? c.accent : c.text}>
                     {mark}
                  </T>
               </Tap>
            ))}
         </View>
      </View>
   );
}
