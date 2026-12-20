import { Alert, Platform } from 'react-native';

/**
 * Shows feedback on the active platform.
 * @param title Short feedback message.
 * @param message Optional additional information.
 * @returns Nothing.
 */
export function notify(title: string, message?: string) {
   if (Platform.OS === 'web') window.alert(message ? title + '\n' + message : title);
   else Alert.alert(title, message);
}
