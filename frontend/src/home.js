// ME Ticket — home: list of events, status read from each event contract.
import { ethers } from 'ethers';
import { CONFIG } from './config.js';
import { TICKET_ABI } from './abi.js';

const $ = (id) => document.getElementById(id);
const LIVE = !['localhost', '127.0.0.1', ''].includes(globalThis.location?.hostname ?? '');

function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  $('themeToggle').textContent = theme === 'dark' ? '淺色' : '深色';
  $('themeToggle').setAttribute('aria-pressed', String(theme === 'dark'));
  try { localStorage.setItem('me-ticket-theme', theme); } catch { /* private mode */ }
}
applyTheme(document.documentElement.getAttribute('data-theme') || 'light');
$('themeToggle').addEventListener('click', () => applyTheme(document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark'));

const provider = new ethers.JsonRpcProvider(CONFIG.testnet.rpcUrl, CONFIG.testnet.chainId, { staticNetwork: true });
const dateText = (sec) => new Date(sec * 1000).toLocaleString('zh-TW', { hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

async function read(ev) {
  const t = new ethers.Contract(ev.address, TICKET_ABI, provider);
  const [deadline, drawn, cancelled, total, regs, minted, price, blindPrice] = await Promise.all([
    t.registrationDeadline(), t.drawn(), t.cancelled(), t.totalTickets(), t.registrantCount(), t.mintedCount(), t.ticketPrice(), t.blindBoxPrice(),
  ]);
  const now = Date.now() / 1000;
  let state, cls, group;
  if (cancelled) [state, cls, group] = ['已取消', 'gray', 'ended'];
  else if (drawn && minted >= total) [state, cls, group] = ['已售完', 'gray', 'ended'];
  else if (drawn) [state, cls, group] = ['已開獎 · 領票中', 'blue', 'claim'];
  else if (now < Number(deadline)) [state, cls, group] = ['登記中', 'red', 'open'];
  else [state, cls, group] = ['等待開獎', 'blue', 'claim'];
  const p = Number(ethers.formatEther(price)), bp = Number(ethers.formatEther(blindPrice));
  return { ...ev, ok: true, state, cls, group, deadline: Number(deadline), total: Number(total), regs: Number(regs), minted: Number(minted), priceText: bp && bp !== p ? `${Math.min(p, bp)} – ${Math.max(p, bp)} MEC` : `${p} MEC` };
}

const href = (ev) => `/event.html?e=${ev.address}`;
function card(ev) {
  const body = ev.ok ? `
      <dl>
        <div><dt>登記截止</dt><dd>${dateText(ev.deadline)}</dd></div>
        <div><dt>票價</dt><dd>${ev.priceText}</dd></div>
        <div><dt>登記 / 票數</dt><dd>${ev.regs.toLocaleString()} 人 / ${ev.total} 張</dd></div>
      </dl>
      <div class="bar" aria-label="已領 ${ev.minted} / ${ev.total} 張"><i style="--p:${ev.total ? ev.minted / ev.total : 0}"></i></div>
      <p class="bar-text">已領 ${ev.minted} / ${ev.total} 張</p>` : '<p class="note">暫時讀不到鏈上資料。</p>';
  return `<a class="ev-card" href="${href(ev)}">
    <div class="ev-img" style="background-image:url('${ev.image}')"><span class="badge ${ev.cls ?? ''}">${ev.state ?? '—'}</span></div>
    <div class="ev-body">
      <h3>${esc(ev.title)}</h3>
      <p class="ev-addr"><code>${ev.address.slice(0, 10)}…${ev.address.slice(-6)}</code></p>
      ${body}
      <span class="ev-cta">查看活動 →</span>
    </div>
  </a>`;
}

let events = [];
let filter = 'all';
function render() {
  const q = $('searchInput').value.trim().toLowerCase();
  const list = events.filter((e) => (filter === 'all' || e.group === filter)
    && (!q || e.title.toLowerCase().includes(q) || e.address.toLowerCase().includes(q)));
  $('eventGrid').innerHTML = list.map(card).join('');
  $('emptyNote').hidden = list.length > 0;
  $('listCount').textContent = `${list.length} 場`;
}
document.querySelectorAll('.chip').forEach((c) => c.addEventListener('click', () => {
  filter = c.dataset.filter;
  document.querySelectorAll('.chip').forEach((x) => x.classList.toggle('active', x === c));
  render();
}));
$('searchInput').addEventListener('input', render);

async function load() {
  const list = CONFIG.testnet.events;
  events = list.map((e) => ({ ...e, state: '讀取中' }));
  render();
  events = await Promise.all(list.map((e) => read(e).catch(() => ({ ...e, ok: false, state: '讀取失敗', cls: 'gray', group: 'all' }))));
  render();
  const f = events.find((e) => e.featured) ?? events[0];
  $('featured').href = href(f);
  $('featuredImg').style.backgroundImage = `url('${f.image}')`;
  $('featuredTitle').textContent = f.title;
  $('featuredState').textContent = f.state;
  $('featuredState').className = `badge ${f.cls ?? ''}`;
  $('featuredMeta').textContent = f.ok ? `${f.priceText} · 共 ${f.total} 張 · 登記截止 ${dateText(f.deadline)}` : '';
}
if (!LIVE) console.info('home: event list reads the ME testnet');
load();
