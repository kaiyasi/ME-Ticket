import Link from 'next/link';
import { BRAND } from '@/brand';

const NAV = [['/help/', '常見問題與客服'], ['/refund/', '退票與轉讓'], ['/terms/', '服務條款'], ['/privacy/', '隱私權政策']] as const;

/** Shared shell for help and policy pages: side nav + readable column. */
export function DocPage({ title, lead, path, children }: { title: string; lead?: string; path: string; children: React.ReactNode }) {
  return (
    <div className="mx-auto mt-10 grid w-[min(var(--container-page),100%-2.5rem)] gap-8 md:grid-cols-[13rem_minmax(0,1fr)]">
      <nav aria-label="說明與政策" className="md:sticky md:top-24 md:self-start">
        <ul className="flex flex-wrap gap-2 md:grid md:gap-1">
          {NAV.map(([href, label]) => (
            <li key={href}>
              <Link href={href} aria-current={href === path ? 'page' : undefined}
                className={`block rounded-[var(--radius-ctl)] px-3 py-2 text-[.9rem] no-underline ${href === path ? 'bg-ink text-paper font-bold' : 'hover:bg-sunk'}`}>{label}</Link>
            </li>
          ))}
        </ul>
      </nav>
      <article className="doc max-w-[44rem]">
        <h1 className="text-[2rem] leading-tight">{title}</h1>
        {lead && <p className="mt-3 text-muted">{lead}</p>}
        <div className="mt-8 grid gap-7">{children}</div>
        <p className="mt-10 border-t border-rule pt-4 text-[.8rem] text-muted">最後更新：{BRAND.policyDate}・營運者：{BRAND.operator}・聯絡：<a href={`mailto:${BRAND.supportEmail}`}>{BRAND.supportEmail}</a></p>
      </article>
    </div>
  );
}

export function Sec({ h, children }: { h: string; children: React.ReactNode }) {
  return <section className="grid gap-2.5 leading-relaxed [&_li]:ml-5 [&_li]:list-disc [&_ul]:grid [&_ul]:gap-1.5"><h2 className="text-[1.25rem]">{h}</h2>{children}</section>;
}
