import { MotionConfig } from 'framer-motion';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { fetchJourney, fetchScenarios, streamScenarioEvents } from './api';
import { StatusIcon } from './components/StatusIcon';
import type { JourneyViewModel } from './parser';
import { AlertPanel } from './screens/AlertPanel';
import {
  ConfirmationQueue,
  type ObservedConflictDetails,
} from './screens/ConfirmationQueue';
import { JourneyView } from './screens/JourneyView';
import { Timeline, type TimelineEntry } from './screens/Timeline';

type ActiveTab = 'overview' | 'journey' | 'alerts' | 'confirmations' | 'timeline';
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

        if (!changedStatus && !changedStart && !changedComp) {
          continue;
        }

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
          } else {
            existing[0] = { source: s1, timestamp: existing[0].timestamp };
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
          stepTimestamps[step.step_id] = [
            { source, timestamp: step.completed_at ?? curr.as_of },
          ];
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

export function App() {
  const [scenarios, setScenarios] = useState<string[]>([]);
  const [selectedScenario, setSelectedScenario] = useState<string>('');
  const [activeTab, setActiveTab] = useState<ActiveTab>('overview');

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

  // Load scenario list on mount
  useEffect(() => {
    const controller = new AbortController();
    fetchScenarios(controller.signal)
      .then((list) => {
        setScenarios(list);
        const params = new URLSearchParams(window.location.search);
        const requested = params.get('scenario');
        const initial = requested && list.includes(requested) ? requested : list[0];
        setSelectedScenario(initial);
      })
      .catch((err) => {
        if ((err as Error).name !== 'AbortError') {
          setLoadError((err as Error).message);
          setIsLoadingInitial(false);
        }
      });

    return () => controller.abort();
  }, []);

  // Load /journey/{scenario} whenever selectedScenario changes
  useEffect(() => {
    if (!selectedScenario) return;
    void loadScenarioInitial(selectedScenario);
    return () => stopStream();
  }, [selectedScenario, loadScenarioInitial, stopStream]);

  // Advance playback frame timer while playing
  useEffect(() => {
    if (playbackState !== 'playing') return;

    const timer = window.setInterval(() => {
      setPlaybackCursor((prev) => {
        const next = prev + 1;
        if (next < bufferedFrames.length) {
          return next;
        }
        return prev;
      });
    }, 260);

    return () => window.clearInterval(timer);
  }, [playbackState, bufferedFrames.length]);

  const startStreamAndPlay = useCallback(
    async (mode: 'play' | 'step') => {
      if (!selectedScenario) return;
      setStreamError(null);

      // If frames already buffered, control cursor directly
      if (bufferedFrames.length > 0) {
        if (mode === 'step') {
          setPlaybackState('paused');
          setPlaybackCursor((prev) => {
            const next = prev + 1;
            return next < bufferedFrames.length ? next : prev;
          });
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
            if (frames.length === 1) {
              setPlaybackCursor(0);
            }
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

  const handlePause = useCallback(() => {
    setPlaybackState('paused');
  }, []);

  const handleReset = useCallback(() => {
    if (!selectedScenario) return;
    void loadScenarioInitial(selectedScenario);
  }, [selectedScenario, loadScenarioInitial]);

  const handleConfirmLocal = useCallback((stepId: string) => {
    const stamp = new Date().toISOString();
    setLocallyConfirmedSteps((prev) => ({
      ...prev,
      [stepId]: stamp,
    }));
  }, []);

  // Mark playback completed when cursor reaches final frame after stream finished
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

  const activeConflictCount = currentJourney
    ? currentJourney.steps.filter(
        (s) => s.status === 'conflict' && !locallyConfirmedSteps[s.step_id]
      ).length
    : 0;

  const criticalAlertCount = currentJourney
    ? currentJourney.alerts.filter((a) => a.severity === 'critical').length
    : 0;

  return (
    <MotionConfig reducedMotion="user">
      <div className="app-shell">
        <header className="top-bar">
          <div className="brand-block">
            <span className="brand-eyebrow">Decision Support Prototype · Synthetic Data</span>
            <h1 className="brand-title">Organ Transplant Step Timing Monitor</h1>
          </div>

          <div className="controls-row">
            <div className="scenario-select-wrap">
              <label htmlFor="scenario-select" className="control-label">
                Scenario
              </label>
              <select
                id="scenario-select"
                data-testid="scenario-select"
                className="scenario-select"
                value={selectedScenario}
                onChange={(e) => setSelectedScenario(e.target.value)}
                disabled={scenarios.length === 0}
              >
                {scenarios.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            </div>

            <div className="playback-group" role="group" aria-label="Scenario playback controls">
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
                onClick={handlePause}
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
                onClick={handleReset}
                disabled={!selectedScenario}
              >
                Reset
              </button>
            </div>
          </div>
        </header>

        <nav className="nav-tabs" aria-label="Dashboard screens">
          <button
            type="button"
            className={`nav-tab ${activeTab === 'overview' ? 'active' : ''}`}
            data-testid="tab-overview"
            onClick={() => setActiveTab('overview')}
          >
            Overview (Journey &amp; Alerts)
          </button>
          <button
            type="button"
            className={`nav-tab ${activeTab === 'journey' ? 'active' : ''}`}
            data-testid="tab-journey"
            onClick={() => setActiveTab('journey')}
          >
            Journey View
          </button>
          <button
            type="button"
            className={`nav-tab ${activeTab === 'alerts' ? 'active' : ''}`}
            data-testid="tab-alerts"
            onClick={() => setActiveTab('alerts')}
          >
            Alert Panel
            <span className={`tab-count ${criticalAlertCount > 0 ? 'critical' : ''}`}>
              {currentJourney?.alerts.length ?? 0}
            </span>
          </button>
          <button
            type="button"
            className={`nav-tab ${activeTab === 'confirmations' ? 'active' : ''}`}
            data-testid="tab-confirmations"
            onClick={() => setActiveTab('confirmations')}
          >
            Confirmation Queue
            <span className={`tab-count ${activeConflictCount > 0 ? 'conflict' : ''}`}>
              {activeConflictCount}
            </span>
          </button>
          <button
            type="button"
            className={`nav-tab ${activeTab === 'timeline' ? 'active' : ''}`}
            data-testid="tab-timeline"
            onClick={() => setActiveTab('timeline')}
          >
            Timeline
            <span className="tab-count">{timelineEntries.length}</span>
          </button>
        </nav>

        {(loadError || streamError) && (
          <div className="error-banner" role="alert" data-testid="stream-error-banner">
            <div>
              <strong>{loadError ? 'API Load Error:' : 'Stream Error:'}</strong>{' '}
              <span>{loadError ?? streamError}</span>
            </div>
            <button
              type="button"
              className="btn btn-danger"
              data-testid="retry-btn"
              onClick={() => {
                if (loadError && selectedScenario) {
                  void loadScenarioInitial(selectedScenario);
                } else {
                  void startStreamAndPlay('play');
                }
              }}
            >
              <StatusIcon name="breach" />
              <span>Retry</span>
            </button>
          </div>
        )}

        {currentJourney && (
          <section className="live-strip" aria-label="Live timing metrics">
            <div className="metric-card">
              <span className="metric-label">Time Remaining</span>
              <span className="metric-value display-number" data-testid="metric-time-remaining">
                {currentJourney.time_remaining_hours.toFixed(2)}h
              </span>
              <span className="metric-sub">
                Hard limit: {currentJourney.organ.hard_limit_hours.toFixed(1)}h
              </span>
            </div>

            <div className="metric-card">
              <span className="metric-label">Projected Finish vs Limit</span>
              <span className="metric-value display-number" data-testid="metric-projected-finish">
                {currentJourney.projected_finish_hours.toFixed(2)}h /{' '}
                {currentJourney.organ.hard_limit_hours.toFixed(1)}h
              </span>
              <span className="metric-sub">
                Remaining work: {currentJourney.remaining_work_hours.toFixed(2)}h
              </span>
            </div>

            <div className="metric-card">
              <span className="metric-label">Playback Status</span>
              <span className="metric-value display-number" data-testid="playback-state">
                {playbackState}
              </span>
              <span className="metric-sub">
                {playbackCursor >= 0
                  ? `Frame ${playbackCursor + 1} of ${bufferedFrames.length}`
                  : 'Initial scenario snapshot'}
              </span>
            </div>

            <div className="metric-card">
              <span className="metric-label">Active Alerts / Conflicts</span>
              <span className="metric-value display-number">
                {currentJourney.alerts.length} / {activeConflictCount}
              </span>
              <span className="metric-sub">
                Unmapped events: {currentJourney.unmapped_event_count}
              </span>
            </div>
          </section>
        )}

        <main className="main-workspace">
          {isLoadingInitial && !currentJourney ? (
            <div className="screen-panel">
              <div className="empty-state">Loading scenario from read-only API...</div>
            </div>
          ) : !currentJourney ? (
            <div className="screen-panel">
              <div className="empty-state">
                No journey snapshot available. Check backend connection and retry.
              </div>
            </div>
          ) : activeTab === 'overview' ? (
            <div className="overview-grid">
              <JourneyView
                journey={currentJourney}
                locallyConfirmedSteps={locallyConfirmedSteps}
              />
              <AlertPanel alerts={currentJourney.alerts} />
            </div>
          ) : activeTab === 'journey' ? (
            <JourneyView
              journey={currentJourney}
              locallyConfirmedSteps={locallyConfirmedSteps}
            />
          ) : activeTab === 'alerts' ? (
            <AlertPanel alerts={currentJourney.alerts} />
          ) : activeTab === 'confirmations' ? (
            <ConfirmationQueue
              journey={currentJourney}
              observedConflicts={observedConflicts}
              locallyConfirmedSteps={locallyConfirmedSteps}
              onConfirmLocal={handleConfirmLocal}
            />
          ) : (
            <Timeline
              entries={timelineEntries}
              unmappedCount={currentJourney.unmapped_event_count}
            />
          )}
        </main>

        <footer className="global-footer" data-testid="global-footer">
          Synthetic data, decision support only · Does not allocate organs, predict outcomes, or
          act on hospital systems
        </footer>
      </div>
    </MotionConfig>
  );
}
