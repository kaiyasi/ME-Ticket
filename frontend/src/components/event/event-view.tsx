'use client';
import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { CONFIG } from '@/config.js';
import type { EventItem } from '@/lib/types';
import { EVENTS, dateLabel } from '@/lib/events';
import { useLive } from '@/lib/live';
import { scopeKind, scopeKindLabel, useScopeStats } from '@/lib/scope';
import { Tabs } from '@/components/ui/tabs';
import { Stamp } from '@/components/ui/stamp';
import { NftTicket, type NftState } from '@/components/ticket/nft-ticket';
import { EventHero } from './event-hero';
import { BuyBox } from './buy-box';
import { StepCard, Result } from './step-card';
import { DrawReel } from './draw-reel';
import { DrawResult } from './draw-result';
import { OrganizerCard } from '@/components/org/org-public';
import { SeatPicker } from './seat-picker';
import { PayBox } from './pay-box';
import { seatLabel, useSeatMap } from '@/lib/seats';
import { addMec } from '@/lib/money';
import { saleState, useEventInfo, useNow } from './use-event-info';
import { SaleTimeline } from './sale-timeline';
import { bundleById, bundleTotalMec, flowSteps, useFanFlow } from './use-fan-flow';

type Tab = 'buy' | 'tickets' | 'verify';

function Section({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-h`} className="scroll-mt-[calc(var(--head)+4rem)]">
      <h2 id={`${id}-h`} className="mb-4 flex items-center gap-2.5 text-[1.3rem] before:h-5 before:w-1 before:rounded-full before:bg-pink">{title}</h2>
      {children}
    </section>
  );
}

export function EventView({ ev }: { ev: EventItem }) {
  const info = useEventInfo(ev);
  const clr = info.clearance;
  const now = useNow();
  const sale = saleState(ev, info, now ?? 0);
  const flow = useFanFlow(ev);
  const s = flow.state;
  const steps = flowSteps(s);
  const scopeStats = useScopeStats(info.scopeId, s.meIdHash);
  const scopeLabel = info.scopeLabel || scopeKindLabel(scopeKind(info.scopeId, info.organizer, ev.address ?? ''));
  const bonusPct = Math.max(0, Math.round((scopeStats.weight - 10000) / 100));
  const [tab, setTab] = useState<Tab>('buy');
  const [mode, setMode] = useState<'single' | 'group'>('single');
  const [groupText, setGroupText] = useState('');
  const [transferTo, setTransferTo] = useState('');
  const [copied, setCopied] = useState(false);
  const live = useLive();
  const seatMap = useSeatMap(ev.seatMap);
  const seated = !!ev.seatMap && !s.blindBox;
  const seatMode = s.seatRules?.mode ?? 0;
  const seatClosed = !!s.seatRules?.seatDeadline && Date.now() / 1000 > s.seatRules.seatDeadline;
  // First come: pick before paying. Batches / auto: pay first, seat after.
  const needsSeat = seated && live && (s.winner || s.claimed) && !seatClosed
    && (!s.claimed ? seatMode === 0 : !s.mySeat && !s.returned && !s.transferred);
  const batchWait = seatMode === 1 && s.seatStartAt != null && Date.now() < s.seatStartAt;
  const reduce = useReducedMotion();
  const tabsRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (/#(tickets|verify)$/.test(location.hash)) setTab(location.hash.slice(1) as Tab); }, []);

  const cta = !ev.open ? null
    : s.claimed && !s.returned && !s.transferred ? { label: '查看我的票券', onClick: () => toTickets(), disabled: false }
    : s.winner && !s.claimed ? { label: '中籤了，前往付款', onClick: () => toTickets(), disabled: false }
    : s.registered && !s.drawn ? { label: '已登記，等待抽籤', onClick: () => toTickets(), disabled: false }
    : clr?.opened && clr.sold < clr.count && (now ?? 0) < clr.deadline ? { label: `撿漏盲盒 ${clr.price} MEC`, onClick: () => toTickets(), disabled: false }
    : info.drawn ? { label: '登記已截止', onClick: () => toBuy(), disabled: true }
    : null;
  const toBuy = () => { setTab('buy'); requestAnimationFrame(() => document.getElementById('ev-register')?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' })); };
  const toTickets = () => { setTab('tickets'); requestAnimationFrame(() => tabsRef.current?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' })); };

  const ticketState: NftState = s.returned || s.transferred ? 'void' : s.checkedIn ? 'collectible' : s.blindBox && !s.mySeat ? 'blind' : 'pass';
  const bundle = bundleById(s.bundle);
  const facePrice = s.blindBox ? (clr?.price ?? info.blindPrice) : info.price;
  const total = bundleTotalMec(s.bundle, facePrice);
  const owns = s.claimed && !s.returned && !s.transferred;
  const rules = s.seatRules;
  const seatNote = !ev.seatMap ? '本場不劃位，依入場順序。'
    : rules?.mode === 1 ? `依抽籤順位分批選位：每批 ${rules.batchSize} 人、每批 ${Math.round(rules.batchSeconds / 60)} 分鐘，輪到後隨時可選。`
    : rules?.mode === 2 ? '只選票區，座位由系統依抽籤順位分配該區最好的位子。'
    : '中籤付款後在座位圖上自己選位，先選先得。';
  const claimLeft = s.claimDeadlineMs && now ? s.claimDeadlineMs - now * 1000 : null;

  const stepper = (
    <ol aria-label="購票進度" className="relative mb-8 grid grid-cols-5">
      <span className="absolute top-4 right-[10%] left-[10%] h-[3px] bg-[repeating-linear-gradient(90deg,var(--rule)_0_8px,transparent_8px_14px)]" aria-hidden="true" />
      <motion.span className="absolute top-4 left-[10%] h-[3px] w-[80%] origin-left bg-blue" aria-hidden="true"
        initial={false} animate={{ scaleX: steps.progress }} transition={{ type: 'spring', stiffness: 120, damping: 22 }} />
      {['登入', '登記', '抽籤', ev.seatMap ? '選位付款' : '領票', '入場'].map((name, i) => {
        const st = steps.status(i + 1);
        return (
          <li key={name} className="relative z-[1] grid justify-items-center gap-1 text-center">
            <motion.span initial={false} animate={{ scale: st === 'current' ? 1.12 : 1 }} transition={{ type: 'spring', stiffness: 500, damping: 20 }}
              className={`wide grid size-8.5 place-items-center rounded-full border-2 text-[.9rem] ${st === 'done' ? 'border-blue bg-blue text-on-blue' : st === 'current' ? 'border-pink bg-pink text-on-pink' : 'border-rule bg-paper text-muted'}`}>{i + 1}</motion.span>
            <span className={`text-[.92rem] font-bold ${st === 'locked' ? 'text-muted' : ''}`}>{name}</span>
            <span className={`hidden text-[.76rem] sm:block ${st === 'current' ? 'font-bold text-pink-text' : st === 'done' ? 'text-blue-text' : 'text-muted'}`}>{st === 'done' ? '已完成' : st === 'current' ? '進行中' : '未開始'}</span>
          </li>
        );
      })}
    </ol>
  );

  const buyPage = (
    <div className="grid items-start gap-10 lg:grid-cols-[minmax(0,1fr)_21rem]">
      <div className="grid min-w-0 gap-12">
        <Section id="ev-about" title="活動資訊">
          <dl className="tfield card grid gap-x-8 px-5 py-1 sm:grid-cols-2">
            {[
              ['演出時間', dateLabel(ev.date)], ['演出地點', `${ev.city} ${ev.venue}`], ['演出者', ev.artist],
              ['售票方式', '實名抽籤，ME Pass 入場'], ['付款', 'MEC（ME Network）'],
            ].map(([k, v]) => <div key={k} className="border-b border-rule py-3"><dt>{k}</dt><dd>{v}</dd></div>)}
            <div className="border-b border-rule py-3"><dt>活動合約</dt><dd>
              {info.contract ? (info.explorer ? <a className="link font-mono text-[.88rem]" href={info.explorer} target="_blank" rel="noopener">{info.contract.slice(0, 8)}…{info.contract.slice(-6)}</a> : <code>{info.contract.slice(0, 8)}…{info.contract.slice(-6)}</code>) : '—'}
            </dd></div>
          </dl>
        </Section>

        {info.loaded && !info.demo && <Section id="ev-timeline" title="售票時程"><SaleTimeline info={info} eventDate={ev.date} now={now} /></Section>}

        <Section id="ev-tiers" title="票種">
          <div className="grid gap-4 sm:grid-cols-2">
            {[
              { name: '一般票', price: info.price, qty: `共 ${info.general} 張，中籤者每人一張`, note: seatNote, img: '/images/edition-general-v1.webp' },
              { name: '盲盒票（清倉）', price: clr?.opened ? clr.price : '—',
                qty: clr?.opened ? `清倉 ${clr.count} 張，剩 ${Math.max(0, clr.count - clr.sold)} 張` : '一般票結束後，主辦方視剩餘座位決定是否開放',
                note: ev.seatMap ? '價格較低，不能選位；選位結束後由系統從剩餘座位隨機分配。' : '價格較低，撿剩下的名額。', img: '/images/edition-blind-v1.webp', blind: true },
            ].map((t) => (
              <article key={t.name} className="card overflow-hidden">
                <div className="h-[8.5rem] bg-sunk bg-cover bg-center" style={{ backgroundImage: `url('${t.img}')` }} />
                <div className="p-5">
                  <h3 className="flex items-center gap-2 text-[1.05rem]">{t.name}{t.blind && <span className="size-2.5 rounded-full bg-yellow" aria-hidden="true" />}</h3>
                  <p className="mt-2"><span className="wide mr-1 text-[2.4rem] leading-none">{t.price}</span><span className="font-bold">MEC</span></p>
                  <p className="mt-1 text-[.9rem] text-muted">{t.qty}</p>
                  <p className="text-[.85rem] text-muted">{t.note}</p>
                </div>
              </article>
            ))}
          </div>
          <h3 className="mt-8 mb-2 text-[1.05rem]">套票加購</h3>
          <div className="card overflow-hidden px-5"><table className="w-full border-collapse text-[.94rem]">
            <thead><tr className="border-b border-rule text-left text-[.8rem] text-muted"><th className="py-2 font-medium">方案</th><th className="py-2 font-medium max-sm:hidden">內容</th><th className="py-2 text-right font-medium">加價</th><th className="py-2 text-right font-medium">一般票合計</th></tr></thead>
            <tbody>
              {CONFIG.bundles.map((b) => (
                <tr key={b.id} className="border-b border-rule last:border-0">
                  <th scope="row" className="py-3 pr-3 text-left font-bold">{b.name}</th>
                  <td className="py-3 pr-3 text-muted max-sm:hidden">{b.note}</td>
                  <td className="wide py-3 text-right text-[.9rem]">{b.addonMec === '0' ? '—' : `+${b.addonMec}`}</td>
                  <td className="wide py-3 text-right text-[.9rem]">{addMec(info.price, b.addonMec)} MEC</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        </Section>

        {ev.open && (
          <Section id="ev-register" title="購票">
            <div className="grid gap-3">
              <StepCard n={1} title="登入" status={steps.status(1)} summary={steps.summaries[1]}>
                <p className="text-muted">用 ME ID 登入，不需要錢包或手續費。</p>
                <button type="button" className="btn mt-3" onClick={flow.login}>以 ME ID 登入</button>
                <Result msg={s.msg.login} />
              </StepCard>

              <StepCard n={2} title="登記抽籤" status={steps.status(2)} summary={steps.summaries[2]} lockNote="先完成上一步：登入。">
                <fieldset>
                  <legend className="mb-2 text-[.88rem] font-bold">登記方式</legend>
                  <div className="inline-flex rounded-[var(--radius-ctl)] border border-rule bg-sunk p-0.5">
                    {([['single', '個人'], ['group', '團體 2–4 人']] as const).map(([v, l]) => (
                      <label key={v} className={`relative cursor-pointer rounded-[6px] px-4 py-1.5 text-[.92rem] font-bold ${mode === v ? 'text-paper' : ''}`}>
                        <input type="radio" name="regMode" value={v} checked={mode === v} onChange={() => setMode(v)} className="sr-only" />
                        {mode === v && <motion.span layoutId="regmode" className="absolute inset-0 rounded-[6px] bg-ink" transition={{ type: 'spring', stiffness: 500, damping: 36 }} />}
                        <span className="relative">{l}</span>
                      </label>
                    ))}
                  </div>
                </fieldset>
                <AnimatePresence initial={false}>
                  {mode === 'group' && (
                    <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
                      <label className="field mt-4">同行者的 ME ID<small>每行一位，最多 3 位；每位都要先在本站登入過一次。</small>
                        <textarea className="input" rows={3} placeholder="每行一個 DID 數字" value={groupText} onChange={(e) => setGroupText(e.target.value)} />
                      </label>
                    </motion.div>
                  )}
                </AnimatePresence>
                {CONFIG.bundleEnabled && (
                  <fieldset className="mt-5">
                    <legend className="mb-2 text-[.88rem] font-bold">套票（選填，不影響抽籤）</legend>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {CONFIG.bundles.map((b) => (
                        <label key={b.id} className={`grid cursor-pointer grid-cols-[auto_1fr] gap-x-2.5 rounded-[10px] border-2 px-3 py-2.5 transition-colors duration-[var(--d-quick)] ${s.bundle === b.id ? 'border-pink bg-pink-soft' : 'border-rule hover:border-ink'}`}>
                          <input type="radio" name="bundle" checked={s.bundle === b.id} onChange={() => flow.setBundle(b.id)} className="row-span-3 mt-1.5 accent-[var(--pink)]" />
                          <span className="font-bold">{b.name}</span>
                          <span className="text-[.85rem] font-bold text-pink-text">{b.addonMec === '0' ? '不加價' : `+${b.addonMec} MEC`}，共 {addMec(info.price, b.addonMec)} MEC</span>
                          <span className="text-[.8rem] text-muted">{b.note}</span>
                        </label>
                      ))}
                    </div>
                    <p className="mt-3 text-[.92rem]">已選 {bundle.name}，領票共 <span className="wide">{total}</span> MEC（票價 {facePrice} + 加價 {bundle.addonMec}）</p>
                  </fieldset>
                )}
                <button type="button" className="btn mt-4" onClick={() => flow.register(mode, groupText)}>登記抽籤</button>
                <Result msg={s.msg.register} />
              </StepCard>

              <StepCard n={3} title="抽籤" status={steps.status(3)} summary={steps.summaries[3]} lockNote="先完成上一步：登記。">
                <dl className="tfield grid gap-3 sm:grid-cols-2">
                  <div><dt>已登記</dt><dd>{info.registrants != null && !info.demo ? `${info.registrants.toLocaleString()} 人` : '—'}</dd></div>
                  <div><dt>公開種子</dt><dd><code>{CONFIG.publishedSeed}</code></dd></div>
                </dl>
                {s.drawing !== null && s.drawing > 0 && <DrawReel left={s.drawing} />}
                <div className="mt-4 flex flex-wrap gap-2">
                  <button type="button" className="btn" onClick={flow.draw} disabled={s.drawing !== null}>查看抽籤結果</button>
                  <button type="button" className="btn btn-ghost" onClick={flow.recompute}>查看抽籤亂數</button>
                </div>
                <Result msg={s.msg.draw} />
                <Result msg={s.msg.recompute} />
              </StepCard>

              {s.drawn && (
                <motion.div initial={reduce ? false : { opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="card flex flex-wrap items-center gap-5 p-5">
                  {s.winner
                    ? <><Stamp tone="ok" size="lg" slam>中籤</Stamp><p className="flex-1">請在 24 小時內到「我的票券」領票。</p><button type="button" className="btn" onClick={toTickets}>去領票</button></>
                    : <>
                        <Stamp tone="blue" size="lg" slam>候補 第 {s.waitlistPosition} 位</Stamp>
                        <dl className="tfield grid flex-1 grid-cols-2 gap-3">
                          <div><dt>前面人數</dt><dd className="wide">{s.waitlistAhead}</dd></div>
                          <div><dt>預估等待</dt><dd>約 {Math.ceil(s.waitlistAhead / 20)} 天<small className="block font-normal text-muted">依退票速度估算</small></dd></div>
                        </dl>
                        <p className="w-full text-[.9rem] text-muted">有人退票或逾期未領，就會依序遞補，不用重新登記。</p>
                      </>}
                </motion.div>
              )}
            </div>
          </Section>
        )}

        <OrganizerCard contract={ev.address} />
        <Section id="ev-notice" title="購票須知">
          <ol className="grid gap-2">
            {['實名制，一個 ME ID 限購一筆。', ev.seatMap ? '中籤後 24 小時內選位並付款，逾期由候補遞補。' : '中籤後 24 小時內付款，逾期由候補遞補。', '只能以票面價轉讓一次；可退票，按票面價退款。', '實名入場：出示 ME Pass 個人 QR 碼，以 ME ID 驗票，票券無法冒用。'].map((t, i) => (
              <li key={t} className="grid grid-cols-[2rem_1fr] items-baseline"><span className="wide text-pink-text">{i + 1}</span>{t}</li>
            ))}
          </ol>
        </Section>
      </div>
      <BuyBox ev={ev} info={info} sale={sale} now={now} onBuy={toBuy} onTickets={toTickets} cta={cta} />
    </div>
  );

  const banner = s.cancelled ? { tone: 'muted', title: '活動已取消', body: '已付款的票款已自動全額退回你的帳戶。' }
    : s.returned ? { tone: 'muted', title: '已退票', body: '票款已退回你的帳戶。' }
    : s.transferred ? { tone: 'muted', title: '票券已轉讓', body: '這張票已轉到對方名下。' }
    : s.checkedIn ? { tone: 'ok', title: '已入場', body: '票券已升級為收藏版，下一場抽籤權重 +1%。' }
    : s.claimed ? { tone: 'ok', title: '票券已就緒', body: '入場時打開 ME Pass 出示個人 QR 碼即可，不用另外出示票券。' }
    : s.winner ? { tone: 'pink', title: '恭喜中籤！請完成付款', body: claimLeft != null && claimLeft > 0 ? `剩 ${Math.floor(claimLeft / 3600e3)} 小時 ${Math.floor((claimLeft % 3600e3) / 60e3)} 分，逾期由候補遞補。` : claimLeft != null ? '付款期限已過。' : '請在 24 小時內完成。' }
    : s.drawn ? { tone: 'muted', title: '這次未中籤', body: s.waitlistPosition ? `你在候補第 ${s.waitlistPosition} 位，有人退票或逾期就會遞補。` : '謝謝參加，下一場見。' }
    : { tone: 'muted', title: '已登記，等待抽籤', body: `套票：${bundle.name}。結果公布後會出現在這裡。` };
  const bannerCls = banner.tone === 'ok' ? 'border-l-ok' : banner.tone === 'pink' ? 'border-l-pink' : 'border-l-rule';
  const empty = (title: string, body: string, action: React.ReactNode) => (
    <div className="card grid justify-items-center gap-2 px-6 py-14 text-center">
      <svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" className="text-muted" aria-hidden="true"><path d="M3 9a2 2 0 0 0 0 6v3a1 1 0 0 0 1 1h16a1 1 0 0 0 1-1v-3a2 2 0 0 1 0-6V6a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1z" /><path d="M14 5v2M14 11v2M14 17v2" /></svg>
      <h3 className="mt-2 text-[1.2rem]">{title}</h3>
      <p className="max-w-[26rem] text-muted">{body}</p>
      <div className="mt-3">{action}</div>
    </div>
  );

  const clearanceOpen = !!clr?.opened && clr.sold < clr.count && (now ?? 0) < clr.deadline && !info.cancelled;
  const clearanceCard = clearanceOpen && !owns ? (
    <section className="card mb-6 border-l-4 border-l-pink p-6">
      <p className="text-[.8rem] font-bold text-pink">撿漏盲盒</p>
      <h3 className="mt-1 text-[1.25rem]">還有 {clr!.count - clr!.sold} 張，{clr!.price} MEC</h3>
      <p className="mt-1 text-[.9rem] text-muted">一般票已結束，主辦方把剩下的座位用較低價格開放。不能選位，選位結束後系統從剩餘座位隨機分配。
        {clr!.openToAll ? '所有完成實名的人都能買，' : '限本場登記過的人購買，'}每人限一張，買了不能退（活動取消會全額退款）。
        截止 {new Date(clr!.deadline * 1000).toLocaleString('zh-TW', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}。</p>
      {s.meId
        ? <button type="button" className="btn mt-4" disabled={s.blindBusy} onClick={flow.blindBuy}>{s.blindBusy ? '購買中…' : `買一張盲盒（${clr!.price} MEC）`}</button>
        : <button type="button" className="btn mt-4" onClick={flow.login}>以 ME ID 登入購買</button>}
      <Result msg={s.msg.blind} />
    </section>
  ) : null;

  const ticketsPage0 = !s.meId ? empty('登入查看你的票券', '用 ME ID 登入後，這場的登記、抽籤結果與票券都會在這裡。', <button type="button" className="btn" onClick={flow.login}>以 ME ID 登入</button>)
    : !s.registered && !s.claimed ? (
      <>
        {empty('你還沒有這場的票', '登記抽籤後，中籤就能在這裡付款並取得票券。', <button type="button" className="btn" onClick={toBuy}>前往登記</button>)}
        {s.buyMode && <div className="card mt-6 p-6"><section>
          <h3 className="mb-1 text-[1.05rem]">{s.buyMode ? '購買轉讓票' : '轉讓與退票'}</h3>
          <p className="mb-3 text-[.9rem] text-muted">{s.buyMode ? '輸入賣方提供的票券編號，以票面價買下。' : '以票面價轉讓一次，或退票按票面價退款。'}</p>
          <label className="field">{s.buyMode ? '票券編號' : '對方的 ME ID'}
            <input className="input" value={transferTo} onChange={(e) => setTransferTo(e.target.value)} placeholder={s.buyMode ? '#12' : ''} />
          </label>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className="btn" onClick={() => flow.transfer(transferTo)} disabled={s.buyMode ? !s.registered : !owns}>{s.buyMode ? '以票面價購買' : '轉讓（票面價，限一次）'}</button>
            <button type="button" className="btn btn-ghost" onClick={flow.returnTicket} disabled={!owns}>退回官方票池</button>
          </div>
          <Result msg={s.msg.transfer} />
        </section></div>}
      </>
    ) : (
    <div className="grid gap-6">
      <section className={`card border-l-4 ${bannerCls} p-6`}>
        <h3 className="text-[1.3rem]">{banner.title}</h3>
        <p className="mt-1 text-muted">{banner.body}</p>
      </section>

      {s.winner && !s.claimed && !s.returned && (
        <section className="card p-6">
          <h3 className="mb-4 text-[1.15rem]">{seated ? '選位與付款' : '付款'}</h3>
          {needsSeat && seatMap.zones && (
            <div className="mb-6">
              <h4 className="mb-3 text-[1.02rem]">{s.claimed ? '重新選位' : '第一步：選座位'}</h4>
              <SeatPicker zones={seatMap.zones} seatMap={ev.seatMap!} basePriceMec={addMec(info.price, bundle.addonMec)}
                value={s.seat} onChange={flow.setSeat} disabled={s.depositChecking || s.seatBusy} />
              {s.claimed && <button type="button" className="btn mt-3" onClick={flow.pickSeat} disabled={!s.seat || s.seatBusy}>{s.seatBusy ? '選位中…' : '確認這個座位'}</button>}
            </div>
          )}
          {needsSeat && !seatMap.zones && <p className="mb-4 text-[.9rem] text-muted">{seatMap.error ? `座位圖讀取失敗：${seatMap.error}` : '座位圖讀取中…'}</p>}
          {seated && s.claimed && s.mySeat && <p className="mb-4 rounded-[var(--radius-ctl)] bg-blue-soft px-4 py-3 font-bold text-blue-text">你的座位：{seatLabel(seatMap.zones, s.mySeat)}</p>}
          {ev.seatMap && s.blindBox && s.winner && <p className="mb-4 text-[.9rem] text-muted">盲盒票不用選位，開演前由系統從剩餘座位隨機配位，結果可用公開亂數驗證。</p>}
          <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_17rem]">
            <div>
              {live ? (
                s.winner && !s.claimed ? (
                  s.deposit ? (
                    <PayBox deposit={s.deposit} seatText={s.seat && !s.blindBox ? seatLabel(seatMap.zones, s.seat) : null} busy={s.depositChecking}
                      expired={claimLeft != null && claimLeft <= 0} onCheck={flow.claim} probe={flow.probePaid}><Result msg={s.msg.claim} /></PayBox>
                  ) : (
                    <p className="mt-4 text-[.85rem] text-muted">{seated && !s.seat ? '選好座位後，這裡會顯示付款地址與金額。' : '正在取得付款地址…'}</p>
                  )
                ) : null
              ) : (
                <>
                  <button type="button" className="btn btn-lg mt-5" onClick={flow.claim} disabled={!(s.drawn && s.winner && !s.claimed) || (claimLeft != null && claimLeft <= 0)}>付款並領票（{total} MEC）</button>
                  <Result msg={s.msg.claim} />
                </>
              )}
            </div>
            <aside className="rounded-[var(--radius-card)] border border-rule bg-sunk/50 p-5 text-[.9rem]">
              <h4 className="mb-3 text-[1rem]">訂單明細</h4>
              <dl className="grid gap-2">
                <div className="flex justify-between gap-3"><dt className="text-muted">套票</dt><dd className="text-right font-bold">{bundle.name}</dd></div>
                <div className="flex justify-between gap-3"><dt className="text-muted">票價</dt><dd>{facePrice} MEC</dd></div>
                <div className="flex justify-between gap-3"><dt className="text-muted">加價</dt><dd>{bundle.addonMec} MEC</dd></div>
                <div className="mt-1 flex justify-between gap-3 border-t border-rule pt-3"><dt className="font-bold">合計</dt><dd className="font-bold">{total} MEC</dd></div>
              </dl>
              <p className="mt-4 text-muted">付款期限</p>
              <p className="font-bold">{claimLeft == null ? '24 小時' : claimLeft <= 0 ? '已逾期' : `${Math.floor(claimLeft / 3600e3)} 時 ${Math.floor((claimLeft % 3600e3) / 60e3)} 分`}</p>
              <p className="mt-4 text-[.82rem] text-muted">退票或活動取消時全額退回。</p>
            </aside>
          </div>
        </section>
      )}

      {s.claimed && needsSeat && (
        <section className="card border-l-4 border-l-pink p-6">
          <h3 className="text-[1.15rem]">{seatMode === 2 ? '選擇票區' : '選擇你的座位'}</h3>
          {seatMode === 2 ? (
            s.myZone != null ? (
              <p className="mt-1 text-[.92rem]">已選 <strong>{seatMap.zones?.[s.myZone]?.name ?? `第 ${s.myZone + 1} 區`}</strong>。座位會在選位截止後，依抽籤順位分配該區最前排、最中間的空位。</p>
            ) : (
              <>
                <p className="mt-1 mb-4 text-[.9rem] text-muted">這場由系統配位：你只要選票區，座位會依抽籤順位分配（順位越前，位子越好）。有加價的票區另收差額。</p>
                <div className="flex flex-wrap gap-2">
                  {(seatMap.zones ?? []).map((z) => (
                    <button key={z.index} type="button" className="btn btn-ghost" disabled={s.seatBusy} onClick={() => flow.pickZone(z.index)}>
                      {z.name}{z.surcharge > 0n ? `（+${z.surchargeMec} MEC）` : ''}
                    </button>
                  ))}
                </div>
              </>
            )
          ) : batchWait ? (
            <p className="mt-1 text-[.92rem]">這場依抽籤順位分批選位。你的順位是第 <strong>{s.rank || '—'}</strong> 位，
              <strong>{new Date(s.seatStartAt!).toLocaleString('zh-TW', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</strong> 開始可以選，輪到後不會過期。</p>
          ) : (
            <p className="mt-1 mb-4 text-[.9rem] text-muted">票已經在你名下，挑好座位後按「確認這個座位」。有加價的票區會另外收差額。</p>
          )}
          {seatMode !== 2 && !batchWait && (seatMap.zones ? (
            <>
              <SeatPicker zones={seatMap.zones} seatMap={ev.seatMap!} basePriceMec={addMec(info.price, bundle.addonMec)}
                value={s.seat} onChange={flow.setSeat} disabled={s.seatBusy} />
              <button type="button" className="btn mt-4" onClick={flow.pickSeat} disabled={!s.seat || s.seatBusy}>{s.seatBusy ? '選位中…' : '確認這個座位'}</button>
            </>
          ) : <p className="text-[.9rem] text-muted">{seatMap.error ? `座位圖讀取失敗：${seatMap.error}` : '座位圖讀取中…'}</p>)}
          <Result msg={s.msg.claim} />
        </section>
      )}

      {s.claimed && (
        <section className="card grid gap-8 p-6 md:grid-cols-[auto_minmax(0,1fr)]">
          <div className="flex justify-center">
            <NftTicket print state={ticketState} title={ev.title} image={ev.image} date={dateLabel(ev.date)} venue={`${ev.city} ${ev.venue}`}
              holder={s.meId} tokenId={s.tokenId} total={info.total} kind={s.blindBox ? '盲盒票' : '一般票'} bundle={bundle.name}
              checkedInAt={s.checkedInAt} voidText={s.returned ? 'RETURNED' : 'TRANSFERRED'} />
          </div>
          <div className="min-w-0">
            <dl className="grid grid-cols-2 gap-x-6 gap-y-4">
              <div><dt className="text-[.8rem] text-muted">票券編號</dt><dd className="font-bold">#{s.tokenId}</dd></div>
              <div><dt className="text-[.8rem] text-muted">票種</dt><dd className="font-bold">{s.blindBox ? '盲盒票' : '一般票'}</dd></div>
              <div><dt className="text-[.8rem] text-muted">座位</dt><dd className="font-bold">{s.mySeat ? seatLabel(seatMap.zones, s.mySeat) : ev.seatMap ? (s.blindBox ? '開演前配位' : '尚未選位') : '自由入場'}</dd></div>
              <div><dt className="text-[.8rem] text-muted">套票</dt><dd className="font-bold">{bundle.name}</dd></div>
              <div><dt className="text-[.8rem] text-muted">實付</dt><dd className="font-bold">{s.claimPriceMec ?? total} MEC</dd></div>
              <div><dt className="text-[.8rem] text-muted">演出</dt><dd className="font-bold">{dateLabel(ev.date)}</dd></div>
            </dl>
            {seated && s.claimed && !s.mySeat && owns && seatMap.zones && (
              <div className="mt-6">{seatMap.zones && (
            <div className="mb-6">
              <h4 className="mb-3 text-[1.02rem]">{s.claimed ? '重新選位' : '第一步：選座位'}</h4>
              <SeatPicker zones={seatMap.zones} seatMap={ev.seatMap!} basePriceMec={addMec(info.price, bundle.addonMec)}
                value={s.seat} onChange={flow.setSeat} disabled={s.depositChecking || s.seatBusy} />
              {s.claimed && <button type="button" className="btn mt-3" onClick={flow.pickSeat} disabled={!s.seat || s.seatBusy}>{s.seatBusy ? '選位中…' : '確認這個座位'}</button>}
            </div>
          )}
          {needsSeat && !seatMap.zones && <p className="mb-4 text-[.9rem] text-muted">{seatMap.error ? `座位圖讀取失敗：${seatMap.error}` : '座位圖讀取中…'}</p>}
          {seated && s.claimed && s.mySeat && <p className="mb-4 rounded-[var(--radius-ctl)] bg-blue-soft px-4 py-3 font-bold text-blue-text">你的座位：{seatLabel(seatMap.zones, s.mySeat)}</p>}
          {ev.seatMap && s.blindBox && s.winner && <p className="mb-4 text-[.9rem] text-muted">盲盒票不用選位，開演前由系統從剩餘座位隨機配位，結果可用公開亂數驗證。</p>}</div>
            )}
            {owns && !s.checkedIn && (
              <div className="mt-6 rounded-[var(--radius-ctl)] bg-sunk p-4 text-[.92rem]">
                <p className="font-bold">入場方式</p>
                <p className="mt-1 text-muted">打開 ME Pass 出示個人 QR 碼，現場人員掃描後以你的 ME ID 驗票。</p>
                {!live && <button type="button" className="btn btn-ghost btn-sm mt-3" onClick={flow.checkIn}>本機測試：入場</button>}
                <Result msg={s.msg.checkin} />
              </div>
            )}
            {owns && !s.checkedIn && (
              <details className="mt-6">
                <summary className="cursor-pointer text-[.9rem] font-bold text-muted">轉讓或退票</summary>
                <div className="mt-4"><section>
          <h3 className="mb-1 text-[1.05rem]">{s.buyMode ? '購買轉讓票' : '轉讓與退票'}</h3>
          <p className="mb-3 text-[.9rem] text-muted">{s.buyMode ? '輸入賣方提供的票券編號，以票面價買下。' : '以票面價轉讓一次，或退票按票面價退款。'}</p>
          <label className="field">{s.buyMode ? '票券編號' : '對方的 ME ID'}
            <input className="input" value={transferTo} onChange={(e) => setTransferTo(e.target.value)} placeholder={s.buyMode ? '#12' : ''} />
          </label>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className="btn" onClick={() => flow.transfer(transferTo)} disabled={s.buyMode ? !s.registered : !owns}>{s.buyMode ? '以票面價購買' : '轉讓（票面價，限一次）'}</button>
            <button type="button" className="btn btn-ghost" onClick={flow.returnTicket} disabled={!owns}>退回官方票池</button>
          </div>
          <Result msg={s.msg.transfer} />
        </section></div>
              </details>
            )}
          </div>
        </section>
      )}

      {(s.checkedIn || scopeStats.attendance > 0) && (
      <section aria-labelledby="wall-h" className="mt-12">
        <h3 id="wall-h" className="mb-1 text-[1.3rem]">收藏</h3>
        <p className="mt-3 text-muted">入場過的票會升級成收藏版；獎勵在同一範圍內累計。</p>
        <p className="mt-1 mb-4 text-[.9rem] text-muted">獎勵範圍：<span className="font-bold text-ink">{scopeLabel}</span></p>
        <ul className="mb-6 flex flex-wrap gap-2">
          <li><Stamp tone={scopeStats.attendance >= 1 ? 'solid' : 'muted'}>首次入場{scopeStats.attendance >= 1 ? ' +1%' : '（未解鎖）'}</Stamp></li>
          <li><Stamp tone={bonusPct > 0 ? 'solid' : 'muted'}>抽籤權重 +{bonusPct}%{bonusPct > 0 ? '' : '（未解鎖）'}</Stamp></li>
          <li><Stamp tone={scopeStats.attendance >= 2 ? 'solid' : 'muted'}>參加 {scopeStats.attendance} 場{scopeStats.attendance >= 2 ? '' : `（還差 ${2 - scopeStats.attendance} 場）`}</Stamp></li>
        </ul>
        <div className="hidden">
          {s.claimed ? <NftTicket state={ticketState} title={ev.title} image={ev.image} date={dateLabel(ev.date)} venue={`${ev.city} ${ev.venue}`} holder={s.meId}
            tokenId={s.tokenId} total={info.total} kind={s.blindBox ? '盲盒票' : '一般票'} bundle={bundle.name} checkedInAt={s.checkedInAt} voidText={s.returned ? 'RETURNED' : 'TRANSFERRED'} />
            : <div className="grid h-[16rem] w-full max-w-[20rem] place-items-center rounded-[var(--radius-ticket)] border border-dashed border-rule p-6 text-center text-[.9rem] text-muted">領票並入場後，收藏版票券會出現在這裡。</div>}
        </div>
      </section>
      )}
    </div>
  );

  return (
    <>
      <EventHero ev={ev} info={info} sale={sale} onBuy={toBuy} cta={cta} />
      <div className="mx-auto mt-6 w-[min(var(--container-page),100%-2.5rem)]">
        {ev.open ? (
          <>
            <div ref={tabsRef} className="mb-8 flex scroll-mt-[calc(var(--head)+3rem)] flex-wrap items-end justify-between gap-x-4 border-b border-rule">
              <Tabs id="event" label="這場活動" value={tab} onChange={setTab}
                items={[{ value: 'buy', label: '購票' }, { value: 'tickets', label: '我的票券' }, { value: 'verify', label: '抽籤結果' }]} />
              <div className="flex items-center gap-3 pb-2 text-[.88rem] text-muted">
                <span className="max-w-[20rem] truncate">{s.meId ? `已登入 ${s.meId}` : '尚未登入'}</span>
                <button type="button" className="btn btn-ghost btn-sm" onClick={flow.login}>{s.meId ? '切換 ME ID' : '以 ME ID 登入'}</button>
              </div>
            </div>
            <AnimatePresence mode="wait" initial={false}>
              <motion.div key={tab} initial={reduce ? false : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.2 }}>
                {tab === 'buy' ? buyPage : tab === 'tickets' ? <>{clearanceCard}{ticketsPage0}</> : <DrawResult info={info} s={s} onBuy={toBuy} onLogin={flow.login} />}
              </motion.div>
            </AnimatePresence>
          </>
        ) : buyPage}
      </div>
    </>
  );
}
