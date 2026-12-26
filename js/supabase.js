import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.121.0/+esm';

const LOCAL = { url: 'http://127.0.0.1:54321', key: 'sb_publishable_ACJWlzQHlZjBrEguHvfOxg_3BJgxAaH' };
const HOSTED = { url: 'https://kpgfevcwwmtfrmqjyoxc.supabase.co', key: 'sb_publishable_zqcfAoFEoJkUxE5l53-rvw_HI0frY7K' };

// Your computer uses the local database, the real website uses the hosted one
const { url, key } = ['localhost', '127.0.0.1'].includes(location.hostname) ? LOCAL : HOSTED;
export const supabase = createClient(url, key);