import React from 'react';
import { StatusIcon } from '../components/StatusIcon';
import { STATUS_META } from '../status';

export interface TimelineEntry {
  event_index: number;
  event_id: string;
  occurred_at: string;
  source: string;
  event_type: string;
  unmapped: boolean;
  unmapped_event_count: number;
}

interface TimelineProps {
  entries: TimelineEntry[];
  unmappedCount: number;
}

export function Timeline({ entries, unmappedCount }: TimelineProps) {
  return (
    <section className="screen-panel" aria-label="Event timeline" data-testid="timeline-view">
      <div className="screen-header">
        <div>
          <h2 className="screen-title">Event Stream Timeline</h2>
          <p className="screen-subtitle">
            Ordered stream events as received from /stream/&#123;scenario&#125;
          </p>
        </div>
        <span className="tab-count">
          {entries.length} events · {unmappedCount} unmapped
        </span>
      </div>

      {entries.length === 0 ? (
        <div className="empty-state">
          Press <strong>Play</strong> or <strong>Step forward</strong> to stream events in order.
        </div>
      ) : (
        <div className="timeline-list">
          {entries.map((entry) => (
            <article key={`${entry.event_index}-${entry.event_id}`} className="timeline-item">
              <div className="screen-header">
                <div className="alert-rule">
                  <span className="display-number">#{entry.event_index}</span>
                  <span>{entry.event_id}</span>
                </div>
                <span
                  className={`status-badge ${
                    entry.unmapped ? STATUS_META.at_risk.cssClass : STATUS_META.in_progress.cssClass
                  }`}
                >
                  <StatusIcon name={entry.unmapped ? 'warning' : 'clock'} />
                  <span>{entry.unmapped ? 'Unmapped Event' : 'Streamed Update'}</span>
                </span>
              </div>
              <div className="conflict-sources">
                <div className="source-box">
                  <div className="summary-key">Source</div>
                  <div className="summary-val">{entry.source}</div>
                </div>
                <div className="source-box">
                  <div className="summary-key">Event Type / Transition</div>
                  <div className="summary-val">{entry.event_type}</div>
                </div>
                <div className="source-box">
                  <div className="summary-key">Occurred At (UTC)</div>
                  <div className="summary-val">{entry.occurred_at}</div>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      <footer className="screen-footer">
        <span>Operational decision-support only</span>
        <span>Unmapped events retained in count: {unmappedCount}</span>
      </footer>
    </section>
  );
}
