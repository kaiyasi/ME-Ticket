'use client';
// Organizer entry: a personal ME ID account, then the organizations it
// belongs to. Create one, or join by invite with a role.
import { BRAND } from '@/brand';
import { useCallback, useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { ethers } from 'ethers';
import { askSecret } from '@/components/ui/secret-dialog';
import { getSession, meIdLogin, type Session } from '@/lib/me-login';
import { api, ROLE_DESC, ROLE_LABEL, walletMessage, type Org, type OrgDetail, type Role } from '@/lib/orgs';
import { OrganizerConsole } from './console';

const LAST = 'me-ticket-org';

/** Ask for the organization wallet key and sign the ownership message. */
export async function signWallet(name: string, did: string, expect?: string) {
  const key = await askSecret({
    title: '驗證收款錢包',
    description: '輸入收款錢包（活動合約擁有者）的私鑰，在你的瀏覽器裡簽一次名，證明這個錢包是你的。私鑰不會送出。',
    secretKinds: ['key'],
    validate: (s) => {
      try {
        const w = new ethers.Wallet(s.trim().startsWith('0x') ? s.trim() : `0x${s.trim()}`);
        if (expect && w.address.toLowerCase() !== expect.toLowerCase()) return '這把私鑰不是你填的錢包地址。';
        return null;
      } catch { return '私鑰格式不正確。'; }
    },
  });
  if (!key) return null;
  const k = key.trim();
  const w = new ethers.Wallet(k.startsWith('0x') ? k : `0x${k}`);
  const ts = Math.floor(Date.now() / 1000);
  return { wallet: w.address, ts, signature: await w.signMessage(walletMessage(name, did, ts)) };
}

export function OrganizerPortal() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [orgs, setOrgs] = useState<Org[] | null>(null);
  const [detail, setDetail] = useState<OrgDetail | null>(null);
  const [invite, setInvite] = useState<{ token: string; org: { name: string; intro: string }; role: Role } | null>(null);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [creating, setCreating] = useState(false);

  const loadOrgs = useCallback(async () => {
    const r = await api<{ orgs: Org[] }>('/api/orgs');
    setOrgs(r.orgs);
    return r.orgs;
  }, []);
  const open = useCallback(async (id: string) => {
    try {
      setDetail(await api<OrgDetail>(`/api/orgs/${id}`));
      localStorage.setItem(LAST, id);
    } catch (e) { setMsg({ text: (e as Error).message, bad: true }); }
  }, []);

  useEffect(() => {
    const token = new URLSearchParams(location.search).get('invite');
    if (token) api<{ org: { name: string; intro: string }; role: Role }>(`/api/invites/${encodeURIComponent(token)}`)
      .then((r) => setInvite({ token, ...r })).catch((e) => setMsg({ text: (e as Error).message, bad: true }));
    void getSession().then(setSession);
  }, []);
  useEffect(() => {
    if (!session) return;
    void loadOrgs().then((list) => {
      const last = localStorage.getItem(LAST);
      if (!new URLSearchParams(location.search).get('invite') && last && list.some((o) => o.id === last)) void open(last);
    }).catch((e) => setMsg({ text: (e as Error).message, bad: true }));
  }, [session, loadOrgs, open]);

  async function login() {
    try { const s = await meIdLogin('登入主辦方中心'); if (s) setSession(s); }
    catch (e) { setMsg({ text: `登入失敗：${(e as Error).message}`, bad: true }); }
  }
  async function accept() {
    if (!invite) return;
    try {
      const r = await api<{ orgId: string }>(`/api/invites/${encodeURIComponent(invite.token)}/accept`, 'POST', {});
      history.replaceState(null, '', '/organizer/');
      setInvite(null);
      await loadOrgs();
      await open(r.orgId);
    } catch (e) { setMsg({ text: (e as Error).message, bad: true }); }
  }

  if (session === undefined) return <p className="py-24 text-center text-muted">載入中…</p>;

  if (!session) {
    return (
      <div className="relative min-h-[calc(100dvh-var(--head))] overflow-hidden bg-[#0b0d18] text-white">
        <div aria-hidden="true" className="absolute inset-0 bg-[url('/images/organizer-desk-v1.webp')] bg-cover bg-center opacity-30 blur-[2px]" />
        <div className="absolute inset-0 bg-gradient-to-br from-[#0b0d18] via-[#0b0d18]/85 to-transparent" aria-hidden="true" />
        <div className="relative mx-auto grid w-[min(var(--container-page),100%-2.5rem)] gap-10 py-16 lg:grid-cols-[1.1fr_1fr] lg:items-center lg:py-24">
          <div>
            <h1 className="font-display text-[clamp(2.4rem,1.6rem+3vw,4rem)] leading-[1.05] font-semibold">{BRAND.name} 主辦方中心</h1>
            <p className="mt-4 max-w-[34rem] text-[1.02rem] text-white/80">用你的 ME ID 登入，建立自己的主辦單位，或加入團隊擔任管理者、驗票人員。</p>
            <ul className="mt-8 grid gap-3 text-[.95rem] text-white/85 sm:grid-cols-2">
              {['建立組織，邀請團隊成員', '依角色分工：管理、驗票、檢視', '公開可驗證的抽籤', '手機掃 ME Pass 驗票'].map((x) => (
                <li key={x} className="flex items-center gap-2.5"><span className="grid size-5 place-items-center rounded-full bg-pink text-[.7rem]" aria-hidden="true">✓</span>{x}</li>
              ))}
            </ul>
          </div>
          <div className="rounded-[var(--radius-card)] bg-stock p-7 text-ink shadow-[var(--shadow-lift)]">
            {invite && <p className="mb-4 rounded-[var(--radius-ctl)] bg-pink-soft px-4 py-3 text-[.9rem] text-pink-text">你受邀加入「{invite.org.name}」擔任{ROLE_LABEL[invite.role]}，登入後即可加入。</p>}
            <h2 className="text-[1.3rem]">登入</h2>
            <p className="mt-1 text-[.9rem] text-muted">主辦方中心使用和購票相同的 ME ID 帳號。</p>
            <button type="button" className="btn btn-lg btn-block mt-6" onClick={login}>以 ME ID 登入</button>
            {msg && <p className={`result mt-3 ${msg.bad ? 'result-bad' : ''}`}>{msg.text}</p>}
          </div>
        </div>
      </div>
    );
  }

  if (detail && !invite) {
    return <OrganizerConsole session={session} detail={detail} orgs={orgs ?? []}
      onSwitch={(id) => { if (id) void open(id); else { setDetail(null); localStorage.removeItem(LAST); } }}
      onReload={async () => { await loadOrgs(); await open(detail.org.id); }}
      onLeft={async () => { setDetail(null); localStorage.removeItem(LAST); await loadOrgs(); }} />;
  }

  return (
    <div className="mx-auto grid w-[min(var(--container-page),100%-2.5rem)] gap-8 py-10">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[.85rem] text-muted">DID {session.did}</p>
          <h1 className="text-[1.8rem]">我的組織</h1>
        </div>
        {!creating && <button type="button" className="btn" onClick={() => setCreating(true)}>＋ 建立組織</button>}
      </div>

      {invite && (
        <motion.section initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="card border-l-4 border-l-pink p-6">
          <p className="text-[.85rem] text-muted">組織邀請</p>
          <h2 className="mt-1 text-[1.3rem]">加入「{invite.org.name}」擔任{ROLE_LABEL[invite.role]}</h2>
          {invite.org.intro && <p className="mt-1 text-muted">{invite.org.intro}</p>}
          <p className="mt-2 text-[.9rem]">{ROLE_DESC[invite.role]}。</p>
          <div className="mt-4 flex gap-2">
            <button type="button" className="btn" onClick={accept}>接受邀請</button>
            <button type="button" className="btn btn-ghost" onClick={() => { setInvite(null); history.replaceState(null, '', '/organizer/'); }}>略過</button>
          </div>
        </motion.section>
      )}

      {creating && <CreateOrg did={session.did} onCancel={() => setCreating(false)} onDone={async (o) => { setCreating(false); await loadOrgs(); await open(o.id); }} />}

      {msg && <p className={`result ${msg.bad ? 'result-bad' : ''}`}>{msg.text}</p>}

      {orgs === null ? <p className="text-muted">載入中…</p> : orgs.length === 0 && !creating ? (
        <div className="card grid justify-items-center gap-2 px-6 py-14 text-center">
          <h2 className="text-[1.25rem]">你還沒有加入任何組織</h2>
          <p className="max-w-[30rem] text-muted">要辦活動，先建立你的主辦單位；如果是幫別人驗票或管理，請對方傳邀請連結給你。</p>
          <button type="button" className="btn mt-3" onClick={() => setCreating(true)}>建立組織</button>
        </div>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {orgs.map((o) => (
            <li key={o.id}>
              <button type="button" onClick={() => void open(o.id)} className="card card-hover grid h-full w-full cursor-pointer gap-2 p-5 text-left">
                <span className="grid size-11 place-items-center rounded-full bg-ink text-[1.1rem] font-bold text-paper">{o.name.slice(0, 1)}</span>
                <span className="mt-1 text-[1.1rem] font-bold">{o.name}</span>
                <span className="line-clamp-2 text-[.88rem] text-muted">{o.intro || '—'}</span>
                <span className="mt-auto flex items-center justify-between pt-2 text-[.85rem]"><span className="rounded-full bg-sunk px-2.5 py-0.5">{ROLE_LABEL[o.role!]}</span><span className="font-bold text-pink-text">進入 →</span></span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function CreateOrg({ did, onCancel, onDone }: { did: string; onCancel: () => void; onDone: (o: Org) => void }) {
  const [f, setF] = useState({ name: '', intro: '', email: '', wallet: '' });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!f.name.trim()) return setErr('請填組織名稱。');
    if (!ethers.isAddress(f.wallet.trim())) return setErr('請填有效的收款錢包地址（0x…）。');
    setErr(null);
    try {
      const sig = await signWallet(f.name.trim(), did, f.wallet.trim());
      if (!sig) return;
      setBusy(true);
      onDone(await api<Org>('/api/orgs', 'POST', { name: f.name.trim(), intro: f.intro, email: f.email, ...sig }));
    } catch (e2) { setErr((e2 as Error).message); } finally { setBusy(false); }
  }
  return (
    <form onSubmit={submit} className="card grid gap-4 p-6">
      <h2 className="text-[1.25rem]">建立組織</h2>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="field">組織名稱<input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="例如：聲光製作" maxLength={60} required /></label>
        <label className="field">聯絡信箱<input className="input" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} placeholder="選填" /></label>
        <label className="field sm:col-span-2">簡介<textarea className="input" rows={2} value={f.intro} onChange={(e) => setF({ ...f, intro: e.target.value })} placeholder="選填，會顯示在邀請頁" maxLength={400} /></label>
        <label className="field sm:col-span-2">收款錢包<small>活動合約的擁有者地址，票款與版稅都進這裡。下一步會請你用這個錢包簽名確認。</small>
          <input className="input font-mono text-[.9rem]" value={f.wallet} onChange={(e) => setF({ ...f, wallet: e.target.value })} placeholder="0x…" spellCheck={false} required /></label>
      </div>
      {err && <p className="result result-bad">{err}</p>}
      <div className="flex gap-2">
        <button type="submit" className="btn" disabled={busy}>{busy ? '建立中…' : '驗證錢包並建立'}</button>
        <button type="button" className="btn btn-ghost" onClick={onCancel}>取消</button>
      </div>
    </form>
  );
}
