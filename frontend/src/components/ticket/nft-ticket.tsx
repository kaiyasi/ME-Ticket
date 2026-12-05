'use client';
// The NFT ticket, in every state: pass and blind are a paper ticket with a
// tear-off stub; after check-in it becomes a holographic collectible card;
// void (transferred / returned) is the paper ticket greyed out.
//   print: the ticket feeds out of a slot the first time it appears.
//   A state change turns the ticket over to its new face.
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Stamp } from '@/components/ui/stamp';
import { cardImage } from '@/lib/events';

export type NftState = 'pass' | 'blind' | 'collectible' | 'void';
export type NftProps = {
  state: NftState; title: string; image: string; date: string; venue: string; holder?: string | null;
  tokenId?: number | null; total?: number; kind?: string; bundle?: string; checkedInAt?: string | null; voidText?: 'RETURNED' | 'TRANSFERRED'; seat?: string;
};

// Pass / blind / void: a paper ticket with a tear-off stub (concept A).
function Stub(o: NftProps) {
  const st = o.state;
  const no = o.tokenId != null ? String(o.tokenId).padStart(3, '0') : '—';
  const blind = st === 'blind', dead = st === 'void';
  const traits = [o.kind, o.bundle && o.bundle !== '只有票' ? o.bundle : null].filter(Boolean) as string[];
  const stubText = dead ? (o.voidText === 'RETURNED' ? '已退票' : '已轉讓') : blind ? '盲盒票' : '待入場';
  return (
    <div className={`flex overflow-hidden rounded-[var(--radius-ticket)] shadow-[0_1px_2px_rgb(0_0_0/.08),0_8px_24px_-12px_rgb(0_0_0/.25)] ${dead ? 'grayscale' : ''}`}>
      <div className={`relative min-w-0 flex-1 ${blind ? 'bg-[#E0135F] text-white' : 'bg-stock text-ink'}`}>
        <div className="relative h-[8.5rem] bg-cover bg-center" style={{ backgroundImage: `url('${cardImage(o.image)}')` }}>
          <div className={`absolute inset-0 ${blind ? 'bg-gradient-to-t from-[#E0135F] via-[#E0135F]/50 to-[#E0135F]/10' : 'bg-gradient-to-t from-[var(--stock)] via-[color-mix(in_srgb,var(--stock)_40%,transparent)] to-transparent'}`} />
          <span className={`absolute top-2.5 left-3 text-[.72rem] font-black italic tracking-tight ${blind ? 'text-white' : 'text-ink'} [text-shadow:0_0_8px_var(--stock)]`}>ME Ticket</span>
          {blind && <span className="absolute right-3 bottom-2 -skew-x-12 border-2 border-white px-2.5 py-1 text-[.9rem] font-black">座位待揭曉</span>}
        </div>
        <div className={`grid grid-cols-[minmax(0,1fr)] gap-1 px-4 pt-1 pb-3.5 ${dead ? 'opacity-60' : ''}`}>
          <h4 className="text-[1.25rem] leading-tight font-black">{o.title}</h4>
          <span className={`h-1 w-10 rounded-full ${blind ? 'bg-white' : 'bg-pink'}`} aria-hidden="true" />
          <p className="mt-1 text-[.82rem] font-bold">{o.date}</p>
          <p className={`text-[.8rem] ${blind ? 'text-white/80' : 'text-muted'}`}>{o.venue}</p>
          {(o.seat || traits.length > 0) && (
            <p className="mt-1.5 flex flex-wrap gap-1.5">
              {o.seat && !blind && <span className="rounded-[3px] bg-blue px-2 py-1 text-[.8rem] leading-none font-black text-white">{o.seat}</span>}
              {traits.map((t) => <span key={t} className={`rounded-[3px] px-2 py-1 text-[.72rem] leading-none font-bold ${blind ? 'bg-white/20' : 'bg-sunk'}`}>{t}</span>)}
            </p>
          )}
          <div className={`mt-2 flex items-end justify-between gap-2 border-t pt-2 text-[.74rem] ${blind ? 'border-white/30' : 'border-rule'}`}>
            <span className="block min-w-0 flex-1 truncate font-bold" title={o.holder ?? ''}>{o.holder ?? '—'}</span>
            <span className="shrink-0 font-bold tabular-nums">No.{no}{o.total ? `/${o.total}` : ''}</span>
          </div>
        </div>
      </div>
      {/* tear line + stub */}
      <div className={`relative flex w-[4.25rem] shrink-0 flex-col items-center justify-between py-4 text-white ${dead ? 'bg-[#6b7080]' : blind ? 'bg-[#B80E4D]' : 'bg-[#2F4BD8]'}`}>
        <span aria-hidden="true" className="absolute inset-y-2 left-0 border-l-2 border-dotted border-white/70" />
        <span aria-hidden="true" className="absolute -top-2 -left-2 size-4 rounded-full bg-paper" />
        <span aria-hidden="true" className="absolute -bottom-2 -left-2 size-4 rounded-full bg-paper" />
        <span className="text-[1rem] leading-[1.15] font-black [writing-mode:vertical-rl]">{stubText}</span>
        {blind ? (
          <svg viewBox="0 0 24 24" className="size-8" aria-hidden="true"><rect x="5" y="10" width="14" height="11" rx="2" fill="currentColor" /><path d="M8 10V7a4 4 0 0 1 8 0v3" fill="none" stroke="currentColor" strokeWidth="2.2" /><text x="12" y="19" textAnchor="middle" fontSize="8" fontWeight="900" fill="#B80E4D">?</text></svg>
        ) : (
          <span className="text-center text-[.62rem] leading-tight opacity-90">入場出示<br />ME Pass</span>
        )}
      </div>
    </div>
  );
}

// Collectible: a holographic trading card (concept C).
function Holo(o: NftProps) {
  const no = o.tokenId != null ? String(o.tokenId).padStart(3, '0') : '—';
  const traits = ['抽籤權重 +1%', o.kind].filter(Boolean) as string[];
  return (
    <div className="holo-frame relative rounded-[14px] p-[5px] shadow-[0_10px_30px_-12px_rgb(160_110_0/.55)]">
      <div className="relative overflow-hidden rounded-[10px] bg-[#141829] text-white">
        <div className="relative h-[12rem] bg-cover bg-center" style={{ backgroundImage: `url('${cardImage(o.image)}')` }}>
          <div className="holo-sheen absolute inset-0 mix-blend-overlay" aria-hidden="true" />
          <div className="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-[#141829] to-transparent" />
          <span className="absolute right-3 bottom-3 -rotate-12 rounded-[6px] border-[3px] border-[#ff3d86] bg-[#141829]/55 px-3 py-0.5 text-[1.3rem] font-black tracking-widest text-[#ff3d86] shadow-[0_0_14px_rgb(255_61_134/.45)] backdrop-blur-[2px]">已入場</span>
          <span className="absolute top-2.5 left-1/2 -translate-x-1/2 rounded-full bg-gradient-to-b from-[#ffe28a] to-[#d9a520] px-3.5 py-1 text-[.78rem] font-black text-[#3a2600] shadow">收藏版</span>
          <span className="wide absolute top-3 right-3 text-[.68rem] text-white/85 [text-shadow:0_1px_3px_#000]">No.{no}{o.total ? `/${o.total}` : ''}</span>
        </div>
        <div className="relative grid grid-cols-[minmax(0,1fr)] gap-1 px-4 pt-1 pb-4">
          <h4 className="text-[1.2rem] leading-tight font-black">{o.title}</h4>
          <p className="text-[.8rem] text-white/80">{o.date}</p>
          <p className="text-[.78rem] text-white/60">{o.venue}</p>
          <ul className="mt-2 flex flex-wrap gap-1.5">
            {traits.map((t) => <li key={t} className="rounded-[3px] border border-[#e9c25a]/60 px-2 py-1 text-[.7rem] leading-none font-bold text-[#f3d27a]">{t}</li>)}
          </ul>
          <div className="mt-3 flex items-end justify-between gap-2 border-t border-white/15 pt-2 text-[.72rem]">
            <span className="block min-w-0 flex-1 truncate"><small className="block text-[.64rem] text-white/50">持有人</small>{o.holder ?? '—'}</span>
            <span className="shrink-0 text-[.64rem] text-white/50">ERC-721・ME Network</span>
          </div>
        </div>
      </div>
    </div>
  );
}

function Face(o: NftProps) {
  return o.state === 'collectible' ? <Holo {...o} /> : <Stub {...o} />;
}

export function NftTicket(props: NftProps & { print?: boolean }) {
  const reduce = useReducedMotion();
  const { print, ...o } = props;
  const face = (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div key={o.state} style={{ transformPerspective: 900 }}
        initial={reduce ? false : { rotateY: -90, opacity: 0.4 }} animate={{ rotateY: 0, opacity: 1 }}
        exit={reduce ? { opacity: 0 } : { rotateY: 90, opacity: 0.4 }} transition={{ duration: 0.32, ease: [0.4, 0, 0.2, 1] }}>
        <Face {...o} />
      </motion.div>
    </AnimatePresence>
  );
  if (!print || reduce) return <div className="w-full max-w-[20rem]">{face}</div>;
  // Feeds out of the slot in short pulls, like a ticket printer.
  return (
    <div className="w-full max-w-[20rem]">
      <div className="mx-[-6px] h-2 rounded-full bg-ink" aria-hidden="true" />
      <div className="overflow-hidden pt-0">
        <motion.div initial={{ y: '-100%' }} animate={{ y: ['-100%', '-68%', '-68%', '-34%', '-34%', '0%'] }}
          transition={{ duration: 1.4, times: [0, 0.2, 0.35, 0.55, 0.7, 1], ease: 'easeOut' }}>
          {face}
        </motion.div>
      </div>
    </div>
  );
}
