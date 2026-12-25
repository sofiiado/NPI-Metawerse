import * as THREE from 'three';
import { NX, NZ, CELL, WATER_LEVEL, sample, castRock } from '../../sim/world.js';
import { clusterGeometry, crystalMaterial } from './crystals.js';

const NOISE = `
  float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
  float vnoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }`;

export function createLake(density, environment) {
  const size = NX;
  const data = new Uint8Array(size * NZ);
  for (let z = 0; z < NZ; z++) {
    for (let x = 0; x < NX; x++) {
      const wx = x * CELL;
      const wz = z * CELL;
      let depth = 0;
      while (depth < 2.5 && sample(density, wx, WATER_LEVEL - depth, wz) < 0) depth += 0.05;
      data[x + size * z] = (depth / 2.5) * 255;
    }
  }
  const depth = new THREE.DataTexture(data, size, NZ, THREE.RedFormat);
  depth.magFilter = depth.minFilter = THREE.LinearFilter;
  depth.unpackAlignment = 1;
  depth.needsUpdate = true;
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uTime: { value: 0 }, uDepth: { value: depth }, uSky: { value: environment }, uLamp: { value: new THREE.Vector3() } },
    vertexShader: 'varying vec3 vWorld; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `
      uniform float uTime; uniform sampler2D uDepth; uniform samplerCube uSky; uniform vec3 uLamp;
      varying vec3 vWorld;
      ${NOISE}
      float wave(vec2 p) { return vnoise(p * 1.1 + vec2(uTime * 0.28, uTime * 0.17)) + 0.5 * vnoise(p * 2.7 - vec2(uTime * 0.31, -uTime * 0.22)) + 0.22 * vnoise(p * 6.5 + uTime * 0.5); }
      void main() {
        float deep = texture2D(uDepth, (vWorld.xz / ${CELL.toFixed(1)} + 0.5) / vec2(${NX}.0, ${NZ}.0)).r * 2.5;
        vec2 p = vWorld.xz;
        float e = 0.06;
        float h = wave(p);
        vec3 n = normalize(vec3((h - wave(p + vec2(e, 0.0))) * 0.75, 1.0, (h - wave(p + vec2(0.0, e))) * 0.75));
        vec3 v = normalize(cameraPosition - vWorld);
        vec3 r = reflect(-v, n);
        vec3 c = vec3(24.0, 8.5, 24.0);
        vec3 inv = 1.0 / r;
        vec3 far = max((c + vec3(13.0, 8.5, 13.0) - vWorld) * inv, (c - vec3(13.0, 6.0, 13.0) - vWorld) * inv);
        vec3 hit = vWorld + r * min(min(far.x, far.y), far.z);
        vec3 look = hit - c;
        vec3 sky = textureCube(uSky, vec3(-look.x, look.y, look.z)).rgb;
        float fres = 0.04 + 0.96 * pow(1.0 - max(dot(n, v), 0.0), 4.0);
        float body = 1.0 - exp(-deep * 0.95);
        vec3 water = mix(vec3(0.02, 0.26, 0.27), vec3(0.002, 0.045, 0.075), smoothstep(0.0, 1.6, deep));
        float caustic = pow(1.0 - abs(vnoise(p * 1.9 + n.xz * 3.0 + uTime * 0.25) * 2.0 - 1.0), 7.0);
        float centre = smoothstep(9.0, 1.0, distance(p, vec2(24.0)));
        water += vec3(0.08, 0.55, 0.50) * caustic * centre * 0.16 + vec3(0.01, 0.10, 0.10) * centre;
        vec3 l = normalize(uLamp - vWorld);
        float lamp = pow(max(dot(n, normalize(l + v)), 0.0), 260.0) * 3.0 / (1.0 + 0.04 * dot(uLamp - vWorld, uLamp - vWorld));
        float shaft = pow(max(dot(n, normalize(normalize(vec3(24.0, 20.0, 24.0) - vWorld) + v)), 0.0), 140.0) * 1.4;
        float foam = smoothstep(0.16, 0.02, deep + (vnoise(p * 5.0 + uTime * 0.2) - 0.5) * 0.14) * 0.16;
        vec3 color = water + sky * fres * 1.15 + vec3(1.0, 0.72, 0.42) * lamp + vec3(0.6, 0.95, 1.0) * shaft + foam * vec3(0.35, 0.75, 0.72);
        float alpha = clamp(body * 0.9 + fres + foam, 0.0, 0.97) * smoothstep(0.0, 0.05, deep);
        gl_FragColor = vec4(color, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(44, 44).rotateX(-Math.PI / 2), material);
  mesh.position.set(24, WATER_LEVEL, 24);
  mesh.renderOrder = 1;
  return { mesh, uniforms: material.uniforms };
}

export function createShaft() {
  const uniforms = { uTime: { value: 0 } };
  const material = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    vertexShader: 'varying vec3 vN; varying vec3 vV; varying vec2 vUv; void main() { vUv = uv; vec4 m = modelViewMatrix * vec4(position, 1.0); vN = normalMatrix * normal; vV = -m.xyz; gl_Position = projectionMatrix * m; }',
    fragmentShader: `
      uniform float uTime; varying vec3 vN; varying vec3 vV; varying vec2 vUv;
      ${NOISE}
      void main() {
        float core = pow(abs(dot(normalize(vN), normalize(vV))), 2.4);
        float rays = 0.45 + 0.55 * vnoise(vec2(vUv.x * 26.0, uTime * 0.12)) * vnoise(vec2(vUv.x * 9.0 + 4.0, uTime * 0.07)) * 2.0;
        float fall = smoothstep(0.0, 0.3, vUv.y) * smoothstep(1.0, 0.75, vUv.y);
        gl_FragColor = vec4(vec3(0.42, 0.86, 0.95) * core * rays * fall * 0.11, 1.0);
      }`
  });
  const group = new THREE.Group();
  for (const [top, bottom] of [[0.9, 3.6], [0.5, 2.2]]) {
    const cone = new THREE.Mesh(new THREE.CylinderGeometry(top, bottom, 14, 48, 1, true), material);
    cone.position.set(24, 11.5, 24);
    cone.renderOrder = 3;
    group.add(cone);
  }
  return { group, uniforms };
}

export function createMonolith(environment, random) {
  const color = new THREE.Color(0x6fe6f2);
  const { material, uniforms } = crystalMaterial(color, environment, 0.8);
  const mesh = new THREE.Mesh(clusterGeometry(random, 17, 3.7, 0.72), material);
  mesh.position.set(24, 4.7, 24);
  mesh.castShadow = false;
  return { mesh, uniforms };
}

export function createMushrooms(world, random) {
  const spots = [];
  for (let i = 0; i < 2600 && spots.length < 260; i++) {
    const c = world.chambers[i % 3 === 0 ? 1 + (i % 5) : 0];
    const clump = spots.length && random() < 0.72 ? spots[spots.length - 1 - Math.floor(random() * Math.min(5, spots.length))] : null;
    const x = clump ? clump.x + (random() - 0.5) * 1.3 : c.x + (random() * 2 - 1) * c.rx;
    const z = clump ? clump.z + (random() - 0.5) * 1.3 : c.z + (random() * 2 - 1) * c.rz;
    const top = clump ? clump.y + 1.2 : c.floor + 3;
    if (sample(world.density, x, top, z) > -0.2) continue;
    const t = castRock(world.density, x, top, z, 0, -1, 0, 5);
    if (t < 0) continue;
    const y = top - t;
    if (y < WATER_LEVEL + 0.06) continue;
    if (Math.hypot(x - world.spawn.x, z - world.spawn.z) < 1.4) continue;
    spots.push({ x, y, z, size: (0.35 + random() * random() * 1.5) * (clump ? 0.8 : 1.15), turn: random() * 6.28, lean: (random() - 0.5) * 0.4, tone: random() });
  }
  const profile = [[0.001, 0.52], [0.09, 0.51], [0.17, 0.46], [0.225, 0.37], [0.235, 0.335], [0.2, 0.34], [0.1, 0.38], [0.03, 0.39]].map(([x, y]) => new THREE.Vector2(x, y));
  const cap = new THREE.LatheGeometry(profile, 18);
  const stem = new THREE.CylinderGeometry(0.022, 0.042, 0.42, 7, 3).translate(0, 0.19, 0);
  const uniforms = { uTime: { value: 0 } };
  const glow = (material, strength) => {
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vLocal;\nvarying float vPhase;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLocal = position;\nvPhase = instanceMatrix[3][0] * 1.7 + instanceMatrix[3][2];');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uTime;\nvarying vec3 vLocal;\nvarying float vPhase;')
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          float under = smoothstep(0.42, 0.335, vLocal.y);
          float spots = smoothstep(0.55, 0.8, sin(vLocal.x * 62.0) * sin(vLocal.z * 62.0));
          totalEmissiveRadiance += vColor.rgb * (${strength} * (0.12 + under * 1.0 + spots * 0.55)) * (0.75 + 0.25 * sin(uTime * 1.1 + vPhase));`);
    };
    return material;
  };
  const caps = new THREE.InstancedMesh(cap, glow(new THREE.MeshStandardMaterial({ roughness: 0.5, side: THREE.DoubleSide }), '0.5'), spots.length);
  const stems = new THREE.InstancedMesh(stem, glow(new THREE.MeshStandardMaterial({ roughness: 0.7 }), '0.12'), spots.length);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  spots.forEach((s, i) => {
    q.setFromEuler(new THREE.Euler(s.lean, s.turn, s.lean * 0.6));
    m.compose(new THREE.Vector3(s.x, s.y - 0.03, s.z), q, new THREE.Vector3(s.size, s.size * (0.85 + s.tone * 0.5), s.size));
    const color = new THREE.Color().setHSL(s.tone < 0.8 ? 0.47 + s.tone * 0.06 : 0.93, 0.75, 0.55);
    for (const mesh of [caps, stems]) {
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, color);
    }
  });
  const group = new THREE.Group();
  group.add(caps, stems);
  const hide = new THREE.Matrix4().makeScale(0, 0, 0);
  return {
    group,
    uniforms,
    prune(e) {
      let changed = false;
      spots.forEach((s, i) => {
        if (s.gone || Math.hypot(s.x - e.x, s.y - e.y, s.z - e.z) > 2) return;
        if (sample(world.density, s.x, s.y - 0.12, s.z) > -0.05 && sample(world.density, s.x, s.y + 0.2, s.z) < 0.1) return;
        s.gone = true;
        changed = true;
        caps.setMatrixAt(i, hide);
        stems.setMatrixAt(i, hide);
      });
      if (changed) caps.instanceMatrix.needsUpdate = stems.instanceMatrix.needsUpdate = true;
    }
  };
}
