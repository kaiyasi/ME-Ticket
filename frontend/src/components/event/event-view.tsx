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
import { QrPass } from './qr-pass';
import { VerifyPanel } from './verify-panel';
import { SeatPicker } from './seat-picker';
import { seatLabel, useSeatMap } from '@/lib/seats';
import { saleState, useEventInfo, useNow } from './use-event-info';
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
  const needsSeat = seated && live && s.winner && (!s.claimed ? true : !s.mySeat && !s.returned && !s.transferred);
  const reduce = useReducedMotion();
  const tabsRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (/#(tickets|verify)$/.test(location.hash)) setTab(location.hash.slice(1) as Tab); }, []);

  const toBuy = () => { setTab('buy'); requestAnimationFrame(() => document.getElementById('ev-register')?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' })); };
  const toTickets = () => { setTab('tickets'); requestAnimationFrame(() => tabsRef.current?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' })); };

  const ticketState: NftState = s.returned || s.transferred ? 'void' : s.checkedIn ? 'collectible' : s.blindBox ? 'blind' : 'pass';
  const bundle = bundleById(s.bundle);
  const total = bundleTotalMec(s.bundle, s.blindBox);
  const facePrice = s.blindBox ? CONFIG.blindBoxPriceMec : CONFIG.ticketPriceMec;
  const owns = s.claimed && !s.returned && !s.transferred;
  const claimLeft = s.claimDeadlineMs && now ? s.claimDeadlineMs - now * 1000 : null;
  const elapsedH = claimLeft != null ? CONFIG.claimWindowHours - claimLeft / 3600e3 : 0;

  const stepper = (
    <ol aria-label="購票進度" className="relative mb-8 grid grid-cols-5">
      <span className="absolute top-4 right-[10%] left-[10%] h-[3px] bg-[repeating-linear-gradient(90deg,var(--rule)_0_8px,transparent_8px_14px)]" aria-hidden="true" />
      <motion.span className="absolute top-4 left-[10%] h-[3px] w-[80%] origin-left bg-blue" aria-hidden="true"
        initial={false} animate={{ scaleX: steps.progress }} transition={{ type: 'spring', stiffness: 120, damping: 22 }} />
      {['登入', '登記', '開獎', ev.seatMap ? '選位付款' : '領票', '入場'].map((name, i) => {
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

        <Section id="ev-tiers" title="票種">
          <div className="grid gap-4 sm:grid-cols-2">
            {[
              { name: '一般票', price: info.price, qty: `共 ${info.general} 張`, note: '座位在領票時確定。', img: '/images/edition-general-v1.webp' },
              { name: '盲盒票', price: info.blindPrice, qty: `共 ${info.blind} 張，座位開演前揭曉`, note: '座位在一般票售完後才揭曉。', img: '/images/edition-blind-v1.webp', blind: true },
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
                  <td className="wide py-3 text-right text-[.9rem]">{(Number(info.price) + Number(b.addonMec)).toString()} MEC</td>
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
                          <span className="text-[.85rem] font-bold text-pink-text">+{b.addonMec} MEC，共 {b.totalMec} MEC</span>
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

              <StepCard n={3} title="開獎" status={steps.status(3)} summary={steps.summaries[3]} lockNote="先完成上一步：登記。">
                <dl className="tfield grid gap-3 sm:grid-cols-2">
                  <div><dt>已登記</dt><dd>{info.registrants != null ? `${info.registrants.toLocaleString()} 人${info.demo ? '（示範）' : ''}` : '—'}</dd></div>
                  <div><dt>公開種子</dt><dd><code>{CONFIG.publishedSeed}</code></dd></div>
                </dl>
                {s.drawing !== null && s.drawing > 0 && <DrawReel left={s.drawing} />}
                <div className="mt-4 flex flex-wrap gap-2">
                  <button type="button" className="btn" onClick={flow.draw} disabled={s.drawing !== null}>查看開獎</button>
                  <button type="button" className="btn btn-ghost" onClick={flow.recompute}>查看抽籤亂數</button>
                </div>
                <Result msg={s.msg.draw} />
                <Result msg={s.msg.recompute} />
              </StepCard>

              {s.drawn && (
                <motion.div initial={reduce ? false : { opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="card flex flex-wrap items-center gap-5 p-5">
                  {s.winner
                    ? <><Stamp tone="ok" size="lg" slam>抽中</Stamp><p className="flex-1">請在 24 小時內到「我的票券」領票。</p><button type="button" className="btn" onClick={toTickets}>去領票</button></>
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

        <Section id="ev-notice" title="購票須知">
          <ol className="grid gap-2">
            {['實名制，一個 ME ID 限購一筆。', '中籤後 24 小時內付款，逾期由候補遞補。', '只能以票面價轉讓一次；可退票，按票面價退款。', '入場出示 ME Pass，沒有紙本或 QR code 票券。'].map((t, i) => (
              <li key={t} className="grid grid-cols-[2rem_1fr] items-baseline"><span className="wide text-pink-text">{i + 1}</span>{t}</li>
            ))}
          </ol>
        </Section>
      </div>
      <BuyBox ev={ev} info={info} sale={sale} now={now} onBuy={toBuy} onTickets={toTickets} />
    </div>
  );

  const ticketsPage = (
    <div>
      {stepper}
      <div className="grid gap-3">
        <StepCard n={4} title={ev.seatMap ? '選位與付款' : '領票'} status={steps.status(4)} summary={steps.summaries[4]}
          lockNote={s.drawn && !s.winner ? `候補中：第 ${s.waitlistPosition} 位，遞補後才能領票。` : '先完成上一步：開獎並抽中。'}>
          {needsSeat && seatMap.zones && (
            <div className="mb-6">
              <h4 className="mb-3 text-[1.02rem]">{s.claimed ? '重新選位' : '第一步：選座位'}</h4>
              <SeatPicker zones={seatMap.zones} seatMap={ev.seatMap!} basePriceMec={String(Number(info.price) + Number(bundle.addonMec))}
                value={s.seat} onChange={flow.setSeat} disabled={s.depositChecking || s.seatBusy} />
              {s.claimed && <button type="button" className="btn mt-3" onClick={flow.pickSeat} disabled={!s.seat || s.seatBusy}>{s.seatBusy ? '選位中…' : '確認這個座位'}</button>}
            </div>
          )}
          {needsSeat && !seatMap.zones && <p className="mb-4 text-[.9rem] text-muted">{seatMap.error ? `座位圖讀取失敗：${seatMap.error}` : '座位圖讀取中…'}</p>}
          {seated && s.claimed && s.mySeat && <p className="mb-4 rounded-[var(--radius-ctl)] bg-blue-soft px-4 py-3 font-bold text-blue-text">你的座位：{seatLabel(seatMap.zones, s.mySeat)}</p>}
          {ev.seatMap && s.blindBox && s.winner && <p className="mb-4 text-[.9rem] text-muted">盲盒票不用選位，開演前由系統從剩餘座位隨機配位，結果可用公開亂數驗證。</p>}
          <div className="grid gap-6 md:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
            <div className="flex justify-center">
              {s.claimed
                ? <NftTicket print state={ticketState} title={ev.title} image={ev.image} date={dateLabel(ev.date)} venue={`${ev.city} ${ev.venue}`}
                    holder={s.meId} tokenId={s.tokenId} total={info.total} kind={s.blindBox ? '盲盒票' : '一般票'} bundle={bundle.name}
                    checkedInAt={s.checkedInAt} voidText={s.returned ? 'RETURNED' : 'TRANSFERRED'} />
                : <div className="grid h-[19rem] w-full max-w-[20rem] place-items-center rounded-[var(--radius-ticket)] border border-dashed border-rule p-6 text-center text-[.9rem] text-muted">領票後，票券會從這裡印出來。</div>}
            </div>
            <div>
              <p>{s.winner ? `已抽中，請在 24 小時內領票。` : '抽中後，這裡會出現領票按鈕。'}</p>
              <p className="mt-1 text-[.9rem] text-muted">套票 {bundle.name}，領票共 {total} MEC（票價 {facePrice} + 加價 {bundle.addonMec}）。退票或活動取消時全額退回。</p>
              <dl className="tfield mt-4 grid grid-cols-3 gap-3">
                <div><dt>領票期限</dt><dd>{claimLeft == null ? '24 小時' : claimLeft <= 0 ? '已逾期' : `${Math.floor(claimLeft / 3600e3)} 時 ${Math.floor((claimLeft % 3600e3) / 60e3)} 分`}</dd></div>
                <div><dt>剩 12 小時提醒</dt><dd>{elapsedH >= 12 ? '已推播' : '尚未發送'}</dd></div>
                <div><dt>剩 1 小時提醒</dt><dd>{elapsedH >= 23 ? '已推播' : '尚未發送'}</dd></div>
              </dl>
              {live ? (
                s.winner && !s.claimed ? (
                  s.deposit ? (
                    <div className="mt-4 rounded-[var(--radius-ctl)] border border-dashed border-rule p-4">
                      <p className="text-[.8rem] font-bold text-muted">付款地址（ME 測試網）</p>
                      <div className="mt-1 flex items-start gap-2">
                        <code className="flex-1 break-all font-mono text-[.85rem]">{s.deposit.address}</code>
                        <button type="button" className="btn btn-quiet btn-sm shrink-0" onClick={() => {
                          void navigator.clipboard?.writeText(s.deposit!.address);
                          setCopied(true);
                          setTimeout(() => setCopied(false), 1500);
                        }}>{copied ? '已複製' : '複製'}</button>
                      </div>
                      <p className="mt-1 break-all text-[.8rem] text-muted">ME 地址：<code>{s.deposit.me1}</code></p>
                      <p className="mt-3 text-[.9rem]">應付 <span className="wide text-[1.15rem]">{s.deposit.priceMec}</span> MEC</p>
                      <p className="mt-1 text-[.82rem] text-muted">轉帳後約 15–30 秒（1 個區塊）再按檢查，不用轉完馬上按。</p>
                      <button type="button" className="btn mt-3" onClick={flow.claim} disabled={s.depositChecking || (claimLeft != null && claimLeft <= 0)}>{s.depositChecking ? '檢查中…' : '檢查是否收到'}</button>
                      <Result msg={s.msg.claim} />
                    </div>
                  ) : (
                    <p className="mt-4 text-[.85rem] text-muted">{seated && !s.seat ? '選好座位後，這裡會顯示付款地址與金額。' : '正在取得付款地址…'}</p>
                  )
                ) : null
              ) : (
                <>
                  <button type="button" className="btn btn-lg mt-5" onClick={flow.claim} disabled={!(s.drawn && s.winner && !s.claimed) || (claimLeft != null && claimLeft <= 0)}>一鍵領票（{total} MEC）</button>
                  <Result msg={s.msg.claim} />
                </>
              )}
            </div>
          </div>
        </StepCard>

        <StepCard n={5} title="入場" status={steps.status(5)} summary={steps.summaries[5]} lockNote="先完成上一步：領票。">
          <div className="grid items-start gap-6 sm:grid-cols-[auto_1fr]">
            <QrPass holder={s.meId} />
            <div>
              <p>入場時打開 ME Pass，讓工作人員掃描即可。入場後票券會升級成收藏版，下一場抽籤權重 +1%。</p>
              <button type="button" className="btn mt-4" onClick={flow.checkIn} disabled={!owns || s.checkedIn}>模擬入場</button>
              <Result msg={s.msg.checkin} />
            </div>
          </div>
        </StepCard>
      </div>

      <div className="mt-10 grid gap-8 md:grid-cols-2">
        <section aria-labelledby="xfer-h">
          <h3 id="xfer-h" className="mb-1 text-[1.15rem]">{s.buyMode ? '購買轉讓票' : '轉讓與退票'}</h3>
          <p className="mb-3 text-[.9rem] text-muted">{s.buyMode ? '輸入賣方提供的票券編號，以票面價買下。' : '以票面價轉讓一次，或退票按票面價退款。'}</p>
          <label className="field">{s.buyMode ? '票券編號' : '對方的 ME ID'}
            <input className="input" value={transferTo} onChange={(e) => setTransferTo(e.target.value)} placeholder={s.buyMode ? '#12' : ''} />
          </label>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className="btn" onClick={() => flow.transfer(transferTo)} disabled={s.buyMode ? !s.registered : !owns}>{s.buyMode ? '以票面價購買' : '轉讓（票面價，限一次）'}</button>
            <button type="button" className="btn btn-ghost" onClick={flow.returnTicket} disabled={!owns}>退回官方票池</button>
          </div>
          <Result msg={s.msg.transfer} />
        </section>
        <section aria-labelledby="cancel-h">
          <h3 id="cancel-h" className="mb-1 text-[1.15rem]">活動取消</h3>
          <p className="mb-3 text-[.9rem] text-muted">{s.cancelled ? '活動已取消，已領的票會自動以 MEC 按票面價退款。' : '活動正常進行中。主辦方取消時，已領的票自動退款。'}</p>
          {!flow.live.current && <button type="button" className="btn btn-ghost" onClick={flow.cancelSim} disabled={s.cancelled}>模擬取消（本地示範）</button>}
          <Result msg={s.msg.cancel} />
        </section>
      </div>

      <section aria-labelledby="wall-h" className="mt-12">
        <h3 id="wall-h" className="mb-1 text-[1.3rem]">收藏</h3>
        <p className="mt-3 text-muted">入場過的票會升級成收藏版；獎勵在同一範圍內累計。</p>
        <p className="mt-1 mb-4 text-[.9rem] text-muted">獎勵範圍：<span className="font-bold text-ink">{scopeLabel}</span></p>
        <ul className="mb-6 flex flex-wrap gap-2">
          <li><Stamp tone={scopeStats.attendance >= 1 ? 'solid' : 'muted'}>首次入場{scopeStats.attendance >= 1 ? ' +1%' : '（未解鎖）'}</Stamp></li>
          <li><Stamp tone={bonusPct > 0 ? 'solid' : 'muted'}>抽籤權重 +{bonusPct}%{bonusPct > 0 ? '' : '（未解鎖）'}</Stamp></li>
          <li><Stamp tone={scopeStats.attendance >= 2 ? 'solid' : 'muted'}>參加 {scopeStats.attendance} 場{scopeStats.attendance >= 2 ? '' : `（還差 ${2 - scopeStats.attendance} 場）`}</Stamp></li>
        </ul>
        <div className="grid grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] justify-items-center gap-6">
          {s.claimed ? <NftTicket state={ticketState} title={ev.title} image={ev.image} date={dateLabel(ev.date)} venue={`${ev.city} ${ev.venue}`} holder={s.meId}
            tokenId={s.tokenId} total={info.total} kind={s.blindBox ? '盲盒票' : '一般票'} bundle={bundle.name} checkedInAt={s.checkedInAt} voidText={s.returned ? 'RETURNED' : 'TRANSFERRED'} />
            : <div className="grid h-[16rem] w-full max-w-[20rem] place-items-center rounded-[var(--radius-ticket)] border border-dashed border-rule p-6 text-center text-[.9rem] text-muted">領票並入場後，收藏版票券會出現在這裡。</div>}
        </div>
      </section>
    </div>
  );

  return (
    <>
      <EventHero ev={ev} info={info} sale={sale} onBuy={toBuy} />
      <div className="mx-auto mt-6 w-[min(var(--container-page),100%-2.5rem)]">
        {ev.open ? (
          <>
            <div ref={tabsRef} className="mb-8 flex scroll-mt-[calc(var(--head)+3rem)] flex-wrap items-end justify-between gap-x-4 border-b border-rule">
              <Tabs id="event" label="這場活動" value={tab} onChange={setTab}
                items={[{ value: 'buy', label: '購票' }, { value: 'tickets', label: '我的票券' }, { value: 'verify', label: '驗證抽籤' }]} />
              <div className="flex items-center gap-3 pb-2 text-[.88rem] text-muted">
                <span className="max-w-[20rem] truncate">{s.meId ? `已登入 ${s.meId}` : '尚未登入'}</span>
                <button type="button" className="btn btn-ghost btn-sm" onClick={flow.login}>{s.meId ? '切換 ME ID' : '以 ME ID 登入'}</button>
              </div>
            </div>
            <AnimatePresence mode="wait" initial={false}>
              <motion.div key={tab} initial={reduce ? false : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.2 }}>
                {tab === 'buy' ? buyPage : tab === 'tickets' ? ticketsPage : <VerifyPanel prefill={s.verifyPrefill} />}
              </motion.div>
            </AnimatePresence>
          </>
        ) : buyPage}
      </div>
    </>
  );
}
