import { parentPort } from 'node:worker_threads';
import { verifyRun } from './verify.js';

parentPort.on('message', (job) => parentPort.postMessage(verifyRun(job)));
