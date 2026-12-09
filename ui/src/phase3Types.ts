export type UserRole = 'coordinator' | 'clinical_staff' | 'reviewer';

export type ConnectionMode = 'simulated' | 'live' | 'unavailable';

export type Phase3StepStatus =
  | 'pending'
  | 'in_progress'
  | 'completed'
  | 'delayed'
  | 'conflict';

export interface AuthUser {
  id?: number;
  username: string;
  full_name: string;
  role: UserRole;
  department: string;
}

export interface DemoAccount {
  username: string;
  password: string;
  role: UserRole;
  label: string;
}

export interface LoginResponse {
  synthetic_demo_auth: boolean;
  safety_boundary: string;
  token: string;
  expires_at: string;
  user: AuthUser;
}

export interface CaseRecord {
  case_id: string;
  organ_id: string;
  organ_type: string;
  procurement_time: string;
  soft_limit_hours: number;
  hard_limit_hours: number;
  connection_mode: ConnectionMode;
  connection_error: string | null;
  last_sync_at: string | null;
  latest_event_summary: string | null;
  status: string;
  created_at: string;
  updated_at: string;
}

export interface CaseStep {
  id: number;
  case_id: string;
  step_id: string;
  name: string;
  step_order: number;
  expected_duration_hours: number;
  depends_on: string[];
  status: Phase3StepStatus;
  started_at: string | null;
  completed_at: string | null;
  expected_completion_at: string | null;
  reporting_source: string;
  delay_minutes: number;
  notes: string | null;
}

export interface TimingSnapshot {
  server_time_utc: string;
  procurement_time_utc: string;
  soft_limit_hours: number;
  hard_limit_hours: number;
  soft_deadline_utc: string;
  hard_deadline_utc: string;
  projected_completion_utc: string;
  remaining_to_hard_seconds: number;
  remaining_to_projected_seconds: number;
  deviation_from_soft_seconds: number;
  deviation_from_hard_seconds: number;
  elapsed_hours: number;
  remaining_work_hours: number;
  is_case_completed: boolean;
  soft_limit_exceeded: boolean;
  hard_limit_exceeded: boolean;
  completed_steps: string[];
  active_steps: string[];
  delayed_steps: string[];
  pending_steps: string[];
  conflict_steps: string[];
  step_projected_completion_utc: Record<string, string>;
}

export interface Phase3Event {
  id: number;
  event_id: string;
  case_id: string;
  organ_id: string;
  step_id: string | null;
  department: string;
  source: string;
  source_event_type: string;
  occurred_at: string;
  received_at: string;
  verification_status: string;
  is_simulated: boolean;
  payload: Record<string, unknown>;
}

export interface Phase3Alert {
  alert_id: string;
  dedup_key: string;
  rule_id: string;
  severity: 'info' | 'warning' | 'critical';
  case_id: string;
  step_id: string | null;
  reason: string;
  status: 'open' | 'acknowledged' | 'resolved';
  created_at: string;
  updated_at: string;
  resolved_at: string | null;
  acknowledged_by: string | null;
}

export interface Phase3Confirmation {
  confirmation_id: string;
  case_id: string;
  step_id: string | null;
  conflict_type: string;
  difference_summary: string;
  record_a: Record<string, unknown>;
  record_b: Record<string, unknown>;
  status: 'pending' | 'resolved';
  accepted_record_label: 'record_a' | 'record_b' | null;
  reviewer_username: string | null;
  reviewer_role: string | null;
  review_reason: string | null;
  created_at: string;
  reviewed_at: string | null;
}

export interface UnmappedEventRecord {
  unmapped_id: string;
  event_id: string;
  case_id: string;
  organ_id: string;
  source: string;
  source_event_type: string;
  occurred_at: string;
  received_at: string;
  payload: Record<string, unknown>;
  review_status: 'pending_review' | 'mapped' | 'dismissed';
  mapped_step_id: string | null;
  reviewed_by: string | null;
  review_notes: string | null;
  reviewed_at: string | null;
}

export interface AuditEntry {
  audit_id: string;
  timestamp: string;
  actor_username: string;
  actor_role: string;
  action: string;
  case_id: string | null;
  entity_type: string;
  entity_id: string | null;
  details: Record<string, unknown>;
}

export interface CaseSummaryPayload {
  case: CaseRecord;
  steps: CaseStep[];
  timing: TimingSnapshot;
  active_alerts_count: number;
  pending_confirmations_count: number;
  events: Phase3Event[];
  data_source_label: 'SIMULATED DATA' | 'LIVE-CONNECTED DATA' | 'CONNECTION UNAVAILABLE';
}

export interface CaseDetailPayload extends CaseSummaryPayload {
  safety_boundary: string;
  alerts: Phase3Alert[];
  confirmations: Phase3Confirmation[];
  unmapped_events: UnmappedEventRecord[];
  audit: AuditEntry[];
}

export interface IntegrationContract {
  system: string;
  protocol: string;
  sample_payload: Record<string, unknown>;
}

export interface IntegrationSpecsResponse {
  status: string;
  safety_boundary: string;
  interfaces: IntegrationContract[];
}

export interface StreamHeartbeatPayload {
  tick: number;
  server_time_utc: string;
  viewer: string;
  cases: CaseSummaryPayload[];
}
