'use client';
// Members, invites and organization settings.
import { useState } from 'react';
import { ethers } from 'ethers';
import { askConfirm } from '@/components/ui/secret-dialog';
import { api, RANK, ROLE_DESC, ROLE_LABEL, type OrgDetail, type OrgProfile, type Role } from '@/lib/orgs';
import type { Session } from '@/lib/me-login';
import { signWallet } from './portal';

const day = (ms: number) => new Date(ms).toLocaleDateString('zh-TW');

export function OrgMembers({ detail, session, onReload, onLeft }: { detail: OrgDetail; session: Session; onReload: () => Promise<void>; onLeft: () => void }) {
  const isOwner = detail.role === 'owner';
  const invitable: Role[] = isOwner ? ['admin', 'staff', 'viewer', 'owner'] : ['staff', 'viewer'];
  const [role, setRole] = useState<Role>('staff');
  const [uses, setUses] = useState(1);
  const [link, setLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    try { await fn(); await onReload(); if (ok) setMsg({ text: ok }); } catch (e) { setMsg({ text: (e as Error).message, bad: true }); }
  };
  async function makeInvite() {
    try {
      const r = await api<{ token: string }>(`/api/orgs/${detail.org.id}/invites`, 'POST', { role, uses });
      setLink(`${location.origin}/organizer/?invite=${r.token}`); setCopied(false);
      await onReload();
    } catch (e) { setMsg({ text: (e as Error).message, bad: true }); }
  }
  const canRemove = (r: Role) => isOwner || RANK[r] < RANK.admin;

  return (
    <div className="grid gap-6">
      <div><h1 className="text-[1.6rem]">成員</h1><p className="text-[.9rem] text-muted">用邀請連結加入組織，每個人用自己的 ME ID 登入，依角色使用後台。</p></div>
      <section className="card p-6">
        <h2 className="text-[1.1rem]">邀請成員</h2>
        <div className="mt-4 grid gap-3 sm:grid-cols-[minmax(0,1fr)_8rem_auto] sm:items-end">
          <label className="field">角色
            <select className="input" value={role} onChange={(e) => setRole(e.target.value as Role)}>
              {invitable.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
            </select>
          </label>
          <label className="field">可使用次數<input className="input" type="number" min={1} max={50} value={uses} onChange={(e) => setUses(Number(e.target.value))} /></label>
          <button type="button" className="btn" onClick={makeInvite}>產生邀請連結</button>
        </div>
        <p className="mt-2 text-[.85rem] text-muted">{ROLE_LABEL[role]}：{ROLE_DESC[role]}。連結 7 天內有效。</p>
        {link && (
          <button type="button" onClick={() => { void navigator.clipboard?.writeText(link); setCopied(true); }} className="mt-4 flex w-full cursor-pointer items-center gap-2 rounded-[var(--radius-ctl)] border border-pink bg-pink-soft px-3 py-2.5 text-left">
            <code className="min-w-0 flex-1 truncate text-[.85rem]">{link}</code>
            <span className="shrink-0 text-[.85rem] font-bold text-pink-text">{copied ? '已複製 ✓' : '複製連結'}</span>
          </button>
        )}
        {!!detail.invites?.length && (
          <div className="mt-5">
            <p className="text-[.85rem] font-bold text-muted">有效的邀請</p>
            <ul className="mt-2 divide-y divide-rule rounded-[var(--radius-ctl)] border border-rule">
              {detail.invites.map((i) => (
                <li key={i.id} className="flex items-center gap-3 px-4 py-2.5 text-[.9rem]">
                  <span className="font-bold">{ROLE_LABEL[i.role]}</span>
                  <span className="text-muted">剩 {i.uses} 次・{day(i.expires)} 到期</span>
                  <button type="button" className="btn btn-quiet btn-sm ml-auto" onClick={() => void run(() => api(`/api/orgs/${detail.org.id}/invites/${i.id}`, 'DELETE'), '已撤銷邀請。')}>撤銷</button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      <section className="card overflow-hidden">
        <div className="grid grid-cols-[minmax(0,1fr)_9rem_6rem] gap-4 border-b border-rule bg-sunk/60 px-5 py-2.5 text-[.78rem] font-bold text-muted">
          <span>成員（DID）</span><span>角色</span><span />
        </div>
        <ul className="divide-y divide-rule">
          {detail.members?.map((m) => {
            const self = m.did === session.did;
            return (
              <li key={m.did} className="grid grid-cols-[minmax(0,1fr)_9rem_6rem] items-center gap-4 px-5 py-3">
                <span className="min-w-0">
                  <span className="block truncate font-mono text-[.92rem]">{m.did}{self && <span className="ml-2 font-sans text-[.8rem] text-pink-text">（你）</span>}</span>
                  <span className="text-[.8rem] text-muted">{day(m.joined)} 加入</span>
                </span>
                {isOwner && !self
                  ? <select className="input h-9 py-1" value={m.role} onChange={(e) => void run(() => api(`/api/orgs/${detail.org.id}/members/${m.did}`, 'PATCH', { role: e.target.value }), '已更新角色。')}>
                      {(['owner', 'admin', 'staff', 'viewer'] as Role[]).map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
                    </select>
                  : <span className="text-[.9rem]">{ROLE_LABEL[m.role]}</span>}
                <span className="text-right">
                  {!self && canRemove(m.role) && <button type="button" className="btn btn-quiet btn-sm" onClick={async () => {
                    if (await askConfirm({ title: '移除成員', description: `確定把 DID ${m.did} 移出組織？`, confirmLabel: '移除', danger: true })) void run(() => api(`/api/orgs/${detail.org.id}/members/${m.did}`, 'DELETE'), '已移除成員。');
                  }}>移除</button>}
                </span>
              </li>
            );
          })}
        </ul>
      </section>
      {msg && <p className={`result ${msg.bad ? 'result-bad' : 'result-ok'}`}>{msg.text}</p>}
      <LeaveOrg detail={detail} session={session} onLeft={onLeft} />
    </div>
  );
}

function LeaveOrg({ detail, session, onLeft }: { detail: OrgDetail; session: Session; onLeft: () => void }) {
  const [err, setErr] = useState<string | null>(null);
  return (
    <section className="rounded-[var(--radius-card)] border border-rule p-5">
      <h2 className="text-[1rem]">退出組織</h2>
      <p className="mt-1 text-[.88rem] text-muted">退出後就不能再管理這個組織的活動，需要重新邀請才能加入。</p>
      <button type="button" className="btn btn-ghost btn-sm mt-3" onClick={async () => {
        if (!(await askConfirm({ title: '退出組織', description: `確定退出「${detail.org.name}」？`, confirmLabel: '退出', danger: true }))) return;
        try { await api(`/api/orgs/${detail.org.id}/members/${session.did}`, 'DELETE'); onLeft(); } catch (e) { setErr((e as Error).message); }
      }}>退出組織</button>
      {err && <p className="result result-bad mt-2">{err}</p>}
    </section>
  );
}

/** Downscale an image file to a data URL that fits the server limit. */
async function toDataUrl(file: File, maxW: number, maxH: number, maxKb: number) {
  const img = await createImageBitmap(file);
  const r = Math.min(1, maxW / img.width, maxH / img.height);
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * r); c.height = Math.round(img.height * r);
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
  for (const q of [0.9, 0.8, 0.7, 0.6, 0.5]) {
    const url = c.toDataURL('image/webp', q);
    if (url.length * 0.75 <= maxKb * 1024) return url;
  }
  throw new Error(`圖片太大，請換一張（上限 ${maxKb} KB）。`);
}

type P = OrgProfile;
function Block({ title, desc, children, onSave, readOnly, saved }: { title: string; desc?: string; children: React.ReactNode; onSave?: () => Promise<void>; readOnly: boolean; saved?: { text: string; bad?: boolean } | null }) {
  const [busy, setBusy] = useState(false);
  return (
    <section className="card">
      <div className="border-b border-rule px-6 py-4"><h2 className="text-[1.1rem]">{title}</h2>{desc && <p className="mt-0.5 text-[.86rem] text-muted">{desc}</p>}</div>
      <div className="grid gap-4 p-6">{children}</div>
      {onSave && !readOnly && (
        <div className="flex items-center gap-3 border-t border-rule px-6 py-3">
          <button type="button" className="btn btn-sm" disabled={busy} onClick={async () => { setBusy(true); try { await onSave(); } finally { setBusy(false); } }}>{busy ? '儲存中…' : '儲存'}</button>
          {saved && <span className={`text-[.86rem] ${saved.bad ? 'text-bad' : 'text-ok'}`}>{saved.text}</span>}
        </div>
      )}
    </section>
  );
}

export function OrgSettings({ detail, session, onReload, onDeleted, children }: { detail: OrgDetail; session: Session; onReload: () => Promise<void>; onDeleted: () => void; children?: React.ReactNode }) {
  const o = detail.org;
  const ro = detail.role !== 'owner';
  const [base, setBase] = useState({ name: o.name, intro: o.intro ?? '', email: o.email ?? '' });
  const [p, setP] = useState<P>(o.profile ?? {});
  const [wallet, setWallet] = useState(o.wallet);
  const [saved, setSaved] = useState<Record<string, { text: string; bad?: boolean } | null>>({});
  const [confirmName, setConfirmName] = useState('');
  const field = (k: keyof P) => ({ value: p[k] ?? '', disabled: ro, onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setP({ ...p, [k]: e.target.value }) });
  function check(body: Record<string, unknown>) {
    const q = (body.profile ?? {}) as P;
    for (const k of ['website', 'facebook', 'instagram', 'youtube', 'threads', 'faqUrl'] as const) if (q[k] && !/^https:\/\/\S{3,}$/.test(q[k]!)) return '連結要以 https:// 開頭。';
    for (const k of ['publicEmail', 'supportEmail'] as const) if (q[k] && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(q[k]!)) return '信箱格式不正確。';
    if (q.taxId && !/^\d{8}$/.test(q.taxId)) return '統一編號要是 8 碼數字。';
    if (!base.name.trim()) return '請填組織名稱。';
    if (base.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(base.email)) return '組織聯絡信箱格式不正確。';
    return null;
  }
  async function save(key: string, body: Record<string, unknown>) {
    const bad = check(body);
    if (bad) { setSaved((x) => ({ ...x, [key]: { text: bad, bad: true } })); return; }
    try {
      await api(`/api/orgs/${o.id}`, 'PATCH', { name: base.name, intro: base.intro, email: base.email, ...body });
      await onReload();
      setSaved((x) => ({ ...x, [key]: { text: '已儲存 ✓' } }));
      setTimeout(() => setSaved((x) => ({ ...x, [key]: null })), 2500);
    } catch (e) { setSaved((x) => ({ ...x, [key]: { text: (e as Error).message, bad: true } })); }
  }
  const only = (...ks: (keyof P)[]) => ({ profile: Object.fromEntries(ks.map((k) => [k, p[k] ?? ''])) });
  async function upload(k: 'logo' | 'cover', file?: File) {
    if (!file) return;
    try { setP({ ...p, [k]: k === 'logo' ? await toDataUrl(file, 400, 400, 280) : await toDataUrl(file, 1600, 640, 580) }); }
    catch (e) { setSaved((x) => ({ ...x, brand: { text: (e as Error).message, bad: true } })); }
  }
  const nav = [['brand', '基本資料'], ['public', '公開頁'], ['support', '客服資訊'], ['entity', '單位與發票'], ['wallet', '收款錢包'], ['defaults', '購票預設'], ['danger', '刪除組織']];

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="text-[1.6rem]">組織設定</h1><p className="text-[.9rem] text-muted">{ro ? '只有擁有者可以修改，你目前是唯讀。' : '各區塊分開儲存。'}</p></div>
        <a className="btn btn-ghost btn-sm" href={`/org/?id=${o.id}`} target="_blank" rel="noopener">查看公開頁 ↗</a>
      </div>
      <nav aria-label="設定分區" className="flex flex-wrap gap-2">
        {nav.map(([id, label]) => <a key={id} href={`#set-${id}`} className="rounded-full border border-rule px-3 py-1 text-[.85rem] leading-6 whitespace-nowrap no-underline hover:border-ink">{label}</a>)}
      </nav>

      <div id="set-brand" className="scroll-mt-24"><Block title="基本資料" desc="名稱、Logo 與封面會出現在活動頁和主辦單位公開頁。" readOnly={ro} saved={saved.brand}
        onSave={() => save('brand', only('logo', 'cover'))}>
        <div className="grid gap-5 sm:grid-cols-[8rem_minmax(0,1fr)]">
          <div className="grid content-start justify-items-center gap-2 self-start">
            <span className="grid size-28 place-items-center overflow-hidden rounded-[18px] border border-rule bg-sunk text-[2rem] font-bold">{p.logo ? <img src={p.logo} alt="" className="size-full object-cover" /> : base.name.slice(0, 1)}</span>
            {!ro && <label className="btn btn-ghost btn-sm cursor-pointer">上傳 Logo<input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => void upload('logo', e.target.files?.[0])} /></label>}
            {!ro && p.logo && <button type="button" className="text-[.8rem] text-muted underline" onClick={() => setP({ ...p, logo: '' })}>移除</button>}
          </div>
          <div className="grid gap-4">
            <label className="field">組織名稱<input className="input" value={base.name} disabled={ro} maxLength={60} onChange={(e) => setBase({ ...base, name: e.target.value })} /></label>
            <label className="field">簡介<textarea className="input" rows={3} value={base.intro} disabled={ro} maxLength={400} onChange={(e) => setBase({ ...base, intro: e.target.value })} /></label>
            <label className="field">組織聯絡信箱<small>平台與你聯繫用，不公開。</small><input className="input" type="email" value={base.email} disabled={ro} onChange={(e) => setBase({ ...base, email: e.target.value })} /></label>
          </div>
        </div>
        <div>
          <p className="mb-2 text-[.9rem] font-bold">封面圖<small className="ml-2 font-normal text-muted">建議 1600×640</small></p>
          <div className="relative aspect-[5/2] max-w-[36rem] overflow-hidden rounded-[var(--radius-card)] border border-dashed border-rule bg-sunk">
            {p.cover ? <img src={p.cover} alt="" className="size-full object-cover" /> : <span className="absolute inset-0 grid place-items-center text-[.9rem] text-muted">尚未上傳封面</span>}
          </div>
          {!ro && <div className="mt-2 flex gap-2"><label className="btn btn-ghost btn-sm cursor-pointer">上傳封面<input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => void upload('cover', e.target.files?.[0])} /></label>
            {p.cover && <button type="button" className="btn btn-quiet btn-sm" onClick={() => setP({ ...p, cover: '' })}>移除</button>}</div>}
        </div>
      </Block></div>

      <div id="set-public" className="scroll-mt-24"><Block title="公開頁" desc="顯示在主辦單位公開頁，連結需以 https:// 開頭。" readOnly={ro} saved={saved.public}
        onSave={() => save('public', only('website', 'facebook', 'instagram', 'youtube', 'threads', 'publicEmail'))}>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="field">官方網站<input className="input" placeholder="https://" {...field('website')} /></label>
          <label className="field">公開聯絡信箱<input className="input" type="email" {...field('publicEmail')} /></label>
          <label className="field">Facebook<input className="input" placeholder="https://facebook.com/…" {...field('facebook')} /></label>
          <label className="field">Instagram<input className="input" placeholder="https://instagram.com/…" {...field('instagram')} /></label>
          <label className="field">YouTube<input className="input" placeholder="https://youtube.com/…" {...field('youtube')} /></label>
          <label className="field">Threads<input className="input" placeholder="https://threads.net/…" {...field('threads')} /></label>
        </div>
      </Block></div>

      <div id="set-support" className="scroll-mt-24"><Block title="客服資訊" desc="購票者遇到問題時看到的聯絡方式，會顯示在活動頁。" readOnly={ro} saved={saved.support}
        onSave={() => save('support', only('supportEmail', 'supportPhone', 'supportHours', 'faqUrl'))}>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="field">客服信箱<input className="input" type="email" {...field('supportEmail')} /></label>
          <label className="field">客服電話<input className="input" inputMode="tel" placeholder="02-1234-5678" {...field('supportPhone')} /></label>
          <label className="field">服務時間<input className="input" placeholder="週一至週五 10:00–18:00" {...field('supportHours')} /></label>
          <label className="field">常見問題連結<input className="input" placeholder="https://" {...field('faqUrl')} /></label>
        </div>
      </Block></div>

      <div id="set-entity" className="scroll-mt-24"><Block title="單位與發票" desc="只有組織成員看得到，用於結算與開立發票。" readOnly={ro} saved={saved.entity}
        onSave={() => save('entity', only('entityType', 'legalName', 'taxId', 'address', 'representative', 'invoiceMode'))}>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="field">單位類型<select className="input" {...field('entityType')}><option value="">請選擇</option><option value="person">個人</option><option value="company">公司行號</option><option value="group">團體／社團</option></select></label>
          <label className="field">單位全名<input className="input" placeholder="與登記名稱相同" {...field('legalName')} /></label>
          <label className="field">統一編號<small>選填，8 碼數字</small><input className="input" inputMode="numeric" maxLength={8} {...field('taxId')} /></label>
          <label className="field">負責人<input className="input" {...field('representative')} /></label>
          <label className="field sm:col-span-2">聯絡地址<input className="input" {...field('address')} /></label>
          <label className="field">發票開立<select className="input" {...field('invoiceMode')}><option value="">請選擇</option><option value="self">由主辦單位自行開立</option><option value="none">不開立（個人或免開立）</option></select></label>
        </div>
      </Block></div>

      <div id="set-wallet" className="scroll-mt-24"><Block title="收款錢包" desc="活動合約的擁有者地址；票款與轉讓版稅都會進這個錢包。變更需要用新錢包簽名驗證。" readOnly={ro} saved={saved.wallet}
        onSave={async () => {
          if (wallet.trim().toLowerCase() === o.wallet.toLowerCase()) { setSaved((x) => ({ ...x, wallet: { text: '沒有變更。' } })); return; }
          if (!ethers.isAddress(wallet.trim())) { setSaved((x) => ({ ...x, wallet: { text: '地址格式不正確。', bad: true } })); return; }
          const sig = await signWallet(base.name, session.did, wallet.trim());
          if (sig) await save('wallet', sig);
        }}>
        <label className="field">錢包地址<input className="input font-mono text-[.9rem]" value={wallet} disabled={ro} spellCheck={false} onChange={(e) => setWallet(e.target.value)} /></label>
      </Block></div>

      <div id="set-defaults" className="scroll-mt-24 grid gap-6"><Block title="購票預設" desc="建立新活動時預先帶入的文字，活動內可再修改。" readOnly={ro} saved={saved.defaults}
        onSave={() => save('defaults', only('refundPolicy', 'buyNotice'))}>
        <label className="field">退票政策<textarea className="input" rows={4} placeholder="例如：開演 7 天前可全額退票；之後不受理退票。" {...field('refundPolicy')} /></label>
        <label className="field">購票須知<textarea className="input" rows={4} placeholder="例如：實名入場，請攜帶 ME Pass。" {...field('buyNotice')} /></label>
      </Block>
      {children}</div>

      {!ro && (
        <section id="set-danger" className="scroll-mt-24 rounded-[var(--radius-card)] border border-bad/40 p-6">
          <h2 className="text-[1.1rem] text-bad">刪除組織</h2>
          <p className="mt-1 text-[.88rem] text-muted">刪除後成員與邀請都會移除，無法復原。鏈上的活動合約不受影響，仍由收款錢包擁有。</p>
          <label className="field mt-4 max-w-[24rem]">輸入組織名稱「{o.name}」確認<input className="input" value={confirmName} onChange={(e) => setConfirmName(e.target.value)} /></label>
          <button type="button" className="btn btn-danger btn-sm mt-3" disabled={confirmName.trim() !== o.name} onClick={async () => {
            try { await api(`/api/orgs/${o.id}`, 'DELETE', { confirm: confirmName.trim() }); onDeleted(); }
            catch (e) { setSaved((x) => ({ ...x, danger: { text: (e as Error).message, bad: true } })); }
          }}>永久刪除組織</button>
          {saved.danger && <p className="result result-bad mt-2">{saved.danger.text}</p>}
        </section>
      )}
    </div>
  );
}
