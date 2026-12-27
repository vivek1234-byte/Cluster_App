import Feather from '@expo/vector-icons/Feather';
import type { ComponentProps, ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import type { TextProps } from 'react-native';

import { color, font } from './theme';
import type { Tone } from './words';

type IconName = ComponentProps<typeof Feather>['name'];

const sizes = {
  title: { fontFamily: font.bold, fontSize: 28, lineHeight: 35 },
  heading: { fontFamily: font.bold, fontSize: 18, lineHeight: 25 },
  strong: { fontFamily: font.medium, fontSize: 16, lineHeight: 23 },
  body: { fontFamily: font.regular, fontSize: 16, lineHeight: 25 },
  small: { fontFamily: font.regular, fontSize: 14, lineHeight: 20 },
};

export function Type({
  as = 'body',
  tint = color.ink,
  style,
  ...rest
}: TextProps & { as?: keyof typeof sizes; tint?: string }) {
  return <Text {...rest} style={[sizes[as], { color: tint }, style]} />;
}

export const tones: Record<Tone, { back: string; front: string; icon: IconName }> = {
  red: { back: color.redTint, front: color.red, icon: 'alert-circle' },
  amber: { back: color.amberTint, front: color.amberInk, icon: 'eye' },
  blue: { back: color.blueTint, front: color.blue, icon: 'loader' },
  green: { back: color.greenTint, front: color.green, icon: 'check-circle' },
};

export function Pill({ tone, label }: { tone: Tone; label: string }) {
  const { back, front, icon } = tones[tone];
  return (
    <View style={[styles.pill, { backgroundColor: back }]}>
      <Feather name={icon} size={14} color={front} />
      <Type as="small" tint={front} style={{ fontFamily: font.medium }}>
        {label}
      </Type>
    </View>
  );
}

const looks = {
  primary: { back: color.blue, front: color.white, border: color.blue },
  danger: { back: color.red, front: color.white, border: color.red },
  plain: { back: color.white, front: color.ink, border: color.line },
};

export function Button({
  label,
  onPress,
  look = 'primary',
  busy = false,
  disabled = false,
  grow = false,
}: {
  label: string;
  onPress: () => void;
  look?: keyof typeof looks;
  busy?: boolean;
  disabled?: boolean;
  grow?: boolean;
}) {
  const { back, front, border } = looks[look];
  const off = busy || disabled;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: off, busy }}
      disabled={off}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: back, borderColor: border, opacity: pressed || off ? 0.65 : 1 },
        grow && { flex: 1 },
      ]}
    >
      {busy ? <ActivityIndicator color={front} /> : <Type as="strong" tint={front}>{label}</Type>}
    </Pressable>
  );
}

export function Notice({ tone, children }: { tone: Tone; children: ReactNode }) {
  const { back, front, icon } = tones[tone];
  return (
    <View accessibilityLiveRegion="polite" style={[styles.notice, { backgroundColor: back }]}>
      <Feather name={icon} size={20} color={front} style={{ marginTop: 2 }} />
      <Type as="small" tint={front} style={{ flex: 1 }}>
        {children}
      </Type>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 4,
    paddingHorizontal: 10,
    borderRadius: 8,
  },
  button: {
    minHeight: 54,
    paddingHorizontal: 20,
    borderRadius: 14,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  notice: { flexDirection: 'row', gap: 12, padding: 16, borderRadius: 14 },
});
