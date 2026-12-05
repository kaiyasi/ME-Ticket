import type { Metadata } from 'next';
import { OrgPublicPage } from '@/components/org/org-public';

export const metadata: Metadata = { title: '主辦單位' };
export default function OrgPage() {
  return <OrgPublicPage />;
}
