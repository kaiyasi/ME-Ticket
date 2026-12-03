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

export function renderHeader() {
  const el = document.getElementById('siteHeader');
  if (!el) return;
  const here = location.pathname;
  const cat = new URLSearchParams(location.search).get('c');
  const cur = (cond) => (cond ? ' aria-current="page"' : '');
  el.innerHTML = `<div class="wrap topbar-inner">
    <a class="wordmark" href="/" aria-label="ME Ticket 首頁"><span class="wm-a">ME</span><span class="wm-b">Ticket</span></a>
    <nav class="site-nav" aria-label="主選單">
      <a href="/?c=concert"${cur(here === '/' && cat === 'concert')}>演唱會</a>
      <a href="/?c=campus"${cur(here === '/' && cat === 'campus')}>校園</a>
    </nav>
    <form class="site-search" action="/" role="search">
      <label class="visually-hidden" for="siteQ">搜尋活動</label>
      <input id="siteQ" name="q" type="search" placeholder="搜尋活動、演出者、地點" value="${(new URLSearchParams(location.search).get('q') ?? '').replace(/"/g, '&quot;')}" />
    </form>
    <div class="topbar-tools">
      <a class="nav-link" href="/profile.html#tickets"${cur(here.startsWith('/profile'))}>我的票券</a>
      <button id="themeToggle" type="button" class="icon-btn" aria-pressed="false" aria-label="切換深淺色"></button>
      <a id="accountBtn" class="account-btn" href="/profile.html">登入</a>
    </div>
  </div>`;
}
renderHeader();

export function renderAccountChip() {
  const el = document.getElementById('accountBtn');
  if (!el) return;
  const acc = getAccount();
  el.innerHTML = acc ? `${avatar(acc.address, 26)}<span>${short(acc.address)}</span>` : '<span>登入</span>';
  el.classList.toggle('signed', !!acc);
}
renderAccountChip();
