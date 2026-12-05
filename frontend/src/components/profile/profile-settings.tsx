'use client';
// The fan's own settings: avatar, display name, intro, city, email for
// notices and favourite genres. Stored by the relayer under the ME ID.
import { useEffect, useRef, useState } from 'react';
import { Avatar } from '@/components/layout/account-chip';
import { avatarFromFile, EMPTY_PROFILE, GENRES, loadProfile, saveProfile, type FanProfile } from '@/lib/profile';

export function ProfileSettings({ addr, did, evm, kyc }: { addr: string; did: string; evm?: string; kyc?: string }) {
  const [p, setP] = useState<FanProfile | null>(null);
  const [saved, setSaved] = useState<FanProfile | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);

  useEffect(() => {
    loadProfile().then((x) => { setP(x); setSaved(x); })
      .catch((e) => { setP({ ...EMPTY_PROFILE }); setMsg({ ok: false, text: e.message === 'session_expired' ? '登入已過期，請重新登入後再編輯。' : '讀不到個人資料，請稍後再試。' }); });
  }, []);
  if (!p) return <div className="card h-64 animate-pulse bg-sunk" aria-label="讀取中" />;

  const set = <K extends keyof FanProfile>(k: K, v: FanProfile[K]) => { setP({ ...p, [k]: v }); setMsg(null); };
  const dirty = JSON.stringify({ ...p, updated: 0 }) !== JSON.stringify({ ...saved, updated: 0 });

  async function pick(f?: File) {
    if (!f) return;
    try { set('avatar', await avatarFromFile(f)); } catch (e) { setMsg({ ok: false, text: (e as Error).message }); }
  }
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try { const x = await saveProfile(p!); setP(x); setSaved(x); setMsg({ ok: true, text: '已儲存。' }); }
    catch (err) { setMsg({ ok: false, text: (err as Error).message }); }
    finally { setBusy(false); }
  }

  return (
    <form onSubmit={submit} className="grid items-start gap-6 lg:grid-cols-[18rem_minmax(0,1fr)]">
      <aside className="grid gap-6 lg:sticky lg:top-[calc(var(--head)+1.5rem)]">
      <section className="card grid justify-items-center gap-4 p-6 text-center">
        <Avatar addr={addr} size={112} src={p.avatar || undefined} />
        <div>
          <p className="text-[1.1rem] font-bold">{p.name || '尚未設定名稱'}</p>
          <p className="text-[.82rem] text-muted">DID {did}</p>
          {p.city && <p className="text-[.82rem] text-muted">{p.city}</p>}
        </div>
        <div className="flex flex-wrap justify-center gap-2">
          <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ''; }} />
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => file.current?.click()}>{p.avatar ? '更換頭像' : '上傳頭像'}</button>
          {p.avatar && <button type="button" className="btn btn-quiet btn-sm" onClick={() => set('avatar', '')}>移除</button>}
        </div>
        <p className="text-[.78rem] text-muted">JPG、PNG 或 WebP，會自動裁成正方形。</p>
      </section>
      <section className="card p-5">
        <h2 className="text-[1rem]">帳號資訊</h2>
        <dl className="@container mt-3 grid gap-2.5 text-[.86rem]">
          <div className="flex justify-between gap-3"><dt className="text-muted">實名認證</dt><dd className="font-bold text-blue-text">{kyc === 'KYC_LEVEL_TWO' ? '二級（已驗證）' : kyc ? kyc.replace('KYC_LEVEL_', '等級 ') : '已驗證'}</dd></div>
          <div className="flex justify-between gap-3"><dt className="text-muted">DID</dt><dd className="wide">{did}</dd></div>
          <div className="grid gap-0.5"><dt className="text-muted">ME 地址</dt><dd className="font-mono whitespace-nowrap" style={{ fontSize: 'min(.8rem, 4.7cqw)' }}>{addr}</dd></div>
          {evm && <div className="grid gap-0.5"><dt className="text-muted">EVM 地址</dt><dd className="font-mono whitespace-nowrap" style={{ fontSize: 'min(.8rem, 4.7cqw)' }}>{evm}</dd></div>}
        </dl>
        <p className="mt-3 whitespace-nowrap text-[.75rem] text-muted">實名資料由 ME Network 提供，無法修改。</p>
      </section>
      </aside>

      <section className="card p-5 sm:p-6">
        <div className="mb-5"><h2 className="text-[1.15rem]">個人資料</h2><p className="mt-0.5 text-[.88rem] text-muted">顯示在頁首與你的票券上。實名資料以 ME ID 為準，這裡的名稱只是暱稱。</p></div>
        <div className="grid items-start gap-x-4 gap-y-5 sm:grid-cols-2">
          <label className="field content-start">
            <span className="flex justify-between">顯示名稱<small className="font-normal text-muted">{p.name.length}/24</small></span>
            <input className="input" maxLength={24} value={p.name} placeholder="例如：小明" onChange={(e) => set('name', e.target.value)} /></label>
          <label className="field content-start">
            <span className="flex justify-between">所在城市<small className="font-normal text-muted">{p.city.length}/16</small></span>
            <input className="input" maxLength={16} value={p.city} placeholder="例如：臺北" onChange={(e) => set('city', e.target.value)} /></label>
          <label className="field content-start sm:col-span-2">
            <span className="flex justify-between">自我介紹<small className="font-normal text-muted">{p.bio.length}/160</small></span>
            <textarea className="input min-h-[5.5rem] resize-none py-2" maxLength={160} value={p.bio} placeholder="喜歡的歌手、常去的場地…" onChange={(e) => set('bio', e.target.value)} /></label>
          <label className="field content-start sm:col-span-2">
            <span className="flex justify-between">通知 Email<small className="font-normal text-muted">不會公開</small></span>
            <input className="input" type="email" maxLength={80} value={p.email} placeholder="name@example.com" onChange={(e) => set('email', e.target.value)} />
            <small>只用來寄抽籤結果與入場提醒。</small></label>
        </div>

        <fieldset className="mt-5">
          <legend className="mb-2 text-[.9rem] font-bold">喜歡的活動類型</legend>
          <div className="flex flex-wrap gap-2">
            {GENRES.map(([v, label]) => {
              const on = p.genres.includes(v);
              return (
                <button key={v} type="button" aria-pressed={on}
                  className={`rounded-full border px-3.5 py-1.5 text-[.85rem] transition-colors ${on ? 'border-ink bg-ink text-paper' : 'border-rule hover:border-muted'}`}
                  onClick={() => set('genres', on ? p.genres.filter((g) => g !== v) : [...p.genres, v])}>{label}</button>
              );
            })}
          </div>
        </fieldset>

        <div className="mt-6 flex flex-wrap items-center gap-3 border-t border-rule pt-5">
          <label className="flex items-center gap-3 text-[.9rem]">
            <input type="checkbox" className="size-4 accent-[var(--pink)]" checked={p.notify} onChange={(e) => set('notify', e.target.checked)} />
            有新活動開放登記時通知我
          </label>
          {msg && <p className={`result ${msg.ok ? 'result-ok' : 'result-bad'} m-0`} aria-live="polite">{msg.text}</p>}
          <span className="flex-1" />
          {dirty && <button type="button" className="btn btn-quiet" onClick={() => { setP(saved); setMsg(null); }}>還原</button>}
          <button type="submit" className="btn" disabled={busy || !dirty}>{busy ? '儲存中…' : '儲存'}</button>
        </div>
      </section>
    </form>
  );
}
