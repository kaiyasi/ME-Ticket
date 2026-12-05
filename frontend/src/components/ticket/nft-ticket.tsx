'use client';
import { BRAND } from '@/brand';
// The NFT ticket, in every state: pass and blind are a paper ticket with a
// tear-off stub; after check-in it becomes a holographic collectible card;
// void (transferred / returned) is the paper ticket greyed out.
//   print: the ticket feeds out of a slot the first time it appears.
//   A state change turns the ticket over to its new face.
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { cardImage } from '@/lib/events';

export type NftState = 'pass' | 'blind' | 'collectible' | 'void';
export type NftProps = {
  state: NftState; title: string; image: string; date: string; venue: string; holder?: string | null;
  tokenId?: number | null; total?: number; kind?: string; bundle?: string; checkedInAt?: string | null; voidText?: 'RETURNED' | 'TRANSFERRED'; seat?: string;
};

// Every state is the same horizontal ticket with a tear-off stub. Blind is
// printed pink; void is greyed; after check-in the ticket turns into the
// collectible: dark stock, rainbow-gold foil edge, moving sheen, a gold stub
// and the 已入場 stamp.
const PAPER = { pass: 'bg-stock text-ink', blind: 'bg-[#E0135F] text-white', void: 'bg-stock text-ink', collectible: 'bg-[#141829] text-white' };
const FADE = { pass: 'to-[var(--stock)]', blind: 'to-[#E0135F]', void: 'to-[var(--stock)]', collectible: 'to-[#141829]' };
const STUB = { pass: 'bg-[#2F4BD8] text-white', blind: 'bg-[#B80E4D] text-white', void: 'bg-[#6b7080] text-white', collectible: 'holo-gold text-[#3a2600]' };

function Ticket(o: NftProps) {
  const st = o.state;
  const no = o.tokenId != null ? String(o.tokenId).padStart(3, '0') : '—';
  const blind = st === 'blind', dead = st === 'void', gold = st === 'collectible', dark = blind || gold;
  const traits = [gold ? '抽籤權重 +1%' : null, o.kind, o.bundle && o.bundle !== '只有票' ? o.bundle : null]
    .filter((t) => t && !(blind && t === '盲盒票')) as string[];
  const stubText = gold ? '收藏版' : dead ? (o.voidText === 'RETURNED' ? '已退票' : '已轉讓') : blind ? '盲盒票' : '待入場';
  const chip = gold ? 'border border-[#e9c25a]/60 text-[#f3d27a]' : blind ? 'bg-white/20' : 'bg-sunk';
  const body = (
    <div className={`flex min-h-[11rem] overflow-hidden ${gold ? 'rounded-[10px]' : 'rounded-[var(--radius-ticket)] shadow-[0_1px_2px_rgb(0_0_0/.08),0_8px_24px_-12px_rgb(0_0_0/.25)]'} ${dead ? 'grayscale' : ''}`}>
      <div className={`relative flex min-w-0 flex-1 ${PAPER[st]}`}>
        <div className="relative w-[34%] shrink-0 bg-cover bg-center" style={{ backgroundImage: `url('${cardImage(o.image)}')` }}>
          {gold && <div className="holo-sheen absolute inset-0 mix-blend-overlay" aria-hidden="true" />}
          <div className={`absolute inset-0 bg-gradient-to-r from-transparent via-transparent ${FADE[st]}`} />
          {gold && <span className="pointer-events-none absolute bottom-3 left-2 -rotate-12 rounded-[5px] border-[3px] border-[#ff3d86] bg-[#141829]/60 px-1.5 py-0.5 text-[.95rem] font-black tracking-wider text-[#ff3d86] shadow-[0_0_12px_rgb(255_61_134/.5)]">已入場</span>}
          {blind && <span className="absolute inset-0 grid place-items-center text-[2.4rem] font-black text-white/90 [text-shadow:0_2px_10px_rgb(0_0_0/.4)]">?</span>}
        </div>
        <div className={`relative grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)] content-between gap-1 py-3 pr-4 pl-3 ${dead ? 'opacity-60' : ''}`}>
          <div className="grid gap-0.5">
            <span className={`text-[.68rem] font-black italic ${gold ? 'text-[#f3d27a]' : blind ? 'text-white/80' : 'text-pink-text'}`}>{BRAND.name}</span>
            <h4 className="truncate text-[1.1rem] leading-tight font-black" title={o.title}>{o.title}</h4>
            <p className="text-[.8rem] font-bold">{o.date}</p>
            <p className={`truncate text-[.76rem] ${dark ? 'text-white/70' : 'text-muted'}`}>{o.venue}</p>
          </div>
          <p className="flex flex-wrap gap-1.5">
            {blind && <span className="-skew-x-12 border-2 border-white px-2 py-0.5 text-[.76rem] font-black">座位待揭曉</span>}
            {o.seat && !blind && <span className="rounded-[3px] bg-[#2F4BD8] px-2 py-1 text-[.76rem] leading-none font-black text-white">{o.seat}</span>}
            {traits.map((t) => <span key={t} className={`rounded-[3px] px-2 py-1 text-[.7rem] leading-none font-bold ${chip}`}>{t}</span>)}
          </p>
          <div className={`flex items-end justify-between gap-2 border-t pt-1.5 text-[.72rem] ${dark ? 'border-white/20' : 'border-rule'}`}>
            <span className="block min-w-0 flex-1 truncate font-bold" title={o.holder ?? ''}>{o.holder ?? '—'}</span>
            <span className="shrink-0 font-bold tabular-nums">No.{no}{o.total ? `/${o.total}` : ''}</span>
          </div>
        </div>
      </div>
      <div className={`relative flex w-[3.5rem] shrink-0 flex-col items-center justify-between py-3.5 ${STUB[st]}`}>
        <span aria-hidden="true" className={`absolute inset-y-2 left-0 border-l-2 border-dotted ${gold ? 'border-[#3a2600]/40' : 'border-white/70'}`} />
        {!gold && <span aria-hidden="true" className="absolute -top-2 -left-2 size-4 rounded-full bg-paper" />}
        {!gold && <span aria-hidden="true" className="absolute -bottom-2 -left-2 size-4 rounded-full bg-paper" />}
        <span className="text-[.95rem] leading-[1.15] font-black tracking-[.2em] [writing-mode:vertical-rl]">{stubText}</span>
        {blind ? (
          <svg viewBox="0 0 24 24" className="size-6" aria-hidden="true"><rect x="5" y="10" width="14" height="11" rx="2" fill="currentColor" /><path d="M8 10V7a4 4 0 0 1 8 0v3" fill="none" stroke="currentColor" strokeWidth="2.2" /><text x="12" y="19" textAnchor="middle" fontSize="8" fontWeight="900" fill="#B80E4D">?</text></svg>
        ) : gold ? (
          <svg viewBox="0 0 24 24" className="size-6" aria-hidden="true"><path d="M12 2l2.9 6.3 6.9.7-5.2 4.6 1.5 6.8L12 17l-6.1 3.4 1.5-6.8L2.2 9l6.9-.7z" fill="currentColor" /></svg>
        ) : (
          <span className="text-[.6rem] leading-tight opacity-90 [writing-mode:vertical-rl]">出示 ME Pass</span>
        )}
      </div>
    </div>
  );
  return gold ? <div className="holo-frame rounded-[13px] p-[3px] shadow-[0_10px_30px_-12px_rgb(160_110_0/.55)]">{body}</div> : body;
}

function Face(o: NftProps) {
  return <Ticket {...o} />;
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
  const w = 'max-w-[28rem]';
  if (!print || reduce) return <div className={`w-full ${w}`}>{face}</div>;
  // Feeds out of the slot in short pulls, like a ticket printer.
  return (
    <div className={`w-full ${w}`}>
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
