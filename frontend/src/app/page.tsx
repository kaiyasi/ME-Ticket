import { Suspense } from 'react';
import { EVENTS } from '@/lib/events';
import { FeaturedDeck } from '@/components/home/featured-deck';
import { EventBrowser } from '@/components/home/event-browser';
import { MorphProvider } from '@/components/home/morph';
import { PageTransition } from '@/components/ui/page-transition';

export default function Home() {
  return (
    <PageTransition>
      <MorphProvider>
        <h1 className="sr-only">ME Ticket 活動</h1>
        <FeaturedDeck events={EVENTS.filter((e) => e.featured)} />
        <Suspense>
          <EventBrowser />
        </Suspense>
      </MorphProvider>
    </PageTransition>
  );
}
