import '@fontsource/im-fell-double-pica/latin-400.css';
import '@fontsource/im-fell-double-pica/latin-400-italic.css';
import '@fontsource/im-fell-double-pica-sc/latin-400.css';
import '@fontsource/alegreya-sans/latin-400.css';
import '@fontsource/alegreya-sans/latin-500.css';
import '@fontsource/alegreya-sans/latin-700.css';
import '@/styles/globals.css';
import type { Metadata, Viewport } from 'next';
import { Navbar } from '@/components/Navbar';
import { ServerBanner } from '@/components/ServerBanner';
import { Backdrop } from '@/components/stage/Backdrop';

export const metadata: Metadata = {
  title: { default: 'Witches: trust no one after dark', template: '%s | Witches' },
  description: 'A free village mystery for 6 to 16 friends. Some of you are witches. Find them before the village is empty.',
};

export const viewport: Viewport = { themeColor: '#0b0e0e', viewportFit: 'cover' };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body>
        <Backdrop />
        <ServerBanner />
        <Navbar />
        <main id="content">{children}</main>
      </body>
    </html>
  );
}
