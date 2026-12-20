import { useWindowDimensions } from 'react-native';

import { ink, previewHeight, previewWidth } from '@/src/theme';

export const previewParam = 'android-preview';

/**
 * Displays Peliss at a fixed mobile layout width. Takes no inputs.
 * @returns A full-height development preview that scales down in smaller windows.
 */
export function AndroidPreview() {
   const { width, height } = useWindowDimensions();
   const scale = Math.min(
      1,
      (width || previewWidth) / previewWidth,
      (height || previewHeight) / previewHeight
   );
   const screenUrl = new URL(window.location.href);
   screenUrl.searchParams.set(previewParam, '1');

   return (
      <div
         style={{
            position: 'fixed',
            inset: 0,
            display: 'grid',
            placeItems: 'center',
            backgroundColor: ink.previewBackground,
         }}
      >
         <div
            style={{
               position: 'relative',
               width: previewWidth * scale,
               height,
            }}
         >
            <iframe
               title="Peliss · Vista Android"
               src={screenUrl.href}
               style={{
                  position: 'absolute',
                  inset: 0,
                  width: previewWidth,
                  height: height / scale,
                  border: 0,
                  backgroundColor: ink.white,
                  transform: `scale(${scale})`,
                  transformOrigin: 'top left',
               }}
            />
         </div>
      </div>
   );
}
