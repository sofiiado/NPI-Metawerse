import * as THREE from 'three';

const DELAY = 160;
const UP = new THREE.Vector3(0, 1, 0);

const CLOAK = [[0.001, 1.66], [0.05, 1.63], [0.12, 1.55], [0.165, 1.44], [0.165, 1.34], [0.125, 1.25], [0.21, 1.17], [0.27, 1.05], [0.28, 0.85], [0.3, 0.55], [0.36, 0.24], [0.43, 0.05], [0.4, 0.07], [0.3, 0.3]];

export const tintOf = (peer) => {
  const seed = peer.address ? parseInt(peer.address.slice(2, 8), 16) : peer.id * 9973;
  return new THREE.Color().setHSL((seed % 360) / 360, 0.75, 0.62);
};

function cloakMaterial(color) {
  const uniforms = { uTint: { value: color }, uTime: { value: 0 }, uWalk: { value: 0 } };
  const material = new THREE.MeshStandardMaterial({ color: color.clone().multiplyScalar(0.05), roughness: 0.85, side: THREE.DoubleSide });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform float uWalk;\nvarying float vHigh;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vHigh = position.y;
        float loose = smoothstep(1.1, 0.0, position.y);
        float turn = atan(position.z, position.x);
        transformed.xz *= 1.0 + loose * 0.09 * sin(turn * 6.0 + uTime * 1.3);
        transformed.z += loose * loose * uWalk * 0.28;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uTint;\nvarying float vHigh;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float rim = pow(1.0 - abs(dot(normal, normalize(vViewPosition))), 2.6);
        float hem = smoothstep(0.22, 0.05, vHigh);
        totalEmissiveRadiance += uTint * (rim * 0.5 + hem * 0.45 + 0.012);`);
  };
  return { material, uniforms };
}

export function label(text, color) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const g = canvas.getContext('2d');
  const write = (line) => {
    g.clearRect(0, 0, 512, 128);
    g.font = '500 44px Figtree, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.shadowColor = 'rgba(2,8,10,.95)';
    g.shadowBlur = 12;
    g.fillStyle = `#${color.clone().lerp(new THREE.Color(0xffffff), 0.6).getHexString()}`;
    g.fillText(line, 256, 64, 500);
  };
  write(text);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false }));
  sprite.scale.set(1.5, 0.375, 1);
  sprite.position.y = 2;
  sprite.renderOrder = 4;
  return { sprite, set: (line) => { write(line); texture.needsUpdate = true; } };
}

function glow() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const g = canvas.getContext('2d');
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, 'rgba(255,255,255,1)');
  r.addColorStop(0.2, 'rgba(255,255,255,.55)');
  r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(canvas);
}

export const nameOf = (peer) => (peer.address ? `${peer.address.slice(0, 6)}…${peer.address.slice(-4)}` : `gość ${peer.id}`);

export class Guests {
  constructor() {
    this.group = new THREE.Group();
    this.items = new Map();
    this.cloak = new THREE.LatheGeometry(CLOAK.map(([x, y]) => new THREE.Vector2(x, y)), 36);
    this.orb = new THREE.IcosahedronGeometry(0.075, 2);
    this.halo = glow();
    this.hood = new THREE.SphereGeometry(0.115, 20, 14).scale(1, 1.15, 0.95);
    this.eye = new THREE.SphereGeometry(0.013, 8, 6).scale(1, 1.6, 0.6);
    this.dark = new THREE.MeshBasicMaterial({ color: 0x010406 });
  }

  get size() {
    return this.items.size;
  }

  meet(peer) {
    this.leave(peer.id);
    const color = tintOf(peer);
    const { material, uniforms } = cloakMaterial(color);
    const group = new THREE.Group();
    const body = new THREE.Mesh(this.cloak, material);
    const orb = new THREE.Mesh(this.orb, new THREE.MeshBasicMaterial({ color: color.clone().lerp(new THREE.Color(0xffffff), 0.5) }));
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.halo, color, opacity: 0.38, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    halo.renderOrder = 3;
    const face = new THREE.Mesh(this.hood, this.dark);
    face.position.set(0, 1.42, -0.085);
    const eyes = [-0.045, 0.045].map((x) => {
      const eye = new THREE.Mesh(this.eye, orb.material);
      eye.position.set(x, 1.43, -0.192);
      return eye;
    });
    const name = label(nameOf(peer), color);
    group.add(body, face, ...eyes, orb, halo, name.sprite);
    group.visible = false;
    this.group.add(group);
    const item = { peer, group, orb, halo, uniforms, name, track: [], waved: -9, walk: 0 };
    this.items.set(peer.id, item);
    if (peer.at) this.move(peer.id, peer.at);
  }

  leave(id) {
    const item = this.items.get(id);
    if (!item) return;
    this.group.remove(item.group);
    item.group.traverse((o) => {
      if (o.material === this.dark) return;
      if (o.material?.map && o.material.map !== this.halo) o.material.map.dispose();
      o.material?.dispose();
    });
    this.items.delete(id);
  }

  move(id, at) {
    const item = this.items.get(id);
    if (!item) return;
    item.track.push({ time: performance.now(), at });
    if (item.track.length > 12) item.track.shift();
  }

  wave(id, time) {
    const item = this.items.get(id);
    if (item) item.waved = time;
  }

  update(time) {
    const when = performance.now() - DELAY;
    for (const item of this.items.values()) {
      const { track, group } = item;
      if (track.length === 0) continue;
      let next = track.findIndex((t) => t.time > when);
      if (next < 0) next = track.length - 1;
      const b = track[next];
      const a = track[Math.max(0, next - 1)];
      const k = b === a ? 1 : Math.max(0, Math.min(1, (when - a.time) / (b.time - a.time)));
      const mix = (i) => a.at[i] + (b.at[i] - a.at[i]) * k;
      let turn = b.at[3] - a.at[3];
      turn -= Math.round(turn / 65536) * 65536;
      const before = group.position.clone();
      group.visible = true;
      group.position.set(mix(0), mix(1), mix(2));
      group.quaternion.setFromAxisAngle(UP, ((a.at[3] + turn * k) / 65536) * Math.PI * 2);
      const pace = Math.min(1, before.distanceTo(group.position) * 14);
      item.walk += (pace - item.walk) * 0.12;
      item.uniforms.uTime.value = time + item.peer.id;
      item.uniforms.uWalk.value = item.walk;
      const since = time - item.waved;
      const lift = since < 2 ? Math.sin((since / 2) * Math.PI) : 0;
      item.orb.position.set(0.3 + Math.sin(time * 8) * 0.12 * lift, 1.02 + Math.sin(time * 1.7 + item.peer.id) * 0.04 + lift * 0.75, -0.3);
      item.halo.position.copy(item.orb.position);
      item.halo.scale.setScalar(0.75 + lift * 1.3);
    }
  }
}
