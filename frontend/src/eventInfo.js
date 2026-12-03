// ME Ticket — event detail page data: tiers, bundles, sale countdown and
// counters. Read-only; reads the event contract when one is reachable and
// falls back to the demo config otherwise.
import { ethers } from 'ethers';
import { CONFIG, CURRENT_EVENT as EV } from './config.js';
import { dateLabel } from './events.js';
import { TICKET_ABI } from './abi.js';

const $ = (id) => document.getElementById(id);
const LIVE = !['localhost', '127.0.0.1', ''].includes(globalThis.location?.hostname ?? '');
const addr = LIVE ? CONFIG.testnet.contractAddress : CONFIG.localContractAddress;

function renderBundles(ticketMec) {
  $('bundleTable').innerHTML = CONFIG.bundles.map((b) => {
    const total = (Number(ticketMec) + Number(b.addonMec)).toString();
    return `<tr><th scope="row">${b.name}</th><td>${b.note}</td><td class="num">${b.addonMec === '0' ? '—' : `+${b.addonMec}`}</td><td class="num">${total} MEC</td></tr>`;
  }).join('');
}

let deadline = 0;
let drawn = false;
let cancelled = false;
function tick() {
  const now = Date.now() / 1000;
  const left = deadline - now;
  if (!deadline) return;
  if (cancelled) { $('cdLabel').textContent = '活動已取消'; $('cdValue').textContent = '已領票者已自動退款'; setState('已取消', ''); return; }
  if (left > 0 && !drawn) {
    const d = Math.floor(left / 86400), h = Math.floor((left % 86400) / 3600), m = Math.floor((left % 3600) / 60), s = Math.floor(left % 60);
    $('cdLabel').textContent = '距離登記截止';
    $('cdValue').innerHTML = `${d ? `<b>${d}</b>天 ` : ''}<b>${String(h).padStart(2, '0')}</b>時 <b>${String(m).padStart(2, '0')}</b>分 <b>${String(s).padStart(2, '0')}</b>秒`;
    setState('登記中', 'on');
  } else {
    $('cdLabel').textContent = drawn ? '已開獎' : '登記已截止';
    $('cdValue').textContent = drawn ? '中獎者請在 24 小時內領票' : '等待主辦方開獎';
    setState(drawn ? '領票中' : '等待開獎', drawn ? 'blue' : '');
  }
}
function setState(text, cls) {
  const el = $('saleState');
  el.textContent = text;
  el.className = `buy-state ${cls}`;
}

function showEnded() {
  document.body.classList.add('event-ended');
  $('evContract').textContent = '—';
  $('evContract').removeAttribute('href');
  for (const id of ['tierGenPrice', 'buyGenPrice', 'fPrice']) $(id).textContent = EV.price;
  for (const id of ['tierBlindPrice', 'buyBlindPrice', 'fBlindPrice']) $(id).textContent = String(Number(EV.price) / 2);
  renderBundles(EV.price);
  setState('已結束', '');
  $('cdLabel').textContent = '活動已結束';
  $('cdValue').textContent = '感謝參與';
  $('ctaRegister').textContent = '活動已結束';
  $('fDeadline').textContent = '已截止';
  for (const id of ['buyRegs', 'buyMinted', 'buyTotal']) $(id).textContent = '—';
}

async function load() {
  for (const id of ['evName', 'buyTitle', 'eventTitle', 'crumbName']) $(id).textContent = CONFIG.eventName;
  document.title = `${CONFIG.eventName} — ME Ticket`;
  $('eventHero').style.setProperty('--hero-img', `url('${EV.image}')`);
  const when = dateLabel(EV.date);
  $('heroDate').textContent = when; $('evDate').textContent = when;
  $('heroVenue').textContent = `${EV.city} · ${EV.venue}`; $('evVenue').textContent = `${EV.city} · ${EV.venue}`;
  $('evArtist').textContent = EV.artist;
  if (!EV.open) { showEnded(); return; }
  renderBundles(CONFIG.ticketPriceMec);
  const link = $('evContract');
  link.textContent = `${addr.slice(0, 8)}…${addr.slice(-6)}`;
  if (LIVE) link.href = `${CONFIG.testnet.explorerUrl}/zh-TW/address/${addr}`;
  else link.removeAttribute('href');

  try {
    const provider = LIVE
      ? new ethers.JsonRpcProvider(CONFIG.testnet.rpcUrl, CONFIG.testnet.chainId, { staticNetwork: true })
      : new ethers.JsonRpcProvider(CONFIG.localRpcUrl, undefined, { staticNetwork: true });
    const t = new ethers.Contract(addr, TICKET_ABI, provider);
    const cancelledP = t.cancelled();
    const [dl, isDrawn, total, general, blind, price, blindPrice, regs, minted] = await Promise.all([
      t.registrationDeadline(), t.drawn(), t.totalTickets(), t.generalTickets(), t.blindBoxCount(),
      t.ticketPrice(), t.blindBoxPrice(), t.registrantCount(), t.mintedCount(),
    ]);
    deadline = Number(dl);
    drawn = isDrawn;
    cancelled = await cancelledP;
    const p = ethers.formatEther(price), bp = ethers.formatEther(blindPrice);
    $('tierGenPrice').textContent = p; $('buyGenPrice').textContent = p;
    $('tierBlindPrice').textContent = bp; $('buyBlindPrice').textContent = bp;
    $('tierGenQty').textContent = general.toString();
    $('tierBlindQty').textContent = blind.toString();
    $('buyTotal').textContent = total.toString();
    $('fTotal').textContent = total.toString();
    $('fPrice').textContent = p;
    $('fBlind').textContent = blind.toString();
    $('fBlindPrice').textContent = bp;
    $('fDeadline').innerHTML = `${new Date(deadline * 1000).toLocaleDateString('zh-TW')} <small>${new Date(deadline * 1000).toLocaleTimeString('zh-TW', { hour12: false, hour: '2-digit', minute: '2-digit' })}</small>`;
    $('buyRegs').textContent = `${Number(regs).toLocaleString()} 人`;
    $('buyMinted').textContent = `${minted} 張`;
    renderBundles(p);
  } catch {
    // No chain reachable: demo values from config.
    deadline = Date.now() / 1000 + CONFIG.registrationWindowHours * 3600;
    $('buyRegs').textContent = `${CONFIG.demoRegistrants.toLocaleString()} 人（示範）`;
    $('buyMinted').textContent = '0 張';
  }
  tick();
  setInterval(tick, 1000);
}

// Event sub-nav: highlight the section in view.
const links = [...document.querySelectorAll('.event-tabs a')];
const io = new IntersectionObserver((entries) => {
  entries.forEach((e) => {
    if (!e.isIntersecting) return;
    links.forEach((a) => a.classList.toggle('active', a.getAttribute('href') === `#${e.target.id}`));
  });
}, { rootMargin: '-30% 0px -60% 0px' });
document.querySelectorAll('.ev-section').forEach((s) => io.observe(s));

load();
