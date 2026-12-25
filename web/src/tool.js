import * as THREE from 'three';

export function createTool(environment) {
  const group = new THREE.Group();
  const brass = new THREE.MeshStandardMaterial({ color: 0x8f6a3c, metalness: 0.9, roughness: 0.32, envMap: environment, envMapIntensity: 1.1 });
  const steel = new THREE.MeshStandardMaterial({ color: 0x39454c, metalness: 0.75, roughness: 0.42, envMap: environment, envMapIntensity: 0.9 });
  const leather = new THREE.MeshStandardMaterial({ color: 0x3b241a, roughness: 0.85 });
  const light = new THREE.MeshStandardMaterial({ color: 0x1a0f06, emissive: 0xff7a1e, emissiveIntensity: 0.7, roughness: 0.2 });
  const add = (geometry, material, x, y, z, rx = 0, rz = 0) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    mesh.rotation.set(rx, 0, rz);
    group.add(mesh);
    return mesh;
  };
  const flat = Math.PI / 2;
  const body = [[0, 0.17], [0.036, 0.17], [0.05, 0.13], [0.052, 0.02], [0.042, -0.02], [0.042, -0.1], [0.055, -0.13], [0.05, -0.17], [0, -0.18]].map(([x, y]) => new THREE.Vector2(x, y));
  add(new THREE.LatheGeometry(body, 28), steel, 0, 0, 0, -flat);
  for (const z of [-0.12, -0.03, 0.09]) add(new THREE.TorusGeometry(0.054, 0.0075, 10, 32), brass, 0, 0, z);
  add(new THREE.CylinderGeometry(0.0235, 0.0235, 0.2, 14), light, 0, 0.056, 0.01, flat);
  for (const z of [-0.09, 0.11]) add(new THREE.CylinderGeometry(0.03, 0.03, 0.022, 18), brass, 0, 0.056, z, flat);
  add(new THREE.CapsuleGeometry(0.025, 0.11, 6, 14), leather, 0, -0.1, 0.09, 0.32);
  const rotor = new THREE.Group();
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const claw = new THREE.Mesh(new THREE.ConeGeometry(0.011, 0.15, 6), brass);
    claw.position.set(Math.cos(a) * 0.036, Math.sin(a) * 0.036, -0.235);
    claw.rotation.set(-flat + Math.sin(a) * 0.18, 0, 0);
    claw.rotateZ(Math.cos(a) * 0.18);
    rotor.add(claw);
  }
  const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.021, 0).scale(1, 1, 2.1), new THREE.MeshStandardMaterial({ color: 0xffd9a6, emissive: 0xffa64f, emissiveIntensity: 1.8, flatShading: true, roughness: 0.1 }));
  gem.position.z = -0.22;
  rotor.add(gem);
  group.add(rotor);
  const muzzle = new THREE.Object3D();
  muzzle.position.z = -0.29;
  group.add(muzzle);
  group.scale.setScalar(0.78);
  let spin = 0;
  let sway = new THREE.Vector2();
  return {
    group,
    muzzle,
    update(dt, time, active, turn, walk) {
      spin += ((active ? 26 : 1.2) - spin) * Math.min(1, dt * 6);
      rotor.rotation.z += spin * dt;
      sway.lerp(turn, Math.min(1, dt * 9));
      const shake = active ? 0.0022 : 0;
      group.position.set(
        0.27 - sway.x * 0.05 + Math.cos(walk) * 0.007 + (Math.random() - 0.5) * shake,
        -0.2 + sway.y * 0.05 + Math.abs(Math.sin(walk)) * 0.009 + Math.sin(time * 1.4) * 0.003 + (Math.random() - 0.5) * shake,
        -0.5 + (active ? 0.02 : 0)
      );
      group.rotation.set(0.05 + sway.y * 0.12, 0.1 - sway.x * 0.14, sway.x * 0.1);
      light.emissiveIntensity = 0.42 + (active ? 0.6 + Math.sin(time * 40) * 0.3 : Math.sin(time * 2) * 0.08);
      gem.material.emissiveIntensity = active ? 2.6 : 0.9;
    }
  };
}
