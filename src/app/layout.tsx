import type { Metadata, Viewport } from 'next';
import { connection } from 'next/server';
import type { ReactNode } from 'react';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'ThamoPay', template: '%s | ThamoPay' },
  description: 'A mobile wallet demo that gives you time to stop a scam. Demo money only.',
  icons: { icon: '/icon.svg' },
};
export const viewport: Viewport = {
  width: 'device-width', initialScale: 1, viewportFit: 'cover',
  themeColor: [{ media: '(prefers-color-scheme: light)', color: '#f4f5f2' }, { media: '(prefers-color-scheme: dark)', color: '#0c110f' }],
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  await connection(); // the script nonce in proxy.ts differs per request, so no page can be prebuilt
  return <html lang="en"><body className="min-h-dvh antialiased">{children}</body></html>;
}
