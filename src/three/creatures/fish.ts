import * as THREE from "three";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import { Sculpt } from "../sculpt/sdf";
import { meshAsync } from "../sculpt/meshPool";
import { geometryFrom, skinnedFrom, Poser, anchor, keys } from "../sculpt/rig";
import { organicMaterial, eyeMaterial } from "../materials";
import { StageModel, disposeGroup, rng } from "../util";
import { T3 } from "../sculpt/vec";
import { spineBones, finFan, skeletonFrom, jawedMeshes, jawedSkin, BoneSpec, xrayController, newRig, swimWave } from "./kit";

const TAU = Math.PI * 2;

// ===========================================================================
// 5. 昆明鱼（Myllokunmingia fengjiaoa）：约 2.8 cm，最早的脊椎动物之一

function sculptMyllokunmingia() {
  const s = new Sculpt({ k: 0.12, color: "#e3b08c", wrinkle: 0.1 });
  const N = 11;
  const pts: T3[] = Array.from({ length: N }, (_, i) => [2.15 - (i / (N - 1)) * 4.7, 0, 0]);
  const spine = spineBones(s, { prefix: "sp", parent: "root", points: pts });
  // 纺锤形侧扁的身体：轮廓由截面直接给出
  const bn = (x: number) => spine.reduce((b, _, k) => (Math.abs(pts[k][0] - x) < Math.abs(pts[b][0] - x) ? k : b), 0);
  const st = ([[2.42, 0.1, 0.09, 0.09, -0.01], [2.28, 0.17, 0.19, 0.18, 0], [2.0, 0.205, 0.27, 0.27, 0], [1.6, 0.225, 0.33, 0.34, 0], [1.0, 0.225, 0.38, 0.38, 0], [0.3, 0.2, 0.38, 0.35, 0], [-0.5, 0.155, 0.31, 0.28, 0], [-1.3, 0.1, 0.21, 0.19, 0], [-2.0, 0.05, 0.12, 0.11, 0.01], [-2.55, 0.018, 0.04, 0.04, 0.02]] as const).map(([x, w, t, b, y]) => ({ c: [x, y, 0] as T3, w, t, b, bone: spine[bn(x)] }));
  s.loft(st, { k: 0.04, caps: [0.8, 0.6] });
  const topAt = (x: number) => {
    for (let q = 0; q < st.length - 1; q++) if (x <= st[q].c[0] && x >= st[q + 1].c[0]) {
      const f = (st[q].c[0] - x) / (st[q].c[0] - st[q + 1].c[0]);
      return (st[q].t + (st[q + 1].t - st[q].t) * f) * 0.9;
    }
    return 0.03;
  };
  s.ellipsoid([0, 0.5, 0], [3.2, 0.3, 0.5], null, { op: "paint", color: "#9a5a3c", falloff: 0.28, strength: 0.8 });
  s.ellipsoid([2.05, 0.2, 0], [0.5, 0.2, 0.3], null, { op: "paint", color: "#7a4a3a", falloff: 0.14, strength: 0.6 });
  // 鳃囊开口与口
  for (let i = 0; i < 6; i++) for (const sd of [1, -1]) {
    const x = 1.72 - i * 0.135;
    s.ellipsoid([x, -0.05, sd * 0.215], [0.035, 0.12, 0.04], [0, 0, 0.22], { op: "paint", color: "#c0392e", falloff: 0.03, strength: 0.85, bone: "sp1" });
    s.ellipsoid([x + 0.045, -0.05, sd * 0.235], [0.011, 0.105, 0.03], [0, 0, 0.22], { op: "sub", k: 0.018, bone: "sp1" });
  }
  s.ellipsoid([2.46, -0.05, 0], [0.09, 0.03, 0.06], null, { op: "sub", k: 0.02, bone: "sp0", color: "#5a2020" });
  for (const sd of [1, -1]) s.sphere([2.12, 0.1, sd * 0.185], 0.07, { op: "sub", k: 0.02, bone: "sp0" });
  // 帆状背鳍、腹侧鳍褶、尾鳍
  const f = { rays: 26, r: 0.014, thin: 0.009, color: "#efc0a0", ray: "#d89878" };
  const boneU = (x0: number, x1: number) => (u: number) => spine[bn(x0 + (x1 - x0) * u)];
  finFan(s, { ...f, a: [1.25, topAt(1.25) - 0.03, 0], b: [-0.9, topAt(-0.9) - 0.02, 0], tips: [[1.1, 0.42, 0], [0.55, 0.78, 0], [-0.05, 0.86, 0], [-0.7, 0.6, 0], [-1.25, 0.26, 0]], bone: boneU(1.25, -0.9) });
  finFan(s, { ...f, a: [0.1, -topAt(0.1) + 0.04, 0], b: [-1.8, -topAt(-1.8) + 0.02, 0], tips: [[0.0, -0.38, 0], [-0.6, -0.52, 0], [-1.3, -0.42, 0], [-1.95, -0.2, 0]], bone: boneU(0.1, -1.8) });
  finFan(s, { ...f, rays: 18, a: [-2.0, 0.1, 0], b: [-2.0, -0.09, 0], tips: [[-2.1, 0.36, 0], [-2.55, 0.4, 0], [-2.95, 0.12, 0], [-2.95, -0.1, 0], [-2.55, -0.32, 0], [-2.1, -0.28, 0]], bone: "sp9" });
  return { s, spine, pts };
}

function innerMyllokunmingia(skin: Sculpt) {
  const s = new Sculpt({ k: 0.03 });
  for (const b of skin.bones.slice(1)) s.addBone(b.name, b.parent >= 0 ? skin.bones[b.parent].name : null, b.pos);
  const bone = (x: number) => {
    let best = "sp0", d = 1e9;
    for (const b of skin.bones.slice(1)) {
      const dd = Math.abs(b.pos.x - x);
      if (dd < d) {
        d = dd;
        best = b.name;
      }
    }
    return best;
  };
  // 脊索（发亮的黄白色）与其上方的神经管
  for (let i = 0; i < 22; i++) {
    const x0 = 1.85 - i * 0.2, x1 = x0 - 0.2;
    const r = 0.055 * (1 - i / 26);
    s.cone([x0, 0.04, 0], [x1, 0.04, 0], r, r, { bone: bone(x0), color: "#fff1c4" });
    s.cone([x0, 0.13, 0], [x1, 0.13, 0], r * 0.45, r * 0.45, { bone: bone(x0), color: "#f3c6e6" });
  }
  // 消化道与心脏
  s.chain([[1.3, -0.14, 0], [0.4, -0.2, 0], [-0.6, -0.16, 0], [-1.4, -0.1, 0]], [0.06, 0.07, 0.05, 0.035], { bone: "sp4", color: "#a2603c" });
  s.sphere([1.55, -0.22, 0], 0.07, { bone: "sp1", color: "#c63b3b" });
  // 脑
  s.ellipsoid([1.98, 0.1, 0], [0.14, 0.08, 0.1], null, { bone: "sp0", color: "#f0c8e8" });
  return s;
}

function skeletonMyllokunmingia(skin: Sculpt) {
  const specs: BoneSpec[] = [];
  for (let i = 0; i < 20; i++) {
    const x0 = 1.8 - i * 0.2;
    const bone = skin.bones.slice(1).reduce((b, c) => (Math.abs(c.pos.x - x0) < Math.abs(b.pos.x - x0) ? c : b)).name;
    specs.push({ bone, kind: "vertebra", a: [x0, 0.04, 0], b: [x0 - 0.2, 0.04, 0], r: 0.04 * (1 - i / 24), tag: 3 });
  }
  // 鳃弓
  for (let i = 0; i < 6; i++) {
    const x = 1.74 - i * 0.13;
    for (const sd of [1, -1]) specs.push({ bone: "sp1", kind: "rib", a: [x, 0.05, sd * 0.05], b: [x, -0.25, sd * 0.05], r: 0.014, tag: 10, side: [0, 0, sd], down: [0, -1, 0] });
  }
  return skeletonFrom(skin, specs, (s) => {
    s.ellipsoid([2.02, 0.08, 0], [0.2, 0.13, 0.15], null, { bone: "sp0", tag: 1, k: 0.02 });
    for (const sd of [1, -1]) s.torus([2.03, 0.12, sd * 0.13], 0.075, 0.012, [Math.PI / 2, 0, 0], { bone: "sp0", tag: 1 });
  });
}

export function prepareMyllokunmingia() {
  const { s } = sculptMyllokunmingia();
  void meshAsync("myllo:skin", s.prims, { voxel: 0.0105 });
  void meshAsync("myllo:inner", innerMyllokunmingia(s).prims, { voxel: 0.0105 });
}

export async function buildMyllokunmingia(): Promise<StageModel> {
  const { s, spine } = sculptMyllokunmingia();
  const rig = newRig(s);
  const inner = innerMyllokunmingia(s);
  const [skinD, innerD] = await Promise.all([meshAsync("myllo:skin", s.prims, { voxel: 0.0105 }), meshAsync("myllo:inner", inner.prims, { voxel: 0.0105 })]);
  const skinMat = organicMaterial({
    roughness: 0.26,
    clearcoat: 0.8,
    clearcoatRoughness: 0.18,
    opacity: 0.8,
    stripes: { axis: [1, 0, 0], freq: 5.2, strength: 0.5, chevron: 1.6 },
    wrinkleFreq: 30,
    bump: 1,
    rim: 0.5,
    rimColor: "#ffd8b8",
    mottle: 0.12,
    sss: [0.6, 0.4, 0.3],
    irid: 0.35,
  });
  // 半透明皮肤写入深度，景深与大气才能按鱼身而不是背景计算
  skinMat.depthWrite = true;
  const skin = skinnedFrom(rig, geometryFrom(skinD), skinMat);
  skin.renderOrder = 3;
  const innerMat = organicMaterial({ roughness: 0.4, emissive: "#6a3a20", emissiveIntensity: 0.35, mottle: 0.1 });
  const innerMesh = skinnedFrom(rig, geometryFrom(innerD), innerMat);
  const eyeMat = eyeMaterial("#1a120c", { sclera: "#2a2622", irisSize: 0.8, pupil: 0.7 });
  for (const sd of [1, -1]) {
    const e = new THREE.Mesh(new THREE.SphereGeometry(0.075, 20, 14), eyeMat);
    e.position.set(-0.03, 0.1, sd * 0.165);
    e.rotation.y = sd > 0 ? 0 : Math.PI;
    rig.bones.sp0.add(e);
  }

  const g = new THREE.Group();
  g.add(rig.root);
  rig.root.position.y = 1.6;

  // 鱼群：同一张网格的克隆在远处游动
  const school: Array<{ root: THREE.Object3D; bones: string[]; r: number; y: number; sp: number; ph: number; s: number }> = [];
  const rand = rng(5);
  for (let i = 0; i < 9; i++) {
    const c = cloneSkinned(rig.root);
    const sc = 0.55 + rand() * 0.4;
    c.scale.setScalar(sc);
    g.add(c);
    school.push({ root: c, bones: spine, r: 3.5 + rand() * 5.5, y: 0.9 + rand() * 3.6, sp: 0.18 + rand() * 0.12, ph: rand() * TAU, s: sc });
  }

  const xr = xrayController({ key: "myllo", rig, skins: [skin], skeleton: () => skeletonMyllokunmingia(s), voxel: 0.012, ghostColor: "#ffd9b8", hide: [innerMesh] });
  const P = new Poser(rig);
  let mode: string | null = null;
  let modeT = 0;
  const anchors = {
    notochord: anchor(rig, "sp4", [0.3, 0.1, 0.18]),
    head: anchor(rig, "sp0", [2.2, 0.25, 0.15]),
    gills: anchor(rig, "sp1", [1.45, -0.1, 0.25]),
    myomere: anchor(rig, "sp6", [-0.6, 0.12, 0.2]),
    fin: anchor(rig, "sp3", [0.5, 0.75, 0]),
  };
  return {
    group: g,
    lift: 0,
    focus: new THREE.Vector3(0, 1.6, 0),
    distance: 7.6,
    azimuth: 0.4,
    elevation: 0.06,
    anchors,
    actions: [{ id: "cruise", label: "巡游一圈" }],
    play: (a) => {
      if (mode) return;
      mode = a;
      modeT = 0;
    },
    activeAction: () => mode,
    follow: rig.root,
    metersPerUnit: 0.028 / 4.8,
    xrayLegend: [1, 3, 10],
    setXray: (v) => xr.set(v),
    update(t, dt) {
      modeT += dt;
      let speed = 1;
      if (mode === "cruise") {
        const T = modeT / 9;
        const a = keys(T, [[0, 0], [1, TAU]]);
        const R = 3;
        rig.root.position.set(R * Math.sin(a), 1.6 + Math.sin(a * 2) * 0.4, -(R - R * Math.cos(a)));
        rig.root.rotation.y = a;
        speed = 1.6;
        if (T >= 1) mode = null;
      } else {
        rig.root.position.set(Math.sin(t * 0.4) * 0.15, 1.6 + Math.sin(t * 0.7) * 0.12, 0);
        rig.root.rotation.y = Math.sin(t * 0.3) * 0.12;
      }
      swimWave(P, spine, t, 0.55, 1.6 * speed, 0.9);
      P.apply();
      for (const f of school) {
        const a = f.ph + t * f.sp;
        f.root.position.set(Math.cos(a) * f.r, f.y + Math.sin(t * 0.5 + f.ph) * 0.3, Math.sin(a) * f.r - 10.5);
        f.root.rotation.y = -a - Math.PI / 2;
        for (let i = 0; i < f.bones.length; i++) {
          const b = f.root.getObjectByName(f.bones[i]);
          if (!b) continue;
          const u = i / (f.bones.length - 1);
          b.rotation.set(0, Math.sin(t * 9 + f.ph - u * TAU * 0.9) * 0.1 * (0.15 + u * u), 0);
        }
      }
    },
    dispose: () => {
      disposeGroup(g);
      xr.ghost.dispose();
    },
  };
}

// ===========================================================================
// 6. 初始全颌鱼（Entelognathus primordialis）：约 20 cm，带骨甲、有硬骨鱼式颌骨

function sculptEntelognathus() {
  const s = new Sculpt({ k: 0.1, color: "#6b7f8e", scales: 1, gloss: 0.3 });
  const N = 10;
  const pts: T3[] = Array.from({ length: N }, (_, i) => {
    const t = i / (N - 1);
    return [2.0 - t * 4.6, t > 0.75 ? (t - 0.75) * 1.2 : 0, 0];
  });
  const spine = spineBones(s, { prefix: "sp", parent: "root", points: pts });
  s.addBone("jaw", "sp0", [1.5, -0.2, 0]);
  const bn = (x: number) => spine[pts.reduce((b, q, k) => (Math.abs(q[0] - x) < Math.abs(pts[b][0] - x) ? k : b), 0)];
  s.loft(
    ([[2.32, -0.02, 0.17, 0.12, 0.1], [2.15, 0.0, 0.29, 0.21, 0.17], [1.8, 0.02, 0.37, 0.33, 0.24], [1.35, 0.03, 0.42, 0.42, 0.35], [0.8, 0.03, 0.43, 0.47, 0.43], [0.2, 0.02, 0.38, 0.45, 0.42], [-0.5, 0.02, 0.28, 0.36, 0.33], [-1.2, 0.05, 0.17, 0.24, 0.21], [-1.8, 0.13, 0.1, 0.16, 0.13], [-2.3, 0.3, 0.055, 0.1, 0.08], [-2.85, 0.62, 0.02, 0.045, 0.04]] as const).map(([x, y, w, t, b]) => ({ c: [x, y, 0] as T3, w, t, b, e: x > 0.2 ? 2.3 : 2, bone: bn(x) })),
    { k: 0.06, caps: [0.8, 0.6] },
  );
  s.ellipsoid([0, -0.62, 0], [3.4, 0.4, 0.9], null, { op: "paint", color: "#b4bcb4", falloff: 0.24, strength: 0.9, paints: ["color", "scales"], scales: 0.6 });
  s.ellipsoid([-0.4, 0.72, 0], [3.2, 0.4, 0.7], null, { op: "paint", color: "#2c4454", falloff: 0.32, strength: 0.8 });
  for (let i = 0; i < 22; i++) {
    const x = 0.3 - (i % 11) * 0.22, y = i < 11 ? 0.2 + Math.sin(i * 2.1) * 0.06 : 0.03 + Math.sin(i * 1.7) * 0.05;
    for (const sd of [1, -1]) s.sphere([x + (i % 2) * 0.05, y + (x < -1.2 ? 0.1 : 0), sd * (0.38 + x * 0.1)], 0.055 + 0.02 * Math.sin(i * 3), { op: "paint", color: "#1e3240", falloff: 0.035, strength: 0.75 });
  }
  // 下颌：独立骨骼，带膜质骨板与颏部
  s.with({ bone: "jaw", color: "#8a8468", scales: 0.5, k: 0.03, gloss: 0.4 }, () => {
    for (const sd of [1, -1]) s.chain([[1.25, -0.245, sd * 0.34], [1.7, -0.24, sd * 0.31], [2.08, -0.222, sd * 0.19], [2.27, -0.2, sd * 0.05]], [0.085, 0.085, 0.075, 0.06]);
    s.ellipsoid([1.7, -0.29, 0], [0.52, 0.055, 0.3], null, { k: 0.05, color: "#c8c0a4" });
  });
  // 上颌缘：与下颌在口裂处相接
  for (const sd of [1, -1]) s.chain([[1.25, -0.085, sd * 0.36], [1.7, -0.085, sd * 0.33], [2.08, -0.08, sd * 0.21], [2.28, -0.075, sd * 0.07]], [0.085, 0.082, 0.07, 0.062], { bone: "sp0", k: 0.05, color: "#8a8468" });
  // 口裂沿头侧后延
  s.loft([{ c: [2.5, -0.145, 0], w: 0.3, t: 0.014 }, { c: [2.0, -0.155, 0], w: 0.42, t: 0.013 }, { c: [1.45, -0.165, 0], w: 0.5, t: 0.007 }], { op: "sub", k: 0.018, bone: "sp0", color: "#30161a", caps: [0.2, 0.2] });
  for (const sd of [1, -1]) s.sphere([1.84, 0.13, sd * 0.36], 0.098, { op: "sub", k: 0.03, bone: "sp0" });
  for (const sd of [1, -1]) for (const q of [0, 1]) s.sphere([2.2 - q * 0.07, 0.09 + q * 0.035, sd * 0.16], 0.022, { op: "sub", k: 0.012, bone: "sp0", color: "#1a1210" });
  // 鳍
  const f = { r: 0.02, thin: 0.012, color: "#7d97a6", ray: "#4e6676" };
  finFan(s, { ...f, rays: 18, a: [-0.1, 0.4, 0], b: [-0.95, 0.3, 0], tips: [[-0.42, 0.85, 0], [-0.75, 1.0, 0], [-1.02, 0.8, 0], [-1.2, 0.42, 0]], bone: "sp5" });
  finFan(s, { ...f, rays: 14, a: [-0.95, -0.2, 0], b: [-1.5, -0.08, 0], tips: [[-1.15, -0.5, 0], [-1.45, -0.55, 0], [-1.72, -0.28, 0]], bone: "sp6" });
  finFan(s, { ...f, rays: 26, a: [-1.9, 0.08, 0], b: [-2.9, 0.62, 0], tips: [[-2.05, -0.42, 0], [-2.45, -0.5, 0], [-2.62, -0.12, 0], [-2.85, 0.28, 0], [-3.2, 0.72, 0]], bone: (u) => (u < 0.5 ? "sp8" : "sp9") });
  finFan(s, { ...f, rays: 14, a: [-2.0, 0.28, 0], b: [-2.85, 0.68, 0], tips: [[-2.2, 0.55, 0], [-2.6, 0.82, 0], [-3.15, 0.98, 0]], bone: "sp9" });
  for (const sd of [1, -1] as const) {
    const n = sd > 0 ? "L" : "R";
    s.addBone(`pec.${n}`, "sp1", [1.0, -0.3, sd * 0.4]);
    s.addBone(`pel.${n}`, "sp5", [-0.55, -0.32, sd * 0.2]);
    s.chain([[0.95, -0.27, sd * 0.34], [0.8, -0.34, sd * 0.52], [0.68, -0.38, sd * 0.64]], [0.12, 0.095, 0.05], { bone: `pec.${n}`, k: 0.06, color: "#5a7484" });
    finFan(s, { ...f, rays: 17, a: [0.93, -0.36, sd * 0.6], b: [0.55, -0.34, sd * 0.5], tips: [[0.72, -0.5, sd * 1.12], [0.42, -0.54, sd * 1.2], [0.14, -0.5, sd * 1.05], [0.05, -0.42, sd * 0.78]], bone: `pec.${n}` });
    finFan(s, { ...f, rays: 11, a: [-0.5, -0.32, sd * 0.2], b: [-0.85, -0.26, sd * 0.16], tips: [[-0.72, -0.55, sd * 0.52], [-0.98, -0.55, sd * 0.5], [-1.15, -0.38, sd * 0.3]], bone: `pel.${n}` });
  }
  return { s, spine, pts };
}

/** 头甲与躯甲：比身体略大一圈的骨板，后缘叠压；板间骨缝用刻线与深色勾出 */
function sculptArmor(skin: Sculpt, part: 0 | 1) {
  const s = new Sculpt({ k: 0.02, color: "#6a5e40", scales: 1, gloss: 0.5 });
  for (const b of skin.bones.slice(1)) s.addBone(b.name, b.parent >= 0 ? skin.bones[b.parent].name : null, b.pos);
  const ring = (o: number, list: ReadonlyArray<readonly [number, number, number, number, number]>, bone: string, op: "add" | "sub" = "add") =>
    s.loft(list.map(([x, y, w, t, b]) => ({ c: [x, y, 0] as T3, w: w + o, t: t + o, b: b + o, e: 2.3 })), { bone, op, k: op === "sub" ? 0.004 : 0.01, caps: op === "sub" ? [0.6, 0.6] : [0.5, 0.08] });
  const seam = (pts: T3[], bone: string) => s.chain(pts, pts.map(() => 0.012), { op: "sub", k: 0.016, bone, color: "#1c1810" });
  if (part === 0) {
    const L = [[2.4, -0.015, 0.14, 0.1, 0.09], [2.26, 0.0, 0.23, 0.17, 0.13], [2.1, 0.0, 0.31, 0.23, 0.18], [1.8, 0.02, 0.37, 0.33, 0.24], [1.35, 0.03, 0.42, 0.42, 0.35], [0.98, 0.03, 0.43, 0.455, 0.4]] as const;
    ring(0.03, L, "sp0");
    ring(-0.03, [...L, [0.6, 0.03, 0.42, 0.44, 0.4]] as const, "sp0", "sub");
    s.box([1.6, -1.16, 0], [2, 1, 2], null, 0, { op: "sub", k: 0.02, bone: "sp0" });
    for (const sd of [1, -1]) {
      s.sphere([1.84, 0.13, sd * 0.42], 0.125, { op: "sub", k: 0.02, bone: "sp0" });
      s.torus([1.84, 0.13, sd * 0.37], 0.122, 0.02, [Math.PI / 2, 0, 0], { bone: "sp0", k: 0.015, color: "#7d7050" });
      const at = (x: number, a: number): T3 => {
        let q = 0;
        while (q < L.length - 2 && x < L[q + 1][0]) q++;
        const f = (L[q][0] - x) / (L[q][0] - L[q + 1][0]), g = (k: number) => L[q][k] + (L[q + 1][k] - L[q][k]) * f + (k > 1 ? 0.034 : 0);
        const c = Math.cos(a), sn = Math.sin(a), e = 2 / 2.3;
        return [x, g(1) + Math.sign(sn) * Math.abs(sn) ** e * g(3), sd * Math.abs(c) ** e * g(2)];
      };
      const line = (x0: number, a0: number, x1: number, a1: number) => seam(Array.from({ length: 7 }, (_, i) => at(x0 + ((x1 - x0) * i) / 6, a0 + ((a1 - a0) * i) / 6 + Math.sin(i * 1.9) * 0.02)), "sp0");
      line(2.2, 1.57, 1.0, 1.57);
      line(1.62, 1.57, 1.68, 0.75);
      line(1.68, 0.75, 1.0, 0.85);
      line(1.3, 1.57, 1.34, 0.82);
      line(1.68, 0.75, 1.62, -0.1);
      line(1.62, 0.1, 1.0, 0.12);
      line(1.3, 0.12, 1.28, -0.35);
      line(2.05, 1.5, 2.0, 0.6);
    }
  } else {
    const L = [[1.06, 0.03, 0.43, 0.46, 0.41], [0.8, 0.03, 0.43, 0.47, 0.43], [0.5, 0.025, 0.415, 0.465, 0.43], [0.28, 0.02, 0.39, 0.455, 0.42]] as const;
    ring(0.042, L, "sp1");
    ring(-0.03, [[1.3, 0.03, 0.42, 0.45, 0.4], ...L, [0.0, 0.02, 0.36, 0.44, 0.4]] as const, "sp1", "sub");
    for (const sd of [1, -1]) {
      s.sphere([0.92, -0.3, sd * 0.42], 0.15, { op: "sub", k: 0.03, bone: "sp1" });
      seam([[1.06, 0.36, sd * 0.36], [0.7, 0.37, sd * 0.37], [0.3, 0.33, sd * 0.34]], "sp1");
      seam([[1.06, 0.03, sd * 0.475], [0.7, 0.05, sd * 0.475], [0.3, 0.03, sd * 0.44]], "sp1");
      seam([[0.68, 0.51, 0], [0.7, 0.43, sd * 0.29], [0.7, 0.37, sd * 0.37]], "sp1");
    }
    s.cone([1.05, 0.52, 0], [0.3, 0.52, 0], 0.03, 0.05, { bone: "sp1", k: 0.05 });
  }
  s.ellipsoid([1.2, -0.5, 0], [1.6, 0.34, 0.7], null, { op: "paint", color: "#a89c78", falloff: 0.18, strength: 0.7 });
  s.ellipsoid([1.2, 0.6, 0], [1.6, 0.22, 0.5], null, { op: "paint", color: "#40392a", falloff: 0.22, strength: 0.7 });
  return s;
}

function skeletonEntelognathus(skin: Sculpt, pts: T3[]) {
  const specs: BoneSpec[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    for (let k = 0; k < 3; k++) {
      const u0 = k / 3, u1 = (k + 1) / 3;
      specs.push({ bone: `sp${i}`, kind: "vertebra", a: [a[0] + (b[0] - a[0]) * u0, a[1] + (b[1] - a[1]) * u0, 0], b: [a[0] + (b[0] - a[0]) * u1, a[1] + (b[1] - a[1]) * u1, 0], r: 0.045 * (1 - i / 12), tag: 3 });
    }
  }
  for (const sd of [1, -1] as const) {
    const n = sd > 0 ? "L" : "R";
    specs.push({ bone: "sp1", kind: "plate", a: [1.05, 0.1, sd * 0.3], b: [1.0, -0.3, sd * 0.42], r: 0.05, tag: 5 });
    specs.push({ bone: `pec.${n}`, kind: "shaft", a: [1.0, -0.3, sd * 0.45], b: [0.8, -0.38, sd * 0.62], r: 0.04, tag: 6 });
    for (let k = 0; k < 6; k++) specs.push({ bone: `pec.${n}`, kind: "ray", a: [0.8, -0.38, sd * 0.62], b: [0.9 - k * 0.12, -0.5, sd * (0.95 - k * 0.02)], r: 0.018, tag: 10 });
    specs.push({ bone: `pel.${n}`, kind: "plate", a: [-0.5, -0.3, sd * 0.1], b: [-0.55, -0.42, sd * 0.28], r: 0.04, tag: 5 });
    for (let k = 0; k < 4; k++) specs.push({ bone: `pel.${n}`, kind: "ray", a: [-0.55, -0.42, sd * 0.28], b: [-0.6 - k * 0.12, -0.52, sd * 0.55], r: 0.014, tag: 10 });
  }
  for (let k = 0; k < 8; k++) specs.push({ bone: "sp9", kind: "ray", a: [-2.0, 0.3, 0], b: [-2.3 - k * 0.08, 0.5 + k * 0.08 - (k > 4 ? (k - 4) * 0.25 : 0), 0], r: 0.015, tag: 10 });
  return skeletonFrom(skin, specs, (s) => {
    s.ellipsoid([1.62, 0.1, 0], [0.42, 0.26, 0.3], null, { bone: "sp0", tag: 1, k: 0.03 });
    for (const sd of [1, -1]) s.torus([1.82, 0.14, sd * 0.28], 0.1, 0.02, [Math.PI / 2, 0, 0], { bone: "sp0", tag: 1 });
    // 上颌骨（前上颌骨、上颌骨）与下颌（齿骨）
    for (const sd of [1, -1]) {
      s.chain([[1.3, -0.16, sd * 0.3], [1.8, -0.18, sd * 0.28], [2.12, -0.2, sd * 0.1]], [0.035, 0.035, 0.03], { bone: "sp0", tag: 2 });
      s.chain([[1.2, -0.32, sd * 0.28], [1.7, -0.3, sd * 0.26], [2.1, -0.28, sd * 0.08]], [0.04, 0.035, 0.03], { bone: "jaw", tag: 2 });
    }
    for (let k = 0; k < 9; k++) {
      const u = k / 8;
      for (const sd of [1, -1]) {
        s.cone([2.1 - u * 0.6, -0.2, sd * (0.1 + u * 0.18)], [2.1 - u * 0.6, -0.26, sd * (0.1 + u * 0.18)], 0.015, 0.004, { bone: "sp0", tag: 2, color: "#fff" });
        s.cone([2.08 - u * 0.6, -0.28, sd * (0.08 + u * 0.18)], [2.08 - u * 0.6, -0.22, sd * (0.08 + u * 0.18)], 0.015, 0.004, { bone: "jaw", tag: 2 });
      }
    }
    // 鳃弓：颌由最前方的鳃弓演化而来
    for (let i = 0; i < 4; i++) for (const sd of [1, -1]) s.torus([1.1 - i * 0.12, -0.12, sd * 0.1], 0.2, 0.014, [0, 0, Math.PI / 2], { bone: "sp1", tag: 10 });
  });
}

export function prepareEntelognathus() {
  const { s } = sculptEntelognathus();
  jawedMeshes("entelo:skin", s, 0.0135);
  void meshAsync("entelo:armor0", sculptArmor(s, 0).prims, { voxel: 0.0095 });
  void meshAsync("entelo:armor1", sculptArmor(s, 1).prims, { voxel: 0.0095 });
}

export async function buildEntelognathus(): Promise<StageModel> {
  const { s, spine, pts } = sculptEntelognathus();
  const rig = newRig(s);
  const [, armorD0, armorD1] = await Promise.all([
    Promise.all(jawedMeshes("entelo:skin", s, 0.0135)),
    meshAsync("entelo:armor0", sculptArmor(s, 0).prims, { voxel: 0.0095 }),
    meshAsync("entelo:armor1", sculptArmor(s, 1).prims, { voxel: 0.0095 }),
  ]);
  const skinMat = organicMaterial({ roughness: 0.42, clearcoat: 0.35, clearcoatRoughness: 0.35, scaleFreq: 30, scaleAniso: [0.75, 1.25, 1], scaleVar: 0.7, bump: 0.9, mottle: 0.25, mottleFreq: 2, irid: 0.16, sss: [0.25, 0.2, 0.18] });
  const skin = await jawedSkin("entelo:skin", s, rig, 0.0135, skinMat);
  const armorMat = organicMaterial({ roughness: 0.5, clearcoat: 0.25, clearcoatRoughness: 0.4, scaleFreq: 46, scaleVar: 0.5, bump: 1, mottle: 0.35, mottleFreq: 3, irid: 0.15 });
  const armor = skinnedFrom(rig, geometryFrom(armorD0), armorMat);
  const armor2 = skinnedFrom(rig, geometryFrom(armorD1), armorMat);
  const eyeMat = eyeMaterial("#b58a2a", { sclera: "#3a3226", irisSize: 0.75, pupil: 0.5 });
  for (const sd of [1, -1]) {
    const e = new THREE.Mesh(new THREE.SphereGeometry(0.085, 20, 14), eyeMat);
    e.position.set(1.84 - 2.0, 0.13, sd * 0.305);
    e.rotation.y = sd > 0 ? 0 : Math.PI;
    rig.bones.sp0.add(e);
  }
  const g = new THREE.Group();
  g.add(rig.root);
  const xr = xrayController({ key: "entelo", rig, skins: [...skin, armor, armor2], skeleton: () => skeletonEntelognathus(s, pts), voxel: 0.012, ghostColor: "#bfe4ff" });

  // 猎物：一只小虾状节肢动物
  const prey = new THREE.Group();
  const pm = new THREE.MeshStandardMaterial({ color: "#c98a6a", roughness: 0.5 });
  for (let i = 0; i < 6; i++) {
    const seg = new THREE.Mesh(new THREE.SphereGeometry(0.07 - i * 0.008, 10, 8), pm);
    seg.scale.set(1.2, 0.8, 1);
    seg.position.x = -i * 0.1;
    prey.add(seg);
  }
  g.add(prey);

  const P = new Poser(rig);
  let mode: string | null = null;
  let modeT = 0;
  const anchors = {
    jaw: anchor(rig, "jaw", [2.1, -0.34, 0.25]),
    armor: anchor(rig, "sp0", [1.5, 0.55, 0.2]),
    fin: anchor(rig, "pec.L", [0.7, -0.45, 0.9]),
  };
  return {
    group: g,
    lift: 0,
    focus: new THREE.Vector3(0, 1.8, 0),
    distance: 7.4,
    azimuth: 0.62,
    elevation: 0.04,
    anchors,
    actions: [{ id: "bite", label: "张口捕食" }],
    play: (a) => {
      if (mode) return;
      mode = a;
      modeT = 0;
    },
    activeAction: () => mode,
    metersPerUnit: 0.2 / 4.6,
    xrayLegend: [1, 2, 3, 5, 6, 10],
    setXray: (v) => xr.set(v),
    update(t, dt) {
      modeT += dt;
      let jawOpen = Math.max(0, Math.sin(t * 0.9)) * 0.12;
      let lunge = 0;
      let preyVis = false;
      if (mode === "bite") {
        const T = modeT / 2.6;
        jawOpen = keys(T, [[0, 0], [0.35, 0.55], [0.48, 0.6], [0.55, 0], [0.8, 0], [1, 0.05]]);
        lunge = keys(T, [[0, 0], [0.3, -0.2], [0.5, 0.9], [0.7, 0.6], [1, 0]]);
        preyVis = T < 0.52;
        if (T >= 1) mode = null;
      }
      rig.root.position.set(lunge, 1.8 + Math.sin(t * 0.8) * 0.1, 0);
      rig.root.rotation.y = mode ? 0 : Math.sin(t * 0.25) * 0.12;
      prey.visible = preyVis;
      prey.position.set(3.2 + Math.sin(t * 3) * 0.05, 1.7 + Math.sin(t * 5) * 0.03, 0);
      swimWave(P, spine.slice(2), t, mode ? 0.35 : 0.5, mode ? 2 : 1.1, 0.7);
      P.rot("jaw", 0, 0, -jawOpen);
      for (const sd of ["L", "R"]) P.rot(`pec.${sd}`, Math.sin(t * 2 + (sd === "L" ? 0 : 1)) * 0.15, 0, 0);
      P.apply();
    },
    dispose: () => {
      disposeGroup(g);
      xr.ghost.dispose();
    },
  };
}
