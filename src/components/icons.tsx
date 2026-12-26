const PATHS = {
  home: 'M4 11 12 4l8 7v9h-5v-6H9v6H4z',
  send: 'M5 12h14M13 6l6 6-6 6',
  list: 'M5 7h14M5 12h14M5 17h9',
  shield: 'M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6z',
  cash: 'M4 7h16v10H4zM12 10a2 2 0 100 4 2 2 0 000-4z',
  shop: 'M5 10v9h14v-9M4 10l2-5h12l2 5zM10 19v-5h4v5',
  bill: 'M7 3h10v18l-2.5-2L12 21l-2.5-2L7 21zM10 8h4M10 12h4',
  qr: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 18h2v2h-2zM18 14h2M14 18v2',
  lock: 'M6 11h12v9H6zM9 11V8a3 3 0 016 0v3',
  admin: 'M4 20V10M10 20V4M16 20v-7M21 20H3',
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, className = 'size-6' }: { name: IconName; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}
