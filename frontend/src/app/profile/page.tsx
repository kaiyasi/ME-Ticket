import type { Metadata } from 'next';
import { ProfileView } from '@/components/profile/profile-view';
import { PageTransition } from '@/components/ui/page-transition';

export const metadata: Metadata = { title: '個人資料' };
export default function ProfilePage() {
  return <PageTransition><ProfileView /></PageTransition>;
}
