const BASE = import.meta.env.VITE_API_URL || '/api';
export const API_BASE = BASE;
const TOKEN_KEY = 'wifiplz.token';
const DEVICE_KEY = 'wifiplz.device';

function readCookie(name) {
  const match = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return match ? decodeURIComponent(match[1]) : null;
}

// One vote per device: the id lives in localStorage AND a cookie, so clearing only one of them does not reset it.
export function getDeviceId() {
  let id = localStorage.getItem(DEVICE_KEY) || readCookie('wifiplz_device');
  if (!id || !/^[\w-]{8,80}$/.test(id)) {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    id = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  }
  localStorage.setItem(DEVICE_KEY, id);
  document.cookie = `wifiplz_device=${encodeURIComponent(id)}; max-age=31536000; path=/; SameSite=Lax`;
  return id;
}

export const getToken = () => localStorage.getItem(TOKEN_KEY);
export const setToken = (t) => localStorage.setItem(TOKEN_KEY, t);
export const clearToken = () => localStorage.removeItem(TOKEN_KEY);

export async function api(path, { method = 'GET', body, auth = true } = {}) {
  const headers = { 'X-Device-Id': getDeviceId() };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const token = getToken();
  if (auth && token) headers.Authorization = `Bearer ${token}`;

  let res;
  try {
    res = await fetch(`${BASE}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    // The request never reached the server: no internet, or the phone is offline.
    const err = new Error('No internet connection. Check your Wi-Fi or mobile data and try again.');
    err.code = 'offline';
    throw err;
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    // A server error page (5xx, or a gateway error from the tunnel) is not the same as "no data".
    if (res.status >= 500) {
      const err = new Error('WifiPlz is not responding right now. Please try again in a moment.');
      err.code = 'server';
      err.status = res.status;
      throw err;
    }
    const err = new Error(data.error || 'Something went wrong. Please try again.');
    err.status = res.status;
    throw err;
  }
  return data;
}

// True when the page could not reach the server at all (offline or server down), as opposed to "no data yet".
export const isConnectionError = (err) => err?.code === 'offline' || err?.code === 'server';

export const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID || '';
// Cloudflare Turnstile site key (public). Empty means the anti-bot check is off.
export const TURNSTILE_SITE_KEY = import.meta.env.VITE_TURNSTILE_SITE_KEY || '';
