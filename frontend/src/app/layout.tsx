import type { Metadata, Viewport } from 'next';
import { Archivo, Noto_Sans_TC } from 'next/font/google';
import { SiteHeader } from '@/components/layout/site-header';
import { SiteFooter } from '@/components/layout/site-footer';
import { SecretDialogHost } from '@/components/ui/secret-dialog';
import './globals.css';

const archivo = Archivo({ subsets: ['latin'], axes: ['wdth'], variable: '--font-archivo', display: 'swap' });
const noto = Noto_Sans_TC({ weight: 'variable', variable: '--font-noto', display: 'swap', preload: false });

export const metadata: Metadata = {
  title: { default: 'ME Ticket：實名抽籤售票', template: '%s｜ME Ticket' },
  description: '實名抽籤、票面價轉讓、入場後變成收藏的 NFT 票券。發行在 ME Network。',
};
export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#eceef2' },
    { media: '(prefers-color-scheme: dark)', color: '#0f1220' },
  ],
};

// Set the theme before first paint so dark mode never flashes light.
const themeScript = `try{var t=localStorage.getItem('me-ticket-theme')||(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light');document.documentElement.dataset.theme=t}catch(e){document.documentElement.dataset.theme='light'}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-Hant-TW" className={`${archivo.variable} ${noto.variable}`} suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: themeScript }} /></head>
      <body className="flex min-h-dvh flex-col">
        <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-[var(--radius-ctl)] focus:bg-stock focus:px-3 focus:py-2">跳到主要內容</a>
        <SiteHeader />
        <main id="main" className="flex-1">{children}</main>
        <SiteFooter />
        <SecretDialogHost />
      </body>
    </html>
  );
}
