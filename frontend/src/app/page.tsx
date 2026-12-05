import { BRAND } from '@/brand';
import { EVENTS } from '@/lib/events';
import { HeroCarousel } from '@/components/home/hero-carousel';
import { TrustStrip } from '@/components/home/trust-strip';
import { EventBrowser } from '@/components/home/event-browser';
import { MorphProvider } from '@/components/home/morph';
import { PageTransition } from '@/components/ui/page-transition';

export default function Home() {
  return (
    <PageTransition>
      <MorphProvider>
        <h1 className="sr-only">{BRAND.name} 活動</h1>
        <HeroCarousel events={EVENTS.filter((e) => e.featured)} />
        <EventBrowser />
        <TrustStrip />
      </MorphProvider>
    </PageTransition>
  );
}
