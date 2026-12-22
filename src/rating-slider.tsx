import Slider from '@react-native-community/slider';
import { type PointerEvent, useRef, useState } from 'react';
import { Platform, View } from 'react-native';

import { ratingExpression, RatingFace, ratingStep as step } from '@/src/rating-face';
import { layout as l, ratingFace, useColors } from '@/src/theme';
import { RatingValue, Round, T, Tap } from '@/src/ui';

const maximum = 10;
const ticks = Array.from({ length: maximum / step + 1 }, (_, index) => index * step);
const presets = [0, 2.5, 5, 7.5, 10];

/**
 * Maps a position onto the continuous rating scale.
 * @param x Horizontal position relative to the touch area.
 * @param width Width of the touch area including its insets.
 * @returns A clamped score, or null before layout or with an invalid position.
 */
function ratingAt(x: number, width: number) {
   const inset = l.ratingGutter.marginHorizontal;
   const span = width - 2 * inset;
   if (span <= 0 || !Number.isFinite(x)) return null;
   return Math.max(0, Math.min(1, (x - inset) / span)) * maximum;
}

/**
 * Snaps a score to the nearest half point.
 * @param score Continuous score between zero and ten.
 * @returns A score on the selectable scale.
 */
function snapRating(score: number) {
   return Math.round(score / step) * step;
}

/**
 * Edits a rating on a labeled scale from zero to ten.
 * @param props Rating options.
 * @param props.score Current score, or null if unrated.
 * @param props.onChange Receives the selected score or null when cleared.
 * @returns A rating slider with touch, keyboard, and emotion presets.
 */
export function RatingSlider({
   score,
   onChange,
}: {
   score: number | null;
   onChange: (score: number | null) => void;
}) {
   const c = useColors();
   const sliding = useRef(false);
   const [active, setActive] = useState(false);
   const [pressed, setPressed] = useState(false);
   const [dragScore, setDragScore] = useState<number | null>(null);
   const previewScore = dragScore ?? score;
   const value = previewScore ?? 0;
   const position = `${(value / maximum) * 100}%` as const;
   const previewPosition = previewScore ?? maximum / 2;
   const label = 'Mi calificación';
   const reaction = ratingExpression(previewScore);
   const valueText =
      previewScore === null
         ? 'Sin calificar'
         : `${value.toLocaleString('es-MX')} de 10. ${reaction.label}`;
   const web = Platform.OS === 'web';

   /**
    * Updates the preview while the native slider owns the gesture.
    * @param next Current native slider value.
    * @returns Nothing.
    */
   function changeNativeRating(next: number) {
      const selected = snapRating(next);
      if (sliding.current) setDragScore(selected);
      else if (selected !== score) onChange(selected);
   }

   /**
    * Commits the ending value of a native drag to the form.
    * @param next Final native slider value.
    * @returns Nothing.
    */
   function finishNativeRating(next: number) {
      sliding.current = false;
      const selected = snapRating(next);
      if (score !== selected) onChange(selected);
      setDragScore(null);
   }

   /**
    * Selects a rating from a pointer event in the browser.
    * @param event Pointer event on the range input.
    * @returns Nothing.
    */
   function selectPointer({ clientX, currentTarget }: PointerEvent<HTMLInputElement>) {
      const bounds = currentTarget.getBoundingClientRect();
      const areaWidth = currentTarget.clientWidth;
      if (bounds.width <= 0) return;
      const next = ratingAt(((clientX - bounds.left) / bounds.width) * areaWidth, areaWidth);
      if (next !== null) onChange(snapRating(next));
   }

   return (
      <View>
         <View style={[l.between, l.ratingHeader]}>
            <T kind="item" style={l.fill}>
               {label}
            </T>
            {previewScore === null ? (
               <T kind="small" color={c.muted}>
                  {valueText}
               </T>
            ) : (
               <View style={l.row}>
                  <RatingValue score={previewScore} prominent />
                  <Round
                     name="close"
                     appearance="plain"
                     label="Quitar calificación"
                     onPress={() => onChange(null)}
                  />
               </View>
            )}
         </View>
         <View style={l.ratingPreview} pointerEvents="none" aria-hidden>
            <View style={{ flex: previewPosition }} />
            <View style={[l.row, l.ratingBubble, { backgroundColor: c.ratingBubble }]}>
               {previewScore !== null && (
                  <View style={[l.ratingPointer, l.ratingGutter]}>
                     <View
                        style={[l.ratingTip, { left: position, backgroundColor: c.ratingBubble }]}
                     />
                  </View>
               )}
               <RatingFace frame={reaction.frame} size={ratingFace.preview} />
               <T kind="label" style={[l.fill, l.centerText]} numberOfLines={2}>
                  {reaction.label}
               </T>
            </View>
            <View style={{ flex: maximum - previewPosition }} />
         </View>
         <View style={l.ratingSlider}>
            <View
               pointerEvents="none"
               importantForAccessibility="no-hide-descendants"
               style={l.ratingGutter}
            >
               <View style={[l.ratingTrack, { backgroundColor: c.line }]}>
                  <View style={[l.ratingFill, { width: position, backgroundColor: c.accent }]} />
                  <View
                     style={[
                        l.ratingThumb,
                        {
                           left: position,
                           backgroundColor:
                              active || pressed || dragScore !== null ? c.soft : c.surface,
                           borderColor: previewScore === null && !active ? c.faint : c.accent,
                        },
                     ]}
                  />
               </View>
               <View style={l.ratingTicks} aria-hidden>
                  {ticks.map((tick) => (
                     <View
                        key={tick}
                        style={[
                           l.ratingTick,
                           Number.isInteger(tick) && l.ratingTickMajor,
                           {
                              left: `${(tick / maximum) * 100}%`,
                              backgroundColor:
                                 tick <= value && previewScore !== null ? c.accent : c.faint,
                           },
                        ]}
                     />
                  ))}
               </View>
            </View>
            {web ? (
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
            ) : (
               <Slider
                  style={l.ratingNativeControl}
                  value={score ?? 0}
                  minimumValue={0}
                  maximumValue={maximum}
                  step={step}
                  tapToSeek
                  minimumTrackTintColor="transparent"
                  maximumTrackTintColor="transparent"
                  thumbTintColor="transparent"
                  accessibilityLabel={label}
                  accessibilityValue={{ min: 0, max: maximum, now: value, text: valueText }}
                  onSlidingStart={() => {
                     sliding.current = true;
                  }}
                  onValueChange={changeNativeRating}
                  onSlidingComplete={finishNativeRating}
               />
            )}
         </View>
         <View style={l.between}>
            {presets.map((mark) => {
               const preset = ratingExpression(mark);
               const selected = previewScore === mark;
               return (
                  <Tap
                     key={mark}
                     label={`${preset.label}, calificar con ${mark.toLocaleString('es-MX')} de ${maximum}`}
                     selected={selected}
                     style={l.ratingReaction}
                     onPress={() => onChange(mark)}
                  >
                     <View style={l.circle}>
                        {selected && (
                           <View
                              style={[
                                 l.circle,
                                 l.ratingSelection,
                                 { backgroundColor: c.ratingBubble, borderColor: c.goldText },
                              ]}
                           />
                        )}
                        <RatingFace frame={preset.frame} size={ratingFace.preset} />
                     </View>
                     <T kind="small" color={selected ? c.accent : c.muted}>
                        {mark.toLocaleString('es-MX')}
                     </T>
                  </Tap>
               );
            })}
         </View>
      </View>
   );
}
