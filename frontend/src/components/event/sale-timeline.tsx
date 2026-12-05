// Sale timeline: every phase of the lottery sale with its date and whether it
// is done, now, or coming. Dates come from the event contract.
import type { EventInfo } from './use-event-info';

type Phase = { k: string; t: string; at: number; note?: string; done: boolean };
const fmt = (s: number) => new Date(s * 1000).toLocaleString('zh-TW', { month: 'numeric', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit' });

export function SaleTimeline({ info, eventDate, now }: { info: EventInfo; eventDate: string; now: number | null }) {
  if (!info.loaded || info.demo) return null;
  const clr = info.clearance;
  const show = Math.floor(new Date(eventDate).getTime() / 1000);
  const t = now ?? Math.floor(Date.now() / 1000);
  const past = (at: number) => !!at && at <= t;
  const phases: Phase[] = [
    // The draw closes registration, even before the posted deadline.
    { k: 'reg', t: info.drawn && !past(info.deadline) ? '登記抽籤（已提前截止）' : '登記抽籤截止', at: info.drawn && info.drawnAt ? Math.min(info.deadline, info.drawnAt) : info.deadline,
      note: '截止前登記都有相同機會，不用搶快', done: info.drawn || past(info.deadline) },
    { k: 'draw', t: '公開抽籤', at: info.drawnAt, note: info.drawn ? '結果已寫上鏈，任何人可驗算' : '截止後由主辦方開獎', done: info.drawn },
    { k: 'pay', t: '中籤付款期限', at: info.claimDeadline, note: '逾期名額依順位遞補候補者', done: past(info.claimDeadline) || !!clr?.opened },
    ...(clr?.opened ? [{ k: 'blind', t: '盲盒清倉截止', at: clr.deadline, note: `剩 ${Math.max(0, clr.count - clr.sold)} 張`, done: past(clr.deadline) || clr.sold >= clr.count }] : []),
    { k: 'show', t: '演出入場', at: show, note: '出示 ME Pass，入場後票券升級收藏版', done: past(show) },
  ];
  const current = phases.findIndex((p) => !p.done);
  return (
    <ol className="card grid gap-0 px-5 py-2" aria-label="售票時程">
      {phases.map((p, i) => {
        const state = info.cancelled ? 'off' : i < current || current === -1 ? 'done' : i === current ? 'now' : 'next';
        return (
          <li key={p.k} className="relative grid grid-cols-[1.25rem_minmax(0,1fr)_auto] items-start gap-3 py-3 [&:not(:last-child)]:border-b [&:not(:last-child)]:border-rule">
            <span aria-hidden="true" className={`mt-1 size-3 rounded-full border-2 ${state === 'done' ? 'border-ink bg-ink' : state === 'now' ? 'border-pink bg-pink ring-4 ring-pink-soft' : 'border-rule bg-transparent'}`} />
            <div className="min-w-0">
              <p className={`font-bold ${state === 'next' || state === 'off' ? 'text-muted' : ''}`}>{p.t}{state === 'now' && <span className="ml-2 rounded-[4px] bg-pink-soft px-1.5 py-0.5 text-[.72rem] text-pink-text">進行中</span>}</p>
              {p.note && <p className="mt-0.5 text-[.82rem] text-muted">{p.note}</p>}
            </div>
            <p className="text-right text-[.85rem] tabular-nums">{p.at ? fmt(p.at) : '待定'}</p>
          </li>
        );
      })}
      {info.cancelled && <li className="py-3 text-[.88rem] font-bold text-pink-text">活動已取消，持票人可全額退款。</li>}
    </ol>
  );
}
