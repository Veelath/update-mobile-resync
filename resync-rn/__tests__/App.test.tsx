import {it, jest} from '@jest/globals';
/**
 * @format
 */

jest.mock('react-native/Libraries/Linking/Linking', () => ({ addEventListener: jest.fn(() => ({ remove: jest.fn() })), getInitialURL: jest.fn(async () => null) }));
jest.mock('@react-navigation/native', () => ({ NavigationContainer: ({ children }: any) => children }));
jest.mock('../src/navigation/RootNavigator', () => ({ RootNavigator: () => null }));
jest.mock('../src/navigation/navigationRef', () => ({ navigationRef: { isReady: () => false } }));
jest.mock('../src/services/api', () => ({ completeAuthRedirect: jest.fn() }));
jest.mock('../src/services/notifications', () => ({ startPaymentDecisionChecks: () => () => {} }));

import 'react-native';
import React from 'react';
import App from '../App';

// Note: import explicitly to use the types shipped with jest.

// Note: test renderer must be required after react-native.
import renderer from 'react-test-renderer';

it('renders correctly', async () => {
  await renderer.act(async () => { renderer.create(<App />); });
});
