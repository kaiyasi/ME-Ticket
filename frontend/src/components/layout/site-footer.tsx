import Link from 'next/link';
import { BRAND } from '@/brand';

const COLS = [
  { title: '購票', links: [['全部活動', '/'], ['演唱會', '/?c=concert'], ['校園活動', '/?c=campus']] },
  { title: '會員', links: [['我的票券', '/profile/#tickets'], ['會員資料', '/profile/']] },
  { title: '辦活動', links: [['我的活動', '/organizer/'], ['主辦後台', '/organizer/']] },
  { title: '說明', links: [['常見問題與客服', '/help/'], ['退票與轉讓', '/refund/'], ['服務條款', '/terms/'], ['隱私權政策', '/privacy/']] },
] as const;

export function SiteFooter() {
  return (
    <footer className="mt-20 bg-[var(--footer)] text-[var(--footer-ink)]">
      <div className="mx-auto grid w-[min(var(--container-page),100%-2.5rem)] gap-10 py-12 md:grid-cols-[1.4fr_repeat(4,1fr)]">
        <div>
          <p className="wide text-[1.5rem] leading-none">{BRAND.name}</p>
          <p className="mt-3 max-w-[22rem] text-[.88rem] leading-relaxed opacity-75">實名抽籤售票平台。一人一籤、票面價轉讓、抽籤結果任何人都能驗證。票券發行於 ME Network。</p>
        </div>
        {COLS.map((c) => (
          <nav key={c.title} aria-label={c.title}>
            <p className="text-[.8rem] font-bold tracking-wider uppercase opacity-60">{c.title}</p>
            <ul className="mt-3 grid gap-2 text-[.9rem]">
              {c.links.map(([label, href]) => (
                <li key={label}>{href.endsWith('.html') ? <a href={href} className="no-underline opacity-90 hover:underline">{label}</a> : <Link href={href} className="no-underline opacity-90 hover:underline">{label}</Link>}</li>
              ))}
            </ul>
          </nav>
        ))}
      </div>
      <div className="border-t border-white/10">
        <p className="mx-auto w-[min(var(--container-page),100%-2.5rem)] py-5 text-[.8rem] opacity-60">© 2026 {BRAND.name}{BRAND.repo && <>・<a href={BRAND.repo} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 hover:opacity-100">GitHub</a></>}</p>
      </div>
    </footer>
  );
}
