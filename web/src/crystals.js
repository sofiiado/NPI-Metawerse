import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { KINDS } from '../../sim/world.js';

export const COLORS = [new THREE.Color(0x35d9cf), new THREE.Color(0xff5f9e), new THREE.Color(0xffac2e)];
const UP = new THREE.Vector3(0, 1, 0);

function prism(length, radius, sides = 6) {
  const body = new THREE.CylinderGeometry(radius, radius * 0.72, length * 0.74, sides, 1, true).toNonIndexed();
  body.translate(0, length * 0.37, 0);
  const tip = new THREE.ConeGeometry(radius, length * 0.26, sides, 1, true).toNonIndexed();
  tip.translate(0, length * 0.87, 0);
  const g = mergeGeometries([body, tip]);
  const p = g.attributes.position;
  const along = new Float32Array(p.count);
  for (let i = 0; i < p.count; i++) along[i] = p.getY(i) / length;
  g.setAttribute('along', new THREE.BufferAttribute(along, 1));
  g.deleteAttribute('uv');
  g.computeVertexNormals();
  return g;
}

export function clusterGeometry(random, count, scale, spread) {
  const parts = [];
  const q = new THREE.Quaternion();
  const m = new THREE.Matrix4();
  const starts = [0];
  for (let i = 0; i < count; i++) {
    const k = i / count;
    const length = scale * (1.25 - k * 0.8) * (0.8 + random() * 0.4);
    const g = prism(length, scale * (0.17 - k * 0.075) * (0.8 + random() * 0.4), random() < 0.75 ? 6 : 5);
    const a = i * 2.39996 + random() * 0.6;
    const lean = spread * Math.sqrt(k) * (0.75 + random() * 0.4);
    const dir = new THREE.Vector3(Math.cos(a) * Math.sin(lean), Math.cos(lean), Math.sin(a) * Math.sin(lean));
    q.setFromUnitVectors(UP, dir);
    const twist = new THREE.Quaternion().setFromAxisAngle(UP, random() * 6.28);
    m.compose(new THREE.Vector3(Math.cos(a), 0, Math.sin(a)).multiplyScalar(scale * 0.26 * Math.sqrt(k)), q.clone().multiply(twist), new THREE.Vector3(1, 1, 1));
    g.applyMatrix4(m);
    parts.push(g);
    starts.push(starts[i] + g.attributes.position.count);
  }
  const geometry = mergeGeometries(parts);
  geometry.userData.starts = starts;
  return geometry;
}

export function crystalMaterial(color, environment, strength = 1) {
  const uniforms = { uTint: { value: color }, uHeat: { value: 0 }, uStrength: { value: strength } };
  const material = new THREE.MeshPhysicalMaterial({
    color: color.clone().multiplyScalar(0.62), roughness: 0.16, metalness: 0, flatShading: true,
    clearcoat: 0.5, clearcoatRoughness: 0.1, envMap: environment, envMapIntensity: 0.9
  });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float along;\nvarying float vAlong;\nvarying vec3 vLocal;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvAlong = along;\nvLocal = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uTint;\nuniform float uHeat;\nuniform float uStrength;\nvarying float vAlong;\nvarying vec3 vLocal;')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= mix(0.35, 1.15, smoothstep(0.0, 0.8, vAlong));')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        vec3 seen = normalize(vViewPosition);
        float facet = abs(dot(normal, seen));
        float rim = pow(1.0 - facet, 2.2);
        float cloud = 0.5 + 0.5 * sin(vLocal.x * 13.0 + sin(vLocal.y * 9.0) * 2.0) * sin(vLocal.z * 11.0 + vLocal.y * 6.0);
        float depth = pow(facet, 3.0) * (1.0 - vAlong) * 0.9;
        vec3 inner = uTint * uTint * (0.05 + 0.40 * depth + 0.16 * cloud * (1.0 - vAlong * 0.6));
        vec3 edge = mix(uTint, vec3(1.0), 0.12) * rim * 0.34;
        totalEmissiveRadiance += (inner + edge) * uStrength + uTint * uHeat * (0.2 + cloud * 0.5);`);
  };
  return { material, uniforms };
}

function glowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  r.addColorStop(0, 'rgba(255,255,255,1)');
  r.addColorStop(0.12, 'rgba(255,255,255,.75)');
  r.addColorStop(0.35, 'rgba(255,255,255,.18)');
  r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

export class Crystals {
  constructor(deposits, environment, random) {
    this.group = new THREE.Group();
    this.glow = glowTexture();
    this.items = deposits.map((d) => {
      const color = COLORS[d.kind];
      const { material, uniforms } = crystalMaterial(color, environment);
      const count = 9 + d.kind * 3;
      const geometry = clusterGeometry(random, count, 0.86 + d.kind * 0.1, 0.95);
      const mesh = new THREE.Mesh(geometry, material);
      const normal = new THREE.Vector3(d.nx, d.ny, d.nz);
      mesh.quaternion.setFromUnitVectors(UP, normal);
      mesh.position.set(d.x, d.y, d.z).addScaledVector(normal, -0.55);
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glow, color, transparent: true, opacity: 0, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending }));
      sprite.position.set(d.x, d.y, d.z);
      sprite.scale.setScalar(2.6);
      this.group.add(mesh, sprite);
      return { deposit: d, mesh, uniforms, sprite, count, color, heat: 0 };
    });
    this.core = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glow, color: 0xffffff, transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.165, 0.185, 40), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
    this.core.renderOrder = this.ring.renderOrder = 5;
    this.group.add(this.core, this.ring);
    this.coreAt = new THREE.Vector3();
    this.coreFor = -1;
    this.lights = Array.from({ length: 4 }, () => {
      const light = new THREE.PointLight(0xffffff, 0, 8, 1.8);
      this.group.add(light);
      return light;
    });
  }

  crack(id) {
    const item = this.items[id];
    const share = 1 - item.deposit.segment / KINDS[item.deposit.kind].segments;
    const starts = item.mesh.geometry.userData.starts;
    item.mesh.geometry.setDrawRange(0, starts[Math.max(2, Math.ceil(item.count * (0.25 + share * 0.75)))]);
    item.heat = 1.2;
  }

  shatter(id) {
    this.items[id].mesh.visible = false;
    this.items[id].sprite.visible = false;
  }

  update(dt, time, eye, camera, aim, pulse) {
    let near = null;
    let nearDistance = 6.4;
    const ranked = [];
    for (const item of this.items) {
      const d = item.deposit;
      if (!d.alive) continue;
      const distance = Math.hypot(d.x - eye.x, d.y - eye.y, d.z - eye.z);
      item.heat = Math.max(0, item.heat - dt * 3);
      item.uniforms.uHeat.value = item.heat + (aim.deposit === d.id && aim.active ? 0.22 : 0);
      let shown = 0;
      if (pulse && distance < pulse.radius && pulse.age < 5) shown = Math.min(1, (pulse.radius - distance) * 0.5) * Math.max(0, 1 - pulse.age / 5) * (d.hidden ? 0.95 : 0.4);
      item.sprite.material.opacity = shown;
      ranked.push([distance, item]);
      if (aim.deposit === d.id) {
        near = item;
        nearDistance = -1;
      } else if (distance < nearDistance && !d.hidden) {
        near = item;
        nearDistance = distance;
      }
    }
    if (near) {
      const d = near.deposit;
      const goal = new THREE.Vector3(d.x + d.ox, d.y + d.oy, d.z + d.oz);
      if (this.coreFor !== d.id) this.coreAt.copy(goal);
      this.coreFor = d.id;
      this.coreAt.copy(goal);
      const beat = 1 + Math.sin(time * 7) * 0.09;
      this.core.position.copy(this.coreAt);
      this.core.scale.setScalar(0.42 * beat);
      this.core.material.color.copy(near.color).lerp(new THREE.Color(0xffffff), aim.onCore ? 0.9 : 0.55);
      this.ring.position.copy(this.coreAt);
      this.ring.quaternion.copy(camera.quaternion);
      this.ring.scale.setScalar(aim.onCore ? 0.8 : beat);
    }
    this.core.visible = this.ring.visible = Boolean(near);
    ranked.sort((a, b) => a[0] - b[0]);
    this.lights.forEach((light, i) => {
      const pick = ranked[i];
      if (!pick) {
        light.intensity = 0;
        return;
      }
      const d = pick[1].deposit;
      light.color.copy(pick[1].color);
      light.position.set(d.x + d.nx * 0.7, d.y + d.ny * 0.7, d.z + d.nz * 0.7);
      light.intensity = Math.max(0, 1 - pick[0] / 16) * 2.6 + pick[1].heat * 3;
    });
  }
}
