import * as THREE from "three";
import { Sculpt, Prim, OP_ADD, OP_SUB, OP_PAINT, LOFT, primDistance, evalList, loftSeg, loftFrac } from "./sdf";

/**
 * 稀疏“表面网”（Surface Nets）网格化：
 * 1. 把空间切成 8³ 的砖块，只保留与表面相交的砖块；
 * 2. 每个跨越表面的体素放一个顶点，再把顶点投影到真实表面上；
 * 3. 法线取自 SDF 梯度，因此比几何法线更平滑；
 * 4. 按各基本体对该点的“贡献”混合出蒙皮权重、颜色与细节通道。
 */

export interface MeshData {
  positions: Float32Array;
  normals: Float32Array;
  colors: Float32Array;
  detail: Float32Array;
  skinIndex: Uint16Array;
  skinWeight: Float32Array;
  tags: Float32Array;
  index: Uint32Array;
  vertexCount: number;
}

export interface MeshOptions {
  /** 体素边长（场景单位） */
  voxel: number;
  /** 蒙皮权重是否硬分配（骨骼透视层用） */
  rigid?: boolean;
  /** 顶点投影迭代次数 */
  project?: number;
  /** 只网格化这个包围盒内的部分 */
  bounds?: THREE.Box3;
  /**
   * 分区：region(p) < 0 为“精细区”。
   * mode = "inside"  → 只生成精细区内的面（高分辨率局部网格）；
   * mode = "outside" → 生成精细区以外的面，并在交界带内把顶点略微内缩，
   *                   藏到精细网格之下，拼接处无缝。
   */
  region?: RegionItem[];
  regionMode?: "inside" | "outside";
  overlap?: number;
}

const B = 8; // 砖块边长（体素）
const BP = B + 1;

/** 分区单元：被半空间截断的胶囊。值 < 0 表示在区域内 */
export interface RegionItem {
  a: [number, number, number];
  b: [number, number, number];
  r: number;
  planeP?: [number, number, number];
  planeN?: [number, number, number];
}

export function regionValue(items: RegionItem[], x: number, y: number, z: number) {
  let best = 1e9;
  for (const it of items) {
    const ax = it.a[0], ay = it.a[1], az = it.a[2];
    const bx = it.b[0] - ax, by = it.b[1] - ay, bz = it.b[2] - az;
    const l2 = bx * bx + by * by + bz * bz || 1e-12;
    let t = ((x - ax) * bx + (y - ay) * by + (z - az) * bz) / l2;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const dx = x - ax - bx * t, dy = y - ay - by * t, dz = z - az - bz * t;
    let d = Math.sqrt(dx * dx + dy * dy + dz * dz) - it.r;
    if (it.planeP && it.planeN) {
      const pd = -((x - it.planeP[0]) * it.planeN[0] + (y - it.planeP[1]) * it.planeN[1] + (z - it.planeP[2]) * it.planeN[2]);
      if (pd > d) d = pd;
    }
    if (d < best) best = d;
  }
  return best;
}

export function meshSculpt(s: Sculpt | { prims: Prim[] }, opts: MeshOptions): MeshData {
  const prims = s.prims;
  const h = opts.voxel;
  const band = 2 * h;

  // ---- 扩展包围盒 ----
  const emin: number[][] = [], emax: number[][] = [];
  for (const p of prims) {
    const e = (p.op === OP_PAINT ? p.falloff : p.k) + p.noiseAmp + band;
    emin.push([p.min[0] - e, p.min[1] - e, p.min[2] - e]);
    emax.push([p.max[0] + e, p.max[1] + e, p.max[2] + e]);
  }
  const bb = boundsOf(prims);
  if (opts.bounds) bb.intersect(opts.bounds);
  const ox = bb.min.x - band, oy = bb.min.y - band, oz = bb.min.z - band;
  const ncx = Math.ceil((bb.max.x + band - ox) / h);
  const ncy = Math.ceil((bb.max.y + band - oy) / h);
  const ncz = Math.ceil((bb.max.z + band - oz) / h);
  const nbx = Math.ceil(ncx / B), nby = Math.ceil(ncy / B), nbz = Math.ceil(ncz / B);
  const bs = B * h;

  // ---- 每个砖块的候选基本体（保持原顺序）----
  const lists: Array<number[] | undefined> = new Array(nbx * nby * nbz);
  const hasAdd = new Uint8Array(nbx * nby * nbz);
  for (let i = 0; i < prims.length; i++) {
    const x0 = clampI(Math.floor((emin[i][0] - ox) / bs), nbx), x1 = clampI(Math.floor((emax[i][0] - ox) / bs), nbx);
    const y0 = clampI(Math.floor((emin[i][1] - oy) / bs), nby), y1 = clampI(Math.floor((emax[i][1] - oy) / bs), nby);
    const z0 = clampI(Math.floor((emin[i][2] - oz) / bs), nbz), z1 = clampI(Math.floor((emax[i][2] - oz) / bs), nbz);
    for (let bz = z0; bz <= z1; bz++)
      for (let by = y0; by <= y1; by++)
        for (let bx = x0; bx <= x1; bx++) {
          const bi = bx + nbx * (by + nby * bz);
          (lists[bi] ??= []).push(i);
          if (prims[i].op === OP_ADD) hasAdd[bi] = 1;
        }
  }

  const regionItems = opts.region;
  const region = regionItems && regionItems.length ? (x: number, y: number, z: number) => regionValue(regionItems, x, y, z) : null;
  const inside = opts.regionMode !== "outside";
  const overlap = opts.overlap ?? h * 3;

  // ---- 找出与表面相交的砖块并采样 ----
  const halfDiag = Math.sqrt(3) * bs * 0.5;
  const samples = new Map<number, Float32Array>();
  const brickLists = new Map<number, Int32Array>();
  for (let bz = 0; bz < nbz; bz++)
    for (let by = 0; by < nby; by++)
      for (let bx = 0; bx < nbx; bx++) {
        const bi = bx + nbx * (by + nby * bz);
        const list = lists[bi];
        if (!list || !hasAdd[bi]) continue;
        const geo = Int32Array.from(list.filter((i) => prims[i].op !== OP_PAINT));
        const cx = ox + (bx + 0.5) * bs, cy = oy + (by + 0.5) * bs, cz = oz + (bz + 0.5) * bs;
        if (region) {
          const rv = region(cx, cy, cz);
          if (inside ? rv > halfDiag + h : rv < -overlap - halfDiag - h) continue;
        }
        const dc = evalList(prims, geo, cx, cy, cz);
        if (Math.abs(dc) > halfDiag * 1.3 + band) continue;
        const buf = new Float32Array(BP * BP * BP);
        let n = 0;
        for (let k = 0; k < BP; k++) {
          const z = oz + (bz * B + k) * h;
          for (let j = 0; j < BP; j++) {
            const y = oy + (by * B + j) * h;
            for (let i = 0; i < BP; i++) {
              buf[n++] = evalList(prims, geo, ox + (bx * B + i) * h, y, z);
            }
          }
        }
        samples.set(bi, buf);
        brickLists.set(bi, Int32Array.from(list));
      }

  // ---- 表面网：每个跨表面的体素一个顶点 ----
  const cellVert = new Map<number, number>();
  const pos: number[] = [];
  const vertBrick: number[] = [];
  const cellSign: number[] = []; // 每个顶点所在体素：角点 0 的符号与三条边的跨越情况
  const cellCoord: number[] = [];
  const v = new Float32Array(8);
  const EDGES = [
    [0, 1], [2, 3], [4, 5], [6, 7],
    [0, 2], [1, 3], [4, 6], [5, 7],
    [0, 4], [1, 5], [2, 6], [3, 7],
  ];
  for (const [bi, buf] of samples) {
    const bx = bi % nbx, by = Math.floor(bi / nbx) % nby, bz = Math.floor(bi / (nbx * nby));
    for (let k = 0; k < B; k++)
      for (let j = 0; j < B; j++)
        for (let i = 0; i < B; i++) {
          const gx = bx * B + i, gy = by * B + j, gz = bz * B + k;
          if (gx >= ncx || gy >= ncy || gz >= ncz) continue;
          let mask = 0;
          for (let c = 0; c < 8; c++) {
            const val = buf[i + (c & 1) + BP * (j + ((c >> 1) & 1) + BP * (k + ((c >> 2) & 1)))];
            v[c] = val;
            if (val < 0) mask |= 1 << c;
          }
          if (mask === 0 || mask === 255) continue;
          if (region) {
            const r = region(ox + (gx + 0.5) * h, oy + (gy + 0.5) * h, oz + (gz + 0.5) * h);
            if (inside ? r > 0 : r < -overlap) continue;
          }
          let sx = 0, sy = 0, sz = 0, cnt = 0;
          for (const [a, b] of EDGES) {
            const va = v[a], vb = v[b];
            if (va < 0 === vb < 0) continue;
            const t = va / (va - vb);
            const ax = a & 1, ay = (a >> 1) & 1, az = (a >> 2) & 1;
            const bx2 = b & 1, by2 = (b >> 1) & 1, bz2 = (b >> 2) & 1;
            sx += ax + (bx2 - ax) * t;
            sy += ay + (by2 - ay) * t;
            sz += az + (bz2 - az) * t;
            cnt++;
          }
          const vid = pos.length / 3;
          pos.push(ox + (gx + sx / cnt) * h, oy + (gy + sy / cnt) * h, oz + (gz + sz / cnt) * h);
          vertBrick.push(bi);
          cellVert.set(gx + ncx * (gy + ncy * gz), vid);
          // 角点 0 在内部？以及三条从角点 0 出发的边是否跨越
          const inside0 = v[0] < 0 ? 1 : 0;
          const ex = v[0] < 0 !== v[1] < 0 ? 1 : 0;
          const ey = v[0] < 0 !== v[2] < 0 ? 1 : 0;
          const ez = v[0] < 0 !== v[4] < 0 ? 1 : 0;
          cellSign.push(inside0 | (ex << 1) | (ey << 2) | (ez << 3));
          cellCoord.push(gx, gy, gz);
        }
  }

  const nv = pos.length / 3;
  const positions = new Float32Array(pos);
  const normals = new Float32Array(nv * 3);
  const colors = new Float32Array(nv * 3);
  const detail = new Float32Array(nv * 4);
  const skinIndex = new Uint16Array(nv * 4);
  const skinWeight = new Float32Array(nv * 4);
  const tags = new Float32Array(nv);

  // ---- 投影到表面 + 梯度法线 + 属性 ----
  const iters = opts.project ?? 2;
  const eps = h * 0.35;
  const neps = h * 0.6;
  const boneW = new Map<number, number>();
  for (let vi = 0; vi < nv; vi++) {
    const list = brickLists.get(vertBrick[vi])!;
    let x = positions[vi * 3], y = positions[vi * 3 + 1], z = positions[vi * 3 + 2];
    for (let it = 0; it < iters; it++) {
      const d = evalList(prims, list, x, y, z);
      const g = gradient(prims, list, x, y, z, eps);
      const gl2 = g[0] * g[0] + g[1] * g[1] + g[2] * g[2];
      if (gl2 < 1e-12) break;
      let step = d / gl2;
      const maxStep = h * 0.75 / Math.sqrt(gl2);
      step = Math.max(-maxStep, Math.min(maxStep, step));
      x -= g[0] * step;
      y -= g[1] * step;
      z -= g[2] * step;
    }
    positions[vi * 3] = x;
    positions[vi * 3 + 1] = y;
    positions[vi * 3 + 2] = z;
    const g = gradient(prims, list, x, y, z, neps);
    const gl = Math.hypot(g[0], g[1], g[2]) || 1;
    normals[vi * 3] = g[0] / gl;
    normals[vi * 3 + 1] = g[1] / gl;
    normals[vi * 3 + 2] = g[2] / gl;
    if (region && !inside) {
      const r = region(x, y, z);
      const t = Math.min(1, Math.max(0, (h * 0.5 - r) / overlap));
      if (t > 0) {
        const inset = t * Math.min(h * 0.25, 0.0015);
        positions[vi * 3] -= normals[vi * 3] * inset;
        positions[vi * 3 + 1] -= normals[vi * 3 + 1] * inset;
        positions[vi * 3 + 2] -= normals[vi * 3 + 2] * inset;
      }
    }

    // 属性
    const dfinal = evalList(prims, list, x, y, z);
    let wsum = 0, cr = 0, cg = 0, cb = 0, d0 = 0, d1 = 0, d2 = 0, d3 = 0;
    let bestTag = 0, bestTagW = -1;
    boneW.clear();
    const paints: number[] = [];
    for (let li = 0; li < list.length; li++) {
      const pr = prims[list[li]];
      if (pr.op === OP_PAINT) {
        paints.push(list[li]);
        continue;
      }
      const di = primDistance(pr, x, y, z);
      const ls = loftSeg, lf = loftFrac;
      let gap: number;
      if (pr.op === OP_ADD) gap = di - dfinal;
      else if (pr.op === OP_SUB) gap = Math.abs(-di - dfinal);
      else gap = Math.abs(di - dfinal);
      const width = pr.wk > 0 ? pr.wk : Math.max(pr.k * 0.45, h * 0.8);
      const w = gap <= 0 ? 1 : Math.exp(-(gap / width) * (gap / width) * 2.5);
      if (w < 1e-4) continue;
      wsum += w;
      cr += pr.color[0] * w;
      cg += pr.color[1] * w;
      cb += pr.color[2] * w;
      d0 += pr.detail[0] * w;
      d1 += pr.detail[1] * w;
      d2 += pr.detail[2] * w;
      d3 += pr.detail[3] * w;
      if (opts.rigid) {
        if (w > bestTagW) {
          bestTagW = w;
          bestTag = pr.tag;
          boneW.clear();
          boneW.set(pr.bone, 1);
        }
      } else {
        if (pr.type === LOFT && pr.sb) {
          // 放样体：在相邻 9 个站点上做窗口平均，得到平滑的骨骼过渡
          const c = ls + lf, n = pr.sb.length;
          let tw = 0;
          for (let q = Math.max(0, Math.ceil(c - 4)); q <= Math.min(n - 1, Math.floor(c + 4)); q++) tw += 4.5 - Math.abs(q - c);
          for (let q = Math.max(0, Math.ceil(c - 4)); q <= Math.min(n - 1, Math.floor(c + 4)); q++) {
            const b = pr.sb[q];
            boneW.set(b, (boneW.get(b) ?? 0) + (w * (4.5 - Math.abs(q - c))) / tw);
          }
        } else boneW.set(pr.bone, (boneW.get(pr.bone) ?? 0) + w);
        if (w > bestTagW) {
          bestTagW = w;
          bestTag = pr.tag;
        }
      }
    }
    if (wsum > 0) {
      cr /= wsum;
      cg /= wsum;
      cb /= wsum;
      d0 /= wsum;
      d1 /= wsum;
      d2 /= wsum;
      d3 /= wsum;
    }
    // 涂色基本体按顺序覆盖
    for (const pi of paints) {
      const pr = prims[pi];
      const di = primDistance(pr, x, y, z);
      if (di > pr.falloff) continue;
      const t = di <= 0 ? pr.strength : pr.strength * smooth01(1 - di / pr.falloff);
      const m = pr.paintMask;
      if (m & 1) {
        cr += (pr.color[0] - cr) * t;
        cg += (pr.color[1] - cg) * t;
        cb += (pr.color[2] - cb) * t;
      }
      if (m & 2) d0 += (pr.detail[0] - d0) * t;
      if (m & 4) d1 += (pr.detail[1] - d1) * t;
      if (m & 8) d2 += (pr.detail[2] - d2) * t;
      if (m & 16) d3 += (pr.detail[3] - d3) * t;
    }
    colors[vi * 3] = cr;
    colors[vi * 3 + 1] = cg;
    colors[vi * 3 + 2] = cb;
    detail[vi * 4] = d0;
    detail[vi * 4 + 1] = d1;
    detail[vi * 4 + 2] = d2;
    detail[vi * 4 + 3] = d3;
    tags[vi] = bestTag;

    // 取权重最大的 4 根骨骼
    const arr = Array.from(boneW.entries()).sort((a, b) => b[1] - a[1]).slice(0, 4);
    let ws = 0;
    for (const [, w] of arr) ws += w;
    for (let k = 0; k < 4; k++) {
      skinIndex[vi * 4 + k] = arr[k] ? arr[k][0] : 0;
      skinWeight[vi * 4 + k] = arr[k] && ws > 0 ? arr[k][1] / ws : 0;
    }
    if (ws === 0) skinWeight[vi * 4] = 1;
  }

  // ---- 生成四边形 ----
  const idx: number[] = [];
  const AX = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ];
  for (let vi = 0; vi < nv; vi++) {
    const flags = cellSign[vi];
    const gx = cellCoord[vi * 3], gy = cellCoord[vi * 3 + 1], gz = cellCoord[vi * 3 + 2];
    for (let axis = 0; axis < 3; axis++) {
      if (!(flags & (2 << axis))) continue;
      const a1 = AX[(axis + 1) % 3], a2 = AX[(axis + 2) % 3];
      const c1 = [gx - a1[0], gy - a1[1], gz - a1[2]];
      const c2 = [gx - a1[0] - a2[0], gy - a1[1] - a2[1], gz - a1[2] - a2[2]];
      const c3 = [gx - a2[0], gy - a2[1], gz - a2[2]];
      if (c2[0] < 0 || c2[1] < 0 || c2[2] < 0) continue;
      const v1 = cellVert.get(c1[0] + ncx * (c1[1] + ncy * c1[2]));
      const v2 = cellVert.get(c2[0] + ncx * (c2[1] + ncy * c2[2]));
      const v3 = cellVert.get(c3[0] + ncx * (c3[1] + ncy * c3[2]));
      if (v1 === undefined || v2 === undefined || v3 === undefined) continue;
      // 沿较短对角线切分
      const d02 = dist2(positions, vi, v2), d13 = dist2(positions, v1, v3);
      if (d02 < d13) {
        pushTri(idx, positions, normals, vi, v1, v2);
        pushTri(idx, positions, normals, vi, v2, v3);
      } else {
        pushTri(idx, positions, normals, vi, v1, v3);
        pushTri(idx, positions, normals, v1, v2, v3);
      }
    }
  }

  return { positions, normals, colors, detail, skinIndex, skinWeight, tags, index: new Uint32Array(idx), vertexCount: nv };
}

function clampI(v: number, n: number) {
  return v < 0 ? 0 : v >= n ? n - 1 : v;
}

function smooth01(t: number) {
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return t * t * (3 - 2 * t);
}

function dist2(p: Float32Array, a: number, b: number) {
  const dx = p[a * 3] - p[b * 3], dy = p[a * 3 + 1] - p[b * 3 + 1], dz = p[a * 3 + 2] - p[b * 3 + 2];
  return dx * dx + dy * dy + dz * dz;
}

/** 以梯度法线为准确定三角形朝向 */
function pushTri(idx: number[], p: Float32Array, n: Float32Array, a: number, b: number, c: number) {
  const ax = p[a * 3], ay = p[a * 3 + 1], az = p[a * 3 + 2];
  const ux = p[b * 3] - ax, uy = p[b * 3 + 1] - ay, uz = p[b * 3 + 2] - az;
  const wx = p[c * 3] - ax, wy = p[c * 3 + 1] - ay, wz = p[c * 3 + 2] - az;
  const fx = uy * wz - uz * wy, fy = uz * wx - ux * wz, fz = ux * wy - uy * wx;
  const nx = n[a * 3] + n[b * 3] + n[c * 3], ny = n[a * 3 + 1] + n[b * 3 + 1] + n[c * 3 + 1], nz = n[a * 3 + 2] + n[b * 3 + 2] + n[c * 3 + 2];
  if (fx * nx + fy * ny + fz * nz >= 0) idx.push(a, b, c);
  else idx.push(a, c, b);
}

const _g = [0, 0, 0];
/** 四面体差分求梯度（4 次求值） */
function gradient(prims: Prim[], list: ArrayLike<number>, x: number, y: number, z: number, e: number) {
  const a = evalList(prims, list, x + e, y - e, z - e);
  const b = evalList(prims, list, x - e, y - e, z + e);
  const c = evalList(prims, list, x - e, y + e, z - e);
  const d = evalList(prims, list, x + e, y + e, z + e);
  _g[0] = a - b - c + d;
  _g[1] = -a - b + c + d;
  _g[2] = -a + b - c + d;
  const inv = 1 / (4 * e);
  _g[0] *= inv;
  _g[1] *= inv;
  _g[2] *= inv;
  return _g;
}

export function boundsOf(prims: Prim[]) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (const p of prims) {
    if (p.op !== OP_ADD) continue;
    for (let i = 0; i < 3; i++) {
      min[i] = Math.min(min[i], p.min[i] - p.k - p.noiseAmp);
      max[i] = Math.max(max[i], p.max[i] + p.k + p.noiseAmp);
    }
  }
  return new THREE.Box3(new THREE.Vector3(min[0], min[1], min[2]), new THREE.Vector3(max[0], max[1], max[2]));
}
