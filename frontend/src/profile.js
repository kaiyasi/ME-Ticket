// ME Ticket — profile: sign in by wallet address (view) or by signing,
// booking records, tickets held and collectible editions across events.
import { ethers } from 'ethers';
import { CONFIG } from './config.js';
import { TICKET_ABI } from './abi.js';
import { EVENTS, dateLabel } from './events.js';
import { nftTicket, enableTilt } from './nftTicket.js';
import { themeIcon, getAccount, setAccount, clearAccount, getHistory, avatar, short } from './chrome.js';
import { toBech32, walletFromPhrase, walletFromKey } from './browserWallet.js';
import { createRelayerClient } from './relayer.js';

const $ = (id) => document.getElementById(id);
function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  themeIcon($('themeToggle'), theme);
  try { localStorage.setItem('me-ticket-theme', theme); } catch { /* private mode */ }
}
applyTheme(document.documentElement.getAttribute('data-theme') || 'light');
$('themeToggle').addEventListener('click', () => applyTheme(document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark'));

// ---- address parsing: me1… (bech32) or 0x… ----
const CHARSET = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';
function bech32Data(addr) {
  const s = addr.toLowerCase();
  const pos = s.lastIndexOf('1');
  const words = [...s.slice(pos + 1, -6)].map((c) => CHARSET.indexOf(c));
  if (words.some((w) => w < 0)) throw new Error('bad');
  let acc = 0, bits = 0; const out = [];
  for (const w of words) { acc = (acc << 5) | w; bits += 5; while (bits >= 8) { bits -= 8; out.push((acc >> bits) & 0xff); } }
  return new Uint8Array(out);
}
function parseAddress(text) {
  const t = text.trim();
  if (ethers.isAddress(t)) return { evm: ethers.getAddress(t), address: toBech32('me', ethers.getBytes(t)) };
  if (/^me1[02-9ac-hj-np-z]{38}$/i.test(t)) {
    const bytes = bech32Data(t);
    if (bytes.length !== 20) throw new Error('bad');
    const evm = ethers.getAddress(ethers.hexlify(bytes));
    if (toBech32('me', bytes) !== t.toLowerCase()) throw new Error('bad');
    return { evm, address: t.toLowerCase() };
  }
  throw new Error('bad');
}

// ---- sign-in ----
$('addrForm').addEventListener('submit', (e) => {
  e.preventDefault();
  try {
    setAccount(parseAddress($('addrInput').value));
    show();
  } catch {
    $('loginResult').className = 'result bad';
    $('loginResult').textContent = '地址格式不對，請輸入 me1… 或 0x… 地址。';
  }
});
$('keyLogin').addEventListener('click', async () => {
  const secret = window.prompt('貼上 ME Pass 帳號的助記詞或私鑰（只留在這個分頁的記憶體）。');
  if (!secret) return;
  const out = $('loginResult');
  try {
    const t = secret.trim();
    const wallet = t.split(/\s+/).length >= 12 ? walletFromPhrase(t) : walletFromKey(t.startsWith('0x') ? t : `0x${t}`);
    out.className = 'result'; out.textContent = '驗證 ME ID 中…';
    const me = await createRelayerClient({ signer: wallet.address, signArbitrary: wallet.signArbitrary }).whoami();
    setAccount({ address: wallet.address, evm: wallet.evmAddress, did: me.did, kyc: me.kycLevel });
    show();
  } catch (err) {
    out.className = 'result bad';
    out.textContent = `登入失敗：${err.message}`;
  }
});
$('logoutBtn').addEventListener('click', () => { clearAccount(); show(); });
$('copyBtn').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(getAccount().address); $('copyBtn').textContent = '已複製'; } catch { /* no clipboard */ }
  setTimeout(() => { $('copyBtn').textContent = '複製地址'; }, 1500);
});
document.querySelectorAll('.pf-tabs button').forEach((b) => b.addEventListener('click', () => {
  document.querySelectorAll('.pf-tabs button').forEach((x) => x.classList.toggle('active', x === b));
  document.querySelectorAll('.pf-panel').forEach((p) => { p.hidden = p.id !== `tab-${b.dataset.tab}`; });
}));

// ---- chain reads ----
const provider = new ethers.JsonRpcProvider(CONFIG.testnet.rpcUrl, CONFIG.testnet.chainId, { staticNetwork: true });
async function readEvent(ev, acc) {
  const t = new ethers.Contract(ev.address, TICKET_ABI, provider);
  const minted = Number(await t.mintedCount());
  const ids = await Promise.all([...Array(minted).keys()].map((i) => t.mintedTokenIds(i)));
  const owners = await Promise.all(ids.map((id) => t.ownerOf(id).catch(() => ethers.ZeroAddress)));
  const mine = ids.filter((_, i) => owners[i].toLowerCase() === acc.evm.toLowerCase());
  const tickets = await Promise.all(mine.map(async (id) => {
    const [meId, blind, total] = await Promise.all([t.tokenMeId(id), t.tokenIsBlindBox(id), t.totalTickets()]);
    const reg = await t.registrants(meId);
    return { ev, tokenId: Number(id), blind, checkedIn: reg.checkedIn, total: Number(total) };
  }));
  let reg = null;
  if (acc.did) {
    const r = await t.registrants(ethers.keccak256(ethers.toUtf8Bytes(`me-did:${acc.did}`)));
    if (r.exists) reg = { winner: r.isWinner, claimed: r.claimed, checkedIn: r.checkedIn, dropped: r.dropped, drawn: await t.drawn() };
  }
  return { ev, tickets, reg };
}

function statusOf(r) {
  if (r.tickets.some((x) => x.checkedIn)) return ['已入場', 'collect'];
  if (r.tickets.length) return ['已取票', 'blue'];
  if (!r.reg) return null;
  if (r.reg.dropped) return ['已退票', 'gray'];
  if (!r.reg.drawn) return ['等待開獎', 'red'];
  return r.reg.winner ? ['中籤・待付款', 'red'] : ['候補中', 'gray'];
}

function ticketCard(x, acc) {
  return nftTicket({
    state: x.checkedIn ? 'collectible' : x.blind ? 'blind' : 'pass',
    title: x.ev.title, image: x.ev.image, date: dateLabel(x.ev.date), venue: `${x.ev.city} · ${x.ev.venue}`,
    holder: acc.did ? `DID ${acc.did}` : short(acc.address), tokenId: x.tokenId, total: x.total,
    kind: x.blind ? '盲盒票' : '一般票', checkedInAt: x.checkedIn ? '已入場' : '',
  });
}

async function loadData(acc) {
  $('loading').hidden = false;
  const results = (await Promise.all(EVENTS.filter((e) => e.open).map((e) => readEvent(e, acc).catch(() => null)))).filter(Boolean);
  const hist = getHistory();
  const rows = results.map((r) => ({ r, st: statusOf(r) })).filter((x) => x.st);
  const extraTx = (slug) => hist.filter((h) => h.event === slug);
  $('orders').innerHTML = rows.length ? rows.map(({ r, st }) => `
    <a class="order" href="/event.html?e=${r.ev.slug}">
      <img src="${r.ev.image}" alt="" loading="lazy" />
      <div class="order-main">
        <p class="ev-date">${dateLabel(r.ev.date)}</p>
        <h3>${r.ev.title}</h3>
        <p class="ev-venue">${r.ev.city} · ${r.ev.venue}</p>
        ${extraTx(r.ev.slug).map((h) => `<p class="order-tx">${h.action} · <code>${h.tx.slice(0, 10)}…</code></p>`).join('')}
      </div>
      <div class="order-side">
        <span class="badge ${st[1]}">${st[0]}</span>
        ${r.tickets.length ? `<span class="order-qty">${r.tickets.length} 張</span>` : ''}
      </div>
    </a>`).join('') : `<p class="empty">還沒有訂票紀錄。<a href="/">去逛逛活動</a></p>${acc.did ? '' : '<p class="note">用錢包地址登入只看得到已取票的紀錄；簽名登入後才看得到報名中、中籤的訂單。</p>'}`;
  const tickets = results.flatMap((r) => r.tickets);
  const active = tickets.filter((x) => !x.checkedIn), collected = tickets.filter((x) => x.checkedIn);
  $('tickets').innerHTML = active.length ? active.map((x) => ticketCard(x, acc)).join('') : '<p class="empty">目前沒有持有中的票券。</p>';
  $('collect').innerHTML = collected.length ? collected.map((x) => ticketCard(x, acc)).join('') : '<p class="empty">入場後，票券會升級成收藏版出現在這裡。</p>';
  enableTilt(document);
  $('stOrders').textContent = rows.length;
  $('stTickets').textContent = active.length;
  $('stCollect').textContent = collected.length;
  $('loading').hidden = true;
}

function show() {
  const acc = getAccount();
  $('loginView').hidden = !!acc;
  $('profileView').hidden = !acc;
  if (!acc) return;
  $('pfAvatar').innerHTML = avatar(acc.address, 72);
  $('pfAddr').textContent = short(acc.address);
  $('pfAddr').title = acc.address;
  $('pfEvm').textContent = acc.evm;
  $('pfTags').innerHTML = acc.did
    ? `<span class="badge blue">ME ID 已驗證</span><span class="badge">DID ${acc.did}</span>`
    : '<span class="badge">錢包地址登入（檢視）</span>';
  loadData(acc);
}
show();
if (location.hash === '#tickets') document.querySelector('.pf-tabs [data-tab="tickets"]')?.click();
