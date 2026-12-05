// White-label settings. A platform that deploys its own copy sets these at
// build time (NEXT_PUBLIC_*); everything brand-specific in the UI reads here.
export const BRAND = {
  name: process.env.NEXT_PUBLIC_BRAND_NAME ?? 'ME Ticket',
  operator: process.env.NEXT_PUBLIC_BRAND_OPERATOR ?? 'ME Ticket 營運團隊',
  supportEmail: process.env.NEXT_PUBLIC_SUPPORT_EMAIL ?? 'support@serelix.xyz',
  network: process.env.NEXT_PUBLIC_NETWORK_LABEL ?? 'ME Network 測試網',
  policyDate: '2026-12-06',
};
