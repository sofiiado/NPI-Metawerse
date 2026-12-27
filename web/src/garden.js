import * as THREE from 'three';
import { createRandom } from '../../sim/math.js';
import { TINTS } from '../../hall/offer.js';
import { clusterGeometry, crystalMaterial } from './crystals.js';

const HEIGHTS = [0.62, 1.05, 1.7];
const COUNTS = [7, 11, 16];

export class Garden {
  constructor(slots, environment) {
    this.slots = slots;
    this.environment = environment;
    this.group = new THREE.Group();
    this.grown = new Map();
    this.beds = slots.map((s) => {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.3, 0.012, 6, 40).rotateX(Math.PI / 2),
        new THREE.MeshBasicMaterial({ color: 0x7ff0dd, transparent: true, opacity: 0.25, blending: THREE.AdditiveBlending, depthWrite: false })
      );
      ring.position.set(s.x, s.y + 0.05, s.z);
      this.group.add(ring);
      return ring;
    });
  }

  show(plants) {
    const now = new Map(plants.map((p) => [p.slot, p]));
    for (const [slot, item] of this.grown) {
      if (now.get(slot)?.hash === item.plant.hash) continue;
      this.group.remove(item.mesh);
      item.mesh.geometry.dispose();
      item.mesh.material.dispose();
      this.grown.delete(slot);
    }
    for (const plant of plants) {
      if (this.grown.has(plant.slot)) continue;
      const { material, uniforms } = crystalMaterial(new THREE.Color(TINTS[plant.tint].color), this.environment, 1.25);
      const random = createRandom(parseInt(plant.hash.slice(2, 10), 16));
      const mesh = new THREE.Mesh(clusterGeometry(random, COUNTS[plant.size], HEIGHTS[plant.size], 0.8), material);
      const s = this.slots[plant.slot];
      mesh.position.set(s.x, s.y - 0.12, s.z);
      mesh.scale.setScalar(0.01);
      this.group.add(mesh);
      this.grown.set(plant.slot, { plant, mesh, uniforms });
    }
    this.beds.forEach((bed, slot) => { bed.visible = !this.grown.has(slot); });
  }

  look(eye, forward) {
    let pick = -1;
    let best = 0.9;
    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i];
      const to = new THREE.Vector3(s.x - eye.x, s.y + (this.grown.has(i) ? 0.4 : 0.05) - eye.y, s.z - eye.z);
      const distance = to.length();
      if (distance > 4.6) continue;
      const facing = to.dot(forward) / distance;
      if (facing > best) {
        best = facing;
        pick = i;
      }
    }
    return pick;
  }

  update(dt, time, aimed) {
    this.beds.forEach((bed, i) => {
      if (!bed.visible) return;
      bed.material.opacity = i === aimed ? 0.95 : 0.2 + 0.08 * Math.sin(time * 1.6 + i);
      bed.scale.setScalar(i === aimed ? 1.15 : 1);
    });
    for (const [slot, item] of this.grown) {
      const size = item.mesh.scale.x;
      if (size < 1) item.mesh.scale.setScalar(Math.min(1, size + (1.02 - size) * Math.min(1, dt * 2.2)));
      item.uniforms.uHeat.value = slot === aimed ? 0.35 : 0;
    }
  }
}
