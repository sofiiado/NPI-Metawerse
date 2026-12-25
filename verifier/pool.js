import { Worker } from 'node:worker_threads';

const SOURCE = new URL('./worker.js', import.meta.url);

export function createPool(size, timeout = 15000) {
  const queue = [];
  let busy = 0;
  let closed = false;
  const idle = [];

  const next = () => {
    if (closed || busy >= size || queue.length === 0) return;
    const job = queue.shift();
    const worker = idle.pop() ?? new Worker(SOURCE);
    busy += 1;
    const finish = (settle, value, reuse) => {
      clearTimeout(timer);
      worker.removeAllListeners();
      busy -= 1;
      if (reuse && !closed) idle.push(worker);
      else worker.terminate();
      settle(value);
      next();
    };
    const timer = setTimeout(() => finish(job.reject, new Error('Przekroczono czas weryfikacji'), false), timeout);
    worker.once('message', (value) => finish(job.resolve, value, true));
    worker.once('error', (error) => finish(job.reject, error, false));
    worker.postMessage(job.data);
  };

  return {
    run: (data) => new Promise((resolve, reject) => {
      queue.push({ data, resolve, reject });
      next();
    }),
    close: () => {
      closed = true;
      return Promise.all(idle.map((w) => w.terminate()));
    }
  };
}
