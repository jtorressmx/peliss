import {
   createContext,
   type RefObject,
   useCallback,
   useContext,
   useLayoutEffect,
   useRef,
} from 'react';
import { type FlatList, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';

export type RegisterTabScroll = (scrollToStart: () => boolean) => () => void;
export const TabScrollContext = createContext<RegisterTabScroll | null>(null);

/**
 * Makes the active tab scroller available to the Android back action.
 * @param ref The vertical scroll component.
 * @param scrollToStart Scrolls the mounted component to its first item.
 * @param enabled Whether this component is the tab's main scroller.
 * @param scrollKey Identifies the current scroll content after a reset.
 * @returns A handler that records the current vertical offset.
 */
export function useTabScroll<T>(
   ref: RefObject<T | null>,
   scrollToStart: (scroller: T) => void,
   enabled = true,
   scrollKey?: string
) {
   const register = useContext(TabScrollContext);
   const offset = useRef(0);
   useLayoutEffect(() => {
      offset.current = 0;
   }, [scrollKey]);
   useLayoutEffect(() => {
      if (!enabled || !register) return;
      return register(() => {
         if (offset.current <= 1 || !ref.current) return false;
         scrollToStart(ref.current);
         return true;
      });
   }, [enabled, ref, register, scrollToStart]);

   return useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
      offset.current = event.nativeEvent.contentOffset.y;
   }, []);
}

/**
 * Scrolls a virtualized list to the top.
 * @param list Main list of a tab.
 * @returns Nothing.
 */
function scrollListToStart<T>(list: FlatList<T>) {
   list.scrollToOffset({ offset: 0, animated: false });
}

/**
 * Tracks the offset of the main list in a tab.
 * @param ref Main list reference.
 * @param scrollKey Identifies the current scroll content after a reset.
 * @returns A handler for the list's scroll events.
 */
export function useTabListScroll<T>(ref: RefObject<FlatList<T> | null>, scrollKey?: string) {
   return useTabScroll(ref, scrollListToStart, true, scrollKey);
}
