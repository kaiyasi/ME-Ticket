// ME Ticket — home: featured carousel and event lists.
import { ethers } from 'ethers';
import { CONFIG } from './config.js';
import { themeIcon } from './chrome.js';
import { TICKET_ABI } from './abi.js';
import { EVENTS, dateLabel } from './events.js';

const $ = (id) => document.getElementById(id);
function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  themeIcon($('themeToggle'), theme);
  try { localStorage.setItem('me-ticket-theme', theme); } catch { /* private mode */ }
}
applyTheme(document.documentElement.getAttribute('data-theme') || 'light');
$('themeToggle').addEventListener('click', () => applyTheme(document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark'));

const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const href = (e) => `/event.html?e=${e.slug}`;
const live = {};

function badge(e) {
  if (!e.open) return '<span class="badge gray">已結束</span>';
  const l = live[e.slug];
  if (!l) return '<span class="badge red">售票中</span>';
  if (l.cancelled) return '<span class="badge gray">已取消</span>';
  if (l.drawn) return '<span class="badge blue">已開獎</span>';
  return '<span class="badge red">抽籤登記中</span>';
}
const price = (e) => (live[e.slug]?.price ?? e.price ?? '—');

function card(e) {
  return `<a class="ev-card" href="${href(e)}">
    <div class="ev-img" style="background-image:url('${e.image}')">${badge(e)}<span class="cat">${e.category === 'campus' ? '校園' : '演唱會'}</span></div>
    <div class="ev-body">
      <p class="ev-date">${dateLabel(e.date)}</p>
      <h3>${esc(e.title)}</h3>
      <p class="ev-venue">${esc(e.city)} · ${esc(e.venue)}</p>
      <p class="ev-price">${e.open ? `<strong>${price(e)}</strong> MEC 起` : '已結束'}</p>
    </div>
  </a>`;
}

const qs = new URLSearchParams(location.search);
let filter = ['concert', 'campus'].includes(qs.get('c')) ? qs.get('c') : 'all';
function render() {
  const q = ($('siteQ')?.value ?? '').trim().toLowerCase();
  const list = EVENTS.filter((e) => (filter === 'all' || e.category === filter)
    && (!q || [e.title, e.artist, e.venue, e.city].some((x) => x.toLowerCase().includes(q))));
  const open = list.filter((e) => e.open).sort((a, b) => a.date.localeCompare(b.date));
  const past = list.filter((e) => !e.open).sort((a, b) => b.date.localeCompare(a.date));
  $('openGrid').innerHTML = open.map(card).join('');
  $('pastGrid').innerHTML = past.map(card).join('');
  $('openTitle').parentElement.hidden = !open.length;
  $('pastTitle').parentElement.hidden = !past.length;
  $('emptyNote').hidden = list.length > 0;
}
document.querySelectorAll('.chip').forEach((c) => c.addEventListener('click', () => {
  filter = c.dataset.filter;
  document.querySelectorAll('.chip').forEach((x) => x.classList.toggle('active', x === c));
  render();
}));
$('siteQ').addEventListener('input', render);
document.querySelector('.site-search').addEventListener('submit', (e) => e.preventDefault());
document.querySelectorAll('.chip').forEach((x) => x.classList.toggle('active', x.dataset.filter === filter));

// Carousel of featured events.
const featured = EVENTS.filter((e) => e.featured);
let slide = 0;
function renderSlides() {
  $('slides').innerHTML = featured.map((e, i) => `
    <a class="slide${i === slide ? ' on' : ''}" href="${href(e)}" style="--img:url('${e.image}')" aria-hidden="${i !== slide}" tabindex="${i === slide ? 0 : -1}">
      <div class="slide-copy wrap">
        ${badge(e)}
        <h2>${esc(e.title)}</h2>
        <p>${dateLabel(e.date)} · ${esc(e.city)} ${esc(e.venue)}</p>
        <span class="btn btn-lg">立即購票</span>
      </div>
    </a>`).join('');
  $('dots').innerHTML = featured.map((e, i) => `<button type="button" role="tab" aria-selected="${i === slide}" aria-label="${esc(e.title)}"></button>`).join('');
  $('dots').querySelectorAll('button').forEach((b, i) => b.addEventListener('click', () => { slide = i; renderSlides(); }));
}
setInterval(() => { slide = (slide + 1) % featured.length; renderSlides(); }, 6000);

async function loadLive() {
  const provider = new ethers.JsonRpcProvider(CONFIG.testnet.rpcUrl, CONFIG.testnet.chainId, { staticNetwork: true });
  await Promise.all(EVENTS.filter((e) => e.open).map(async (e) => {
    try {
      const t = new ethers.Contract(e.address, TICKET_ABI, provider);
      const [p, bp, drawn, cancelled] = await Promise.all([t.ticketPrice(), t.blindBoxPrice(), t.drawn(), t.cancelled()]);
      live[e.slug] = { price: ethers.formatEther(bp < p ? bp : p), drawn, cancelled };
    } catch { /* keep listing without live data */ }
  }));
  render(); renderSlides();
}
render(); renderSlides(); loadLive();
