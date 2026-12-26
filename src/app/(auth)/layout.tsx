import Link from 'next/link';
import { Logo } from '../../components/logo.tsx';
import type { ReactNode } from 'react';

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <main className="mx-auto grid max-w-md gap-6 px-4 py-12">
      <Link href="/" ><Logo /></Link>
      {children}
    </main>
  );
}
