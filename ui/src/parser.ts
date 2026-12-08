import type { AlertSeverity, BackendStepStatus } from './status';

export class ApiParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ApiParseError';
  }
}

export interface OrganViewModel {
  organ_id: string;
  organ_type: string;
  procurement_time: string;
  soft_limit_hours: number;
  hard_limit_hours: number;
  soft_deadline: string;
  hard_deadline: string;
}

export interface StepViewModel {
  step_id: string;
  name: string;
  status: BackendStepStatus;
  expected_duration_hours: number;
  depends_on: string[];
  started_at: string | null;
  completed_at: string | null;
}

export interface AlertViewModel {
  rule_id: string;
  severity: AlertSeverity;
  message: string;
  affected_steps: string[];
}

export interface JourneyViewModel {
  synthetic_data: boolean;
  decision_support_only: boolean;
  scenario: string;
  as_of: string;
  organ: OrganViewModel;
  steps: StepViewModel[];
  time_remaining_hours: number;
  projected_finish_hours: number;
  remaining_work_hours: number;
  projected_finish: string;
  alerts: AlertViewModel[];
  unmapped_event_count: number;
  event_index?: number;
  event_id?: string;
}

const VALID_STEP_STATUSES = new Set<BackendStepStatus>([
  'pending',
  'in_progress',
  'completed',
  'conflict',
]);

const VALID_SEVERITIES = new Set<AlertSeverity>(['info', 'warning', 'critical']);

function asRecord(value: unknown, path: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new ApiParseError(`Expected object for ${path}`);
  }
  return value as Record<string, unknown>;
}

function requireString(obj: Record<string, unknown>, key: string, path: string): string {
  const val = obj[key];
  if (typeof val !== 'string' || val.trim() === '') {
    throw new ApiParseError(`Missing or invalid string field: ${path}.${key}`);
  }
  return val;
}

function requireNullableString(
  obj: Record<string, unknown>,
  key: string,
  path: string
): string | null {
  if (!(key in obj)) {
    throw new ApiParseError(`Missing field: ${path}.${key}`);
  }
  const val = obj[key];
  if (val === null) {
    return null;
  }
  if (typeof val !== 'string' || val.trim() === '') {
    throw new ApiParseError(`Invalid nullable string field: ${path}.${key}`);
  }
  return val;
}

function requireFiniteNumber(obj: Record<string, unknown>, key: string, path: string): number {
  const val = obj[key];
  if (typeof val !== 'number' || !Number.isFinite(val)) {
    throw new ApiParseError(`Missing or invalid number field: ${path}.${key}`);
  }
  return val;
}

function requireBoolean(obj: Record<string, unknown>, key: string, path: string): boolean {
  const val = obj[key];
  if (typeof val !== 'boolean') {
    throw new ApiParseError(`Missing or invalid boolean field: ${path}.${key}`);
  }
  return val;
}

function requireStringArray(obj: Record<string, unknown>, key: string, path: string): string[] {
  const val = obj[key];
  if (!Array.isArray(val) || !val.every((item) => typeof item === 'string')) {
    throw new ApiParseError(`Missing or invalid string array field: ${path}.${key}`);
  }
  return val;
}

export function parseScenariosResponse(raw: unknown): string[] {
  const root = asRecord(raw, 'scenariosResponse');
  const scenarios = requireStringArray(root, 'scenarios', 'scenariosResponse');
  if (scenarios.length === 0) {
    throw new ApiParseError('scenariosResponse.scenarios must not be empty');
  }
  return scenarios;
}

export function parseJourneySnapshot(raw: unknown): JourneyViewModel {
  const root = asRecord(raw, 'journey');

  const synthetic_data = requireBoolean(root, 'synthetic_data', 'journey');
  const decision_support_only = requireBoolean(root, 'decision_support_only', 'journey');
  const scenario = requireString(root, 'scenario', 'journey');
  const as_of = requireString(root, 'as_of', 'journey');

  const organRaw = asRecord(root.organ, 'journey.organ');
  const organ: OrganViewModel = {
    organ_id: requireString(organRaw, 'organ_id', 'journey.organ'),
    organ_type: requireString(organRaw, 'organ_type', 'journey.organ'),
    procurement_time: requireString(organRaw, 'procurement_time', 'journey.organ'),
    soft_limit_hours: requireFiniteNumber(organRaw, 'soft_limit_hours', 'journey.organ'),
    hard_limit_hours: requireFiniteNumber(organRaw, 'hard_limit_hours', 'journey.organ'),
    soft_deadline: requireString(organRaw, 'soft_deadline', 'journey.organ'),
    hard_deadline: requireString(organRaw, 'hard_deadline', 'journey.organ'),
  };

  if (!Array.isArray(root.steps) || root.steps.length === 0) {
    throw new ApiParseError('Missing or empty array field: journey.steps');
  }

  const steps: StepViewModel[] = root.steps.map((rawStep, idx) => {
    const stepPath = `journey.steps[${idx}]`;
    const stepObj = asRecord(rawStep, stepPath);
    const statusStr = requireString(stepObj, 'status', stepPath) as BackendStepStatus;
    if (!VALID_STEP_STATUSES.has(statusStr)) {
      throw new ApiParseError(`Invalid step status '${statusStr}' at ${stepPath}.status`);
    }
    return {
      step_id: requireString(stepObj, 'step_id', stepPath),
      name: requireString(stepObj, 'name', stepPath),
      status: statusStr,
      expected_duration_hours: requireFiniteNumber(stepObj, 'expected_duration_hours', stepPath),
      depends_on: requireStringArray(stepObj, 'depends_on', stepPath),
      started_at: requireNullableString(stepObj, 'started_at', stepPath),
      completed_at: requireNullableString(stepObj, 'completed_at', stepPath),
    };
  });

  if (!Array.isArray(root.alerts)) {
    throw new ApiParseError('Missing or invalid array field: journey.alerts');
  }

  const alerts: AlertViewModel[] = root.alerts.map((rawAlert, idx) => {
    const alertPath = `journey.alerts[${idx}]`;
    const alertObj = asRecord(rawAlert, alertPath);
    const severityStr = requireString(alertObj, 'severity', alertPath) as AlertSeverity;
    if (!VALID_SEVERITIES.has(severityStr)) {
      throw new ApiParseError(`Invalid alert severity '${severityStr}' at ${alertPath}.severity`);
    }
    return {
      rule_id: requireString(alertObj, 'rule_id', alertPath),
      severity: severityStr,
      message: requireString(alertObj, 'message', alertPath),
      affected_steps: requireStringArray(alertObj, 'affected_steps', alertPath),
    };
  });

  const time_remaining_hours = requireFiniteNumber(root, 'time_remaining_hours', 'journey');
  const projected_finish_hours = requireFiniteNumber(root, 'projected_finish_hours', 'journey');
  const remaining_work_hours = requireFiniteNumber(root, 'remaining_work_hours', 'journey');
  const projected_finish = requireString(root, 'projected_finish', 'journey');
  const unmapped_event_count = requireFiniteNumber(root, 'unmapped_event_count', 'journey');

  const result: JourneyViewModel = {
    synthetic_data,
    decision_support_only,
    scenario,
    as_of,
    organ,
    steps,
    time_remaining_hours,
    projected_finish_hours,
    remaining_work_hours,
    projected_finish,
    alerts,
    unmapped_event_count,
  };

  if ('event_index' in root && root.event_index !== undefined) {
    result.event_index = requireFiniteNumber(root, 'event_index', 'journey');
  }
  if ('event_id' in root && root.event_id !== undefined) {
    result.event_id = requireString(root, 'event_id', 'journey');
  }

  return result;
}
