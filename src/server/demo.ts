/** Public demo accounts. They only exist when the database was seeded with DEMO_MODE=1. */
export const DEMO_PIN = '48291';
export const DEMO_DEVICE = 'demo-device';
export const DEMO = {
  user: '01700000001',
  parent: '01700000002',
  agent: '01700000003',
  merchant: '01700000004',
  admin: '01700000005',
  scammer: '01700000009',
} as const;

export type DemoRole = Exclude<keyof typeof DEMO, 'scammer'>;
