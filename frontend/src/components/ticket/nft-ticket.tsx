'use client';
// The NFT ticket, in every state: pass, blind (seat hidden), collectible
// (checked in: printed on yellow stock) and void (transferred / returned).
//   print: the ticket feeds out of a slot the first time it appears.
//   A state change turns the ticket over to its new face.
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Stamp } from '@/components/ui/stamp';
import { cardImage } from '@/lib/events';

export type NftState = 'pass' | 'blind' | 'collectible' | 'void';
export type NftProps = {
  state: NftState; title: string; image: string; date: string; venue: string; holder?: string | null;
  tokenId?: number | null; total?: number; kind?: string; bundle?: string; checkedInAt?: string | null; voidText?: 'RETURNED' | 'TRANSFERRED';
};

function Face(o: NftProps) {
  const st = o.state;
  const no = o.tokenId != null ? String(o.tokenId).padStart(3, '0') : '—';
  const label = { pass: 'NFT 票券', blind: '盲盒 NFT', collectible: '收藏版 NFT', void: 'NFT 票券' }[st];
  const traits = st === 'collectible' ? ['抽籤權重 +1%', o.kind].filter(Boolean) : [o.kind, o.bundle && o.bundle !== '只有票' ? o.bundle : null].filter(Boolean);
  const gold = st === 'collectible';
  return (
    <div className={`notch-y relative rounded-[var(--radius-ticket)] [--cut:11.5rem] ${gold ? 'bg-yellow text-on-yellow' : 'bg-stock text-ink outline outline-1 -outline-offset-1 outline-rule'}`}>
      <div className={`relative h-[11.5rem] rounded-t-[var(--radius-ticket)] bg-sunk bg-cover bg-center ${st === 'blind' ? 'brightness-75 grayscale-[.5]' : ''} ${st === 'void' ? 'grayscale brightness-75' : ''}`}
        style={{ backgroundImage: `url('${cardImage(o.image)}')` }}>
        <span className={`absolute top-3 left-3 rounded-[4px] px-2 py-1 text-[.74rem] leading-none font-bold ${gold ? 'bg-on-yellow text-yellow' : 'bg-stock text-ink'}`}>{label}</span>
        <span className="wide absolute top-3 right-3 rounded-[4px] bg-stock px-2 py-1 text-[.74rem] leading-none text-ink">No. {no}{o.total ? ` / ${o.total}` : ''}</span>
        {st === 'blind' && <span className="absolute inset-0 m-auto h-fit w-fit rounded-[4px] bg-yellow px-3 py-2 text-[.95rem] font-black text-on-yellow">座位待揭曉</span>}
        {gold && <span className="absolute right-4 bottom-4"><Stamp tone="pink" size="lg" tilt={-8} slam className="bg-yellow">已入場</Stamp></span>}
        {st === 'void' && <span className="absolute right-4 bottom-4"><Stamp size="lg" tilt={-8} slam className="bg-stock">{o.voidText === 'RETURNED' ? '已退票' : '已轉讓'}</Stamp></span>}
      </div>
      <div className={`mx-4 grid gap-0.5 border-t-2 border-dashed px-1 pt-4 pb-4 ${gold ? 'border-on-yellow/35' : 'border-rule'} ${st === 'void' ? 'opacity-60' : ''}`}>
        <h4 className="text-[1.15rem]">{o.title}</h4>
        <p className={`text-[.82rem] font-bold ${gold ? '' : 'text-pink-text'}`}>{o.date}{gold && o.checkedInAt ? `　入場 ${o.checkedInAt}` : ''}</p>
        <p className={`text-[.82rem] ${gold ? 'opacity-75' : 'text-muted'}`}>{o.venue}</p>
        {traits.length > 0 && (
          <ul className="mt-2 flex flex-wrap gap-1.5">
            {traits.map((t) => <li key={t} className={`rounded-[4px] px-2 py-1 text-[.74rem] leading-none font-bold ${gold ? 'bg-on-yellow text-yellow' : 'bg-sunk'}`}>{t}</li>)}
          </ul>
        )}
        <div className={`mt-3 flex items-end justify-between gap-2 border-t pt-2.5 text-[.75rem] ${gold ? 'border-on-yellow/25' : 'border-rule'}`}>
          <span className="min-w-0 wrap-anywhere"><small className={`block text-[.68rem] ${gold ? 'opacity-70' : 'text-muted'}`}>持有人</small>{o.holder ?? '—'}</span>
          <span className={`shrink-0 text-[.68rem] ${gold ? 'opacity-70' : 'text-muted'}`}>ERC-721 ME Network</span>
        </div>
      </div>
    </div>
  );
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
