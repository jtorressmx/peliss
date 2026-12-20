import { useCallback, useLayoutEffect, useRef } from 'react';
import { useWindowDimensions } from 'react-native';

import {
   ink,
   layout as l,
   previewGutter,
   previewHeight,
   previewMaxZoom,
   previewMinWidth,
   previewWidth,
} from '@/src/theme';

export const previewParam = 'android-preview';

/**
 * Fits an interactive Android-sized viewport to the browser. Takes no inputs.
 * @returns A framed development preview of Peliss.
 */
export function AndroidPreview() {
   const screen = useRef<HTMLIFrameElement>(null);
   const { width, height } = useWindowDimensions();
   const framed = width >= previewWidth + 2 * previewGutter && height >= previewHeight * 0.75;
   const screenWidth = framed
      ? previewWidth
      : Math.max(previewMinWidth, Math.min(width, previewWidth));
   const zoom = framed
      ? Math.min(
           (width - 2 * previewGutter) / previewWidth,
           (height - 2 * previewGutter) / previewHeight,
           previewMaxZoom
        )
      : Math.min(1, width / screenWidth);
   const screenUrl = new URL(window.location.href);
   screenUrl.searchParams.set(previewParam, '1');

   /**
    * Scales the embedded document within its viewport. Takes no inputs.
    * @returns Nothing.
    */
   const scaleScreen = useCallback(() => {
      const documentRoot = screen.current?.contentDocument?.documentElement;
      if (documentRoot) documentRoot.style.zoom = String(zoom);
   }, [zoom]);

   useLayoutEffect(scaleScreen, [scaleScreen]);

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
         <iframe
            ref={screen}
            title="Peliss · Vista Android"
            src={screenUrl.href}
            onLoad={scaleScreen}
            style={{
               display: 'block',
               width: screenWidth * zoom,
               height: framed ? previewHeight * zoom : height,
               border: 0,
               borderRadius: framed ? l.panel.borderRadius : 0,
               backgroundColor: ink.white,
            }}
         />
      </div>
   );
}
