// Typed view over src/events.js (kept as JS: scripts and tests share it).
import { EVENTS as RAW, dateLabel as rawDateLabel, dateParts as rawDateParts } from '@/events.js';
import type { EventItem } from './types';

export const EVENTS = RAW as EventItem[];
export const bySlug = (slug: string) => EVENTS.find((e) => e.slug === slug);
export const dateLabel = rawDateLabel as (iso: string) => string;
export const dateParts = rawDateParts as (iso: string) => { year: number; md: string; wd: string; time: string };
export const catLabel = (e: EventItem) => (e.category === 'campus' ? '校園' : '演唱會');
