declare global {
  interface Window {
    __CONFIG__?: { apiUrl?: string };
  }
}

export const API_URL = (window.__CONFIG__?.apiUrl || import.meta.env.VITE_API_URL || 'http://localhost:8080').replace(/\/$/, '');
export const WS_URL = API_URL.replace(/^http/, 'ws');
