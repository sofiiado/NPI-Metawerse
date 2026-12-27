import * as THREE from 'three';
import { createRandom } from '../../sim/math.js';
import { readGenome, sizeOf, UNIT } from '../../market/specimen.js';
import { clusterGeometry, crystalMaterial } from './crystals.js';
import { label } from './guests.js';

const TOP = 0.92;
const PROFILE = [[0.001, TOP], [0.2, TOP], [0.24, TOP - 0.04], [0.2, TOP - 0.13], [0.15, 0.55], [0.17, 0.2], [0.29, -0.1]];
const HALO = [0xffc27a, 0xc39bff, 0x7ff0dd, 0x58727a];
const okr = (amount) => Number(BigInt(amount) / UNIT).toLocaleString('pl');

export const onOffer = (entries) => entries.filter((e) => BigInt(e.price) > 0n || (e.loan && !e.loan.lender)).reverse();

export class Stands {
  constructor(places, environment) {
    this.places = places;
    this.environment = environment;
    this.group = new THREE.Group();
    this.shown = new Map();
    this.pillar = new THREE.LatheGeometry([...PROFILE].reverse().map(([x, y]) => new THREE.Vector2(x, y)), 11);
    this.stone = new THREE.MeshStandardMaterial({ color: 0x55686d, roughness: 0.78, metalness: 0.1, flatShading: true });
    for (const p of places) {
      const pillar = new THREE.Mesh(this.pillar, this.stone);
      pillar.position.set(p.x, p.y, p.z);
      pillar.rotation.y = p.x * 7;
      this.group.add(pillar);
    }
  }

  clear(place) {
    const item = this.shown.get(place);
    if (!item) return;
    this.group.remove(item.group);
    item.group.traverse((o) => {
      o.geometry?.dispose();
      o.material?.map?.dispose();
      o.material?.dispose();
    });
    this.shown.delete(place);
  }

  show(entries) {
    const offers = onOffer(entries).slice(0, this.places.length);
    const keyOf = (e) => `${e.id}:${e.price}:${e.loan?.amount ?? 0}`;
    const wanted = new Map(offers.map((e) => [keyOf(e), e]));
    for (const [place, item] of this.shown) {
      if (wanted.has(item.key)) wanted.delete(item.key);
      else this.clear(place);
    }
    for (const [key, entry] of wanted) {
      const place = this.places.findIndex((_, i) => !this.shown.has(i));
      const p = this.places[place];
      const look = readGenome(entry.genome);
      const { material, uniforms } = crystalMaterial(new THREE.Color(look.color), this.environment, 1.1 + (3 - look.rarity) * 0.25);
      const size = sizeOf(entry.score) * 0.42;
      const mesh = new THREE.Mesh(clusterGeometry(createRandom(look.shape), 6 + (3 - look.rarity) * 4, size, 0.7), material);
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.27, 0.008, 6, 44).rotateX(Math.PI / 2),
        new THREE.MeshBasicMaterial({ color: HALO[look.rarity], transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false })
      );
      const color = new THREE.Color(HALO[look.rarity]);
      const sign = label(BigInt(entry.price) > 0n ? `${okr(entry.price)} OKR` : `pożyczka ${okr(entry.loan.amount)} OKR`, color).sprite;
      sign.position.y = 0.78;
      sign.scale.set(1.1, 0.275, 1);
      const group = new THREE.Group();
      group.position.set(p.x, p.y + TOP, p.z);
      group.add(mesh, ring, sign);
      this.group.add(group);
      this.shown.set(place, { key, entry, group, mesh, ring, uniforms });
    }
  }

  look(eye, forward) {
    let pick = null;
    let best = 0.93;
    for (const [place, item] of this.shown) {
      const p = this.places[place];
      const to = new THREE.Vector3(p.x - eye.x, p.y + TOP + 0.2 - eye.y, p.z - eye.z);
      const distance = to.length();
      const facing = to.dot(forward) / distance;
      if (distance < 4.6 && facing > best) {
        best = facing;
        pick = item.entry;
      }
    }
    return pick;
  }

  update(time, aimed) {
    for (const [place, item] of this.shown) {
      item.mesh.rotation.y = time * 0.35 + place;
      item.mesh.position.y = 0.07 + Math.sin(time * 1.2 + place) * 0.02;
      item.ring.position.y = 0.03 + Math.sin(time * 0.9 + place) * 0.012;
      item.uniforms.uHeat.value = item.entry === aimed ? 0.35 : 0;
    }
  }
}
