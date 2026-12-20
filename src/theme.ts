import { createContext, useContext } from 'react';
import { StyleSheet } from 'react-native';

export const ink = {
   white: '#ffffff',
   black: '#111317',
   navy: '#111b48',
   warm: '#f5f2ec',
   gold: '#ffd079',
   scrim: 'rgba(17,19,23,0.55)',
   cobalt: '#244ad6',
   previewBackground: '#e5e5e5',
};
export const previewWidth = 430;
export const previewHeight = 860;
export const selectionDuration = 180;
export const statsDuration = 450;
export const shade = {
   widget: ['#111317bf', '#11131766', '#111317ef'],
   cover: ['#11101300', '#1110130d', '#111013a1', '#111013f5'],
   detail: ['#1110136b', '#11101300', '#11101305', '#1110138f', '#111013fc'],
} as const;

export const appearances = ['Sistema', 'Claro', 'Oscuro'] as const;
export type AppearancePreference = (typeof appearances)[number];

const lightColors = {
   primary: ink.cobalt,
   accent: ink.cobalt,
   favorite: '#d51d3c',
   danger: '#b02436',
   dangerSurface: '#b02436',
   soft: '#e8edff',
   bg: '#f5f5f5',
   surface: ink.white,
   text: '#171a20',
   muted: '#5f6470',
   faint: '#8d93a2',
   line: '#e6e7e2',
   subtle: '#ecede9',
   artwork: ink.navy,
   preview: ink.previewBackground,
   sheetScrim: ink.scrim,
};

export const palettes = {
   light: lightColors,
   dark: {
      primary: '#3c58cc',
      accent: '#a9bcff',
      favorite: '#ff849c',
      danger: '#ff9aaa',
      dangerSurface: '#a52a44',
      soft: '#263354',
      bg: ink.black,
      surface: '#1b1f27',
      text: '#f1f0ed',
      muted: '#b0b7c5',
      faint: '#838da0',
      line: '#353d4b',
      subtle: '#272d38',
      artwork: '#222c45',
      preview: '#0c0e12',
      sheetScrim: 'rgba(0,0,0,0.68)',
   },
} satisfies Record<'light' | 'dark', typeof lightColors>;

export const ColorsContext = createContext(lightColors);

/**
 * Reads the active palette. Takes no inputs.
 * @returns The app's semantic colors.
 */
export function useColors() {
   return useContext(ColorsContext);
}

const heavy = 'Manrope_800ExtraBold';
export const type = StyleSheet.create({
   display: { fontFamily: heavy, fontSize: 44, lineHeight: 49, letterSpacing: -2.2 },
   page: { fontFamily: heavy, fontSize: 36, lineHeight: 42, letterSpacing: -1.8 },
   hero: { fontFamily: heavy, fontSize: 36, lineHeight: 38, letterSpacing: -1.4 },
   sheet: { fontFamily: heavy, fontSize: 29, lineHeight: 36, letterSpacing: -1 },
   section: { fontFamily: heavy, fontSize: 22, lineHeight: 28, letterSpacing: -0.65 },
   item: { fontFamily: heavy, fontSize: 16, lineHeight: 22, letterSpacing: -0.15 },
   huge: { fontFamily: heavy, fontSize: 59, lineHeight: 65, letterSpacing: -3 },
   micro: { fontFamily: heavy, fontSize: 10, lineHeight: 14, letterSpacing: 0.75 },
   label: { fontFamily: 'Manrope_700Bold', fontSize: 14, lineHeight: 20 },
   tab: { fontFamily: 'Manrope_700Bold', fontSize: 11, lineHeight: 15 },
   body: { fontFamily: 'Manrope_500Medium', fontSize: 14, lineHeight: 22 },
   small: { fontFamily: 'Manrope_600SemiBold', fontSize: 12, lineHeight: 17 },
});
export const layout = StyleSheet.create({
   fill: { flex: 1 },
   row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
   filmStatus: { gap: 5 },
   feedback: { gap: 8 },
   offlineNotice: { paddingVertical: 8 },
   loadingCover: { height: 146, borderRadius: 20 },
   loadingPoster: { width: 58, height: 82, borderRadius: 13 },
   loadingLine: { height: 10, borderRadius: 5 },
   between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
   center: { alignItems: 'center', justifyContent: 'center' },
   statusIcon: {
      width: 64,
      height: 64,
      borderRadius: 24,
      alignItems: 'center',
      justifyContent: 'center',
   },
   ratingHeader: { minHeight: 44 },
   ratingValue: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 10 },
   ratingSlider: { width: '100%', height: 48, justifyContent: 'center' },
   ratingGutter: { marginHorizontal: 12 },
   ratingTrack: { height: 8, borderRadius: 4 },
   ratingFill: { height: '100%', borderRadius: 4 },
   ratingThumb: {
      position: 'absolute',
      top: -8,
      marginLeft: -12,
      width: 24,
      height: 24,
      borderRadius: 12,
      borderWidth: 2,
   },
   ratingThumbDot: { width: 8, height: 8, borderRadius: 4 },
   ratingTicks: { height: 8, marginTop: 12 },
   ratingTick: { width: 1, height: 5, borderRadius: 1 },
   ratingTickMajor: { height: 8 },
   wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
   pad: { paddingHorizontal: 24 },
   field: {
      ...type.body,
      borderRadius: 16,
      paddingHorizontal: 16,
      paddingVertical: 12,
      minHeight: 52,
      includeFontPadding: false,
   },
   circle: {
      width: 44,
      height: 44,
      borderRadius: 22,
      alignItems: 'center',
      justifyContent: 'center',
   },
   panel: { borderRadius: 24, padding: 20 },
   group: { gap: 16 },
   choiceRow: { minHeight: 56, borderRadius: 16, paddingVertical: 10, paddingHorizontal: 14 },
   choiceIndex: { minWidth: 32, textAlign: 'center' },
   widgetGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
   posterTile: { width: '100%', aspectRatio: 2 / 3, borderRadius: 13 },
   movieCard: { padding: 12, borderRadius: 20, gap: 8 },
   widget: {
      flexGrow: 1,
      flexBasis: '45%',
      borderRadius: 20,
      padding: 16,
      minHeight: 112,
      justifyContent: 'space-between',
      overflow: 'hidden',
      gap: 12,
   },
   widgetBanner: { minHeight: 156 },
   widgetWide: { flexBasis: '100%' },
   timeDivider: { borderLeftWidth: StyleSheet.hairlineWidth, paddingLeft: 10 },
   widgetIcon: { position: 'absolute', right: -12, bottom: -14, opacity: 0.12 },
   widgetSymbol: { width: 100 },
   monthColumn: { alignItems: 'center', justifyContent: 'flex-end', gap: 5 },
   monthBar: { width: '65%', maxWidth: 18, minHeight: 4, borderRadius: 5 },
   monthScale: { height: 76 },
   chart: { alignItems: 'flex-end', minHeight: 116 },
   action: {
      minHeight: 50,
      borderRadius: 16,
      paddingHorizontal: 10,
      justifyContent: 'center',
      alignItems: 'center',
   },
   chip: {
      maxWidth: '100%',
      minHeight: 36,
      paddingHorizontal: 21,
      borderRadius: 20,
      alignItems: 'center',
      justifyContent: 'center',
   },
   chipCompact: { paddingHorizontal: 12 },
});
