import { Image, type ImageRef } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import {
   type ComponentRef,
   memo,
   type ReactNode,
   useEffect,
   useEffectEvent,
   useRef,
   useState,
} from 'react';
import {
   ActivityIndicator,
   Keyboard,
   KeyboardAvoidingView,
   Platform,
   Pressable,
   ScrollView,
   StyleSheet,
   Text,
   TextInput,
   View,
   type TextProps,
   type StyleProp,
   type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import ArrowIcon from '@/assets/icons/ArrowUpRight.svg';
import BookmarkIcon from '@/assets/icons/Bookmark.svg';
import BookmarkFilledIcon from '@/assets/icons/BookmarkFilled.svg';
import HomeIcon from '@/assets/icons/BookOpen102.svg';
import CalendarIcon from '@/assets/icons/CalendarDays.svg';
import SelectedIcon from '@/assets/icons/CategoriaElegida.svg';
import CheckIcon from '@/assets/icons/Check.svg';
import BackLightIcon from '@/assets/icons/ChevronLeft.svg';
import BackIcon from '@/assets/icons/ChevronLeft104.svg';
import NextIcon from '@/assets/icons/ChevronRight.svg';
import MoreIcon from '@/assets/icons/ChevronRight111.svg';
import FilmIcon from '@/assets/icons/Clapperboard.svg';
import DataIcon from '@/assets/icons/Database.svg';
import CatalogIcon from '@/assets/icons/Database113.svg';
import GenreIcon from '@/assets/icons/Drama.svg';
import FileDownIcon from '@/assets/icons/FileDown.svg';
import FileUpIcon from '@/assets/icons/FileUp.svg';
import GoldIcon from '@/assets/icons/Gold.svg';
import HeartLightIcon from '@/assets/icons/Heart.svg';
import HeartIcon from '@/assets/icons/Heart105.svg';
import HeartFilledIcon from '@/assets/icons/HeartFilled.svg';
import LaurelsIcon from '@/assets/icons/Laurels.svg';
import LibraryIcon from '@/assets/icons/Library.svg';
import PlusIcon from '@/assets/icons/Plus.svg';
import PodiumIcon from '@/assets/icons/Podium.svg';
import SearchIcon from '@/assets/icons/Search.svg';
import FindIcon from '@/assets/icons/Search101.svg';
import SettingsIcon from '@/assets/icons/Settings.svg';
import ShareIcon from '@/assets/icons/Share2.svg';
import ShuffleIcon from '@/assets/icons/Shuffle.svg';
import SmallEmptyIcon from '@/assets/icons/SmallOutline.svg';
import ScoreIcon from '@/assets/icons/Star.svg';
import PersonalIcon from '@/assets/icons/Star105.svg';
import GoldEmptyIcon from '@/assets/icons/Star106.svg';
import SmallIcon from '@/assets/icons/Star9106.svg';
import LikeIcon from '@/assets/icons/ThumbsUp.svg';
import TimerIcon from '@/assets/icons/Timer.svg';
import SeriesIcon from '@/assets/icons/TvMinimalPlay.svg';
import ProfileIcon from '@/assets/icons/UserRound.svg';
import OfflineIcon from '@/assets/icons/WifiOff.svg';
import CloseIcon from '@/assets/icons/X.svg';
import { OrderedArtwork, useSectionArtworkReady } from '@/src/artwork-order';
import { ink, layout as l, mascotSize, posterIconSize, type, useColors } from '@/src/theme';

type Mascot = 'popcorn' | 'journalPopcorn' | 'searchPopcorn' | 'favoritePopcorn' | 'bowlPopcorn';
const illustrations: Record<
   'filmGlass' | 'favoriteGlass' | 'genreGlass' | 'seriesGlass' | Mascot,
   number
> = {
   filmGlass: require('@/assets/icons/ClapperboardGlass.png'),
   favoriteGlass: require('@/assets/icons/genres/Heart.png'),
   genreGlass: require('@/assets/icons/DramaGlass.png'),
   seriesGlass: require('@/assets/icons/TvMinimalPlayGlass.png'),
   popcorn: require('@/assets/mark.png'),
   journalPopcorn: require('@/assets/mascot/journal.png'),
   searchPopcorn: require('@/assets/mascot/search.png'),
   favoritePopcorn: require('@/assets/mascot/favorite.png'),
   bowlPopcorn: require('@/assets/mascot/bowl.png'),
};
const icons = {
   arrow: ArrowIcon,
   bookmark: BookmarkIcon,
   bookmarkFilled: BookmarkFilledIcon,
   home: HomeIcon,
   calendar: CalendarIcon,
   selected: SelectedIcon,
   check: CheckIcon,
   backLight: BackLightIcon,
   back: BackIcon,
   next: NextIcon,
   more: MoreIcon,
   film: FilmIcon,
   data: DataIcon,
   catalog: CatalogIcon,
   genre: GenreIcon,
   fileDown: FileDownIcon,
   fileUp: FileUpIcon,
   gold: GoldIcon,
   heartLight: HeartLightIcon,
   heart: HeartIcon,
   heartFilled: HeartFilledIcon,
   like: LikeIcon,
   laurels: LaurelsIcon,
   library: LibraryIcon,
   plus: PlusIcon,
   podium: PodiumIcon,
   search: SearchIcon,
   find: FindIcon,
   settings: SettingsIcon,
   share: ShareIcon,
   shuffle: ShuffleIcon,
   smallEmpty: SmallEmptyIcon,
   score: ScoreIcon,
   personal: PersonalIcon,
   goldEmpty: GoldEmptyIcon,
   small: SmallIcon,
   timer: TimerIcon,
   series: SeriesIcon,
   profile: ProfileIcon,
   offline: OfflineIcon,
   close: CloseIcon,
   ...illustrations,
};
export type IconName = keyof typeof icons;
const widths: Partial<Record<IconName, number>> = {
   home: 20,
   library: 20,
   profile: 20,
   search: 20,
   data: 20,
   bookmark: 20,
   bookmarkFilled: 20,
   catalog: 22,
   next: 18,
   more: 17,
   personal: 16,
   score: 16,
   small: 14,
   smallEmpty: 14,
   gold: 12,
   goldEmpty: 12,
   shuffle: 19,
   podium: 24,
};

const genreIcons = new Map<string, number>([
   ['Acción', require('@/assets/icons/genres/Bolt.png')],
   ['Acción y aventura', require('@/assets/icons/genres/Swords.png')],
   ['Animación', require('@/assets/icons/genres/Palette.png')],
   ['Aventura', require('@/assets/icons/genres/Compass.png')],
   ['Bélica', require('@/assets/icons/genres/Helmet.png')],
   ['Ciencia ficción', require('@/assets/icons/genres/Planet.png')],
   ['Ciencia ficción y fantasía', require('@/assets/icons/genres/Dragon.png')],
   ['Comedia', require('@/assets/icons/genres/Laugh.png')],
   ['Crimen', require('@/assets/icons/genres/Handcuffs.png')],
   ['Documental', require('@/assets/icons/genres/Camera.png')],
   ['Entrevistas', require('@/assets/icons/genres/Microphone.png')],
   ['Familia', require('@/assets/icons/genres/House.png')],
   ['Fantasía', require('@/assets/icons/genres/WizardHat.png')],
   ['Guerra y política', require('@/assets/icons/genres/Shield.png')],
   ['Historia', require('@/assets/icons/genres/Temple.png')],
   ['Infantil', require('@/assets/icons/genres/TeddyBear.png')],
   ['Misterio', require('@/assets/icons/genres/Magnifier.png')],
   ['Música', require('@/assets/icons/genres/Music.png')],
   ['Noticias', require('@/assets/icons/genres/Newspaper.png')],
   ['Reality', require('@/assets/icons/genres/Trophy.png')],
   ['Romance', icons.favoriteGlass],
   ['Suspenso', require('@/assets/icons/genres/Eye.png')],
   ['Telenovela', require('@/assets/icons/genres/Rose.png')],
   ['Terror', require('@/assets/icons/genres/Ghost.png')],
   ['Western', require('@/assets/icons/genres/CowboyHat.png')],
   ['Drama', icons.genreGlass],
   ['Televisión', icons.seriesGlass],
]);
const loadedIcons = new Map<number, ImageRef>();
const filmPerforations = Array.from({ length: 16 }, (_, index) => index);

/**
 * Scrolls choices horizontally with a fade at the trailing edge.
 * @param props Row options.
 * @param props.children The choices and their layout.
 * @returns A scrollable row beside a fixed action.
 */
export function FilterScroll({ children }: { children: ReactNode }) {
   const c = useColors();
   return (
      <View style={l.filterChoices}>
         <ScrollView
            horizontal
            directionalLockEnabled
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={l.filterFadeInset}
         >
            {children}
         </ScrollView>
         <LinearGradient
            aria-hidden
            pointerEvents="none"
            colors={[`${c.bg}00`, c.bg]}
            start={{ x: 0, y: 0.5 }}
            end={{ x: 1, y: 0.5 }}
            style={l.filterFade}
         />
      </View>
   );
}

/**
 * Renders one perforated edge of a film strip.
 * @param props Edge options.
 * @param props.color Perforation tint.
 * @returns A decorative row of sprocket holes.
 */
export function FilmEdge({ color }: { color: string }) {
   return (
      <View style={l.filmEdge} aria-hidden>
         {filmPerforations.map((index) => (
            <View key={index} style={[l.perforation, { backgroundColor: color }]} />
         ))}
      </View>
   );
}

/**
 * Preloads local illustrations for subsequent screens. Takes no inputs.
 * @returns A promise that settles after caching the available illustrations.
 */
export async function preloadIcons() {
   const assets = new Set([...Object.values(illustrations), ...genreIcons.values()]);
   const sources = [...assets].filter((source) => !loadedIcons.has(source));
   const results = await Promise.allSettled(sources.map((source) => Image.loadAsync(source)));
   results.forEach((result, index) => {
      if (result.status === 'fulfilled') loadedIcons.set(sources[index], result.value);
   });
}

/**
 * Renders an exported symbol.
 * @param props Icon options.
 * @param props.name Design symbol.
 * @param props.genre Catalog genre for the glass genre symbol.
 * @param props.color Optional tint.
 * @param props.size Optional icon size.
 * @param props.onReady Optional callback when the icon displays or fails to load.
 * @returns A fixed-size icon.
 */
export const Icon = memo(function Icon({
   name,
   genre,
   color,
   size,
   onReady,
}: {
   name: IconName;
   genre?: string;
   color?: string;
   size?: number;
   onReady?: () => void;
}) {
   const width = size ?? widths[name] ?? 21;
   const Glyph = icons[name];
   useEffect(() => {
      if (typeof Glyph === 'function') onReady?.();
   }, [Glyph, onReady]);
   if (typeof Glyph === 'function') {
      return <Glyph width={width} height={width} color={color} />;
   }
   const asset = name === 'genreGlass' && genre ? (genreIcons.get(genre) ?? Glyph) : Glyph;
   return (
      <Image
         source={loadedIcons.get(asset) ?? asset}
         tintColor={color}
         style={{ width, height: width }}
         loading="eager"
         onDisplay={onReady}
         onError={onReady}
      />
   );
});

/**
 * Places a low-contrast icon behind a statistic.
 * @param props Symbol options.
 * @param props.name Metric symbol.
 * @param props.light Whether to use a light icon on a dark surface.
 * @param props.onReady Optional callback when the icon displays or fails to load.
 * @returns A background hidden from accessibility services.
 */
export function Watermark({
   name,
   light,
   onReady,
}: {
   name: IconName;
   light?: boolean;
   onReady?: () => void;
}) {
   const c = useColors();
   return (
      <View
         pointerEvents="none"
         aria-hidden
         importantForAccessibility="no-hide-descendants"
         style={l.widgetIcon}
      >
         <Icon
            name={name}
            color={light ? ink.white : c.accent}
            size={l.widgetSymbol.width}
            onReady={onReady}
         />
      </View>
   );
}

/**
 * Displays an existing score on the ten-point scale.
 * @param props Score options.
 * @param props.score The score out of ten.
 * @param props.poster Source of a score displayed over a poster.
 * @param props.prominent Whether to emphasize the score in a journal summary.
 * @returns A compact rating label.
 */
export function RatingValue({
   score,
   poster,
   prominent,
}: {
   score: number;
   poster?: 'personal' | 'catalog';
   prominent?: boolean;
}) {
   const c = useColors();
   const catalog = poster === 'catalog';
   const value = catalog
      ? score.toFixed(1)
      : score.toLocaleString('es-MX', { maximumFractionDigits: 1 });
   if (poster) {
      return (
         <View style={[l.row, l.posterMark, catalog ? l.posterCatalogMark : l.posterPersonalMark]}>
            {!catalog && <Icon name="personal" size={posterIconSize} color={ink.navy} />}
            <T
               kind={catalog ? 'tab' : 'small'}
               color={catalog ? ink.white : ink.navy}
               accessibilityLabel={`${catalog ? 'TMDB' : 'Tu calificación'}, ${value} de 10`}
            >
               {catalog ? `TMDB · ${value}` : value}
            </T>
         </View>
      );
   }
   return (
      <T
         kind={prominent ? 'item' : 'label'}
         color={c.accent}
         accessibilityLabel={prominent ? `Tu calificación, ${value} de 10` : `${value} de 10`}
         numberOfLines={1}
      >
         {value} / 10
      </T>
   );
}

/**
 * Applies a typography preset.
 * @param props Text options.
 * @param props.kind Typography role.
 * @param props.color Foreground override.
 * @param props.style Additional text style.
 * @param props.children Label content.
 * @param props.rest Native text options.
 * @returns A themed label.
 */
export function T({
   kind = 'body',
   color,
   style,
   children,
   ...rest
}: TextProps & { kind?: keyof typeof type; color?: string }) {
   const c = useColors();
   return (
      <Text
         {...rest}
         style={[type[kind], { color: color ?? c.text, includeFontPadding: false }, style]}
      >
         {children}
      </Text>
   );
}

/**
 * Presents a touch target with optional keyboard focus control.
 * @param props Action properties.
 * @param props.onPress Handler invoked on activation.
 * @param props.label Accessible name.
 * @param props.selected Current selection state.
 * @param props.checked Checkbox state, when the action toggles an independent option.
 * @param props.expanded Whether the content controlled by the action is visible.
 * @param props.dimOnPress Whether to reduce opacity while pressed.
 * @param props.tabIndex Keyboard tab order for controls with managed focus.
 * @param props.disabled Whether activation is unavailable.
 * @param props.children Action content.
 * @param props.style Layout overrides.
 * @returns A button with press feedback.
 */
export function Tap({
   onPress,
   label,
   selected,
   checked,
   expanded,
   dimOnPress = true,
   tabIndex,
   disabled,
   children,
   style,
}: {
   onPress: () => void;
   label?: string;
   selected?: boolean;
   checked?: boolean;
   expanded?: boolean;
   dimOnPress?: boolean;
   tabIndex?: 0 | -1;
   disabled?: boolean;
   children?: ReactNode;
   style?: StyleProp<ViewStyle>;
}) {
   const webState =
      Platform.OS === 'web'
         ? { 'aria-pressed': checked ?? selected, 'aria-expanded': expanded }
         : undefined;
   return (
      <Pressable
         {...webState}
         tabIndex={tabIndex}
         accessibilityRole={Platform.OS === 'web' || checked === undefined ? 'button' : 'checkbox'}
         accessibilityLabel={label}
         accessibilityState={{ selected, checked, expanded, disabled }}
         disabled={disabled}
         onPress={onPress}
         style={({ pressed }) => [
            style,
            ((pressed && dimOnPress) || disabled) && { opacity: disabled ? 0.5 : 0.72 },
         ]}
      >
         {children}
      </Pressable>
   );
}

/**
 * Renders a circular control.
 * @param props Control settings.
 * @param props.name Symbol.
 * @param props.label Accessible action.
 * @param props.onPress Activated action.
 * @param props.appearance Background and foreground treatment.
 * @param props.active Whether the action is selected.
 * @param props.disabled Whether the action is unavailable.
 * @returns An icon button.
 */
export function Round({
   name,
   label,
   onPress,
   appearance,
   active,
   disabled,
}: {
   name: IconName;
   label: string;
   onPress: () => void;
   appearance?: 'translucent' | 'bare' | 'plain';
   active?: boolean;
   disabled?: boolean;
}) {
   const c = useColors();
   return (
      <Tap
         label={label}
         onPress={onPress}
         selected={active}
         disabled={disabled}
         style={[
            l.circle,
            {
               backgroundColor:
                  appearance === 'bare' || appearance === 'plain'
                     ? 'transparent'
                     : appearance === 'translucent'
                       ? ink.scrim
                       : active
                         ? c.primary
                         : name === 'close'
                           ? c.subtle
                           : c.surface,
            },
         ]}
      >
         <Icon
            name={name}
            color={
               active || appearance === 'bare' || appearance === 'translucent'
                  ? ink.white
                  : name === 'plus' || name === 'podium'
                    ? c.accent
                    : name === 'close'
                      ? c.muted
                      : c.text
            }
         />
      </Tap>
   );
}

export type NoticeMessage = { text: string; error?: boolean; progress?: number };

/**
 * Displays feedback that dismisses itself after the operation finishes.
 * @param props Notice options.
 * @param props.message Text and optional error or progress state.
 * @param props.onDismiss Clears the message when dismissed or timed out.
 * @param props.floating Whether to place the notice at the bottom or at the top of the screen.
 * @returns A temporary notification, or nothing when there is no message.
 */
export function Notice({
   message,
   onDismiss,
   floating,
}: {
   message?: NoticeMessage;
   onDismiss: () => void;
   floating?: boolean | 'top';
}) {
   const c = useColors();
   const safe = useSafeAreaInsets();
   const progress = message?.progress;
   const progressing = progress !== undefined && progress < 100;
   const dismissOnTimeout = useEffectEvent(onDismiss);
   useEffect(() => {
      if (!message || progressing) return;
      const timeout = setTimeout(() => dismissOnTimeout(), message.error ? 5000 : 3500);
      return () => clearTimeout(timeout);
   }, [message, progressing]);
   if (!message) return null;

   return (
      <View
         style={[
            l.row,
            l.choiceRow,
            {
               backgroundColor: c.surface,
               borderColor: c.line,
               borderWidth: StyleSheet.hairlineWidth,
            },
            floating && {
               position: 'absolute',
               left: l.pad.paddingHorizontal,
               right: l.pad.paddingHorizontal,
               ...(floating === 'top'
                  ? { top: safe.top + l.group.gap }
                  : { bottom: safe.bottom + l.group.gap }),
            },
         ]}
      >
         {progressing && <ActivityIndicator size="small" color={c.accent} aria-hidden />}
         <T
            kind="label"
            accessibilityRole={message.error ? 'alert' : undefined}
            accessibilityLiveRegion={message.error ? 'assertive' : 'polite'}
            color={message.error ? c.danger : c.text}
            style={l.fill}
         >
            {message.text}
         </T>
         {progress !== undefined && (
            <T
               kind="label"
               accessibilityRole="progressbar"
               accessibilityLabel="Progreso de sincronización"
               accessibilityValue={{ min: 0, max: 100, now: progress }}
               color={c.accent}
            >
               {progress}%
            </T>
         )}
         {!progressing && (
            <Round name="close" label="Cerrar aviso" appearance="plain" onPress={onDismiss} />
         )}
      </View>
   );
}

/**
 * Renders a search field with a clear action.
 * @param props Search field settings.
 * @param props.label Accessible name of the field.
 * @param props.placeholder Hint shown when the field is empty.
 * @param props.value Current search text.
 * @param props.onChange Receives the updated search text.
 * @param props.onSubmit Optional action when the search key is pressed.
 * @param props.onClear Optional action that clears the current search.
 * @param props.onRecent Opens recent searches when the field is empty.
 * @param props.compact Whether to reduce vertical space.
 * @returns A controlled search field.
 */
export function SearchField({
   label,
   placeholder,
   value,
   onClear,
   onChange,
   onSubmit,
   onRecent,
   compact,
}: {
   label: string;
   placeholder: string;
   value: string;
   onClear?: () => void;
   onChange: (value: string) => void;
   onSubmit?: () => void;
   onRecent?: () => void;
   compact?: boolean;
}) {
   const c = useColors();
   const [focused, setFocused] = useState(false);
   return (
      <View
         style={[
            l.row,
            l.searchFrame,
            { borderColor: focused ? c.accent : c.line, backgroundColor: c.surface },
         ]}
      >
         <Icon name="search" color={focused ? c.accent : c.muted} />
         <TextInput
            value={value}
            onChangeText={onChange}
            onSubmitEditing={onSubmit}
            placeholder={placeholder}
            accessibilityLabel={label}
            returnKeyType="search"
            autoCorrect={compact ? false : undefined}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            placeholderTextColor={c.muted}
            style={[
               l.field,
               compact && l.compactField,
               l.fill,
               { color: c.text, paddingHorizontal: 0 },
            ]}
         />
         {!value && onRecent && (
            <Tap label="Búsquedas recientes" onPress={onRecent} style={l.fieldAction}>
               <T kind="small" color={c.accent}>
                  Recientes
               </T>
            </Tap>
         )}
         {value.length > 0 && (
            <Tap
               label="Limpiar búsqueda"
               onPress={onClear ?? (() => onChange(''))}
               style={l.circle}
            >
               <Icon name="close" color={c.muted} />
            </Tap>
         )}
      </View>
   );
}

/**
 * Shows a call to action.
 * @param props Button options.
 * @param props.title Visible action, omitted for an icon-only button.
 * @param props.label Accessible action name, required for an icon-only button.
 * @param props.compact Whether the action sits alongside a heading.
 * @param props.onPress Action to perform.
 * @param props.variant Button emphasis.
 * @param props.danger Whether the action removes data.
 * @param props.icon Action symbol, required for an icon-only button.
 * @param props.rounded Whether the button uses a pill shape.
 * @param props.selected Whether the toggle button is pressed.
 * @param props.disabled Whether activation is unavailable.
 * @returns A flexible button.
 */
export function Button({
   title,
   label,
   compact,
   onPress,
   variant = 'primary',
   danger,
   icon,
   rounded,
   selected,
   disabled,
}: {
   compact?: boolean;
   onPress: () => void;
   variant?: 'primary' | 'soft' | 'quiet' | 'gold';
   danger?: boolean;
   rounded?: boolean;
   selected?: boolean;
   disabled?: boolean;
} & (
   | { title: string; label?: string; icon?: IconName }
   | { title?: undefined; label: string; icon: IconName }
)) {
   const c = useColors();
   const { color, backgroundColor } = {
      primary: { color: ink.white, backgroundColor: danger ? c.dangerSurface : c.primary },
      soft: { color: danger ? c.danger : c.accent, backgroundColor: c.soft },
      quiet: { color: danger ? c.danger : c.text, backgroundColor: undefined },
      gold: { color: c.goldText, backgroundColor: c.goldSurface },
   }[variant];
   return (
      <Tap
         onPress={onPress}
         label={label}
         selected={selected}
         disabled={disabled}
         style={[
            l.action,
            icon && l.row,
            compact && l.compactAction,
            rounded && l.roundedAction,
            title === undefined && l.iconAction,
            {
               flexGrow: title === undefined || compact || variant === 'quiet' ? 0 : 1,
               flexShrink: 1,
               backgroundColor,
            },
         ]}
      >
         {icon && <Icon name={icon} size={18} color={color} />}
         {title !== undefined && (
            <T kind="label" style={{ flexShrink: 1, textAlign: 'center' }} color={color}>
               {title}
            </T>
         )}
      </Tap>
   );
}

/**
 * Marks an empty state or a connection outcome.
 * @param props Icon options.
 * @param props.name State symbol.
 * @param props.prominent Whether the icon introduces the screen.
 * @returns A centered state icon.
 */
export function StatusIcon({ name, prominent }: { name: IconName; prominent?: boolean }) {
   const c = useColors();
   return (
      <View style={l.statusIcon}>
         <Icon name={name} color={c.muted} size={prominent ? 46 : 34} />
      </View>
   );
}

/**
 * Presents a journal or catalog state with a matching illustration.
 * @param props Empty state options.
 * @param props.art Character scene for the current state.
 * @param props.title Optional heading.
 * @param props.message Explanation of the empty result.
 * @param props.compact Whether to use the smaller search layout.
 * @param props.children Optional recovery action.
 * @returns A centered message and its available action.
 */
export function EmptyState({
   art,
   title,
   message,
   compact,
   children,
}: {
   art: Mascot;
   title?: string;
   message: string;
   compact?: boolean;
   children?: ReactNode;
}) {
   const c = useColors();
   return (
      <View style={[l.center, l.emptyLibrary, compact && l.emptySearch]}>
         <View aria-hidden>
            <Icon name={art} size={compact ? mascotSize.compact : mascotSize.empty} />
         </View>
         <View style={l.emptyCopy} accessibilityLiveRegion="polite">
            {title && (
               <T kind="section" accessibilityRole="header" aria-level={2} style={l.centerText}>
                  {title}
               </T>
            )}
            <T color={c.muted} style={l.centerText}>
               {message}
            </T>
         </View>
         {children}
      </View>
   );
}

/**
 * Renders a filter choice.
 * @param props Choice settings.
 * @param props.title Label.
 * @param props.active Selected state.
 * @param props.onPress Selection action.
 * @param props.icon Optional leading symbol.
 * @param props.compact Whether to reduce horizontal padding, with a tighter option for date choices.
 * @param props.onSurface Whether to use contrast against a sheet surface.
 * @param props.label Optional accessible name.
 * @param props.disabled Whether selection is unavailable.
 * @returns A rounded choice.
 */
export function Chip({
   title,
   active,
   onPress,
   icon,
   compact,
   onSurface,
   label,
   disabled,
}: {
   title: string;
   active: boolean;
   onPress: () => void;
   icon?: IconName;
   compact?: boolean | 'tight';
   onSurface?: boolean;
   label?: string;
   disabled?: boolean;
}) {
   const c = useColors();
   const color = active ? ink.white : c.muted;
   const genre = icon === 'genreGlass';
   return (
      <Tap
         label={label}
         disabled={disabled}
         selected={active}
         onPress={onPress}
         style={[
            l.chip,
            compact === 'tight' ? l.chipTight : compact && l.chipCompact,
            icon && [l.row, { gap: l.feedback.gap }],
            genre && l.genreChip,
            { backgroundColor: active ? c.primary : onSurface ? c.bg : c.surface },
         ]}
      >
         {genre ? (
            <Icon name="genreGlass" genre={title} size={l.genreChipIcon.width} />
         ) : (
            icon && <Icon name={icon} size={16} color={color} />
         )}
         <T kind="small" color={color} style={{ flexShrink: 1 }}>
            {title}
         </T>
      </Tap>
   );
}

/**
 * Renders mutually exclusive options.
 * @param props Selector settings.
 * @param props.options Available labels.
 * @param props.value Selected label.
 * @param props.onChange Receives the new label.
 * @returns A segmented control.
 */
export function Segments<S extends string>({
   options,
   value,
   onChange,
}: {
   options: readonly S[];
   value: S;
   onChange: (value: S) => void;
}) {
   const c = useColors();
   return (
      <View style={[l.row, l.segmentTrack, { backgroundColor: c.subtle }]}>
         {options.map((item) => (
            <Tap
               key={item}
               selected={item === value}
               onPress={() => onChange(item)}
               style={[
                  l.fill,
                  l.center,
                  l.segment,
                  { backgroundColor: item === value ? c.primary : undefined },
               ]}
            >
               <T kind="small" color={item === value ? ink.white : c.muted} style={l.centerText}>
                  {item}
               </T>
            </Tap>
         ))}
      </View>
   );
}

/**
 * Displays catalog genres as inline metadata.
 * @param props Genre options.
 * @param props.genres Catalog genres in display order.
 * @returns A list of genres with their existing icons.
 */
export function GenreMetadata({ genres }: { genres: string[] }) {
   const c = useColors();
   if (!genres.length) return null;
   return (
      <View style={l.wrap} accessibilityRole="list" accessibilityLabel="Géneros">
         {genres.map((genre) => (
            <View key={genre} accessibilityRole="listitem" style={[l.row, l.genreDetail]}>
               <View aria-hidden>
                  <Icon name="genreGlass" genre={genre} size={posterIconSize} />
               </View>
               <T kind="small" color={c.muted}>
                  {genre}
               </T>
            </View>
         ))}
      </View>
   );
}

/**
 * Displays text tags with optional removal controls.
 * @param props Tag options.
 * @param props.names Optional labels to display.
 * @param props.neutral Read-only labels shown in the default surface color.
 * @param props.onRemove Receives the selected label and its position.
 * @param props.removeLabel Prefix for the accessible removal action.
 * @param props.compact Whether removable tags should match adjacent filter chips.
 * @returns A wrapping group of category tags.
 */
export function CategoryTags({
   names = [],
   neutral = [],
   onRemove,
   removeLabel = 'Quitar categoría',
   compact,
}: {
   names?: string[];
   neutral?: string[];
   onRemove?: (name: string, index: number) => void;
   removeLabel?: string;
   compact?: boolean;
}) {
   const c = useColors();
   if (!names.length && !neutral.length) return null;
   return (
      <View style={l.wrap}>
         {neutral.map((name) => (
            <View key={name} style={[l.chip, l.chipCompact, { backgroundColor: c.subtle }]}>
               <T kind="small" color={c.muted}>
                  {name}
               </T>
            </View>
         ))}
         {names.map((name, index) => {
            const style = [l.chip, l.chipCompact, { backgroundColor: c.soft }];
            return onRemove ? (
               <Tap
                  key={`${index}-${name}`}
                  label={`${removeLabel} ${name}`}
                  style={[
                     ...style,
                     l.row,
                     { gap: l.feedback.gap },
                     !compact && { minHeight: l.circle.height },
                  ]}
                  onPress={() => onRemove(name, index)}
               >
                  <T kind="small" color={c.accent} style={{ flexShrink: 1 }}>
                     {name}
                  </T>
                  <Icon name="close" color={c.accent} size={16} />
               </Tap>
            ) : (
               <View key={name} style={style}>
                  <T kind="small" color={c.accent}>
                     {name}
                  </T>
               </View>
            );
         })}
      </View>
   );
}

/**
 * Displays a section heading with a divider.
 * @param props Heading options.
 * @param props.title Section label.
 * @param props.action Optional action next to the heading.
 * @param props.waitForArtwork Whether the heading follows the first card's reveal.
 * @returns A heading with a divider and optional action.
 */
export function ShelfHeading({
   title,
   action,
   waitForArtwork,
}: {
   title: string;
   action?: ReactNode;
   waitForArtwork?: boolean;
}) {
   const c = useColors();
   const ready = useSectionArtworkReady();
   const hidden = waitForArtwork && !ready;
   return (
      <View
         style={[
            l.row,
            l.shelfHeading,
            waitForArtwork &&
               !!action && { minHeight: l.shelfHeading.paddingTop + l.circle.height },
            hidden && l.hiddenArtworkHeading,
         ]}
         aria-hidden={hidden}
         pointerEvents={hidden ? 'none' : 'auto'}
         importantForAccessibility={hidden ? 'no-hide-descendants' : 'auto'}
      >
         <T kind="section" accessibilityRole="header">
            {title}
         </T>
         <View style={[l.shelfRule, { backgroundColor: c.line }]} />
         {!hidden && action}
      </View>
   );
}

/**
 * Arranges a screen and its persistent actions.
 * @param props Screen settings.
 * @param props.title Page heading.
 * @param props.headerAction Optional action alongside the heading.
 * @param props.inlineBack Whether the return button shares the heading row.
 * @param props.back Optional return action.
 * @param props.children Content, pinned above the list when provided.
 * @param props.footer Fixed actions.
 * @param props.notice Optional feedback displayed above the page.
 * @param props.bleed Whether content starts edge to edge.
 * @param props.endInput Whether the last control is the active text editor.
 * @param props.scrollEnabled Whether the page accepts scrolling gestures.
 * @param props.list Optional self-scrolling list beneath the fixed content.
 * @param props.contentStyle Additional layout for scrollable content.
 * @returns The page layout.
 */
export function Page({
   title,
   headerAction,
   inlineBack,
   back,
   children,
   footer,
   notice,
   bleed,
   endInput,
   scrollEnabled,
   list,
   contentStyle,
}: {
   title?: string;
   headerAction?: ReactNode;
   inlineBack?: boolean;
   back?: () => void;
   children: ReactNode;
   footer?: ReactNode;
   notice?: ReactNode;
   bleed?: boolean;
   endInput?: boolean;
   scrollEnabled?: boolean;
   list?: ReactNode;
   contentStyle?: StyleProp<ViewStyle>;
}) {
   const c = useColors();
   const safe = useSafeAreaInsets();
   const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
   const inset = [
      !bleed && l.pad,
      {
         paddingTop: bleed ? 0 : safe.top + (back ? 18 : title ? 29 : 13),
         paddingBottom: list ? l.feedback.gap : 24 + (bleed ? safe.bottom : 0),
      },
      contentStyle,
   ];
   const returnButton = back && <Round name="back" onPress={back} label="Volver" />;
   const content = (
      <>
         {(!inlineBack || !title) && returnButton}
         {title && (
            <View
               style={[
                  l.row,
                  !inlineBack && {
                     marginTop: back ? 20 : 0,
                     marginBottom: back ? 6 : list ? l.group.gap : 22,
                  },
               ]}
            >
               {inlineBack && returnButton}
               <T
                  kind={inlineBack || (list && back) ? 'screenTitle' : 'page'}
                  accessibilityRole="header"
                  style={l.fill}
               >
                  {title}
               </T>
               {headerAction && <View>{headerAction}</View>}
            </View>
         )}
         {children}
      </>
   );
   return (
      <OrderedArtwork>
         <KeyboardAvoidingView behavior="padding" style={[l.fill, { backgroundColor: c.bg }]}>
            {list ? (
               <>
                  <View style={inset}>{content}</View>
                  {list}
               </>
            ) : (
               <ScrollView
                  ref={scroll}
                  style={bleed ? l.bleedScroll : undefined}
                  bounces={bleed ? false : undefined}
                  overScrollMode={bleed ? 'never' : undefined}
                  contentInsetAdjustmentBehavior={bleed ? 'never' : undefined}
                  automaticallyAdjustContentInsets={bleed ? false : undefined}
                  scrollEnabled={scrollEnabled}
                  onLayout={() => {
                     if (endInput && Keyboard.isVisible())
                        scroll.current?.scrollToEnd({ animated: false });
                  }}
                  keyboardShouldPersistTaps="handled"
                  showsVerticalScrollIndicator={false}
                  contentContainerStyle={inset}
               >
                  {content}
               </ScrollView>
            )}
            {footer && (
               <View
                  style={[
                     l.row,
                     l.pad,
                     {
                        backgroundColor: c.surface,
                        borderTopColor: c.line,
                        borderTopWidth: StyleSheet.hairlineWidth,
                        paddingTop: 14,
                        paddingBottom: safe.bottom + 10,
                     },
                  ]}
               >
                  {footer}
               </View>
            )}
            {notice}
         </KeyboardAvoidingView>
      </OrderedArtwork>
   );
}
