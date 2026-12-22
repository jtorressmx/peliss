import { type ReactNode } from 'react';
import { Platform, useWindowDimensions } from 'react-native';

import { previewHeight, previewWidth, useColors } from '@/src/theme';

export const androidPreviewEnabled = __DEV__ && Platform.OS === 'web';

/**
 * Measures the app viewport relative to the current text scale. Takes no inputs.
 * @returns The available width at the default font scale.
 */
export function useScaledWidth() {
   const { width, fontScale } = useWindowDimensions();
   return (androidPreviewEnabled ? previewWidth : width) / fontScale;
}

/**
 * Fits a fixed Android viewport inside the browser.
 * @param props Preview content and backdrop options.
 * @param props.children App content or a portaled dialog.
 * @param props.overlay Whether the surrounding backdrop is transparent.
 * @returns A centered, uniformly scaled viewport.
 */
export function AndroidPreview({ children, overlay }: { children: ReactNode; overlay?: boolean }) {
   const c = useColors();
   const { width, height } = useWindowDimensions();
   const widthScale = Math.min(1, (width || previewWidth) / previewWidth);
   const heightScale = (height || previewHeight) / previewHeight;
   const scale = Math.min(widthScale, heightScale);

   return (
      <div
         style={{
            position: 'absolute',
            inset: 0,
            display: 'grid',
            justifyItems: 'center',
            alignItems: heightScale <= widthScale ? 'start' : 'center',
            backgroundColor: overlay ? undefined : c.preview,
         }}
      >
         <div
            style={{
               display: 'flex',
               flexDirection: 'column',
               width: previewWidth,
               height: previewHeight,
               overflow: 'hidden',
               zoom: scale,
            }}
         >
            {children}
         </div>
      </div>
   );
}
