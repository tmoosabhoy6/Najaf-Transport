#!/usr/bin/env node
/**
 * `wrangler deploy` that also works in a Claude Code cloud session, where HTTPS goes through an agent proxy
 * that adds the Cloudflare key. Node ignores HTTPS_PROXY unless NODE_USE_ENV_PROXY=1, so turn that on and
 * give wrangler a placeholder token for the proxy to replace. On a normal computer nothing changes.
 * Extra arguments are passed through, e.g. `node scripts/deploy.mjs --dry-run` or `node scripts/deploy.mjs secret put NAME`.
 */
import { spawnSync } from 'node:child_process';

const env = { ...process.env };
if (env.HTTPS_PROXY || env.https_proxy) {
  env.NODE_USE_ENV_PROXY = '1';
  if (!env.CLOUDFLARE_API_TOKEN) env.CLOUDFLARE_API_TOKEN = 'injected-by-agent-proxy';
  env.CLOUDFLARE_ACCOUNT_ID ||= 'e0b516abfa79fbc38f42dfce604cfdf1';
}
const args = process.argv.slice(2);
const cmd = args[0] === 'secret' ? args : ['deploy', ...args];
const r = spawnSync('npx', ['wrangler', ...cmd], { stdio: 'inherit', env, shell: process.platform === 'win32' });
process.exit(r.status ?? 1);
