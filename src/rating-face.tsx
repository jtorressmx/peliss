import { Image } from 'expo-image';
import { memo } from 'react';
import { View } from 'react-native';

import { layout as l } from '@/src/theme';

export const ratingStep = 0.5;

const atlas = require('@/assets/icons/rating-faces.png');
const columns = 6;
const labels = [
   '¿Qué tal estuvo?',
   'La odié',
   'No la soporté',
   'La sufrí',
   'Me hartó',
   'Me aburrió',
   'Me decepcionó',
   'No me gustó',
   'Esperaba más',
   'No me convenció',
   'Le faltó algo',
   'Me dio igual',
   'Tenía lo suyo',
   'Estuvo bien',
   'Me entretuvo',
   'La disfruté',
   'Me gustó',
   'Me gustó mucho',
   'Me atrapó',
   'Me encantó',
   'La amé',
   '¡Obra maestra!',
];
const rows = Math.ceil(labels.length / columns);

/**
 * Finds the frame and label nearest to a rating.
 * @param score Rating from zero to ten, or null before selection.
 * @returns The corresponding sprite index and its spoken description.
 */
export function ratingExpression(score: number | null) {
   const frame = score === null ? 0 : Math.round(score / ratingStep) + 1;
   return { frame, label: labels[frame] };
}

/**
 * Displays a frame from the bundled rating illustrations.
 * @param props Illustration options.
 * @param props.frame Zero-based index of the face in the sprite sheet.
 * @param props.size Width and height of one frame.
 * @param props.onReady Notifies the export when the image is displayed or unavailable.
 * @returns The face, described by the surrounding control.
 */
export const RatingFace = memo(function RatingFace({
   frame,
   size,
   onReady,
}: {
   frame: number;
   size: number;
   onReady?: () => void;
}) {
   return (
      <View style={[l.ratingFaceFrame, { width: size, height: size }]} aria-hidden>
         <Image
            source={atlas}
            loading="eager"
            onDisplay={onReady}
            onError={onReady}
            allowDownscaling={false}
            contentFit="fill"
            style={[
               l.ratingFaceSprite,
               {
                  width: columns * size,
                  height: rows * size,
                  left: -(frame % columns) * size,
                  top: -Math.floor(frame / columns) * size,
               },
            ]}
         />
      </View>
   );
});
