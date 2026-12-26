import Link from 'next/link';
import type { ReactNode } from 'react';

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <main className="mx-auto grid max-w-md gap-6 px-4 py-12">
      <Link href="/" className="text-lg font-bold text-brand">MyCash</Link>
      {children}
    </main>
  );
}
