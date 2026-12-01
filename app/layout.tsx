import type { Metadata, Viewport } from 'next';
import { JetBrains_Mono, Public_Sans, Source_Serif_4 } from 'next/font/google';
import './globals.css';
import Shell from '@/components/Shell';

// next/font downloads these OFL fonts at build time and serves them from the app; no CDN at runtime.
const publicSans = Public_Sans({ subsets: ['latin'], weight: ['400', '500', '600', '700'], variable: '--font-public', display: 'swap' });
const serif = Source_Serif_4({ subsets: ['latin'], weight: ['600'], variable: '--font-serif4', display: 'swap' });
const mono = JetBrains_Mono({ subsets: ['latin'], weight: ['400', '500'], variable: '--font-jet', display: 'swap' });

export const metadata: Metadata = {
  title: 'Exam-Ready Data Governance (Snowflake example)',
  description: 'Show an examiner where sensitive data lives, who can see it, where every reported number came from, and that quality checks ran on it. Synthetic data.',
};
export const viewport: Viewport = { themeColor: '#22303D' };

// Sets the saved theme before first paint so the page doesn't flash.
const THEME = `try{var t=localStorage.getItem('egov-theme');if(t==='dark'||(!t&&matchMedia('(prefers-color-scheme: dark)').matches))document.documentElement.dataset.theme='dark'}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${publicSans.variable} ${serif.variable} ${mono.variable}`} suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: THEME }} /></head>
      <body><Shell>{children}</Shell></body>
    </html>
  );
}
