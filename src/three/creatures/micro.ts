import * as THREE from "three";
import { Sculpt } from "../sculpt/sdf";
import { meshAsync } from "../sculpt/meshPool";
import type { MeshData } from "../sculpt/mesher";
import { geometryFrom } from "../sculpt/rig";
import { organicMaterial, OrganicOptions } from "../materials";
import { StageModel, disposeGroup, rng } from "../util";
import { keys } from "../sculpt/rig";

/**
 * 显微镜下的三站：早期细胞、蓝细菌、真核细胞。
 * 细胞膜用边缘发光的半透明材质，内部结构（拟核、核糖体、细胞器）清晰可见。
 */

const TAU = Math.PI * 2;

function staticMesh(d: MeshData, mat: THREE.Material) {
  const g = geometryFrom(d);
  g.deleteAttribute("skinIndex");
  g.deleteAttribute("skinWeight");
  const m = new THREE.Mesh(g, mat);
  m.castShadow = false;
  m.receiveShadow = false;
  return m;
}

/** 在有机材质上叠加“缢缩”形变：细胞二分裂时中部收紧 */
function withPinch(mat: THREE.MeshPhysicalMaterial, axisLen: number) {
  const u = { uPinch: { value: 0 }, uStretch: { value: 0 }, uLen: { value: axisLen } };
  const prev = mat.onBeforeCompile;
  const key = mat.customProgramCacheKey();
  mat.customProgramCacheKey = () => key + "-pinch";
  mat.onBeforeCompile = (sh, r) => {
    prev.call(mat, sh, r);
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nuniform float uPinch, uStretch, uLen;")
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
{
  float xn = transformed.x / uLen;
  float k = 1.0 - uPinch * exp(-xn * xn * 18.0);
  transformed.yz *= k;
  transformed.x *= 1.0 + uStretch;
}`,
      );
  };
  return u;
}

const membraneLook = (color: string, rim: string, opacity: number): OrganicOptions => ({
  roughness: 0.16,
  clearcoat: 1,
  clearcoatRoughness: 0.12,
  opacity,
  rim: 0.75,
  rimColor: rim,
  wrinkleFreq: 6,
  bump: 0.6,
  mottle: 0.15,
  mottleFreq: 2,
  emissive: color,
  emissiveIntensity: 0.1,
  irid: 0.5,
});

/** 膜：正面写入深度（景深、遮蔽按细胞表面计算），背面单独画一层，保留通透感 */
function membrane(d: MeshData, mat: THREE.MeshPhysicalMaterial, order: number) {
  mat.depthWrite = true;
  mat.side = THREE.FrontSide;
  const m = staticMesh(d, mat);
  m.renderOrder = order;
  return m;
}

/** 膜表面的蛋白与脂质头部：在网格表面撒布的小颗粒 */
function studs(d: MeshData, n: number, r: number, colors: string[], seed: number, sink = 0.2) {
  const rand = rng(seed);
  const geo = new THREE.IcosahedronGeometry(r, 1);
  const mesh = new THREE.InstancedMesh(geo, new THREE.MeshPhysicalMaterial({ roughness: 0.35, clearcoat: 0.6 }), n);
  const o = new THREE.Object3D(), N = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), cs = colors.map((c) => new THREE.Color(c));
  for (let i = 0; i < n; i++) {
    const k = Math.floor(rand() * d.vertexCount) * 3;
    N.set(d.normals[k], d.normals[k + 1], d.normals[k + 2]);
    o.position.set(d.positions[k], d.positions[k + 1], d.positions[k + 2]).addScaledVector(N, -r * sink);
    o.quaternion.setFromUnitVectors(up, N);
    const s = 0.6 + rand() * 0.8;
    o.scale.set(s, s * (0.7 + rand() * 0.9), s);
    o.updateMatrix();
    mesh.setMatrixAt(i, o.matrix);
    mesh.setColorAt(i, cs[Math.floor(rand() * cs.length)]);
  }
  return mesh;
}

/** 拥挤的细胞质：各种蛋白复合体 */
function crowd(n: number, place: (r: () => number) => THREE.Vector3, size: [number, number], colors: string[], seed: number) {
  const rand = rng(seed);
  const geo = new THREE.IcosahedronGeometry(1, 1);
  const mesh = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ roughness: 0.5 }), n);
  const o = new THREE.Object3D(), cs = colors.map((c) => new THREE.Color(c));
  for (let i = 0; i < n; i++) {
    o.position.copy(place(rand));
    o.rotation.set(rand() * 6, rand() * 6, rand() * 6);
    const s = size[0] + rand() ** 2 * (size[1] - size[0]);
    o.scale.set(s, s * (0.6 + rand() * 0.7), s * (0.6 + rand() * 0.7));
    o.updateMatrix();
    mesh.setMatrixAt(i, o.matrix);
    mesh.setColorAt(i, cs[Math.floor(rand() * cs.length)]);
  }
  return mesh;
}

/** 超螺旋 DNA：三维随机游走再平滑 */
function supercoil(seed: number, n: number, box: THREE.Vector3, r: number, color: string, emissive: string) {
  const rand = rng(seed);
  const pts: THREE.Vector3[] = [];
  const p = new THREE.Vector3();
  const v = new THREE.Vector3(1, 0, 0);
  for (let i = 0; i < n; i++) {
    v.add(new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).multiplyScalar(0.9)).normalize();
    p.addScaledVector(v, 0.12);
    // 限制在拟核区域内
    if (Math.abs(p.x) > box.x) v.x -= Math.sign(p.x) * 0.8;
    if (Math.abs(p.y) > box.y) v.y -= Math.sign(p.y) * 0.8;
    if (Math.abs(p.z) > box.z) v.z -= Math.sign(p.z) * 0.8;
    // 叠加小尺度的螺旋
    const a = i * 1.7;
    pts.push(p.clone().add(new THREE.Vector3(Math.cos(a), Math.sin(a), Math.cos(a * 0.5)).multiplyScalar(0.03)));
  }
  // 真正的双链：两股沿同一中轴互相缠绕
  const axis = new THREE.CatmullRomCurve3(pts, true);
  const M = n * 5, frames = axis.computeFrenetFrames(M, true);
  const mk = (ph: number) => Array.from({ length: M }, (_, i) => {
    const q = axis.getPointAt(i / M), a = i * 0.62 + ph;
    return q.addScaledVector(frames.normals[i], Math.cos(a) * r * 1.25).addScaledVector(frames.binormals[i], Math.sin(a) * r * 1.25);
  });
  const mat = new THREE.MeshPhysicalMaterial({ color, emissive: new THREE.Color(emissive), emissiveIntensity: 0.55, roughness: 0.3, clearcoat: 0.5 });
  const m = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(mk(0), true), M * 2, r * 0.62, 6, true), mat);
  m.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(mk(Math.PI), true), M * 2, r * 0.62, 6, true), mat));
  return m;
}

// ===========================================================================
// 1. 早期细胞（LUCA 概念模型）

function sculptProkaryote() {
  const s = new Sculpt({ k: 0.1, color: "#9ddc7c", wrinkle: 0.5 });
  s.cone([-1.35, 0, 0], [1.35, 0, 0], 1.0, 0.96, { noise: [0.04, 1.2] });
  const inner = new Sculpt({ k: 0.1, color: "#cdf2a8" });
  inner.cone([-1.3, 0, 0], [1.3, 0, 0], 0.9, 0.86, { noise: [0.03, 1.2] });
  return { s, inner };
}

export function prepareProkaryote() {
  const { s, inner } = sculptProkaryote();
  void meshAsync("pro:wall", s.prims, { voxel: 0.02 });
  void meshAsync("pro:mem", inner.prims, { voxel: 0.02 });
}

export async function buildProkaryote(): Promise<StageModel> {
  const { s, inner } = sculptProkaryote();
  const [wallD, memD] = await Promise.all([meshAsync("pro:wall", s.prims, { voxel: 0.02 }), meshAsync("pro:mem", inner.prims, { voxel: 0.02 })]);
  const g = new THREE.Group();
  const cell = new THREE.Group();
  g.add(cell);
  const wallMat = organicMaterial(membraneLook("#2a6a24", "#d0ffa8", 0.16));
  const memMat = organicMaterial({ ...membraneLook("#3a7a2a", "#e6ffc8", 0.14), wrinkleFreq: 14 });
  const pinchW = withPinch(wallMat, 1.35);
  const pinchM = withPinch(memMat, 1.3);
  const wall = membrane(wallD, wallMat, 5);
  const mem = membrane(memD, memMat, 4);
  const back = new THREE.Mesh(wall.geometry, organicMaterial({ ...membraneLook("#2a5a24", "#a8e890", 0.35), side: THREE.BackSide }));
  const pinchB = withPinch(back.material as THREE.MeshPhysicalMaterial, 1.35);
  back.renderOrder = -1;
  cell.add(back, mem, wall);
  const wallStuds = studs(wallD, 5200, 0.022, ["#c8e88a", "#a8d070", "#e8d890", "#7ab860"], 3, 0.4);
  cell.add(wallStuds);
  const soup = crowd(1500, (r) => {
    const a = r() * TAU, q = Math.sqrt(r()) * 0.8;
    return new THREE.Vector3((r() - 0.5) * 3.2, Math.cos(a) * q, Math.sin(a) * q);
  }, [0.014, 0.042], ["#d8a858", "#88c878", "#5aa0a8", "#e8d8a0", "#c87858"], 6);
  cell.add(soup);

  // 拟核 DNA（两份：分裂时各自分到一边）
  const dnaA = supercoil(7, 220, new THREE.Vector3(0.55, 0.38, 0.38), 0.018, "#f4ffb8", "#8fd84a");
  const dnaB = supercoil(9, 200, new THREE.Vector3(0.5, 0.35, 0.35), 0.018, "#f4ffb8", "#8fd84a");
  dnaB.visible = false;
  cell.add(dnaA, dnaB);
  // 质粒
  const plasmid = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.012, 6, 40), dnaA.material);
  plasmid.position.set(-0.85, 0.35, 0.2);
  plasmid.rotation.set(0.6, 0.3, 0);
  cell.add(plasmid);

  // 核糖体：大小两个亚基
  const rand = rng(11);
  const N = 420;
  const riboGeo = new THREE.SphereGeometry(0.035, 8, 6);
  const small = new THREE.SphereGeometry(0.025, 8, 6);
  small.translate(0.028, 0.02, 0);
  const merged = new THREE.BufferGeometry();
  {
    const a = riboGeo.toNonIndexed(), b = small.toNonIndexed();
    const pos = new Float32Array(a.attributes.position.count * 3 + b.attributes.position.count * 3);
    pos.set(a.attributes.position.array as Float32Array, 0);
    pos.set(b.attributes.position.array as Float32Array, a.attributes.position.count * 3);
    const nor = new Float32Array(pos.length);
    nor.set(a.attributes.normal.array as Float32Array, 0);
    nor.set(b.attributes.normal.array as Float32Array, a.attributes.position.count * 3);
    merged.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    merged.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
  }
  const ribo = new THREE.InstancedMesh(merged, new THREE.MeshStandardMaterial({ color: "#ffb870", roughness: 0.5, emissive: new THREE.Color("#7a3a10"), emissiveIntensity: 0.3 }), N);
  const riboBase: THREE.Vector3[] = [];
  const d = new THREE.Object3D();
  for (let i = 0; i < N; i++) {
    const x = (rand() - 0.5) * 2.4;
    const rr = Math.sqrt(rand()) * 0.78;
    const a = rand() * TAU;
    const p = new THREE.Vector3(x, Math.cos(a) * rr, Math.sin(a) * rr);
    riboBase.push(p);
    d.position.copy(p);
    d.rotation.set(rand() * 6, rand() * 6, rand() * 6);
    d.updateMatrix();
    ribo.setMatrixAt(i, d.matrix);
  }
  cell.add(ribo);

  // 鞭毛：基体马达 + 钩 + 螺旋丝
  const flag = new THREE.Group();
  const helix: THREE.Vector3[] = [];
  for (let i = 0; i <= 120; i++) {
    const t = i / 120;
    const r = 0.04 + Math.min(1, t * 6) * 0.2;
    helix.push(new THREE.Vector3(-t * 4.2, Math.cos(t * TAU * 5) * r, Math.sin(t * TAU * 5) * r));
  }
  const fMat = new THREE.MeshStandardMaterial({ color: "#d8f5c0", roughness: 0.4, emissive: new THREE.Color("#4a8a3a"), emissiveIntensity: 0.3 });
  flag.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(helix), 360, 0.022, 6), fMat));
  const motor = new THREE.Group();
  for (let k = 0; k < 4; k++) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.07 - k * 0.008, 0.014, 6, 20), new THREE.MeshStandardMaterial({ color: "#9ad07a", emissive: new THREE.Color("#3a6a2a"), emissiveIntensity: 0.4 }));
    ring.rotation.y = Math.PI / 2;
    ring.position.x = 0.12 - k * 0.05;
    motor.add(ring);
  }
  motor.position.x = 0.1;
  flag.add(motor);
  flag.position.set(-2.22, 0, 0);
  cell.add(flag);

  // 菌毛
  const pili = new THREE.Group();
  const pMat = new THREE.MeshStandardMaterial({ color: "#e4ffd0", roughness: 0.5 });
  for (let i = 0; i < 40; i++) {
    const a = rand() * TAU;
    const x = (rand() - 0.5) * 2.2;
    const dir = new THREE.Vector3(0, Math.cos(a), Math.sin(a));
    const st = new THREE.Vector3(x, 0, 0).addScaledVector(dir, 1.02);
    const en = st.clone().addScaledVector(dir, 0.3 + rand() * 0.45).add(new THREE.Vector3((rand() - 0.5) * 0.3, 0, 0));
    const mid = st.clone().lerp(en, 0.5).add(new THREE.Vector3((rand() - 0.5) * 0.1, (rand() - 0.5) * 0.1, 0));
    pili.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(st, mid, en), 6, 0.009, 4), pMat));
  }
  cell.add(pili);

  // 分裂出来的子细胞（二分裂动画的后半段）
  let mode: string | null = null;
  let modeT = 0;
  const anchors = {
    nucleoid: new THREE.Object3D(),
    flagellum: new THREE.Object3D(),
    membrane: new THREE.Object3D(),
    ribosome: new THREE.Object3D(),
  };
  anchors.nucleoid.position.set(0.1, 0.25, 0.4);
  anchors.flagellum.position.set(-3.2, 0.35, 0);
  anchors.membrane.position.set(0.9, -0.62, 0.72);
  anchors.ribosome.position.set(-0.6, -0.35, 0.55);
  Object.values(anchors).forEach((a) => cell.add(a));
  cell.position.y = 1.6;
  return {
    group: g,
    lift: 0,
    focus: new THREE.Vector3(-0.4, 1.6, 0),
    distance: 7.0,
    azimuth: 0.5,
    elevation: 0.12,
    anchors,
    actions: [{ id: "divide", label: "二分裂" }],
    play: (a) => {
      if (mode) return;
      mode = a;
      modeT = 0;
    },
    activeAction: () => mode,
    metersPerUnit: 2e-6 / 4.7,
    xrayLegend: [],
    setXray: (on) => {
      wall.visible = back.visible = !on;
      memMat.opacity = on ? 0.06 : 0.14;
      wallStuds.visible = !on;
    },
    update(t, dt) {
      modeT += dt;
      flag.rotation.x = t * 14;
      motor.rotation.x = t * 14;
      cell.position.y = 1.6 + Math.sin(t * 0.8) * 0.08;
      cell.rotation.z = Math.sin(t * 0.5) * 0.05;
      cell.rotation.x = Math.sin(t * 0.3) * 0.15;
      let pinch = 0, stretch = 0, split = 0;
      if (mode === "divide") {
        const k = modeT / 8;
        stretch = keys(k, [[0, 0], [0.3, 0.35], [0.85, 0.4], [1, 0]]);
        split = keys(k, [[0, 0], [0.2, 0], [0.45, 1], [0.9, 1], [1, 0]]);
        pinch = keys(k, [[0, 0], [0.4, 0], [0.75, 0.82], [0.88, 0.82], [1, 0]]);
        if (k >= 1) mode = null;
      }
      wallStuds.visible = pinch < 0.02 && stretch < 0.02;
      soup.scale.set(1 + stretch, 1 - pinch * 0.45, 1 - pinch * 0.45);
      pinchB.uPinch.value = pinch;
      pinchB.uStretch.value = stretch;
      pinchW.uPinch.value = pinchM.uPinch.value = pinch;
      pinchW.uStretch.value = pinchM.uStretch.value = stretch;
      // DNA 复制后分向两端
      dnaB.visible = split > 0.05;
      dnaA.position.x = split * 0.8 * (1 + stretch);
      dnaB.position.x = -split * 0.8 * (1 + stretch);
      dnaA.rotation.y = t * 0.05;
      (dnaB.material as THREE.MeshStandardMaterial).opacity = 1;
      // 核糖体随细胞拉伸
      const dm = new THREE.Object3D();
      for (let i = 0; i < N; i++) {
        const b = riboBase[i];
        const x = b.x * (1 + stretch);
        const kk = 1 - pinch * Math.exp(-((x / 1.35) ** 2) * 18);
        dm.position.set(x + Math.sin(t * 2 + i) * 0.01, b.y * kk, b.z * kk);
        dm.rotation.set(i, i * 2, t * 0.3 + i);
        dm.updateMatrix();
        ribo.setMatrixAt(i, dm.matrix);
      }
      ribo.instanceMatrix.needsUpdate = true;
    },
    dispose: () => disposeGroup(g),
  };
}

// ===========================================================================
// 2. 蓝细菌：念珠状丝状体、异形胞、类囊体、羧酶体、上升的氧气泡、沉淀的铁锈

function sculptCyano() {
  const cells = new Sculpt({ k: 0.12, color: "#3fbfa4", wrinkle: 0.3 });
  const thy = new Sculpt({ k: 0.02, color: "#1f9a70" });
  const n = 9;
  const centers: THREE.Vector3[] = [];
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    const x = (t - 0.5) * 7.2;
    const y = Math.sin(t * Math.PI * 1.2) * 0.45;
    centers.push(new THREE.Vector3(x, y, 0));
    const het = i === 3;
    const r = het ? 0.5 : 0.44;
    cells.ellipsoid([x, y, 0], [r * 0.95, r, r], null, { color: het ? "#c9d98a" : "#3fbfa4", noise: [0.015, 3] });
    if (!het) {
      // 类囊体：沿细胞周边的几层同心膜
      for (let k = 0; k < 3; k++) {
        const rr = 0.36 - k * 0.055;
        thy.ellipsoid([x, y, 0], [rr * 0.95, rr, rr], null, { k: 0 });
        thy.ellipsoid([x, y, 0], [rr * 0.95 - 0.018, rr - 0.018, rr - 0.018], null, { op: "sub", k: 0 });
      }
      thy.box([x, y, 0.5], [1, 1, 0.5], null, 0, { op: "sub", k: 0 });
    }
  }
  return { cells, thy, centers };
}

export function prepareCyano() {
  const { cells, thy } = sculptCyano();
  void meshAsync("cy:cells", cells.prims, { voxel: 0.025 });
  void meshAsync("cy:thy", thy.prims, { voxel: 0.012 });
}

export async function buildCyano(): Promise<StageModel> {
  const { cells, thy, centers } = sculptCyano();
  const [cd, td] = await Promise.all([meshAsync("cy:cells", cells.prims, { voxel: 0.025 }), meshAsync("cy:thy", thy.prims, { voxel: 0.012 })]);
  const g = new THREE.Group();
  const fil = new THREE.Group();
  g.add(fil);
  const cellMat = organicMaterial(membraneLook("#0e5a4a", "#b8fff0", 0.2));
  const cellMesh = membrane(cd, cellMat, 5);
  const cs = studs(cd, 5200, 0.017, ["#3ad0a0", "#1a9a78", "#a8f0b8", "#e8e08a"], 8, 0.3);
  fil.add(cs);
  const thyMesh = staticMesh(td, organicMaterial({ roughness: 0.35, emissive: "#1a8a60", emissiveIntensity: 0.35, clearcoat: 0.5, side: THREE.DoubleSide }));
  fil.add(thyMesh, cellMesh);
  // 胶鞘
  const sheath = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(centers.map((c) => c.clone())), 80, 0.62, 20), organicMaterial({ ...membraneLook("#0a3a30", "#9ff0e0", 0.05), vertexColors: false }));
  sheath.geometry.setAttribute("aDetail", new THREE.BufferAttribute(new Float32Array(sheath.geometry.attributes.position.count * 4), 4));
  sheath.renderOrder = 6;
  (sheath.material as THREE.MeshPhysicalMaterial).depthWrite = false;
  fil.add(sheath);
  // 羧酶体（多面体）与异形胞里的固氮颗粒
  const rand = rng(23);
  const carbGeo = new THREE.IcosahedronGeometry(0.05, 0);
  const carb = new THREE.InstancedMesh(carbGeo, new THREE.MeshStandardMaterial({ color: "#f0e6a0", flatShading: true, emissive: new THREE.Color("#6a6020"), emissiveIntensity: 0.4 }), 60);
  const dd = new THREE.Object3D();
  let ci = 0;
  centers.forEach((c, i) => {
    if (i === 3) return;
    for (let k = 0; k < 7; k++) {
      dd.position.copy(c).add(new THREE.Vector3((rand() - 0.5) * 0.35, (rand() - 0.5) * 0.3, (rand() - 0.5) * 0.3));
      dd.rotation.set(rand() * 6, rand() * 6, 0);
      dd.updateMatrix();
      carb.setMatrixAt(ci++, dd.matrix);
    }
  });
  carb.count = ci;
  fil.add(carb);
  const hetCore = new THREE.Mesh(new THREE.SphereGeometry(0.16, 20, 14), new THREE.MeshStandardMaterial({ color: "#f6f0b8", emissive: new THREE.Color("#8a8040"), emissiveIntensity: 0.4 }));
  hetCore.position.copy(centers[3]);
  fil.add(hetCore);

  // 氧气泡（上升）与铁锈颗粒（沉淀）——条带状铁建造的来源
  const bubbleMat = new THREE.MeshPhysicalMaterial({ color: "#e8fffb", transparent: true, opacity: 0.35, roughness: 0.05, clearcoat: 1, depthWrite: false, emissive: new THREE.Color("#4acfb0"), emissiveIntensity: 0.15 });
  const NB = 70;
  const bubbles = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 16, 12), bubbleMat, NB);
  const bData = Array.from({ length: NB }, () => ({ x: (rand() - 0.5) * 7, y: rand() * 6 - 1, z: (rand() - 0.5) * 2, r: 0.03 + rand() * 0.09, v: 0.3 + rand() * 0.5, ph: rand() * TAU }));
  g.add(bubbles);
  const NR = 90;
  const rust = new THREE.InstancedMesh(new THREE.TetrahedronGeometry(1, 0), new THREE.MeshStandardMaterial({ color: "#b0502a", roughness: 0.8, flatShading: true }), NR);
  const rData = Array.from({ length: NR }, () => ({ x: (rand() - 0.5) * 10, y: rand() * 7 - 2, z: (rand() - 0.5) * 5 - 1, r: 0.02 + rand() * 0.04, v: 0.08 + rand() * 0.1, ph: rand() * TAU }));
  g.add(rust);

  let mode: string | null = null;
  let modeT = 0;
  const anchors = { thylakoid: new THREE.Object3D(), heterocyst: new THREE.Object3D(), bubble: new THREE.Object3D(), rust: new THREE.Object3D() };
  anchors.thylakoid.position.copy(centers[5]).add(new THREE.Vector3(0, 0.45, 0.3));
  anchors.heterocyst.position.copy(centers[3]).add(new THREE.Vector3(0, 0.3, 0.5));
  fil.add(anchors.thylakoid, anchors.heterocyst);
  anchors.bubble.position.set(1.8, 3.2, 0.3);
  anchors.rust.position.set(-2.6, -0.6, 1.2);
  g.add(anchors.bubble, anchors.rust);
  fil.position.y = 1.4;
  return {
    group: g,
    lift: 0,
    focus: new THREE.Vector3(0.2, 1.75, 0),
    distance: 9.8,
    azimuth: 0.55,
    elevation: 0.1,
    anchors,
    actions: [{ id: "burst", label: "强光下的光合作用" }],
    play: (a) => {
      if (mode) return;
      mode = a;
      modeT = 0;
    },
    activeAction: () => mode,
    metersPerUnit: 8e-6 / 0.95,
    xrayLegend: [],
    setXray: (on) => {
      cellMat.opacity = on ? 0.06 : 0.2;
      cs.visible = !on;
      sheath.visible = !on;
    },
    update(t, dt) {
      modeT += dt;
      let boost = 1;
      if (mode === "burst") {
        const k = modeT / 6;
        boost = 1 + keys(k, [[0, 0], [0.2, 3], [0.8, 3], [1, 0]]);
        if (k >= 1) mode = null;
      }
      // 丝状体的滑行摆动
      fil.rotation.z = Math.sin(t * 0.3) * 0.05;
      fil.rotation.x = Math.sin(t * 0.2) * 0.2;
      fil.position.y = 1.4 + Math.sin(t * 0.6) * 0.06;
      (thyMesh.material as THREE.MeshPhysicalMaterial).emissiveIntensity = 0.3 + (boost - 1) * 0.25 + Math.sin(t * 2) * 0.05;
      const dm = new THREE.Object3D();
      bData.forEach((b, i) => {
        b.y += b.v * dt * boost;
        if (b.y > 6) {
          b.y = 0.8 + (rand() - 0.5) * 0.6;
          b.x = (rand() - 0.5) * 7;
        }
        dm.position.set(b.x + Math.sin(t * 2 + b.ph) * 0.06, b.y, b.z);
        dm.scale.setScalar(b.r * Math.min(1, (b.y - 0.5) * 2 + 0.3));
        dm.updateMatrix();
        bubbles.setMatrixAt(i, dm.matrix);
      });
      bubbles.instanceMatrix.needsUpdate = true;
      rData.forEach((r, i) => {
        r.y -= r.v * dt;
        if (r.y < -2) r.y = 5;
        dm.position.set(r.x + Math.sin(t * 0.5 + r.ph) * 0.2, r.y, r.z);
        dm.rotation.set(t * 0.5 + r.ph, t * 0.3, 0);
        dm.scale.setScalar(r.r);
        dm.updateMatrix();
        rust.setMatrixAt(i, dm.matrix);
      });
      rust.instanceMatrix.needsUpdate = true;
    },
    dispose: () => disposeGroup(g),
  };
}

// ===========================================================================
// 3. 真核细胞：细胞核（核孔、核仁）、内质网、高尔基体、线粒体、细胞骨架与运输囊泡，
//    以及“内共生”动画：一个细菌被吞入，成为线粒体

function sculptEuk() {
  const cell = new Sculpt({ k: 0.4, color: "#6fb6ff", wrinkle: 0.4 });
  cell.sphere([0, 0, 0], 2.3, { noise: [0.12, 0.6] });
  cell.ellipsoid([1.8, -0.4, 0.6], [0.9, 0.6, 0.6], null, { k: 0.5, noise: [0.05, 1] });
  cell.ellipsoid([-1.2, 1.2, -1.2], [0.8, 0.7, 0.6], null, { k: 0.6, noise: [0.05, 1] });
  const nuc = new Sculpt({ k: 0.05, color: "#9ab8ff" });
  nuc.sphere([0, 0, 0], 0.95);
  nuc.sphere([0, 0, 0], 0.9, { op: "sub", k: 0 });
  nuc.box([0, 0, 1.2], [1.5, 1.5, 1.2], [0, 0.6, 0], 0, { op: "sub", k: 0.02 });
  // 核孔
  const rand = rng(3);
  for (let i = 0; i < 40; i++) {
    const u = rand() * TAU, v = Math.acos(2 * rand() - 1);
    nuc.sphere([Math.sin(v) * Math.cos(u) * 0.93, Math.cos(v) * 0.93, Math.sin(v) * Math.sin(u) * 0.93], 0.05, { op: "sub", k: 0.01 });
  }
  // 内质网：层层包绕核的连续片层，边缘相连
  const er = new Sculpt({ k: 0.05, color: "#7fcfff" });
  for (let k = 0; k < 5; k++) {
    const r = 1.13 + k * 0.135;
    er.loft(Array.from({ length: 12 }, (_, i) => {
      const u = i / 11, a = -0.75 + u * (2.0 - k * 0.12) + k * 0.05;
      return { c: [Math.cos(a) * r, -0.15 + Math.sin(a * 2 + k) * 0.08, Math.sin(a) * r] as [number, number, number], w: 0.028, t: (0.5 - k * 0.05) * Math.pow(Math.sin(Math.PI * (0.12 + u * 0.76)), 0.5), e: 2.6 };
    }), { noise: [0.02, 3], caps: [2, 2] });
  }
  for (let k = 0; k < 4; k++) er.cone([Math.cos(0.2 + k * 0.4) * 1.1, -0.35 + k * 0.12, Math.sin(0.2 + k * 0.4) * 1.1], [Math.cos(0.25 + k * 0.4) * 1.72, -0.4 + k * 0.13, Math.sin(0.25 + k * 0.4) * 1.72], 0.035, 0.03);
  // 高尔基体：一叠弯曲扁囊，边缘膨大并出芽
  const golgi = new Sculpt({ k: 0.02, color: "#ffd66a" });
  for (let k = 0; k < 6; k++) {
    const R0 = 0.62 - Math.abs(k - 2.5) * 0.045;
    golgi.loft(Array.from({ length: 9 }, (_, i) => {
      const u = i / 8, a = -0.95 + u * 1.9;
      return { c: [1.0 + Math.cos(a) * R0, -1.12 + k * 0.085 + Math.cos(a) * 0.05, 0.55 + Math.sin(a) * R0] as [number, number, number], w: 0.13 * Math.pow(Math.sin(Math.PI * (0.12 + u * 0.76)), 0.4), t: 0.02 + 0.012 * Math.abs(u * 2 - 1) ** 3 };
    }), { caps: [2, 2], noise: [0.008, 7] });
    for (const u of [-1, 1]) golgi.sphere([1.0 + Math.cos(u * 1.15) * R0, -1.1 + k * 0.085, 0.55 + Math.sin(u * 1.15) * R0], 0.045, { color: "#ffe8a8" });
  }
  // 线粒体：外膜 + 嵴（剖开半边）
  const mito = new Sculpt({ k: 0.02, color: "#ff9a5c" });
  // 内膜向内折叠成迷宫般的嵴；朝向观众的一侧剖开
  mito.cone([-0.42, 0, 0], [0.42, 0, 0], 0.235, 0.235, { color: "#e0683a", noise: [0.01, 4] });
  mito.cone([-0.42, 0, 0], [0.42, 0, 0], 0.212, 0.212, { op: "sub", k: 0 });
  mito.cone([-0.41, 0, 0], [0.41, 0, 0], 0.2, 0.2, { color: "#ffa870" });
  mito.cone([-0.41, 0, 0], [0.41, 0, 0], 0.18, 0.18, { op: "sub", k: 0 });
  for (let i = 0; i < 11; i++) {
    const x = -0.5 + i * 0.1, up = i % 2 ? 1 : -1;
    mito.loft([{ c: [x, up * 0.19, 0], w: 0.2, t: 0.016 }, { c: [x + 0.012, up * 0.06, 0], w: 0.2, t: 0.02 }, { c: [x - 0.008, -up * 0.09, 0], w: 0.18, t: 0.022 }], { up: [1, 0, 0], k: 0.014, color: "#ffc490", caps: [0.3, 1] });
  }
  mito.box([0, 0, 0.46], [1, 1, 0.4], null, 0, { op: "sub", k: 0.01 });
  return { cell, nuc, er, golgi, mito };
}

export function prepareEuk() {
  const S = sculptEuk();
  void meshAsync("euk:cell", S.cell.prims, { voxel: 0.04 });
  void meshAsync("euk:nuc", S.nuc.prims, { voxel: 0.012 });
  void meshAsync("euk:er", S.er.prims, { voxel: 0.014 });
  void meshAsync("euk:golgi", S.golgi.prims, { voxel: 0.01 });
  void meshAsync("euk:mito", S.mito.prims, { voxel: 0.008 });
}

export async function buildEuk(): Promise<StageModel> {
  const S = sculptEuk();
  const [cd, nd, ed, gd, md] = await Promise.all([
    meshAsync("euk:cell", S.cell.prims, { voxel: 0.04 }),
    meshAsync("euk:nuc", S.nuc.prims, { voxel: 0.012 }),
    meshAsync("euk:er", S.er.prims, { voxel: 0.014 }),
    meshAsync("euk:golgi", S.golgi.prims, { voxel: 0.01 }),
    meshAsync("euk:mito", S.mito.prims, { voxel: 0.008 }),
  ]);
  const g = new THREE.Group();
  const cell = new THREE.Group();
  g.add(cell);
  const cellMat = organicMaterial(membraneLook("#0d2a55", "#b8dcff", 0.12));
  const cellMesh = membrane(cd, cellMat, 6);
  cell.add(cellMesh);
  const cback = new THREE.Mesh(cellMesh.geometry, organicMaterial({ ...membraneLook("#122a6a", "#8ab8ff", 0.3), side: THREE.BackSide }));
  cback.renderOrder = -1;
  cell.add(cback);
  const cst = studs(cd, 2600, 0.02, ["#9ac8ff", "#6a9af0", "#d8b8ff", "#ffd8a0"], 4, 0.3);
  cell.add(cst);
  cell.add(crowd(1300, (r) => {
    const v = new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).normalize().multiplyScalar(1.15 + Math.cbrt(r()) * 0.92);
    return v;
  }, [0.012, 0.036], ["#6a9ae0", "#b88ad8", "#e8b878", "#78c8c0", "#e0e8ff"], 12));
  const nucMesh = staticMesh(nd, organicMaterial({ roughness: 0.3, clearcoat: 0.6, emissive: "#203a80", emissiveIntensity: 0.25, side: THREE.DoubleSide }));
  cell.add(nucMesh, studs(nd, 700, 0.024, ["#c8d8ff", "#8aa8f0"], 9, 0.2));
  const nucleolus = new THREE.Mesh(new THREE.SphereGeometry(0.32, 24, 16), new THREE.MeshStandardMaterial({ color: "#f0d27a", emissive: new THREE.Color("#8a6a1a"), emissiveIntensity: 0.4, roughness: 0.6 }));
  nucleolus.position.set(0.2, 0.15, -0.2);
  cell.add(nucleolus);
  const chrom = supercoil(17, 260, new THREE.Vector3(0.55, 0.55, 0.55), 0.02, "#cfdcff", "#6a88e0");
  cell.add(chrom);
  const erMesh = staticMesh(ed, organicMaterial({ roughness: 0.3, clearcoat: 0.6, emissive: "#1e5c86", emissiveIntensity: 0.3 }));
  cell.add(erMesh, studs(ed, 1900, 0.02, ["#ffb088", "#ffd0a0"], 7, 0));
  const golgiMesh = staticMesh(gd, organicMaterial({ roughness: 0.35, clearcoat: 0.6, emissive: "#8a6a1a", emissiveIntensity: 0.3 }));
  cell.add(golgiMesh);
  const mitoMat = organicMaterial({ roughness: 0.35, clearcoat: 0.6, emissive: "#7a2e0e", emissiveIntensity: 0.35, side: THREE.DoubleSide });
  const mitoGeo = staticMesh(md, mitoMat).geometry;
  const rand = rng(37);
  const mitos: THREE.Mesh[] = [];
  const mitoPos: Array<[number, number, number]> = [[1.35, 0.65, 0.7], [0.9, -1.35, -0.4], [-1.4, -0.9, 0.7], [-0.3, 1.5, -0.8], [1.3, 0.3, -1.2], [-1.6, 0.4, -0.5]];
  for (const p of mitoPos) {
    const m = new THREE.Mesh(mitoGeo, mitoMat);
    m.position.set(...p);
    m.rotation.set((rand() - 0.5) * 0.9, (rand() - 0.5) * 1.2, rand() * 3);
    m.scale.setScalar(1.05 + rand() * 0.3);
    cell.add(m);
    mitos.push(m);
  }
  // 细胞骨架：从中心体放射出的微管
  const mtMat = new THREE.MeshStandardMaterial({ color: "#d8f0ff", emissive: new THREE.Color("#5a8ab0"), emissiveIntensity: 0.4, transparent: true, opacity: 0.55 });
  const centro = new THREE.Vector3(-0.9, -0.9, 0.9);
  const tracks: THREE.CatmullRomCurve3[] = [];
  for (let i = 0; i < 26; i++) {
    const dir = new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize();
    const end = centro.clone().addScaledVector(dir, 1.6 + rand() * 1.4);
    if (end.length() > 2.1) end.setLength(2.1);
    const mid = centro.clone().lerp(end, 0.5).add(new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).multiplyScalar(0.3));
    const c = new THREE.CatmullRomCurve3([centro.clone(), mid, end]);
    tracks.push(c);
    cell.add(new THREE.Mesh(new THREE.TubeGeometry(c, 30, 0.012, 4), mtMat));
  }
  const centMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.18, 9), new THREE.MeshStandardMaterial({ color: "#fff0a0", emissive: new THREE.Color("#a09040"), emissiveIntensity: 0.5 }));
  centMesh.position.copy(centro);
  cell.add(centMesh);
  // 沿微管运输的囊泡
  const NV = 30;
  const ves = new THREE.InstancedMesh(new THREE.SphereGeometry(0.06, 12, 8), new THREE.MeshPhysicalMaterial({ color: "#ffe6a8", emissive: new THREE.Color("#a08040"), emissiveIntensity: 0.4, roughness: 0.2, clearcoat: 1 }), NV);
  const vData = Array.from({ length: NV }, (_, i) => ({ track: i % tracks.length, u: rand(), v: 0.08 + rand() * 0.1, dir: rand() < 0.5 ? 1 : -1 }));
  cell.add(ves);

  // 内共生：一个 α-变形菌从外面游来，被细胞膜吞入
  const bact = new THREE.Group();
  const bMat = organicMaterial({ ...membraneLook("#6a2a0e", "#ffc8a0", 0.7), vertexColors: false });
  (bMat as THREE.MeshPhysicalMaterial).color.set("#ff9a5c");
  const bGeo = new THREE.CapsuleGeometry(0.2, 0.5, 8, 16);
  bGeo.rotateZ(Math.PI / 2);
  bGeo.setAttribute("aDetail", new THREE.BufferAttribute(new Float32Array(bGeo.attributes.position.count * 4), 4));
  bact.add(new THREE.Mesh(bGeo, bMat));
  const bFlag = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(Array.from({ length: 30 }, (_, i) => new THREE.Vector3(-0.45 - i * 0.04, Math.sin(i * 0.8) * 0.05, Math.cos(i * 0.8) * 0.05))), 60, 0.012, 4), new THREE.MeshStandardMaterial({ color: "#ffd8b8" }));
  bact.add(bFlag);
  const cup = new THREE.Mesh(new THREE.SphereGeometry(0.42, 24, 16, 0, TAU, 0, Math.PI * 0.6), organicMaterial({ ...membraneLook("#0d2a55", "#b8dcff", 0.3), vertexColors: false }));
  cup.geometry.setAttribute("aDetail", new THREE.BufferAttribute(new Float32Array(cup.geometry.attributes.position.count * 4), 4));
  (cup.material as THREE.MeshPhysicalMaterial).color.set("#8fc4ff");
  cup.visible = false;
  g.add(bact, cup);
  bact.visible = false;

  let mode: string | null = null;
  let modeT = 0;
  const anchors = { nucleus: new THREE.Object3D(), mito: new THREE.Object3D(), er: new THREE.Object3D(), golgi: new THREE.Object3D(), cytoskeleton: new THREE.Object3D() };
  anchors.nucleus.position.set(0, 0.95, 0.4);
  anchors.mito.position.set(1.35, 0.95, 0.8);
  anchors.er.position.set(-1.1, -0.2, 0.9);
  anchors.golgi.position.set(1.4, -0.9, 0.9);
  anchors.cytoskeleton.position.set(-1.2, -1.2, 1.3);
  Object.values(anchors).forEach((a) => cell.add(a));
  cell.position.y = 2.4;
  return {
    group: g,
    lift: 0,
    focus: new THREE.Vector3(0, 2.4, 0),
    distance: 8.4,
    azimuth: 0.35,
    elevation: 0.12,
    anchors,
    actions: [{ id: "endosym", label: "内共生：吞下一个细菌" }],
    play: (a) => {
      if (mode) return;
      mode = a;
      modeT = 0;
    },
    activeAction: () => mode,
    metersPerUnit: 30e-6 / 4.6,
    xrayLegend: [],
    setXray: (on) => {
      cellMat.opacity = on ? 0.04 : 0.12;
      cst.visible = !on;
    },
    update(t, dt) {
      modeT += dt;
      cell.rotation.y = t * 0.05;
      cell.position.y = 2.4 + Math.sin(t * 0.5) * 0.06;
      mitos.forEach((m, i) => {
        m.rotation.z += dt * 0.1 * (i % 2 ? 1 : -1);
        m.position.y += Math.sin(t * 0.7 + i) * 0.0008;
      });
      chrom.rotation.y = -t * 0.08;
      const dm = new THREE.Object3D();
      vData.forEach((v, i) => {
        v.u += v.v * dt * v.dir;
        if (v.u > 1 || v.u < 0) {
          v.dir *= -1;
          v.u = THREE.MathUtils.clamp(v.u, 0, 1);
        }
        dm.position.copy(tracks[v.track].getPoint(v.u));
        dm.updateMatrix();
        ves.setMatrixAt(i, dm.matrix);
      });
      ves.instanceMatrix.needsUpdate = true;
      // 内共生动画
      if (mode === "endosym") {
        const k = modeT / 9;
        bact.visible = true;
        const outside = new THREE.Vector3(6, 3.6, 2.5);
        const door = new THREE.Vector3(2.35, 2.8, 0.9);
        const inside = new THREE.Vector3(1.1, 2.7, 0.5);
        const p = k < 0.45 ? outside.clone().lerp(door, keys(k / 0.45, [[0, 0], [1, 1]])) : door.clone().lerp(inside, keys((k - 0.45) / 0.4, [[0, 0], [1, 1]]));
        bact.position.copy(p);
        bact.lookAt(inside);
        bact.rotateY(-Math.PI / 2);
        bFlag.rotation.x = t * 12;
        const c = keys(k, [[0, 0], [0.38, 0], [0.5, 1], [0.7, 1], [0.85, 0.6], [1, 0]]);
        cup.visible = c > 0.02;
        cup.position.copy(p);
        cup.scale.setScalar(0.6 + c * 0.6);
        cup.lookAt(outside);
        cup.rotateX(Math.PI / 2);
        (cup.material as THREE.MeshPhysicalMaterial).opacity = 0.3 * c;
        if (k >= 1) {
          mode = null;
          bact.visible = false;
          cup.visible = false;
        }
      }
    },
    dispose: () => disposeGroup(g),
  };
}
