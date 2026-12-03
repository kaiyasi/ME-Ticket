import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { EVENTS, bySlug } from '@/lib/events';
import { EventView } from '@/components/event/event-view';
import { PageTransition } from '@/components/ui/page-transition';

export const dynamicParams = false;
export function generateStaticParams() {
  return EVENTS.map((e) => ({ slug: e.slug }));
}
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const ev = bySlug((await params).slug);
  return { title: ev?.title ?? '活動' };
}

export default async function EventPage({ params }: { params: Promise<{ slug: string }> }) {
  const ev = bySlug((await params).slug);
  if (!ev) notFound();
  return (
    <PageTransition>
      <EventView ev={ev} />
    </PageTransition>
  );
}
