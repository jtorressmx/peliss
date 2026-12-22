import { type ComponentRef, useCallback, useRef, useState } from 'react';
import { Keyboard, StyleSheet, TextInput, View } from 'react-native';

import { hasData, importData } from '@/src/backup-data';
import type { Resolution } from '@/src/journal';
import { useSession } from '@/src/session';
import { SettingsGroup, SettingsRow } from '@/src/settings';
import { Sheet } from '@/src/sheets';
import { type Account, loadReplica } from '@/src/storage';
import { AccessDenied, configured, InvalidLogin } from '@/src/supabase';
import { useCloud } from '@/src/sync';
import { layout as l, useColors } from '@/src/theme';
import { Button, Notice, type NoticeMessage, Page, Segments, T } from '@/src/ui';

const conflictChoices = ['Este dispositivo', 'Mi cuenta'] as const;

/**
 * Signs in with an existing Peliss account. Takes no inputs.
 * @returns The login form and inline recovery feedback.
 */
function AccountLogin() {
   const { connected } = useSession();
   const cloud = useCloud();
   const c = useColors();
   const passwordInput = useRef<ComponentRef<typeof TextInput>>(null);
   const [email, setEmail] = useState('');
   const [password, setPassword] = useState('');
   const [error, setError] = useState('');
   const canLogin = connected && configured && !cloud.busy && !!email.trim() && !!password;
   const field = [
      l.field,
      {
         color: c.text,
         backgroundColor: c.surface,
         borderWidth: StyleSheet.hairlineWidth,
         borderColor: c.line,
      },
   ];

   /**
    * Submits the assigned credentials and reports recoverable failures.
    * @returns Completion of the sign-in attempt.
    */
   async function signIn() {
      if (!canLogin) return;
      Keyboard.dismiss();
      setError('');
      try {
         await cloud.switchAccount({ email: email.trim(), password });
      } catch (problem) {
         if (problem instanceof InvalidLogin) {
            setPassword('');
            setError('Revisa tu correo y contraseña.');
         } else if (problem instanceof AccessDenied) {
            setPassword('');
            setError('Solicita acceso a Peliss al administrador de tu cuenta.');
         } else {
            setError('No se pudo iniciar sesión. Vuelve a intentarlo.');
         }
      }
   }

   if (!configured || !connected)
      return (
         <T color={c.muted}>
            {configured
               ? 'Conéctate a internet para iniciar sesión.'
               : 'El inicio de sesión todavía no está disponible. Puedes usar tu biblioteca local.'}
         </T>
      );

   return (
      <View style={l.group}>
         <T color={c.muted}>Sincroniza tu biblioteca entre dispositivos.</T>
         <View style={l.feedback}>
            <T kind="label">Correo electrónico</T>
            <TextInput
               accessibilityLabel="Correo electrónico"
               value={email}
               onChangeText={(value) => {
                  setEmail(value);
                  setError('');
               }}
               editable={!cloud.busy}
               autoCapitalize="none"
               autoCorrect={false}
               keyboardType="email-address"
               autoComplete="email"
               returnKeyType="next"
               onSubmitEditing={() => passwordInput.current?.focus()}
               style={field}
            />
         </View>
         <View style={l.feedback}>
            <T kind="label">Contraseña</T>
            <TextInput
               ref={passwordInput}
               accessibilityLabel="Contraseña"
               value={password}
               onChangeText={(value) => {
                  setPassword(value);
                  setError('');
               }}
               editable={!cloud.busy}
               autoCapitalize="none"
               autoCorrect={false}
               secureTextEntry
               autoComplete="current-password"
               returnKeyType="go"
               onSubmitEditing={signIn}
               style={field}
            />
            {!!error && (
               <T kind="small" accessibilityRole="alert" color={c.danger}>
                  {error}
               </T>
            )}
         </View>
         <Button
            title={cloud.busy ? 'Iniciando sesión…' : 'Iniciar sesión'}
            disabled={!canLogin}
            onPress={signIn}
         />
         <T kind="small" color={c.muted}>
            Si necesitas una cuenta, solicita acceso al administrador.
         </T>
      </View>
   );
}

/**
 * Offers a choice for records edited on multiple devices.
 * @param props Dialog options.
 * @param props.close Dismisses the dialog without resolving changes.
 * @returns A conflict preview and confirmation action.
 */
function ConflictSheet({ close }: { close: () => void }) {
   const { library, savedCollections, connected } = useSession();
   const cloud = useCloud();
   const c = useColors();
   const [choice, setChoice] = useState<(typeof conflictChoices)[number]>('Este dispositivo');
   const decision: Resolution = choice === 'Este dispositivo' ? 'local' : 'remote';

   /**
    * Describes a record affected by a sync conflict.
    * @param key Record identity from reconciliation.
    * @returns A readable title or setting label.
    */
   function describe(key: string) {
      if (key === 'movieTier') return 'Orden de películas favoritas';
      if (key === 'seriesTier') return 'Orden de series favoritas';
      if (key.startsWith('title:')) return library[key.slice(6)]?.movie.title ?? 'Título eliminado';
      const id = Number(key.split(':')[1]);
      const name = savedCollections.find((group) => group.id === id)?.name ?? 'Colección';
      return key.startsWith('pick:') ? 'Favorita de ' + name : name;
   }

   return (
      <Sheet
         title="Cambios en conflicto"
         close={close}
         footer={
            <Button
               rounded
               title={cloud.busy ? 'Guardando…' : 'Conservar estos cambios'}
               disabled={!connected || !configured || cloud.busy}
               onPress={() => cloud.sync(decision)}
            />
         }
      >
         <View style={l.group}>
            <T color={c.muted}>
               Elige qué versión conservar de los registros modificados en ambos dispositivos.
            </T>
            <View style={l.feedback}>
               {cloud.conflicts.slice(0, 5).map((key) => (
                  <T key={key} kind="label">
                     {describe(key)}
                  </T>
               ))}
               {cloud.conflicts.length > 5 && (
                  <T kind="small" color={c.muted}>
                     Y {cloud.conflicts.length - 5} más
                  </T>
               )}
            </View>
            <Segments options={conflictChoices} value={choice} onChange={setChoice} />
            {!connected && (
               <T kind="small" color={c.muted}>
                  Conéctate a internet para aplicar tu elección.
               </T>
            )}
            {!!cloud.problem && (
               <T kind="small" color={c.danger} accessibilityRole="alert">
                  {cloud.problem}
               </T>
            )}
         </View>
      </Sheet>
   );
}

/**
 * Opens conflict resolution while a comparison is available.
 * @param props Action options.
 * @param props.disabled Whether another operation prevents resolution.
 * @returns A review button and its dialog.
 */
function ReviewConflicts({ disabled }: { disabled: boolean }) {
   const { busy } = useCloud();
   const [open, setOpen] = useState(false);
   return (
      <>
         <Button
            rounded
            title="Revisar cambios"
            disabled={disabled}
            onPress={() => setOpen(true)}
         />
         {open && (
            <ConflictSheet
               close={() => {
                  if (!busy) setOpen(false);
               }}
            />
         )}
      </>
   );
}

/**
 * Manages synchronization and the local library for a signed-in account.
 * @param props Account settings.
 * @param props.account Active account identity.
 * @returns Grouped synchronization and library actions.
 */
function AccountSettings({ account }: { account: Account }) {
   const s = useSession();
   const cloud = useCloud();
   const c = useColors();
   const [confirmSignOut, setConfirmSignOut] = useState(false);
   const [adding, setAdding] = useState(false);
   const [added, setAdded] = useState(false);
   const [notice, setNotice] = useState<NoticeMessage>();
   const [exitError, setExitError] = useState(false);
   const busy = cloud.busy || adding;
   const hasConflicts = cloud.conflicts.length > 0;
   const dismissNotice = useCallback(() => setNotice(undefined), []);

   /**
    * Adds the device library to the active account and shows the result.
    * @returns Completion of the local import.
    */
   async function addGuest() {
      if (busy || added) return;
      setAdding(true);
      dismissNotice();
      try {
         const { data } = await loadReplica(null);
         if (hasData(data)) {
            await s.edit((current) => importData(current, data, false, false));
            setAdded(true);
            setNotice({ text: 'Se añadió la biblioteca de este dispositivo.' });
         } else setNotice({ text: 'La biblioteca sin sesión está vacía.' });
      } catch {
         setNotice({ text: 'No se pudo añadir la biblioteca. Vuelve a intentarlo.', error: true });
      } finally {
         setAdding(false);
      }
   }

   /**
    * Ends the current session and keeps a retry available if it fails.
    * @returns Completion of the sign-out attempt.
    */
   async function signOut() {
      if (busy) return;
      setExitError(false);
      try {
         await cloud.switchAccount();
      } catch {
         setExitError(true);
      }
   }

   return (
      <View style={l.settingsContent}>
         <View style={l.coverTitle}>
            <T kind="label">{account.email}</T>
            <T kind="small" color={c.muted}>
               Sesión iniciada
            </T>
         </View>
         <SettingsGroup title="Sincronización">
            <SettingsRow
               label={cloud.status}
               note={
                  cloud.pending
                     ? cloud.pending === 1
                        ? '1 cambio pendiente'
                        : `${cloud.pending.toLocaleString('es-MX')} cambios pendientes`
                     : undefined
               }
            />
         </SettingsGroup>
         <View style={l.feedback}>
            {!!cloud.problem && (
               <T color={c.danger} accessibilityRole="alert">
                  {cloud.problem}
               </T>
            )}
            {hasConflicts ? (
               <ReviewConflicts disabled={busy} />
            ) : (
               <Button
                  rounded
                  variant="soft"
                  title={cloud.busy ? 'Sincronizando…' : 'Sincronizar ahora'}
                  disabled={busy || !s.connected || !configured}
                  onPress={() => cloud.sync()}
               />
            )}
         </View>
         <SettingsGroup title="Biblioteca de este dispositivo">
            <View style={l.feedback}>
               <T color={c.muted}>
                  Añade a tu cuenta lo que guardaste sin iniciar sesión. Los registros que ya tienes
                  se conservan.
               </T>
               <Button
                  rounded
                  variant="soft"
                  title={
                     adding
                        ? 'Añadiendo…'
                        : added
                          ? 'Biblioteca añadida'
                          : 'Añadir biblioteca local'
                  }
                  disabled={busy || added}
                  onPress={addGuest}
               />
               <Notice message={notice} onDismiss={dismissNotice} />
            </View>
         </SettingsGroup>
         <Button
            variant="quiet"
            title="Cerrar sesión"
            disabled={busy}
            onPress={() => {
               setExitError(false);
               setConfirmSignOut(true);
            }}
         />
         {confirmSignOut && (
            <Sheet
               title="¿Cerrar sesión?"
               close={() => {
                  if (!cloud.busy) setConfirmSignOut(false);
               }}
            >
               <View style={l.group}>
                  <T color={c.muted}>
                     Volverás a la biblioteca sin sesión. Podrás recuperar tu biblioteca de la
                     cuenta al volver a entrar.
                  </T>
                  {!!cloud.pending && (
                     <T color={c.muted}>
                        Tus cambios pendientes se conservarán en este dispositivo.
                     </T>
                  )}
                  {exitError && (
                     <T color={c.danger} accessibilityRole="alert">
                        No se pudo cerrar sesión. Vuelve a intentarlo.
                     </T>
                  )}
                  <Button
                     rounded
                     title={cloud.busy ? 'Cerrando sesión…' : 'Cerrar sesión'}
                     disabled={busy}
                     onPress={signOut}
                  />
               </View>
            </Sheet>
         )}
      </View>
   );
}

/**
 * Presents the account screen for the current library. Takes no inputs.
 * @returns Account settings or the sign-in form.
 */
export function AccountPage() {
   const { account, back } = useSession();
   return (
      <Page title="Cuenta de Peliss" back={back}>
         {account ? <AccountSettings account={account} /> : <AccountLogin />}
      </Page>
   );
}
