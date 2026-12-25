import { createContext, type ReactNode, useContext, useLayoutEffect, useState } from 'react';

import { loadingMotion } from '@/src/theme';

type Slot = { ready: boolean; expires: number; show: () => void };

/**
 * Creates one reveal queue for a page. Takes no inputs.
 * @returns Registration and notification for artwork mounted in reading order.
 */
function createOrder() {
   const slots = new Map<symbol, Slot>();
   let timer: ReturnType<typeof setTimeout> | undefined;

   /**
    * Releases ready entries and skips expired waits. Takes no inputs.
    * @returns Nothing.
    */
   function advance() {
      clearTimeout(timer);
      timer = undefined;
      const now = Date.now();
      for (const [id, slot] of slots) {
         if (!slot.ready && slot.expires > now) {
            timer = setTimeout(advance, slot.expires - now);
            return;
         }
         slots.delete(id);
         slot.show();
      }
   }

   return {
      /**
       * Registers an artwork slot at its mounted position.
       * @param id Stable slot identity.
       * @param show Callback allowing the slot to reveal once ready.
       * @returns A function that removes the slot on unmount.
       */
      add(id: symbol, show: () => void) {
         slots.set(id, { ready: false, expires: Date.now() + loadingMotion.orderWait, show });
         if (!timer) advance();
         return () => {
            if (slots.delete(id)) advance();
         };
      },
      /**
       * Reports that a mounted artwork slot can be shown.
       * @param id Stable slot identity.
       * @returns Nothing.
       */
      ready(id: symbol) {
         const slot = slots.get(id);
         if (!slot) return;
         slot.ready = true;
         advance();
      },
   };
}

const ArtworkOrder = createContext<ReturnType<typeof createOrder> | null>(null);
const SectionReady = createContext(true);
const RevealSection = createContext<(() => void) | null>(null);

/**
 * Coordinates a heading with the first card its section can show.
 * @param props Section options.
 * @param props.children Heading and cards supported by one readiness state.
 * @returns A local readiness provider.
 */
export function ArtworkSection({ children }: { children: ReactNode }) {
   const [revealed, setRevealed] = useState(false);
   const [markRevealed] = useState(() => () => setRevealed(true));
   return (
      <RevealSection.Provider value={markRevealed}>
         <SectionReady.Provider value={revealed}>{children}</SectionReady.Provider>
      </RevealSection.Provider>
   );
}

/**
 * Reads whether a section has shown its first card. Takes no inputs.
 * @returns Whether a section-aware heading can be displayed.
 */
export function useSectionArtworkReady() {
   return useContext(SectionReady);
}

/**
 * Announces that a card can be displayed in its section.
 * @param ready Whether the card is ready and allowed to reveal.
 * @returns Nothing.
 */
export function useSectionArtworkReveal(ready: boolean) {
   const markRevealed = useContext(RevealSection);
   useLayoutEffect(() => {
      if (ready) markRevealed?.();
   }, [markRevealed, ready]);
}

/**
 * Isolates artwork ordering to one screen or dialog.
 * @param props Scope options.
 * @param props.children Artwork and content in reading order.
 * @returns A local artwork order provider.
 */
export function OrderedArtwork({ children }: { children: ReactNode }) {
   const [order] = useState(createOrder);
   return <ArtworkOrder.Provider value={order}>{children}</ArtworkOrder.Provider>;
}

/**
 * Waits for preceding artwork without blocking on a slow download indefinitely.
 * @param ready Whether this artwork has loaded or fallen back.
 * @param ordered Whether this artwork participates in the page order.
 * @returns Whether this artwork may be revealed.
 */
export function useArtworkOrder(ready: boolean, ordered: boolean) {
   const order = useContext(ArtworkOrder);
   const [id] = useState(() => Symbol());
   const [released, setReleased] = useState(false);
   useLayoutEffect(() => {
      if (ordered) return order?.add(id, () => setReleased(true));
   }, [id, order, ordered]);
   useLayoutEffect(() => {
      if (ordered && ready) order?.ready(id);
   }, [id, order, ordered, ready]);
   return !ordered || !order || released;
}
