import * as THREE from 'three';

const SPARKS = 700;
const CHIPS = 90;

export class Effects {
  constructor(scene) {
    this.sparkAt = 0;
    this.sparks = Array.from({ length: SPARKS }, () => ({ life: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, fall: 0, span: 1 }));
    const g = new THREE.BufferGeometry();
    this.position = new THREE.BufferAttribute(new Float32Array(SPARKS * 3), 3);
    this.color = new THREE.BufferAttribute(new Float32Array(SPARKS * 3), 3);
    this.size = new THREE.BufferAttribute(new Float32Array(SPARKS), 1);
    g.setAttribute('position', this.position);
    g.setAttribute('color', this.color);
    g.setAttribute('size', this.size);
    const points = (size) => new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, vertexColors: true, uniforms: { uScale: { value: size } },
      vertexShader: 'attribute float size; uniform float uScale; varying vec3 vC; void main() { vC = color; vec4 m = modelViewMatrix * vec4(position, 1.0); gl_PointSize = size * uScale / -m.z; gl_Position = projectionMatrix * m; }',
      fragmentShader: 'varying vec3 vC; void main() { float d = length(gl_PointCoord - 0.5) * 2.0; float a = pow(max(0.0, 1.0 - d), 2.2); gl_FragColor = vec4(vC * a, a); }'
    });
    this.material = points(900);
    this.cloud = new THREE.Points(g, this.material);
    this.cloud.frustumCulled = false;
    this.cloud.renderOrder = 4;
    scene.add(this.cloud);

    this.chips = Array.from({ length: CHIPS }, () => ({ life: 0, p: new THREE.Vector3(), v: new THREE.Vector3(), r: new THREE.Euler(), s: 0, home: false }));
    this.chipAt = 0;
    this.chipMesh = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), new THREE.MeshStandardMaterial({ roughness: 0.85, flatShading: true }), CHIPS);
    this.shardMesh = new THREE.InstancedMesh(new THREE.OctahedronGeometry(1, 0).scale(0.45, 1.3, 0.45), new THREE.MeshStandardMaterial({ roughness: 0.15, flatShading: true, emissive: 0xffffff, emissiveIntensity: 0.25 }), CHIPS);
    this.shards = this.chips.map(() => ({ life: 0, p: new THREE.Vector3(), v: new THREE.Vector3(), r: new THREE.Euler(), s: 0 }));
    this.shardAt = 0;
    for (const mesh of [this.chipMesh, this.shardMesh]) {
      mesh.frustumCulled = false;
      for (let i = 0; i < CHIPS; i++) {
        mesh.setMatrixAt(i, new THREE.Matrix4().makeScale(0, 0, 0));
        mesh.setColorAt(i, new THREE.Color(0x3a332c));
      }
      scene.add(mesh);
    }

    const dust = new THREE.BufferGeometry();
    const seeds = new Float32Array(1400 * 3);
    for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random() * 14;
    dust.setAttribute('position', new THREE.BufferAttribute(seeds, 3));
    this.dustUniforms = { uTime: { value: 0 }, uEye: { value: new THREE.Vector3() }, uScale: { value: 900 } };
    this.dust = new THREE.Points(dust, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: this.dustUniforms,
      vertexShader: `uniform float uTime; uniform vec3 uEye; uniform float uScale; varying float vA;
        void main() {
          vec3 p = position + vec3(sin(uTime * 0.13 + position.y) * 0.8, uTime * 0.06, cos(uTime * 0.11 + position.x) * 0.8);
          p = mod(p - uEye + 7.0, 14.0) - 7.0 + uEye;
          vec4 m = viewMatrix * vec4(p, 1.0);
          float d = -m.z;
          vA = smoothstep(7.0, 3.0, d) * smoothstep(0.3, 1.2, d) * (0.4 + 0.6 * sin(position.x * 9.0 + uTime));
          gl_PointSize = 0.022 * uScale / max(d, 0.1);
          gl_Position = projectionMatrix * m;
        }`,
      fragmentShader: 'varying float vA; void main() { float d = length(gl_PointCoord - 0.5) * 2.0; gl_FragColor = vec4(vec3(1.0, 0.86, 0.68) * max(0.0, 1.0 - d) * max(vA, 0.0) * 0.42, 1.0); }'
    }));
    this.dust.frustumCulled = false;
    scene.add(this.dust);

    this.beamUniforms = { uTime: { value: 0 }, uColor: { value: new THREE.Color() }, uPower: { value: 0 } };
    this.beam = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 10, 1, true).rotateX(Math.PI / 2).translate(0, 0, 0.5), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: this.beamUniforms,
      vertexShader: 'varying float vZ; varying vec3 vN; varying vec3 vV; void main() { vZ = position.z; vec4 m = modelViewMatrix * vec4(position, 1.0); vN = normalMatrix * normal; vV = -m.xyz; gl_Position = projectionMatrix * m; }',
      fragmentShader: `uniform float uTime; uniform vec3 uColor; uniform float uPower; varying float vZ; varying vec3 vN; varying vec3 vV;
        void main() {
          float c = pow(abs(dot(normalize(vN), normalize(vV))), 3.0);
          float w = 0.7 + 0.3 * sin(vZ * 34.0 - uTime * 42.0);
          gl_FragColor = vec4((uColor * 1.6 + vec3(c * c * 0.9)) * c * w * uPower, 1.0);
        }`
    }));
    this.beam.visible = false;
    this.beam.frustumCulled = false;
    this.beam.renderOrder = 4;
    scene.add(this.beam);
  }

  resize(height, fov) {
    const scale = height / (2 * Math.tan((fov * Math.PI) / 360));
    this.material.uniforms.uScale.value = scale;
    this.dustUniforms.uScale.value = scale;
  }

  spark(p, n, color, count, speed, size = 0.09, fall = 5) {
    for (let i = 0; i < count; i++) {
      const s = this.sparks[this.sparkAt];
      const k = this.sparkAt;
      this.sparkAt = (this.sparkAt + 1) % SPARKS;
      s.x = p.x;
      s.y = p.y;
      s.z = p.z;
      s.vx = (n.x + (Math.random() - 0.5) * 1.8) * speed * Math.random();
      s.vy = (n.y + (Math.random() - 0.5) * 1.8) * speed * Math.random() + 0.6;
      s.vz = (n.z + (Math.random() - 0.5) * 1.8) * speed * Math.random();
      s.span = s.life = 0.35 + Math.random() * 0.6;
      s.fall = fall;
      s.size = size * (0.5 + Math.random());
      s.color = color;
      this.color.setXYZ(k, color.r, color.g, color.b);
    }
  }

  chip(p, n, count) {
    for (let i = 0; i < count; i++) {
      const k = this.chipAt;
      const c = this.chips[k];
      this.chipAt = (k + 1) % CHIPS;
      c.life = 0.7 + Math.random() * 0.7;
      c.p.copy(p);
      c.v.set(n.x + Math.random() - 0.5, n.y + Math.random() * 0.8, n.z + Math.random() - 0.5).multiplyScalar(1.5 + Math.random() * 2.6);
      c.s = 0.025 + Math.random() * Math.random() * 0.11;
      this.chipMesh.setColorAt(k, new THREE.Color().setHSL(0.07 + Math.random() * 0.04, 0.25, 0.1 + Math.random() * 0.14));
    }
    this.chipMesh.instanceColor.needsUpdate = true;
  }

  shard(p, color, count) {
    for (let i = 0; i < count; i++) {
      const k = this.shardAt;
      const c = this.shards[k];
      this.shardAt = (k + 1) % CHIPS;
      c.life = 1.3 + Math.random() * 0.4;
      c.p.copy(p).add(new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(0.7));
      c.v.set(Math.random() - 0.5, Math.random() * 0.9, Math.random() - 0.5).multiplyScalar(5);
      c.s = 0.05 + Math.random() * 0.09;
      this.shardMesh.setColorAt(k, color);
    }
    this.shardMesh.instanceColor.needsUpdate = true;
  }

  fire(from, to, color, power) {
    this.beam.visible = power > 0.01;
    if (!this.beam.visible) return;
    this.beam.position.copy(from);
    this.beam.lookAt(to);
    const w = 0.012 + Math.random() * 0.006;
    this.beam.scale.set(w, w, from.distanceTo(to));
    this.beamUniforms.uColor.value.copy(color);
    this.beamUniforms.uPower.value = power;
  }

  update(dt, time, eye) {
    this.dustUniforms.uTime.value = time;
    this.dustUniforms.uEye.value.copy(eye);
    this.beamUniforms.uTime.value = time;
    for (let i = 0; i < SPARKS; i++) {
      const s = this.sparks[i];
      if (s.life <= 0) {
        this.size.setX(i, 0);
        continue;
      }
      s.life -= dt;
      s.vy -= s.fall * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.z += s.vz * dt;
      this.position.setXYZ(i, s.x, s.y, s.z);
      this.size.setX(i, s.size * Math.max(0, s.life / s.span));
    }
    this.position.needsUpdate = this.size.needsUpdate = this.color.needsUpdate = true;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    const pull = new THREE.Vector3();
    for (const [items, mesh, home] of [[this.chips, this.chipMesh, false], [this.shards, this.shardMesh, true]]) {
      let live = false;
      for (let i = 0; i < CHIPS; i++) {
        const c = items[i];
        if (c.life <= -1) continue;
        live = true;
        c.life -= dt;
        if (home && c.life < 1) {
          pull.set(eye.x, eye.y - 0.5, eye.z).sub(c.p);
          if (pull.length() < 0.5) c.life = 0;
          c.v.lerp(pull.normalize().multiplyScalar(13), Math.min(1, dt * 6));
        } else {
          c.v.y -= (home ? 3 : 10) * dt;
        }
        c.p.addScaledVector(c.v, dt);
        c.r.x += dt * 5;
        c.r.y += dt * 7;
        q.setFromEuler(c.r);
        scale.setScalar(c.life > 0 ? c.s * Math.min(1, c.life * 4) : 0);
        if (c.life <= 0) c.life = -1;
        m.compose(c.p, q, scale);
        mesh.setMatrixAt(i, m);
      }
      if (live) mesh.instanceMatrix.needsUpdate = true;
    }
  }
}
