import type { Metadata } from 'next';
import { OrganizerPortal } from '@/components/organizer/portal';

export const metadata: Metadata = { title: '主辦方後台' };
export default function OrganizerPage() {
  return <OrganizerPortal />;
}
