// ME Ticket — organizer console. Organizer actions are direct EVM
// transactions signed by the organizer's own key (the contract refuses them
// through the relayer). Door staff use the same page for check-in.
import { ethers } from 'ethers';
import { CONFIG } from './config.js';
import { TICKET_ABI } from './abi.js';

const REGISTRY_ABI = [
  'function setStaff(address eventContract, address staff, bool allowed)',
  'function isStaff(address eventContract, address account) view returns (bool)',
];
const LIVE = !['localhost', '127.0.0.1', ''].includes(globalThis.location?.hostname ?? '');
const $ = (id) => document.getElementById(id);
const state = { provider: null, signer: null, address: null, ticket: null, registry: null, isOwner: false, isStaff: false };

// ---------- theme ----------
function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  $('themeToggle').textContent = theme === 'dark' ? '淺色' : '深色';
  $('themeToggle').setAttribute('aria-pressed', String(theme === 'dark'));
  try { localStorage.setItem('me-ticket-theme', theme); } catch { /* private mode */ }
}
applyTheme(document.documentElement.getAttribute('data-theme') || 'light');
$('themeToggle').addEventListener('click', () => {
  applyTheme(document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark');
});

// ---------- helpers ----------
const fmt = (wei) => `${ethers.formatEther(wei)} MEC`;
const when = (sec) => (sec ? new Date(Number(sec) * 1000).toLocaleString('zh-TW', { hour12: false }) : '—');
function log(line) {
  const el = $('log');
  const t = new Date().toLocaleTimeString('zh-TW', { hour12: false });
  el.textContent = `${el.textContent === '尚無操作。' ? '' : `${el.textContent}\n`}${t}  ${line}`;
  el.scrollTop = el.scrollHeight;
}
/** ME ID: a DID number becomes keccak256("me-did:" + DID); 0x… is taken as is. */
function meIdOf(text) {
  const t = text.trim();
  if (/^0x[0-9a-fA-F]{64}$/.test(t)) return t;
  if (/^\d+$/.test(t)) return ethers.keccak256(ethers.toUtf8Bytes(`me-did:${t}`));
  return ethers.keccak256(ethers.toUtf8Bytes(t)); // local demo labels such as fan-001
}
function errText(err) {
  return err.reason || err.shortMessage || err.message;
}

async function send(resultId, label, fn) {
  const out = $(resultId);
  try {
    out.className = 'result';
    out.textContent = `${label}：送出中…`;
    const tx = await fn();
    out.textContent = `${label}：等待上鏈 ${tx.hash}`;
    const r = await tx.wait();
    out.className = 'result ok';
    out.textContent = `${label}完成：區塊 ${r.blockNumber}，交易 ${r.hash}`;
    log(`${label} ✓ ${r.hash}`);
    await refresh();
    return r;
  } catch (err) {
    out.className = 'result bad';
    out.textContent = `${label}失敗：${errText(err)}`;
    log(`${label} ✗ ${errText(err)}`);
    return null;
  }
}

// ---------- connection ----------
function makeProvider() {
  return LIVE
    ? new ethers.JsonRpcProvider(CONFIG.testnet.rpcUrl, CONFIG.testnet.chainId, { staticNetwork: true })
    : new ethers.JsonRpcProvider(CONFIG.localRpcUrl);
}

async function loadEvent() {
  const addr = $('eventAddr').value.trim();
  if (!ethers.isAddress(addr)) { log('活動合約地址格式不對。'); return; }
  const runner = state.signer ?? state.provider;
  state.ticket = new ethers.Contract(addr, TICKET_ABI, runner);
  try {
    const regAddr = await state.ticket.registry();
    state.registry = new ethers.Contract(regAddr, REGISTRY_ABI, runner);
    await refresh();
    log(`讀取活動 ${addr}`);
  } catch (err) {
    log(`讀取失敗：${errText(err)}`);
  }
}

async function refresh() {
  const t = state.ticket;
  if (!t) return;
  const [regs, minted, total, general, blindCount, genClaimed, blindClaimed, price, blindPrice, drawn, revealed,
    cancelled, deadline, seed, randomness, owner, balance] = await Promise.all([
    t.registrantCount(), t.mintedCount(), t.totalTickets(), t.generalTickets(), t.blindBoxCount(), t.generalClaimed(),
    t.blindBoxClaimed(), t.ticketPrice(), t.blindBoxPrice(), t.drawn(), t.blindBoxRevealed(), t.cancelled(),
    t.registrationDeadline(), t.publishedSeed(), t.drawRandomness(), t.owner(), state.provider.getBalance(t.target),
  ]);
  $('mRegistrants').textContent = regs.toLocaleString();
  $('mMinted').textContent = minted.toString();
  $('mMintedOf').textContent = `總票數 ${total}`;
  $('mGeneral').textContent = `${genClaimed} / ${general}`;
  $('mPrice').textContent = `票價 ${fmt(price)}`;
  $('mBlind').textContent = `${blindClaimed} / ${blindCount}`;
  $('mBlindPrice').textContent = `票價 ${fmt(blindPrice)}`;
  $('mBalance').textContent = ethers.formatEther(balance);
  $('regDeadline').textContent = when(deadline);
  $('seedHash').textContent = seed;
  $('randomness').textContent = drawn ? randomness : '尚未開獎';

  const now = Date.now() / 1000;
  const chips = [
    [cancelled ? '已取消' : '進行中', cancelled ? 'alert' : 'on'],
    [now < Number(deadline) ? '登記中' : '登記已截止', now < Number(deadline) ? 'on' : ''],
    [drawn ? '已開獎' : '尚未開獎', drawn ? 'on' : ''],
    [revealed ? '盲盒已揭曉' : '盲盒未揭曉', revealed ? 'on' : ''],
  ];
  $('statusRow').innerHTML = chips.map(([text, cls]) => `<span class="status ${cls}">${text}</span>`).join('');

  state.isOwner = !!state.address && owner.toLowerCase() === state.address.toLowerCase();
  state.isStaff = state.isOwner || (!!state.address && await state.registry.isStaff(t.target, state.address).catch(() => false));
  updateRole();
  $('drawBtn').disabled ||= drawn || cancelled;
  $('revealBtn').disabled ||= revealed || !drawn || cancelled;
  $('cancelBtn').disabled ||= cancelled;
}

function updateRole() {
  const signedIn = !!state.signer;
  document.querySelectorAll('[data-owner]').forEach((b) => { b.disabled = !state.isOwner; });
  document.querySelectorAll('[data-staff]').forEach((b) => { b.disabled = !state.isStaff; });
  document.querySelectorAll('[data-signed]').forEach((b) => { b.disabled = !signedIn; });
  if (!signedIn) { $('who').textContent = '尚未登入（唯讀）'; return; }
  const role = state.isOwner ? '主辦方' : state.isStaff ? '驗票人員' : '不是這場活動的主辦方或驗票人員';
  $('who').textContent = `${state.address.slice(0, 8)}…${state.address.slice(-6)} · ${role}`;
}

async function signIn() {
  try {
    if (LIVE) {
      const key = window.prompt('貼上主辦方或驗票人員帳號的私鑰。\n只存在這個分頁的記憶體，重新整理就登出。僅限測試網帳號。');
      if (!key) return;
      const k = key.trim();
      state.signer = new ethers.Wallet(k.startsWith('0x') ? k : `0x${k}`, state.provider);
    } else {
      state.signer = await state.provider.getSigner(0);
    }
    state.address = await state.signer.getAddress();
    $('signInBtn').textContent = '切換帳號';
    log(`登入 ${state.address}`);
    await loadEvent();
  } catch (err) {
    log(`登入失敗：${errText(err)}`);
  }
}

// ---------- actions ----------
$('drawBtn').addEventListener('click', () => send('drawResult', '開獎', async () => {
  // The node's estimate has come back short for large draws: pad it.
  const est = await state.ticket.drawWinners.estimateGas();
  return state.ticket.drawWinners({ gasLimit: (est * 3n) / 2n });
}));
$('revealBtn').addEventListener('click', () => send('revealResult', '揭曉盲盒', () => state.ticket.revealBlindBox()));
$('expireBtn').addEventListener('click', () => {
  if (!$('expireId').value.trim()) { $('expireResult').textContent = '請輸入 ME ID。'; return; }
  send('expireResult', '遞補', () => state.ticket.expireClaim(meIdOf($('expireId').value)));
});
$('checkInBtn').addEventListener('click', () => {
  const tokenId = $('ciToken').value.trim().replace(/^#/, '');
  if (!/^\d+$/.test(tokenId) || !$('ciMeId').value.trim()) { $('checkInResult').textContent = '請輸入票券編號和持票人的 ME ID。'; return; }
  send('checkInResult', `票券 #${tokenId} 入場`, () => state.ticket.checkIn(tokenId, meIdOf($('ciMeId').value)));
});
function staffAddr() {
  const a = $('staffAddr').value.trim();
  if (!ethers.isAddress(a)) { $('staffResult').textContent = '請輸入有效的 0x 地址。'; return null; }
  return a;
}
$('staffAddBtn').addEventListener('click', () => {
  const a = staffAddr();
  if (a) send('staffResult', '指派驗票人員', () => state.registry.setStaff(state.ticket.target, a, true));
});
$('staffRemoveBtn').addEventListener('click', () => {
  const a = staffAddr();
  if (a) send('staffResult', '取消指派', () => state.registry.setStaff(state.ticket.target, a, false));
});
$('staffCheckBtn').addEventListener('click', async () => {
  const a = staffAddr();
  if (!a || !state.registry) return;
  const yes = await state.registry.isStaff(state.ticket.target, a);
  $('staffResult').className = 'result';
  $('staffResult').textContent = yes ? `${a} 是這場活動的驗票人員。` : `${a} 不是驗票人員。`;
});
$('settleBtn').addEventListener('click', () => send('settleResult', '結算缺席', () => state.ticket.settleNoShows()));
$('withdrawBtn').addEventListener('click', () => send('withdrawResult', '提領', () => state.ticket.withdrawOrganizer()));
$('cancelBtn').addEventListener('click', () => {
  if (!window.confirm('確定取消這場活動？所有已領的票會自動退款，無法復原。')) return;
  send('cancelResult', '取消活動', () => state.ticket.cancelEvent());
});
$('signInBtn').addEventListener('click', signIn);
$('loadBtn').addEventListener('click', loadEvent);

// ---------- start ----------
state.provider = makeProvider();
$('eventAddr').value = LIVE ? CONFIG.testnet.contractAddress : CONFIG.localContractAddress;
$('netLine').textContent = LIVE
  ? `ME Network 測試網 · chainId ${CONFIG.testnet.chainId}`
  : `本機 Hardhat 節點 · ${CONFIG.localRpcUrl}`;
updateRole();
loadEvent();
