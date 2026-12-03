// ME Ticket — shared header bits: theme icon, signed-in account chip.
// Only public data is remembered (address, DID); keys never leave memory.
const SUN = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4.5"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
const MOON = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z"/></svg>';
const KEY = 'me-ticket-account';
const HIST = 'me-ticket-history';

export function themeIcon(btn, theme) {
  if (!btn) return;
  const dark = theme === 'dark';
  btn.innerHTML = dark ? SUN : MOON;
  btn.classList.add('icon-btn');
  btn.setAttribute('aria-label', dark ? '切換為淺色' : '切換為深色');
  btn.setAttribute('title', dark ? '淺色' : '深色');
  btn.setAttribute('aria-pressed', String(dark));
}

export function getAccount() {
  try { return JSON.parse(localStorage.getItem(KEY) ?? 'null'); } catch { return null; }
}
export function setAccount(acc) {
  try { localStorage.setItem(KEY, JSON.stringify(acc)); } catch { /* private mode */ }
  renderAccountChip();
}
export function clearAccount() {
  try { localStorage.removeItem(KEY); } catch { /* private mode */ }
  renderAccountChip();
}
export function addHistory(entry) {
  try {
    const list = JSON.parse(localStorage.getItem(HIST) ?? '[]');
    list.unshift({ at: Date.now(), ...entry });
    localStorage.setItem(HIST, JSON.stringify(list.slice(0, 100)));
  } catch { /* private mode */ }
}
export function getHistory() {
  try { return JSON.parse(localStorage.getItem(HIST) ?? '[]'); } catch { return []; }
}
export const short = (a) => (a ? `${a.slice(0, 8)}…${a.slice(-4)}` : '');

// Address → two-tone avatar (red/blue split angle from the address bytes).
export function avatar(addr, size = 32) {
  let h = 0;
  for (const c of addr ?? '') h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const angle = h % 360;
  return `<span class="avatar" style="--a:${angle}deg;width:${size}px;height:${size}px" aria-hidden="true"></span>`;
}

export function renderAccountChip() {
  const el = document.getElementById('accountBtn');
  if (!el) return;
  const acc = getAccount();
  el.innerHTML = acc ? `${avatar(acc.address, 26)}<span>${short(acc.address)}</span>` : '<span>登入</span>';
  el.classList.toggle('signed', !!acc);
}
renderAccountChip();
