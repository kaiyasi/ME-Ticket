'use client';
// Seat chart (tixCraft-style): stage on top, one block per zone, colour by
// zone, taken seats greyed out. Tap a seat to select it.
import { useMemo, useState } from 'react';
import type { Seat, Zone } from '@/lib/seats';
import { addMec } from '@/lib/money';
import { rowLabel, seatLabel } from '@/lib/seats';

const ZONE_COLORS = ['#e0115f', '#2f4bd6', '#d99a00', '#12784a', '#8a3ffc', '#0e8a99', '#c2410c', '#64748b'];

export function SeatPicker({ zones, seatMap, basePriceMec, value, onChange, disabled }:
  { zones: Zone[]; seatMap: string; basePriceMec: string; value: Seat | null; onChange: (s: Seat | null) => void; disabled?: boolean }) {
  const [focusZone, setFocusZone] = useState<number | 'all'>('all');
  const free = useMemo(() => zones.map((z) => z.taken.filter((t) => !t).length), [zones]);
  const total = (z: Zone) => addMec(basePriceMec, z.surcharge);
  const shown = focusZone === 'all' ? zones : zones.filter((z) => z.index === focusZone);

  return (
    <div className="grid gap-4">
      <div role="radiogroup" aria-label="票區" className="flex flex-wrap gap-2">
        <button type="button" onClick={() => setFocusZone('all')} aria-pressed={focusZone === 'all'}
          className={`cursor-pointer rounded-full border px-3 py-1.5 text-[.85rem] font-bold ${focusZone === 'all' ? 'border-ink bg-ink text-paper' : 'border-rule bg-stock hover:border-ink'}`}>全部票區</button>
        {zones.map((z) => (
          <button key={z.index} type="button" onClick={() => setFocusZone(z.index)} aria-pressed={focusZone === z.index}
            className={`flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 text-[.85rem] ${focusZone === z.index ? 'border-ink bg-sunk' : 'border-rule bg-stock hover:border-ink'}`}>
            <span className="size-2.5 rounded-full" style={{ background: ZONE_COLORS[z.index % ZONE_COLORS.length] }} aria-hidden="true" />
            <span className="font-bold">{z.name}</span>
            <span className="text-muted">{total(z)} MEC・剩 {free[z.index]}</span>
          </button>
        ))}
      </div>

      <div className="card overflow-x-auto p-4 sm:p-6">
        <div className="mx-auto mb-6 w-[min(28rem,80%)] rounded-b-[2rem] bg-ink py-2 text-center text-[.8rem] font-bold tracking-[.3em] text-paper">STAGE 舞台</div>
        <div className="grid justify-items-center gap-6">
          {shown.map((z) => {
            const color = ZONE_COLORS[z.index % ZONE_COLORS.length];
            return (
              <section key={z.index} aria-label={`${z.name} 區`} className="grid justify-items-center gap-2">
                <p className="text-[.85rem] font-bold" style={{ color }}>{z.name}・{total(z)} MEC</p>
                <div className="grid gap-1">
                  {Array.from({ length: z.rows }, (_, r) => (
                    <div key={r} className="flex items-center gap-1">
                      <span className="w-6 text-right text-[.7rem] text-muted">{rowLabel(r)}</span>
                      {Array.from({ length: z.cols }, (_, c) => {
                        const taken = z.taken[r * z.cols + c];
                        const sel = value?.zone === z.index && value.row === r && value.col === c;
                        return (
                          <button key={c} type="button" disabled={disabled || taken}
                            aria-label={`${z.name} ${rowLabel(r)} 排 ${c + 1} 號${taken ? '（已售出）' : ''}`} aria-pressed={sel}
                            onClick={() => onChange(sel ? null : { seatMap, zone: z.index, row: r, col: c })}
                            className={`size-6 shrink-0 rounded-t-[7px] rounded-b-[3px] border transition-transform duration-[var(--d-quick)] sm:size-7 text-[.62rem] leading-none text-ink ${
                              taken ? 'cursor-not-allowed border-transparent bg-sunk' : sel ? 'scale-110 cursor-pointer border-ink' : 'cursor-pointer hover:scale-110'}`}
                            style={taken ? undefined : sel ? { background: 'var(--ink)' } : { borderColor: color, background: `color-mix(in srgb, ${color} 22%, transparent)` }}>
                            {c + 1}
                          </button>
                        );
                      })}
                    </div>
                  ))}
                </div>
              </section>
            );
          })}
        </div>
        <ul className="mt-6 flex flex-wrap justify-center gap-4 text-[.78rem] text-muted">
          <li className="flex items-center gap-1.5"><span className="size-3.5 rounded-[3px] border border-pink bg-pink-soft" />可選</li>
          <li className="flex items-center gap-1.5"><span className="size-3.5 rounded-[3px] bg-ink" />已選</li>
          <li className="flex items-center gap-1.5"><span className="size-3.5 rounded-[3px] bg-sunk" />已售出</li>
        </ul>
      </div>

      <p className="text-[.95rem]" aria-live="polite">
        {value ? <>已選 <strong>{seatLabel(zones, value)}</strong>，票價 <strong className="wide">{total(zones[value.zone])}</strong> MEC</> : <span className="text-muted">請在座位圖上點選一個座位。</span>}
      </p>
    </div>
  );
}
