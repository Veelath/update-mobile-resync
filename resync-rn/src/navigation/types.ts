import { NavigatorScreenParams } from '@react-navigation/native';
import type { CheckoutMethodId } from '../services/api';

export type MainTabParamList = {
  Home: undefined;
  Upload: undefined;
  History: undefined;
  Credits: undefined;
  Profile: undefined;
  Settings: undefined; // hidden tab: keeps the tab bar visible, with Profile highlighted
};

export type RootStackParamList = {
  Splash: undefined;
  Welcome: undefined;
  Auth: { mode?: 'signup' | 'login' } | undefined;
  Main: NavigatorScreenParams<MainTabParamList> | undefined;
  Report: { scanId?: string; heavy?: boolean } | undefined;
  /** The in-app checkout for a session the server has just created. */
  Checkout: { sessionId: string; initialMethod?: CheckoutMethodId };
  PaymentSuccess: { sessionId: string };
  PaymentNotCompleted: { sessionId: string };
  /** The Terms of Service or the Privacy Policy, from the sign-up, welcome and settings screens. */
  Legal: { kind: 'terms' | 'privacy' };
};
