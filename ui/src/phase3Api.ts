import { getApiBase } from './api';
import type {
  AuditEntry,
  AuthUser,
  CaseDetailPayload,
  CaseSummaryPayload,
  ConnectionMode,
  DemoAccount,
  IntegrationSpecsResponse,
  LoginResponse,
  Phase3Alert,
  Phase3Confirmation,
  Phase3Event,
  StreamHeartbeatPayload,
  UnmappedEventRecord,
} from './phase3Types';

export class UnauthorizedError extends Error {
  constructor(message = 'Session expired or unauthorized') {
    super(message);
    this.name = 'UnauthorizedError';
  }
}

async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
  token?: string | null
): Promise<T> {
  const headers = new Headers(options.headers);
  if (!headers.has('Content-Type') && options.body !== undefined) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const res = await fetch(`${getApiBase()}${path}`, {
    ...options,
    headers,
  });

  if (res.status === 401) {
    throw new UnauthorizedError();
  }

  if (!res.ok) {
    let detail = `Request failed (HTTP ${res.status})`;
    try {
      const errBody = (await res.json()) as {
        detail?: string | Array<{ msg?: string; loc?: Array<string | number> }>;
      };
      if (typeof errBody?.detail === 'string' && errBody.detail) {
        detail = errBody.detail;
      } else if (Array.isArray(errBody?.detail) && errBody.detail.length > 0) {
        detail = errBody.detail
          .map((item) => {
            const loc = Array.isArray(item.loc) ? item.loc.slice(1).join('.') : '';
            return loc ? `${loc}: ${item.msg ?? 'Invalid value'}` : item.msg ?? 'Invalid value';
          })
          .join('; ');
      }
    } catch {
      // keep fallback detail
    }
    throw new Error(detail);
  }

  return (await res.json()) as T;
}

export async function fetchDemoAccounts(): Promise<{
  accounts: DemoAccount[];
  safety_boundary: string;
}> {
  return apiRequest('/api/v3/auth/demo-accounts');
}

export async function login(username: string, password: string): Promise<LoginResponse> {
  return apiRequest('/api/v3/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  });
}

export async function fetchAuthMe(
  token: string
): Promise<{ user: AuthUser; safety_boundary: string }> {
  return apiRequest('/api/v3/auth/me', {}, token);
}

export async function logout(token: string): Promise<void> {
  await apiRequest('/api/v3/auth/logout', { method: 'POST' }, token);
}

export async function fetchCases(token: string): Promise<{
  role: string;
  safety_boundary: string;
  cases: CaseSummaryPayload[];
}> {
  return apiRequest('/api/v3/cases', {}, token);
}

export async function fetchCaseDetail(
  token: string,
  caseId: string
): Promise<CaseDetailPayload> {
  return apiRequest(`/api/v3/cases/${encodeURIComponent(caseId)}`, {}, token);
}

export async function createCase(
  token: string,
  payload: {
    case_id: string;
    organ_id: string;
    organ_type: 'heart' | 'lungs' | 'liver' | 'kidney';
    procurement_time?: string;
    soft_limit_hours?: number;
    hard_limit_hours?: number;
    connection_mode: ConnectionMode;
  }
): Promise<CaseSummaryPayload> {
  return apiRequest(
    '/api/v3/cases',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    token
  );
}

export async function updateConnectionMode(
  token: string,
  caseId: string,
  connection_mode: ConnectionMode,
  connection_error?: string | null
): Promise<CaseSummaryPayload> {
  return apiRequest(
    `/api/v3/cases/${encodeURIComponent(caseId)}/connection`,
    {
      method: 'POST',
      body: JSON.stringify({ connection_mode, connection_error: connection_error ?? null }),
    },
    token
  );
}

export async function updateTimingConfig(
  token: string,
  caseId: string,
  payload: {
    soft_limit_hours?: number;
    hard_limit_hours?: number;
    durations_hours?: Record<string, number>;
  }
): Promise<CaseSummaryPayload> {
  return apiRequest(
    `/api/v3/cases/${encodeURIComponent(caseId)}/timing-config`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    token
  );
}

export async function ingestEvent(
  token: string,
  payload: {
    event_id: string;
    case_id?: string;
    organ_id: string;
    source: string;
    source_event_type: string;
    occurred_at?: string;
    payload?: Record<string, unknown>;
    is_simulated?: boolean;
  }
): Promise<{ result: Record<string, unknown>; case_detail: CaseSummaryPayload }> {
  return apiRequest(
    '/api/v3/events/ingest',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    token
  );
}

export async function ingestAdapterPayload(
  token: string,
  payload: {
    format: 'hl7_oru' | 'fhir_slot' | 'gps_webhook';
    case_id?: string;
    payload: string | Record<string, unknown>;
    is_simulated?: boolean;
  }
): Promise<{
  result: Record<string, unknown>;
  normalized_event: Record<string, unknown>;
  case_detail: CaseSummaryPayload;
}> {
  return apiRequest(
    '/api/v3/integrations/ingest',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    token
  );
}

export async function fetchEvents(
  token: string,
  filters: {
    case_id?: string;
    step_id?: string;
    event_type?: string;
    verification_status?: string;
  } = {}
): Promise<{ events: Phase3Event[] }> {
  const qs = new URLSearchParams();
  if (filters.case_id) qs.set('case_id', filters.case_id);
  if (filters.step_id) qs.set('step_id', filters.step_id);
  if (filters.event_type) qs.set('event_type', filters.event_type);
  if (filters.verification_status) qs.set('verification_status', filters.verification_status);
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return apiRequest(`/api/v3/events${suffix}`, {}, token);
}

export async function fetchAlerts(
  token: string,
  filters: { case_id?: string; status?: string } = {}
): Promise<{ alerts: Phase3Alert[] }> {
  const qs = new URLSearchParams();
  if (filters.case_id) qs.set('case_id', filters.case_id);
  if (filters.status) qs.set('status', filters.status);
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return apiRequest(`/api/v3/alerts${suffix}`, {}, token);
}

export async function updateAlertStatus(
  token: string,
  alertId: string,
  status: 'open' | 'acknowledged' | 'resolved'
): Promise<{ alert: Phase3Alert }> {
  return apiRequest(
    `/api/v3/alerts/${encodeURIComponent(alertId)}/status`,
    {
      method: 'POST',
      body: JSON.stringify({ status }),
    },
    token
  );
}

export async function fetchConfirmations(
  token: string,
  status?: string
): Promise<{ confirmations: Phase3Confirmation[] }> {
  const suffix = status ? `?status=${encodeURIComponent(status)}` : '';
  return apiRequest(`/api/v3/confirmations${suffix}`, {}, token);
}

export async function resolveConfirmation(
  token: string,
  confirmationId: string,
  accepted_record_label: 'record_a' | 'record_b',
  review_reason: string
): Promise<{ confirmation: Phase3Confirmation }> {
  return apiRequest(
    `/api/v3/confirmations/${encodeURIComponent(confirmationId)}/resolve`,
    {
      method: 'POST',
      body: JSON.stringify({ accepted_record_label, review_reason }),
    },
    token
  );
}

export async function fetchUnmappedEvents(
  token: string
): Promise<{ unmapped_events: UnmappedEventRecord[] }> {
  return apiRequest('/api/v3/unmapped', {}, token);
}

export async function reviewUnmappedEvent(
  token: string,
  unmappedId: string,
  payload: {
    review_status: 'mapped' | 'dismissed';
    mapped_step_id?: string | null;
    review_notes: string;
  }
): Promise<{ unmapped_event: UnmappedEventRecord }> {
  return apiRequest(
    `/api/v3/unmapped/${encodeURIComponent(unmappedId)}/review`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    token
  );
}

export async function fetchAuditLog(
  token: string,
  caseId?: string
): Promise<{ audit_log: AuditEntry[] }> {
  const suffix = caseId ? `?case_id=${encodeURIComponent(caseId)}` : '';
  return apiRequest(`/api/v3/audit${suffix}`, {}, token);
}

export async function fetchIntegrationSpecs(
  token: string
): Promise<IntegrationSpecsResponse> {
  return apiRequest('/api/v3/integrations/spec', {}, token);
}

export async function streamPhase3Updates(
  token: string,
  onHeartbeat: (payload: StreamHeartbeatPayload) => void,
  signal: AbortSignal
): Promise<void> {
  const response = await fetch(`${getApiBase()}/api/v3/stream`, {
    method: 'GET',
    headers: {
      Accept: 'text/event-stream',
      Authorization: `Bearer ${token}`,
    },
    signal,
  });

  if (response.status === 401) {
    throw new UnauthorizedError();
  }
  if (!response.ok) {
    throw new Error(`Real-time stream failed (HTTP ${response.status})`);
  }
  if (!response.body) {
    throw new Error('Streaming response body unavailable');
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    let sepIdx = buffer.indexOf('\n\n');
    while (sepIdx !== -1) {
      const block = buffer.slice(0, sepIdx);
      buffer = buffer.slice(sepIdx + 2);
      const dataLines = block
        .split('\n')
        .filter((line) => line.startsWith('data: '))
        .map((line) => line.slice('data: '.length));
      if (dataLines.length > 0) {
        const parsed = JSON.parse(dataLines.join('\n')) as StreamHeartbeatPayload;
        onHeartbeat(parsed);
      }
      sepIdx = buffer.indexOf('\n\n');
    }
  }
}
