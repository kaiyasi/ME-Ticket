'use client';
// Share the event and add it to a calendar (.ics, works with Apple/Google/Outlook).
import { BRAND } from '@/brand';
import { useState } from 'react';
import type { EventItem } from '@/lib/types';

function ics(ev: EventItem) {
  const start = new Date(ev.date);
  const end = new Date(start.getTime() + 3 * 3600e3);
  const z = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', `PRODID:-//${BRAND.name}//TW`, 'BEGIN:VEVENT',
    `UID:${ev.slug}@ticket.serelix.xyz`, `DTSTAMP:${z(new Date())}`, `DTSTART:${z(start)}`, `DTEND:${z(end)}`,
    `SUMMARY:${ev.title}`, `LOCATION:${ev.city} ${ev.venue}`, `URL:${location.origin}/events/${ev.slug}/`,
    'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
}

export function EventActions({ ev }: { ev: EventItem }) {
  const [msg, setMsg] = useState<string | null>(null);
  const flash = (t: string) => { setMsg(t); setTimeout(() => setMsg(null), 1800); };
  async function share() {
    const url = `${location.origin}/events/${ev.slug}/`;
    if (navigator.share) { try { await navigator.share({ title: ev.title, text: `${ev.title}｜${BRAND.name}`, url }); } catch { /* cancelled */ } return; }
    await navigator.clipboard?.writeText(url); flash('已複製活動連結');
  }
  function calendar() {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([ics(ev)], { type: 'text/calendar' }));
    a.download = `${ev.slug}.ics`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    flash('已下載行事曆檔案');
  }
  const cls = 'inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-white/25 bg-white/10 px-3.5 py-2 text-[.85rem] font-bold text-white backdrop-blur hover:bg-white/20';
  return (
    <div className="mt-4 flex flex-wrap items-center gap-2">
      <button type="button" className={cls} onClick={share}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="18" cy="5" r="3" /><circle cx="6" cy="12" r="3" /><circle cx="18" cy="19" r="3" /><path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4" /></svg>分享
      </button>
      <button type="button" className={cls} onClick={calendar}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M16 3v4M8 3v4M3 10h18" /></svg>加入行事曆
      </button>
      <span aria-live="polite" className="text-[.82rem] text-white/80">{msg}</span>
    </div>
  );
}
