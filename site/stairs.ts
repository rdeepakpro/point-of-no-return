import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { Look } from './run.js';

/** One full turn of the well. Only the turns near the camera are drawn: the rest is lost in the dark. */
const turn = 48;
const tread = 0.3, rise = 0.17, flight = 12, half = 3.4, inner = 1.8;
const models: Record<Look, string> = {
  SAFE: 'step_safe', DRIFT: 'step_safe', BROKEN: 'step_broken', LOSSY: 'step_lossy', UNTESTED: 'step_untested',
  POINT_OF_NO_RETURN: 'step_safe', full: 'step_full', partial: 'step_partial',
};
const hidden = new THREE.Matrix4().makeScale(0, 0, 0);
const up = new THREE.Vector3(0, 1, 0);

/** Where step i sits: flights run clockwise around a square well, newest at the top. */
function place(i: number, look: Look = 'SAFE') {
  const f = Math.floor(i / flight), k = i % flight;
  const m = new THREE.Matrix4().makeRotationY(f * Math.PI / 2)
    .multiply(new THREE.Matrix4().makeTranslation(-half, -i * rise, -inner + (k + 1) * tread));
  if (look === 'DRIFT') m.multiply(new THREE.Matrix4().makeRotationZ(-0.1)).multiply(new THREE.Matrix4().makeRotationX(0.13));
  return m;
}

function plaster(depth: number) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const g = canvas.getContext('2d');
  if (!g) throw new Error('No canvas');
  g.fillStyle = '#d8cfb9';
  g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 2600; i++) {
    const s = 1 + Math.random() * 26;
    g.fillStyle = `rgba(${Math.random() < 0.5 ? '90,80,60' : '255,250,235'},${Math.random() * 0.035})`;
    g.fillRect(Math.random() * 512, Math.random() * 512, s, s * (0.4 + Math.random() * 2.4));
  }
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(2, depth / 3.4);
  return t;
}

/** The painted band that follows every flight, as in an old public stairwell. */
function dado(count: number) {
  const points: number[] = [], normals: number[] = [];
  const quad = (a: number[], b: number[], c: number[], d: number[], n: THREE.Vector3) => {
    for (const p of [a, b, c, a, c, d]) points.push(...p);
    for (let i = 0; i < 6; i++) normals.push(n.x, n.y, n.z);
  };
  const flights = Math.ceil(count / flight), high = 1.15, low = 0.32, x = -half + 0.006;
  for (let f = 0; f < flights; f++) {
    const turn = new THREE.Matrix4().makeRotationY(f * Math.PI / 2);
    const p = (y: number, z: number) => new THREE.Vector3(x, y, z).applyMatrix4(turn).toArray();
    const y0 = -f * flight * rise, y1 = y0 - flight * rise;
    const n = new THREE.Vector3(1, 0, 0).applyMatrix4(turn);
    quad(p(y0 - low, -inner), p(y1 - low, inner), p(y1 + high, inner), p(y0 + high, -inner), n);
    quad(p(y0 - low, -half), p(y0 - low, -inner), p(y0 + high, -inner), p(y0 + high, -half), n);
    quad(p(y1 - low, inner), p(y1 - low, half), p(y1 + high, half), p(y1 + high, inner), n);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  return g;
}

export class Stairs {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(52, 1, 0.1, 120);
  private readonly sets = new Map<string, THREE.InstancedMesh[]>();
  private readonly lamp = new THREE.Group();
  private readonly glow = new THREE.PointLight('#ffcf96', 19, 15, 1.6);
  private readonly falls = new Map<number, number>();
  private readonly target = new THREE.Vector3();
  private readonly eye = new THREE.Vector3();
  private readonly look = new THREE.Vector3();
  private shown: (Look | undefined)[] = [];
  private lampAt = 0;
  private slow = 0;
  private readonly drawn = new THREE.Vector3(0, 99, 0);
  private readonly drawnLook = new THREE.Vector3();
  private dirty = true;
  private readonly lit = new THREE.Vector3(0, 99, 0);
  focus = 0;
  overview = false;
  scanning = true;

  private constructor(private readonly canvas: HTMLCanvasElement, private readonly count: number) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'low-power' });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
  }

  static async load(canvas: HTMLCanvasElement, count: number) {
    const stairs = new Stairs(canvas, count);
    const { scene } = await new GLTFLoader().loadAsync('assets/staircase.glb');
    stairs.build(scene);
    return stairs;
  }

  private build(assets: THREE.Group) {
    const { scene, count } = this;
    const depth = count * rise + 14;
    scene.background = new THREE.Color('#0b1613');
    scene.fog = new THREE.FogExp2('#0b1613', 0.062);
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environmentIntensity = 0.16;
    pmrem.dispose();
    scene.add(new THREE.HemisphereLight('#cfe6d8', '#24261c', 0.6));

    const wall = new THREE.MeshStandardMaterial({ map: plaster(depth), roughness: 0.95 });
    const paint = new THREE.MeshStandardMaterial({ color: '#3f8f73', roughness: 0.4 });
    for (let s = 0; s < 4; s++) {
      const w = new THREE.Mesh(new THREE.PlaneGeometry(half * 2, depth), wall);
      w.position.set(-half, -depth / 2 + 6, 0).applyAxisAngle(up, s * Math.PI / 2);
      w.rotation.y = Math.PI / 2 + s * Math.PI / 2;
      w.receiveShadow = true;
      scene.add(w);
    }
    const band = new THREE.Mesh(dado(count), paint);
    paint.side = THREE.DoubleSide;
    band.receiveShadow = true;
    scene.add(band);

    for (const name of new Set(Object.values(models))) this.sets.set(name, this.instances(assets, name, count));
    this.landings();
    this.lights(assets);

    const lamp = assets.getObjectByName('lamp');
    if (lamp) this.lamp.add(lamp.clone());
    this.glow.position.set(0, 0.42, 0);
    this.glow.castShadow = true;
    this.glow.shadow.mapSize.set(512, 512);
    this.glow.shadow.bias = -0.004;
    this.glow.shadow.normalBias = 0.03;
    this.lamp.add(this.glow);
    scene.add(this.lamp);

    const door = assets.getObjectByName('door')?.clone();
    if (door) {
      // The way in, above the newest step. It opens forward only.
      door.position.set(-half + 0.85, 0.17, -half + 0.12);
      scene.add(door);
    }
    this.show([]);
    this.lampAt = 0;
    this.pose(1);
  }

  private instances(assets: THREE.Group, name: string, count: number) {
    const made: THREE.InstancedMesh[] = [];
    const turns = Math.ceil(count / turn);
    assets.getObjectByName(name)?.traverse(o => {
      if (!(o instanceof THREE.Mesh)) return;
      for (let t = 0; t < turns; t++) {
        const mesh = new THREE.InstancedMesh(o.geometry as THREE.BufferGeometry, o.material as THREE.Material, turn);
        for (let i = 0; i < turn; i++) mesh.setMatrixAt(i, hidden);
        mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, -(t + 0.5) * turn * rise, 0), 7);
        mesh.castShadow = mesh.receiveShadow = true;
        mesh.userData.turn = t;
        this.scene.add(mesh);
        made.push(mesh);
      }
    });
    return made;
  }

  private landings() {
    const flights = Math.ceil(this.count / flight) + 1, size = half - inner;
    const stone = new THREE.MeshStandardMaterial({ color: '#cfc6b0', roughness: 0.7 });
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(size, rise, size), stone, flights);
    for (let f = 0; f < flights; f++) {
      // The corner before flight f, level with its first step.
      mesh.setMatrixAt(f, new THREE.Matrix4().makeRotationY(f * Math.PI / 2)
        .multiply(new THREE.Matrix4().makeTranslation(-half + size / 2, -f * flight * rise + rise / 2, -inner - size / 2)));
    }
    mesh.castShadow = mesh.receiveShadow = true;
    this.scene.add(mesh);
  }

  private lights(assets: THREE.Group) {
    const source = assets.getObjectByName('bulkhead');
    if (!source) return;
    for (let f = 1; f * flight < this.count; f += 3) {
      const o = source.clone();
      o.position.set(-half + 0.01, -(f * flight + 6) * rise + 2.05, 0).applyAxisAngle(up, f * Math.PI / 2);
      o.rotation.y = f * Math.PI / 2 + Math.PI / 2;
      this.scene.add(o);
    }
  }

  /** Draw exactly these steps. A step that has just turned to brass drops into place. */
  show(looks: (Look | undefined)[], animate = false) {
    for (let i = 0; i < this.count; i++) {
      const before = this.shown[i], now = looks[i];
      if (before === now) continue;
      if (before) for (const m of this.sets.get(models[before]) ?? []) this.put(m, i, hidden);
      if (now) {
        for (const m of this.sets.get(models[now]) ?? []) this.put(m, i, place(i, now));
        if (animate) this.falls.set(i, 1);
      }
      this.shown[i] = now;
      this.lit.set(0, 99, 0);
    }
  }
  private put(mesh: THREE.InstancedMesh, i: number, m: THREE.Matrix4) {
    if (mesh.userData.turn !== Math.floor(i / turn)) return;
    mesh.setMatrixAt(i % turn, m);
    mesh.instanceMatrix.needsUpdate = true;
  }
  private settle(dt: number) {
    for (const [i, left] of this.falls) {
      const now = Math.max(0, left - dt * 1.7), look = this.shown[i];
      if (now) this.falls.set(i, now); else this.falls.delete(i);
      if (!look) continue;
      const m = place(i, look).premultiply(new THREE.Matrix4().makeTranslation(0, now ** 3 * 1.1, 0));
      for (const mesh of this.sets.get(models[look]) ?? []) this.put(mesh, i, m);
    }
  }

  private pose(ease: number) {
    this.lampAt += (this.focus - this.lampAt) * ease;
    const i = Math.min(this.count - 1, Math.max(0, this.lampAt));
    const angle = Math.floor(i / flight) * Math.PI / 2;
    const along = -inner + (i % flight + 0.5) * tread;
    this.target.set(-half + 0.42, -i * rise, along).applyAxisAngle(up, angle);
    this.lamp.position.lerp(this.target, Math.min(1, ease * 2.4));
    const middle = new THREE.Vector3(-half + 0.9, -i * rise - 0.15, along).applyAxisAngle(up, angle);
    const eye = this.scanning ? new THREE.Vector3(1.3, -i * rise + 5.2, along * 0.3 + 1).applyAxisAngle(up, angle)
      : new THREE.Vector3(0.75, -i * rise + 1.75, along * 0.5 + 1.15).applyAxisAngle(up, angle);
    if (this.overview) {
      eye.set(0.5, 3.6, 0.5);
      middle.set(-0.35, -30, -0.35);
    }
    const at = Math.floor(-this.eye.y / rise / turn);
    for (const set of this.sets.values()) for (const m of set) m.visible = Math.abs((m.userData.turn as number) - at - 0.8) < 2;
    this.eye.lerp(eye, ease);
    this.look.lerp(middle, ease);
    this.camera.position.copy(this.eye);
    this.camera.lookAt(this.look);
  }

  /** On a busy machine, give up sharpness before smoothness. */
  private adapt(dt: number) {
    this.slow = this.slow * 0.9 + (dt > 0.045 ? 0.1 : 0);
    const now = this.renderer.getPixelRatio();
    if (this.slow < 0.8 || now <= 0.6) return;
    this.renderer.setPixelRatio(Math.max(0.6, now * 0.8));
    this.slow = 0;
    this.dirty = true;
  }

  frame(dt: number, still: boolean) {
    this.adapt(dt);
    const { clientWidth: w, clientHeight: h } = this.canvas;
    const size = this.renderer.getSize(new THREE.Vector2());
    if (size.x !== w || size.y !== h) {
      this.dirty = true;
      this.renderer.setSize(w, h, false);
      this.camera.aspect = w / h;
      // The card and title sit on the left, so move the subject right on wide screens.
      // On narrow ones the card is below it, so move the subject up.
      this.camera.setViewOffset(w, h, w > 800 ? -w * 0.13 : 0, w > 800 ? 0 : h * 0.13, w, h);
      this.camera.updateProjectionMatrix();
    }
    this.settle(dt);
    this.pose(still ? 1 : 1 - Math.exp(-dt * 2.3));
    // Shadows change only when the lamp or a step moves.
    if (this.falls.size || this.lit.distanceTo(this.lamp.position) > 0.02) {
      this.renderer.shadowMap.needsUpdate = true;
      this.lit.copy(this.lamp.position);
      this.dirty = true;
    }
    // Draw nothing while nothing moves: this page may share a machine with a working crew.
    if (!this.dirty && this.drawn.distanceTo(this.eye) < 0.001 && this.drawnLook.distanceTo(this.look) < 0.002) return;
    this.dirty = false;
    this.drawn.copy(this.eye);
    this.drawnLook.copy(this.look);
    this.renderer.render(this.scene, this.camera);
  }
}
