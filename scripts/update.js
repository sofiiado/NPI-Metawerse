import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const npm = process.env.npm_execpath;
const steps = [
  ['Przywracam listę pakietów z repozytorium', 'git', ['checkout', '--', 'package-lock.json']],
  ['Pobieram zmiany', 'git', ['pull', '--ff-only']],
  ['Instaluję pakiety', process.execPath, [npm, 'ci', '--no-audit', '--no-fund']],
  ['Buduję grę', process.execPath, [npm, 'run', 'build']]
];

if (!npm) {
  console.error('Uruchom to poleceniem npm run update');
  process.exit(1);
}
for (const [title, command, args] of steps) {
  console.log(`\n${title}`);
  const { status, error } = spawnSync(command, args, { cwd: root, stdio: 'inherit' });
  if (error || status !== 0) {
    console.error(`\nNie udało się: ${title.toLowerCase()}. ${error?.message ?? ''}`);
    process.exit(1);
  }
}
console.log('\nGotowe. Teraz uruchom npm run server');
