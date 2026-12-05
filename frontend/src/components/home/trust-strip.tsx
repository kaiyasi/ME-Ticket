import { BRAND } from '@/brand';
// Why buy here: the three promises of the platform, KKTIX-style info band.
const ITEMS = [
  { k: '01', t: '實名抽籤，一人一籤', d: '以 ME ID 實名登記，同一人只能抽一次，黃牛無法用人頭帳號洗籤。' },
  { k: '02', t: '中籤後自己選位', d: '結果公布後在座位圖上挑位子，票區價格清楚標示，付款後座位寫入票券。' },
  { k: '03', t: '票面價轉讓，結果可驗證', d: '轉讓只能按票面價；抽籤種子事先公開，任何人都能重算抽籤結果。' },
];

export function TrustStrip() {
  return (
    <section aria-labelledby="trustTitle" className="mx-auto mt-16 w-[min(var(--container-page),100%-2.5rem)]">
      <h2 id="trustTitle" className="text-[1.5rem]">為什麼在 {BRAND.name} 買票</h2>
      <ul className="mt-5 grid gap-4 md:grid-cols-3">
        {ITEMS.map((i) => (
          <li key={i.k} className="card p-5">
            <p className="font-display text-[2rem] leading-none font-semibold text-pink-text">{i.k}</p>
            <p className="mt-3 font-bold">{i.t}</p>
            <p className="mt-1.5 text-[.9rem] text-muted">{i.d}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
