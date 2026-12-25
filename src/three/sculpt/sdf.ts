import * as THREE from "three";
import { sharedNoise } from "./noise";

/**
 * 有符号距离场（SDF）雕刻。
 *
 * 生物体由许多基本体（椭球、圆锥胶囊、圆角盒）组成，按顺序做“平滑并 / 平滑差”，
 * 得到一整张连续、有机的皮肤，而不是一堆拼起来的球。
 * 每个基本体还挂在一根骨骼上，并携带颜色与表面细节参数，
 * 网格化时据此自动算出蒙皮权重与顶点颜色。
 */

export const SPHERE = 0;
export const ELLIPSOID = 1;
export const ROUNDCONE = 2;
export const BOX = 3;
export const TORUS = 4;
export const LOFT = 5;

export const OP_ADD = 0;
export const OP_SUB = 1;
export const OP_PAINT = 2;
export const OP_INTERSECT = 3;

/** 表面细节通道：x 毛发长度, y 鳞片, z 皱纹/褶, w 光泽 */
export type Detail = [number, number, number, number];

export interface PrimOpts {
  bone?: string;
  /** 平滑混合半径 */
  k?: number;
  op?: "add" | "sub" | "paint" | "intersect";
  color?: THREE.ColorRepresentation;
  fur?: number;
  scales?: number;
  wrinkle?: number;
  gloss?: number;
  /** 涂色基本体的渐变宽度 */
  falloff?: number;
  /** 涂色强度 0–1 */
  strength?: number;
  /** 涂色时影响哪些通道 */
  paints?: Array<"color" | "fur" | "scales" | "wrinkle" | "gloss">;
  /** 表面噪声 [振幅, 频率] */
  noise?: [number, number];
  /** 蒙皮权重的过渡宽度（默认按 k 推算） */
  wk?: number;
  /** 骨骼透视层：同源类别 */
  tag?: number;
}

export interface Prim {
  type: number;
  op: number;
  k: number;
  bone: number;
  color: [number, number, number];
  detail: Detail;
  paintMask: number;
  falloff: number;
  strength: number;
  noiseAmp: number;
  noiseFreq: number;
  wk: number;
  tag: number;
  p: Float64Array;
  /** 放样体：每个加密站点对应的骨骼编号（沿轴平滑过渡） */
  sb?: Int32Array;
  min: [number, number, number];
  max: [number, number, number];
}

/** 放样站点：沿中轴的一个横截面 */
export interface Station {
  /** 截面中心 */
  c: [number, number, number];
  /** 半宽（侧向） */
  w: number;
  /** 上半高 / 下半高（相对中心） */
  t: number;
  b?: number;
  /** 超椭圆指数：2 为椭圆，>2 趋向方，<2 趋向菱形 */
  e?: number;
  /** 该站所属骨骼 */
  bone?: string;
}

export interface BoneDef {
  name: string;
  parent: number;
  /** 关节在静止姿态下的世界坐标 */
  pos: THREE.Vector3;
}

const PAINT_BITS = { color: 1, fur: 2, scales: 4, wrinkle: 8, gloss: 16 } as const;

type Vec = THREE.Vector3 | [number, number, number];
const vx = (v: Vec) => (Array.isArray(v) ? v[0] : v.x);
const vy = (v: Vec) => (Array.isArray(v) ? v[1] : v.y);
const vz = (v: Vec) => (Array.isArray(v) ? v[2] : v.z);

const _c = new THREE.Color();
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();

export class Sculpt {
  prims: Prim[] = [];
  bones: BoneDef[] = [];
  private boneIdx = new Map<string, number>();
  private stack: PrimOpts[] = [];
  defaults: PrimOpts = { k: 0.02, color: "#c8a080", fur: 0, scales: 0, wrinkle: 0, gloss: 0 };

  constructor(defaults: PrimOpts = {}) {
    Object.assign(this.defaults, defaults);
    this.addBone("root", null, [0, 0, 0]);
  }

  addBone(name: string, parent: string | null, pos: Vec) {
    const pi = parent === null ? -1 : this.boneIndex(parent);
    this.boneIdx.set(name, this.bones.length);
    this.bones.push({ name, parent: pi, pos: new THREE.Vector3(vx(pos), vy(pos), vz(pos)) });
    return name;
  }

  hasBone(name: string) {
    return this.boneIdx.has(name);
  }

  boneIndex(name: string) {
    const i = this.boneIdx.get(name);
    if (i === undefined) throw new Error(`unknown bone ${name}`);
    return i;
  }

  bonePos(name: string) {
    return this.bones[this.boneIndex(name)].pos.clone();
  }

  /** 在一组默认参数下执行（例如统一骨骼与颜色） */
  with(opts: PrimOpts, fn: () => void) {
    this.stack.push({ ...this.defaults });
    Object.assign(this.defaults, opts);
    try {
      fn();
    } finally {
      this.defaults = this.stack.pop()!;
    }
  }

  private make(type: number, p: number[], min: number[], max: number[], o: PrimOpts = {}): Prim {
    const opts = { ...this.defaults, ...o };
    _c.set(opts.color ?? "#ffffff");
    let mask = 0;
    for (const k of opts.paints ?? ["color"]) mask |= PAINT_BITS[k];
    const k = opts.k ?? 0;
    const prim: Prim = {
      type,
      op: opts.op === "sub" ? OP_SUB : opts.op === "paint" ? OP_PAINT : opts.op === "intersect" ? OP_INTERSECT : OP_ADD,
      k,
      bone: this.boneIndex(opts.bone ?? "root"),
      color: [_c.r, _c.g, _c.b],
      detail: [opts.fur ?? 0, opts.scales ?? 0, opts.wrinkle ?? 0, opts.gloss ?? 0],
      paintMask: mask,
      falloff: opts.falloff ?? 0.01,
      strength: opts.strength ?? 1,
      noiseAmp: opts.noise?.[0] ?? 0,
      noiseFreq: opts.noise?.[1] ?? 1,
      wk: opts.wk ?? -1,
      tag: opts.tag ?? 0,
      p: new Float64Array(p),
      min: [min[0], min[1], min[2]],
      max: [max[0], max[1], max[2]],
    };
    this.prims.push(prim);
    return prim;
  }

  sphere(c: Vec, r: number, o?: PrimOpts) {
    const x = vx(c), y = vy(c), z = vz(c);
    return this.make(SPHERE, [x, y, z, r], [x - r, y - r, z - r], [x + r, y + r, z + r], o);
  }

  /** 椭球；rot 为欧拉角（弧度）或四元数，描述椭球局部轴在世界中的朝向 */
  ellipsoid(c: Vec, r: Vec, rot?: Vec | THREE.Quaternion | null, o?: PrimOpts) {
    const x = vx(c), y = vy(c), z = vz(c);
    const rx = vx(r), ry = vy(r), rz = vz(r);
    rotationOf(rot);
    // 世界→局部 = R^T
    const e = _m.elements;
    const R = [e[0], e[1], e[2], e[4], e[5], e[6], e[8], e[9], e[10]];
    const ext = extentOf(e, rx, ry, rz);
    return this.make(ELLIPSOID, [x, y, z, rx, ry, rz, ...R], [x - ext[0], y - ext[1], z - ext[2]], [x + ext[0], y + ext[1], z + ext[2]], o);
  }

  /** 两端半径不同的胶囊（四肢、手指、躯干的主力） */
  cone(a: Vec, b: Vec, ra: number, rb: number, o?: PrimOpts) {
    const ax = vx(a), ay = vy(a), az = vz(a), bx = vx(b), by = vy(b), bz = vz(b);
    return this.make(
      ROUNDCONE,
      [ax, ay, az, bx, by, bz, ra, rb],
      [Math.min(ax - ra, bx - rb), Math.min(ay - ra, by - rb), Math.min(az - ra, bz - rb)],
      [Math.max(ax + ra, bx + rb), Math.max(ay + ra, by + rb), Math.max(az + ra, bz + rb)],
      o,
    );
  }

  /** 一串胶囊，radii 与 pts 一一对应 */
  chain(pts: Vec[], radii: number[], o?: PrimOpts) {
    for (let i = 0; i < pts.length - 1; i++) this.cone(pts[i], pts[i + 1], radii[i], radii[i + 1], o);
  }

  /** 圆角盒；half 为半尺寸 */
  box(c: Vec, half: Vec, rot?: Vec | THREE.Quaternion | null, round = 0, o?: PrimOpts) {
    const x = vx(c), y = vy(c), z = vz(c);
    rotationOf(rot);
    const e = _m.elements;
    const R = [e[0], e[1], e[2], e[4], e[5], e[6], e[8], e[9], e[10]];
    const hx = vx(half), hy = vy(half), hz = vz(half);
    const ext = extentOf(e, hx, hy, hz);
    return this.make(BOX, [x, y, z, hx, hy, hz, ...R, round], [x - ext[0], y - ext[1], z - ext[2]], [x + ext[0], y + ext[1], z + ext[2]], o);
  }

  /** 圆环；主半径 R、管半径 r，环所在平面由 rot 决定（默认 xz 平面） */
  torus(c: Vec, R: number, r: number, rot?: Vec | THREE.Quaternion | null, o?: PrimOpts) {
    const x = vx(c), y = vy(c), z = vz(c);
    rotationOf(rot);
    const e = _m.elements;
    const M = [e[0], e[1], e[2], e[4], e[5], e[6], e[8], e[9], e[10]];
    const ext = R + r;
    return this.make(TORUS, [x, y, z, R, r, ...M], [x - ext, y - ext, z - ext], [x + ext, y + ext, z + ext], o);
  }

  /**
   * 放样体：由一串横截面沿中轴连成的光滑曲面（躯干、鱼身、四肢、尾）。
   * 轮廓完全由站点决定，不会出现椭球堆叠的“香肠感”。
   * up 为截面的“上”方向；caps 为两端圆帽的长度系数。
   */
  loft(st: Station[], o: PrimOpts & { up?: Vec; caps?: [number, number]; dense?: number } = {}) {
    const { up = [0, 1, 0], caps = [0.7, 0.7], dense = 4, ...opts } = o;
    const n = st.length;
    const N = (n - 1) * dense + 1;
    const U = new THREE.Vector3(vx(up), vy(up), vz(up)).normalize();
    const cr = (a: number, b: number, c: number, d: number, t: number) => {
      const t2 = t * t, t3 = t2 * t;
      return 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (3 * b - a - 3 * c + d) * t3);
    };
    const get = (i: number) => st[Math.max(0, Math.min(n - 1, i))];
    const cs: THREE.Vector3[] = [];
    const rad: number[][] = [];
    const sb = new Int32Array(N);
    const defBone = this.boneIndex(opts.bone ?? this.defaults.bone ?? "root");
    for (let k = 0; k < N; k++) {
      const u = k / dense, i = Math.min(n - 2, Math.floor(u)), f = u - i;
      const [A, B, C, D] = [get(i - 1), get(i), get(i + 1), get(i + 2)];
      const g = (h: (s: Station) => number) => cr(h(A), h(B), h(C), h(D), f);
      const pos = (h: (s: Station) => number) => Math.max(Math.min(h(B), h(C)) * 0.6, g(h));
      cs.push(new THREE.Vector3(g((q) => q.c[0]), g((q) => q.c[1]), g((q) => q.c[2])));
      rad.push([pos((q) => q.w), pos((q) => q.t), pos((q) => q.b ?? q.t), pos((q) => q.e ?? 2)]);
      const near = f < 0.5 ? B : C;
      sb[k] = near.bone ? this.boneIndex(near.bone) : defBone;
    }
    const S = 14;
    const p: number[] = [N, caps[0], caps[1]];
    const min = [1e9, 1e9, 1e9], max = [-1e9, -1e9, -1e9];
    const tan = new THREE.Vector3(), side = new THREE.Vector3(), upv = new THREE.Vector3();
    for (let k = 0; k < N; k++) {
      tan.subVectors(cs[Math.min(N - 1, k + 1)], cs[Math.max(0, k - 1)]).normalize();
      side.crossVectors(tan, U).normalize();
      upv.crossVectors(side, tan).normalize();
      const [w, t, b, e] = rad[k];
      p.push(cs[k].x, cs[k].y, cs[k].z, side.x, side.y, side.z, upv.x, upv.y, upv.z, w, t, b, e, 0);
      const R = Math.max(w, t, b) * (e > 2 ? 1.2 : 1);
      for (let a = 0; a < 3; a++) {
        const c = cs[k].getComponent(a);
        min[a] = Math.min(min[a], c - R);
        max[a] = Math.max(max[a], c + R);
      }
    }
    void S;
    const pr = this.make(LOFT, p, min, max, opts);
    pr.sb = sb;
    return pr;
  }

  /** 梭形肌肉：两端附着点之间的扁椭球，out 为隆起朝向 */
  muscle(a: Vec, b: Vec, wide: number, thick: number, out: Vec, o?: PrimOpts, over = 1.12) {
    const A = new THREE.Vector3(vx(a), vy(a), vz(a)), B = new THREE.Vector3(vx(b), vy(b), vz(b));
    const y = B.clone().sub(A);
    const L = y.length();
    y.normalize();
    const z = new THREE.Vector3(vx(out), vy(out), vz(out));
    z.addScaledVector(y, -z.dot(y)).normalize();
    const x = new THREE.Vector3().crossVectors(y, z);
    const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
    const c = A.add(B).multiplyScalar(0.5);
    return this.ellipsoid(c, [wide, (L / 2) * over, thick], q, o);
  }

  /** 左右对称地执行 fn(side)，side = +1 / -1（沿 x 轴镜像时由调用者决定用法） */
  mirror(fn: (side: 1 | -1) => void) {
    fn(1);
    fn(-1);
  }

  /** 所有 add 基本体的包围盒 */
  bounds() {
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (const p of this.prims) {
      if (p.op !== OP_ADD) continue;
      for (let i = 0; i < 3; i++) {
        min[i] = Math.min(min[i], p.min[i] - p.k - p.noiseAmp);
        max[i] = Math.max(max[i], p.max[i] + p.k + p.noiseAmp);
      }
    }
    return new THREE.Box3(new THREE.Vector3(...min), new THREE.Vector3(...max));
  }
}

function rotationOf(rot?: Vec | THREE.Quaternion | null) {
  if (!rot) {
    _m.identity();
  } else if (rot instanceof THREE.Quaternion) {
    _m.makeRotationFromQuaternion(rot);
  } else {
    _e.set(vx(rot), vy(rot), vz(rot), "XYZ");
    _q.setFromEuler(_e);
    _m.makeRotationFromQuaternion(_q);
  }
}

/** 旋转后的轴对齐包围半径 */
function extentOf(e: ArrayLike<number>, a: number, b: number, c: number) {
  return [
    Math.abs(e[0]) * a + Math.abs(e[4]) * b + Math.abs(e[8]) * c,
    Math.abs(e[1]) * a + Math.abs(e[5]) * b + Math.abs(e[9]) * c,
    Math.abs(e[2]) * a + Math.abs(e[6]) * b + Math.abs(e[10]) * c,
  ];
}

// ---------------------------------------------------------------------------
// 距离函数

export function primDistance(pr: Prim, x: number, y: number, z: number): number {
  const p = pr.p;
  let d: number;
  switch (pr.type) {
    case SPHERE: {
      const dx = x - p[0], dy = y - p[1], dz = z - p[2];
      d = Math.sqrt(dx * dx + dy * dy + dz * dz) - p[3];
      break;
    }
    case ELLIPSOID: {
      const dx = x - p[0], dy = y - p[1], dz = z - p[2];
      // 局部坐标 = R^T * d；R 以列存储于 p[6..14]
      const lx = p[6] * dx + p[7] * dy + p[8] * dz;
      const ly = p[9] * dx + p[10] * dy + p[11] * dz;
      const lz = p[12] * dx + p[13] * dy + p[14] * dz;
      const ax = lx / p[3], ay = ly / p[4], az = lz / p[5];
      const k0 = Math.sqrt(ax * ax + ay * ay + az * az);
      const bx = ax / p[3], by = ay / p[4], bz = az / p[5];
      const k1 = Math.sqrt(bx * bx + by * by + bz * bz);
      d = k1 < 1e-9 ? -Math.min(p[3], p[4], p[5]) : (k0 * (k0 - 1)) / k1;
      break;
    }
    case ROUNDCONE: {
      d = roundCone(x, y, z, p);
      break;
    }
    case BOX: {
      const dx = x - p[0], dy = y - p[1], dz = z - p[2];
      const lx = p[6] * dx + p[7] * dy + p[8] * dz;
      const ly = p[9] * dx + p[10] * dy + p[11] * dz;
      const lz = p[12] * dx + p[13] * dy + p[14] * dz;
      const r = p[15];
      const qx = Math.abs(lx) - p[3] + r, qy = Math.abs(ly) - p[4] + r, qz = Math.abs(lz) - p[5] + r;
      const ox = Math.max(qx, 0), oy = Math.max(qy, 0), oz = Math.max(qz, 0);
      d = Math.sqrt(ox * ox + oy * oy + oz * oz) + Math.min(Math.max(qx, qy, qz), 0) - r;
      break;
    }
    case TORUS: {
      const dx = x - p[0], dy = y - p[1], dz = z - p[2];
      const lx = p[5] * dx + p[6] * dy + p[7] * dz;
      const ly = p[8] * dx + p[9] * dy + p[10] * dz;
      const lz = p[11] * dx + p[12] * dy + p[13] * dz;
      const q = Math.sqrt(lx * lx + lz * lz) - p[3];
      d = Math.sqrt(q * q + ly * ly) - p[4];
      break;
    }
    case LOFT:
      d = loftDistance(p, x, y, z);
      break;
    default:
      d = 1e9;
  }
  if (pr.noiseAmp > 0) {
    const f = pr.noiseFreq;
    d += pr.noiseAmp * sharedNoise.fbm(x * f, y * f, z * f, 3);
  }
  return d;
}

/** 最近一次放样求值命中的站点参数（供蒙皮权重使用） */
export let loftSeg = 0;
export let loftFrac = 0;

function loftDistance(p: Float64Array, x: number, y: number, z: number) {
  const N = p[0];
  let best = 1e18, bi = 0, bf = 0;
  // 在中轴折线上找最近点
  for (let k = 0; k < N - 1; k++) {
    const o = 3 + k * 14;
    const ax = p[o], ay = p[o + 1], az = p[o + 2];
    const bx = p[o + 14] - ax, by = p[o + 15] - ay, bz = p[o + 16] - az;
    const qx = x - ax, qy = y - ay, qz = z - az;
    let t = (qx * bx + qy * by + qz * bz) / (bx * bx + by * by + bz * bz + 1e-18);
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const dx = qx - bx * t, dy = qy - by * t, dz = qz - bz * t;
    const d2 = dx * dx + dy * dy + dz * dz;
    if (d2 < best) {
      best = d2;
      bi = k;
      bf = t;
    }
  }
  loftSeg = bi;
  loftFrac = bf;
  const o = 3 + bi * 14, n = o + 14, f = bf, g = 1 - f;
  const qx = x - (p[o] * g + p[n] * f), qy = y - (p[o + 1] * g + p[n + 1] * f), qz = z - (p[o + 2] * g + p[n + 2] * f);
  const sx = p[o + 3] * g + p[n + 3] * f, sy = p[o + 4] * g + p[n + 4] * f, sz = p[o + 5] * g + p[n + 5] * f;
  const ux = p[o + 6] * g + p[n + 6] * f, uy = p[o + 7] * g + p[n + 7] * f, uz = p[o + 8] * g + p[n + 8] * f;
  const w = p[o + 9] * g + p[n + 9] * f;
  const u = qx * sx + qy * sy + qz * sz, v = qx * ux + qy * uy + qz * uz;
  const h = v > 0 ? p[o + 10] * g + p[n + 10] * f : p[o + 11] * g + p[n + 11] * f;
  const e = p[o + 12] * g + p[n + 12] * f;
  // 轴向余量：只在两端出现，形成圆帽
  const rest = best - u * u - v * v;
  const cap = Math.min(w, h) * (bi === 0 && f < 0.5 ? p[1] : p[2]) + 1e-6;
  const a = rest > 0 ? Math.sqrt(rest) : 0;
  const X = Math.abs(u) / w, Y = Math.abs(v) / h, Z = a > 1e-6 && (bi === 0 || bi === N - 2) ? a / cap : 0;
  if (Math.abs(e - 2) < 0.02) {
    const k0 = Math.sqrt(X * X + Y * Y + Z * Z);
    if (k0 < 1e-6) return -Math.min(w, h);
    const gx = X / w, gy = Y / h, gz = Z / cap;
    const k1 = Math.sqrt(gx * gx + gy * gy + gz * gz);
    return Math.max(((k0 - 1) * k0) / k1, -Math.min(w, h));
  }
  const s0 = Math.pow(X, e) + Math.pow(Y, e) + Math.pow(Z, e);
  if (s0 < 1e-9) return -Math.min(w, h);
  const k0 = Math.pow(s0, 1 / e);
  const m = Math.pow(k0, 1 - e);
  const gx = (Math.pow(X, e - 1) * m) / w, gy = (Math.pow(Y, e - 1) * m) / h, gz = (Math.pow(Z, e - 1) * m) / cap;
  const gl = Math.sqrt(gx * gx + gy * gy + gz * gz) || 1;
  return Math.max((k0 - 1) / gl, -Math.min(w, h));
}

/** Inigo Quilez 的任意朝向圆锥胶囊 */
function roundCone(x: number, y: number, z: number, p: Float64Array) {
  const ax = p[0], ay = p[1], az = p[2];
  const bax = p[3] - ax, bay = p[4] - ay, baz = p[5] - az;
  const r1 = p[6], r2 = p[7];
  const l2 = bax * bax + bay * bay + baz * baz;
  if (l2 < 1e-12) {
    const dx = x - ax, dy = y - ay, dz = z - az;
    return Math.sqrt(dx * dx + dy * dy + dz * dz) - Math.max(r1, r2);
  }
  const rr = r1 - r2;
  const a2 = l2 - rr * rr;
  const il2 = 1 / l2;
  const pax = x - ax, pay = y - ay, paz = z - az;
  const yy = pax * bax + pay * bay + paz * baz;
  const zz = yy - l2;
  const cx = pax * l2 - bax * yy, cy = pay * l2 - bay * yy, cz = paz * l2 - baz * yy;
  const x2 = cx * cx + cy * cy + cz * cz;
  const y2 = yy * yy * l2;
  const z2 = zz * zz * l2;
  const k = Math.sign(rr) * rr * rr * x2;
  if (Math.sign(zz) * a2 * z2 > k) return Math.sqrt(x2 + z2) * il2 - r2;
  if (Math.sign(yy) * a2 * y2 < k) return Math.sqrt(x2 + y2) * il2 - r1;
  return (Math.sqrt(x2 * a2 * il2) + yy * rr) * il2 - r1;
}

export function smin(a: number, b: number, k: number) {
  if (k <= 0) return a < b ? a : b;
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

export function smax(a: number, b: number, k: number) {
  return -smin(-a, -b, k);
}

/** 按顺序合成一组基本体（跳过涂色基本体） */
export function evalList(prims: Prim[], list: ArrayLike<number>, x: number, y: number, z: number): number {
  let d = 1e9;
  for (let i = 0; i < list.length; i++) {
    const pr = prims[list[i]];
    const op = pr.op;
    if (op === OP_PAINT) continue;
    const di = primDistance(pr, x, y, z);
    if (op === OP_ADD) d = smin(d, di, pr.k);
    else if (op === OP_SUB) d = smax(d, -di, pr.k);
    else d = smax(d, di, pr.k);
  }
  return d;
}
