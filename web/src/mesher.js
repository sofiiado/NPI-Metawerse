import * as THREE from 'three';
import { CELL, NX, NY, NZ, cellIndex, sample } from '../../sim/world.js';

export const CHUNK = 16;
const SY = NX;
const SZ = NX * NY;
const EDGES = [];
for (let a = 0; a < 8; a++) for (const bit of [1, 2, 4]) if (!(a & bit)) EDGES.push([a, a | bit]);
const CORNER = Array.from({ length: 8 }, (_, i) => (i & 1) + (i & 2 ? SY : 0) + (i & 4 ? SZ : 0));
const PROBES = [[0, 0, 0, 0.6], [0, 0, 0, 1.3], [0.7, 0.2, 0, 0.9], [-0.7, 0.2, 0, 0.9], [0, 0.2, 0.7, 0.9], [0, 0.2, -0.7, 0.9], [0, 0.9, 0, 1]];

export function buildChunk(density, cx, cy, cz) {
  const x0 = cx * CHUNK;
  const y0 = cy * CHUNK;
  const z0 = cz * CHUNK;
  const x1 = Math.min(NX - 2, x0 + CHUNK - 1);
  const y1 = Math.min(NY - 2, y0 + CHUNK - 1);
  const z1 = Math.min(NZ - 2, z0 + CHUNK - 1);
  const positions = [];
  const normals = [];
  const occlusion = [];
  const indices = [];
  const lookup = new Map();
  const value = new Float32Array(8);

  const vertex = (x, y, z) => {
    const key = cellIndex(x, y, z);
    const known = lookup.get(key);
    if (known !== undefined) return known;
    for (let i = 0; i < 8; i++) value[i] = density[key + CORNER[i]];
    let px = 0;
    let py = 0;
    let pz = 0;
    let n = 0;
    for (const [a, b] of EDGES) {
      const va = value[a];
      const vb = value[b];
      if (va > 0 === vb > 0) continue;
      const t = va / (va - vb);
      px += (a & 1) + ((b & 1) - (a & 1)) * t;
      py += ((a >> 1) & 1) + (((b >> 1) & 1) - ((a >> 1) & 1)) * t;
      pz += ((a >> 2) & 1) + (((b >> 2) & 1) - ((a >> 2) & 1)) * t;
      n += 1;
    }
    const wx = (x + px / n) * CELL;
    const wy = (y + py / n) * CELL;
    const wz = (z + pz / n) * CELL;
    const h = 0.45;
    let gx = sample(density, wx - h, wy, wz) - sample(density, wx + h, wy, wz);
    let gy = sample(density, wx, wy - h, wz) - sample(density, wx, wy + h, wz);
    let gz = sample(density, wx, wy, wz - h) - sample(density, wx, wy, wz + h);
    const l = Math.hypot(gx, gy, gz) || 1;
    gx /= l;
    gy /= l;
    gz /= l;
    let open = 0;
    for (const [ax, ay, az, r] of PROBES) {
      const d = -sample(density, wx + (gx + ax) * r, wy + (gy + ay) * r, wz + (gz + az) * r);
      open += Math.min(1, Math.max(0, d / r));
    }
    const index = positions.length / 3;
    positions.push(wx, wy, wz);
    normals.push(gx, gy, gz);
    occlusion.push(open / PROBES.length);
    lookup.set(key, index);
    return index;
  };

  const quad = (a, b, c, d, flip) => {
    if (flip) indices.push(a, c, b, a, d, c);
    else indices.push(a, b, c, a, c, d);
  };

  for (let z = Math.max(1, z0); z <= z1; z++) {
    for (let y = Math.max(1, y0); y <= y1; y++) {
      for (let x = Math.max(1, x0); x <= x1; x++) {
        const i = cellIndex(x, y, z);
        const solid = density[i] > 0;
        if (solid !== density[i + 1] > 0) quad(vertex(x, y - 1, z - 1), vertex(x, y, z - 1), vertex(x, y, z), vertex(x, y - 1, z), !solid);
        if (solid !== density[i + SY] > 0) quad(vertex(x - 1, y, z - 1), vertex(x - 1, y, z), vertex(x, y, z), vertex(x, y, z - 1), !solid);
        if (solid !== density[i + SZ] > 0) quad(vertex(x - 1, y - 1, z), vertex(x, y - 1, z), vertex(x, y, z), vertex(x - 1, y, z), !solid);
      }
    }
  }
  if (indices.length === 0) return null;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('open', new THREE.Float32BufferAttribute(occlusion, 1));
  geometry.setIndex(indices);
  geometry.computeBoundingSphere();
  return geometry;
}
