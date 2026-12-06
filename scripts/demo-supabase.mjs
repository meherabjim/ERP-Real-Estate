/**
 * Sets up the demo on a Supabase TEST project. Never use it on a project with real people.
 *
 *   1. npm run demo:users    creates the six placeholder logins (password "changeme")
 *   2. Run supabase/demo/seed_demo.sql in the Supabase SQL editor
 *   3. npm run demo:files    uploads a small sample image for each sample file
 *
 * Set these in the terminal. Never save them in a file that could be committed:
 *   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, and ALLOW_DEMO_SEED=yes
 */
import { createClient } from '@supabase/supabase-js';

const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, ALLOW_DEMO_SEED } = process.env;
if (ALLOW_DEMO_SEED !== 'yes' || !SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  console.error('Stopped. Set SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY and ALLOW_DEMO_SEED=yes. Use a TEST project only.');
  process.exit(1);
}

const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const ACCOUNTS = ['admin', 'staff', 'landowner', 'investor', 'contractor', 'tenant'];
const DOMAIN = 'demo.local';
const IMAGE = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

async function createUsers() {
  const { data, error } = await admin.auth.admin.listUsers({ page: 1, perPage: 50 });
  if (error) throw error;
  const others = data.users.filter((u) => !u.email?.endsWith(`@${DOMAIN}`));
  if (others.length) throw new Error('This project already has other users, so no demo logins were created.');
  for (const name of ACCOUNTS) {
    const email = `${name}@${DOMAIN}`;
    if (data.users.some((u) => u.email === email)) {
      console.log(`Already exists: ${email}`);
      continue;
    }
    // PLACEHOLDER password. Demo only.
    const result = await admin.auth.admin.createUser({ email, password: 'changeme', email_confirm: true });
    if (result.error) throw result.error;
    console.log(`Created: ${email}`);
  }
}

async function uploadFiles() {
  const { data, error } = await admin.from('files').select('path').like('name', '%(নমুনা).png');
  if (error) throw error;
  for (const { path } of data) {
    const result = await admin.storage.from('documents').upload(path, IMAGE, { contentType: 'image/png' });
    if (result.error && result.error.message !== 'The resource already exists') throw result.error;
  }
  console.log(`Sample files ready: ${data.length}`);
}

const commands = { users: createUsers, files: uploadFiles };
const command = commands[process.argv[2]];
if (!command) {
  console.error('Use "users" or "files".');
  process.exit(1);
}
await command();
