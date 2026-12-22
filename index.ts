import '@expo/metro-runtime';

import { isRunningInExpoGo, registerRootComponent } from 'expo';
import * as SplashScreen from 'expo-splash-screen';

import App from '@/src/App';

if (!isRunningInExpoGo()) SplashScreen.setOptions({ duration: 0, fade: false });
SplashScreen.preventAutoHideAsync();
registerRootComponent(App);
