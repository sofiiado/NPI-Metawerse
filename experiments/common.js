import { mkdirSync, writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';

const OUT = new URL('../data/results/', import.meta.url);

export function wilson(hits, total, z = 1.96) {
  if (total === 0) return [0, 1];
  const p = hits / total;
  const d = 1 + (z * z) / total;
  const c = (p + (z * z) / (2 * total)) / d;
  const h = (z * Math.sqrt((p * (1 - p)) / total + (z * z) / (4 * total * total))) / d;
  return [Math.max(0, c - h), Math.min(1, c + h)];
}

export function describe(values) {
  const s = [...values].sort((a, b) => a - b);
  const n = s.length;
  const mean = s.reduce((a, b) => a + b, 0) / n;
  const sd = n > 1 ? Math.sqrt(s.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1)) : 0;
  const at = (q) => s[Math.min(n - 1, Math.floor(q * n))];
  return { n, mean, sd, margin95: (1.96 * sd) / Math.sqrt(n), min: s[0], median: at(0.5), p95: at(0.95), max: s[n - 1] };
}

export function saveCsv(name, rows) {
  mkdirSync(OUT, { recursive: true });
  const keys = Object.keys(rows[0]);
  writeFileSync(new URL(name, OUT), [keys.join(','), ...rows.map((r) => keys.map((k) => r[k] ?? '').join(','))].join('\n') + '\n');
}

export function saveJson(name, data) {
  mkdirSync(OUT, { recursive: true });
  const environment = { date: new Date().toISOString(), node: process.version, cpu: cpus()[0].model, cores: cpus().length };
  writeFileSync(new URL(name, OUT), JSON.stringify({ environment, ...data }, null, 2) + '\n');
}

export async function spread(url, jobs, size = Math.max(1, cpus().length - 1)) {
  const parts = Array.from({ length: size }, (_, k) => jobs.filter((_, i) => i % size === k));
  const done = await Promise.all(parts.map((part) => new Promise((resolve, reject) => {
    const worker = new Worker(new URL(url), { workerData: part });
    worker.once('message', resolve);
    worker.once('error', reject);
  })));
  return jobs.map((_, i) => done[i % size][Math.floor(i / size)]);
}

export async function serve(handler) {
  if (isMainThread) return false;
  const out = [];
  for (const job of workerData) out.push(await handler(job));
  parentPort.postMessage(out);
  return true;
}
