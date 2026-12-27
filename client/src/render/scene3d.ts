import * as THREE from 'three';
import type { GameView, ShotEffect } from './api.ts';
import { MAX_PIXEL_RATIO, SURFACE_COLORS } from './canvas.ts';

const RAD = Math.PI / 180;
const YARD = 0.9144;
const SKY = 0xa9cfe6;
const TRACER_POINTS = 4096;
const AIM_DOTS = 26;
const SPARKS = 80;
const GOLFER_HIDE_POINTS = 90;

type Terrain = GameView['terrain'];

/** After a whiff there is no ball to follow, so the camera stays put. */
const isFollowing = (view: GameView) =>
  (view.phase === 'flight' || view.phase === 'settled') && view.tracer.length > 0;

export class Scene3D {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(52, 1, 0.05, 900);
  private readonly look = new THREE.Vector3();
  private readonly ball = new THREE.Mesh(new THREE.SphereGeometry(0.02135, 20, 14), new THREE.MeshLambertMaterial({ color: 0xffffff }));
  private readonly blob = new THREE.Mesh(
    new THREE.CircleGeometry(0.03, 20).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0, transparent: true, opacity: 0.35, depthWrite: false }),
  );
  private readonly golfer = new Golfer();
  private readonly aim = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff }), AIM_DOTS);
  private readonly tracer: THREE.Line<THREE.BufferGeometry, THREE.LineBasicMaterial>;
  private readonly sparks = new Sparks();
  private readonly matrix = new THREE.Matrix4();
  private world: { terrain: Terrain; group: THREE.Group; slope: SlopeGrid | null } | null = null;
  /** 0 over the golfer's shoulder, 1 following the ball. */
  private follow = 0;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO));
    this.scene.background = new THREE.Color(SKY);
    this.scene.fog = new THREE.Fog(SKY, 120, 520);
    const sun = new THREE.DirectionalLight(0xfff4dc, 2.4);
    sun.position.set(-40, 80, 30);
    this.scene.add(new THREE.HemisphereLight(0xdff1ff, 0x47663d, 1.6), sun);

    const line = new THREE.BufferGeometry();
    line.setAttribute('position', new THREE.BufferAttribute(new Float32Array(TRACER_POINTS * 3), 3));
    this.tracer = new THREE.Line(line, new THREE.LineBasicMaterial());
    this.tracer.frustumCulled = false;
    this.aim.frustumCulled = false;
    this.scene.add(this.ball, this.blob, this.golfer.group, this.aim, this.tracer, this.sparks.points);
  }

  render(view: GameView, dt: number): void {
    const { clientWidth: width, clientHeight: height } = this.canvas;
    if (width === 0 || height === 0) return;
    const size = this.renderer.getSize(new THREE.Vector2());
    if (size.x !== width || size.y !== height) {
      this.renderer.setSize(width, height, false);
      this.camera.aspect = width / height;
      this.camera.updateProjectionMatrix();
    }
    if (this.world?.terrain !== view.terrain) this.buildWorld(view.terrain);

    this.placeCamera(view, dt);
    this.placeBall(view);
    this.golfer.pose(view);
    this.placeAim(view);
    this.placeTracer(view);
    this.world?.slope?.update(view.time, view.putting);
    this.sparks.update(view.effects, dt);
    this.renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    this.renderer.dispose();
  }

  private buildWorld(terrain: Terrain): void {
    if (this.world) this.scene.remove(this.world.group);
    const group = new THREE.Group();
    group.add(ground(terrain), surround(terrain), pin(terrain));
    if (terrain.id === 'range') group.add(...yardages(terrain));
    const slope = terrain.id === 'green' ? new SlopeGrid(terrain) : null;
    if (slope) group.add(slope.object);
    this.scene.add(group);
    this.world = { terrain, group, slope };
    this.follow = 0;
  }

  private placeCamera(view: GameView, dt: number): void {
    const { position: ball } = view.activeBall;
    const { golfer, putting, terrain } = view;
    const forward = new THREE.Vector3(Math.sin(view.aimDeg * RAD), 0, -Math.cos(view.aimDeg * RAD));
    const following = isFollowing(view);
    this.follow = following ? Math.min(1, this.follow + dt / 1.1) : 0;
    const f = this.follow * this.follow * (3 - 2 * this.follow);

    const home = new THREE.Vector3().copy(golfer.ballPosition as THREE.Vector3);
    const target = new THREE.Vector3().copy(ball as THREE.Vector3);
    const back = putting ? 3.4 : 5;
    const from = home.clone().addScaledVector(forward, -back).add(new THREE.Vector3(0, putting ? 1.45 : 1.75, 0));
    const chase = target.clone().addScaledVector(forward, putting ? -2.2 : -11).add(new THREE.Vector3(0, putting ? 1.3 : 3.4, 0));
    this.camera.position.lerpVectors(from, chase, f);
    const floor = terrain.height(this.camera.position.x, this.camera.position.z) + 0.4;
    this.camera.position.y = Math.max(this.camera.position.y, floor);

    const ahead = home.clone().addScaledVector(forward, putting ? 1.8 : 9).add(new THREE.Vector3(0, putting ? -0.15 : 0.1, 0));
    this.look.lerpVectors(ahead, target, following ? Math.min(1, f * 1.6) : 0);
    this.camera.lookAt(this.look);
  }

  private placeBall(view: GameView): void {
    const { position } = view.activeBall;
    this.ball.position.copy(position as THREE.Vector3);
    // Keep a distant ball visible.
    const grow = Math.max(1, this.camera.position.distanceTo(this.ball.position) * 0.16);
    this.ball.scale.setScalar(grow);
    this.ball.visible = !view.activeBall.holed;
    this.blob.visible = this.ball.visible;
    this.blob.position.set(position.x, view.terrain.height(position.x, position.z) + 0.012, position.z);
    this.blob.scale.setScalar(grow);
  }

  private placeAim(view: GameView): void {
    this.aim.visible = view.phase === 'address' || view.phase === 'swing';
    if (!this.aim.visible) return;
    const { x, z } = view.golfer.ballPosition;
    const spacing = view.putting ? 0.3 : 2.2;
    for (let i = 0; i < AIM_DOTS; i++) {
      const d = (i + 1) * spacing;
      const dx = x + Math.sin(view.aimDeg * RAD) * d;
      const dz = z - Math.cos(view.aimDeg * RAD) * d;
      const size = view.putting ? 0.012 : 0.03 + d * 0.0022;
      this.matrix.makeScale(size, size, size).setPosition(dx, view.terrain.height(dx, dz) + 0.03, dz);
      this.aim.setMatrixAt(i, this.matrix);
    }
    this.aim.instanceMatrix.needsUpdate = true;
  }

  private placeTracer(view: GameView): void {
    const { geometry, material } = this.tracer;
    const position = geometry.getAttribute('position') as THREE.BufferAttribute;
    const count = Math.min(view.tracer.length, TRACER_POINTS);
    for (let i = 0; i < count; i++) {
      const p = view.tracer[i]!;
      position.setXYZ(i, p.x, p.y, p.z);
    }
    position.needsUpdate = true;
    geometry.setDrawRange(0, count);
    material.color.set(view.activeBall.color);
    this.tracer.visible = count > 1;
  }
}

/** Heightfield with the surfaces painted on, both sampled from the shared terrain. */
function ground(terrain: Terrain): THREE.Mesh {
  const { minX, maxX, minZ, maxZ } = terrain.bounds;
  const width = maxX - minX;
  const depth = maxZ - minZ;
  const geometry = new THREE.PlaneGeometry(width, depth, 40, 60).rotateX(-Math.PI / 2);
  geometry.translate((minX + maxX) / 2, 0, (minZ + maxZ) / 2);
  const position = geometry.getAttribute('position');
  for (let i = 0; i < position.count; i++) position.setY(i, terrain.height(position.getX(i), position.getZ(i)));
  geometry.computeVertexNormals();

  const canvas = document.createElement('canvas');
  canvas.height = 2048;
  canvas.width = Math.round((2048 * width) / depth);
  const ctx = canvas.getContext('2d')!;
  const scale = canvas.height / depth;
  ctx.fillStyle = SURFACE_COLORS[terrain.base];
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  for (const shape of terrain.shapes) {
    ctx.fillStyle = SURFACE_COLORS[shape.surface];
    ctx.beginPath();
    for (const [x, z] of shape.points) ctx.lineTo((x - minX) * scale, (z - minZ) * scale);
    ctx.fill();
  }
  ctx.fillStyle = '#00000012';
  const stripe = terrain.id === 'range' ? 9 : 1.5;
  for (let z = 0; z < depth; z += stripe * 2) ctx.fillRect(0, z * scale, canvas.width, stripe * scale);

  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ map }));
}

function surround(terrain: Terrain): THREE.Mesh {
  const { minX, maxX, minZ, maxZ } = terrain.bounds;
  const lowest = Math.min(...[minX, maxX].flatMap((x) => [minZ, maxZ].map((z) => terrain.height(x, z))));
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(1600, 1600).rotateX(-Math.PI / 2),
    new THREE.MeshLambertMaterial({ color: SURFACE_COLORS[terrain.base] }),
  );
  mesh.position.set(0, lowest - 0.15, (minZ + maxZ) / 2);
  return mesh;
}

function pin(terrain: Terrain): THREE.Group {
  const group = new THREE.Group();
  const { x, z } = terrain.pin;
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.0095, 0.0095, 2.13, 8), new THREE.MeshLambertMaterial({ color: 0xf6f3d8 }));
  pole.position.y = 1.065;
  const cloth = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.34), new THREE.MeshLambertMaterial({ color: 0xe2523f, side: THREE.DoubleSide }));
  cloth.position.set(0.25, 1.94, 0);
  const up = terrain.normal(x, z);
  const cup = new THREE.Mesh(new THREE.CircleGeometry(0.054, 28).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x0b120d }));
  const rim = new THREE.Mesh(new THREE.RingGeometry(0.054, 0.066, 28).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff }));
  for (const flat of [cup, rim]) {
    flat.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(up.x, up.y, up.z));
    flat.position.y = 0.006;
  }
  group.add(pole, cloth, cup, rim);
  group.position.set(x, terrain.height(x, z), z);
  // Visible from the tee.
  if (terrain.id === 'range') {
    cloth.scale.setScalar(6);
    cloth.position.set(1.5, 6.4, 0);
    pole.scale.set(5, 3.5, 5);
    pole.position.y *= 3.5;
  }
  return group;
}

function yardages(terrain: Terrain): THREE.Object3D[] {
  return [50, 100, 150, 200, 250, 300].map((yards) => {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 64;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, 128, 64);
    ctx.fillStyle = '#10231b';
    ctx.font = '700 46px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(String(yards), 64, 49);
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    const sign = new THREE.Sprite(new THREE.SpriteMaterial({ map }));
    const size = 1.6 + yards * 0.022;
    sign.scale.set(size * 2, size, 1);
    const x = (yards % 100 === 0 ? 1 : -1) * (15 + yards * 0.07) * YARD;
    sign.position.set(x, terrain.height(x, -yards * YARD) + size * 0.5 + 0.3, -yards * YARD);
    return sign;
  });
}

/** A faint grid with dots that run downhill, faster where it is steeper. */
class SlopeGrid {
  readonly object = new THREE.Group();
  private readonly homes: { x: number; z: number; vx: number; vz: number }[] = [];
  private readonly dots: THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial>;

  constructor(private readonly terrain: Terrain) {
    const { minX, maxX, minZ, maxZ } = terrain.bounds;
    const lines: number[] = [];
    const lift = 0.01;
    const vertex = (x: number, z: number) => lines.push(x, terrain.height(x, z) + lift, z);
    const isGreen = (x: number, z: number) => terrain.surfaceAt(x, z) === 'green';
    for (let x = Math.ceil(minX); x <= maxX; x++) {
      for (let z = Math.ceil(minZ); z <= maxZ; z++) {
        if (!isGreen(x, z)) continue;
        if (isGreen(x + 1, z)) { vertex(x, z); vertex(x + 1, z); }
        if (isGreen(x, z + 1)) { vertex(x, z); vertex(x, z + 1); }
        const n = terrain.normal(x, z);
        this.homes.push({ x, z, vx: n.x * 14, vz: n.z * 14 }, { x: x + 0.5, z: z + 0.5, vx: n.x * 14, vz: n.z * 14 });
      }
    }
    const grid = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(lines, 3));
    const dots = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(this.homes.length * 3, 3));
    this.dots = new THREE.Points(dots, new THREE.PointsMaterial({ color: 0xfff3b0, size: 0.05, transparent: true, opacity: 0.8 }));
    this.dots.frustumCulled = false;
    this.object.add(
      new THREE.LineSegments(grid, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.16 })),
      this.dots,
    );
  }

  update(time: number, visible: boolean): void {
    this.object.visible = visible;
    if (!visible) return;
    const position = this.dots.geometry.getAttribute('position') as THREE.BufferAttribute;
    const t = (time % 2) - 1;
    this.homes.forEach((h, i) => {
      const x = h.x + h.vx * t;
      const z = h.z + h.vz * t;
      position.setXYZ(i, x, this.terrain.height(x, z) + 0.015, z);
    });
    position.needsUpdate = true;
  }
}

/** Stick golfer. Arms and club follow the hands from the swing pad. */
class Golfer {
  readonly group = new THREE.Group();
  private readonly arms = new THREE.Group();
  private readonly chest = new THREE.Vector3(-0.78, 1.32, 0);

  constructor() {
    const skin = new THREE.MeshLambertMaterial({ color: 0xd9a37a });
    const shirt = new THREE.MeshLambertMaterial({ color: 0xf1f4f2 });
    const trousers = new THREE.MeshLambertMaterial({ color: 0x27374a });
    const steel = new THREE.MeshLambertMaterial({ color: 0xc9d2d8 });

    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.19, 0.42, 6, 14), shirt);
    torso.position.set(-0.86, 1.18, 0);
    torso.rotation.z = -0.3;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.125, 16, 12), skin);
    head.position.set(-0.66, 1.68, 0);
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.135, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), trousers);
    cap.position.set(-0.66, 1.71, 0);
    this.group.add(torso, head, cap);
    for (const z of [-0.17, 0.17]) {
      const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.085, 0.72, 4, 10), trousers);
      leg.position.set(-0.95, 0.45, z);
      this.group.add(leg);
    }

    const reach = this.chest.distanceTo(new THREE.Vector3(-0.03, 0.03, 0));
    const armLength = 0.62;
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.045, armLength, 8), skin);
    arm.position.y = -armLength / 2;
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.007, reach - armLength, 6), steel);
    shaft.position.y = -(armLength + reach) / 2;
    const clubhead = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.05, 0.05), steel);
    clubhead.position.set(0.04, -reach, 0);
    this.arms.add(arm, shaft, clubhead);
    this.arms.position.copy(this.chest);
    this.group.add(this.arms);
  }

  pose(view: GameView): void {
    const { golfer } = view;
    // Once the camera is off following the ball, the golfer would only get in the way.
    const following = isFollowing(view);
    this.group.visible = !following || view.tracer.length < GOLFER_HIDE_POINTS;
    this.group.position.copy(golfer.ballPosition as THREE.Vector3);
    this.group.position.y = view.terrain.height(golfer.ballPosition.x, golfer.ballPosition.z);
    this.group.rotation.y = -view.aimDeg * RAD;
    this.group.scale.x = golfer.leftHanded ? -1 : 1;

    // Sweep the club in the plane through the chest, the ball and the target line.
    const down = new THREE.Vector3(-0.03, 0.03, 0).sub(this.chest).normalize();
    const a = golfer.handsDeg * RAD;
    const direction = down.multiplyScalar(Math.cos(a)).add(new THREE.Vector3(0, 0, Math.sin(a)));
    this.arms.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), direction.normalize());
  }
}

/** Little squares thrown up where the club or ball meets the ground. */
class Sparks {
  readonly points: THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial>;
  private readonly velocity = new Float32Array(SPARKS * 3);
  private readonly life = new Float32Array(SPARKS);
  private next = 0;
  private lastEffect = 0;

  constructor() {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SPARKS * 3).fill(-1000), 3));
    this.points = new THREE.Points(geometry, new THREE.PointsMaterial({ color: 0x4b3a22, size: 0.06 }));
    this.points.frustumCulled = false;
  }

  update(effects: readonly ShotEffect[], dt: number): void {
    for (const effect of effects) {
      if (effect.id <= this.lastEffect) continue;
      this.lastEffect = effect.id;
      if (effect.type === 'impact') this.burst(effect, effect.contact === 'Fat' ? 34 : effect.speed > 8 ? 6 : 0);
      if (effect.type === 'bounce' && effect.speed > 4) this.burst(effect, 8);
    }
    const position = this.points.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < SPARKS; i++) {
      if (this.life[i]! <= 0) continue;
      this.life[i]! -= dt;
      this.velocity[i * 3 + 1]! -= 9.8 * dt;
      if (this.life[i]! <= 0) position.setXYZ(i, 0, -1000, 0);
      else {
        position.setXYZ(
          i,
          position.getX(i) + this.velocity[i * 3]! * dt,
          position.getY(i) + this.velocity[i * 3 + 1]! * dt,
          position.getZ(i) + this.velocity[i * 3 + 2]! * dt,
        );
      }
    }
    position.needsUpdate = true;
  }

  private burst(effect: ShotEffect, count: number): void {
    const position = this.points.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let n = 0; n < count; n++) {
      const i = this.next;
      this.next = (this.next + 1) % SPARKS;
      position.setXYZ(i, effect.position.x, effect.position.y, effect.position.z);
      this.velocity.set([(Math.random() - 0.5) * 2.4, 1 + Math.random() * 2.6, (Math.random() - 0.7) * 2.4], i * 3);
      this.life[i] = 0.5 + Math.random() * 0.4;
    }
  }
}
