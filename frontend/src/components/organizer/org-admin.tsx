'use client';
// Members, invites and organization settings.
import { useState } from 'react';
import { ethers } from 'ethers';
import { askConfirm } from '@/components/ui/secret-dialog';
import { api, RANK, ROLE_DESC, ROLE_LABEL, type OrgDetail, type Role } from '@/lib/orgs';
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

export function OrgSettings({ detail, session, onReload, children }: { detail: OrgDetail; session: Session; onReload: () => Promise<void>; children?: React.ReactNode }) {
  const o = detail.org;
  const [f, setF] = useState({ name: o.name, intro: o.intro ?? '', email: o.email ?? '', wallet: o.wallet });
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  async function save() {
    try {
      let sig = {};
      if (f.wallet.trim().toLowerCase() !== o.wallet.toLowerCase()) {
        if (!ethers.isAddress(f.wallet.trim())) return setMsg({ text: '收款錢包地址格式不正確。', bad: true });
        const s = await signWallet(f.name.trim(), session.did, f.wallet.trim());
        if (!s) return;
        sig = s;
      }
      await api(`/api/orgs/${o.id}`, 'PATCH', { name: f.name, intro: f.intro, email: f.email, ...sig });
      await onReload();
      setMsg({ text: '已儲存。' });
    } catch (e) { setMsg({ text: (e as Error).message, bad: true }); }
  }
  return (
    <div className="grid gap-6">
      <div><h1 className="text-[1.6rem]">組織設定</h1><p className="text-[.9rem] text-muted">組織資料與收款錢包，只有擁有者可以修改。</p></div>
      <section className="card p-6">
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="field">組織名稱<input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} maxLength={60} /></label>
          <label className="field">聯絡信箱<input className="input" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></label>
          <label className="field sm:col-span-2">簡介<textarea className="input" rows={2} value={f.intro} onChange={(e) => setF({ ...f, intro: e.target.value })} maxLength={400} /></label>
          <label className="field sm:col-span-2">收款錢包<small>變更後組織的活動會改成這個錢包擁有的活動，需重新簽名驗證。</small>
            <input className="input font-mono text-[.9rem]" value={f.wallet} onChange={(e) => setF({ ...f, wallet: e.target.value })} spellCheck={false} /></label>
        </div>
        <button type="button" className="btn mt-5" onClick={save}>儲存</button>
        {msg && <p className={`result mt-3 ${msg.bad ? 'result-bad' : 'result-ok'}`}>{msg.text}</p>}
      </section>
      {children}
    </div>
  );
}
