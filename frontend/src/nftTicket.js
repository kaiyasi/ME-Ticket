// ME Ticket — NFT ticket card. One component for every state:
// pass (valid ticket), blind (seat not revealed), collectible (checked in:
// the token upgrades to the collectible edition), void (transferred/returned).
const esc = (t) => String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export function nftTicket(o) {
  const st = o.state ?? 'pass';
  const no = o.tokenId != null ? String(o.tokenId).padStart(3, '0') : '—';
  const edition = o.total ? `No. ${no} / ${o.total}` : `No. ${no}`;
  const label = { pass: 'NFT 票券', blind: '盲盒 NFT', collectible: '收藏版 NFT', void: 'NFT 票券' }[st];
  const stamp = st === 'collectible' ? `<div class="nft-stamp"><span>ATTENDED</span><small>${esc(o.checkedInAt ?? '')}</small></div>`
    : st === 'void' ? `<div class="nft-stamp void"><span>${esc(o.voidText ?? 'VOID')}</span></div>` : '';
  const traits = st === 'collectible'
    ? ['已入場', '抽籤權重 +1%', o.kind].filter(Boolean)
    : [o.kind, o.bundle && o.bundle !== '只有票' ? o.bundle : null].filter(Boolean);
  return `<article class="nft nft-${st}" data-tilt>
    <div class="nft-frame">
      <div class="nft-art" style="background-image:url('${esc(o.image)}')">
        <span class="nft-label">${label}</span>
        <span class="nft-edition">${edition}</span>
        ${st === 'blind' ? '<span class="nft-seal">座位待揭曉</span>' : ''}
        ${stamp}
      </div>
      <div class="nft-perf" aria-hidden="true"></div>
      <div class="nft-info">
        <h4>${esc(o.title)}</h4>
        <p class="nft-when">${esc(o.date)}</p>
        <p class="nft-where">${esc(o.venue)}</p>
        <ul class="nft-traits">${traits.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>
        <div class="nft-foot">
          <span><small>持有人</small>${esc(o.holder ?? '—')}</span>
          <span class="nft-chain">ERC-721 · ME Network</span>
        </div>
      </div>
      ${st === 'collectible' ? '<div class="nft-foil" aria-hidden="true"></div>' : ''}
    </div>
  </article>`;
}

// Pointer tilt + foil follow for collectibles (skipped with reduced motion).
export function enableTilt(root = document) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  root.querySelectorAll('.nft-collectible[data-tilt]').forEach((card) => {
    if (card.dataset.tiltOn) return;
    card.dataset.tiltOn = '1';
    card.addEventListener('pointermove', (e) => {
      const r = card.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
      card.style.setProperty('--rx', `${(0.5 - y) * 14}deg`);
      card.style.setProperty('--ry', `${(x - 0.5) * 14}deg`);
      card.style.setProperty('--mx', `${x * 100}%`);
      card.style.setProperty('--my', `${y * 100}%`);
    });
    card.addEventListener('pointerleave', () => { card.style.setProperty('--rx', '0deg'); card.style.setProperty('--ry', '0deg'); });
  });
}
