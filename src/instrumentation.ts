/** Settles due transfers every minute. Several servers may do this at once: row locks keep each transfer single. */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== 'nodejs' || !process.env.DATABASE_URL) return;
  const [{ settleDue }, { getDeps }] = await Promise.all([import('./core/transfers.ts'), import('./server/deps.ts')]);
  setInterval(() => {
    settleDue(getDeps()).catch((error: unknown) => console.error('settle job failed', error));
  }, 60_000).unref();
}
