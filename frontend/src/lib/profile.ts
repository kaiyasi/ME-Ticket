'use client';
// The signed-in fan's own profile (display name, avatar, …), kept on the
// relayer by ME ID. A copy stays in localStorage so the header can show the
// name and avatar without a request on every page.
import { useSyncExternalStore } from 'react';

export type FanProfile = {
  name: string; bio: string; city: string; email: string;
  genres: string[]; notify: boolean; avatar: string; updated?: number;
};
export const EMPTY_PROFILE: FanProfile = { name: '', bio: '', city: '', email: '', genres: [], notify: false, avatar: '' };
export const GENRES: [string, string][] = [
  ['concert', '演唱會'], ['campus', '校園活動'], ['festival', '音樂祭'], ['jazz', '爵士'], ['electronic', '電音'], ['classical', '古典'],
];

const KEY = 'me-ticket-profile';
const listeners = new Set<() => void>();
let cached: { raw: string | null; value: FanProfile | null } = { raw: null, value: null };
function read(): FanProfile | null {
  let raw: string | null = null;
  try { raw = localStorage.getItem(KEY); } catch { /* private mode */ }
  if (raw !== cached.raw) {
    let value: FanProfile | null = null;
    try { value = raw ? { ...EMPTY_PROFILE, ...(JSON.parse(raw) as FanProfile) } : null; } catch { value = null; }
    cached = { raw, value };
  }
  return cached.value;
}
function store(p: FanProfile | null) {
  try { if (p) localStorage.setItem(KEY, JSON.stringify(p)); else localStorage.removeItem(KEY); } catch { /* private mode */ }
  listeners.forEach((l) => l());
}
export const clearProfileCache = () => store(null);
export function useProfile() {
  return useSyncExternalStore((cb) => { listeners.add(cb); return () => { listeners.delete(cb); }; }, read, () => null);
}

export async function loadProfile(): Promise<FanProfile | null> {
  const r = await fetch('/api/me/profile', { credentials: 'same-origin' });
  if (!r.ok) throw new Error(r.status === 401 ? 'session_expired' : 'load_failed');
  const { profile } = await r.json();
  const p = profile ? { ...EMPTY_PROFILE, ...profile } : { ...EMPTY_PROFILE };
  store(p);
  return p;
}

export async function saveProfile(p: FanProfile): Promise<FanProfile> {
  const r = await fetch('/api/me/profile', {
    method: 'PUT', credentials: 'same-origin',
    headers: { 'content-type': 'application/json', 'x-me-ticket': '1' },
    body: JSON.stringify(p),
  });
  const out = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(out.error === 'session_expired' ? '登入已過期，請重新登入。' : out.message === 'email looks wrong' ? 'Email 格式不對。' : '儲存失敗，請再試一次。');
  const saved = { ...EMPTY_PROFILE, ...out.profile };
  store(saved);
  return saved;
}

/** Square-crop and shrink a picked image to a small webp data URL. */
export async function avatarFromFile(file: File, size = 192): Promise<string> {
  if (!/^image\//.test(file.type)) throw new Error('請選擇圖片檔。');
  const bmp = await createImageBitmap(file);
  const s = Math.min(bmp.width, bmp.height);
  const c = document.createElement('canvas');
  c.width = c.height = size;
  c.getContext('2d')!.drawImage(bmp, (bmp.width - s) / 2, (bmp.height - s) / 2, s, s, 0, 0, size, size);
  for (const q of [0.85, 0.7, 0.55]) {
    const url = c.toDataURL('image/webp', q);
    const ok = url.startsWith('data:image/webp') ? url : c.toDataURL('image/jpeg', q);
    if (ok.length < 90 * 1024) return ok;
  }
  throw new Error('圖片太大，換一張試試。');
}
