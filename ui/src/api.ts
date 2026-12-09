import {
  type JourneyViewModel,
  parseJourneySnapshot,
  parseScenariosResponse,
} from './parser';

export function getApiBase(): string {
  const configured = import.meta.env.VITE_API_BASE;
  if (typeof configured === 'string' && configured.trim() !== '') {
    return configured.trim().replace(/\/+$/, '');
  }
  if (typeof window !== 'undefined' && window.location?.origin) {
    return '';
  }
  return 'http://127.0.0.1:8000';
}

export async function fetchScenarios(signal?: AbortSignal): Promise<string[]> {
  const response = await fetch(`${getApiBase()}/scenarios`, {
    method: 'GET',
    signal,
  });
  if (!response.ok) {
    throw new Error(`Failed to load scenarios (HTTP ${response.status})`);
  }
  const json: unknown = await response.json();
  return parseScenariosResponse(json);
}

export async function fetchJourney(
  scenario: string,
  signal?: AbortSignal
): Promise<JourneyViewModel> {
  const response = await fetch(
    `${getApiBase()}/journey/${encodeURIComponent(scenario)}`,
    {
      method: 'GET',
      signal,
    }
  );
  if (!response.ok) {
    throw new Error(
      `Failed to load journey '${scenario}' (HTTP ${response.status})`
    );
  }
  const json: unknown = await response.json();
  return parseJourneySnapshot(json);
}

export async function streamScenarioEvents(
  scenario: string,
  onSnapshot: (snapshot: JourneyViewModel) => void,
  signal?: AbortSignal
): Promise<JourneyViewModel[]> {
  const response = await fetch(
    `${getApiBase()}/stream/${encodeURIComponent(scenario)}`,
    {
      method: 'GET',
      headers: { Accept: 'text/event-stream' },
      signal,
    }
  );

  if (!response.ok) {
    throw new Error(
      `Stream request failed for '${scenario}' (HTTP ${response.status})`
    );
  }
  if (!response.body) {
    throw new Error('Streaming response body is unavailable');
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  const frames: JourneyViewModel[] = [];

  while (true) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    buffer += decoder.decode(value, { stream: true });

    let separatorIndex = buffer.indexOf('\n\n');
    while (separatorIndex !== -1) {
      const block = buffer.slice(0, separatorIndex);
      buffer = buffer.slice(separatorIndex + 2);

      const dataLines = block
        .split('\n')
        .filter((line) => line.startsWith('data: '))
        .map((line) => line.slice('data: '.length));

      if (dataLines.length > 0) {
        const rawJson = dataLines.join('\n');
        const parsedJson: unknown = JSON.parse(rawJson);
        const snapshot = parseJourneySnapshot(parsedJson);
        frames.push(snapshot);
        onSnapshot(snapshot);
      }

      separatorIndex = buffer.indexOf('\n\n');
    }
  }

  if (frames.length === 0) {
    throw new Error(`Stream for '${scenario}' ended without any state snapshots`);
  }

  return frames;
}
