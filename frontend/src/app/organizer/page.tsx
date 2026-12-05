import type { Metadata } from 'next';
import { OrganizerPortal } from '@/components/organizer/portal';

export const metadata: Metadata = { title: '主辦後台' };
export default function OrganizerPage() {
  return <OrganizerPortal />;
}
