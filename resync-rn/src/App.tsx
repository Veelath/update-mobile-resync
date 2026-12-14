import React, { useEffect } from 'react';
import { Linking, StatusBar } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { NavigationContainer } from '@react-navigation/native';
import { RootNavigator } from './navigation/RootNavigator';
import { navigationRef as navigation } from './navigation/navigationRef';
import { authNoticeForCurrentSession, completeAuthRedirect } from './services/api';
import { NoticeHost } from './components/NoticeHost';
import { notify } from './services/notify';
import { startPaymentDecisionChecks } from './services/notifications';
import { checkoutLinkOf, handleCheckoutLink } from './services/checkout';
import { registerSessionEndedHandler } from './services/sessionEvents';

async function handleSessionEnded() {
  const route = navigation.getCurrentRoute()?.name;
  if (!navigation.isReady() || ['Auth', 'Welcome', 'Splash'].includes(route || '')) { return; }
  navigation.resetRoot({ index: 0, routes: [{ name: 'Auth', params: { mode: 'login' } }] });
  notify({ kind: 'info', title: 'Session ended', message: 'Your session has ended. Please sign in again.' });
}

export default function App() {
  useEffect(() => registerSessionEndedHandler(() => { handleSessionEnded(); }), []);

  useEffect(() => startPaymentDecisionChecks(), []);

  useEffect(() => {
    const handled = new Set<string>();
    const handleUrl = async (url: string | null) => {
      if (!url || handled.has(url)) { return; }
      handled.add(url);
      const checkout = checkoutLinkOf(url);
      if (checkout) { void handleCheckoutLink(checkout); return; }
      try {
        if (await completeAuthRedirect(url)) {
          if (navigation.isReady()) { navigation.resetRoot({ index: 0, routes: [{ name: 'Main' }] }); }
          const notice = await authNoticeForCurrentSession();
          if (notice) notify(notice);
        }
      } catch (err: any) {
        notify({ kind: 'error', title: "Google sign-in didn't work", message: 'Please try again.' });
      }
    };
    const subscription = Linking.addEventListener('url', ({ url }) => { handleUrl(url); });
    Linking.getInitialURL().then(handleUrl).catch(() => {
      notify({ kind: 'error', title: "Google sign-in didn't work", message: 'Please try again.' });
    });
    return () => subscription.remove();
  }, []);

  return (
    <SafeAreaProvider>
      <NavigationContainer ref={navigation}>
        <StatusBar translucent backgroundColor="transparent" barStyle="dark-content" />
        <RootNavigator />
        <NoticeHost />
      </NavigationContainer>
    </SafeAreaProvider>
  );
}
