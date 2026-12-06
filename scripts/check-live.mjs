/**
 * Stops a live build if its settings are missing, unsafe or still set to the demo.
 * `npm run build:live` runs this before building.
 *
 * It reads the same files as Vite: .env, .env.local, .env.production and .env.production.local.
 * Values set by Vercel or Netlify take priority.
 */
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadEnv } from 'vite';

/** Reads the role stored inside an older (JWT) Supabase key. */
function jwtRole(key) {
  try {
    return JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString('utf8')).role;
  } catch {
    return undefined;
  }
}

/** Returns a list of problems. An empty list means the settings are fine. */
export function liveProblems(env) {
  const problems = [];
  const { VITE_DEMO_MODE: demo, VITE_SUPABASE_URL: url = '', VITE_SUPABASE_ANON_KEY: key = '', VITE_PHONE_LOGIN_DOMAIN: domain = '' } = env;
  if (env.VITE_SERVER_MODE === 'true') problems.push('VITE_SERVER_MODE must not be true when Supabase is used.');
  if (demo === 'true') problems.push('VITE_DEMO_MODE must not be true on the live site.');
  if (!/^https:\/\/[a-z0-9.-]+$/i.test(url.replace(/\/$/, '')) || /YOUR-PROJECT/i.test(url)) {
    problems.push('VITE_SUPABASE_URL must be the https address of your Supabase project.');
  }
  if (key.startsWith('sb_secret_') || jwtRole(key) === 'service_role') {
    problems.push('VITE_SUPABASE_ANON_KEY is a SECRET key. Every visitor could read it and get past all access rules. '
      + 'Use the anon or publishable key. If the secret key was ever published, replace it in Supabase now.');
  } else if (!key.startsWith('sb_publishable_') && jwtRole(key) !== 'anon') {
    problems.push('VITE_SUPABASE_ANON_KEY must be the anon or publishable key from Supabase.');
  }
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(domain) || /your-company|example\.|\.local$/i.test(domain)) {
    problems.push('VITE_PHONE_LOGIN_DOMAIN must be a domain or subdomain you own.');
  }
  // Anything that starts with VITE_ is public, so a secret must never be stored there.
  for (const name of Object.keys(env)) {
    if (name.startsWith('VITE_') && /SERVICE_ROLE|SECRET|PASSWORD|PRIVATE/i.test(name)) problems.push(`${name} would be public. Remove it.`);
  }
  return problems;
}

if (process.argv[1] && existsSync(process.argv[1]) && fileURLToPath(import.meta.url) === process.argv[1]) {
  const problems = liveProblems(loadEnv('production', process.cwd(), 'VITE_'));
  if (problems.length) {
    console.error(`The live site was NOT built:\n${problems.map((p) => `  - ${p}`).join('\n')}\n\nSee "Put the website online" in README.md.`);
    process.exit(1);
  }
  console.log('The live settings look correct.');
}
