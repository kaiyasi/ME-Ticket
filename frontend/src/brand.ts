// White-label settings. A platform that deploys its own copy sets these at
// build time (NEXT_PUBLIC_*); everything brand-specific in the UI reads here.
export const BRAND = {
  name: process.env.NEXT_PUBLIC_BRAND_NAME ?? 'ME Ticket',
  operator: process.env.NEXT_PUBLIC_BRAND_OPERATOR ?? 'ME Ticket 營運團隊',
  supportEmail: process.env.NEXT_PUBLIC_SUPPORT_EMAIL ?? 'support@serelix.xyz',
  network: process.env.NEXT_PUBLIC_NETWORK_LABEL ?? 'ME Network 測試網',
  /** Source repository shown in the footer (Apache-2.0 attribution). Empty to hide. */
  repo: process.env.NEXT_PUBLIC_BRAND_REPO ?? 'https://github.com/kaiyasi/ME-Ticket',
  policyDate: '2026-12-06',
  /** Wordmark: torn-off stub + the rest, "ME|Ticket" by default. */
  mark: (process.env.NEXT_PUBLIC_BRAND_MARK ?? 'ME|Ticket').split('|') as [string, string],
  /** Accent color (hex) replacing the pink; empty keeps the house palette. */
  accent: process.env.NEXT_PUBLIC_BRAND_ACCENT ?? '',
  tagline: process.env.NEXT_PUBLIC_BRAND_TAGLINE ?? '實名抽籤售票',
};

/** CSS that recolors the accent for a white-label build (light and dark). */
export const brandStyle = /^#[0-9a-f]{6}$/i.test(BRAND.accent)
  ? `:root,[data-theme]{--pink:${BRAND.accent};--pink-hover:color-mix(in oklab,${BRAND.accent} 82%,black);--pink-text:color-mix(in oklab,${BRAND.accent} 85%,black);--pink-soft:color-mix(in oklab,${BRAND.accent} 14%,white)}[data-theme=dark]{--pink-text:color-mix(in oklab,${BRAND.accent} 70%,white);--pink-soft:color-mix(in oklab,${BRAND.accent} 22%,#161a2b)}`
  : '';
