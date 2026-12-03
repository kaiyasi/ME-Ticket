import { ViewTransition } from 'react';

// Route-level transition. Links tag direction with transitionTypes:
// nav-forward slides left, nav-back slides right, anything else rises in.
export function PageTransition({ children }: { children: React.ReactNode }) {
  return (
    <ViewTransition
      enter={{ 'nav-forward': 'nav-forward', 'nav-back': 'nav-back', default: 'page' }}
      exit={{ 'nav-forward': 'nav-forward', 'nav-back': 'nav-back', default: 'page' }}
      default="none"
    >
      <div>{children}</div>
    </ViewTransition>
  );
}
