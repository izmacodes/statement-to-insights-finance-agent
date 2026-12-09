import { default as React, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { fetchJourney, fetchScenarios, streamScenarioEvents } from '../api';
import { StatusIcon } from '../components/StatusIcon';
import type { JourneyViewModel } from '../parser';
import { AlertPanel } from './AlertPanel';
import { ConfirmationQueue, type ObservedConflictDetails } from './ConfirmationQueue';
import { JourneyView } from './JourneyView';
import { Timeline, type TimelineEntry } from './Timeline';

type SubTab = 'overview' | 'journey' | 'alerts' | 'confirmations' | 'timeline';
type PlaybackState = 'idle' | 'playing' | 'paused' | 'completed' | 'error';

const DEFAULT_SOURCE_HINT: Record<string, string> = {
  compatibility_testing: 'lab_analyser',
  theatre_booking: 'theatre_schedule',
  transport: 'courier_gps',
  hospital_arrival: 'hospital_records',
  surgery: 'theatre_schedule',
};

function deriveTimelineAndConflicts(frames: JourneyViewModel[]): {
  entries: TimelineEntry[];
  conflicts: Record<string, ObservedConflictDetails>;
} {
  const entries: TimelineEntry[] = [];
  const stepTimestamps: Record<string, Array<{ source: string; timestamp: string }>> = {};
  const conflicts: Record<string, ObservedConflictDetails> = {};

  for (let i = 0; i < frames.length; i += 1) {
    const curr = frames[i];
    const prev = i > 0 ? frames[i - 1] : null;
    const prevUnmapped = prev?.unmapped_event_count ?? 0;
    const isUnmapped = curr.unmapped_event_count > prevUnmapped;

    let source = 'system';
    let eventType = 'state_update';

    if (isUnmapped) {
      source = 'unmapped_source';
      eventType = 'unmapped_event_retained';
    } else {
      for (const step of curr.steps) {
        const prevStep = prev?.steps.find((s) => s.step_id === step.step_id);
        const changedStatus = !prevStep || prevStep.status !== step.status;
        const changedStart = prevStep?.started_at !== step.started_at && step.started_at !== null;
        const changedComp =
          prevStep?.completed_at !== step.completed_at && step.completed_at !== null;

        if (!changedStatus && !changedStart && !changedComp) continue;

        if (step.status === 'conflict') {
          const r3 = curr.alerts.find(
            (a) => a.rule_id === 'R3_CONFLICT' && a.affected_steps.includes(step.step_id)
          );
          const srcMatch = r3?.message.match(/from\s+([^\s]+)\s+and\s+([^\s(]+)/i);
          const gapMatch = r3?.message.match(/\(gap\s+([^>\s)]+)/i);
          const s1 = srcMatch?.[1] ?? DEFAULT_SOURCE_HINT[step.step_id] ?? 'source_1';
          const s2 = srcMatch?.[2] ?? 'hospital_records';
          source = s2;
          eventType = `${step.step_id}: conflict`;

          const existing = stepTimestamps[step.step_id] ?? [];
          if (existing.length === 0) {
            existing.push({ source: s1, timestamp: prevStep?.completed_at ?? curr.as_of });
          }
          existing.push({ source: s2, timestamp: curr.as_of });
          stepTimestamps[step.step_id] = existing;

          conflicts[step.step_id] = {
            sources: [s1, s2],
            timestamps: existing.slice(0, 2),
            gapLabel: gapMatch?.[1] ?? 'Conflict detected',
          };
          break;
        }

        if (step.status === 'completed' && (changedStatus || changedComp)) {
          source = DEFAULT_SOURCE_HINT[step.step_id] ?? 'adapter';
          eventType = `${step.step_id}: completed`;
          stepTimestamps[step.step_id] = [{ source, timestamp: step.completed_at ?? curr.as_of }];
          break;
        }

        if (step.status === 'in_progress' && (changedStatus || changedStart)) {
          source = DEFAULT_SOURCE_HINT[step.step_id] ?? 'adapter';
          eventType = `${step.step_id}: started`;
          break;
        }
      }
    }

    entries.push({
      event_index: curr.event_index ?? i + 1,
      event_id: curr.event_id ?? `FRAME-${i + 1}`,
      occurred_at: curr.as_of,
      source,
      event_type: eventType,
      unmapped: isUnmapped,
      unmapped_event_count: curr.unmapped_event_count,
    });
  }

  return { entries, conflicts };
}

export function Phase2ScenarioSandbox() {
  const [scenarios, setScenarios] = useState<string[]>([]);
  const [selectedScenario, setSelectedScenario] = useState<string>('');
  const [subTab, setSubTab] = useState<SubTab>('overview');
  const [initialJourney, setInitialJourney] = useState<JourneyViewModel | null>(null);
  const [bufferedFrames, setBufferedFrames] = useState<JourneyViewModel[]>([]);
  const [playbackCursor, setPlaybackCursor] = useState<number>(-1);
  const [playbackState, setPlaybackState] = useState<PlaybackState>('idle');
  const [streamDone, setStreamDone] = useState<boolean>(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [isLoadingInitial, setIsLoadingInitial] = useState<boolean>(true);
  const [locallyConfirmedSteps, setLocallyConfirmedSteps] = useState<Record<string, string>>({});

  const streamAbortRef = useRef<AbortController | null>(null);

  const stopStream = useCallback(() => {
    if (streamAbortRef.current) {
      streamAbortRef.current.abort();
      streamAbortRef.current = null;
    }
  }, []);

  const loadScenarioInitial = useCallback(
    async (scenario: string) => {
      stopStream();
      setIsLoadingInitial(true);
      setLoadError(null);
      setStreamError(null);
      setBufferedFrames([]);
      setPlaybackCursor(-1);
      setPlaybackState('idle');
      setStreamDone(false);
      setLocallyConfirmedSteps({});

      const controller = new AbortController();
      streamAbortRef.current = controller;
      try {
        const snapshot = await fetchJourney(scenario, controller.signal);
        setInitialJourney(snapshot);
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          setInitialJourney(null);
          setLoadError((err as Error).message);
        }
      } finally {
        setIsLoadingInitial(false);
      }
    },
    [stopStream]
  );

  useEffect(() => {
    const controller = new AbortController();
    fetchScenarios(controller.signal)
      .then((list) => {
        setScenarios(list);
        setSelectedScenario(list[0]);
      })
      .catch((err) => {
        if ((err as Error).name !== 'AbortError') {
          setLoadError((err as Error).message);
          setIsLoadingInitial(false);
        }
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!selectedScenario) return;
    void loadScenarioInitial(selectedScenario);
    return () => stopStream();
  }, [selectedScenario, loadScenarioInitial, stopStream]);

  useEffect(() => {
    if (playbackState !== 'playing') return;
    const timer = window.setInterval(() => {
      setPlaybackCursor((prev) => (prev + 1 < bufferedFrames.length ? prev + 1 : prev));
    }, 260);
    return () => window.clearInterval(timer);
  }, [playbackState, bufferedFrames.length]);

  useEffect(() => {
    if (
      playbackState === 'playing' &&
      streamDone &&
      bufferedFrames.length > 0 &&
      playbackCursor >= bufferedFrames.length - 1
    ) {
      setPlaybackState('completed');
    }
  }, [playbackState, streamDone, bufferedFrames.length, playbackCursor]);

  const startStreamAndPlay = useCallback(
    async (mode: 'play' | 'step') => {
      if (!selectedScenario) return;
      setStreamError(null);
      if (bufferedFrames.length > 0) {
        if (mode === 'step') {
          setPlaybackState('paused');
          setPlaybackCursor((prev) => (prev + 1 < bufferedFrames.length ? prev + 1 : prev));
          return;
        }
        setPlaybackCursor((prev) => (prev >= bufferedFrames.length - 1 ? 0 : Math.max(0, prev)));
        setPlaybackState('playing');
        return;
      }

      stopStream();
      const controller = new AbortController();
      streamAbortRef.current = controller;
      setBufferedFrames([]);
      setPlaybackCursor(-1);
      setStreamDone(false);
      setPlaybackState(mode === 'play' ? 'playing' : 'paused');

      try {
        const frames: JourneyViewModel[] = [];
        await streamScenarioEvents(
          selectedScenario,
          (snapshot) => {
            frames.push(snapshot);
            setBufferedFrames([...frames]);
            if (frames.length === 1) setPlaybackCursor(0);
          },
          controller.signal
        );
        setStreamDone(true);
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          setStreamError((err as Error).message);
          setPlaybackState('error');
        }
      } finally {
        if (streamAbortRef.current === controller) {
          streamAbortRef.current = null;
        }
      }
    },
    [selectedScenario, bufferedFrames.length, stopStream]
  );

  const currentJourney =
    playbackCursor >= 0 && playbackCursor < bufferedFrames.length
      ? bufferedFrames[playbackCursor]
      : initialJourney;

  const visibleFrames = useMemo(
    () => (playbackCursor >= 0 ? bufferedFrames.slice(0, playbackCursor + 1) : []),
    [bufferedFrames, playbackCursor]
  );

  const { entries: timelineEntries, conflicts: observedConflicts } = useMemo(
    () => deriveTimelineAndConflicts(visibleFrames),
    [visibleFrames]
  );

  return (
    <div className="phase3-stack" data-testid="scenario-sandbox-view">
      <section className="screen-panel">
        <div className="screen-header">
          <div>
            <h2 className="screen-title">Scenario Simulator (Read-Only Replay)</h2>
            <p className="screen-subtitle">
              Preserved deterministic scenario SSE replay for training &amp; regression testing.
            </p>
          </div>
          <div className="controls-row">
            <select
              data-testid="scenario-select"
              className="scenario-select"
              value={selectedScenario}
              onChange={(e) => setSelectedScenario(e.target.value)}
            >
              {scenarios.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="btn btn-primary"
              data-testid="play-btn"
              onClick={() => void startStreamAndPlay('play')}
              disabled={!selectedScenario || playbackState === 'playing'}
            >
              Play
            </button>
            <button
              type="button"
              className="btn"
              data-testid="pause-btn"
              onClick={() => setPlaybackState('paused')}
              disabled={playbackState !== 'playing'}
            >
              Pause
            </button>
            <button
              type="button"
              className="btn"
              data-testid="step-btn"
              onClick={() => void startStreamAndPlay('step')}
              disabled={!selectedScenario}
            >
              Step forward
            </button>
            <button
              type="button"
              className="btn"
              data-testid="reset-btn"
              onClick={() => selectedScenario && void loadScenarioInitial(selectedScenario)}
            >
              Reset
            </button>
          </div>
        </div>

        <nav className="nav-tabs" aria-label="Scenario replay sub-tabs" style={{ marginTop: '12px' }}>
          <button
            type="button"
            className={`nav-tab ${subTab === 'overview' ? 'active' : ''}`}
            onClick={() => setSubTab('overview')}
          >
            Overview
          </button>
          <button
            type="button"
            className={`nav-tab ${subTab === 'journey' ? 'active' : ''}`}
            onClick={() => setSubTab('journey')}
          >
            Journey View
          </button>
          <button
            type="button"
            className={`nav-tab ${subTab === 'alerts' ? 'active' : ''}`}
            onClick={() => setSubTab('alerts')}
          >
            Alerts ({currentJourney?.alerts.length ?? 0})
          </button>
          <button
            type="button"
            className={`nav-tab ${subTab === 'confirmations' ? 'active' : ''}`}
            onClick={() => setSubTab('confirmations')}
          >
            Demo Confirmations
          </button>
          <button
            type="button"
            className={`nav-tab ${subTab === 'timeline' ? 'active' : ''}`}
            onClick={() => setSubTab('timeline')}
          >
            Replay Timeline ({timelineEntries.length})
          </button>
        </nav>

        {(loadError || streamError) && (
          <div className="error-banner" role="alert" style={{ marginTop: '12px' }}>
            <div>
              <strong>{loadError ? 'API Load Error:' : 'Stream Error:'}</strong>{' '}
              <span>{loadError ?? streamError}</span>
            </div>
            <button
              type="button"
              className="btn btn-danger"
              onClick={() =>
                loadError && selectedScenario
                  ? void loadScenarioInitial(selectedScenario)
                  : void startStreamAndPlay('play')
              }
            >
              <StatusIcon name="breach" />
              <span>Retry</span>
            </button>
          </div>
        )}
      </section>

      {isLoadingInitial && !currentJourney ? (
        <div className="screen-panel">
          <div className="empty-state">Loading scenario from read-only API...</div>
        </div>
      ) : !currentJourney ? (
        <div className="screen-panel">
          <div className="empty-state">No journey snapshot available.</div>
        </div>
      ) : subTab === 'overview' ? (
        <div className="overview-grid">
          <JourneyView
            journey={currentJourney}
            locallyConfirmedSteps={locallyConfirmedSteps}
          />
          <AlertPanel alerts={currentJourney.alerts} />
        </div>
      ) : subTab === 'journey' ? (
        <JourneyView
          journey={currentJourney}
          locallyConfirmedSteps={locallyConfirmedSteps}
        />
      ) : subTab === 'alerts' ? (
        <AlertPanel alerts={currentJourney.alerts} />
      ) : subTab === 'confirmations' ? (
        <ConfirmationQueue
          journey={currentJourney}
          observedConflicts={observedConflicts}
          locallyConfirmedSteps={locallyConfirmedSteps}
          onConfirmLocal={(stepId) =>
            setLocallyConfirmedSteps((p) => ({ ...p, [stepId]: new Date().toISOString() }))
          }
        />
      ) : (
        <Timeline
          entries={timelineEntries}
          unmappedCount={currentJourney.unmapped_event_count}
        />
      )}
    </div>
  );
}
