import * as React from 'react';
import { WS_URL } from '@/config';
import type { TrainState } from './types';

/** Live train positions over WebSocket, reconnecting with backoff. */
export function useLiveTrains(tripId?: string) {
  const [trains, setTrains] = React.useState<Map<string, TrainState>>(new Map());
  const [connected, setConnected] = React.useState(false);

  React.useEffect(() => {
    let ws: WebSocket | null = null;
    let attempts = 0;
    let closed = false;
    let timer: ReturnType<typeof setTimeout>;

    const connect = () => {
      ws = new WebSocket(`${WS_URL}/ws/tracking${tripId ? `?tripId=${tripId}` : ''}`);
      ws.onopen = () => {
        attempts = 0;
        setConnected(true);
      };
      ws.onmessage = (e) => {
        const msg = JSON.parse(e.data);
        if (msg.type === 'snapshot') setTrains(new Map(msg.trains.map((t: TrainState) => [t.tripId, t])));
        else if (msg.type === 'update') setTrains((prev) => new Map(prev).set(msg.train.tripId, msg.train));
      };
      ws.onclose = () => {
        setConnected(false);
        if (!closed) timer = setTimeout(connect, Math.min(15000, 1000 * 2 ** attempts++));
      };
    };
    connect();
    return () => {
      closed = true;
      clearTimeout(timer);
      ws?.close();
    };
  }, [tripId]);

  return { trains: [...trains.values()], connected };
}
