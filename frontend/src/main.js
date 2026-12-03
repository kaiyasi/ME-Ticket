// ME Ticket frontend — local scaffold.
// Three pages in one app: event + registration/lottery, my tickets, collection wall.
// UX-first: ME ID login + a few taps, no wallet/gas knowledge shown.
// Simulated in local demo: ME ID login, ME Pass QR, MEC payment flow state.
// Real on-chain calls are attempted only against the local Hardhat node
// (http://127.0.0.1:8545); if it is not running, the app falls back to
// simulated local state so the full flow can still be walked through.

import { ethers } from 'ethers';
import { CONFIG, CURRENT_EVENT } from './config.js';
import { EVENTS, dateLabel } from './events.js';
import { nftTicket, enableTilt } from './nftTicket.js';
import { themeIcon, setAccount, addHistory } from './chrome.js';
import { TICKET_ABI } from './abi.js';
import { verifyDraw, DEMO_VERIFICATION } from './verify.js';
import { createRelayerClient } from './relayer.js';
import { walletFromPhrase, walletFromKey } from './browserWallet.js';

// Live mode: served from a real host (not localhost), the page talks to the
// ME Hub testnet through the backend relayer instead of simulating.
const LIVE = !['localhost', '127.0.0.1', ''].includes(globalThis.location?.hostname ?? '');

// ---------- state ----------
const state = {
  meId: null, // simulated ME ID string, e.g. "fan-001"
  meIdHash: null, // bytes32 hash used on-chain
  connected: false, // local Hardhat node reachable
  contract: null,
  signer: null,
  registered: false,
  groupSize: 1,
  bundle: 0, // bundle chosen at registration (0 = ticket only)
  claimPriceMec: null, // total paid at claim: ticket + bundle add-on
  drawn: false,
  winner: false,
  waitlistPosition: 0,
  waitlistAhead: 0,
  claimed: false,
  checkedIn: false,
  transferred: false,
  returned: false,
  cancelled: false,
  blindBox: false,
  claimDeadlineMs: null,
  qrCounter: 0,
  drawBlockHash: null, // blockhash the on-chain draw used (block N-1)
};

const $ = (id) => document.getElementById(id);

// ---------- theme: light (red leads) / dark (blue leads) ----------
// The <head> script already set data-theme before CSS loaded; here we
// sync the toggle button and remember the choice for the next visit.
function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  const btn = $('themeToggle');
  themeIcon(btn, theme);
  try { localStorage.setItem('me-ticket-theme', theme); } catch { /* private mode: forget the choice */ }
}
(function initTheme() {
  const current = document.documentElement.getAttribute('data-theme') || 'light';
  applyTheme(current);
  $('themeToggle').addEventListener('click', () => {
    const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    applyTheme(next);
  });
})();

// ---------- helpers ----------
function hashMeId(meId) {
  return ethers.keccak256(ethers.toUtf8Bytes(meId));
}

function shortHash(h) {
  return h ? `${h.slice(0, 10)}…${h.slice(-6)}` : '—';
}

function setModeLine() {
  $('modeLine').textContent = state.connected
    ? '已連到本機 Hardhat 節點：合約呼叫會真的打到本機鏈。'
    : '本地示範模式：尚未連到本機 Hardhat 節點時，以模擬資料展示流程。先跑 `npx hardhat node` 再重新整理，即可連上本機鏈。';
}

// ---------- tabs ----------
document.querySelectorAll('.tabs button').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tabs button').forEach((b) => b.classList.remove('active'));
    document.querySelectorAll('.page').forEach((p) => p.classList.remove('active'));
    btn.classList.add('active');
    $(`page-${btn.dataset.page}`).classList.add('active');
    document.body.dataset.page = btn.dataset.page;
  });
});
document.body.dataset.page = 'event';

// ---------- ME ID login (simulated) ----------
async function doLiveLogin() {
  const secret = window.prompt('貼上 ME Pass 帳號的助記詞或私鑰。\n只存在這個分頁的記憶體，重新整理就登出。僅限測試網帳號。');
  if (!secret) return;
  const status = (t) => { $('loginState').textContent = t; const s = $('loginStepStatus'); if (s) s.textContent = t; };
  try {
    const t = secret.trim();
    const wallet = /^(0x)?[0-9a-fA-F]{64}$/.test(t) ? walletFromKey(t.startsWith('0x') ? t : `0x${t}`) : walletFromPhrase(t);
    status(`驗證 ME ID 中：${wallet.address}…`);
    const client = createRelayerClient({ signer: wallet.address, signArbitrary: wallet.signArbitrary });
    const me = await client.whoami();
    state.client = client;
    state.wallet = wallet;
    state.meId = `DID ${me.did}`;
    state.meIdHash = me.meId;
    setAccount({ address: wallet.address, evm: wallet.evmAddress, did: me.did, kyc: me.kycLevel });
    $('loginBtn').textContent = '切換 ME ID';
    status(`已登入：${wallet.address}（ME ID ${me.did}，${me.kycLevel} 已驗證）`);
    const reg = await state.readContract.registrants(me.meId);
    if (reg.wallet !== ethers.ZeroAddress) {
      state.registered = true;
      state.bundle = Number(reg.bundle);
      $('registerResult').textContent = '這個 ME ID 已經登記過這場活動。';
      if (await state.readContract.drawn()) await loadLiveDraw();
      const tokenId = await findMyToken();
      if (tokenId !== null) {
        state.claimed = true;
        liveTicketReady(tokenId);
        $('claimResult').textContent = `你持有票券 #${tokenId}。`;
      }
    }
    if (!state.claimed) {
      $('transferTo').placeholder = '要購買的票券編號（由賣方提供）';
      $('transferBtn').textContent = '以票面價購買轉讓票';
      $('transferBtn').disabled = !state.registered;
    }
    updateFlow();
  } catch (err) {
    status(`登入失敗：${err.message}`);
  }
}

// The fan's ticket on the live event: scan minted ids (≤ totalTickets plus
// promotions; the RPC caps eth_getLogs ranges, so events are not used).
async function findMyToken() {
  const c = state.readContract;
  for (let start = 0; ; start += 20) {
    const ids = await Promise.all([...Array(20)].map((_, k) => c.mintedTokenIds(start + k).catch(() => null)));
    const owners = await Promise.all(ids.map((id) => (id === null ? null : c.ownerOf(id).catch(() => null))));
    const i = owners.findIndex((o) => o && o.toLowerCase() === state.wallet.evmAddress.toLowerCase());
    if (i >= 0) return ids[i];
    if (ids.includes(null)) return null;
  }
}

function liveTicketReady(tokenId) {
  state.tokenId = tokenId;
  $('claimBtn').disabled = true;
  $('transferBtn').disabled = true; // buying is the buyer's action, see below
  $('returnBtn').disabled = false;
  $('checkinBtn').disabled = false;
}

async function loadLiveDraw() {
  const c = state.readContract;
  state.drawn = true;
  state.winner = await c.isWinner(state.meIdHash);
  state.blindBox = state.winner ? await c.isBlindBoxWinner(state.meIdHash) : false;
  if (!state.winner) {
    state.waitlistPosition = Number(await c.waitlistPositionOf(state.meIdHash));
    state.waitlistAhead = Math.max(0, state.waitlistPosition - 1);
  }
  renderDrawResult();
}

function doLogin() {
  if (LIVE) return doLiveLogin();
  // Simulated ME ID login: no wallet / gas knowledge is shown to the user.
  // In production this is the real ME ID login; locally it mints a demo identity.
  const n = Math.floor(Math.random() * 900) + 100;
  state.meId = `fan-${n}`;
  state.meIdHash = hashMeId(state.meId);
  $('loginState').textContent = `已登入：${state.meId}（ME ID 已驗證）`;
  $('loginBtn').textContent = '切換 ME ID';
  const stepStatus = $('loginStepStatus');
  if (stepStatus) stepStatus.textContent = `已登入：${state.meId}（ME ID 已驗證）。`;
  updateFlow();
}
$('loginBtn').addEventListener('click', doLogin);
const loginStepBtn = $('loginStepBtn');
if (loginStepBtn) loginStepBtn.addEventListener('click', doLogin);

// ---------- guided flow: 5 steps, only the current one prominent ----------
// Step state is derived from the same state the contract flow already uses:
// 1 login (meId) -> 2 register (registered) -> 3 draw (drawn)
// -> 4 claim (claimed, winners only) -> 5 entry (checkedIn).
function updateFlow() {
  queueMicrotask(renderTicketVisual);
  const done = { 1: !!state.meId, 2: state.registered, 3: state.drawn, 4: state.claimed, 5: state.checkedIn };
  const summaries = {
    1: state.meId ? `已完成：已用 ME ID ${state.meId} 登入。` : '',
    2: state.registered ? `已完成：已登記，共 ${state.groupSize} 人，同池一起抽。套票：${bundleName(state.bundle)}。` : '',
    3: state.drawn ? (state.winner ? '已完成：抽中了，請去「我的票券」領票。' : `已完成：沒抽中，候補第 ${state.waitlistPosition} 位，自動等遞補。`) : '',
    4: state.claimed ? `已完成：已用 ${state.claimPriceMec || CONFIG.ticketPriceMec} MEC 領票（${bundleName(state.bundle)}）。` : '',
    5: state.checkedIn ? '已完成：已入場，票翻成金色收藏版了。' : '',
  };
  const stepperEl = document.getElementById('stepper');
  if (stepperEl) stepperEl.style.setProperty('--flow', String(Math.min(4, Object.values(done).filter(Boolean).length) / 4));
  // Current step = first step not yet done (step 4 is unreachable for
  // waitlisted users, so it stays locked with its waitlist note).
  let current = 1;
  for (let i = 1; i <= 5; i++) { if (!done[i]) { current = i; break; } if (i === 5) current = 6; }
  if (state.drawn && !state.winner) current = 4; // waitlisted: flow waits at claim
  for (let i = 1; i <= 5; i++) {
    const card = document.querySelector(`.step-card[data-step="${i}"]`);
    const li = document.querySelector(`#stepper li[data-step="${i}"]`);
    const pill = $(`pill${i}`);
    const sum = $(`sum${i}`);
    const lock = $(`lock${i}`);
    const isDone = done[i];
    const isCurrent = i === current;
    const isLocked = !isDone && !isCurrent;
    if (card) {
      card.classList.toggle('done', isDone);
      card.classList.toggle('current', isCurrent);
      card.classList.toggle('locked', isLocked);
    }
    if (li) {
      li.classList.toggle('done', isDone);
      li.classList.toggle('current', isCurrent);
      li.classList.toggle('locked', isLocked);
      const st = li.querySelector('.step-state');
      if (st) st.textContent = isDone ? '已完成' : isCurrent ? '進行中' : '未開始';
    }
    if (pill) pill.textContent = isDone ? '已完成' : isCurrent ? '進行中' : '未開始';
    if (sum) { sum.hidden = !isDone; sum.textContent = summaries[i]; }
    if (lock) {
      // Step 4 has its own waitlist note when drawn but not a winner.
      if (i === 4 && state.drawn && !state.winner) {
        lock.hidden = false;
        lock.textContent = `候補中：第 ${state.waitlistPosition} 位，遞補後才能領票。`;
      } else {
        lock.hidden = !isLocked;
      }
    }
  }
}
function showPage(page) {
  document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('active', b.dataset.page === page));
  document.querySelectorAll('.page').forEach((p) => p.classList.toggle('active', p.id === `page-${page}`));
  document.body.dataset.page = page;
}
document.querySelectorAll('[data-jump]').forEach((b) => b.addEventListener('click', () => {
  showPage(b.dataset.jump);
  $('stepper').scrollIntoView({ behavior: 'smooth', block: 'start' });
}));

// The ticket figure on "my tickets" mirrors the flow state.
function ticketState() {
  if (state.returned || state.transferred) return 'void';
  if (state.checkedIn) return 'collectible';
  if (state.blindBox && !state.blindRevealed) return 'blind';
  return 'pass';
}
function myTicketProps() {
  const st = ticketState();
  return {
    state: st, title: CURRENT_EVENT.title, image: CURRENT_EVENT.image, date: dateLabel(CURRENT_EVENT.date),
    venue: `${CURRENT_EVENT.city} · ${CURRENT_EVENT.venue}`, holder: state.meId, tokenId: state.tokenId ?? (state.claimed ? 1 : null),
    total: CONFIG.totalTickets, kind: state.blindBox ? '盲盒票' : '一般票', bundle: bundleName(state.bundle),
    checkedInAt: state.checkedIn ? new Date().toLocaleDateString('zh-TW') : '', voidText: state.returned ? 'RETURNED' : 'TRANSFERRED',
  };
}
function renderTicketVisual() {
  const slot = $('ticketVisual');
  if (!slot) return;
  slot.innerHTML = nftTicket(myTicketProps());
  enableTilt(slot);
}

// Stepper click jumps to the tab that step lives on.
document.querySelectorAll('#stepper li').forEach((li) => {
  li.addEventListener('click', () => {
    const page = li.dataset.page;
    document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('active', b.dataset.page === page));
    document.querySelectorAll('.page').forEach((p) => p.classList.remove('active'));
    $(`page-${page}`).classList.add('active');
    document.body.dataset.page = page;
  });
});
updateFlow();

// ---------- bundles (organizer selector ON for the ME Live 2026 demo) ----------
// Bundle add-on in MEC, on top of the ticket face value. Total claim price
// = ticket (1 MEC general, 0.5 MEC blind-box) + add-on. The bundle never
// affects the draw: same pool, same winners.
function bundleById(id) {
  return CONFIG.bundles.find((b) => b.id === id) || CONFIG.bundles[0];
}
function bundleName(id) {
  return bundleById(id).name;
}
// Total claim price in MEC as a string, given whether the ticket is blind-box.
function bundleTotalMec(bundleId, blindBox) {
  const base = blindBox ? Number(CONFIG.blindBoxPriceMec) : Number(CONFIG.ticketPriceMec);
  const total = base + Number(bundleById(bundleId).addonMec);
  return total.toFixed(1).replace(/\.0$/, '');
}
function updateBundleDisplay() {
  const total = bundleTotalMec(state.bundle, state.blindBox);
  const b = bundleById(state.bundle);
  const totalEl = $('bundleTotal');
  if (totalEl) totalEl.textContent = `已選：${b.name} — 領票共 ${total} MEC（票價 ${state.blindBox ? CONFIG.blindBoxPriceMec : CONFIG.ticketPriceMec} MEC + 套票加價 ${b.addonMec} MEC）`;
  const line = $('bundleLine');
  if (line) line.textContent = `套票：${b.name} — 領票共 ${total} MEC（含票價 ${state.blindBox ? CONFIG.blindBoxPriceMec : CONFIG.ticketPriceMec} MEC + 套票加價 ${b.addonMec} MEC）。退票 / 取消時全額退回。`;
  const claimBtn = $('claimBtn');
  if (claimBtn && state.drawn && state.winner) claimBtn.textContent = `一鍵領票（${total} MEC）`;
}
function renderBundleOptions() {
  const wrap = $('bundleOptions');
  if (!wrap || !CONFIG.bundleEnabled) {
    const fields = $('bundleFields');
    if (fields) fields.hidden = true;
    return;
  }
  wrap.innerHTML = '';
  for (const b of CONFIG.bundles) {
    const label = document.createElement('label');
    label.className = 'bundle-opt';
    label.innerHTML = `<input type="radio" name="bundle" value="${b.id}"${b.id === 0 ? ' checked' : ''} />` +
      `<span class="bundle-opt-name">${b.name}</span>` +
      `<span class="bundle-opt-price">+${b.addonMec} MEC · 共 ${b.totalMec} MEC</span>` +
      `<span class="bundle-opt-note">${b.note}</span>`;
    label.querySelector('input').addEventListener('change', () => {
      state.bundle = b.id;
      updateBundleDisplay();
    });
    wrap.appendChild(label);
  }
  updateBundleDisplay();
}
renderBundleOptions();

// ---------- registration ----------
$('regMode').addEventListener('change', (e) => {
  $('groupFields').hidden = e.target.value !== 'group';
});

$('registerBtn').addEventListener('click', async () => {
  if (!state.meId) {
    $('registerResult').textContent = '請先以 ME ID 登入，再登記。';
    return;
  }
  const mode = $('regMode').value;
  let ids = [state.meId];
  if (mode === 'group') {
    const extra = $('groupIds').value.split('\n').map((s) => s.trim()).filter(Boolean);
    ids = [state.meId, ...extra];
    if (ids.length < 2 || ids.length > 4) {
      $('registerResult').textContent = '團體登記共 2–4 人，請輸入 1–3 位同行者。';
      return;
    }
  }
  state.groupSize = ids.length;
  try {
    if (LIVE) {
      // Group: the other members give their ME ID DID numbers; each of them
      // must have signed in on this site once so the platform knows their ME ID.
      const others = ids.slice(1);
      if (others.some((d) => !/^\d+$/.test(d))) {
        $('registerResult').textContent = '團員請填 ME ID 的 DID 數字（每位團員要先在本站登入過一次）。';
        return;
      }
      $('registerResult').textContent = '送出中：簽章 → 後端驗證 ME ID → 上鏈…';
      const r = ids.length > 1
        ? await state.client.registerGroup([state.meIdHash, ...others.map((d) => ethers.keccak256(ethers.toUtf8Bytes(`me-did:${d}`)))], state.bundle)
        : await state.client.register(state.bundle);
      addHistory({ event: CURRENT_EVENT.slug, action: '報名抽籤', tx: r.txHash });
      $('registerResult').textContent = `登記成功（ME 測試網）：交易 ${r.txHash}，區塊 ${r.block}。套票：${bundleName(state.bundle)}。`;
      $('transferBtn').disabled = false;
    } else if (state.contract && state.signer) {
      if (state.bundle > 0) {
        // Bundle on: register with the chosen bundle (one bundle per
        // registrant / per group, recorded on-chain at registration).
        if (ids.length === 1) {
          const tx = await state.contract.registerWithBundle(state.meIdHash, state.bundle);
          await tx.wait();
        } else {
          const hashes = ids.map(hashMeId);
          const tx = await state.contract.registerGroupWithBundle(hashes, state.bundle);
          await tx.wait();
        }
      } else if (ids.length === 1) {
        const tx = await state.contract.register(state.meIdHash);
        await tx.wait();
      } else {
        const hashes = ids.map(hashMeId);
        const tx = await state.contract.registerGroup(hashes);
        await tx.wait();
      }
      $('registerResult').textContent = `登記成功（已上本機鏈）：${ids.join('、')}，共 ${ids.length} 人，同池一起抽。套票：${bundleName(state.bundle)}，領票共 ${bundleTotalMec(state.bundle, false)} MEC。`;
    } else {
      $('registerResult').textContent = `登記成功（本地模擬）：${ids.join('、')}，共 ${ids.length} 人，同池一起抽。套票：${bundleName(state.bundle)}，領票共 ${bundleTotalMec(state.bundle, false)} MEC。已登記人數：${CONFIG.demoRegistrants} 人。`;
    }
    state.registered = true;
    updateFlow();
  } catch (err) {
    $('registerResult').textContent = `登記失敗：${err.shortMessage || err.message}`;
  }
});

// ---------- draw (30 seconds, published seed, recomputable) ----------
$('seedText').textContent = CONFIG.publishedSeed;

function simulatedDraw() {
  // Deterministic-ish demo draw from the published seed + group size.
  const seedNum = Number(BigInt(ethers.keccak256(ethers.toUtf8Bytes(CONFIG.publishedSeed))) % 1000n);
  state.winner = seedNum % 10 < 1 || state.groupSize > 1; // demo: ~10% win, groups shown winning together
  if (state.winner) {
    state.waitlistPosition = 0;
    state.waitlistAhead = 0;
    state.blindBox = seedNum % 20 === 0; // ~5% blind-box among winners in demo
  } else {
    state.waitlistPosition = (seedNum % 800) + 101; // 101–900 of 900 waitlist
    state.waitlistAhead = state.waitlistPosition - 1;
  }
  state.drawn = true;
  state.claimDeadlineMs = Date.now() + CONFIG.claimWindowHours * 3600 * 1000;
  renderDrawResult();
}

function renderDrawResult() {
  updateFlow();
  if (state.winner) {
    $('drawStatus').textContent = `開獎完成：你抽中了${state.blindBox ? '（盲盒票，票價較便宜，座位待揭曉）' : ''}！請在 24 小時內一鍵領票。`;
    $('claimStatus').textContent = `已抽中，請在 24 小時內領票。套票：${bundleName(state.bundle)}。`;
    updateBundleDisplay();
    $('claimBtn').disabled = false;
    $('waitlistText').textContent = '你已抽中，不在候補名單。';
    $('waitPos').textContent = '—';
    $('waitAhead').textContent = '—';
    $('waitEta').textContent = '—';
  } else {
    $('drawStatus').textContent = `開獎完成：這次沒抽中，已自動成為候補，不用重新登記。`;
    $('waitlistText').textContent = `候補中：第 ${state.waitlistPosition} 位，前面還有 ${state.waitlistAhead} 人。有人退票或逾期未領，就會依序遞補。`;
    $('waitPos').textContent = String(state.waitlistPosition);
    $('waitAhead').textContent = String(state.waitlistAhead);
    $('waitEta').textContent = `約 ${Math.ceil(state.waitlistAhead / 20)} 天（依退票速度估算，僅供參考）`;
    $('claimStatus').textContent = '候補中：尚未抽中，遞補後會在這裡出現領票按鈕。';
  }
}

$('drawBtn').addEventListener('click', async () => {
  if (!state.registered) {
    $('drawStatus').textContent = '請先登記，再開獎。';
    return;
  }
  if (state.drawn) {
    $('drawStatus').textContent = '單次抽籤：已經開過獎了，不會重抽。';
    return;
  }
  if (LIVE) {
    try {
      if (await state.readContract.drawn()) await loadLiveDraw();
      else $('drawStatus').textContent = '還沒開獎。開獎由主辦方在鏈上執行，開獎後再按一次查看結果。';
    } catch (err) {
      $('drawStatus').textContent = `讀取鏈上狀態失敗：${err.shortMessage || err.message}`;
    }
    return;
  }
  $('drawBtn').disabled = true;
  $('drawProgress').hidden = false;
  let left = CONFIG.drawSeconds;
  $('drawStatus').textContent = `開獎中… ${left} 秒`;
  const timer = setInterval(async () => {
    left -= 1;
    $('drawBar').style.width = `${((CONFIG.drawSeconds - left) / CONFIG.drawSeconds) * 100}%`;
    if (left > 0) {
      $('drawStatus').textContent = `開獎中… ${left} 秒`;
      return;
    }
    clearInterval(timer);
    $('drawProgress').hidden = true;
    $('drawBtn').disabled = false;
    try {
      if (state.contract) {
        const tx = await state.contract.drawWinners();
        const receipt = await tx.wait();
        // The contract draws with blockhash(block.number - 1) of the draw
        // block, so the verification input is the previous block's hash.
        const prevBlock = await state.contract.runner.provider.getBlock(receipt.blockNumber - 1);
        state.drawBlockHash = prevBlock.hash;
        state.drawn = true;
        state.winner = await state.contract.isWinner(state.meIdHash);
        state.blindBox = state.winner ? await state.contract.isBlindBoxWinner(state.meIdHash) : false;
        if (!state.winner) {
          const waitlist = await state.contract.getWaitlist();
          const idx = waitlist.findIndex((w) => w.toLowerCase() === state.meIdHash.toLowerCase());
          state.waitlistPosition = idx >= 0 ? idx + 1 : 0;
          state.waitlistAhead = Math.max(0, state.waitlistPosition - 1);
        }
        // Auto-fill the verification card from the live draw. The full
        // registrant list is not in this page (only the current user
        // registered here), so the judge pastes it — or uses Load demo.
        $('verifySeed').value = CONFIG.publishedSeed;
        $('verifyBlockhash').value = state.drawBlockHash;
        $('verifyTickets').value = String(CONFIG.totalTickets);
        $('verifyOnchain').value = (await state.contract.getWinners()).join('\n');
        $('verifyResult').textContent = '已帶入本次開獎的種子、blockhash 與鏈上中獎名單。貼上登記名單後按「執行驗證」即可對照。';
        state.claimDeadlineMs = Date.now() + CONFIG.claimWindowHours * 3600 * 1000;
        renderDrawResult();
      } else {
        simulatedDraw();
      }
    } catch (err) {
      $('drawStatus').textContent = `開獎失敗：${err.shortMessage || err.message}`;
    }
  }, 1000);
});

$('recomputeBtn').addEventListener('click', async () => {
  try {
    if (state.contract) {
      const block = await state.contract.runner.provider.getBlock('latest');
      const r = await state.contract.computeRandomness(block.hash);
      $('recomputeResult').textContent = `重算結果：${shortHash(r)}（公開種子 + 區塊雜湊，任何人都能重算）`;
    } else {
      const r = ethers.keccak256(ethers.toUtf8Bytes(`${CONFIG.publishedSeed}:demo-block`));
      $('recomputeResult').textContent = `重算結果（本地模擬）：${shortHash(r)}（公開種子 + 區塊雜湊，任何人都能重算）`;
    }
  } catch (err) {
    $('recomputeResult').textContent = `重算失敗：${err.message}`;
  }
});

// ---------- embedded draw verification (same logic as verification/index.html) ----------
$('verifyDemoBtn').addEventListener('click', () => {
  $('verifySeed').value = DEMO_VERIFICATION.seedText;
  $('verifyBlockhash').value = DEMO_VERIFICATION.blockHash;
  $('verifyTickets').value = String(DEMO_VERIFICATION.tickets);
  $('verifyRegistrants').value = DEMO_VERIFICATION.registrantsText;
  $('verifyOnchain').value = DEMO_VERIFICATION.onchainText;
  $('verifyResult').textContent = '已載入已驗證的示範（3 張票、4 組、10 人）。按「執行驗證」應顯示 MATCH。';
});

$('verifyRunBtn').addEventListener('click', () => {
  try {
    const out = verifyDraw({
      seedInput: $('verifySeed').value,
      blockHash: $('verifyBlockhash').value,
      tickets: $('verifyTickets').value,
      registrantsText: $('verifyRegistrants').value,
      onchainText: $('verifyOnchain').value,
    });
    if (out.refused) {
      $('verifyResult').textContent = `拒絕驗證：有影響抽籤的主辦方選項被開啟（${out.enabled.join('、')}）。本工具只驗證預設鎖定規則的抽籤。`;
      return;
    }
    const r = out.result;
    const orderLabels = r.order.map((g) => out.groups[g].groupId).join(' → ');
    let text = `公開種子雜湊：${shortHash(out.seed)}\n`;
    text += `drawRandomness：${shortHash(out.drawRandomness)}\n`;
    text += `洗牌順序：${orderLabels}\n`;
    text += `中獎（${r.winners.length} 人）：${r.winners.join('、')}\n`;
    text += `候補（${r.waitlist.length} 人）：${r.waitlist.slice(0, 10).join('、')}${r.waitlist.length > 10 ? `……等 ${r.waitlist.length} 人` : ''}\n`;
    text += `盲盒中獎（${r.blindBoxWinners.length} 人）：${r.blindBoxWinners.join('、') || '無'}\n`;
    if (out.comparison) {
      text += `鏈上中獎名單對照：${out.comparison.ok ? 'MATCH ✓' : 'MISMATCH ✗'}（貼上 ${out.comparison.expectedCount} 人，對算出 ${out.comparison.computedCount} 人）`;
    } else {
      text += '未貼上鏈上中獎名單，所以只顯示重算結果，沒有對照。';
    }
    $('verifyResult').textContent = text;
  } catch (err) {
    $('verifyResult').textContent = `驗證失敗：${err.message}`;
  }
});

// ---------- claim / transfer / return / check-in ----------
$('claimBtn').addEventListener('click', async () => {
  try {
    // Claim price = ticket face value + bundle add-on, in MEC.
    // On-chain, the contract quotes it via priceFor(); in local demo
    // mode it is computed from the config the same way.
    let price;
    let priceMec;
    if (LIVE) {
      priceMec = ethers.formatEther(await state.readContract.priceFor(state.meIdHash));
      const paymentTx = window.prompt(`請在 ME Pass 轉 ${priceMec} MEC 到 ${CONFIG.testnet.treasuryAddress}，完成後貼上交易雜湊。`);
      if (!paymentTx) return;
      $('claimResult').textContent = '確認付款並領票中…';
      const r = await state.client.claim(paymentTx.trim());
      addHistory({ event: CURRENT_EVENT.slug, action: '付款領票', tx: r.txHash });
      state.claimed = true;
      state.claimPriceMec = priceMec;
      updateFlow();
      const tokenId = await findMyToken();
      liveTicketReady(tokenId);
      $('claimResult').textContent = `領票成功（ME 測試網）：票券 #${tokenId}，已付 ${priceMec} MEC，交易 ${r.txHash}。`;
      renderWall();
      return;
    }
    if (state.contract) {
      price = await state.contract.priceFor(state.meIdHash);
      priceMec = ethers.formatEther(price);
    } else {
      priceMec = bundleTotalMec(state.bundle, state.blindBox);
      price = ethers.parseEther(priceMec);
    }
    if (state.contract) {
      const tx = await state.contract.claimTicket(state.meIdHash, { value: price });
      await tx.wait();
    }
    state.claimed = true;
    state.claimPriceMec = priceMec;
    updateFlow();
    $('claimResult').textContent = `領票成功：已用 ${priceMec} MEC 領票（${bundleName(state.bundle)}：票價 ${state.blindBox ? CONFIG.blindBoxPriceMec : CONFIG.ticketPriceMec} MEC + 套票加價 ${bundleById(state.bundle).addonMec} MEC，本地${state.contract ? '已上鏈' : '模擬'}），票已 lazy mint。`;
    $('claimBtn').disabled = true;
    $('transferBtn').disabled = false;
    $('returnBtn').disabled = false;
    $('checkinBtn').disabled = false;
    renderWall();
  } catch (err) {
    $('claimResult').textContent = `領票失敗：${err.shortMessage || err.message}`;
  }
});

// Live: a transfer is a face-value purchase started by the buyer (the
// contract pays the seller 95% and the organizer 5%). The seller tells the
// buyer the ticket number; the buyer enters it here.
async function liveBuy() {
  const tokenId = $('transferTo').value.trim().replace(/^#/, '');
  if (!/^\d+$/.test(tokenId)) {
    $('transferResult').textContent = '請輸入要購買的票券編號（由賣方提供）。';
    return;
  }
  try {
    const priceMec = ethers.formatEther(await state.readContract.tokenPricePaid(tokenId));
    const paymentTx = window.prompt(`以票面價 ${priceMec} MEC 購買票券 #${tokenId}：請在 ME Pass 轉 ${priceMec} MEC 到 ${CONFIG.testnet.treasuryAddress}，完成後貼上交易雜湊。`);
    if (!paymentTx) return;
    $('transferResult').textContent = '確認付款並轉讓中…';
    const r = await state.client.transfer(tokenId, paymentTx.trim());
    addHistory({ event: CURRENT_EVENT.slug, action: '承接轉讓', tx: r.txHash });
    state.claimed = true;
    liveTicketReady(BigInt(tokenId));
    updateFlow();
    $('transferResult').textContent = `已買下票券 #${tokenId}（票面價 ${priceMec} MEC，5% 給主辦方），交易 ${r.txHash}。轉讓限一次，24 小時內不能退票。`;
  } catch (err) {
    $('transferResult').textContent = `購買失敗：${err.message}`;
  }
}

$('transferBtn').addEventListener('click', async () => {
  if (LIVE) return liveBuy();
  const to = $('transferTo').value.trim();
  if (!to) {
    $('transferResult').textContent = '請輸入對方的 ME ID。';
    return;
  }
  if (state.transferred) {
    $('transferResult').textContent = '轉讓限一次，已經轉讓過了。';
    return;
  }
  state.transferred = true;
  $('transferResult').textContent = `已轉讓給 ${to}（由對方按票面價付款，限一次；5% 版稅已自動分給主辦方）。此票已不在你名下。`;
  $('transferBtn').disabled = true;
  $('returnBtn').disabled = true;
  $('checkinBtn').disabled = true;
});

$('returnBtn').addEventListener('click', async () => {
  if (LIVE) {
    if (!window.confirm(`確定退回票券 #${state.tokenId}？會按票面價退款，候補第一名自動遞補。`)) return;
    try {
      $('transferResult').textContent = '退票中…';
      const r = await state.client.returnTicket(state.tokenId);
      addHistory({ event: CURRENT_EVENT.slug, action: '退票', tx: r.txHash });
      $('transferResult').textContent = `已退票：MEC 退回你的地址，候補第一名已遞補。交易 ${r.txHash}。`;
      state.returned = true;
      $('returnBtn').disabled = true;
      $('checkinBtn').disabled = true;
    } catch (err) {
      $('transferResult').textContent = `退票失敗：${err.message}`;
    }
    return;
  }
  state.returned = true;
  renderTicketVisual();
  $('transferResult').textContent = '已退回官方票池，按票面價退款，候補第一名自動遞補。';
  $('transferBtn').disabled = true;
  $('returnBtn').disabled = true;
  $('checkinBtn').disabled = true;
});

$('cancelSimBtn').addEventListener('click', () => {
  state.cancelled = true;
  $('cancelStatus').textContent = '活動已取消（本地模擬）：合約自動按票面價以 MEC 退款，退款狀態：已退款。';
});

// ---------- dynamic QR, 15-second refresh (simulated) ----------
function drawQr() {
  const canvas = $('qrCanvas');
  const ctx = canvas.getContext('2d');
  const code = `ME-${state.meId || 'guest'}-${state.qrCounter}-${Math.floor(Date.now() / 1000)}`;
  $('qrCode').textContent = code;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, 180, 180);
  ctx.fillStyle = '#111';
  let seed = state.qrCounter * 2654435761;
  for (let y = 0; y < 9; y++) {
    for (let x = 0; x < 9; x++) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      if (seed % 2 === 0) ctx.fillRect(10 + x * 18, 10 + y * 18, 16, 16);
    }
  }
  // Corner markers, like a QR code.
  ctx.fillRect(10, 10, 48, 48);
  ctx.fillRect(122, 10, 48, 48);
  ctx.fillRect(10, 122, 48, 48);
  ctx.fillStyle = '#fff';
  ctx.fillRect(20, 20, 28, 28);
  ctx.fillRect(132, 20, 28, 28);
  ctx.fillRect(20, 132, 28, 28);
}

let qrLeft = CONFIG.qrRefreshSeconds;
setInterval(() => {
  qrLeft -= 1;
  if (qrLeft <= 0) {
    state.qrCounter += 1;
    qrLeft = CONFIG.qrRefreshSeconds;
    drawQr();
  }
  $('qrCountdown').textContent = String(qrLeft);
}, 1000);
drawQr();

// ---------- check-in: ticket flips to gold collectible ----------
$('checkinBtn').addEventListener('click', () => {
  state.checkedIn = true;
  updateFlow();
  $('checkinResult').textContent = '入場成功：票已翻成金色收藏版，收藏牆上的票也跟著翻面了。';
  renderWall();
});

// ---------- claim countdown + reminders (12h / 23h) ----------
setInterval(() => {
  if (!state.claimDeadlineMs) return;
  const leftMs = state.claimDeadlineMs - Date.now();
  if (leftMs <= 0) {
    $('claimCountdown').textContent = '已逾期：未領的票已自動給下一位候補。';
    $('claimBtn').disabled = true;
    return;
  }
  const hours = Math.floor(leftMs / 3600000);
  const mins = Math.floor((leftMs % 3600000) / 60000);
  $('claimCountdown').textContent = `${hours} 小時 ${mins} 分`;
  const elapsedHours = CONFIG.claimWindowHours - leftMs / 3600000;
  if (elapsedHours >= 12) $('rem12').textContent = '已發送（ME Pass 推播）';
  if (elapsedHours >= 23) $('rem23').textContent = '已發送（ME Pass 推播）';
}, 1000);

// ---------- collection wall: DISC tracklist — generative ticket art ----------
// Each tile gets a small layered SVG scene (sound waves, guitar strings,
// stage-light beams, halftone dots) in one of five editorial tones.
// Ticket red leads, teal-blue-grey only as a small accent, plus GIVEN
// secondaries (dusty rose, muted sage, warm wood). No flat colour fill,
// no random hue wheel — that was the flat AI look.

// Collection art: a flat colour block per edition (blue = ticket,
// ink = blind box, gold = collectible) with the ticket number.
function artSVG(seedStr) {
  return `<span class="art-no">${seedStr.replace('METICKET ', '')}</span>`;
}

function renderWall() {
  const wall = $('wall');
  const cards = [];
  if (state.claimed) cards.push(nftTicket(myTicketProps()));
  // Sample of a past event's collectible edition, so the upgrade is visible before your own check-in.
  const past = EVENTS.find((e) => !e.open);
  cards.push(nftTicket({ state: 'collectible', title: past.title, image: past.image, date: dateLabel(past.date),
    venue: `${past.city} · ${past.venue}`, holder: '範例', tokenId: 12, total: 40, kind: '一般票', checkedInAt: past.date.slice(0, 10) }));
  wall.innerHTML = cards.join('');
  enableTilt(wall);
  const badges = $('badges');
  if (state.checkedIn) {
    badges.innerHTML = '<span class="badge">首次入場</span><span class="badge">抽籤權重 +1%</span><span class="badge locked">連續參加 2 場（未解鎖）</span>';
  }
}
renderWall();

// ---------- connect to local Hardhat node (best effort) ----------
async function connectLocal() {
  if (LIVE) {
    const provider = new ethers.JsonRpcProvider(CONFIG.testnet.rpcUrl, CONFIG.testnet.chainId, { staticNetwork: true });
    state.readContract = new ethers.Contract(CONFIG.testnet.contractAddress, TICKET_ABI, provider);
    $('modeLine').textContent = `ME 測試網模式：活動合約 ${CONFIG.testnet.contractAddress}（chainId ${CONFIG.testnet.chainId}）。登入、登記與領票都會真的上鏈；簽章暫用網頁錢包，等 ME Pass 公開簽章介面後改接 ME Pass。`;
    return;
  }
  try {
    const provider = new ethers.JsonRpcProvider(CONFIG.localRpcUrl);
    await provider.getBlockNumber();
    const signer = await provider.getSigner(0);
    const contract = new ethers.Contract(CONFIG.localContractAddress, TICKET_ABI, signer);
    // Probe: read a view function. If the address has no contract yet, stay in demo mode.
    await contract.totalTickets();
    state.connected = true;
    state.contract = contract;
    state.signer = signer;
    $('modeLine').textContent = `已連到本機 Hardhat 節點，合約 ${CONFIG.localContractAddress}。`;
  } catch {
    state.connected = false;
    state.contract = null;
  }
  setModeLine();
}
connectLocal();
