import { describe, expect, it } from 'vitest';
import { ApiParseError, parseJourneySnapshot, parseScenariosResponse } from './parser';

const VALID_JOURNEY = {
  synthetic_data: true,
  decision_support_only: true,
  scenario: 'S3_transport_delay',
  as_of: '2026-01-01T12:45:00+00:00',
  organ: {
    organ_id: 'ORG-S3-HEART',
    organ_type: 'heart',
    procurement_time: '2026-01-01T08:00:00+00:00',
    soft_limit_hours: 3.0,
    hard_limit_hours: 4.0,
    soft_deadline: '2026-01-01T11:00:00+00:00',
    hard_deadline: '2026-01-01T12:00:00+00:00',
  },
  steps: [
    {
      step_id: 'compatibility_testing',
      name: 'Compatibility Testing',
      status: 'completed',
      expected_duration_hours: 1.5,
      depends_on: [],
      started_at: '2026-01-01T08:06:00+00:00',
      completed_at: '2026-01-01T09:12:00+00:00',
    },
  ],
  time_remaining_hours: -0.75,
  projected_finish_hours: 7.25,
  remaining_work_hours: 2.5,
  projected_finish: '2026-01-01T15:15:00+00:00',
  alerts: [
    {
      rule_id: 'PROJECTED_BREACH',
      severity: 'critical',
      message: 'Projected finish 7.2h exceeds hard limit 4.0h by 3.2h.',
      affected_steps: ['compatibility_testing'],
    },
  ],
  unmapped_event_count: 0,
};

describe('Strict API JSON parser', () => {
  it('parses valid scenarios and journey payloads', () => {
    expect(parseScenariosResponse({ scenarios: ['S1_on_time', 'S3_transport_delay'] })).toEqual([
      'S1_on_time',
      'S3_transport_delay',
    ]);

    const model = parseJourneySnapshot(VALID_JOURNEY);
    expect(model.scenario).toBe('S3_transport_delay');
    expect(model.organ.hard_limit_hours).toBe(4.0);
    expect(model.alerts[0].rule_id).toBe('PROJECTED_BREACH');
  });

  it('rejects missing or invalid fields instead of guessing defaults', () => {
    const missingTime = { ...VALID_JOURNEY };
    delete (missingTime as Record<string, unknown>).time_remaining_hours;
    expect(() => parseJourneySnapshot(missingTime)).toThrow(ApiParseError);

    const badStepStatus = {
      ...VALID_JOURNEY,
      steps: [{ ...VALID_JOURNEY.steps[0], status: 'unknown_status' }],
    };
    expect(() => parseJourneySnapshot(badStepStatus)).toThrow(ApiParseError);

    const badAlertSeverity = {
      ...VALID_JOURNEY,
      alerts: [{ ...VALID_JOURNEY.alerts[0], severity: 'fatal' }],
    };
    expect(() => parseJourneySnapshot(badAlertSeverity)).toThrow(ApiParseError);

    expect(() => parseScenariosResponse({ scenarios: [] })).toThrow(ApiParseError);
  });
});
