import Link from 'next/link';

export function SiteFooter() {
  return (
    <footer className="mt-20 bg-[var(--footer)] text-[var(--footer-ink)]">
      <div className="mx-auto grid w-[min(var(--container-page),100%-2.5rem)] gap-6 py-10 md:grid-cols-[1fr_auto] md:items-end">
        <div>
          <p className="wide text-[1.6rem] leading-none">ME Ticket</p>
          <p className="mt-3 max-w-[34rem] text-[.92rem] text-[var(--footer-ink)]/80">實名抽籤、票面價轉讓、入場後變成收藏。票券發行在 ME Network 測試網。</p>
        </div>
        <nav aria-label="頁尾" className="flex flex-wrap gap-x-6 gap-y-2 text-[.92rem]">
          <Link href="/organizer/" className="underline-offset-4 hover:underline">主辦方專區</Link>
          <a href="/verification/index.html" className="underline-offset-4 hover:underline">抽籤驗證工具</a>
          <Link href="/profile/" className="underline-offset-4 hover:underline">個人資料</Link>
        </nav>
      </div>
    </footer>
  );
}
