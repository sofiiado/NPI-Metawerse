import * as THREE from 'three';
import { NX, NY, NZ } from '../../sim/world.js';
import { buildChunk, CHUNK } from './mesher.js';

function tileNoise(size, cells, seed) {
  const grid = new Float32Array(cells * cells);
  let a = seed;
  for (let i = 0; i < grid.length; i++) {
    a = (Math.imul(a, 1664525) + 1013904223) >>> 0;
    grid[i] = a / 4294967296;
  }
  const out = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    const gy = (y / size) * cells;
    const yi = Math.floor(gy);
    const v = gy - yi;
    const sv = v * v * (3 - 2 * v);
    for (let x = 0; x < size; x++) {
      const gx = (x / size) * cells;
      const xi = Math.floor(gx);
      const u = gx - xi;
      const su = u * u * (3 - 2 * u);
      const p = grid[yi * cells + xi];
      const q = grid[yi * cells + ((xi + 1) % cells)];
      const r = grid[((yi + 1) % cells) * cells + xi];
      const s = grid[((yi + 1) % cells) * cells + ((xi + 1) % cells)];
      out[y * size + x] = (p + (q - p) * su) * (1 - sv) + (r + (s - r) * su) * sv;
    }
  }
  return out;
}

export function createRockTexture(size = 512) {
  const height = new Float32Array(size * size);
  let amplitude = 0.5;
  let cells = 5;
  for (let o = 0; o < 7; o++) {
    const layer = tileNoise(size, cells, 91 + o * 17);
    for (let i = 0; i < height.length; i++) {
      const n = layer[i];
      height[i] += amplitude * (o < 4 ? 1 - Math.abs(n * 2 - 1) : n);
    }
    amplitude *= 0.52;
    cells *= 2;
  }
  const warp = tileNoise(size, 6, 7);
  const fine = tileNoise(size, 14, 23);
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const right = height[y * size + ((x + 1) % size)];
      const below = height[((y + 1) % size) * size + x];
      const crack = Math.max(0, 1 - Math.abs(warp[i] * 0.55 + fine[i] * 0.25 + height[i] * 0.25 - 0.55) * 30);
      data[i * 4] = Math.min(255, height[i] * 255);
      data[i * 4 + 1] = Math.max(0, Math.min(255, 128 + (height[i] - right) * 1400));
      data[i * 4 + 2] = Math.max(0, Math.min(255, 128 + (height[i] - below) * 1400));
      data[i * 4 + 3] = crack * 255;
    }
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

export function createRockMaterial(texture) {
  const uniforms = {
    uRock: { value: texture },
    uTime: { value: 0 },
    uPulse: { value: new THREE.Vector4(0, 0, 0, -1) }
  };
  const material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0, envMapIntensity: 0.25 });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float open;\nvarying vec3 vWorld;\nvarying vec3 vFacing;\nvarying float vOpen;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWorld = position;\nvFacing = normal;\nvOpen = open;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D uRock;
        uniform float uTime;
        uniform vec4 uPulse;
        varying vec3 vWorld;
        varying vec3 vFacing;
        varying float vOpen;
        vec4 rockX, rockY, rockZ, rockMix;
        vec3 rockWeight, rockNormal;
        float rockWet;
        void readRock(float scale) {
          rockX = texture2D(uRock, vWorld.zy * scale);
          rockY = texture2D(uRock, vWorld.xz * scale);
          rockZ = texture2D(uRock, vWorld.xy * scale);
          rockMix = rockX * rockWeight.x + rockY * rockWeight.y + rockZ * rockWeight.z;
        }
        vec3 rockBump() {
          vec3 bx = vec3(0.0, rockX.z - 0.5, rockX.y - 0.5) * rockWeight.x;
          vec3 by = vec3(rockY.y - 0.5, 0.0, rockY.z - 0.5) * rockWeight.y;
          vec3 bz = vec3(rockZ.y - 0.5, rockZ.z - 0.5, 0.0) * rockWeight.z;
          return bx + by + bz;
        }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 facing = normalize(vFacing);
        rockWeight = pow(abs(facing), vec3(5.0));
        rockWeight /= rockWeight.x + rockWeight.y + rockWeight.z;
        readRock(0.075);
        vec4 broad = rockMix;
        vec3 bump = rockBump() * 3.4;
        readRock(0.31);
        vec4 near = rockMix;
        bump += rockBump() * 3.0;
        rockNormal = normalize(facing + bump);
        float strata = 0.5 + 0.5 * sin(vWorld.y * 2.6 + broad.r * 7.0 + sin(vWorld.x * 0.23) * 1.7 + sin(vWorld.z * 0.19) * 1.9);
        vec3 slate = vec3(0.105, 0.135, 0.165);
        vec3 ochre = vec3(0.36, 0.215, 0.135);
        vec3 chalk = vec3(0.44, 0.39, 0.345);
        vec3 tone = mix(slate, ochre, smoothstep(0.38, 0.86, strata) * 0.75);
        tone = mix(tone, chalk, smoothstep(0.82, 0.98, strata) * 0.45);
        float ground = smoothstep(0.45, 0.85, facing.y + bump.y * 0.4);
        tone = mix(tone, vec3(0.20, 0.185, 0.16), ground * 0.7);
        float damp = smoothstep(7.4, 5.0, vWorld.y);
        tone = mix(tone, vec3(0.05, 0.16, 0.15), damp * ground * smoothstep(0.42, 0.7, broad.r) * 0.75);
        tone *= 0.55 + near.r * 0.95;
        rockWet = smoothstep(5.7, 4.75, vWorld.y);
        tone *= 1.0 - rockWet * 0.5;
        tone *= mix(0.16, 1.0, smoothstep(0.05, 0.75, vOpen));
        diffuseColor.rgb = tone;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(0.93 - near.r * 0.25, 0.24, rockWet);')
      .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(rockNormal, 0.0)).xyz);')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float region = smoothstep(0.78, 1.0, 0.5 + 0.5 * sin(vWorld.x * 0.37 + broad.r * 3.0) * sin(vWorld.z * 0.33 + 1.0) + broad.r * 0.18);
        float vein = broad.a * region * (0.55 + 0.45 * sin(uTime * 0.9 + vWorld.x + vWorld.y * 1.3));
        totalEmissiveRadiance += vec3(0.03, 0.40, 0.38) * vein * vein * 0.5;
        if (uPulse.w >= 0.0) {
          float ring = distance(vWorld, uPulse.xyz) - uPulse.w;
          float edge = exp(-abs(ring) * 3.2) + 0.22 * exp(ring * 0.55) * step(ring, 0.0);
          float grid = 0.7 + near.a * near.a * 0.9;
          totalEmissiveRadiance += vec3(0.06, 0.55, 0.50) * edge * grid * smoothstep(19.0, 8.0, uPulse.w);
        }`)
      .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= mix(0.12, 1.0, vOpen);');
  };
  return { material, uniforms };
}

export class Cave {
  constructor(density, material) {
    this.density = density;
    this.material = material;
    this.group = new THREE.Group();
    this.meshes = new Map();
    this.dirty = new Set();
    this.size = [Math.ceil(NX / CHUNK), Math.ceil(NY / CHUNK), Math.ceil(NZ / CHUNK)];
    for (let z = 0; z < this.size[2]; z++) {
      for (let y = 0; y < this.size[1]; y++) {
        for (let x = 0; x < this.size[0]; x++) this.rebuild(x, y, z);
      }
    }
  }

  rebuild(x, y, z) {
    const key = `${x},${y},${z}`;
    const geometry = buildChunk(this.density, x, y, z);
    let mesh = this.meshes.get(key);
    if (mesh) mesh.geometry.dispose();
    if (!geometry) {
      if (mesh) this.group.remove(mesh);
      this.meshes.delete(key);
      return;
    }
    if (!mesh) {
      mesh = new THREE.Mesh(geometry, this.material);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.meshes.set(key, mesh);
      this.group.add(mesh);
    }
    mesh.geometry = geometry;
  }

  touch(e) {
    const from = (v) => Math.max(0, Math.floor((v - 3) / CHUNK));
    const to = (v, n) => Math.min(n - 1, Math.floor((v + 3) / CHUNK));
    for (let z = from(e.z0); z <= to(e.z1, this.size[2]); z++) {
      for (let y = from(e.y0); y <= to(e.y1, this.size[1]); y++) {
        for (let x = from(e.x0); x <= to(e.x1, this.size[0]); x++) this.dirty.add(`${x},${y},${z}`);
      }
    }
  }

  flush() {
    if (this.dirty.size === 0) return false;
    for (const key of this.dirty) this.rebuild(...key.split(',').map(Number));
    this.dirty.clear();
    return true;
  }
}
