import {
  Lexend_400Regular, Lexend_500Medium, Lexend_600SemiBold, useFonts,
} from '@expo-google-fonts/lexend';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { DetailsScreen } from './src/DetailsScreen';
import { IncidentsScreen } from './src/IncidentsScreen';
import { LoginScreen } from './src/LoginScreen';
import { clearToken, loadToken, saveToken } from './src/storage';
import { color } from './src/theme';

export default function App() {
  const [fontsReady, fontError] = useFonts({
    Lexend_400Regular, Lexend_500Medium, Lexend_600SemiBold,
  });
  // undefined while the saved token is still loading
  const [token, setToken] = useState<string | null | undefined>(undefined);
  const [message, setMessage] = useState<string | null>(null);
  const [openId, setOpenId] = useState<number | null>(null);

  useEffect(() => {
    loadToken().then(setToken, () => setToken(null));
  }, []);

  const signOut = useCallback((reason: string | null) => {
    clearToken().catch(() => {});
    setMessage(reason);
    setOpenId(null);
    setToken(null);
  }, []);
  const tokenRefused = useCallback(
    () => signOut('Your token no longer works. Sign in with the new one.'),
    [signOut],
  );
  const goBack = useCallback(() => setOpenId(null), []);

  async function signIn(value: string) {
    await saveToken(value);
    setMessage(null);
    setToken(value);
  }

  if ((!fontsReady && !fontError) || token === undefined) {
    return <View style={{ flex: 1, backgroundColor: color.blue }} />;
  }

  return (
    <SafeAreaProvider>
      <StatusBar style={openId === null ? 'light' : 'dark'} />
      {token === null ? (
        <LoginScreen message={message} onSignedIn={signIn} />
      ) : openId === null ? (
        <IncidentsScreen
          token={token}
          onOpen={setOpenId}
          onSignOut={() => signOut(null)}
          onSignedOut={tokenRefused}
        />
      ) : (
        <DetailsScreen token={token} id={openId} onBack={goBack} onSignedOut={tokenRefused} />
      )}
    </SafeAreaProvider>
  );
}
