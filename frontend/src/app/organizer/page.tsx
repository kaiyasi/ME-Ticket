import type { Metadata } from 'next';
import { OrganizerConsole } from '@/components/organizer/console';

export const metadata: Metadata = { title: '主辦方後台' };
export default function OrganizerPage() {
  return <OrganizerConsole />;
}
