import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { Children, type ReactNode, useEffect, useRef, useState } from 'react';
import {
   ActivityIndicator,
   Linking,
   Platform,
   StyleSheet,
   Switch,
   TextInput,
   View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { keyName, sessionKey, writeCredential } from '@/src/credentials';
import {
   disconnectDrive,
   driveAvailable,
   driveErrorMessage,
   isDriveLinked,
   sync,
} from '@/src/drive';
import { type Display, gridColumns, layouts, mergeLibraries } from '@/src/model';
import { notify } from '@/src/notice';
import { useSession } from '@/src/session';
import { Sheet } from '@/src/sheets';
import { ViewingStats } from '@/src/stats';
import { saveAutoRatings, saveDisplay, saveTmdbSync } from '@/src/storage';
import { appearances, ink, layout as l, useColors } from '@/src/theme';
import { type TmdbProblem, tmdbProblem, verify } from '@/src/tmdb';
import { tmdbMessages } from '@/src/tmdb-feedback';
import { AutomaticRatings, TmdbApproval, useTmdbRating } from '@/src/tmdb-rating';
import { Button, Icon, type IconName, Page, Round, Segments, StatusIcon, T, Tap } from '@/src/ui';

const apiKeyLength = 32;
const readTokenPattern = /^eyJ[\w-]+\.eyJ[\w-]+\.[\w-]{43,}$/;
const profileShapes = StyleSheet.create({
   outline: { position: 'absolute', borderWidth: 1 },
   leftRing: { top: '15%', left: -110, width: 208, height: 208, borderRadius: 104 },
   leftInnerRing: {
      top: '15%',
      left: -86,
      marginTop: 24,
      width: 160,
      height: 160,
      borderRadius: 80,
   },
   upperTile: {
      ...l.circle,
      position: 'absolute',
      top: '15%',
      right: 36,
      borderRadius: l.action.borderRadius,
      transform: [{ rotate: '24deg' }],
   },
   middleDot: {
      position: 'absolute',
      top: '49%',
      right: '19%',
      width: 16,
      height: 16,
      borderRadius: 8,
   },
   lowerTile: {
      position: 'absolute',
      bottom: '12%',
      left: '14%',
      width: 68,
      height: 48,
      borderRadius: l.action.borderRadius,
      transform: [{ rotate: '-22deg' }],
   },
   lowerRing: { bottom: -68, right: -90, width: 240, height: 240, borderRadius: 120 },
   lowerInnerRing: { bottom: -44, right: -66, width: 192, height: 192, borderRadius: 96 },
});
const cinemaStyles = StyleSheet.create({
   artwork: { marginHorizontal: -l.pad.paddingHorizontal, overflow: 'hidden' },
   upper: { height: 172 },
   lower: { height: 74 },
   tile: {
      ...l.center,
      position: 'absolute',
      borderWidth: 1,
      boxShadow: `0 4px 12px ${ink.navy}18`,
   },
   rings: {
      position: 'absolute',
      width: 242,
      height: 242,
   },
   upperRings: { top: -75, right: -99 },
   lowerRings: { top: 9, left: -108 },
   ring: { position: 'absolute', borderWidth: 1 },
   filmstrip: {
      position: 'absolute',
      left: -20,
      right: -20,
      top: 86,
      height: 48,
      justifyContent: 'space-between',
      padding: 5,
      borderWidth: StyleSheet.hairlineWidth,
      transform: [{ rotate: '-15deg' }],
   },
   perforations: { flexDirection: 'row', justifyContent: 'space-around' },
   perforation: { width: 8, height: 5, borderRadius: 2 },
   symbol: { opacity: 0.7 },
});
const cinemaTiles = {
   upper: [
      { name: 'genre', left: '18%', top: 89, size: 49, tilt: '-15deg' },
      { name: 'film', left: '41%', top: 43, size: 74, tilt: '-9deg' },
      { name: 'series', left: '67%', top: 47, size: 58, tilt: '11deg' },
      { name: 'score', left: '23%', top: 23, size: 34, tilt: '12deg' },
      { name: 'timer', left: '7%', top: 43, size: 31, tilt: '-9deg' },
      { name: 'calendar', left: '88%', top: 20, size: 32, tilt: '14deg' },
      { name: 'heart', left: '86%', top: 105, size: 39, tilt: '12deg' },
   ],
   lower: [
      { name: 'shuffle', left: '12%', top: 20, size: 34, tilt: '-13deg' },
      { name: 'score', left: '25%', top: 35, size: 25, tilt: '11deg' },
      { name: 'bookmark', left: '88%', top: 10, size: 43, tilt: '16deg' },
   ],
} as const;
const filmPerforations = Array.from({ length: 16 }, (_, index) => index);

/**
 * Displays a decorative group of cinema symbols.
 * @param props Decoration options.
 * @param props.placement The edge of the welcome content to decorate.
 * @returns Frosted glass tiles and film motifs.
 */
function CinemaIcons({ placement }: { placement: keyof typeof cinemaTiles }) {
   const c = useColors();
   const upper = placement === 'upper';
   return (
      <View
         pointerEvents="none"
         aria-hidden
         importantForAccessibility="no-hide-descendants"
         style={[cinemaStyles.artwork, cinemaStyles[placement]]}
      >
         <View
            style={[
               l.center,
               cinemaStyles.rings,
               upper ? cinemaStyles.upperRings : cinemaStyles.lowerRings,
            ]}
         >
            {[116, 166, 218].map((diameter) => (
               <View
                  key={diameter}
                  style={[
                     cinemaStyles.ring,
                     {
                        width: diameter,
                        height: diameter,
                        borderRadius: diameter / 2,
                        borderColor: `${c.accent}21`,
                     },
                  ]}
               />
            ))}
         </View>
         {upper && (
            <View
               style={[
                  cinemaStyles.filmstrip,
                  { backgroundColor: `${c.accent}07`, borderColor: `${c.accent}12` },
               ]}
            >
               {(['top', 'bottom'] as const).map((edge) => (
                  <View key={edge} style={cinemaStyles.perforations}>
                     {filmPerforations.map((index) => (
                        <View
                           key={index}
                           style={[cinemaStyles.perforation, { backgroundColor: `${c.accent}2b` }]}
                        />
                     ))}
                  </View>
               ))}
            </View>
         )}
         {cinemaTiles[placement].map(({ name, left, top, size, tilt }) => (
            <LinearGradient
               key={name}
               colors={[`${c.surface}e6`, `${c.soft}aa`]}
               start={{ x: 0, y: 0 }}
               end={{ x: 1, y: 1 }}
               style={[
                  cinemaStyles.tile,
                  {
                     left,
                     top,
                     marginLeft: -size / 2,
                     width: size,
                     height: size,
                     borderColor: c.surface,
                     borderRadius: size / 3,
                     transform: [{ rotate: tilt }],
                  },
               ]}
            >
               <View style={cinemaStyles.symbol}>
                  <Icon name={name} color={c.accent} size={Math.round(size * 0.48)} />
               </View>
            </LinearGradient>
         ))}
      </View>
   );
}

/**
 * Shows a setting or an account feature.
 * @param props Row options.
 * @param props.name Optional leading icon.
 * @param props.label Item title.
 * @param props.note Optional status.
 * @param props.control Optional setting control.
 * @param props.action Optional navigation action.
 * @param props.inline Whether to align the title and status horizontally without a leading icon.
 * @returns A settings row.
 */
function Row({
   name,
   label,
   note,
   control,
   action,
   inline,
}: {
   name?: IconName;
   label: string;
   note?: string;
   control?: ReactNode;
   action?: () => void;
   inline?: boolean;
}) {
   const c = useColors();
   const content = (
      <View
         style={[
            l.row,
            inline
               ? { minHeight: l.choiceRow.minHeight, paddingVertical: l.feedback.gap }
               : { minHeight: name ? 68 : l.circle.height, paddingHorizontal: name ? 12 : 0 },
         ]}
      >
         {!inline && name && (
            <View
               style={[
                  l.center,
                  { width: 40, height: 40, backgroundColor: c.subtle, borderRadius: 14 },
               ]}
            >
               <Icon name={name} color={c.muted} />
            </View>
         )}
         <View style={[l.fill, inline ? l.row : { gap: 3 }]}>
            <T kind="label" style={inline && l.fill}>
               {label}
            </T>
            {note && (
               <T
                  kind="small"
                  color={c.muted}
                  style={inline && { maxWidth: '48%', textAlign: 'right' }}
               >
                  {note}
               </T>
            )}
         </View>
         {control}
         {action && <Icon name="more" color={c.muted} />}
      </View>
   );
   return action ? <Tap onPress={action}>{content}</Tap> : content;
}

/**
 * Groups related settings under a shared heading.
 * @param props Group content.
 * @param props.title Visible heading.
 * @param props.children Settings rows, including optional rows.
 * @returns A section containing a grouped list of settings.
 */
function SettingsGroup({ title, children }: { title: string; children: ReactNode }) {
   const c = useColors();
   return (
      <View style={l.feedback}>
         <T kind="section" accessibilityRole="header" aria-level={2}>
            {title}
         </T>
         <View>
            {Children.map(Children.toArray(children), (child, index) =>
               index === 0 ? (
                  child
               ) : (
                  <View
                     style={{
                        borderTopColor: c.line,
                        borderTopWidth: StyleSheet.hairlineWidth,
                     }}
                  >
                     {child}
                  </View>
               )
            )}
         </View>
      </View>
   );
}

/**
 * Shows viewing activity and access to settings. Takes no inputs.
 * @returns The profile page.
 */
export function Profile() {
   const s = useSession();
   const c = useColors();
   return (
      <Page
         title="Perfil"
         background={
            <>
               <View
                  style={[profileShapes.outline, profileShapes.leftRing, { borderColor: c.line }]}
               />
               <View
                  style={[
                     profileShapes.outline,
                     profileShapes.leftInnerRing,
                     { borderColor: c.soft },
                  ]}
               />
               <View style={[profileShapes.upperTile, { backgroundColor: c.soft }]} />
               <View style={[profileShapes.middleDot, { backgroundColor: c.subtle }]} />
               <View style={[profileShapes.lowerTile, { backgroundColor: c.subtle }]} />
               <View
                  style={[profileShapes.outline, profileShapes.lowerRing, { borderColor: c.line }]}
               />
               <View
                  style={[
                     profileShapes.outline,
                     profileShapes.lowerInnerRing,
                     { borderColor: c.soft },
                  ]}
               />
            </>
         }
         headerAction={
            <Round
               name="settings"
               label="Ajustes"
               appearance="plain"
               onPress={() => s.open({ name: 'Ajustes' })}
            />
         }
      >
         <ViewingStats library={s.library} />
      </Page>
   );
}

/**
 * Shows grouped appearance, data and sync options. Takes no inputs.
 * @returns The settings page.
 */
export function Settings() {
   const s = useSession();
   const [appearanceSheet, setAppearanceSheet] = useState<'theme' | 'layout'>();
   return (
      <Page title="Ajustes" back={s.back}>
         <View style={{ gap: l.pad.paddingHorizontal, paddingTop: l.group.gap }}>
            <SettingsGroup title="Apariencia">
               <Row
                  inline
                  label="Tema"
                  note={s.appearance}
                  action={() => setAppearanceSheet('theme')}
               />
               <Row
                  inline
                  label="Distribución de títulos"
                  note={s.display.mode}
                  action={() => setAppearanceSheet('layout')}
               />
            </SettingsGroup>
            <SettingsGroup title={s.connected ? 'Datos y sincronización' : 'Datos'}>
               <Row
                  inline
                  label="Importar y exportar datos"
                  note="Copias de respaldo"
                  action={() => s.open({ name: 'Copias' })}
               />
               {s.connected && (
                  <Row
                     inline
                     label="Catálogo de TMDB"
                     note={
                        s.tmdbSync === 'paused'
                           ? 'Sincronización pausada'
                           : s.tmdbSync === 'active'
                             ? 'Sincronización activa'
                             : 'Cuenta sin vincular'
                     }
                     action={() => s.open({ name: 'TMDB' })}
                  />
               )}
               {s.connected && driveAvailable && (
                  <Row
                     inline
                     label="Google Drive"
                     note={isDriveLinked() ? 'Vinculado' : 'Sin vincular'}
                     action={() => s.open({ name: 'Drive' })}
                  />
               )}
            </SettingsGroup>
         </View>
         {appearanceSheet === 'theme' && (
            <Sheet title="Tema" close={() => setAppearanceSheet(undefined)}>
               <Segments
                  options={appearances}
                  value={s.appearance}
                  onChange={(appearance) => {
                     s.setAppearance(appearance);
                     setAppearanceSheet(undefined);
                  }}
               />
            </Sheet>
         )}
         {appearanceSheet === 'layout' && (
            <DisplaySettings close={() => setAppearanceSheet(undefined)} />
         )}
      </Page>
   );
}

/**
 * Previews a title arrangement using placeholder covers and text.
 * @param props Preview options.
 * @param props.mode The title layout to illustrate.
 * @param props.selected Whether the layout is selected.
 * @returns A decorative miniature of the selected arrangement.
 */
function LayoutPreview({ mode, selected }: { mode: Display['mode']; selected: boolean }) {
   const c = useColors();
   const grid = mode === 'Cuadrícula';
   const card = mode === 'Fichas';
   const spacing = l.feedback.gap / 2;
   const items = Array.from({ length: grid ? gridColumns : card ? 1 : 2 }, (_, index) => index);
   return (
      <View
         aria-hidden
         importantForAccessibility="no-hide-descendants"
         style={[
            grid ? l.row : l.center,
            {
               width: '100%',
               minHeight: l.loadingPoster.height,
               borderRadius: l.action.borderRadius,
               gap: spacing,
               padding: l.feedback.gap,
               backgroundColor: selected ? c.soft : c.bg,
            },
         ]}
      >
         {items.map((index) => (
            <View
               key={index}
               style={[
                  grid ? l.fill : [l.row, { width: '100%' }],
                  card && { backgroundColor: c.surface, borderRadius: spacing, padding: spacing },
                  { gap: spacing },
               ]}
            >
               <View
                  style={[
                     l.posterTile,
                     {
                        width: grid ? '100%' : card ? '37%' : l.group.gap,
                        borderRadius: spacing,
                        backgroundColor: c.faint,
                        opacity: 0.55,
                     },
                  ]}
               />
               <View style={[!grid && l.fill, { gap: spacing, opacity: 0.4 }]}>
                  <View
                     style={{ height: spacing, borderRadius: spacing, backgroundColor: c.muted }}
                  />
                  <View
                     style={{
                        width: '68%',
                        height: spacing,
                        borderRadius: spacing,
                        backgroundColor: c.muted,
                     }}
                  />
               </View>
            </View>
         ))}
      </View>
   );
}

/**
 * Edits the layout shared by the title collections.
 * @param props Sheet controls.
 * @param props.close Dismisses the sheet without committing further changes.
 * @returns The layout preferences sheet.
 */
function DisplaySettings({ close }: { close: () => void }) {
   const s = useSession();
   const c = useColors();
   const [draft, setDraft] = useState(s.display.mode);
   const [saving, setSaving] = useState(false);
   /**
    * Persists and applies the draft. Takes no inputs.
    * @returns A promise for the local update.
    */
   async function save() {
      if (saving || draft === s.display.mode) return;
      setSaving(true);
      try {
         const display = { mode: draft };
         await saveDisplay(display);
         s.setDisplay(display);
         close();
      } catch {
         setSaving(false);
         notify('No se pudo guardar la vista', 'Vuelve a intentarlo.');
      }
   }
   return (
      <Sheet
         title="Distribución de títulos"
         close={() => {
            if (!saving) close();
         }}
      >
         <View style={l.group} pointerEvents={saving ? 'none' : 'auto'}>
            <T color={c.muted}>Se aplica a Inicio, Explorar y Biblioteca.</T>
            <View style={l.row}>
               {layouts.map((mode) => (
                  <Tap
                     key={mode}
                     label={mode}
                     selected={draft === mode}
                     disabled={saving}
                     style={[l.fill, l.center, l.feedback]}
                     onPress={() => setDraft(mode)}
                  >
                     <LayoutPreview mode={mode} selected={draft === mode} />
                     <T
                        kind="label"
                        color={draft === mode ? c.accent : c.muted}
                        style={{ textAlign: 'center' }}
                     >
                        {mode}
                     </T>
                  </Tap>
               ))}
            </View>
            <Button
               title={saving ? 'Guardando…' : 'Guardar cambios'}
               disabled={saving || draft === s.display.mode}
               onPress={save}
            />
         </View>
      </Sheet>
   );
}

/**
 * Displays a step in the initial TMDB setup.
 * @param props Setup page content.
 * @param props.title The heading for the current step.
 * @param props.description The purpose of the current step.
 * @param props.children The form or actions for the current step.
 * @returns The setup page with cinema motifs and TMDB attribution.
 */
function TmdbSetupPage({
   title,
   description,
   children,
}: {
   title: string;
   description: string;
   children: ReactNode;
}) {
   const c = useColors();
   const safe = useSafeAreaInsets();
   return (
      <Page contentStyle={{ flexGrow: 1, paddingBottom: safe.bottom + l.group.gap }}>
         <View
            style={{
               flexGrow: 1,
               justifyContent: 'center',
               gap: l.pad.paddingHorizontal,
               paddingVertical: l.pad.paddingHorizontal,
            }}
         >
            <CinemaIcons placement="upper" />
            <View style={l.feedback}>
               <T kind="display" accessibilityRole="header">
                  {title}
               </T>
               <T color={c.muted}>{description}</T>
            </View>
            <View style={l.feedback}>{children}</View>
            <CinemaIcons placement="lower" />
         </View>
         <View
            style={{
               borderTopWidth: StyleSheet.hairlineWidth,
               borderColor: c.line,
               paddingTop: l.group.gap,
            }}
         >
            <TmdbAttribution inline />
         </View>
      </Page>
   );
}

/**
 * Offers optional TMDB account access after catalog setup. Takes no inputs.
 * @returns The account choice and the pending authorization, if any.
 */
export function LinkAccount() {
   const { back } = useSession();
   const account = useTmdbRating();
   useEffect(() => {
      if (account.linked) back();
   }, [account.linked, back]);
   return (
      <TmdbSetupPage
         title={'Vincula tu\ncuenta de TMDB'}
         description="Sincroniza tus calificaciones y recibe recomendaciones según tus favoritas."
      >
         <Button
            title={account.busy ? 'Un momento…' : 'Vincular mi cuenta'}
            disabled={account.busy}
            onPress={() => account.submit()}
         />
         <Button title="Ahora no" variant="quiet" disabled={account.busy} onPress={back} />
         <TmdbApproval rating={account} />
      </TmdbSetupPage>
   );
}

/**
 * Displays TMDB attribution.
 * @param props Layout options.
 * @param props.inline Whether the logo sits beside the disclaimer.
 * @returns The TMDB logo and disclaimer.
 */
function TmdbAttribution({ inline = false }: { inline?: boolean }) {
   const c = useColors();
   return (
      <View style={inline ? l.row : l.feedback}>
         <Image
            source={require('@/assets/tmdb.svg')}
            accessibilityLabel="The Movie Database"
            contentFit="contain"
            style={{ width: 84, height: 12 }}
         />
         <T kind="small" color={c.muted} style={inline && l.fill}>
            Peliss utiliza la API de TMDB. TMDB no avala ni certifica esta aplicación.
         </T>
      </View>
   );
}

/**
 * Manages access to TMDB and checks the existing key on entry. Takes no inputs.
 * @returns The connection status and credential management screen.
 */
export function Connection() {
   const s = useSession();
   const { connected, credential } = s;
   const c = useColors();
   const account = useTmdbRating();
   const [key, setKey] = useState('');
   const [busy, setBusy] = useState(false);
   const [manage, setManage] = useState(false);
   const [formProblem, setFormProblem] = useState<TmdbProblem | 'storage'>();
   const [attempt, setAttempt] = useState(0);
   const [check, setCheck] = useState<{
      credential: string;
      attempt: number;
      problem?: TmdbProblem;
   }>();
   const change = useRef<{ credential: string; attempt: number } | null>(null);
   const value = key.trim();
   const token = value.startsWith('eyJ') || value.includes('.');
   const hexadecimal = /^[\da-f]*$/i.test(value);
   const complete = token
      ? readTokenPattern.test(value)
      : hexadecimal && value.length === apiKeyLength;
   const canSave = connected && !busy && complete;
   const firstRun = !credential;
   const current =
      check?.credential === credential && check.attempt === attempt ? check : undefined;
   const testing = connected && !current;
   const problem = connected ? current?.problem : 'offline';

   useEffect(() => {
      if (!credential || !connected) return;
      if (change.current?.credential === credential && change.current.attempt === attempt) {
         change.current = null;
         return;
      }
      let active = true;
      verify(credential).then(
         () => {
            if (active) setCheck({ credential, attempt });
         },
         (error: unknown) => {
            if (active) setCheck({ credential, attempt, problem: tmdbProblem(error, true) });
         }
      );
      return () => {
         active = false;
      };
   }, [attempt, connected, credential]);

   /**
    * Validates and stores the supplied replacement key. Takes no inputs.
    * @returns A promise for the requested change.
    */
   async function save() {
      if (!canSave) return;
      setBusy(true);
      setFormProblem(undefined);
      try {
         await verify(value);
         try {
            if (value !== credential) {
               await writeCredential(keyName, value);
               try {
                  await writeCredential(sessionKey, '');
               } catch (error) {
                  await writeCredential(keyName, credential);
                  throw error;
               }
               change.current = { credential: value, attempt };
               s.setCredential(value);
               if (firstRun) {
                  s.selectTab('Portada');
                  s.open({ name: 'Vincular' });
               }
            }
         } catch {
            setFormProblem('storage');
            return;
         }
         setCheck({ credential: value, attempt });
         setKey('');
         setManage(false);
      } catch (error) {
         setFormProblem(tmdbProblem(error, connected));
      } finally {
         setBusy(false);
      }
   }

   /**
    * Updates account sync or upload consent without removing the saved session.
    * @param enabled Whether to enable the selected setting.
    * @param ratings Whether to update automatic uploads only.
    * @returns A promise for the preference update.
    */
   async function toggleSync(enabled: boolean, ratings = false) {
      if (busy || account.busy) return;
      setBusy(true);
      try {
         if (ratings) {
            await saveAutoRatings(enabled);
            s.setAutoRatings(enabled);
         } else {
            await saveTmdbSync(enabled);
            s.setTmdbSync(enabled ? 'active' : 'paused');
         }
      } catch {
         notify('No se pudo cambiar la sincronización', 'Vuelve a intentarlo.');
      } finally {
         setBusy(false);
      }
   }

   /**
    * Removes the saved key and account link. Takes no inputs.
    * @returns A promise for disconnection.
    */
   async function disconnect() {
      if (busy || account.busy) return;
      setBusy(true);
      setFormProblem(undefined);
      try {
         await writeCredential(sessionKey, '');
         await writeCredential(keyName, '');
         s.setCredential('');
         s.back();
      } catch {
         setFormProblem('storage');
      } finally {
         setBusy(false);
      }
   }

   const keyForm = (
      <View style={l.feedback}>
         <View style={[l.between, l.wrap]}>
            <T kind="label">Clave o token de TMDB</T>
            {!!value && (
               <T kind="small" color={c.muted}>
                  {token ? `${value.length} caracteres` : `${value.length} / ${apiKeyLength}`}
               </T>
            )}
         </View>
         <TextInput
            accessibilityLabel="Clave o token de TMDB"
            placeholder={firstRun ? 'Pega tu clave o token' : 'Pega otra clave o token'}
            autoComplete="off"
            importantForAutofill="no"
            autoCorrect={false}
            autoCapitalize="none"
            returnKeyType="go"
            secureTextEntry
            value={key}
            onChangeText={(text) => {
               setKey(text);
               setFormProblem(undefined);
            }}
            editable={!busy}
            onSubmitEditing={save}
            placeholderTextColor={c.muted}
            style={[
               l.field,
               { color: c.text, backgroundColor: firstRun ? c.surface : c.bg },
               firstRun && { borderWidth: StyleSheet.hairlineWidth, borderColor: c.line },
            ]}
         />
         {!!value && !complete && (
            <T kind="small" color={c.muted} accessibilityLiveRegion="polite">
               {token
                  ? 'Copia el token de lectura completo, sin el prefijo Bearer.'
                  : !hexadecimal
                    ? 'La clave solo admite números del 0 al 9 y letras de la A a la F.'
                    : `La clave debe tener ${apiKeyLength} caracteres.`}
            </T>
         )}
         {formProblem && (
            <T accessibilityRole="alert" color={c.danger}>
               {formProblem === 'storage'
                  ? 'No se pudo actualizar el acceso a TMDB. Inténtalo de nuevo.'
                  : formProblem === 'key'
                    ? 'TMDB rechazó la clave o el token. Revisa tus datos.'
                    : tmdbMessages[formProblem].join('. ')}
            </T>
         )}
      </View>
   );

   if (firstRun) {
      return (
         <TmdbSetupPage
            title={'Bienvenido\na Peliss'}
            description="Lleva un registro de tus películas y series."
         >
            {keyForm}
            <Button
               title={busy ? 'Comprobando…' : 'Conectar TMDB'}
               disabled={!canSave}
               onPress={save}
            />
            <Button
               variant="quiet"
               icon="arrow"
               title="Obtener una clave"
               onPress={() =>
                  Linking.openURL('https://www.themoviedb.org/settings/api').catch(() =>
                     notify('No pudimos abrir TMDB. Inténtalo más tarde.')
                  )
               }
            />
         </TmdbSetupPage>
      );
   }

   return (
      <Page title="TMDB" back={s.back}>
         <View
            style={[l.center, { paddingVertical: 36, gap: 14 }]}
            accessibilityLiveRegion="polite"
         >
            {testing ? (
               <View style={l.statusIcon}>
                  <ActivityIndicator color={c.muted} size="small" />
               </View>
            ) : (
               <StatusIcon
                  name={
                     problem
                        ? problem === 'offline' || problem === 'network'
                           ? 'offline'
                           : 'close'
                        : 'check'
                  }
                  prominent
               />
            )}
            <T kind="section" style={{ textAlign: 'center' }}>
               {testing
                  ? 'Comprobando conexión…'
                  : problem
                    ? tmdbMessages[problem][0]
                    : 'Catálogo de TMDB disponible'}
            </T>
            {problem && (
               <T color={c.muted} style={{ textAlign: 'center' }}>
                  {tmdbMessages[problem][1]}
               </T>
            )}
            {problem && problem !== 'offline' && problem !== 'key' && (
               <Button
                  title="Reintentar"
                  variant="soft"
                  onPress={() => setAttempt((value) => value + 1)}
               />
            )}
         </View>
         <View style={{ paddingTop: 8, borderTopWidth: 1, borderColor: c.line }}>
            {s.tmdbSync !== 'unlinked' && (
               <Row
                  label="Sincronizar con TMDB"
                  note="Usa tus favoritas y calificaciones para personalizar las recomendaciones."
                  control={
                     <Switch
                        accessibilityLabel="Sincronizar con TMDB"
                        value={s.tmdbSync === 'active'}
                        disabled={busy || account.busy}
                        trackColor={{ false: c.faint, true: c.accent }}
                        thumbColor={c.surface}
                        {...(Platform.OS === 'web' && { activeThumbColor: c.surface })}
                        onValueChange={(enabled) => toggleSync(enabled)}
                     />
                  }
               />
            )}
            {s.tmdbSync === 'active' && (
               <View style={{ paddingVertical: l.row.gap }}>
                  <AutomaticRatings
                     enabled={s.autoRatings}
                     busy={busy || account.busy}
                     change={(enabled) => toggleSync(enabled, true)}
                  />
               </View>
            )}
            {!testing &&
               !problem &&
               s.tmdbSync !== 'paused' &&
               (account.problem ? (
                  <Row
                     label="No pudimos comprobar tu cuenta"
                     note="Reintentar"
                     action={account.retry}
                  />
               ) : account.needsLink ? (
                  <Row
                     label={
                        account.busy
                           ? 'Vinculando cuenta…'
                           : account.expired
                             ? 'Volver a vincular mi cuenta'
                             : 'Vincular mi cuenta'
                     }
                     action={busy || account.busy ? undefined : () => account.submit()}
                  />
               ) : null)}
            <Row
               label="Gestionar clave"
               action={busy || account.busy ? undefined : () => setManage(true)}
            />
         </View>
         <View
            style={{
               marginTop: 28,
               paddingTop: 18,
               borderTopWidth: 1,
               borderColor: c.line,
            }}
         >
            <TmdbAttribution />
         </View>
         {manage && (
            <Sheet
               title="Gestionar clave"
               close={() => {
                  if (busy) return;
                  setKey('');
                  setFormProblem(undefined);
                  setManage(false);
               }}
            >
               <View style={{ gap: 10 }}>
                  {keyForm}
                  <Button
                     title={busy ? 'Un momento…' : 'Probar y guardar'}
                     disabled={!canSave}
                     onPress={save}
                  />
                  <Button
                     title="Desconectar TMDB"
                     variant="quiet"
                     danger
                     disabled={busy || account.busy}
                     onPress={disconnect}
                  />
               </View>
            </Sheet>
         )}
         <TmdbApproval rating={account} />
      </Page>
   );
}

/**
 * Links Google Drive and synchronizes the library. Takes no inputs.
 * @returns The linked account and sync controls.
 */
export function Drive() {
   const s = useSession();
   const c = useColors();
   const [linked, setLinked] = useState(isDriveLinked);
   const [busy, setBusy] = useState(false);
   /**
    * Updates the linked account and its journal.
    * @param disconnect Whether to unlink instead of syncing.
    * @returns A promise for the account operation.
    */
   async function manage(disconnect = false) {
      if (busy) return;
      setBusy(true);
      try {
         if (disconnect) {
            await disconnectDrive();
            setLinked(false);
            return;
         }
         const library = await sync(s.library);
         if (library) {
            await s.commit((current) => mergeLibraries(current, library));
            setLinked(true);
            notify('Biblioteca sincronizada');
         }
      } catch (error) {
         notify(
            disconnect
               ? 'No pudimos desvincular tu cuenta'
               : 'No pudimos sincronizar con Google Drive',
            driveErrorMessage(error)
         );
      } finally {
         setBusy(false);
      }
   }
   return (
      <Page
         title="Google Drive"
         back={s.back}
         footer={
            <Button
               title={busy ? 'Un momento…' : linked ? 'Sincronizar ahora' : 'Vincular Google Drive'}
               disabled={busy}
               onPress={() => manage()}
            />
         }
      >
         <View style={[l.panel, { backgroundColor: c.soft, marginVertical: 34, gap: 16 }]}>
            <View style={l.row}>
               <Icon name="drive" color={c.accent} />
               <T kind="small" color={c.accent}>
                  Estado de la cuenta
               </T>
            </View>
            <T kind="sheet">{linked ? 'Vinculada' : 'Sin vincular'}</T>
         </View>
         <T kind="section" style={{ marginBottom: 16 }}>
            Datos que se sincronizan
         </T>
         <Row name="bookmark" label="Listas y favoritas" />
         <Row name="home" label="Fechas, notas y reseñas" />
         <Row name="library" label="Categorías personales" />
         {linked && (
            <Button
               variant="quiet"
               title="Desvincular cuenta"
               disabled={busy}
               onPress={() => manage(true)}
            />
         )}
      </Page>
   );
}
