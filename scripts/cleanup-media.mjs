import { Store } from '../server/store.ts';

if (process.env.NODE_ENV === 'test') {
  const { assertTestDatabase } = await import('../server/testing/cloudRun.ts');
  await assertTestDatabase();
}
const store = new Store();
try {
  const { data, error } = await store.supabase.from('media').select('id')
    .or(`status.eq.abandoned,and(status.eq.pending,expires_at.lt.${new Date().toISOString()})`).limit(100);
  if (error) throw error;
  console.log(`Found ${data.length} expired/abandoned uploads (maximum 100 per run).`);
  if (process.argv.includes('--apply')) {
    for (const row of data) await store.abandonMedia(row.id, true);
    console.log('Cleanup completed through the Storage API.');
  } else console.log('Dry run only; use --apply to remove these uploads.');
} finally { await store.close(); }
