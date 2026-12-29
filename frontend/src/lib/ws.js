import { useEffect, useRef, useState } from 'react';

function buildWsUrl() {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws`;
}

/**
 * Shared singleton-ish WebSocket hook that auto-reconnects and invokes `onEvent`
 * whenever a live JSON event arrives from `/ws`.
 *
 * Returns `{ connected, lastEvent }`.
 */
export function useLiveEvents(onEvent, enabled = true) {
  const [connected, setConnected] = useState(false);
  const [lastEvent, setLastEvent] = useState(null);
  const callbackRef = useRef(onEvent);

  useEffect(() => {
    callbackRef.current = onEvent;
  }, [onEvent]);

  useEffect(() => {
    if (!enabled) return undefined;

    let ws = null;
    let reconnectTimer = null;
    let pingTimer = null;
    let closedByEffect = false;
    let attempt = 0;

    const connect = () => {
      if (closedByEffect) return;
      try {
        ws = new WebSocket(buildWsUrl());
      } catch {
        scheduleReconnect();
        return;
      }

      ws.onopen = () => {
        attempt = 0;
        setConnected(true);
        pingTimer = setInterval(() => {
          if (ws && ws.readyState === WebSocket.OPEN) {
            try {
              ws.send('ping');
            } catch {
              // ignore
            }
          }
        }, 25000);
      };

      ws.onmessage = (msg) => {
        if (!msg?.data || msg.data === 'pong') return;
        try {
          const parsed = JSON.parse(msg.data);
          setLastEvent(parsed);
          if (callbackRef.current) callbackRef.current(parsed);
        } catch {
          // ignore non-JSON frames
        }
      };

      ws.onclose = () => {
        setConnected(false);
        if (pingTimer) clearInterval(pingTimer);
        scheduleReconnect();
      };

      ws.onerror = () => {
        setConnected(false);
      };
    };

    const scheduleReconnect = () => {
      if (closedByEffect) return;
      attempt = Math.min(attempt + 1, 6);
      const delay = Math.min(1000 * 2 ** attempt, 15000);
      reconnectTimer = setTimeout(connect, delay);
    };

    connect();

    return () => {
      closedByEffect = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (pingTimer) clearInterval(pingTimer);
      if (ws) {
        try {
          ws.close();
        } catch {
          // ignore
        }
      }
    };
  }, [enabled]);

  return { connected, lastEvent };
}
