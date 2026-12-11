import { useEffect, useState } from 'react';
import type { CoordinatorRole, SystemTelemetrySnapshot } from '../types/lan';

export function useTelemetryStream() {
  const [snapshot, setSnapshot] = useState<SystemTelemetrySnapshot | null>(null);
  const [wsConnected, setWsConnected] = useState(false);
  const [lastActiveSwitchNotice, setLastActiveSwitchNotice] = useState<CoordinatorRole | null>(null);

  useEffect(() => {
    let cancelled = false;
    let ws: WebSocket | null = null;
    let reconnectTimer: number | null = null;

    // Initial HTTP fetch for immediate zero-latency paint
    fetch('/api/telemetry')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!cancelled && data) setSnapshot(data as SystemTelemetrySnapshot);
      })
      .catch(() => {});

    function connect() {
      if (cancelled) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      ws = new WebSocket(`${proto}//${window.location.host}/ws/telemetry`);

      ws.onopen = () => {
        if (!cancelled) setWsConnected(true);
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data as string);
          if (msg.type === 'TELEMETRY_SNAPSHOT' && msg.snapshot) {
            setSnapshot(msg.snapshot as SystemTelemetrySnapshot);
          } else if (msg.type === 'ACTIVE_COORDINATOR_CHANGED') {
            setLastActiveSwitchNotice(msg.activeCoordinator as CoordinatorRole);
          }
        } catch {
          // ignore
        }
      };

      ws.onclose = () => {
        if (cancelled) return;
        setWsConnected(false);
        reconnectTimer = window.setTimeout(connect, 1200);
      };

      ws.onerror = () => {
        ws?.close();
      };
    }

    connect();

    return () => {
      cancelled = true;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      ws?.close();
    };
  }, []);

  return { snapshot, wsConnected, lastActiveSwitchNotice };
}
