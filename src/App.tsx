import { Manrope_500Medium } from '@expo-google-fonts/manrope/500Medium';
import { Manrope_600SemiBold } from '@expo-google-fonts/manrope/600SemiBold';
import { Manrope_700Bold } from '@expo-google-fonts/manrope/700Bold';
import { Manrope_800ExtraBold } from '@expo-google-fonts/manrope/800ExtraBold';
import { useNetInfo } from '@react-native-community/netinfo';
import { isRunningInExpoGo } from 'expo';
import { useFonts } from 'expo-font';
import * as SplashScreen from 'expo-splash-screen';
import {
   memo,
   type RefObject,
   useCallback,
   useEffect,
   useLayoutEffect,
   useMemo,
   useRef,
   useState,
} from 'react';
import {
   AccessibilityInfo,
   Animated,
   AppState,
   BackHandler,
   Easing,
   Keyboard,
   Platform,
   StatusBar,
   ToastAndroid,
   useColorScheme,
   View,
} from 'react-native';
import { initialWindowMetrics, SafeAreaProvider } from 'react-native-safe-area-context';

import { AccountPage } from '@/src/account';
import { SyncProvider } from '@/src/sync';
import { AndroidPreview, androidPreviewEnabled } from '@/src/android-preview';
import { Backup } from '@/src/backup';
import { Explore } from '@/src/browse';
import { Diary } from '@/src/diary';
import { Favorites } from '@/src/favorites';
import { CollectionDetail } from '@/src/liked-collections';
import { Detail } from '@/src/films';
import { type Edit, editReplica, type Replica } from '@/src/journal';
import { LibraryPage, SeriesFavorites } from '@/src/library-page';
import { Loading } from '@/src/loading';
import { libraryKey } from '@/src/model';
import { Navigation, tabNames } from '@/src/navigation';
import { notify } from '@/src/notice';
import { Opening } from '@/src/opening';
import { Roulette } from '@/src/roulette';
import { Context, type List, type Route, type Session, type Tab } from '@/src/session';
import { AboutPeliss, Connection, Profile, Settings } from '@/src/settings';
import { load, saveAppearance, saveReplica, saveRecentLibrarySearches } from '@/src/storage';
import { backTab, type TabHistory, visitTab } from '@/src/tab-history';
import { type RegisterTabScroll, TabScrollContext } from '@/src/tab-scroll';
import {
   type AppearancePreference,
   ColorsContext,
   layout as l,
   palettes,
   previewWidth,
   selectionDuration,
   useColors,
} from '@/src/theme';
import { type TmdbProblem, tmdbProblem, verify } from '@/src/tmdb';
import { useRatingSync } from '@/src/tmdb-rating';
import { Button, Notice, type NoticeMessage, preloadIcons, T } from '@/src/ui';

const previewTabKey = 'peliss.preview.tab';
const exitBackWindow = 2000;
const LibraryTab = memo(LibraryPage);
const ProfileTab = memo(Profile);
const previewFonts: Record<string, number> =
   Platform.OS === 'web' || isRunningInExpoGo()
      ? { Manrope_500Medium, Manrope_600SemiBold, Manrope_700Bold, Manrope_800ExtraBold }
      : {};

/**
 * Shows the startup indicator while access is being prepared. Takes no inputs.
 * @returns The loading state shared by startup and catalog validation.
 */
function StartupLoading() {
   return (
      <View style={[l.fill, l.center, l.pad, l.feedback]}>
         <Loading label="Abriendo Peliss" slowLabel="Peliss está tardando en abrir." />
      </View>
   );
}

/**
 * Requires a second Android back press before leaving the app.
 * @param deadline Expiry of the previous exit prompt.
 * @returns True to consume the system back event.
 */
function confirmAndroidExit(deadline: RefObject<number>) {
   const now = Date.now();
   if (deadline.current > now) {
      deadline.current = 0;
      BackHandler.exitApp();
   } else {
      deadline.current = now + exitBackWindow;
      ToastAndroid.show('Presiona Atrás otra vez para salir', ToastAndroid.SHORT);
   }
   return true;
}

/**
 * Resolves the initial tab for the browser preview. Takes no inputs.
 * @returns The saved tab or the default tab if storage is unavailable or invalid.
 */
function initialTab(): Tab {
   if (!androidPreviewEnabled || typeof window === 'undefined') return 'Explorar';

   try {
      const saved = window.sessionStorage.getItem(previewTabKey);
      return tabNames.find((tab) => tab === saved) ?? 'Explorar';
   } catch {
      return 'Explorar';
   }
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
      case 'Series favoritas':
         return <SeriesFavorites />;
      case 'Colección':
         return <CollectionDetail collection={route.collection} />;
      case 'Ruleta':
         return <Roulette catalog={route.catalog} movies={route.movies} />;
      case 'Ajustes':
         return <Settings />;
      case 'Acerca de':
         return <AboutPeliss />;
      case 'Ficha':
         return (
            <Detail movie={route.movie} random={route.random} editProgress={route.editProgress} />
         );
      case 'Diario':
         return <Diary movie={route.movie} initialRating={route.initialRating} />;
      case 'TMDB':
         return <Connection />;
      case 'Cuenta':
         return <AccountPage />;
      case 'Copias':
         return <Backup />;
   }
}

/**
 * Serializes writes and optionally previews pending changes.
 * @param initial Restored snapshot.
 * @param save Persists one snapshot.
 * @returns The displayed snapshot, last saved snapshot and write function.
 */
function useSavedSnapshot<T>(initial: T, save: (snapshot: T) => Promise<void>) {
   const [snapshot, setSnapshot] = useState(initial);
   const [committed, setCommitted] = useState(initial);
   const saved = useRef(initial);
   const queue = useRef(Promise.resolve());
   const previews = useRef(new Map<symbol, (current: T) => T>());

   /**
    * Rebuilds the displayed snapshot from the saved data and pending previews.
    * @returns Nothing.
    */
   const publish = useCallback(() => {
      let visible = saved.current;
      for (const preview of previews.current.values()) visible = preview(visible);
      setSnapshot(visible);
   }, []);

   /**
    * Saves an update in order and removes its preview after success or failure.
    * @param update Pure function computing the next snapshot.
    * @param optimistic Whether to show this update before storage completes.
    * @returns A promise that rejects if persistence fails.
    */
   const commit = useCallback(
      (update: (current: T) => T, optimistic = false) => {
         const token = Symbol();
         if (optimistic) {
            previews.current.set(token, update);
            publish();
         }
         const write = queue.current.then(async () => {
            try {
               const next = update(saved.current);
               if (next !== saved.current) {
                  await save(next);
                  saved.current = next;
                  setCommitted(next);
               }
            } finally {
               previews.current.delete(token);
               publish();
            }
         });
         queue.current = write.then(
            () => undefined,
            () => undefined
         );
         return write;
      },
      [publish, save]
   );

   return { snapshot, committed, commit };
}

/**
 * Hosts the journal and navigation stack.
 * @param props Startup options.
 * @param props.reload Opens the selected account.
 * @param props.onAccountNotice Updates sign-in synchronization feedback.
 * @param props.initial Restored journal and cover index.
 * @param props.opening Whether the opening animation is visible.
 * @param props.dark Whether the active palette is dark.
 * @param props.appearance Selected color scheme preference.
 * @param props.setAppearance Receives a new preference to save.
 * @returns The active app view.
 */
function Journal({
   reload,
   onAccountNotice,
   initial,
   opening,
   dark,
   appearance,
   setAppearance,
}: {
   reload: () => void;
   onAccountNotice: (notice: NoticeMessage | undefined) => void;
   initial: Awaited<ReturnType<typeof load>>;
   opening: boolean;
   dark: boolean;
   appearance: AppearancePreference;
   setAppearance: (appearance: AppearancePreference) => void;
}) {
   const { account } = initial;
   const save = useCallback((value: Replica) => saveReplica(account, value), [account]);
   const { snapshot, committed, commit } = useSavedSnapshot(initial.replica, save);
   const { data } = snapshot;
   const { library, savedCollections } = data;
   const savedLibrary = committed.data.library;
   const edit = useCallback(
      (update: Edit, optimistic = false) =>
         commit((current) => editReplica(current, update, !!account), optimistic),
      [account, commit]
   );
   const [popularLibrary, setPopularLibrary] = useState(initial.replica.data.library);
   const [recentSearches, setRecentSearches] = useState(initial.recentSearches);
   const latestSearches = useRef(initial.recentSearches);
   const pendingSearchWrite = useRef(Promise.resolve());
   const [credential, setCredential] = useState(initial.key);
   const [tmdbSync, setTmdbSync] = useState(initial.tmdbSync);
   const [autoRatings, setAutoRatings] = useState(initial.autoRatings);
   const [list, selectList] = useState<List>('Todo');
   const [tabs, setTabs] = useState<TabHistory>(() => {
      const tab = initialTab();
      return { tab, visited: new Set([tab]), history: [] };
   });
   const { tab, visited } = tabs;
   const [stack, setStack] = useState<Route[]>([]);
   const route = stack.at(-1);
   const net = useNetInfo();
   const connected = net.isConnected !== false && net.isInternetReachable !== false;
   const candidate = connected ? credential : '';
   const [check, setCheck] = useState<{ key: string; result?: 'ready' | TmdbProblem }>(() => ({
      key: candidate,
   }));
   if (check.key !== candidate) setCheck({ key: candidate });
   const access = check.key === candidate ? check.result : undefined;
   const catalog = !!candidate && access === 'ready';
   useEffect(() => {
      if (!candidate || access !== undefined) return;
      const controller = new AbortController();
      const { signal } = controller;
      void verify(candidate, signal).then(
         () => {
            if (!signal.aborted) setCheck({ key: candidate, result: 'ready' });
         },
         (error: unknown) => {
            if (!signal.aborted) setCheck({ key: candidate, result: tmdbProblem(error, true) });
         }
      );
      return () => controller.abort();
   }, [access, candidate]);
   useRatingSync(savedLibrary, credential, tmdbSync === 'active' && autoRatings, catalog);
   useEffect(() => {
      if (Platform.OS !== 'web' || connected) void preloadIcons();
   }, [connected]);
   const backGuard = useRef<(() => boolean) | null>(null);
   const exitDeadline = useRef(0);
   const tabScroll = useRef(new Map<Tab, () => boolean>());
   const scrollRegistrars = useMemo(
      () =>
         new Map<Tab, RegisterTabScroll>(
            tabNames.map((page) => [
               page,
               (scrollToStart) => {
                  tabScroll.current.set(page, scrollToStart);
                  return () => {
                     if (tabScroll.current.get(page) === scrollToStart)
                        tabScroll.current.delete(page);
                  };
               },
            ])
         ),
      []
   );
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
   useLayoutEffect(() => {
      if (!motionEnabled || !route) {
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
   }, [route, progress, motionEnabled]);
   const motion = {
      opacity: progress.interpolate({ inputRange: [0, 1], outputRange: [0.55, 1] }),
      transform: [
         {
            translateY: progress.interpolate({
               inputRange: [0, 1],
               outputRange: [12, 0],
            }),
         },
      ],
   };
   const c = useColors();
   useLayoutEffect(() => {
      if (Platform.OS !== 'android') return;
      const appState = AppState.addEventListener('change', (state) => {
         if (state !== 'active') exitDeadline.current = 0;
      });
      const listener = BackHandler.addEventListener('hardwareBackPress', () => {
         if (opening) return true;
         if (Keyboard.isVisible()) {
            exitDeadline.current = 0;
            Keyboard.dismiss();
            return true;
         }
         if (catalog && stack.length) {
            exitDeadline.current = 0;
            if (!backGuard.current?.()) setStack((items) => items.slice(0, -1));
            return true;
         }
         if (catalog) {
            if (tabScroll.current.get(tab)?.()) {
               exitDeadline.current = 0;
               return true;
            }
            const previous = backTab(tabs, tabNames, 'Explorar');
            if (previous !== tabs) {
               exitDeadline.current = 0;
               setTabs(previous);
               return true;
            }
         }
         return confirmAndroidExit(exitDeadline);
      });
      return () => {
         listener.remove();
         appState.remove();
      };
   }, [catalog, opening, stack.length, tab, tabs]);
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
    * Persists and publishes a change to the library search history.
    * @param update Computes the next history from the last saved terms.
    * @returns Nothing.
    */
   const updateRecentSearches = useCallback(
      (update: (current: readonly string[]) => string[]) => {
         pendingSearchWrite.current = pendingSearchWrite.current.then(async () => {
            try {
               const updated = update(latestSearches.current);
               await saveRecentLibrarySearches(account, updated);
               latestSearches.current = updated;
               setRecentSearches(updated);
            } catch {
               notify('No se pudieron actualizar las búsquedas recientes', 'Vuelve a intentarlo.');
            }
         });
      },
      [account]
   );
   /**
    * Opens a top-level tab and remembers it for browser preview reloads.
    * @param next Requested tab.
    * @returns Nothing.
    */
   const selectTab = useCallback((next: Tab) => {
      Keyboard.dismiss();
      exitDeadline.current = 0;
      setTabs((current) => visitTab(current, next));
      setStack((items) => (items.length ? [] : items));
      if (androidPreviewEnabled && typeof window !== 'undefined') {
         try {
            window.sessionStorage.setItem(previewTabKey, next);
         } catch {
            return;
         }
      }
   }, []);
   const session = useMemo<Session>(
      () => ({
         appearance,
         setAppearance,
         library,
         savedCollections,
         setCollectionLiked: async (collection, liked) => {
            try {
               await edit((journal) => {
                  const current = journal.savedCollections;
                  const others = current.filter(({ id }) => id !== collection.id);
                  if (liked === (others.length !== current.length)) return journal;
                  return { ...journal, savedCollections: liked ? [collection, ...others] : others };
               }, true);
            } catch {
               notify('No se pudo guardar la colección', 'Vuelve a intentarlo.');
            }
         },
         data,
         account,
         edit,
         cover: initial.cover,
         credential,
         list,
         selectList,
         setCredential: (key) => {
            setCheck({ key, result: key ? 'ready' : undefined });
            if (key === credential) return;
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
         open: (next) => {
            exitDeadline.current = 0;
            setStack((items) => [...items, next]);
         },
         back: () => setStack((items) => items.slice(0, -1)),
         registerBackGuard,
         update: async (movie, change) => {
            const key = libraryKey(movie);
            const optimistic = Object.keys(change).every(
               (field) => field === 'favorite' || field === 'liked' || field === 'watching'
            );
            const updated = Date.now();
            try {
               await edit(
                  (journal) => ({
                     ...journal,
                     library: {
                        ...journal.library,
                        [key]: {
                           ...(journal.library[key] ?? { favorite: false, pending: false }),
                           ...change,
                           movie: optimistic ? (journal.library[key]?.movie ?? movie) : movie,
                           updated,
                        },
                     },
                  }),
                  optimistic
               );
               return true;
            } catch {
               notify('No se pudieron guardar los cambios', 'Vuelve a intentarlo.');
               return false;
            }
         },
      }),
      [
         appearance,
         autoRatings,
         edit,
         account,
         connected,
         credential,
         initial.cover,
         library,
         list,
         motionEnabled,
         data,
         registerBackGuard,
         savedCollections,
         selectTab,
         setAppearance,
         tmdbSync,
      ]
   );
   if (!catalog) {
      return (
         <Context.Provider value={session}>
            <StatusBar barStyle={dark ? 'light-content' : 'dark-content'} />
            {candidate && access === undefined ? (
               <StartupLoading />
            ) : (
               <Connection
                  setup={{
                     problem: !connected ? 'offline' : access === 'ready' ? undefined : access,
                     retry: () => setCheck({ key: candidate }),
                  }}
               />
            )}
         </Context.Provider>
      );
   }
   return (
      <Context.Provider value={session}>
         <SyncProvider
            replica={committed}
            commit={commit}
            reload={reload}
            onAccountNotice={onAccountNotice}
         >
            <StatusBar
               barStyle={
                  dark ||
                  route?.name === 'Ruleta' ||
                  (connected && !opening && route?.name === 'Ficha')
                     ? 'light-content'
                     : 'dark-content'
               }
            />
            <View
               style={[l.fill, { backgroundColor: c.bg }]}
               onTouchEnd={() => {
                  exitDeadline.current = 0;
               }}
            >
               <View style={[l.fill, route && { display: 'none' }]}>
                  <View style={l.fill}>
                     {tabNames.map((page) => {
                        if (!visited.has(page)) return null;
                        const hidden = page !== tab;
                        return (
                           <View
                              key={page}
                              style={[l.tabScene, hidden && l.hiddenTabScene]}
                              pointerEvents={hidden ? 'none' : 'auto'}
                              aria-hidden={hidden}
                              importantForAccessibility={hidden ? 'no-hide-descendants' : 'auto'}
                           >
                              <TabScrollContext.Provider value={scrollRegistrars.get(page) ?? null}>
                                 {page === 'Explorar' ? (
                                    <Explore
                                       active={!hidden && !route}
                                       popularLibrary={popularLibrary}
                                       onRefresh={() => setPopularLibrary(savedLibrary)}
                                    />
                                 ) : page === 'Biblioteca' ? (
                                    <LibraryTab
                                       recentSearches={recentSearches}
                                       updateRecentSearches={updateRecentSearches}
                                    />
                                 ) : (
                                    <ProfileTab />
                                 )}
                              </TabScrollContext.Provider>
                           </View>
                        );
                     })}
                  </View>
                  <Navigation tab={tab} motionEnabled={motionEnabled} selectTab={selectTab} />
               </View>
               {route && (
                  <Animated.View key={stack.length} style={[l.fill, motion]}>
                     {screen(route)}
                  </Animated.View>
               )}
            </View>
         </SyncProvider>
      </Context.Provider>
   );
}

/**
 * Starts a fresh journal for each successful restoration. Takes no inputs.
 * @returns The application root.
 */
export default function App() {
   useFonts(previewFonts);
   const systemScheme = useColorScheme();
   const [initial, setInitial] = useState<{
      data: Awaited<ReturnType<typeof load>>;
      revision: number;
   }>();
   const [appearance, setAppearance] = useState<AppearancePreference>('Sistema');
   const pendingAppearanceWrite = useRef(Promise.resolve());
   const dark = appearance === 'Oscuro' || (appearance === 'Sistema' && systemScheme === 'dark');
   const scheme = dark ? 'dark' : 'light';
   const c = palettes[scheme];
   const [failed, setFailed] = useState(false);
   const [attempt, setAttempt] = useState(0);
   const [accountNotice, setAccountNotice] = useState<NoticeMessage>();
   const dismissAccountNotice = useCallback(() => setAccountNotice(undefined), []);
   const reload = useCallback(() => {
      setInitial(undefined);
      setAttempt((value) => value + 1);
   }, []);
   const [opening, setOpening] = useState(true);
   const startupExitDeadline = useRef(0);
   const finishOpening = useCallback(() => setOpening(false), []);
   useEffect(() => {
      let active = true;
      void load().then(
         (restored) => {
            if (!active) return;
            setAppearance(restored.appearance);
            setInitial((previous) => ({ data: restored, revision: (previous?.revision ?? 0) + 1 }));
         },
         () => {
            if (!active) return;
            setInitial(undefined);
            setFailed(true);
         }
      );
      return () => {
         active = false;
      };
   }, [attempt]);
   const ready = !!initial || failed;
   useLayoutEffect(() => {
      if (Platform.OS !== 'android' || initial) return;
      startupExitDeadline.current = 0;
      const listener = BackHandler.addEventListener('hardwareBackPress', () =>
         !failed || opening ? true : confirmAndroidExit(startupExitDeadline)
      );
      return () => listener.remove();
   }, [failed, initial, opening]);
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
                     key={initial.revision}
                     initial={initial.data}
                     reload={reload}
                     onAccountNotice={setAccountNotice}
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
                  <StartupLoading />
               )}
            </View>
            <Notice message={accountNotice} floating="top" onDismiss={dismissAccountNotice} />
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
