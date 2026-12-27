import Feather from '@expo/vector-icons/Feather';
import { useCallback, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import {
  ActivityIndicator, BackHandler, Modal, Pressable, ScrollView, StyleSheet, View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { api, ApiError } from './api';
import type { IncidentDetails } from './api';
import { color } from './theme';
import { Button, Notice, Pill, Type } from './ui';
import { usePolling } from './usePolling';
import { ago, appName, between, fixTitle, problem, stage, sureness } from './words';

type Choice = 'approve' | 'reject';

function Step({ title, last, children }: { title: string; last?: boolean; children: ReactNode }) {
  return (
    <View style={styles.step}>
      <View style={styles.rail}>
        <View style={styles.dot} />
        {!last && <View style={styles.line} />}
      </View>
      <View style={styles.stepBody}>
        <Type as="heading" accessibilityRole="header">{title}</Type>
        {children}
      </View>
    </View>
  );
}

function Outcome({ incident }: { incident: IncidentDetails }) {
  const { action, status } = incident;
  if (!action) return null;
  if (action.status === 'failed') {
    return <Notice tone="red">The fix failed: {action.detail}.</Notice>;
  }
  if (action.decision === 'rejected') {
    return <Notice tone="amber">You rejected this fix, so nothing was changed.</Notice>;
  }
  if (status === 'firing') {
    return <Notice tone="blue">Fix applied. It can take a few minutes to show as solved.</Notice>;
  }
  return <Notice tone="green">You approved this fix and the app recovered.</Notice>;
}

export function DetailsScreen({
  token, id, onBack, onSignedOut,
}: {
  token: string;
  id: number;
  onBack: () => void;
  onSignedOut: () => void;
}) {
  const insets = useSafeAreaInsets();
  const load = useCallback(() => api.get(token, id), [token, id]);
  const { data, error, refresh } = usePolling(load, 5, onSignedOut);
  const [asking, setAsking] = useState<Choice | null>(null);
  const [busy, setBusy] = useState(false);
  const [problemText, setProblemText] = useState<string | null>(null);
  const [showProof, setShowProof] = useState(false);

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      onBack();
      return true;
    });
    return () => subscription.remove();
  }, [onBack]);

  async function send(call: () => Promise<unknown>) {
    setBusy(true);
    setProblemText(null);
    try {
      await call();
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) return onSignedOut();
      setProblemText(
        e instanceof ApiError && e.status === 0
          ? "Can't reach your server, so the result is unknown. Check the status before trying again."
          : e instanceof Error ? e.message : 'Something went wrong',
      );
    }
    await refresh();
    setAsking(null);
    setBusy(false);
  }

  const diagnosis = data?.diagnosis ?? null;
  const action = data?.action ?? null;
  const firing = data?.status === 'firing';
  const done = diagnosis?.status === 'done';
  const undecided = !action || action.status === 'failed';
  const canFix = firing && done && undecided && diagnosis?.action !== 'none';
  const canRetry = firing && undecided && (!diagnosis || diagnosis.status === 'failed');
  const state = data && stage(data.status, diagnosis?.status ?? null, action?.status ?? null);

  return (
    <View style={[styles.page, { paddingTop: insets.top }]}>
      <Pressable accessibilityRole="button" onPress={onBack} style={styles.back}>
        <Feather name="arrow-left" size={22} color={color.blue} />
        <Type as="strong" tint={color.blue}>Back</Type>
      </Pressable>

      <ScrollView contentContainerStyle={styles.content}>
        {!data && !error && <ActivityIndicator color={color.blue} size="large" />}
        {error && (
          <Notice tone="red">
            {error}. Check the USB cable, port-forward and adb reverse.
          </Notice>
        )}
        {data && state && (
          <>
            <View style={{ gap: 10, marginBottom: 8 }}>
              <Pill tone={state.tone} label={state.label} />
              <Type as="title" accessibilityRole="header">{appName(data.pod)}</Type>
            </View>
            {problemText && <Notice tone="red">{problemText}</Notice>}
            <Outcome incident={data} />

            <View style={{ marginTop: 8 }}>
              <Step title="What happened">
                <Type>{problem(data.alertname)}</Type>
                <Type as="small" tint={color.soft}>
                  Started {ago(data.started_at)}
                  {data.resolved_at
                    ? `, solved after ${between(data.started_at, data.resolved_at)}` : ''}
                </Type>
              </Step>

              <Step title="Why" last={!done}>
                {done && diagnosis ? (
                  <>
                    <Type>{diagnosis.root_cause}</Type>
                    <Type as="small" tint={color.soft}>
                      The AI is {sureness(diagnosis.confidence).toLowerCase()} about this.
                    </Type>
                    {!!diagnosis.evidence?.length && (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityState={{ expanded: showProof }}
                        onPress={() => setShowProof(!showProof)}
                        style={styles.toggle}
                      >
                        <Type as="strong" tint={color.blue}>
                          {showProof ? 'Hide the proof' : 'Show the proof'}
                        </Type>
                        <Feather
                          name={showProof ? 'chevron-up' : 'chevron-down'}
                          size={20}
                          color={color.blue}
                        />
                      </Pressable>
                    )}
                    {showProof && diagnosis.evidence?.map((item, index) => (
                      <View key={index} style={styles.proof}>
                        <Feather name="check" size={18} color={color.green} style={{ marginTop: 1 }} />
                        <Type as="small" style={{ flex: 1 }}>{item}</Type>
                      </View>
                    ))}
                  </>
                ) : diagnosis?.status === 'running' ? (
                  <View style={styles.proof}>
                    <ActivityIndicator color={color.blue} />
                    <Type style={{ flex: 1 }}>The AI is looking. This can take a few minutes.</Type>
                  </View>
                ) : (
                  <Type>
                    {diagnosis
                      ? "The AI couldn't finish. The free AI service may be busy."
                      : 'The AI did not check this one.'}
                  </Type>
                )}
              </Step>

              {done && diagnosis && (
                <Step title={data.status === 'resolved' ? 'Suggested fix' : 'The fix'} last>
                  <Type>{fixTitle(diagnosis.action)}</Type>
                  {diagnosis.action === 'none' && firing && (
                    <Type as="small" tint={color.soft}>Fix this one from your computer.</Type>
                  )}
                </Step>
              )}
            </View>
          </>
        )}
      </ScrollView>

      {(canFix || canRetry) && (
        <View style={[styles.actions, { paddingBottom: insets.bottom + 16 }]}>
          {canRetry ? (
            <Button
              grow
              label="Look for the cause again"
              busy={busy}
              onPress={() => send(() => api.retry(token, id))}
            />
          ) : (
            <>
              <Button grow look="plain" label="Reject" onPress={() => setAsking('reject')} />
              <Button grow label="Approve fix" onPress={() => setAsking('approve')} />
            </>
          )}
        </View>
      )}

      <Modal
        animationType="slide"
        transparent
        visible={asking !== null}
        onRequestClose={() => {
          if (!busy) setAsking(null);
        }}
      >
        <View style={styles.shade}>
          <View style={[styles.sheet, { paddingBottom: insets.bottom + 20 }]}>
            <Type as="heading" accessibilityRole="header">
              {asking === 'reject' ? 'Reject this fix?' : `${fixTitle(diagnosis?.action)}?`}
            </Type>
            <Type tint={color.soft}>
              {asking === 'reject'
                ? "Nothing will change, and you can't approve it later from the app."
                : `This changes ${diagnosis?.deployment ?? 'the app'} right away.`}
            </Type>
            <View style={{ gap: 10, marginTop: 10 }}>
              <Button
                label={asking === 'reject' ? 'Reject' : 'Approve fix'}
                look={asking === 'reject' ? 'danger' : 'primary'}
                busy={busy}
                onPress={() =>
                  send(() => (asking === 'reject' ? api.reject(token, id) : api.approve(token, id)))
                }
              />
              <Button look="plain" label="Cancel" disabled={busy} onPress={() => setAsking(null)} />
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.white },
  back: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 8,
    paddingHorizontal: 20,
  },
  content: { paddingHorizontal: 24, paddingTop: 12, paddingBottom: 32, gap: 12 },
  step: { flexDirection: 'row', gap: 16 },
  rail: { width: 14, alignItems: 'center', paddingTop: 6 },
  dot: { width: 14, height: 14, borderRadius: 4, backgroundColor: color.blue },
  line: { flex: 1, width: 2, marginTop: 6, backgroundColor: color.line },
  stepBody: { flex: 1, gap: 6, paddingBottom: 28 },
  toggle: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6 },
  proof: { flexDirection: 'row', gap: 10, paddingBottom: 6 },
  actions: {
    flexDirection: 'row',
    gap: 12,
    paddingHorizontal: 20,
    paddingTop: 16,
    borderTopWidth: 1,
    borderTopColor: color.line,
    backgroundColor: color.white,
  },
  shade: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(16, 35, 63, 0.55)' },
  sheet: {
    gap: 8,
    padding: 24,
    backgroundColor: color.white,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
  },
});
