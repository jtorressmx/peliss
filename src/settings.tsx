import { refresh } from '@react-native-community/netinfo';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { Children, type ReactNode, useMemo, useState } from 'react';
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

import appConfig from '@/app.json';
import TmdbLogo from '@/assets/tmdb.svg';
import { summarize } from '@/src/activity';
import { keyName, sessionKey, writeCredential } from '@/src/credentials';
import { Poster } from '@/src/films';
import { useTabContentStyle } from '@/src/navigation';
import { notify } from '@/src/notice';
import { useSession } from '@/src/session';
import { Sheet } from '@/src/sheets';
import { ViewingStats } from '@/src/stats';
import { type Account, saveAutoRatings, saveTmdbSync, scoped } from '@/src/storage';
import { configured } from '@/src/supabase';
import { useCloud } from '@/src/sync';
import { appearances, avatarArtworkBlur, ink, layout as l, shade, useColors } from '@/src/theme';
import { type TmdbProblem, tmdbProblem, verify } from '@/src/tmdb';
import { catalogRequirement, tmdbMessages } from '@/src/tmdb-feedback';
import {
   AutomaticRatings,
   TmdbApproval,
   TmdbLibraryTransfer,
   useTmdbRating,
} from '@/src/tmdb-rating';
import { Button, FilmEdge, Icon, Page, Round, Segments, StatusIcon, T, Tap } from '@/src/ui';

const apiKeyLength = 32;
const readTokenPattern = /^eyJ[\w-]+\.eyJ[\w-]+\.[\w-]{43,}$/;
const welcome = StyleSheet.create({
   body: {
      flexGrow: 1,
      justifyContent: 'center',
      gap: l.pad.paddingHorizontal,
      paddingVertical: l.pad.paddingHorizontal,
   },
   artwork: {
      marginHorizontal: -l.pad.paddingHorizontal,
      aspectRatio: 2.2,
      justifyContent: 'center',
   },
   strip: {
      marginHorizontal: -l.group.gap,
      height: '68%',
      paddingVertical: l.feedback.gap,
      justifyContent: 'space-between',
      transform: [{ rotate: '-5deg' }],
      backgroundColor: ink.cobalt,
   },
   brand: { paddingLeft: '11%', width: '56%' },
   mascot: {
      position: 'absolute',
      width: '43%',
      aspectRatio: 1,
      right: '5%',
      transform: [{ rotate: '9deg' }],
   },
});

/**
 * Shows a setting or an account feature.
 * @param props Row options.
 * @param props.label Item title.
 * @param props.note Optional status.
 * @param props.control Optional setting control.
 * @param props.action Optional navigation action.
 * @param props.inline Whether to align the title and status horizontally.
 * @returns A settings row.
 */
export function SettingsRow({
   label,
   note,
   control,
   action,
   inline,
}: {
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
               : { minHeight: l.circle.height },
         ]}
      >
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
 * @param props.plain Whether the child provides its own surface.
 * @returns A section containing a grouped list of settings.
 */
export function SettingsGroup({
   title,
   children,
   plain,
}: {
   title: string;
   children: ReactNode;
   plain?: boolean;
}) {
   const c = useColors();
   return (
      <View style={l.feedback}>
         <T kind="section" accessibilityRole="header" aria-level={2}>
            {title}
         </T>
         <View style={!plain && [l.settingsGroup, { backgroundColor: c.surface }]}>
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
 * Displays the connected account's username and photo.
 * @param props Identity options.
 * @param props.account Signed-in Peliss account and email fallback.
 * @param props.onOpen Opens account settings from the profile widget, when supplied.
 * @returns The account identity with initials when the photo is unavailable.
 */
export function AccountIdentity({ account, onOpen }: { account: Account; onOpen?: () => void }) {
   const c = useColors();
   const { profile, profileLoading } = useCloud();
   const { library, data } = useSession();
   const [failed, setFailed] = useState<string>();
   const [displayed, setDisplayed] = useState<string>();
   const photoUrl = profile?.photoUrl;
   const photoKey =
      photoUrl &&
      `${profile?.photoVersion ?? ''}:${photoUrl.startsWith('data:') ? 'cached' : photoUrl}`;
   const showPhoto = !!photoKey && photoKey !== failed;
   const loadingPhoto = showPhoto ? displayed !== photoKey : profileLoading;
   const favorite = useMemo(() => {
      if (showPhoto || loadingPhoto) return undefined;
      const { banners } = summarize(library, data, new Map());
      return banners.find(({ favorite, movie }) => favorite && movie.media !== 'tv')?.movie;
   }, [data, library, showPhoto, loadingPhoto]);
   const favoriteArtwork = favorite?.backdrop ? { ...favorite, poster: undefined } : undefined;
   const username = profile?.username?.replace(/^@+/, '');
   const handle = username ? `@${username}` : undefined;
   const initials = (username || account.email.split('@')[0])
      .match(/[\p{L}\p{N}]+/gu)
      ?.slice(0, 2)
      .map((word) => Array.from(word)[0])
      .join('')
      .toLocaleUpperCase('es-MX');
   const identity = (
      <>
         <View
            style={[
               onOpen ? l.profileAvatar : l.creditPhoto,
               l.center,
               { backgroundColor: ink.navy },
            ]}
            aria-hidden
         >
            {showPhoto ? (
               <Image
                  key={photoKey}
                  style={StyleSheet.absoluteFill}
                  source={photoUrl}
                  contentFit="cover"
                  cachePolicy="none"
                  onLoad={() => setDisplayed(photoKey)}
                  onError={() => setFailed(photoKey)}
               />
            ) : !loadingPhoto ? (
               <>
                  {favoriteArtwork && (
                     <Poster
                        movie={favoriteArtwork}
                        hero
                        priority={false}
                        blurRadius={avatarArtworkBlur}
                        fallback={
                           <LinearGradient colors={shade.story} style={StyleSheet.absoluteFill} />
                        }
                     />
                  )}
                  <LinearGradient
                     colors={favoriteArtwork ? shade.avatarArtwork : shade.story}
                     start={{ x: 0, y: 0 }}
                     end={{ x: 1, y: 1 }}
                     style={[StyleSheet.absoluteFill, l.center]}
                  >
                     <T kind={onOpen ? 'section' : 'label'} color={ink.white} numberOfLines={1}>
                        {initials || 'P'}
                     </T>
                  </LinearGradient>
               </>
            ) : null}
            {loadingPhoto && <ActivityIndicator size="small" color={ink.white} />}
         </View>
         <View style={[l.fill, l.coverTitle]}>
            <T kind={onOpen ? 'section' : 'label'} numberOfLines={2}>
               {handle ?? (onOpen ? 'Cuenta de Peliss' : account.email)}
            </T>
            {handle && !onOpen && (
               <T kind="small" color={c.muted} numberOfLines={1}>
                  {account.email}
               </T>
            )}
         </View>
      </>
   );
   return onOpen ? (
      <Tap
         label={handle ? `${handle}, abrir cuenta de Peliss` : 'Abrir cuenta de Peliss'}
         style={[l.row, l.profileIdentity]}
         onPress={onOpen}
      >
         {identity}
         <Icon name="more" color={c.muted} />
      </Tap>
   ) : (
      <View style={l.row}>{identity}</View>
   );
}

/**
 * Shows viewing activity and access to settings. Takes no inputs.
 * @returns The profile page.
 */
export function Profile() {
   const s = useSession();
   const cloud = useCloud();
   const contentStyle = useTabContentStyle();
   return (
      <Page
         title="Perfil"
         contentStyle={[l.profileContent, contentStyle]}
         headerAction={
            <Round name="settings" label="Ajustes" onPress={() => s.open({ name: 'Ajustes' })} />
         }
      >
         {s.account && (
            <View style={l.profileAccountAlert}>
               <AccountIdentity account={s.account} onOpen={() => s.open({ name: 'Cuenta' })} />
            </View>
         )}
         {s.account && (!!cloud.conflicts.length || !!cloud.problem) && (
            <View style={l.profileAccountAlert}>
               <SettingsRow
                  label={cloud.conflicts.length ? 'Revisar cambios en conflicto' : cloud.status}
                  note="Cuenta de Peliss"
                  action={() => s.open({ name: 'Cuenta' })}
               />
            </View>
         )}
         <ViewingStats library={s.library} />
      </Page>
   );
}

/**
 * Shows appearance, data, synchronization and project information. Takes no inputs.
 * @returns The settings page.
 */
export function Settings() {
   const cloud = useCloud();
   const s = useSession();
   return (
      <Page title="Ajustes" back={s.back}>
         <View style={l.settingsContent}>
            <SettingsGroup title="Tema" plain>
               <Segments options={appearances} value={s.appearance} onChange={s.setAppearance} />
            </SettingsGroup>
            <SettingsGroup title="Datos y sincronización">
               <SettingsRow
                  label="Cuenta de Peliss"
                  note={s.account ? cloud.status : configured ? 'Iniciar sesión' : undefined}
                  inline
                  action={() => s.open({ name: 'Cuenta' })}
               />
               <SettingsRow
                  inline
                  label="Importar y exportar datos"
                  note="Copias de respaldo"
                  action={() => s.open({ name: 'Copias' })}
               />
               <SettingsRow
                  inline
                  label="Catálogo de TMDB"
                  note={
                     !s.credential
                        ? 'Sin conectar'
                        : !s.connected
                          ? 'Sin conexión'
                          : s.tmdbSync === 'paused'
                            ? 'Sincronización pausada'
                            : s.tmdbSync === 'active'
                              ? 'Sincronización activa'
                              : 'Cuenta sin vincular'
                  }
                  action={() => s.open({ name: 'TMDB' })}
               />
            </SettingsGroup>
            <SettingsGroup title="Información">
               <SettingsRow
                  label="Acerca de Peliss"
                  inline
                  action={() => s.open({ name: 'Acerca de' })}
               />
            </SettingsGroup>
         </View>
      </Page>
   );
}

/**
 * Presents the project description and published credits. Takes no inputs.
 * @returns The Peliss information page.
 */
export function AboutPeliss() {
   const { back } = useSession();
   const c = useColors();
   return (
      <Page title="Acerca de Peliss" back={back}>
         <View style={l.settingsContent}>
            <PelissStrip />
            <T color={c.muted}>
               Tu diario de películas y series. Registra lo que ves, guarda tus favoritas y lleva
               una lista de lo que quieres ver.
            </T>
            <SettingsGroup title="Proyecto">
               <SettingsRow inline label="Creado por" note="jtorressmx" />
               <SettingsRow inline label="Versión" note={appConfig.expo.version} />
               <SettingsRow inline label="Licencia" note="MIT" />
               <SettingsRow
                  inline
                  label="Ver proyecto en GitHub"
                  action={() => {
                     void Linking.openURL('https://github.com/jtorressmx/peliss').catch(() =>
                        notify('No pudimos abrir GitHub. Inténtalo más tarde.')
                     );
                  }}
               />
            </SettingsGroup>
            <TmdbAttribution />
         </View>
      </Page>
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
      <Page
         contentStyle={{
            flexGrow: 1,
            backgroundColor: c.openingBackground,
            paddingBottom: safe.bottom + l.group.gap,
         }}
      >
         <View style={welcome.body}>
            <PelissStrip />
            <View style={l.feedback}>
               <T kind="page" color={c.openingText} accessibilityRole="header">
                  {title}
               </T>
               <T color={c.muted} accessibilityLiveRegion="polite">
                  {description}
               </T>
            </View>
            <View style={l.feedback}>{children}</View>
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
 * Displays the Peliss wordmark and mascot. Takes no inputs.
 * @returns The illustrated film strip.
 */
function PelissStrip() {
   const c = useColors();
   return (
      <View style={welcome.artwork} aria-hidden>
         <View style={welcome.strip}>
            <FilmEdge color={c.openingBackground} />
            <T
               kind="huge"
               color={ink.white}
               style={welcome.brand}
               numberOfLines={1}
               adjustsFontSizeToFit
               allowFontScaling={false}
            >
               Peliss
            </T>
            <FilmEdge color={c.openingBackground} />
         </View>
         <Image source={require('@/assets/mark.png')} style={welcome.mascot} contentFit="contain" />
      </View>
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
         <TmdbLogo accessibilityLabel="The Movie Database" width={84} height={12} />
         <T kind="small" color={c.muted} style={inline && l.fill}>
            Peliss utiliza la API de TMDB. TMDB no avala ni certifica esta aplicación.
         </T>
      </View>
   );
}

/**
 * Sets up or manages the TMDB catalog credential.
 * @param props Setup options.
 * @param props.setup Connection state when access to the app is blocked.
 * @param props.setup.problem Reason the catalog cannot be reached, when available.
 * @param props.setup.retry Starts a new check of the saved credential.
 * @returns The connection status and credential management screen.
 */
export function Connection({ setup }: { setup?: { problem?: TmdbProblem; retry: () => void } }) {
   const s = useSession();
   const { connected, credential } = s;
   const c = useColors();
   const account = useTmdbRating(setup ? null : undefined);
   const [key, setKey] = useState('');
   const [busy, setBusy] = useState(false);
   const [transferring, setTransferring] = useState(false);
   const [showLibrarySync, setShowLibrarySync] = useState(false);
   const [manage, setManage] = useState(false);
   const [formProblem, setFormProblem] = useState<TmdbProblem | 'storage'>();
   const value = key.trim();
   const token = value.startsWith('eyJ') || value.includes('.');
   const hexadecimal = /^[\da-f]*$/i.test(value);
   const complete = token
      ? readTokenPattern.test(value)
      : hexadecimal && value.length === apiKeyLength;
   const canSave = connected && !busy && complete;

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
                  await writeCredential(scoped(sessionKey, s.account), '');
               } catch (error) {
                  await writeCredential(keyName, credential);
                  throw error;
               }
            }
         } catch {
            setFormProblem('storage');
            return;
         }
         s.setCredential(value);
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
            await saveAutoRatings(s.account, enabled);
            s.setAutoRatings(enabled);
         } else {
            await saveTmdbSync(s.account, enabled);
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
         await writeCredential(scoped(sessionKey, s.account), '');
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
            placeholder={setup ? 'Pega tu clave o token' : 'Pega otra clave o token'}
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
               { color: c.text, backgroundColor: setup ? c.surface : c.bg },
               setup && { borderWidth: StyleSheet.hairlineWidth, borderColor: c.line },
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

   if (setup) {
      const offline = !connected;
      const retry = !!credential && !!setup.problem && setup.problem !== 'key';
      const [title, description] = offline
         ? ['Sin conexión', 'Conéctate a internet para abrir el catálogo de Peliss.']
         : setup.problem
           ? tmdbMessages[setup.problem]
           : [
                'Conecta TMDB',
                'Usa tu clave o token de TMDB para explorar películas y series en Peliss.',
             ];

      /**
       * Checks connectivity again while the device is offline. Takes no inputs.
       * @returns A promise that settles after refreshing the connection status.
       */
      async function reconnect() {
         if (busy) return;
         setBusy(true);
         try {
            const state = await refresh();
            if (state.isConnected === false || state.isInternetReachable === false) {
               notify('Sigues sin conexión', 'Revisa tu wifi o tus datos móviles.');
            }
         } catch {
            notify('No se pudo comprobar la conexión', 'Vuelve a intentarlo.');
         } finally {
            setBusy(false);
         }
      }

      return (
         <TmdbSetupPage title={title} description={description}>
            {offline ? (
               <Button
                  rounded
                  title={busy ? 'Comprobando…' : 'Reintentar conexión'}
                  onPress={reconnect}
                  disabled={busy}
               />
            ) : (
               <>
                  {retry && (
                     <Button
                        title="Reintentar conexión"
                        variant="soft"
                        onPress={setup.retry}
                        disabled={busy}
                     />
                  )}
                  {keyForm}
                  <Button
                     rounded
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
               </>
            )}
         </TmdbSetupPage>
      );
   }

   return (
      <Page title="TMDB" back={s.back}>
         <View style={[l.center, { paddingVertical: 36, gap: 14 }]}>
            <StatusIcon name="check" prominent />
            <View style={l.feedback}>
               <T kind="section" style={l.centerText}>
                  Catálogo de TMDB disponible
               </T>
               <T color={c.muted} style={l.centerText}>
                  {catalogRequirement}
               </T>
            </View>
         </View>
         <View style={{ paddingTop: 8, borderTopWidth: 1, borderColor: c.line }}>
            {s.tmdbSync !== 'unlinked' && (
               <SettingsRow
                  label="Sincronizar con TMDB"
                  note="Usa tus favoritas y calificaciones para personalizar las recomendaciones."
                  control={
                     <Switch
                        accessibilityLabel="Sincronizar con TMDB"
                        value={s.tmdbSync === 'active'}
                        disabled={busy || account.busy || transferring}
                        trackColor={{ false: c.faint, true: c.accent }}
                        thumbColor={c.surface}
                        {...(Platform.OS === 'web' && { activeThumbColor: c.surface })}
                        onValueChange={(enabled) => toggleSync(enabled)}
                     />
                  }
               />
            )}
            {s.tmdbSync === 'active' && (
               <View style={{ paddingVertical: l.group.gap }}>
                  <AutomaticRatings
                     enabled={s.autoRatings}
                     busy={busy || account.busy || transferring}
                     change={(enabled) => toggleSync(enabled, true)}
                  />
               </View>
            )}
            {s.tmdbSync !== 'paused' &&
               (account.problem ? (
                  <SettingsRow
                     label="No pudimos comprobar tu cuenta"
                     note="Reintentar"
                     action={account.retry}
                  />
               ) : account.needsLink ? (
                  <SettingsRow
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
            {account.linked && (
               <SettingsRow
                  label="Sincronizar biblioteca"
                  action={busy || account.busy ? undefined : () => setShowLibrarySync(true)}
               />
            )}
            <SettingsRow
               label="Gestionar clave"
               action={busy || account.busy || transferring ? undefined : () => setManage(true)}
            />
         </View>
         {account.linked && showLibrarySync && (
            <Sheet
               title="Sincronizar biblioteca"
               close={() => {
                  if (!transferring) setShowLibrarySync(false);
               }}
            >
               <TmdbLibraryTransfer
                  disabled={busy || account.busy}
                  onTransferState={setTransferring}
                  onExpired={() => {
                     setShowLibrarySync(false);
                     account.retry();
                     notify('Vuelve a vincular tu cuenta de TMDB.');
                  }}
               />
            </Sheet>
         )}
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
