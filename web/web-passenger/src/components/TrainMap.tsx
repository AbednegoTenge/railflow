import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
// Bundle MapLibre's web worker with Vite so it loads from our own origin.
import workerUrl from '../../node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';

maplibregl.setWorkerUrl(workerUrl);
import * as React from 'react';
import type { Station, TrainState } from '@/lib/types';

const STYLE = 'https://tiles.openfreemap.org/styles/positron';

interface Props {
  trains: TrainState[];
  /** Stops of a single route to draw as a line. */
  route?: Station[];
  focusTripId?: string;
  onSelect?: (tripId: string) => void;
  className?: string;
}

function trainEl(t: TrainState, _focused: boolean) {
  const el = document.createElement('button');
  el.type = 'button';
  el.className = 'group relative';
  el.setAttribute('aria-label', `${t.trainName} to ${t.destination.name}`);
  return el;
}

function paint(el: HTMLElement, t: TrainState, focused: boolean) {
  const late = t.delayMinutes >= 5;
  const color = late ? '#d97706' : '#0f5640';
  el.innerHTML = `
    <span style="position:absolute;inset:-10px;border-radius:9999px;background:${color};opacity:.18;${t.status === 'RUNNING' ? 'animation:ping 2s cubic-bezier(0,0,.2,1) infinite' : ''}"></span>
    <span style="position:relative;display:grid;place-items:center;width:${focused ? 34 : 26}px;height:${focused ? 34 : 26}px;border-radius:9999px;background:${color};border:3px solid #fff;box-shadow:0 4px 12px rgba(0,0,0,.25)">
      <svg width="${focused ? 16 : 12}" height="${focused ? 16 : 12}" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="3" width="16" height="16" rx="2"/><path d="M4 11h16M12 3v8M8 19l-2 3M18 22l-2-3"/></svg>
    </span>
    <span style="position:absolute;left:50%;top:-28px;transform:translateX(-50%);white-space:nowrap;background:#0f172a;color:#fff;font:600 11px Inter Variable,sans-serif;padding:3px 7px;border-radius:6px;${focused ? '' : 'opacity:0;'}transition:opacity .15s" class="rf-label">${t.trainName}${late ? ` · +${t.delayMinutes}m` : ''}</span>`;
}

export function TrainMap({ trains, route, focusTripId, onSelect, className }: Props) {
  const ref = React.useRef<HTMLDivElement>(null);
  const map = React.useRef<maplibregl.Map | null>(null);
  const markers = React.useRef(new Map<string, maplibregl.Marker>());
  const fitted = React.useRef(false);
  const [ready, setReady] = React.useState(false);

  React.useEffect(() => {
    if (!ref.current) return;
    const m = new maplibregl.Map({
      container: ref.current,
      style: STYLE,
      center: [-1.0, 6.0],
      zoom: 6.4,
      attributionControl: { compact: true },
    });
    m.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    m.on('load', () => setReady(true));
    map.current = m;
    const style = document.createElement('style');
    style.textContent = '@keyframes ping{75%,100%{transform:scale(2);opacity:0}} .group:hover .rf-label{opacity:1!important}';
    document.head.appendChild(style);
    return () => {
      m.remove();
      style.remove();
      markers.current.clear();
    };
  }, []);

  // Route line and station dots
  React.useEffect(() => {
    const m = map.current;
    if (!m || !ready || !route?.length) return;
    const line: any = { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: route.map((s) => [s.lng, s.lat]) } };
    const points: any = {
      type: 'FeatureCollection',
      features: route.map((s) => ({
        type: 'Feature',
        properties: { name: s.name },
        geometry: { type: 'Point', coordinates: [s.lng, s.lat] },
      })),
    };
    if (m.getSource('route')) {
      (m.getSource('route') as maplibregl.GeoJSONSource).setData(line);
      (m.getSource('stations') as maplibregl.GeoJSONSource).setData(points);
    } else {
      m.addSource('route', { type: 'geojson', data: line });
      m.addSource('stations', { type: 'geojson', data: points });
      m.addLayer({
        id: 'route-casing',
        type: 'line',
        source: 'route',
        paint: { 'line-color': '#fff', 'line-width': 9 },
        layout: { 'line-cap': 'round', 'line-join': 'round' },
      });
      m.addLayer({
        id: 'route',
        type: 'line',
        source: 'route',
        paint: { 'line-color': '#1d8662', 'line-width': 4, 'line-dasharray': [2, 1.5] },
        layout: { 'line-cap': 'round', 'line-join': 'round' },
      });
      m.addLayer({
        id: 'stations',
        type: 'circle',
        source: 'stations',
        paint: { 'circle-radius': 6, 'circle-color': '#fff', 'circle-stroke-color': '#0b3d2e', 'circle-stroke-width': 3 },
      });
      m.addLayer({
        id: 'station-labels',
        type: 'symbol',
        source: 'stations',
        layout: {
          'text-field': ['get', 'name'],
          'text-size': 12,
          'text-offset': [0, 1.3],
          'text-anchor': 'top',
          'text-font': ['Noto Sans Bold'],
        },
        paint: { 'text-color': '#0f172a', 'text-halo-color': '#fff', 'text-halo-width': 1.5 },
      });
    }
    const bounds = new maplibregl.LngLatBounds();
    for (const s of route) bounds.extend([s.lng, s.lat]);
    m.fitBounds(bounds, { padding: 60, duration: 0, maxZoom: 11 });
    fitted.current = true;
  }, [ready, route]);

  // Train markers, animated between updates
  React.useEffect(() => {
    const m = map.current;
    if (!m) return;
    const seen = new Set<string>();
    for (const t of trains) {
      seen.add(t.tripId);
      const focused = t.tripId === focusTripId;
      let marker = markers.current.get(t.tripId);
      if (!marker) {
        const el = trainEl(t, focused);
        el.addEventListener('click', () => onSelect?.(t.tripId));
        marker = new maplibregl.Marker({ element: el }).setLngLat([t.lng, t.lat]).addTo(m);
        markers.current.set(t.tripId, marker);
      } else {
        animate(marker, [t.lng, t.lat]);
      }
      paint(marker.getElement(), t, focused);
      marker.getElement().style.zIndex = focused ? '10' : '1';
    }
    for (const [id, marker] of markers.current) {
      if (!seen.has(id)) {
        marker.remove();
        markers.current.delete(id);
      }
    }
    const focus = trains.find((t) => t.tripId === focusTripId);
    if (focus && !route?.length && !fitted.current) {
      m.jumpTo({ center: [focus.lng, focus.lat], zoom: 9 });
      fitted.current = true;
    }
  }, [trains, focusTripId, onSelect, route]);

  return <div ref={ref} className={className} />;
}

function animate(marker: maplibregl.Marker, to: [number, number]) {
  const from = marker.getLngLat();
  const start = performance.now();
  const step = (now: number) => {
    const f = Math.min(1, (now - start) / 1200);
    const e = f < 0.5 ? 2 * f * f : 1 - (-2 * f + 2) ** 2 / 2;
    marker.setLngLat([from.lng + (to[0] - from.lng) * e, from.lat + (to[1] - from.lat) * e]);
    if (f < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
