// Typed view over src/events.js (kept as JS: scripts and tests share it).
import { EVENTS as RAW, dateLabel as rawDateLabel, dateParts as rawDateParts } from '@/events.js';
import type { EventItem } from './types';

export const EVENTS = RAW as EventItem[];
export const bySlug = (slug: string) => EVENTS.find((e) => e.slug === slug);
export const dateLabel = rawDateLabel as (iso: string) => string;
export const dateParts = rawDateParts as (iso: string) => { year: number; md: string; wd: string; time: string };
export const catLabel = (e: EventItem) => (e.category === 'campus' ? '校園' : '演唱會');
// Listing thumbnails are shown at a few hundred px, so they use the 800px
// variants instead of the 1600px key visuals (the event page keeps the full one).
export const cardImage = (image: string) => image.replace('.webp', '-card.webp');
