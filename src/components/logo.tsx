/** A raised hand as in "thamo", which means stop, drawn as four bars above a palm. */
export const Logo = () => (
  <span className="inline-flex items-center gap-2 text-lg font-bold tracking-tight">
    <svg viewBox="0 0 32 32" className="size-8" aria-hidden="true">
      <rect width="32" height="32" rx="9" fill="var(--brand)" />
      <path d="M10 17V11M14 16V8M18 16V8M22 17V11M10 16c0 5 2 8 6 8s6-3 6-8" fill="none" stroke="var(--on-brand)" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
    ThamoPay
  </span>
);
