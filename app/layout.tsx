import type { Metadata } from 'next';
import { AppProviders } from '@/components/app-providers';
import { THEME_BOOTSTRAP_SCRIPT } from '@/lib/theme';
import '@fontsource-variable/cairo/wght.css';
import '@fontsource/ibm-plex-mono/latin-400.css';
import '@fontsource/ibm-plex-mono/latin-500.css';
import '@fontsource/ibm-plex-mono/latin-600.css';
import '@fontsource/ibm-plex-sans-arabic/400.css';
import '@fontsource/ibm-plex-sans-arabic/500.css';
import '@fontsource/ibm-plex-sans-arabic/600.css';
import '@fontsource/ibm-plex-sans-arabic/700.css';
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-500.css';
import '@fontsource/inter/latin-600.css';
import '@fontsource/inter/latin-700.css';
import './globals.css';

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
  icons: {
    icon: '/dyar-logo.png',
    apple: '/dyar-logo.png',
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ar" dir="rtl" suppressHydrationWarning>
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
