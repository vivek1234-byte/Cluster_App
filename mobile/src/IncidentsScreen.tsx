import Feather from '@expo/vector-icons/Feather';
import { useCallback, useState } from 'react';
import {
  ActivityIndicator, Image, Pressable, RefreshControl, ScrollView, StyleSheet, View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { api } from './api';
import type { Incident } from './api';
import { color } from './theme';
import { Notice, Pill, Type } from './ui';
import { usePolling } from './usePolling';
import { ago, appName, between, problem, stage } from './words';

function headline(open: Incident[]) {
  if (open.length === 0) return 'Everything is running';
  if (open.length === 1) return `${appName(open[0].pod)} has a problem`;
  return `${open.length} problems need a look`;
}

export function IncidentsScreen({
  token, onOpen, onSignOut, onSignedOut,
}: {
  token: string;
  onOpen: (id: number) => void;
  onSignOut: () => void;
  onSignedOut: () => void;
}) {
  const insets = useSafeAreaInsets();
  const load = useCallback(() => api.list(token), [token]);
  const { data, error, refresh } = usePolling(load, 10, onSignedOut);
  const [pulling, setPulling] = useState(false);

  const open = data?.filter((i) => i.status === 'firing') ?? [];
  const past = data?.filter((i) => i.status === 'resolved') ?? [];
  // Never show an "all fine" header from old data.
  const back = error || !data ? color.soft : open.length ? color.red : color.blue;

  async function pull() {
    setPulling(true);
    await refresh();
    setPulling(false);
  }

  return (
    <ScrollView
      style={styles.page}
      contentContainerStyle={{ paddingBottom: insets.bottom + 32 }}
      refreshControl={
        <RefreshControl refreshing={pulling} onRefresh={pull} progressViewOffset={insets.top} />
      }
    >
      <View style={[styles.top, { backgroundColor: back, paddingTop: insets.top + 12 }]}>
        <View style={styles.bar}>
          <Image source={require('../assets/mark.png')} style={styles.mark} />
          <Type as="strong" tint={color.white} style={{ flex: 1 }}>Healer</Type>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Sign out"
            onPress={onSignOut}
            style={styles.signOut}
          >
            <Feather name="log-out" size={20} color={color.white} />
          </Pressable>
        </View>
        <Type as="title" tint={color.white} accessibilityRole="header">
          {error ? 'Not connected' : data ? headline(open) : 'Checking your apps'}
        </Type>
        <Type tint={color.white}>
          {error
            ? 'Trying to connect again.'
            : !data
              ? 'This takes a moment.'
              : open.length ? 'Tap to see the cause and the fix.' : 'Nothing needs you right now.'}
        </Type>
      </View>

      <View style={styles.body}>
        {error && (
          <Notice tone="red">
            {error}. {data ? 'This list may be out of date. ' : ''}
            Check the USB cable, port-forward and adb reverse.
          </Notice>
        )}
        {!data && !error && <ActivityIndicator color={color.blue} size="large" />}

        {open.map((i) => {
          const { label, tone } = stage(i.status, i.diagnosis_status, i.action_status);
          return (
            <Pressable
              key={i.id}
              accessibilityRole="button"
              onPress={() => onOpen(i.id)}
              style={({ pressed }) => [styles.open, pressed && { opacity: 0.7 }]}
            >
              <View style={{ flex: 1, gap: 6 }}>
                <Type as="heading">{appName(i.pod)}</Type>
                <Type>{problem(i.alertname)}</Type>
                <Type as="small" tint={color.soft}>Started {ago(i.started_at)}</Type>
                <View style={{ marginTop: 6 }}><Pill tone={tone} label={label} /></View>
              </View>
              <Feather name="chevron-right" size={24} color={color.soft} />
            </Pressable>
          );
        })}

        {past.length > 0 && (
          <View>
            <Type as="heading" accessibilityRole="header" style={{ marginBottom: 4 }}>Solved</Type>
            {past.map((i, index) => (
              <Pressable
                key={i.id}
                accessibilityRole="button"
                onPress={() => onOpen(i.id)}
                style={({ pressed }) => [
                  styles.past,
                  index > 0 && styles.divider,
                  pressed && { opacity: 0.6 },
                ]}
              >
                <Feather name="check-circle" size={22} color={color.green} />
                <View style={{ flex: 1 }}>
                  <Type as="strong">{appName(i.pod)}</Type>
                  <Type as="small" tint={color.soft}>{problem(i.alertname)}</Type>
                  <Type as="small" tint={color.soft}>
                    {stage(i.status, i.diagnosis_status, i.action_status).label}
                    {i.resolved_at ? ` after ${between(i.started_at, i.resolved_at)}` : ''}
                  </Type>
                </View>
                <Type as="small" tint={color.soft}>{ago(i.started_at)}</Type>
              </Pressable>
            ))}
          </View>
        )}

        {data?.length === 0 && (
          <Type tint={color.soft}>
            When an app breaks, it shows up here with the cause and a suggested fix.
          </Type>
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.page },
  top: {
    gap: 6,
    paddingHorizontal: 24,
    paddingBottom: 32,
    borderBottomLeftRadius: 28,
    borderBottomRightRadius: 28,
  },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 28 },
  mark: { width: 36, height: 36 },
  signOut: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center', marginRight: -12 },
  body: { padding: 20, gap: 20 },
  open: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 20,
    borderRadius: 20,
    backgroundColor: color.white,
    borderWidth: 1.5,
    borderColor: color.line,
  },
  past: { flexDirection: 'row', gap: 14, paddingVertical: 14 },
  divider: { borderTopWidth: 1, borderTopColor: color.line },
});
