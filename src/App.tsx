import { Manrope_500Medium } from '@expo-google-fonts/manrope/500Medium';
import { Manrope_600SemiBold } from '@expo-google-fonts/manrope/600SemiBold';
import { Manrope_700Bold } from '@expo-google-fonts/manrope/700Bold';
import { Manrope_800ExtraBold } from '@expo-google-fonts/manrope/800ExtraBold';
import { useNetInfo } from '@react-native-community/netinfo';
import { isRunningInExpoGo } from 'expo';
import { useFonts } from 'expo-font';
import * as SplashScreen from 'expo-splash-screen';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
   AccessibilityInfo,
   ActivityIndicator,
   Animated,
   BackHandler,
   Easing,
   Platform,
   StatusBar,
   useColorScheme,
   View,
} from 'react-native';
import {
   initialWindowMetrics,
   SafeAreaInsetsContext,
   SafeAreaProvider,
   useSafeAreaInsets,
} from 'react-native-safe-area-context';

import type { ProfileHighlights } from '@/src/activity';
import { AndroidPreview, androidPreviewEnabled } from '@/src/android-preview';
import { Backup } from '@/src/backup';
import { Explore, Home } from '@/src/browse';
import { Diary } from '@/src/diary';
import { Favorites } from '@/src/favorites';
import { Detail } from '@/src/films';
import { LibraryPage } from '@/src/library-page';
import { type Library, libraryKey } from '@/src/model';
import { notify } from '@/src/notice';
import { Opening } from '@/src/opening';
import { Roulette } from '@/src/roulette';
import { Context, type List, type Route, type Session, type Tab, useSession } from '@/src/session';
import { Connection, Drive, LinkAccount, Profile, Settings } from '@/src/settings';
import { load, saveAppearance, saveLibrary, saveRecentLibrarySearches } from '@/src/storage';
import {
   type AppearancePreference,
   ColorsContext,
   layout as l,
   palettes,
   previewWidth,
   selectionDuration,
   useColors,
} from '@/src/theme';
import { useRatingSync } from '@/src/tmdb-rating';
import { Button, Icon, type IconName, preloadWebIcons, T, Tap } from '@/src/ui';

const tabs: Record<Tab, [IconName, IconName]> = {
   Portada: ['home', 'homeOn'],
   Explorar: ['search', 'searchOn'],
   Biblioteca: ['library', 'libraryOn'],
   Perfil: ['profile', 'profileOn'],
};
const localTabs: Tab[] = ['Biblioteca', 'Perfil'];
const tabNames: Tab[] = ['Portada', 'Explorar', ...localTabs];
const previewTabKey = 'peliss.preview.tab';
const previewFonts =
   Platform.OS === 'web' || isRunningInExpoGo()
      ? { Manrope_500Medium, Manrope_600SemiBold, Manrope_700Bold, Manrope_800ExtraBold }
      : {};

/**
 * Resolves the initial tab for the browser preview. Takes no inputs.
 * @returns The saved tab or the default tab if storage is unavailable or invalid.
 */
function initialTab(): Tab {
   if (!androidPreviewEnabled || typeof window === 'undefined') return 'Portada';

   try {
      const saved = window.sessionStorage.getItem(previewTabKey);
      return tabNames.find((tab) => tab === saved) ?? 'Portada';
   } catch {
      return 'Portada';
   }
}

/**
 * Renders the bottom navigation bar.
 * @param props Navigation options.
 * @param props.tab Selected section.
 * @returns A four-tab bar.
 */
function Navigation({ tab }: { tab: Tab }) {
   const s = useSession();
   const c = useColors();
   const safe = useSafeAreaInsets();
   return (
      <View
         style={[
            l.between,
            {
               backgroundColor: c.surface,
               borderColor: c.line,
               borderTopWidth: 1,
               paddingTop: 6,
               paddingHorizontal: 10,
               paddingBottom: safe.bottom + 5,
            },
         ]}
      >
         {(s.connected ? tabNames : localTabs).map((item) => {
            const active = item === tab;
            const color = active ? c.accent : c.muted;
            return (
               <Tap
                  key={item}
                  style={[
                     l.fill,
                     l.center,
                     { gap: 5, minHeight: 54, borderRadius: l.action.borderRadius },
                  ]}
                  selected={active}
                  onPress={() => s.selectTab(item)}
               >
                  <View
                     key={active ? 'active' : 'idle'}
                     collapsable={false}
                     style={[
                        l.center,
                        {
                           height: 30,
                           width: 54,
                           borderRadius: 15,
                           overflow: 'hidden',
                           backgroundColor: active ? c.soft : 'transparent',
                        },
                     ]}
                  >
                     <Icon name={tabs[item][active ? 1 : 0]} color={color} />
                  </View>
                  <T kind="tab" color={color}>
                     {item === 'Portada' ? 'Inicio' : item}
                  </T>
               </Tap>
            );
         })}
      </View>
   );
}

/**
 * Resolves a nested screen.
 * @param route Active navigation target.
 * @returns The requested screen.
 */
function screen(route: Route) {
   switch (route.name) {
      case 'Favoritos':
         return <Favorites />;
      case 'Ruleta':
         return <Roulette catalog={route.catalog} movies={route.movies} />;
      case 'Ajustes':
         return <Settings />;
      case 'Ficha':
         return (
            <Detail movie={route.movie} random={route.random} editProgress={route.editProgress} />
         );
      case 'Diario':
         return <Diary movie={route.movie} initialRating={route.initialRating} />;
      case 'TMDB':
         return <Connection />;
      case 'Vincular':
         return <LinkAccount />;
      case 'Drive':
         return <Drive />;
      case 'Copias':
         return <Backup />;
   }
}

/**
 * Hosts the journal and navigation stack.
 * @param props Startup options.
 * @param props.initial Restored journal and cover index.
 * @param props.opening Whether the opening animation is visible.
 * @param props.dark Whether the active palette is dark.
 * @param props.appearance Selected color scheme preference.
 * @param props.setAppearance Receives a new preference to save.
 * @returns The active app view.
 */
function Journal({
   initial,
   opening,
   dark,
   appearance,
   setAppearance,
}: {
   initial: Awaited<ReturnType<typeof load>>;
   opening: boolean;
   dark: boolean;
   appearance: AppearancePreference;
   setAppearance: (appearance: AppearancePreference) => void;
}) {
   const [library, setLibrary] = useState(initial.library);
   const [profileHighlights, setProfileHighlights] = useState<ProfileHighlights>(
      initial.profileHighlights
   );
   const [display, setDisplay] = useState(initial.display);
   const latestLibrary = useRef(initial.library);
   const pendingWrite = useRef(Promise.resolve());
   const [recentSearches, setRecentSearches] = useState(initial.recentSearches);
   const latestSearches = useRef(initial.recentSearches);
   const pendingSearchWrite = useRef(Promise.resolve());
   const [credential, setCredential] = useState(initial.key);
   const [tmdbSync, setTmdbSync] = useState(initial.tmdbSync);
   const [autoRatings, setAutoRatings] = useState(initial.autoRatings);
   const [list, selectList] = useState<List>('Todo');
   const [tab, setTab] = useState(initialTab);
   const [stack, setStack] = useState<Route[]>([]);
   const route = stack.at(-1);
   const safe = useSafeAreaInsets();
   const net = useNetInfo();
   const connected = net.isConnected !== false && net.isInternetReachable !== false;
   useRatingSync(library, credential, tmdbSync === 'active' && autoRatings, connected);
   const rootTab = connected ? 'Portada' : 'Biblioteca';
   useEffect(() => {
      if (Platform.OS === 'web' && connected) void preloadWebIcons();
   }, [connected]);
   if (!connected) {
      if (!localTabs.includes(tab)) setTab('Biblioteca');
      if (route?.name === 'TMDB' || route?.name === 'Vincular' || route?.name === 'Drive')
         setStack(stack.slice(0, -1));
   }
   const backGuard = useRef<(() => boolean) | null>(null);
   const [progress] = useState(() => new Animated.Value(1));
   const [motionEnabled, setMotionEnabled] = useState(false);
   useEffect(() => {
      let active = true;
      void AccessibilityInfo.isReduceMotionEnabled().then(
         (reduced) => {
            if (active) setMotionEnabled(!reduced);
         },
         () => {
            if (active) setMotionEnabled(false);
         }
      );
      const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', (value) => {
         setMotionEnabled(!value);
      });
      return () => {
         active = false;
         sub.remove();
      };
   }, []);
   useEffect(() => {
      if (!motionEnabled) {
         progress.setValue(1);
         return;
      }
      progress.setValue(0);
      const transition = Animated.timing(progress, {
         toValue: 1,
         duration: selectionDuration,
         easing: Easing.out(Easing.cubic),
         useNativeDriver: Platform.OS !== 'web',
      });
      transition.start();
      return () => transition.stop();
   }, [tab, route, progress, credential, motionEnabled]);
   const motion = {
      opacity: progress.interpolate({ inputRange: [0, 1], outputRange: [0.55, 1] }),
      transform: [
         {
            translateY: progress.interpolate({
               inputRange: [0, 1],
               outputRange: [route ? 12 : 5, 0],
            }),
         },
      ],
   };
   const c = useColors();
   useEffect(() => {
      const listener = BackHandler.addEventListener('hardwareBackPress', () => {
         if (stack.length) {
            if (!backGuard.current?.()) setStack((items) => items.slice(0, -1));
            return true;
         }
         if (tab !== rootTab) {
            setTab(rootTab);
            return true;
         }
         return false;
      });
      return () => listener.remove();
   }, [stack.length, tab, rootTab]);
   /**
    * Attaches an exit guard for the active screen.
    * @param guard Returns true when the screen handled the back request.
    * @returns A function that removes this guard.
    */
   const registerBackGuard = useCallback((guard: () => boolean) => {
      backGuard.current = guard;
      return () => {
         if (backGuard.current === guard) backGuard.current = null;
      };
   }, []);
   /**
    * Replaces the active journal after a successful write.
    * @param update Computes the next library from the last committed state.
    * @returns A promise for the journal update.
    */
   function commit(update: (current: Library) => Library) {
      const write = pendingWrite.current.then(async () => {
         const updated = update(latestLibrary.current);
         await saveLibrary(updated);
         latestLibrary.current = updated;
         setLibrary(updated);
      });
      pendingWrite.current = write.then(
         () => undefined,
         () => undefined
      );
      return write;
   }
   /**
    * Persists and publishes a change to the library search history.
    * @param update Computes the next history from the last saved terms.
    * @returns Nothing.
    */
   function updateRecentSearches(update: (current: readonly string[]) => string[]) {
      pendingSearchWrite.current = pendingSearchWrite.current.then(async () => {
         try {
            const updated = update(latestSearches.current);
            await saveRecentLibrarySearches(updated);
            latestSearches.current = updated;
            setRecentSearches(updated);
         } catch {
            notify('No se pudieron actualizar las búsquedas recientes', 'Vuelve a intentarlo.');
         }
      });
   }
   /**
    * Opens a top-level tab and remembers it for browser preview reloads.
    * @param next Requested tab.
    * @returns Nothing.
    */
   function selectTab(next: Tab) {
      setTab(next);
      setStack([]);
      if (androidPreviewEnabled && typeof window !== 'undefined') {
         try {
            window.sessionStorage.setItem(previewTabKey, next);
         } catch {
            return;
         }
      }
   }
   const session: Session = {
      appearance,
      setAppearance,
      display,
      setDisplay,
      library,
      profileHighlights,
      setProfileHighlights,
      cover: initial.cover,
      credential,
      list,
      selectList,
      commit,
      setCredential: (key) => {
         setCredential(key);
         setTmdbSync('unlinked');
         setAutoRatings(false);
      },
      tmdbSync,
      autoRatings,
      setAutoRatings,
      setTmdbSync,
      connected,
      motionEnabled,
      selectTab,
      open: (next) => setStack((items) => [...items, next]),
      back: () => setStack((items) => items.slice(0, -1)),
      registerBackGuard,
      update: async (movie, change) => {
         const key = libraryKey(movie);
         try {
            await commit((current) => ({
               ...current,
               [key]: {
                  ...(current[key] ?? { favorite: false, pending: false }),
                  ...change,
                  movie,
                  updated: Date.now(),
               },
            }));
            return true;
         } catch {
            notify('No se pudieron guardar los cambios', 'Vuelve a intentarlo.');
            return false;
         }
      },
   };
   return (
      <Context.Provider value={session}>
         <StatusBar
            barStyle={
               dark ||
               route?.name === 'Ruleta' ||
               (connected && !opening && route?.name === 'Ficha')
                  ? 'light-content'
                  : 'dark-content'
            }
         />
         <View style={[l.fill, { backgroundColor: c.bg }]}>
            {!connected && (
               <View style={{ paddingTop: safe.top, backgroundColor: c.soft }}>
                  <View style={[l.row, l.center, l.offlineNotice]}>
                     <Icon name="offline" size={16} color={c.accent} />
                     <T kind="small" color={c.accent} accessibilityLiveRegion="polite">
                        Sin conexión a internet
                     </T>
                  </View>
               </View>
            )}
            <SafeAreaInsetsContext.Provider value={connected ? safe : { ...safe, top: 0 }}>
               {!credential && connected ? (
                  !route && <Connection />
               ) : (
                  <View style={[l.fill, route && { display: 'none' }]}>
                     <Animated.View
                        style={[l.fill, tab === 'Perfil' ? { opacity: motion.opacity } : motion]}
                     >
                        {tab === 'Portada' ? (
                           <Home active={!route} />
                        ) : tab === 'Explorar' ? (
                           <Explore />
                        ) : tab === 'Biblioteca' ? (
                           <LibraryPage
                              recentSearches={recentSearches}
                              updateRecentSearches={updateRecentSearches}
                           />
                        ) : (
                           <Profile />
                        )}
                     </Animated.View>
                     <Navigation tab={tab} />
                  </View>
               )}
               {route && (
                  <Animated.View key={stack.length} style={[l.fill, motion]}>
                     {screen(route)}
                  </Animated.View>
               )}
            </SafeAreaInsetsContext.Provider>
         </View>
      </Context.Provider>
   );
}

/**
 * Restores saved content before revealing the first screen. Takes no inputs.
 * @returns The application root.
 */
export default function App() {
   useFonts(previewFonts);
   const systemScheme = useColorScheme();
   const [initial, setInitial] = useState<Awaited<ReturnType<typeof load>>>();
   const [appearance, setAppearance] = useState<AppearancePreference>('Sistema');
   const pendingAppearanceWrite = useRef(Promise.resolve());
   const dark = appearance === 'Oscuro' || (appearance === 'Sistema' && systemScheme === 'dark');
   const scheme = dark ? 'dark' : 'light';
   const c = palettes[scheme];
   const [failed, setFailed] = useState(false);
   const [attempt, setAttempt] = useState(0);
   const [opening, setOpening] = useState(true);
   const finishOpening = useCallback(() => setOpening(false), []);
   useEffect(() => {
      void load().then(
         (restored) => {
            setAppearance(restored.appearance);
            setInitial(restored);
         },
         () => setFailed(true)
      );
   }, [attempt]);
   const ready = !!initial || failed;
   useEffect(() => {
      if (ready) SplashScreen.hide();
   }, [ready]);
   useEffect(() => {
      if (Platform.OS !== 'web' || typeof document === 'undefined') return;
      const style = document.documentElement.style;
      const previous = style.colorScheme;
      style.colorScheme = scheme;
      return () => {
         style.colorScheme = previous;
      };
   }, [scheme]);
   /**
    * Saves and applies a color scheme preference.
    * @param next Requested appearance option.
    * @returns Nothing.
    */
   function updateAppearance(next: AppearancePreference) {
      pendingAppearanceWrite.current = pendingAppearanceWrite.current.then(async () => {
         try {
            await saveAppearance(next);
            setAppearance(next);
         } catch {
            notify('No se pudo guardar el tema', 'Vuelve a intentarlo.');
         }
      });
   }
   const app = (
      <SafeAreaProvider
         initialMetrics={initialWindowMetrics}
         style={
            Platform.OS === 'web' ? { backgroundColor: c.preview, alignItems: 'center' } : undefined
         }
      >
         <View
            style={[
               l.fill,
               { backgroundColor: c.bg },
               Platform.OS === 'web' && {
                  width: '100%',
                  maxWidth: previewWidth,
                  overflow: 'hidden',
               },
            ]}
         >
            <View
               style={l.fill}
               pointerEvents={opening ? 'none' : 'auto'}
               importantForAccessibility={opening ? 'no-hide-descendants' : 'auto'}
               aria-hidden={opening}
            >
               {!initial && <StatusBar barStyle={dark ? 'light-content' : 'dark-content'} />}
               {initial ? (
                  <Journal
                     initial={initial}
                     opening={opening}
                     dark={dark}
                     appearance={appearance}
                     setAppearance={updateAppearance}
                  />
               ) : failed ? (
                  <View style={[l.fill, l.center, l.pad, l.feedback]}>
                     <T kind="section" accessibilityRole="alert">
                        No pudimos abrir tu biblioteca.
                     </T>
                     <View>
                        <Button
                           title="Reintentar"
                           onPress={() => {
                              setFailed(false);
                              setAttempt((n) => n + 1);
                           }}
                        />
                     </View>
                  </View>
               ) : (
                  <View style={[l.fill, l.center, l.pad, l.feedback]}>
                     <ActivityIndicator color={c.accent} />
                     <T color={c.muted} accessibilityLiveRegion="polite">
                        Abriendo tu biblioteca…
                     </T>
                  </View>
               )}
            </View>
            {ready && opening && <Opening onFinish={finishOpening} />}
         </View>
      </SafeAreaProvider>
   );
   return (
      <ColorsContext.Provider value={c}>
         {androidPreviewEnabled ? <AndroidPreview>{app}</AndroidPreview> : app}
      </ColorsContext.Provider>
   );
}
