'use client';
// Public organizer page and the organizer card on event pages.
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ethers } from 'ethers';
import { EVENTS, cardImage, dateLabel } from '@/lib/events';
import { testnetProvider } from '@/lib/live';
import type { PublicOrg } from '@/lib/orgs';
import { External } from '@/components/ui/icons';

const OWNER = ['function owner() view returns (address)'];
async function fetchOrg(q: string): Promise<PublicOrg | null> {
  try { const r = await fetch(`/api/public/orgs${q}`); return r.ok ? ((await r.json()) as PublicOrg) : null; } catch { return null; }
}
function Logo({ org, size = 'size-14' }: { org: PublicOrg; size?: string }) {
  return <span className={`grid ${size} shrink-0 place-items-center overflow-hidden rounded-[14px] border border-rule bg-ink text-[1.3rem] font-bold text-paper`}>
    {org.profile.logo ? <img src={org.profile.logo} alt="" className="size-full bg-stock object-cover" /> : org.name.slice(0, 1)}</span>;
}
function Support({ org }: { org: PublicOrg }) {
  const p = org.profile;
  if (!p.supportEmail && !p.supportPhone && !p.faqUrl) return null;
  return (
    <dl className="grid gap-1.5 text-[.9rem]">
      {p.supportEmail && <div className="flex gap-2"><dt className="w-16 shrink-0 text-muted">客服信箱</dt><dd><a className="link" href={`mailto:${p.supportEmail}`}>{p.supportEmail}</a></dd></div>}
      {p.supportPhone && <div className="flex gap-2"><dt className="w-16 shrink-0 text-muted">客服電話</dt><dd><a className="link" href={`tel:${p.supportPhone}`}>{p.supportPhone}</a></dd></div>}
      {p.supportHours && <div className="flex gap-2"><dt className="w-16 shrink-0 text-muted">服務時間</dt><dd>{p.supportHours}</dd></div>}
      {p.faqUrl && <div className="flex gap-2"><dt className="w-16 shrink-0 text-muted">常見問題</dt><dd><a className="link" href={p.faqUrl} target="_blank" rel="noopener">查看 <External size={12} className="inline" /></a></dd></div>}
    </dl>
  );
}

/** Card on the event page: who runs this event and how to reach them. */
export function OrganizerCard({ contract }: { contract?: string }) {
  const [org, setOrg] = useState<PublicOrg | null>(null);
  useEffect(() => {
    if (!contract) return;
    new ethers.Contract(contract, OWNER, testnetProvider()).owner()
      .then((w: string) => fetchOrg(`?wallet=${w}`)).then(setOrg).catch(() => setOrg(null));
  }, [contract]);
  if (!org) return null;
  return (
    <section className="card grid gap-4 p-5">
      <p className="text-[.8rem] font-bold text-muted">主辦單位</p>
      <Link href={`/org/?id=${org.id}`} className="flex items-center gap-3 no-underline">
        <Logo org={org} size="size-12" />
        <span className="min-w-0"><span className="block truncate font-bold">{org.name}</span><span className="text-[.82rem] text-pink-text">查看主辦單位 →</span></span>
      </Link>
      <Support org={org} />
    </section>
  );
}

const SOCIAL: [keyof PublicOrg['profile'], string][] = [['website', '官方網站'], ['facebook', 'Facebook'], ['instagram', 'Instagram'], ['youtube', 'YouTube'], ['threads', 'Threads']];

export function OrgPublicPage() {
  const [org, setOrg] = useState<PublicOrg | null | undefined>(undefined);
  const [events, setEvents] = useState<typeof EVENTS | null>(null);
  useEffect(() => {
    const id = new URLSearchParams(location.search).get('id') ?? '';
    void fetchOrg(`/${encodeURIComponent(id)}`).then(setOrg);
  }, []);
  useEffect(() => {
    if (!org) return;
    const p = testnetProvider();
    Promise.all(EVENTS.filter((e) => e.open && e.address).map(async (e) => {
      try { return (String(await new ethers.Contract(e.address!, OWNER, p).owner()).toLowerCase() === org.wallet.toLowerCase()) ? e : null; } catch { return null; }
    })).then((l) => setEvents(l.filter(Boolean) as typeof EVENTS));
  }, [org]);

  if (org === undefined) return <p className="py-24 text-center text-muted">載入中…</p>;
  if (!org) return <div className="py-24 text-center"><h1 className="text-[1.5rem]">找不到這個主辦單位</h1><Link href="/" className="link mt-3 inline-block">回到首頁</Link></div>;
  const p = org.profile;
  return (
    <div>
      <div className="relative h-[clamp(10rem,24vw,20rem)] bg-[#0b0d18]">
        {p.cover && <img src={p.cover} alt="" className="size-full object-cover" />}
      </div>
      <div className="mx-auto w-[min(var(--container-page),100%-2.5rem)]">
        <div className="relative z-10 -mt-12 flex flex-wrap items-start gap-x-5 gap-y-2">
          <span className="rounded-[20px] bg-paper p-1.5"><Logo org={org} size="size-28" /></span>
          <div className="min-w-0 flex-1 sm:pt-14">
            <h1 className="text-[clamp(1.6rem,1.2rem+1.5vw,2.3rem)] leading-tight">{org.name}</h1>
            <ul className="mt-2 flex flex-wrap gap-2">
              {SOCIAL.filter(([k]) => p[k]).map(([k, label]) => (
                <li key={k}><a href={p[k]} target="_blank" rel="noopener" className="inline-flex items-center gap-1 rounded-full border border-rule px-3 py-1 text-[.82rem] no-underline hover:border-ink">{label}<External size={12} /></a></li>
              ))}
            </ul>
          </div>
        </div>
        <div className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <div>
            {org.intro && <p className="text-[1.02rem] leading-relaxed whitespace-pre-line">{org.intro}</p>}
            <h2 className="mt-10 mb-4 text-[1.3rem]">活動</h2>
            {events === null ? <p className="text-muted">載入中…</p> : events.length === 0 ? <p className="text-muted">目前沒有上架中的活動。</p> : (
              <ul className="grid gap-5 sm:grid-cols-2">
                {events.map((e) => (
                  <li key={e.slug}>
                    <Link href={`/events/${e.slug}/`} className="card card-hover block overflow-hidden no-underline">
                      <img src={cardImage(e.image)} alt="" className="aspect-[16/9] w-full object-cover" />
                      <span className="block p-4"><span className="block font-bold">{e.title}</span><span className="text-[.85rem] text-muted">{dateLabel(e.date)}・{e.city} {e.venue}</span></span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <aside className="grid content-start gap-4">
            <section className="card grid gap-3 p-5">
              <h2 className="text-[1rem]">聯絡主辦單位</h2>
              {p.publicEmail && <p className="text-[.9rem]"><span className="text-muted">信箱　</span><a className="link" href={`mailto:${p.publicEmail}`}>{p.publicEmail}</a></p>}
              <Support org={org} />
              {!p.publicEmail && !p.supportEmail && !p.supportPhone && <p className="text-[.9rem] text-muted">主辦單位尚未提供聯絡方式。</p>}
            </section>
          </aside>
        </div>
      </div>
    </div>
  );
}
