import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { createRandom } from '../../sim/math.js';
import { EYE_HEIGHT } from '../../sim/simulation.js';
import { createRockTexture, createRockMaterial, Cave } from './rock.js';
import { Crystals, COLORS } from './crystals.js';
import { createLake, createShaft, createMonolith, createMushrooms } from './scenery.js';
import { Effects } from './effects.js';
import { createTool } from './tool.js';

const FOV = 74;
const AMBER = new THREE.Color(0xffa85c);
const SETTINGS = {
  high: { ratio: 2, samples: 4, bloom: 1, shadow: 1024 },
  medium: { ratio: 1.25, samples: 2, bloom: 0.6, shadow: 512 },
  low: { ratio: 0.8, samples: 0, bloom: 0, shadow: 0 }
};

const GRADE = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uTime; varying vec2 vUv;
    void main() {
      vec2 c = vUv - 0.5;
      float r = dot(c, c);
      vec3 k = vec3(texture2D(tDiffuse, vUv + c * r * 0.006).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv - c * r * 0.006).b);
      float l = dot(k, vec3(0.2126, 0.7152, 0.0722));
      k = mix(vec3(l), k, 1.12);
      k += vec3(-0.006, 0.004, 0.012) * (1.0 - l);
      k *= 1.0 - smoothstep(0.12, 0.62, r) * 0.55;
      k += (fract(sin(dot(gl_FragCoord.xy + uTime * 60.0, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) * 0.018;
      gl_FragColor = vec4(k, 1.0);
    }`
};

export class Stage {
  constructor(canvas, quality) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.95;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.autoUpdate = false;
    this.rig = new THREE.Group();
    this.gaze = { eye: new THREE.Vector3(), forward: new THREE.Vector3() };
    this.camera = new THREE.PerspectiveCamera(FOV, 1, 0.05, 70);
    this.camera.rotation.order = 'YXZ';
    this.rockTexture = createRockTexture();
    this.walk = 0;
    this.turn = new THREE.Vector2();
    this.pulse = null;
    this.power = 0;
    this.armed = false;
    this.time = 0;
    this.scale = 1;
    this.pace = 16;
    this.checked = 0;
    this.setQuality(quality);
    window.addEventListener('resize', () => this.resize());
  }

  setQuality(name) {
    this.settings = SETTINGS[name] ?? SETTINGS.high;
    if (this.scene) this.compose();
  }

  load(sim) {
    this.sim = sim;
    const random = createRandom(sim.world.seed ^ 0x1234567);
    if (this.scene) this.release();
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x05161b);
    this.scene.fog = new THREE.FogExp2(0x061a20, 0.034);
    this.rig.add(this.camera);
    this.scene.add(this.rig);

    const target = new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    this.probe = new THREE.CubeCamera(0.2, 60, target);
    this.probe.position.set(24, 8.5, 24);
    const environment = target.texture;

    const rock = createRockMaterial(this.rockTexture);
    this.rockUniforms = rock.uniforms;
    this.cave = new Cave(sim.world.density, rock.material);
    this.crystals = new Crystals(sim.world.deposits, environment, random);
    this.lake = createLake(sim.world.density, environment);
    this.shaft = createShaft();
    this.monolith = createMonolith(environment, random);
    this.mushrooms = createMushrooms(sim.world, random);
    this.effects = new Effects(this.scene);
    this.tool = createTool(environment);
    this.scene.add(this.cave.group, this.crystals.group, this.lake.mesh, this.shaft.group, this.monolith.mesh, this.mushrooms.group);

    this.scene.add(new THREE.HemisphereLight(0x4f8f9c, 0x4a3226, 0.85));
    this.sky = new THREE.SpotLight(0xa9ecff, 330, 34, 0.62, 0.9, 1.6);
    this.sky.position.set(24, 21, 24);
    this.sky.target.position.set(24, 4, 24);
    this.scene.add(this.sky, this.sky.target);
    const pool = new THREE.PointLight(0x55d8d6, 30, 26, 1.45);
    pool.position.set(24, 10.5, 24);
    this.scene.add(pool);
    this.lamp = new THREE.PointLight(0xffb878, 11, 18, 1.5);
    this.camera.add(this.lamp, this.tool.group);
    this.lamp.position.set(0.35, 0.05, 0.1);
    this.spark = new THREE.PointLight(0xffa85c, 0, 7, 1.8);
    this.scene.add(this.spark);

    this.pulse = null;
    this.power = 0;
    this.compose();
    this.place(sim.player, 1);
    this.previous = { ...sim.player };
    this.renderProbe();
  }

  release() {
    this.scene.traverse((o) => {
      o.geometry?.dispose();
      for (const m of [o.material].flat()) m?.dispose();
      if (o.isInstancedMesh) o.dispose();
    });
    this.camera.clear();
    this.probe.renderTarget.dispose();
  }

  renderProbe() {
    const visible = this.lake.mesh.visible;
    this.lake.mesh.visible = false;
    this.camera.visible = false;
    this.probe.update(this.renderer, this.scene);
    this.camera.visible = true;
    this.lake.mesh.visible = visible;
  }

  compose() {
    const s = this.settings;
    this.composer?.dispose();
    const target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: s.samples });
    this.composer = new EffectComposer(this.renderer, target);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    if (s.bloom) {
      this.bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.24, 0.6, 0.92);
      this.composer.addPass(this.bloom);
    }
    this.composer.addPass(new OutputPass());
    this.grade = new ShaderPass(GRADE);
    this.composer.addPass(this.grade);
    this.sky.castShadow = s.shadow > 0;
    if (s.shadow) {
      this.sky.shadow.map?.dispose();
      this.sky.shadow.map = null;
      this.sky.shadow.mapSize.set(s.shadow, s.shadow);
      this.sky.shadow.bias = -0.002;
      this.sky.shadow.normalBias = 0.08;
      this.renderer.shadowMap.needsUpdate = true;
    }
    this.resize();
  }

  get immersed() {
    return this.renderer.xr.isPresenting;
  }

  async immerse(session) {
    this.renderer.xr.enabled = true;
    this.renderer.xr.setReferenceSpaceType('local-floor');
    this.rig.rotation.y = this.camera.rotation.y;
    this.heading = this.rig.rotation.y;
    await this.renderer.xr.setSession(session);
  }

  surface() {
    this.renderer.xr.enabled = false;
    this.rig.position.set(0, 0, 0);
    this.rig.rotation.set(0, 0, 0);
    this.camera.scale.set(1, 1, 1);
    this.camera.fov = FOV;
    this.resize();
  }

  sight() {
    const source = this.immersed ? this.renderer.xr.getCamera() : this.camera;
    const m = source.matrixWorld.elements;
    this.gaze.eye.set(m[12], m[13], m[14]);
    this.gaze.forward.set(-m[8], -m[9], -m[10]).normalize();
    return this.gaze;
  }

  adapt(dt) {
    if (this.immersed) return;
    this.pace += (dt * 1000 - this.pace) * 0.04;
    this.checked += dt;
    if (this.checked < 2.5) return;
    this.checked = 0;
    const scale = this.pace > 24 ? Math.max(0.6, this.scale - 0.1) : this.pace < 13 ? Math.min(1, this.scale + 0.1) : this.scale;
    if (scale === this.scale) return;
    this.scale = scale;
    this.resize();
  }

  resize() {
    if (this.immersed) return;
    const w = window.innerWidth;
    const h = window.innerHeight;
    const ratio = Math.min(window.devicePixelRatio * (this.settings.ratio < 1 ? this.settings.ratio : 1), this.settings.ratio) * this.scale;
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(w, h, false);
    this.composer?.setPixelRatio(ratio);
    this.composer?.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.effects?.resize(h * ratio, FOV);
  }

  place(p) {
    this.camera.position.set(p.x, p.y + EYE_HEIGHT, p.z);
    this.camera.rotation.set((p.pitch / 65536) * Math.PI * 2, (p.yaw / 65536) * Math.PI * 2, 0);
  }

  remember() {
    const p = this.sim.player;
    this.previous = { x: p.x, y: p.y, z: p.z };
  }

  handle(events) {
    for (const e of events) {
      if (e.type === 'carve') {
        this.cave.touch(e);
        this.mushrooms.prune(e);
        const at = new THREE.Vector3(e.x, e.y, e.z);
        const n = this.camera.position.clone().sub(at).normalize();
        at.addScaledVector(n, 0.6);
        this.effects.chip(at, n, 5);
        this.effects.spark(at, n, new THREE.Color(0.32, 0.22, 0.14), 6, 1.6, 0.34, 0.8);
      } else if (e.type === 'crack' || e.type === 'shatter') {
        const d = this.sim.world.deposits[e.deposit];
        const at = new THREE.Vector3(d.x, d.y, d.z);
        const n = new THREE.Vector3(d.nx, d.ny, d.nz);
        const big = e.type === 'shatter';
        this.effects.shard(at, COLORS[d.kind], big ? 26 : 7);
        this.effects.spark(at, n, COLORS[d.kind], big ? 90 : 26, big ? 6 : 4, 0.13, 3);
        if (big) this.crystals.shatter(e.deposit);
        else this.crystals.crack(e.deposit);
      } else if (e.type === 'pulse') {
        this.pulse = { x: this.camera.position.x, y: this.camera.position.y, z: this.camera.position.z, age: 0, radius: 0 };
      }
    }
  }

  frame(dt, blend, active, extra) {
    this.adapt(dt);
    this.tool.group.visible = this.armed;
    this.time += dt;
    const t = this.time;
    const p = this.sim.player;
    const q = this.previous;
    const x = q.x + (p.x - q.x) * blend;
    const y = q.y + (p.y - q.y) * blend;
    const z = q.z + (p.z - q.z) * blend;
    const speed = Math.hypot(p.vx, p.vz);
    if (p.grounded) this.walk += speed * dt * 1.9;
    const bob = p.grounded ? Math.sin(this.walk * 2) * 0.022 * Math.min(1, speed / 4) : 0;
    if (this.immersed) {
      this.rig.position.set(x, y, z);
      this.rig.rotation.y = this.heading;
      this.ambience(dt, t, this.sight().eye);
      this.renderer.render(this.scene, this.camera);
      return;
    }
    this.camera.position.set(x, y + EYE_HEIGHT + bob, z);
    const yaw = ((p.yaw + extra[0]) / 65536) * Math.PI * 2;
    const pitch = ((p.pitch + extra[1]) / 65536) * Math.PI * 2;
    const last = this.camera.rotation;
    let dy = yaw - last.y;
    dy -= Math.round(dy / (Math.PI * 2)) * Math.PI * 2;
    this.turn.set(THREE.MathUtils.clamp(dy / Math.max(dt, 0.004) * -0.12, -1, 1), THREE.MathUtils.clamp((pitch - last.x) / Math.max(dt, 0.004) * -0.12, -1, 1));
    this.camera.rotation.set(Math.max(-1.52, Math.min(1.52, pitch)), yaw, 0);
    this.camera.updateMatrixWorld();

    if (this.cave.flush()) this.renderer.shadowMap.needsUpdate = true;

    if (this.pulse) {
      this.pulse.age += dt;
      this.pulse.radius = this.pulse.age * 11;
      this.rockUniforms.uPulse.value.set(this.pulse.x, this.pulse.y, this.pulse.z, this.pulse.radius < 19 ? this.pulse.radius : -1);
      if (this.pulse.age > 5) this.pulse = null;
    }

    const aim = this.sim.state.aim;
    this.crystals.update(dt, t, this.camera.position, this.camera, { deposit: aim.deposit, onCore: aim.onCore, active }, this.pulse);
    this.tool.update(dt, t, active, this.turn, this.walk);
    this.tool.group.updateMatrixWorld(true);

    this.power += ((active && aim.kind !== 'none' ? 1 : 0) - this.power) * Math.min(1, dt * 16);
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
    const hit = this.camera.position.clone().addScaledVector(forward, aim.distance);
    const color = aim.kind === 'deposit' ? COLORS[this.sim.world.deposits[aim.deposit].kind] : AMBER;
    this.effects.fire(this.tool.muzzle.getWorldPosition(new THREE.Vector3()), hit, color, this.power * (aim.onCore ? 1.5 : 0.85));
    this.spark.position.copy(hit).addScaledVector(forward, -0.35);
    this.spark.color.copy(color);
    this.spark.intensity = this.power * (aim.onCore ? 4 : 2.5) * (0.8 + Math.random() * 0.4);
    if (active && aim.kind !== 'none' && Math.random() < dt * 60) {
      this.effects.spark(hit.addScaledVector(forward, -0.05), forward.clone().negate(), color, aim.onCore ? 4 : 2, 2.6, 0.06);
    }
    this.ambience(dt, t, this.camera.position);
    this.grade.uniforms.uTime.value = t % 10;
    this.composer.render(dt);
  }

  ambience(dt, t, eye) {
    this.lamp.intensity = 11 + Math.sin(t * 9) * 0.25 + Math.sin(t * 23) * 0.18;
    this.effects.update(dt, t, eye);
    this.rockUniforms.uTime.value = t;
    this.lake.uniforms.uTime.value = t;
    this.lake.uniforms.uLamp.value.copy(eye);
    this.shaft.uniforms.uTime.value = t;
    this.mushrooms.uniforms.uTime.value = t;
  }
}
