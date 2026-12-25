import type { Metadata } from 'next';
import { Cairo, IBM_Plex_Mono, IBM_Plex_Sans_Arabic, Inter } from 'next/font/google';
import { AppProviders } from '@/components/app-providers';
import { THEME_BOOTSTRAP_SCRIPT } from '@/lib/theme';
import './globals.css';

const cairo = Cairo({
  subsets: ['arabic', 'latin'],
  weight: ['400', '600', '700'],
  variable: '--font-cairo',
  display: 'swap',
});

const ibmPlexMono = IBM_Plex_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-ibm-plex-mono',
  display: 'swap',
});

const ibmPlexArabic = IBM_Plex_Sans_Arabic({
  subsets: ['arabic', 'latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-ibm-plex-arabic',
  display: 'swap',
});

const inter = Inter({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-inter',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'DYAR — Construction & Finishing ERP | ديار لإدارة الإنشاءات والتشطيبات',
  description:
    'Bilingual Arabic/English enterprise ERP for construction and finishing management featuring Executive Dashboard, Sales & CRM, Quality Control (IR), HR & Engineers, and Mobile Field Site Operations.',
  openGraph: {
    title: 'DYAR — Construction & Finishing ERP',
    description:
      'Bilingual Arabic/English enterprise ERP for construction and finishing management featuring Executive Dashboard, Sales & CRM, Quality Control (IR), HR & Engineers, and Mobile Field Site Operations.',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'DYAR — Construction & Finishing ERP',
    description:
      'Bilingual Arabic/English enterprise ERP for construction and finishing management.',
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="ar"
      dir="rtl"
      suppressHydrationWarning
      className={`${cairo.variable} ${ibmPlexMono.variable} ${ibmPlexArabic.variable} ${inter.variable}`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOTSTRAP_SCRIPT }} />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined:opsz,wght,FILL,GRAD@24,400,0,0&display=swap"
        />
      </head>
      <body className="bg-background text-on-background font-body antialiased overflow-x-hidden" suppressHydrationWarning>
        <AppProviders>{children}</AppProviders>
      </body>
    </html>
  );
}
