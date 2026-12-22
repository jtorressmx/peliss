import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Animated, Easing, Keyboard, Platform, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { androidPreviewEnabled } from '@/src/android-preview';
import type { Tab } from '@/src/session';
import { layout as l, previewWidth, selectionDuration, tabBar, useColors } from '@/src/theme';
import { Icon, type IconName, T, Tap } from '@/src/ui';

const icons: Record<Tab, IconName> = {
   Explorar: 'home',
   Biblioteca: 'library',
   Perfil: 'profile',
};
export const localTabs: Tab[] = ['Biblioteca', 'Perfil'];
export const tabNames: Tab[] = ['Explorar', ...localTabs];

/**
 * Tracks Android keyboard visibility for tab screens. Takes no inputs.
 * @returns Whether the software keyboard is visible on Android.
 */
export function useAndroidKeyboard() {
   const [typing, setTyping] = useState(() => Platform.OS === 'android' && Keyboard.isVisible());
   useEffect(() => {
      if (Platform.OS !== 'android') return;
      const show = Keyboard.addListener('keyboardDidShow', () => setTyping(true));
      const hide = Keyboard.addListener('keyboardDidHide', () => setTyping(false));
      return () => {
         show.remove();
         hide.remove();
      };
   }, []);
   return typing;
}

/**
 * Reserves space below the last scrollable item. Takes no inputs.
 * @returns Bottom padding that clears the floating bar and system gestures.
 */
export function useTabContentStyle() {
   const safe = useSafeAreaInsets();
   return { paddingBottom: safe.bottom + tabBar.height + tabBar.gap * 2 };
}

/**
 * Displays one persistent navigation control.
 * @param props Tab options.
 * @param props.item Section to open.
 * @param props.active Whether this section is selected.
 * @param props.selectTab Receives the requested section.
 * @returns A labeled tab with its selection state.
 */
const TabButton = memo(function TabButton({
   item,
   active,
   selectTab,
}: {
   item: Tab;
   active: boolean;
   selectTab: (tab: Tab) => void;
}) {
   const c = useColors();
   const color = active ? c.accent : c.muted;
   return (
      <Tap style={[l.fill, l.center, l.tabItem]} selected={active} onPress={() => selectTab(item)}>
         <Icon name={icons[item]} color={color} />
         <T kind="tab" color={color} numberOfLines={1} adjustsFontSizeToFit>
            {item}
         </T>
      </Tap>
   );
});

/**
 * Displays the floating bar above system gestures while the Android keyboard is closed.
 * @param props Navigation options.
 * @param props.tab Selected section.
 * @param props.connected Whether the catalog is available.
 * @param props.motionEnabled Whether to animate the selection indicator.
 * @param props.selectTab Receives the requested section.
 * @returns The available tabs and their shared indicator.
 */
export const Navigation = memo(function Navigation({
   tab,
   connected,
   motionEnabled,
   selectTab,
}: {
   tab: Tab;
   connected: boolean;
   motionEnabled: boolean;
   selectTab: (tab: Tab) => void;
}) {
   const c = useColors();
   const safe = useSafeAreaInsets();
   const { width } = useWindowDimensions();
   const tabs = connected ? tabNames : localTabs;
   const available = (androidPreviewEnabled ? previewWidth : width) - tabBar.gap * 2;
   const barWidth = Math.min(available, tabs.length * tabBar.tabWidth);
   const itemWidth = (barWidth - (tabBar.padding + tabBar.border) * 2) / tabs.length;
   const target = tabs.indexOf(tab) * itemWidth;
   const [position] = useState(() => new Animated.Value(target));
   const previousWidth = useRef(itemWidth);
   const typing = useAndroidKeyboard();
   useLayoutEffect(() => {
      if (!motionEnabled || previousWidth.current !== itemWidth) {
         previousWidth.current = itemWidth;
         position.setValue(target);
         return;
      }
      const animation = Animated.timing(position, {
         toValue: target,
         duration: selectionDuration,
         easing: Easing.out(Easing.cubic),
         useNativeDriver: Platform.OS !== 'web',
      });
      animation.start();
      return () => animation.stop();
   }, [itemWidth, target, motionEnabled, position]);

   if (typing) return null;
   return (
      <View pointerEvents="box-none" style={[l.tabDock, { bottom: safe.bottom + tabBar.gap }]}>
         <View
            style={[
               l.tabBar,
               {
                  backgroundColor: c.surface,
                  borderColor: c.line,
                  width: barWidth,
               },
            ]}
         >
            <View style={l.tabTrack}>
               <Animated.View
                  pointerEvents="none"
                  style={[
                     l.tabIndicator,
                     {
                        backgroundColor: c.soft,
                        width: itemWidth,
                        transform: [{ translateX: position }],
                     },
                  ]}
               />
               {tabs.map((item) => (
                  <TabButton key={item} item={item} active={item === tab} selectTab={selectTab} />
               ))}
            </View>
         </View>
      </View>
   );
});
