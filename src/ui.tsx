import { Image, type ImageRef } from 'expo-image';
import { type ComponentRef, type ReactNode, useEffect, useRef, useState } from 'react';
import {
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

import { ink, layout as l, posterIconSize, type, useColors } from '@/src/theme';

const icons: Record<IconName, number> = {
   arrow: require('@/assets/icons/ArrowUpRight.svg'),
   bookmark: require('@/assets/icons/Bookmark.svg'),
   homeOn: require('@/assets/icons/BookOpen.svg'),
   home: require('@/assets/icons/BookOpen102.svg'),
   calendar: require('@/assets/icons/CalendarDays.svg'),
   selected: require('@/assets/icons/CategoriaElegida.svg'),
   check: require('@/assets/icons/Check.svg'),
   backLight: require('@/assets/icons/ChevronLeft.svg'),
   back: require('@/assets/icons/ChevronLeft104.svg'),
   next: require('@/assets/icons/ChevronRight.svg'),
   more: require('@/assets/icons/ChevronRight111.svg'),
   cloud: require('@/assets/icons/Cloud.svg'),
   drive: require('@/assets/icons/Cloud114.svg'),
   data: require('@/assets/icons/Database.svg'),
   catalog: require('@/assets/icons/Database113.svg'),
   fileDown: require('@/assets/icons/FileDown.svg'),
   fileUp: require('@/assets/icons/FileUp.svg'),
   gold: require('@/assets/icons/Gold.svg'),
   heartFilled: require('@/assets/icons/HeartFilled.svg'),
   heartLight: require('@/assets/icons/Heart.svg'),
   heart: require('@/assets/icons/Heart105.svg'),
   laurels: require('@/assets/icons/Laurels.svg'),
   library: require('@/assets/icons/Library.svg'),
   libraryOn: require('@/assets/icons/Library107.svg'),
   plus: require('@/assets/icons/Plus.svg'),
   podium: require('@/assets/icons/Podium.svg'),
   search: require('@/assets/icons/Search.svg'),
   find: require('@/assets/icons/Search101.svg'),
   searchOn: require('@/assets/icons/Search102.svg'),
   share: require('@/assets/icons/Share2.svg'),
   profile: require('@/assets/icons/UserRound.svg'),
   profileOn: require('@/assets/icons/UserRoundOn.svg'),
   settings: require('@/assets/icons/Settings.svg'),
   film: require('@/assets/icons/Clapperboard.svg'),
   filmGlass: require('@/assets/icons/ClapperboardGlass.png'),
   favoriteGlass: require('@/assets/icons/genres/Heart.png'),
   genre: require('@/assets/icons/Drama.svg'),
   genreGlass: require('@/assets/icons/DramaGlass.png'),
   series: require('@/assets/icons/TvMinimalPlay.svg'),
   seriesGlass: require('@/assets/icons/TvMinimalPlayGlass.png'),
   timer: require('@/assets/icons/Timer.svg'),
   shuffle: require('@/assets/icons/Shuffle.svg'),
   smallEmpty: require('@/assets/icons/SmallOutline.svg'),
   score: require('@/assets/icons/Star.svg'),
   scoreGlass: require('@/assets/icons/StarGlass.png'),
   personal: require('@/assets/icons/Star105.svg'),
   goldEmpty: require('@/assets/icons/Star106.svg'),
   small: require('@/assets/icons/Star9106.svg'),
   offline: require('@/assets/icons/WifiOff.svg'),
   close: require('@/assets/icons/X.svg'),
};
export type IconName =
   | 'arrow'
   | 'bookmark'
   | 'homeOn'
   | 'home'
   | 'calendar'
   | 'selected'
   | 'check'
   | 'backLight'
   | 'back'
   | 'next'
   | 'more'
   | 'cloud'
   | 'drive'
   | 'data'
   | 'catalog'
   | 'fileDown'
   | 'fileUp'
   | 'gold'
   | 'heartFilled'
   | 'heartLight'
   | 'heart'
   | 'laurels'
   | 'library'
   | 'libraryOn'
   | 'plus'
   | 'podium'
   | 'search'
   | 'find'
   | 'searchOn'
   | 'share'
   | 'profile'
   | 'profileOn'
   | 'settings'
   | 'film'
   | 'filmGlass'
   | 'favoriteGlass'
   | 'genre'
   | 'genreGlass'
   | 'series'
   | 'seriesGlass'
   | 'timer'
   | 'shuffle'
   | 'smallEmpty'
   | 'score'
   | 'scoreGlass'
   | 'personal'
   | 'goldEmpty'
   | 'small'
   | 'offline'
   | 'close';
const widths: Partial<Record<IconName, number>> = {
   home: 20,
   homeOn: 20,
   library: 20,
   libraryOn: 20,
   profile: 20,
   profileOn: 20,
   search: 20,
   searchOn: 20,
   data: 20,
   cloud: 20,
   bookmark: 20,
   drive: 26,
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
const webIcons = new Map<number, ImageRef>();
const filmPerforations = Array.from({ length: 16 }, (_, index) => index);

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
 * Keeps the web preview's local controls available after a disconnect. Takes no inputs.
 * @returns A promise that settles after caching the available symbols.
 */
export async function preloadWebIcons() {
   const sources = Object.values(icons).filter((source) => !webIcons.has(source));
   const results = await Promise.allSettled(sources.map((source) => Image.loadAsync(source)));
   results.forEach((result, index) => {
      if (result.status === 'fulfilled') webIcons.set(sources[index], result.value);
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
export function Icon({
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
   const asset =
      name === 'genreGlass' && genre ? (genreIcons.get(genre) ?? icons[name]) : icons[name];
   const source = webIcons.get(asset) ?? asset;
   return (
      <Image
         source={source}
         tintColor={color}
         style={{ width, height: width }}
         loading={onReady ? 'eager' : undefined}
         onDisplay={onReady}
         onError={onReady}
      />
   );
}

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
 * @returns A compact rating label.
 */
export function RatingValue({ score, poster }: { score: number; poster?: 'personal' | 'catalog' }) {
   const c = useColors();
   const catalog = poster === 'catalog';
   const value = catalog
      ? score.toFixed(1)
      : score.toLocaleString('es-MX', { maximumFractionDigits: 1 });
   if (poster) {
      return (
         <View style={[l.row, l.posterMark, catalog && l.posterCatalogMark]}>
            {!catalog && <Icon name="personal" size={posterIconSize} color={ink.white} />}
            <T
               kind={catalog ? 'tab' : 'small'}
               color={ink.white}
               accessibilityLabel={`${catalog ? 'TMDB' : 'Tu calificación'}, ${value} de 10`}
            >
               {catalog ? `TMDB · ${value}` : value}
            </T>
         </View>
      );
   }
   return (
      <T kind="label" color={c.accent} accessibilityLabel={`${value} de 10`} numberOfLines={1}>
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
 * Presents a touch target.
 * @param props Action properties.
 * @param props.onPress Handler invoked on activation.
 * @param props.label Accessible name.
 * @param props.selected Current selection state.
 * @param props.checked Checkbox state, when the action toggles an independent option.
 * @param props.expanded Whether the content controlled by the action is visible.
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
   disabled,
   children,
   style,
}: {
   onPress: () => void;
   label?: string;
   selected?: boolean;
   checked?: boolean;
   expanded?: boolean;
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
         accessibilityRole={Platform.OS === 'web' || checked === undefined ? 'button' : 'checkbox'}
         accessibilityLabel={label}
         accessibilityState={{ selected, checked, expanded, disabled }}
         disabled={disabled}
         onPress={onPress}
         style={({ pressed }) => [
            style,
            (pressed || disabled) && { opacity: disabled ? 0.5 : 0.72 },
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

export type NoticeMessage = { text: string; error?: boolean };

/**
 * Displays brief, dismissible feedback without interrupting the current task.
 * @param props Notice options.
 * @param props.message Text and optional error state.
 * @param props.onDismiss Clears the message when dismissed or timed out.
 * @param props.floating Whether to place the notice at the bottom of the screen.
 * @returns A temporary notification, or nothing when there is no message.
 */
export function Notice({
   message,
   onDismiss,
   floating,
}: {
   message?: NoticeMessage;
   onDismiss: () => void;
   floating?: boolean;
}) {
   const c = useColors();
   const safe = useSafeAreaInsets();
   useEffect(() => {
      if (!message) return;
      const timeout = setTimeout(onDismiss, 5000);
      return () => clearTimeout(timeout);
   }, [message, onDismiss]);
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
               bottom: safe.bottom + l.group.gap,
            },
         ]}
      >
         <T
            kind="label"
            accessibilityRole={message.error ? 'alert' : undefined}
            accessibilityLiveRegion={message.error ? 'assertive' : 'polite'}
            color={message.error ? c.danger : c.text}
            style={l.fill}
         >
            {message.text}
         </T>
         <Round name="close" label="Cerrar aviso" appearance="plain" onPress={onDismiss} />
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
            compact && [l.searchFrame, { borderColor: focused ? c.accent : c.surface }],
            {
               backgroundColor: c.surface,
               paddingHorizontal: l.field.paddingHorizontal,
               borderRadius: l.field.borderRadius,
            },
         ]}
      >
         <Icon name="search" color={c.muted} />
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
 * @param props.title Visible action.
 * @param props.label Optional accessible action name.
 * @param props.compact Whether the action sits alongside a heading.
 * @param props.onPress Action to perform.
 * @param props.variant Button emphasis.
 * @param props.danger Whether the action removes data.
 * @param props.icon Optional action symbol.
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
   disabled,
}: {
   title: string;
   label?: string;
   compact?: boolean;
   onPress: () => void;
   variant?: 'primary' | 'soft' | 'quiet';
   danger?: boolean;
   icon?: IconName;
   disabled?: boolean;
}) {
   const c = useColors();
   const color =
      variant === 'primary'
         ? ink.white
         : danger
           ? c.danger
           : variant === 'soft'
             ? c.accent
             : c.text;
   return (
      <Tap
         onPress={onPress}
         label={label}
         disabled={disabled}
         style={[
            l.action,
            icon && l.row,
            compact && l.compactAction,
            {
               flexGrow: compact || variant === 'quiet' ? 0 : 1,
               flexShrink: 1,
               backgroundColor:
                  variant === 'primary'
                     ? danger
                        ? c.dangerSurface
                        : c.primary
                     : variant === 'soft'
                       ? c.soft
                       : undefined,
            },
         ]}
      >
         {icon && <Icon name={icon} size={18} color={color} />}
         <T kind="label" style={{ flexShrink: 1, textAlign: 'center' }} color={color}>
            {title}
         </T>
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
 * Renders a filter choice.
 * @param props Choice settings.
 * @param props.title Label.
 * @param props.active Selected state.
 * @param props.onPress Selection action.
 * @param props.icon Optional leading symbol.
 * @param props.compact Whether to reduce horizontal padding.
 * @param props.onSurface Whether to use contrast against a sheet surface.
 * @param props.label Optional accessible name.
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
}: {
   title: string;
   active: boolean;
   onPress: () => void;
   icon?: IconName;
   compact?: boolean;
   onSurface?: boolean;
   label?: string;
}) {
   const c = useColors();
   const color = active ? c.accent : c.muted;
   const genre = icon === 'genreGlass';
   return (
      <Tap
         label={label}
         selected={active}
         onPress={onPress}
         style={[
            l.chip,
            compact && l.chipCompact,
            icon && [l.row, { gap: l.feedback.gap }],
            genre && l.genreChip,
            { backgroundColor: active ? c.soft : onSurface ? c.bg : c.surface },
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
      <View style={[l.row, { backgroundColor: c.subtle, padding: 4, borderRadius: 16, gap: 0 }]}>
         {options.map((item) => (
            <Tap
               key={item}
               selected={item === value}
               onPress={() => onChange(item)}
               style={[
                  l.fill,
                  l.center,
                  {
                     minHeight: 36,
                     borderRadius: 13,
                     backgroundColor: item === value ? c.surface : undefined,
                  },
               ]}
            >
               <T kind="small" color={item === value ? c.accent : c.muted} style={l.centerText}>
                  {item}
               </T>
            </Tap>
         ))}
      </View>
   );
}

/**
 * Displays text tags with optional removal controls.
 * @param props Tag options.
 * @param props.names Labels to display.
 * @param props.onRemove Receives the selected label and its position.
 * @param props.removeLabel Prefix for the accessible removal action.
 * @param props.compact Whether removable tags should match adjacent filter chips.
 * @returns A wrapping group of category tags.
 */
export function CategoryTags({
   names,
   onRemove,
   removeLabel = 'Quitar categoría',
   compact,
}: {
   names: string[];
   onRemove?: (name: string, index: number) => void;
   removeLabel?: string;
   compact?: boolean;
}) {
   const c = useColors();
   if (!names.length) return null;
   return (
      <View style={l.wrap}>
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
 * Arranges a screen and its persistent actions.
 * @param props Screen settings.
 * @param props.title Page heading.
 * @param props.headerAction Optional action alongside the heading.
 * @param props.back Optional return action.
 * @param props.children Content, pinned above the list when provided.
 * @param props.background Optional decorative layer behind the scrolling content.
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
   back,
   children,
   background,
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
   back?: () => void;
   children: ReactNode;
   background?: ReactNode;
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
   const content = (
      <>
         {back && <Round name="back" onPress={back} label="Volver" />}
         {title && (
            <View
               style={[
                  l.row,
                  { marginTop: back ? 20 : 0, marginBottom: back ? 6 : list ? l.group.gap : 22 },
               ]}
            >
               <T kind={list ? 'sheet' : 'page'} accessibilityRole="header" style={l.fill}>
                  {title}
               </T>
               {headerAction && <View>{headerAction}</View>}
            </View>
         )}
         {children}
      </>
   );
   return (
      <KeyboardAvoidingView behavior="padding" style={[l.fill, { backgroundColor: c.bg }]}>
         {background && (
            <View
               pointerEvents="none"
               aria-hidden
               importantForAccessibility="no-hide-descendants"
               style={[StyleSheet.absoluteFill, { overflow: 'hidden' }]}
            >
               {background}
            </View>
         )}
         {list ? (
            <>
               <View style={inset}>{content}</View>
               {list}
            </>
         ) : (
            <ScrollView
               ref={scroll}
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
   );
}
