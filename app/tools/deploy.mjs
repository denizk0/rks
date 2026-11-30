// Ships the current code: regenerate gas/Env.js + .clasp.json from ../.env, `clasp push -f`,
// then move the web app deployment (WEBAPP_DEPLOYMENT_ID) to the new version so its URL stays the same.
// Usage: npm run deploy -- "what changed"
import { execSync } from 'node:child_process';
import path from 'node:path';
import { writeEnvFiles } from './make-env.mjs';

const APP = path.resolve(import.meta.dirname, '..');
const run = cmd => execSync(cmd, { cwd: APP, stdio: 'inherit' });

const env = writeEnvFiles();
if (!env.WEBAPP_DEPLOYMENT_ID) {
  console.error('WEBAPP_DEPLOYMENT_ID is empty in .env — run `clasp create-deployment` once and put its ID there');
  process.exit(1);
}
if (!/^[\w-]+$/.test(env.WEBAPP_DEPLOYMENT_ID)) {
  console.error('WEBAPP_DEPLOYMENT_ID in .env does not look like a deployment ID (AKfycb…)');
  process.exit(1);
}
const description = (process.argv.slice(2).join(' ') || 'update').replace(/"/g, "'");
run('clasp push -f');
run(`clasp update-deployment ${env.WEBAPP_DEPLOYMENT_ID} -d "${description}"`);
