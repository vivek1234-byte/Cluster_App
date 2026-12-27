// The phone reaches the backend over USB: `adb reverse tcp:18000 tcp:8000`.
// Not 8000 on the phone side, because some phones already use that port.
const BASE_URL = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:18000';

export type Incident = {
  id: number;
  alertname: string;
  pod: string;
  status: 'firing' | 'resolved';
  started_at: string;
  resolved_at: string | null;
  diagnosis_status: 'running' | 'done' | 'failed' | null;
  action_status: 'running' | 'applied' | 'failed' | 'done' | null;
};

export type Diagnosis = {
  status: 'running' | 'done' | 'failed';
  error: string | null;
  root_cause?: string;
  evidence?: string[];
  confidence?: 'low' | 'medium' | 'high';
  action?: 'rollback' | 'restart' | 'none';
  deployment?: string;
};

export type Action = {
  decision: 'approved' | 'rejected';
  status: 'running' | 'applied' | 'failed' | 'done';
  detail: string | null;
  decided_at: string;
};

export type IncidentDetails = Omit<Incident, 'diagnosis_status' | 'action_status'> & {
  diagnosis: Diagnosis | null;
  action: Action | null;
};

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

async function request<T>(token: string, path: string, method = 'GET'): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const response = await fetch(BASE_URL + path, {
      method,
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal,
    });
    const body = await response.json().catch(() => null);
    if (!response.ok) {
      const detail = typeof body?.detail === 'string' ? body.detail : 'The server had a problem';
      throw new ApiError(detail, response.status);
    }
    return body as T;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError("Can't reach your server", 0);
  } finally {
    clearTimeout(timer);
  }
}

export const api = {
  list: (token: string) => request<Incident[]>(token, '/incidents'),
  get: (token: string, id: number) => request<IncidentDetails>(token, `/incidents/${id}`),
  approve: (token: string, id: number) =>
    request<IncidentDetails>(token, `/incidents/${id}/approve`, 'POST'),
  reject: (token: string, id: number) =>
    request<IncidentDetails>(token, `/incidents/${id}/reject`, 'POST'),
  retry: (token: string, id: number) =>
    request<{ status: string }>(token, `/incidents/${id}/diagnose`, 'POST'),
};
