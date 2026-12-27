import { useState } from 'react';
import { Image, KeyboardAvoidingView, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { api, ApiError } from './api';
import { color, font } from './theme';
import { Button, Notice, Type } from './ui';

export function LoginScreen({
  message,
  onSignedIn,
}: {
  message: string | null;
  onSignedIn: (token: string) => Promise<void>;
}) {
  const insets = useSafeAreaInsets();
  const [token, setToken] = useState('');
  const [error, setError] = useState(message);
  const [busy, setBusy] = useState(false);

  async function signIn() {
    const value = token.trim();
    setBusy(true);
    setError(null);
    try {
      await api.list(value);
      await onSignedIn(value);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        setError("That token isn't right. Copy the API_TOKEN value from your .env file.");
      } else if (e instanceof ApiError && e.status === 0) {
        setError("Can't reach your server. Check the USB cable, port-forward and adb reverse.");
      } else {
        setError(e instanceof Error ? e.message : 'Something went wrong');
      }
      setBusy(false);
    }
  }

  return (
    <KeyboardAvoidingView behavior="padding" style={styles.page}>
      <ScrollView
        bounces={false}
        contentContainerStyle={{ flexGrow: 1 }}
        keyboardShouldPersistTaps="handled"
      >
        <View style={[styles.top, { paddingTop: insets.top + 40 }]}>
          <Image source={require('../assets/mark.png')} style={styles.mark} />
          <Type as="title" tint={color.white}>Healer</Type>
          <Type tint="#D5E1FF" style={{ textAlign: 'center' }}>
            Fix broken apps from your phone
          </Type>
        </View>
        <View style={[styles.form, { paddingBottom: insets.bottom + 24 }]}>
          <Type as="strong">Your access token</Type>
          <TextInput
            accessibilityLabel="Your access token"
            autoCapitalize="none"
            autoComplete="off"
            autoCorrect={false}
            onChangeText={setToken}
            onSubmitEditing={() => token.trim() && signIn()}
            placeholder="Paste it here"
            placeholderTextColor={color.soft}
            secureTextEntry
            style={styles.input}
            value={token}
          />
          {error && <Notice tone="red">{error}</Notice>}
          <Button label="Sign in" onPress={signIn} busy={busy} disabled={!token.trim()} />
          <Type as="small" tint={color.soft}>
            The token is kept in this phone's secure storage.
          </Type>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.blue },
  top: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8, padding: 32 },
  mark: { width: 148, height: 148, marginBottom: 12 },
  form: {
    gap: 14,
    padding: 24,
    paddingTop: 28,
    backgroundColor: color.white,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
  },
  input: {
    minHeight: 54,
    paddingHorizontal: 16,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: color.line,
    backgroundColor: color.page,
    color: color.ink,
    fontFamily: font.regular,
    fontSize: 16,
  },
});
