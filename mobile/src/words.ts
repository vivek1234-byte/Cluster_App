// Turns Kubernetes terms into plain words.
import type { Diagnosis, Incident } from './api';

export type Tone = 'red' | 'amber' | 'blue' | 'green';

/** podinfo-57b6bf445d-lpzz6 -> podinfo */
export const appName = (pod: string) => pod.replace(/-[a-z0-9]+-[a-z0-9]{5}$/, '') || pod;

export function problem(alertname: string) {
  if (alertname === 'PodImagePullFailing') return "New version won't download";
  if (alertname === 'PodCrashLooping') return 'Keeps crashing';
  return alertname;
}

export function fixTitle(action: Diagnosis['action']) {
  if (action === 'rollback') return 'Go back to the last working version';
  if (action === 'restart') return 'Restart the app';
  return 'No safe automatic fix';
}

export function sureness(confidence: Diagnosis['confidence']) {
  if (confidence === 'high') return 'Very sure';
  if (confidence === 'medium') return 'Fairly sure';
  return 'Not sure';
}

export function stage(
  status: Incident['status'],
  diagnosis: Incident['diagnosis_status'],
  action: Incident['action_status'],
): { label: string; tone: Tone } {
  if (status === 'resolved') {
    return { label: action === 'applied' ? 'Fixed by you' : 'Recovered', tone: 'green' };
  }
  if (action === 'running') return { label: 'Applying the fix', tone: 'blue' };
  if (action === 'applied') return { label: 'Fix applied, recovering', tone: 'blue' };
  if (action === 'failed') return { label: 'Fix failed', tone: 'red' };
  if (action === 'done') return { label: 'Fix rejected', tone: 'red' };
  if (diagnosis === 'running') return { label: 'Finding the cause', tone: 'blue' };
  if (diagnosis === 'done') return { label: 'Ready to review', tone: 'amber' };
  return { label: 'Cause not found', tone: 'red' };
}

// Drop fractions of a second, which not every JavaScript engine can parse.
const parse = (iso: string) => new Date(iso.replace(/\.\d+/, '')).getTime();

function duration(ms: number) {
  const minutes = Math.max(0, Math.round(ms / 60000));
  if (minutes < 1) return 'less than a minute';
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hr ${minutes % 60} min`;
  const days = Math.floor(hours / 24);
  return days === 1 ? '1 day' : `${days} days`;
}

export const ago = (iso: string) => `${duration(Date.now() - parse(iso))} ago`;

export const between = (start: string, end: string) => duration(parse(end) - parse(start));
