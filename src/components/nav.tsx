'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Icon, type IconName } from './icons.tsx';

type Role = 'user' | 'agent' | 'merchant' | 'admin';
const LINKS: { href: string; label: string; icon: IconName; roles: Role[] }[] = [
  { href: '/home', label: 'Home', icon: 'home', roles: ['user', 'agent', 'merchant', 'admin'] },
  { href: '/send', label: 'Send', icon: 'send', roles: ['user'] },
  { href: '/activity', label: 'Activity', icon: 'list', roles: ['user', 'agent', 'merchant', 'admin'] },
  { href: '/safety', label: 'Safety', icon: 'shield', roles: ['user', 'agent', 'merchant', 'admin'] },
];

export function Nav({ role }: { role: Role }) {
  const path = usePathname();
  return (
    <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-10 border-t border-line bg-card/85 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl">
      <ul className="mx-auto flex max-w-md">
        {LINKS.filter((link) => link.roles.includes(role)).map((link) => {
          const active = path.startsWith(link.href);
          return (
            <li key={link.href} className="flex-1">
              <Link href={link.href} aria-current={active ? 'page' : undefined}
                className={`flex min-h-16 flex-col items-center justify-center gap-0.5 text-xs font-medium ${active ? 'text-brand' : 'text-dim'}`}>
                <Icon name={link.icon} />{link.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
