'use client';
// The key visual morphs from the ticket that was clicked into the event
// page. Two tickets on the home page can show the same event (the featured
// stack and the grid), so only the one that was clicked carries the name.
import { createContext, useContext, useState, ViewTransition } from 'react';

type Src = { slug: string; from: 'deck' | 'grid' } | null;
const Ctx = createContext<{ src: Src; claim: (s: Src) => void }>({ src: null, claim: () => {} });
export function MorphProvider({ children }: { children: React.ReactNode }) {
  const [src, claim] = useState<Src>(null);
  return <Ctx.Provider value={{ src, claim }}>{children}</Ctx.Provider>;
}
export const useMorph = () => useContext(Ctx);

export function KeyVisual({ slug, from, className, style, children }: { slug: string; from: 'deck' | 'grid'; className?: string; style?: React.CSSProperties; children?: React.ReactNode }) {
  const { src } = useMorph();
  const mine = from === 'grid' ? !(src?.slug === slug && src.from === 'deck') : src?.slug === slug && src.from === 'deck';
  return (
    <ViewTransition name={mine ? `kv-${slug}` : undefined} share="kv" default="none">
      <div className={className} style={style}>{children}</div>
    </ViewTransition>
  );
}
