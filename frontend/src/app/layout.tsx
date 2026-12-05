import type { Metadata, Viewport } from 'next';
import { Archivo, Cormorant_Garamond, Noto_Sans_TC } from 'next/font/google';
import { Chrome } from '@/components/layout/chrome';
import { SecretDialogHost } from '@/components/ui/secret-dialog';
import { BRAND, brandStyle } from '@/brand';
import './globals.css';

const archivo = Archivo({ subsets: ['latin'], axes: ['wdth'], variable: '--font-archivo', display: 'swap' });
const cormorant = Cormorant_Garamond({ subsets: ['latin'], weight: ['500', '600', '700'], variable: '--font-cormorant', display: 'swap' });
const noto = Noto_Sans_TC({ weight: 'variable', variable: '--font-noto', display: 'swap', preload: false });

export const metadata: Metadata = {
  title: { default: `${BRAND.name}：${BRAND.tagline}`, template: `%s｜${BRAND.name}` },
  description: '實名抽籤、票面價轉讓、入場後變成收藏的 NFT 票券。發行在 ME Network。',
};
export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#ffffff' },
    { media: '(prefers-color-scheme: dark)', color: '#161a2b' },
  ],
};

// Set the theme before first paint so dark mode never flashes light.
const themeScript = `try{var t=localStorage.getItem('me-ticket-theme')||(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light');document.documentElement.dataset.theme=t}catch(e){document.documentElement.dataset.theme='light'}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-Hant-TW" className={`${archivo.variable} ${cormorant.variable} ${noto.variable}`} suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: themeScript }} />{brandStyle && <style dangerouslySetInnerHTML={{ __html: brandStyle }} />}</head>
      <body className="flex min-h-dvh flex-col">
        <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-[var(--radius-ctl)] focus:bg-stock focus:px-3 focus:py-2">跳到主要內容</a>
        <Chrome><main id="main" className="flex-1">{children}</main></Chrome>
        <SecretDialogHost />
      </body>
    </html>
  );
}
