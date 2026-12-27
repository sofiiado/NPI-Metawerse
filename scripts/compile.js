import { readFileSync, readdirSync, mkdirSync, writeFileSync } from 'node:fs';
import solc from 'solc';

const root = new URL('..', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');
const sources = {};
for (const file of readdirSync(new URL('contracts/', root))) sources[`contracts/${file}`] = { content: read(`contracts/${file}`) };

const input = {
  language: 'Solidity',
  sources,
  settings: {
    evmVersion: 'cancun',
    optimizer: { enabled: true, runs: 500 },
    outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object', 'metadata'] } }
  }
};

const output = JSON.parse(solc.compile(JSON.stringify(input), {
  import: (path) => {
    try {
      return { contents: read(`node_modules/${path}`) };
    } catch {
      return { error: `Brak pliku ${path}` };
    }
  }
}));

const problems = (output.errors ?? []).filter((p) => p.severity === 'error' || (p.sourceLocation?.file.startsWith('contracts/') && p.errorCode !== '1878'));
for (const p of problems) console.error(p.formattedMessage);
if (problems.some((p) => p.severity === 'error')) process.exit(1);

mkdirSync(new URL('artifacts/', root), { recursive: true });
for (const name of ['Okruch', 'Kopalnia', 'Targ']) {
  const { abi, evm } = output.contracts[`contracts/${name}.sol`][name];
  writeFileSync(new URL(`artifacts/${name}.json`, root), JSON.stringify({ name, abi, bytecode: `0x${evm.bytecode.object}` }, null, 2));
  console.log(`${name}: ${evm.bytecode.object.length / 2} B`);
}
