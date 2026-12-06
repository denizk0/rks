// Ships the current code to the wizard's own (beta) deployment, WIZARD_DEPLOYMENT_ID, and nothing else:
// regenerate gas/Env.js + .clasp.json from ../.env, check the generated files, `clasp push -f`, then
// `clasp update-deployment <WIZARD_DEPLOYMENT_ID>`. The main deployment (WEBAPP_DEPLOYMENT_ID) keeps its version:
// move it only with `npm run deploy`.
// Usage: npm run deploy:beta -- "what changed"
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeEnvFiles } from './make-env.mjs';

const APP = path.resolve(import.meta.dirname, '..');

// Generated, git-ignored files that `clasp push -f` would delete from Apps Script if they are missing here.
const GENERATED = [
  ['gas/Env.js', 'npm run env'],
  ['gas/HistoryData.js', 'npm run history'],
  ['gas/InboxManifest.js', 'npm run inbox'],
];

/** Pure: what stops the beta deploy, given the .env values and the files present (paths relative to app/). */
export function betaPreflight(env, existingFiles) {
  const id = env.WIZARD_DEPLOYMENT_ID;
  if (!id) {
    return ['WIZARD_DEPLOYMENT_ID is empty in .env — create the beta deployment once with '
      + '`clasp create-deployment -d "RKS помощник (бета)"` and put its ID (AKfycb…) there'];
  }
  if (!/^[\w-]+$/.test(id)) return ['WIZARD_DEPLOYMENT_ID in .env does not look like a deployment ID (AKfycb…)'];
  if (id === env.WEBAPP_DEPLOYMENT_ID) {
    return ['WIZARD_DEPLOYMENT_ID совпадает с основной (WEBAPP_DEPLOYMENT_ID) — бета должна быть отдельным развёртыванием'];
  }
  return GENERATED.filter(([file]) => !existingFiles.includes(file))
    .map(([file, cmd]) => `${file} is missing — run \`${cmd}\` first, or clasp push -f deletes it from Apps Script`);
}

export function betaUrl(id) {
  return `https://script.google.com/macros/s/${id}/exec?ui=wizard`;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const env = writeEnvFiles();
  const present = GENERATED.map(([file]) => file).filter(file => fs.existsSync(path.join(APP, file)));
  const errors = betaPreflight(env, present);
  if (errors.length) {
    errors.forEach(e => console.error(e));
    process.exit(1);
  }
  const description = (process.argv.slice(2).join(' ') || 'wizard beta').replace(/"/g, "'");
  const run = cmd => execSync(cmd, { cwd: APP, stdio: 'inherit' });
  run('clasp push -f');
  run(`clasp update-deployment ${env.WIZARD_DEPLOYMENT_ID} -d "${description}"`);
  console.log('Beta (wizard): ' + betaUrl(env.WIZARD_DEPLOYMENT_ID));
  console.log('The main deployment WEBAPP_DEPLOYMENT_ID was not touched.');
}
