import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { Look } from './run.js';

/** One full turn of the well. Only the turns near the camera are drawn: the rest is lost in the haze. */
const turn = 48;
const tread = 0.3, rise = 0.17, flight = 12, half = 3.4, inner = 1.8;
const models: Record<Look, string> = {
  SAFE: 'step_safe', DRIFT: 'step_safe', BROKEN: 'step_broken', LOSSY: 'step_lossy', UNTESTED: 'step_untested',
  POINT_OF_NO_RETURN: 'step_safe', full: 'step_full', partial: 'step_partial',
};
/** Sound steps are white. Colour is kept for what went wrong and what was put right. */
const tints: Record<string, Record<string, string>> = {
  step_safe: { terrazzo: '#f7faff', iron: '#b9cdea' },
  step_broken: { terrazzo: '#ff4d3a', aggregate: '#e23a29', steel: '#c22a1c' },
  step_lossy: { terrazzo: '#ffc2b4', aggregate: '#ff7f69', steel: '#e0503c', iron: '#ee9a88' },
  step_untested: { formwork: '#a9c1e2' },
  step_full: { terrazzo: '#f7faff', aggregate: '#d5e2f4', brass: '#ffb21e', iron: '#c98200' },
  step_partial: { terrazzo: '#f7faff', aggregate: '#d5e2f4', brass: '#ffb21e' },
  door: { 'door-paint': '#1070f8', iron: '#ffffff', brass: '#ffb21e' },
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

/** The beam that carries the outer end of every step, all the way down. */
function stringer(count: number) {
  const points: number[] = [], thick = 0.14, high = 0.05, low = 0.42;
  const flights = Math.ceil(count / flight), far = half + thick;
  for (let f = 0; f < flights; f++) {
    const m = new THREE.Matrix4().makeRotationY(f * Math.PI / 2);
    const y0 = -f * flight * rise, y1 = y0 - flight * rise;
    // The line it follows: along the landing, down the flight, along the next landing.
    const line: [number, number, number][] = [[y0, -half, -far], [y0, -inner, -inner], [y1, inner, inner], [y1, half, far]];
    for (let i = 0; i < 3; i++) {
      const a = line[i], b = line[i + 1];
      if (!a || !b) continue;
      const at = (l: [number, number, number], outside: boolean, top: boolean) =>
        new THREE.Vector3(outside ? -far : -half, l[0] + (top ? high : -low), outside ? l[2] : l[1]).applyMatrix4(m).toArray();
      const quad = (p: number[], q: number[], u: number[], v: number[]) => points.push(...p, ...q, ...u, ...p, ...u, ...v);
      quad(at(a, true, true), at(a, true, false), at(b, true, false), at(b, true, true));
      quad(at(a, false, true), at(b, false, true), at(b, false, false), at(a, false, false));
      quad(at(a, false, true), at(a, true, true), at(b, true, true), at(b, false, true));
      quad(at(a, false, false), at(b, false, false), at(b, true, false), at(a, true, false));
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  g.computeVertexNormals();
  return g;
}

export class Stairs {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(34, 1, 0.5, 160);
  private readonly sets = new Map<string, THREE.InstancedMesh[]>();
  private readonly sun = new THREE.DirectionalLight('#fffaf0', 2.9);
  private readonly falls = new Map<number, number>();
  private readonly eye = new THREE.Vector3();
  private readonly look = new THREE.Vector3();
  private readonly pin = new THREE.Vector3();
  private shown: (Look | undefined)[] = [];
  private at = 0;
  private angle = 0.6;
  private away = 1;
  private above = 0;
  private slow = 0;
  private readonly drawn = new THREE.Vector3(0, 99, 0);
  private readonly drawnLook = new THREE.Vector3();
  private dirty = true;
  private readonly lit = new THREE.Vector3(0, 99, 0);
  focus = 0;
  overview = false;
  scanning = true;

  private constructor(private readonly canvas: HTMLCanvasElement, private readonly count: number) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'low-power' });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1;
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
    scene.fog = new THREE.FogExp2('#dcecff', 0.024);
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environmentIntensity = 0.12;
    pmrem.dispose();
    scene.add(new THREE.HemisphereLight('#e4efff', '#2f7df0', 0.95));
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(1024, 1024);
    this.sun.shadow.bias = -0.0008;
    this.sun.shadow.normalBias = 0.03;
    this.sun.shadow.radius = 3;
    const box = this.sun.shadow.camera;
    box.left = box.bottom = -8;
    box.right = box.top = 8;
    box.far = 34;
    scene.add(this.sun, this.sun.target);

    const beam = new THREE.Mesh(stringer(count), new THREE.MeshStandardMaterial({ color: '#e9f1fc', roughness: 0.8, side: THREE.DoubleSide }));
    beam.castShadow = beam.receiveShadow = true;
    scene.add(beam);
    for (const name of new Set(Object.values(models))) this.sets.set(name, this.instances(assets, name, count));
    this.landings();

    const door = assets.getObjectByName('door')?.clone();
    if (door) {
      // The way in, above the newest step.
      door.traverse(o => { if (o instanceof THREE.Mesh) { o.material = this.tint('door', o.material as THREE.Material); o.castShadow = true; } });
      door.position.set(-half + 0.8, 0, -half + 0.12);
      scene.add(door);
    }
    this.show([]);
    this.at = this.focus = count - 1;
    this.pose(1, 0);
  }

  private tint(model: string, from: THREE.Material) {
    const color = tints[model]?.[from.name];
    return color ? new THREE.MeshStandardMaterial({ color, roughness: from.name === 'brass' ? 0.38 : 0.75 }) : from;
  }

  private instances(assets: THREE.Group, name: string, count: number) {
    const made: THREE.InstancedMesh[] = [];
    const turns = Math.ceil(count / turn);
    assets.getObjectByName(name)?.traverse(o => {
      if (!(o instanceof THREE.Mesh)) return;
      const material = this.tint(name, o.material as THREE.Material);
      for (let t = 0; t < turns; t++) {
        const mesh = new THREE.InstancedMesh(o.geometry as THREE.BufferGeometry, material, turn);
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
    const stone = new THREE.MeshStandardMaterial({ color: '#f7faff', roughness: 0.8 });
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(size, rise, size), stone, flights);
    for (let f = 0; f < flights; f++) {
      // The corner before flight f, level with its first step.
      mesh.setMatrixAt(f, new THREE.Matrix4().makeRotationY(f * Math.PI / 2)
        .multiply(new THREE.Matrix4().makeTranslation(-half + size / 2, -f * flight * rise - rise / 2, -inner - size / 2)));
    }
    mesh.castShadow = mesh.receiveShadow = true;
    this.scene.add(mesh);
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

  private pose(ease: number, dt: number) {
    this.at += (this.focus - this.at) * ease;
    const i = Math.min(this.count - 1, Math.max(0, this.at));
    const spot = (n: number) => new THREE.Vector3(-half + 0.8, -n * rise, -inner + (n % flight + 0.5) * tread)
      .applyAxisAngle(up, Math.floor(n / flight) * Math.PI / 2);
    this.pin.copy(spot(Math.round(this.focus)));

    // Circle slowly while the whole flight is being walked; otherwise come round to the step in hand by the short way.
    if (this.scanning) this.angle += dt * 0.22;
    else {
      const want = Math.PI - Math.floor(this.focus / flight) * Math.PI / 2 - 0.3;
      this.angle += Math.atan2(Math.sin(want - this.angle), Math.cos(want - this.angle)) * ease;
    }
    this.away += ((this.scanning ? 1 : 0) - this.away) * ease;
    this.above += ((this.overview ? 1 : 0) - this.above) * ease;
    const narrow = this.camera.aspect < 0.8 ? 1.25 : 1;
    const radius = (13.5 + this.away * 9) * narrow, high = (8 + this.away * 1.5) * narrow, y = -i * rise;
    this.eye.set(Math.cos(this.angle) * radius, y + high, Math.sin(this.angle) * radius);
    this.look.set(this.pin.x * 0.45 * (1 - this.away), y - 0.7, this.pin.z * 0.45 * (1 - this.away));
    if (this.above > 0.001) {
      const s = this.above * this.above * (3 - 2 * this.above);
      this.eye.lerp(new THREE.Vector3(0.4, 17, 0.9), s);
      this.look.lerp(new THREE.Vector3(0, -30, 0), s);
    }
    const middle = Math.floor(-(this.overview ? 0 : y) / rise / turn);
    for (const set of this.sets.values()) for (const m of set) m.visible = Math.abs((m.userData.turn as number) - middle) < 5;
    this.camera.position.copy(this.eye);
    this.camera.lookAt(this.look);
    const lit = this.overview ? 0 : y;
    this.sun.target.position.set(0, lit - 1, 0);
    this.sun.position.set(Math.cos(this.angle + 1.1) * 11, lit + 13, Math.sin(this.angle + 1.1) * 11);
  }

  /** Where the step in hand is on screen, in CSS pixels. */
  anchor() {
    const p = this.pin.clone().setY(this.pin.y + 0.3).project(this.camera);
    return { x: (p.x + 1) / 2 * this.canvas.clientWidth, y: (1 - p.y) / 2 * this.canvas.clientHeight };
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
      // The title sits on the left, so move the subject right on wide screens and down on narrow ones.
      this.camera.setViewOffset(w, h, w > 860 ? -w * 0.2 : 0, -h * 0.06, w, h);
      this.camera.updateProjectionMatrix();
    }
    this.settle(dt);
    this.pose(still ? 1 : 1 - Math.exp(-dt * 2.3), dt);
    // Shadows change only when the sun or a step moves.
    if (this.falls.size || this.lit.distanceTo(this.sun.position) > 0.05) {
      this.renderer.shadowMap.needsUpdate = true;
      this.lit.copy(this.sun.position);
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
