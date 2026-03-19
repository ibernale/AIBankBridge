import { useState, useEffect, useRef, useCallback } from 'react';

export interface SSEEvent {
  type: string;
  data: Record<string, unknown>;
  timestamp: number;
}

interface UseSSEReturn {
  events: SSEEvent[];
  connected: boolean;
  lastEvent: SSEEvent | null;
}

const MAX_EVENTS = 100;

/**
 * React hook that subscribes to an SSE channel.
 * Auto-reconnects on disconnect with exponential backoff.
 */
export function useSSE(channel: string): UseSSEReturn {
  const [events, setEvents] = useState<SSEEvent[]>([]);
  const [connected, setConnected] = useState(false);
  const [lastEvent, setLastEvent] = useState<SSEEvent | null>(null);
  const esRef = useRef<EventSource | null>(null);
  const retryRef = useRef(0);

  const connect = useCallback(() => {
    if (esRef.current) {
      esRef.current.close();
    }

    const es = new EventSource(`/mcp/events/${channel}`);
    esRef.current = es;

    es.onopen = () => {
      setConnected(true);
      retryRef.current = 0;
    };

    es.onerror = () => {
      setConnected(false);
      es.close();
      esRef.current = null;

      // Reconnect with exponential backoff (max 30s)
      const delay = Math.min(1000 * Math.pow(2, retryRef.current), 30000);
      retryRef.current++;
      setTimeout(connect, delay);
    };

    // Listen for all event types
    const eventTypes = [
      'task:created', 'task:progress', 'task:completed', 'task:failed', 'task:llm-token',
      'discovery:progress', 'builder:progress',
    ];

    for (const eventType of eventTypes) {
      es.addEventListener(eventType, (event: MessageEvent) => {
        try {
          const data = JSON.parse(event.data) as Record<string, unknown>;
          const sseEvent: SSEEvent = { type: eventType, data, timestamp: Date.now() };

          setLastEvent(sseEvent);
          setEvents(prev => {
            const next = [...prev, sseEvent];
            return next.length > MAX_EVENTS ? next.slice(-MAX_EVENTS) : next;
          });
        } catch {
          // Ignore parse errors
        }
      });
    }
  }, [channel]);

  useEffect(() => {
    connect();
    return () => {
      if (esRef.current) {
        esRef.current.close();
        esRef.current = null;
      }
    };
  }, [connect]);

  return { events, connected, lastEvent };
}
