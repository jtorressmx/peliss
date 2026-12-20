import { memo, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Platform, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { androidPreviewEnabled } from '@/src/android-preview';
import type { Tab } from '@/src/session';
import {
   layout as l,
   previewWidth,
   selectionDuration,
   tabBar,
   tabMotion,
   useColors,
} from '@/src/theme';
import { Icon, type IconName, T, Tap } from '@/src/ui';

const icons: Record<Tab, IconName> = {
   Explorar: 'home',
   Biblioteca: 'library',
   Perfil: 'profile',
};
export const localTabs: Tab[] = ['Biblioteca', 'Perfil'];
export const tabNames: Tab[] = ['Explorar', ...localTabs];

/**
 * Reserves space below the last scrollable item. Takes no inputs.
 * @returns Bottom padding that clears the floating bar and system gestures.
 */
export function useTabContentStyle() {
   const safe = useSafeAreaInsets();
   return { paddingBottom: safe.bottom + tabBar.height + tabBar.gap * 2 };
}

/**
 * Animates the incoming tab from its side of the previous selection.
 * @param tab Visible section, or undefined while a nested screen is open.
 * @param enabled Whether motion is allowed.
 * @returns The opacity and horizontal offset of the tab content.
 */
export function useTabMotion(tab: Tab | undefined, enabled: boolean) {
   const previous = useRef(tab);
   const [offset] = useState(() => new Animated.Value(0));
   useLayoutEffect(() => {
      const from = previous.current;
      previous.current = tab;
      if (!enabled || !tab || from === tab) {
         offset.setValue(0);
         return;
      }
      offset.setValue(from && tabNames.indexOf(tab) > tabNames.indexOf(from) ? 1 : -1);
      const animation = Animated.timing(offset, {
         toValue: 0,
         duration: tabMotion.duration,
         easing: Easing.out(Easing.cubic),
         useNativeDriver: Platform.OS !== 'web',
      });
      animation.start();
      return () => animation.stop();
   }, [tab, enabled, offset]);
   return useMemo(
      () => ({
         opacity: offset.interpolate({
            inputRange: [-1, 0, 1],
            outputRange: [tabMotion.opacity, 1, tabMotion.opacity],
         }),
         transform: [{ translateX: Animated.multiply(offset, tabMotion.distance) }],
      }),
      [offset]
   );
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
 * Displays the floating bar above the system gestures.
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
