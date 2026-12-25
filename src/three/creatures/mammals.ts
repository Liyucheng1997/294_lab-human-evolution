import * as THREE from "three";
import { Sculpt } from "../sculpt/sdf";
import { meshAsync } from "../sculpt/meshPool";
import { geometryFrom, skinnedFrom, Poser, anchor, keys, Rig } from "../sculpt/rig";
import { organicMaterial, eyeMaterial, furShells, furStrands, StrandOptions, OrganicOptions, FurOptions } from "../materials";
import { StageModel, disposeGroup, rng } from "../util";
import { T3 } from "../sculpt/vec";
import { Noise3 } from "../sculpt/noise";
import { Batch, frondGeometry, leafMat, leafTexture, rosette, trunkMaterial } from "../env/flora";
import { spineBones, skeletonFrom, BoneSpec, xrayController, newRig, buildLimb, partsOf } from "./kit";

const TAU = Math.PI * 2;

function whiskers(n: number, side: 1 | -1, base: T3, len: number, seed: number) {
  const rand = rng(seed);
  const geos: THREE.BufferGeometry[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / (n - 1) - 0.5) * 1.2 + (rand() - 0.5) * 0.2;
    const p0 = new THREE.Vector3(base[0] - rand() * 0.08, base[1] + a * 0.06, base[2]);
    const dir = new THREE.Vector3(0.35 + rand() * 0.3, a * 0.6 + (rand() - 0.5) * 0.2, side * (0.8 + rand() * 0.2)).normalize();
    const p1 = p0.clone().addScaledVector(dir, len * 0.5).add(new THREE.Vector3(0, -0.02, 0));
    const p2 = p0.clone().addScaledVector(dir, len * (0.8 + rand() * 0.4)).add(new THREE.Vector3(0, -0.08, 0));
    geos.push(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(p0, p1, p2), 10, 0.0019, 4));
  }
  const m = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: "#e8e0d0", roughness: 0.4 });
  for (const g of geos) m.add(new THREE.Mesh(g, mat));
  return m;
}

function furMeshes(key: string, s: Sculpt, voxel: number, groups: RegExp[]) {
  return partsOf(s, groups).map((prims, i) => Promise.all([meshAsync(`${key}:skin${i}`, prims, { voxel }), meshAsync(`${key}:fur${i}`, prims, { voxel: voxel * 2 })]));
}

async function furry(key: string, s: Sculpt, rig: Rig, voxel: number, look: OrganicOptions, fur: FurOptions, strands: StrandOptions, groups: RegExp[] = []) {
  const parts = await Promise.all(furMeshes(key, s, voxel, groups));
  const mat = organicMaterial(look);
  const total = parts.reduce((n, p) => n + p[1].vertexCount, 0);
  const shells = new THREE.Group();
  shells.name = "fur";
  const skins = parts.map(([d, fd], i) => {
    const skin = skinnedFrom(rig, geometryFrom(d), mat);
    const g = geometryFrom(fd);
    shells.add(furShells(skin, look, fur, g));
    // 底绒之上再长出数万根真实毛发
    shells.add(furStrands(skin, g, { ...strands, count: Math.round((strands.count * fd.vertexCount) / total), seed: (strands.seed ?? 1) + i }));
    return skin;
  });
  rig.root.add(shells);
  return { skins, shells };
}

// ===========================================================================
// 9. 摩尔根兽（Morganucodon）

function sculptMorganucodon() {
  const s = new Sculpt({ k: 0.08, color: "#6a4e34", fur: 1, wrinkle: 0.2 });
  const specs: BoneSpec[] = [];
  const pts: T3[] = [[1.0, 0.1, 0], [0.55, 0.14, 0], [0.05, 0.16, 0], [-0.45, 0.14, 0], [-0.9, 0.08, 0]];
  const spine = spineBones(s, { prefix: "sp", parent: "root", points: pts });
  const tailPts: T3[] = [[-1.1, 0.02, 0], [-1.5, -0.08, 0.05], [-1.9, -0.18, 0.18], [-2.3, -0.25, 0.36], [-2.65, -0.28, 0.55], [-2.95, -0.28, 0.72]];
  const tail = spineBones(s, { prefix: "tl", parent: "sp4", points: tailPts });
  s.addBone("head", "sp0", [1.12, 0.14, 0]);
  s.addBone("jaw", "head", [1.35, 0.02, 0]);
  const bn = (x: number) => spine[pts.reduce((b, q, k) => (Math.abs(q[0] - x) < Math.abs(pts[b][0] - x) ? k : b), 0)];
  s.loft(
    ([[1.22, 0.14, 0.18, 0.18, 0.18], [0.95, 0.12, 0.245, 0.24, 0.26], [0.55, 0.13, 0.31, 0.31, 0.34], [0.1, 0.15, 0.355, 0.36, 0.385], [-0.35, 0.14, 0.375, 0.38, 0.395], [-0.72, 0.09, 0.325, 0.34, 0.34], [-1.0, 0.03, 0.2, 0.21, 0.2], [-1.16, 0.01, 0.1, 0.105, 0.1]] as const).map(([x, y, w, t, b]) => ({ c: [x, y, 0] as T3, w, t, b, bone: bn(x) })),
    { k: 0.05, caps: [0.6, 0.6] },
  );
  s.loft([{ c: [-1.02, 0.03, 0], w: 0.1, t: 0.1, bone: "sp4" }, ...tailPts.map((q, i) => ({ c: q, w: 0.075 * (1 - i * 0.155), t: 0.075 * (1 - i * 0.155), bone: tail[i] }))], { k: 0.06, fur: 0.16, color: "#8a6a56", caps: [0.6, 1], wrinkle: 0.7 });
  // 头：圆颅、长吻，鼻端湿润无毛
  s.loft(
    ([[2.1, 0.045, 0.036, 0.034, 0.03], [2.0, 0.055, 0.062, 0.06, 0.045], [1.85, 0.08, 0.092, 0.09, 0.06], [1.68, 0.115, 0.135, 0.135, 0.09], [1.48, 0.15, 0.195, 0.185, 0.14], [1.26, 0.165, 0.225, 0.205, 0.19], [1.08, 0.15, 0.19, 0.19, 0.19]] as const).map(([x, y, w, t, b]) => ({ c: [x, y, 0] as T3, w, t, b })),
    { bone: "head", k: 0.05, caps: [0.7, 0.5] },
  );
  s.with({ bone: "head", k: 0.03 }, () => {
    s.ellipsoid([1.98, 0.06, 0], [0.2, 0.1, 0.12], null, { op: "paint", fur: 0.28, color: "#7a5c46", falloff: 0.12, paints: ["fur", "color"] });
    s.sphere([2.11, 0.052, 0], 0.04, { color: "#c08078", fur: 0, gloss: 0.95, k: 0.012 });
    for (const sd of [1, -1]) {
      s.sphere([2.118, 0.05, sd * 0.03], 0.024, { color: "#c08078", fur: 0, gloss: 0.95, k: 0.012 });
      s.sphere([2.14, 0.052, sd * 0.03], 0.0105, { op: "sub", k: 0.006, color: "#2a1010" });
      // 须垫
      s.ellipsoid([1.97, 0.045, sd * 0.05], [0.09, 0.04, 0.028], null, { k: 0.03, fur: 0.25 });
      s.sphere([1.62, 0.2, sd * 0.13], 0.063, { k: 0.02, fur: 0, color: "#3a2a22" });
      s.ellipsoid([1.64, 0.205, sd * 0.182], [0.05, 0.043, 0.035], null, { op: "sub", k: 0.006 });
      // 薄耳廓：外凸内凹
      s.ellipsoid([1.2, 0.4, sd * 0.17], [0.035, 0.125, 0.1], [sd * 0.55, sd * 0.5, 0.12], { fur: 0.1, color: "#b08070", k: 0.025, wrinkle: 0.4 });
      s.ellipsoid([1.232, 0.41, sd * 0.187], [0.026, 0.1, 0.078], [sd * 0.55, sd * 0.5, 0.12], { op: "sub", k: 0.012, color: "#8a4a44" });
    }
  });
  s.with({ bone: "jaw", k: 0.03, fur: 0.35, color: "#b89a78" }, () => s.loft([{ c: [2.0, 0.0, 0], w: 0.028, t: 0.014, b: 0.02 }, { c: [1.8, -0.005, 0], w: 0.055, t: 0.02, b: 0.035 }, { c: [1.5, 0.01, 0], w: 0.1, t: 0.04, b: 0.06 }], { caps: [0.8, 0.5] }));
  s.loft([{ c: [2.2, 0.018, 0], w: 0.05, t: 0.004 }, { c: [1.9, 0.022, 0], w: 0.11, t: 0.004 }, { c: [1.66, 0.03, 0], w: 0.17, t: 0.002 }], { op: "sub", k: 0.006, bone: "head", color: "#2a1210", caps: [0.1, 0.1] });
  // 浅色腹部
  s.ellipsoid([0, -0.25, 0], [1.6, 0.15, 0.5], null, { op: "paint", color: "#b8a080", falloff: 0.15, strength: 0.85 });
  const skin = { color: "#6a4e34", fur: 0.7 };
  const legs = [1, -1].map((sd) => ({
    arm: buildLimb(s, specs, {
      name: "arm",
      side: sd as 1 | -1,
      parent: "sp1",
      joints: [[0.72, -0.05, sd * 0.24], [0.62, -0.28, sd * 0.3], [0.72, -0.48, sd * 0.3], [0.82, -0.52, sd * 0.3]],
      radii: [0.125, 0.075, 0.042, 0.036],
      digits: { count: 5, base: (i) => [0, 0, sd * (i - 2) * 0.022], dir: (i) => [1, -0.14, sd * (i - 2) * 0.25], len: (i) => [0.08, 0.11, 0.12, 0.11, 0.08][i], r: 0.0135, claw: true, color: "#cf9f90" },
      skin,
    }),
    leg: buildLimb(s, specs, {
      name: "leg",
      side: sd as 1 | -1,
      parent: "sp4",
      joints: [[-0.82, -0.05, sd * 0.22], [-0.62, -0.28, sd * 0.3], [-0.84, -0.48, sd * 0.3], [-0.68, -0.53, sd * 0.3]],
      radii: [0.18, 0.1, 0.048, 0.04],
      digits: { count: 5, base: (i) => [0, 0, sd * (i - 2) * 0.024], dir: (i) => [1, -0.1, sd * (i - 2) * 0.22], len: (i) => [0.09, 0.13, 0.14, 0.13, 0.09][i], r: 0.0145, claw: true, color: "#cf9f90" },
      skin,
    }),
  }));
  for (const sd of [1, -1]) for (const [x, z] of [[0.86, 0.3], [-0.68, 0.3]]) s.ellipsoid([x, -0.53, sd * z], [0.24, 0.055, 0.16], null, { op: "paint", color: "#cf9f90", fur: 0.05, falloff: 0.05, paints: ["color", "fur"] });
  // 骨架：脊椎、肋骨、带骨
  const all = [...pts, ...tailPts];
  const bones = [...spine, ...tail];
  for (let i = 0; i < all.length - 1; i++) {
    for (let k = 0; k < 2; k++) {
      const a = all[i], b = all[i + 1];
      const A: T3 = [a[0] + (b[0] - a[0]) * (k / 2), a[1] + (b[1] - a[1]) * (k / 2) + 0.08, a[2] + (b[2] - a[2]) * (k / 2)];
      const B: T3 = [a[0] + (b[0] - a[0]) * ((k + 1) / 2), a[1] + (b[1] - a[1]) * ((k + 1) / 2) + 0.08, a[2] + (b[2] - a[2]) * ((k + 1) / 2)];
      specs.push({ bone: bones[i], kind: "vertebra", a: A, b: B, r: i < 4 ? 0.032 : 0.02 * (1 - (i - 4) / 8), tag: 3 });
      if (i >= 1 && i <= 2) for (const sd of [1, -1]) specs.push({ bone: bones[i], kind: "rib", a: A, b: [A[0], -0.25, sd * 0.28], r: 0.012, tag: 4, side: [0, 0, sd], down: [0, -1, 0] });
    }
  }
  for (const sd of [1, -1]) {
    specs.push({ bone: "sp1", kind: "plate", a: [0.6, 0.3, sd * 0.12], b: [0.72, -0.05, sd * 0.24], r: 0.035, tag: 5 });
    specs.push({ bone: "sp4", kind: "plate", a: [-0.6, 0.18, sd * 0.08], b: [-0.82, -0.05, sd * 0.22], r: 0.035, tag: 5 });
  }
  return { s, spine, tail, specs, legs };
}

export function prepareMorganucodon() {
  const { s } = sculptMorganucodon();
  furMeshes("morgan", s, 0.0095, []);
}

export async function buildMorganucodon(): Promise<StageModel> {
  const M = sculptMorganucodon();
  const { s, spine, tail } = M;
  const rig = newRig(s);
  const look: OrganicOptions = { roughness: 0.75, sheen: 0.5, sheenColor: "#a08060", mottle: 0.15, mottleFreq: 4, wrinkleFreq: 40, bump: 0.002 };
  const { skins, shells } = await furry("morgan", s, rig, 0.0095, look, { shells: 6, length: 0.035, density: 130, comb: [-0.9, -0.3, 0], rootDark: 0.4, tipLight: 0.9, thickness: 0.95 }, {
    count: 105000, length: 0.13, width: 0.0034, lay: 0.72, droop: 0.4, rootDark: 0.4, tipLight: 1.45, tipTint: "#ffdcb4", clump: 0.6, gloss: 0.6, seed: 2,
    comb: (p, n, o) => (p.x > 1.35 ? o.set(-1, 0.05 * n.y, p.z * 1.2) : o.set(-1, -0.28, p.z * 0.35)),
  });
  const eyeMat = eyeMaterial("#140c08", { sclera: "#1a120c", irisSize: 0.9, pupil: 0.8 });
  for (const sd of [1, -1] as const) {
    const e = new THREE.Mesh(new THREE.SphereGeometry(0.058, 28, 20), eyeMat);
    e.position.set(1.625 - 1.12, 0.2 - 0.14, sd * 0.134);
    e.rotation.y = sd > 0 ? 0.3 : Math.PI - 0.3;
    rig.bones.head.add(e);
    const w = whiskers(13, sd, [1.99 - 1.12, 0.05 - 0.14, sd * 0.066], 0.62, sd > 0 ? 3 : 4);
    rig.bones.head.add(w);
  }
  const g = new THREE.Group();
  g.add(rig.root);
  rig.root.position.y = 0.6;
  // 甲虫
  const beetle = new THREE.Group();
  const bm = new THREE.MeshPhysicalMaterial({ color: "#1d2a1a", roughness: 0.25, metalness: 0.3, clearcoat: 1, iridescence: 0.6 });
  const shellB = new THREE.Mesh(new THREE.SphereGeometry(0.12, 18, 12), bm);
  shellB.scale.set(1.4, 0.7, 1);
  beetle.add(shellB);
  const legM = new THREE.MeshStandardMaterial({ color: "#111" });
  for (let k = 0; k < 3; k++)
    for (const sd of [1, -1]) {
      const l = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.18), legM);
      l.position.set(-0.08 + k * 0.08, -0.04, sd * 0.1);
      l.rotation.x = sd * 1.1;
      beetle.add(l);
    }
  beetle.position.set(3.2, 0.06, 0.6);
  g.add(beetle);

  const xr = xrayController({
    key: "morgan",
    rig,
    skins,
    hide: [shells],
    voxel: 0.008,
    ghostColor: "#ffe0c0",
    skeleton: () =>
      skeletonFrom(s, M.specs, (k) => {
        k.ellipsoid([1.4, 0.17, 0], [0.3, 0.16, 0.18], null, { bone: "head", tag: 1, k: 0.03 });
        k.cone([1.55, 0.12, 0], [2.0, 0.05, 0], 0.1, 0.035, { bone: "head", tag: 1, k: 0.03 });
        for (const sd of [1, -1]) {
          k.torus([1.62, 0.25, sd * 0.13], 0.06, 0.012, [Math.PI / 2, 0, 0], { bone: "head", tag: 1 });
          // 齿骨：哺乳类下颌只剩这一块骨头，与鳞骨形成新的颌关节
          k.chain([[1.32, 0.1, sd * 0.1], [1.4, 0.0, sd * 0.1], [1.7, -0.01, sd * 0.07], [2.0, 0.0, sd * 0.02]], [0.022, 0.022, 0.02, 0.014], { bone: "jaw", tag: 2 });
          // 中耳听小骨：由原来的颌关节骨转化而来（放大显示）
          k.sphere([1.28, 0.08, sd * 0.16], 0.026, { bone: "head", tag: 11 });
          k.sphere([1.24, 0.06, sd * 0.19], 0.02, { bone: "head", tag: 11 });
          k.cone([1.24, 0.06, sd * 0.19], [1.2, 0.05, sd * 0.23], 0.012, 0.008, { bone: "head", tag: 11 });
        }
        for (let i = 0; i < 7; i++) for (const sd of [1, -1]) k.cone([1.95 - i * 0.07, 0.04, sd * 0.04], [1.95 - i * 0.07, -0.01, sd * 0.045], 0.012, 0.005, { bone: "jaw", tag: 2 });
      }),
  });
  const P = new Poser(rig);
  let mode: string | null = null;
  let modeT = 0;
  let ph = 0, pathA = 0;
  const anchors = {
    ear: anchor(rig, "head", [1.26, 0.45, 0.22]),
    nose: anchor(rig, "head", [2.08, 0.1, 0.06]),
    fur: anchor(rig, "sp2", [0.05, 0.55, 0.2]),
  };
  const legNames = ["L", "R"];
  return {
    group: g,
    lift: 0,
    focus: new THREE.Vector3(0.45, 0.85, 0.1),
    distance: 5.6,
    azimuth: 0.6,
    elevation: 0.03,
    anchors,
    actions: [
      { id: "pounce", label: "扑捉甲虫" },
      { id: "run", label: "奔跑一圈" },
    ],
    play: (a) => {
      if (mode) return;
      mode = a;
      modeT = 0;
      pathA = 0;
    },
    activeAction: () => mode,
    follow: rig.root,
    metersPerUnit: 0.1 / 3.1,
    xrayLegend: [1, 2, 3, 4, 5, 6, 7, 8, 9, 11],
    setXray: (v) => xr.set(v),
    update(t, dt) {
      modeT += dt;
      let run = 0;
      let lunge = 0;
      let headDown = 0;
      beetle.visible = true;
      beetle.position.set(3.2 + Math.sin(t * 0.7) * 0.3, 0.06, 0.6 + Math.cos(t * 0.5) * 0.2);
      beetle.rotation.y = t * 0.6;
      if (mode === "run") {
        run = 1;
        ph = (ph + dt * 2.6) % 1;
        pathA += dt * 0.55;
        const R = 2.4;
        rig.root.position.set(R * Math.sin(pathA), 0.6, -(R - R * Math.cos(pathA)));
        rig.root.rotation.y = pathA;
        if (pathA >= TAU) mode = null;
      } else if (mode === "pounce") {
        const k = modeT / 2.2;
        lunge = keys(k, [[0, 0], [0.25, -0.15], [0.45, 1.8], [0.75, 1.8], [1, 0]]);
        headDown = keys(k, [[0, 0], [0.4, 0], [0.5, 0.45], [0.75, 0.3], [1, 0]]);
        rig.root.position.set(lunge, 0.6 + Math.max(0, Math.sin(Math.min(1, Math.max(0, (k - 0.25) / 0.25)) * Math.PI)) * 0.3, lunge * 0.3);
        rig.root.rotation.y = -0.18 * Math.min(1, lunge);
        beetle.visible = k < 0.5;
        if (k >= 1) mode = null;
      } else {
        rig.root.position.set(0, 0.6, 0);
        rig.root.rotation.y = 0;
      }
      // 小型哺乳动物的快速呼吸与嗅探
      P.rot("sp1", 0, 0, Math.sin(t * 9) * 0.012);
      P.rot("head", Math.sin(t * 0.4) * 0.1, Math.sin(t * 0.6) * 0.35 * (1 - run), -headDown + Math.sin(t * 13) * 0.02 * (1 - run));
      tail.forEach((b, i) => P.rot(b, 0, Math.sin(t * 1.5 - i * 0.5) * 0.08, run ? 0.05 : -0.03));
      if (run) {
        spine.forEach((b, i) => P.rot(b, 0, 0, Math.sin(ph * TAU * 2 + i) * 0.06));
        for (const S of legNames) {
          const o = S === "L" ? 0 : 0.5;
          const a = Math.sin((ph + o) * TAU), c = Math.cos((ph + o) * TAU);
          P.rot(`armU.${S}`, 0, 0, a * 0.6);
          P.rot(`armL.${S}`, 0, 0, Math.max(0, c) * 0.6);
          P.rot(`legU.${S}`, 0, 0, -a * 0.6);
          P.rot(`legL.${S}`, 0, 0, -Math.max(0, -c) * 0.7);
        }
      }
      P.apply();
    },
    dispose: () => {
      disposeGroup(g);
      xr.ghost.dispose();
    },
  };
}

// ===========================================================================
// 10. 阿喀琉斯基猴（Archicebus achilles）：蹲在树枝上，面朝观众

function sculptArchicebus() {
  const s = new Sculpt({ k: 0.08, color: "#7a5a3a", fur: 1, wrinkle: 0.2 });
  const specs: BoneSpec[] = [];
  s.addBone("hips", "root", [0, 0.45, -0.05]);
  s.addBone("spine", "hips", [0, 0.85, 0.0]);
  s.addBone("chest", "spine", [0, 1.2, 0.05]);
  s.addBone("neck", "chest", [0, 1.52, 0.1]);
  s.addBone("head", "neck", [0, 1.68, 0.12]);
  // 躯干：蹲坐时弓背、收腹
  s.loft(
    ([[0.34, -0.12, 0.22, 0.2, 0.22, "hips"], [0.55, -0.07, 0.31, 0.27, 0.27, "hips"], [0.85, 0.0, 0.295, 0.27, 0.27, "spine"], [1.15, 0.045, 0.265, 0.23, 0.24, "chest"], [1.36, 0.075, 0.245, 0.2, 0.2, "chest"], [1.54, 0.1, 0.155, 0.15, 0.15, "neck"], [1.68, 0.11, 0.15, 0.15, 0.15, "neck"]] as const).map(([y, z, w, t, b, bone]) => ({ c: [0, y, z] as T3, w, t, b, bone })),
    { up: [0, 0, 1], k: 0.06, caps: [0.7, 0.5] },
  );
  s.ellipsoid([0, 1.0, 0.32], [0.24, 0.5, 0.13], null, { op: "paint", color: "#e6cfa6", falloff: 0.12, strength: 0.9 });
  // 头：圆颅、短吻、巨大的前视双眼
  s.with({ bone: "head", k: 0.04 }, () => {
    s.ellipsoid([0, 1.88, 0.06], [0.285, 0.265, 0.3], null);
    s.ellipsoid([0, 1.79, 0.27], [0.19, 0.16, 0.14], null, { k: 0.06, fur: 0.55 });
    s.loft([{ c: [0, 1.755, 0.3], w: 0.11, t: 0.085, b: 0.07 }, { c: [0, 1.745, 0.42], w: 0.068, t: 0.055, b: 0.045 }, { c: [0, 1.75, 0.495], w: 0.04, t: 0.034, b: 0.03 }], { k: 0.035, fur: 0.3, color: "#a8835c", caps: [0.4, 0.6] });
    s.ellipsoid([0, 1.768, 0.52], [0.032, 0.023, 0.018], null, { color: "#4a2a26", fur: 0, gloss: 0.95, k: 0.01 });
    for (const sd of [1, -1]) {
      s.sphere([sd * 0.018, 1.768, 0.537], 0.0085, { op: "sub", k: 0.005, color: "#160a08" });
      // 眼眶环 + 眼睑
      s.torus([sd * 0.122, 1.885, 0.285], 0.098, 0.027, [Math.PI / 2 - 0.05, 0, sd * -0.32], { k: 0.03, fur: 0.35, color: "#5a3e28" });
      s.sphere([sd * 0.122, 1.885, 0.265], 0.105, { k: 0.02, fur: 0, color: "#3a261a" });
      s.ellipsoid([sd * 0.132, 1.885, 0.365], [0.084, 0.079, 0.06], [0, sd * 0.32, 0], { op: "sub", k: 0.007 });
      s.ellipsoid([sd * 0.122, 1.885, 0.3], [0.135, 0.13, 0.09], null, { op: "paint", color: "#4a3222", fur: 0.22, falloff: 0.03, paints: ["color", "fur"] });
      // 圆耳：薄而半透
      s.ellipsoid([sd * 0.265, 2.07, -0.02], [0.115, 0.135, 0.03], [0.15, sd * 0.45, sd * -0.45], { fur: 0.12, color: "#c08a72", k: 0.03, wrinkle: 0.3 });
      s.ellipsoid([sd * 0.278, 2.08, 0.012], [0.086, 0.105, 0.025], [0.15, sd * 0.45, sd * -0.45], { op: "sub", k: 0.014, color: "#a8605a" });
    }
    // 眉间白斑
    s.ellipsoid([0, 1.95, 0.34], [0.028, 0.11, 0.09], null, { op: "paint", color: "#f0dcb8", falloff: 0.025, strength: 0.85 });
    s.chain([[-0.055, 1.722, 0.42], [-0.03, 1.716, 0.47], [0, 1.722, 0.497], [0.03, 1.716, 0.47], [0.055, 1.722, 0.42]], [0.0045, 0.005, 0.005, 0.005, 0.0045], { op: "sub", k: 0.007, color: "#2a1210" });
  });
  const skin = { color: "#7a5a3a", fur: 0.9 };
  // 前肢：手握住面前的树枝
  const arms = [1, -1].map((sd) =>
    buildLimb(s, specs, {
      name: "arm",
      side: sd as 1 | -1,
      parent: "chest",
      joints: [[sd * 0.25, 1.35, 0.05], [sd * 0.36, 0.92, 0.26], [sd * 0.23, 0.46, 0.33], [sd * 0.2, 0.33, 0.41]],
      radii: [0.1, 0.07, 0.046, 0.04],
      up: [1, 0, 0],
      digits: { count: 5, base: (i) => [sd * (i - 2) * 0.025, 0, 0], dir: (i) => (i === 0 ? [-sd * 0.5, -0.4, -0.6] : [sd * (i - 2) * 0.08, -0.6, 0.1]), len: (i) => (i === 0 ? 0.13 : 0.2), r: 0.021, nail: true, color: "#9a7a60" },
      skin,
    }),
  );
  // 后肢：长腿折叠，脚抓住树枝
  const legs = [1, -1].map((sd) =>
    buildLimb(s, specs, {
      name: "leg",
      side: sd as 1 | -1,
      parent: "hips",
      joints: [[sd * 0.2, 0.45, -0.05], [sd * 0.34, 0.75, 0.42], [sd * 0.34, 0.34, 0.15], [sd * 0.34, 0.29, 0.36]],
      radii: [0.15, 0.1, 0.058, 0.046],
      up: [1, 0, 0],
      digits: { count: 5, base: (i) => [sd * (i - 2) * 0.03, 0, 0], dir: (i) => (i === 0 ? [-sd * 0.6, -0.5, -0.3] : [sd * (i - 2) * 0.1, -0.62, 0.62]), len: (i) => (i === 0 ? 0.15 : 0.22), r: 0.023, nail: true, color: "#9a7a60" },
      skin,
    }),
  );
  // 长尾：垂在树枝后方
  const tailPts: T3[] = [[0, 0.35, -0.3], [0, 0.1, -0.45], [0.05, -0.3, -0.5], [0.12, -0.75, -0.45], [0.2, -1.2, -0.35], [0.3, -1.6, -0.2], [0.42, -1.95, 0.0]];
  const tail = spineBones(s, { prefix: "tl", parent: "hips", points: tailPts });
  s.loft(tailPts.map((q, i) => ({ c: q, w: 0.062 - i * 0.004, t: 0.062 - i * 0.004, bone: tail[i] })), { up: [0, 0, 1], k: 0.05, fur: 0.85, caps: [0.6, 1] });
  for (const sd of [1, -1]) {
    s.ellipsoid([sd * 0.25, 0.27, 0.42], [0.13, 0.17, 0.16], null, { op: "paint", color: "#b08a70", fur: 0.06, falloff: 0.06, paints: ["color", "fur"] });
    s.ellipsoid([sd * 0.34, 0.24, 0.34], [0.15, 0.12, 0.24], null, { op: "paint", color: "#b08a70", fur: 0.06, falloff: 0.06, paints: ["color", "fur"] });
  }
  for (let i = 0; i < tailPts.length - 1; i++) specs.push({ bone: tail[i], kind: "vertebra", a: tailPts[i], b: tailPts[i + 1], r: 0.018, tag: 3 });
  const sp: T3[] = [[0, 0.5, -0.12], [0, 0.85, -0.1], [0, 1.2, -0.05], [0, 1.52, 0.05], [0, 1.72, 0.05]];
  const sb = ["hips", "spine", "chest", "neck", "neck"];
  for (let i = 0; i < sp.length - 1; i++) specs.push({ bone: sb[i], kind: "vertebra", a: sp[i], b: sp[i + 1], r: 0.03, tag: 3 });
  for (let i = 0; i < 5; i++) for (const sd of [1, -1]) specs.push({ bone: "chest", kind: "rib", a: [0, 1.35 - i * 0.07, -0.08], b: [sd * 0.2, 1.15 - i * 0.07, 0.18], r: 0.012, tag: 4, side: [sd, 0, 0], down: [0, -0.3, 1] });
  for (const sd of [1, -1]) {
    specs.push({ bone: "chest", kind: "plate", a: [sd * 0.1, 1.3, -0.18], b: [sd * 0.25, 1.35, 0.05], r: 0.03, tag: 5 });
    specs.push({ bone: "hips", kind: "plate", a: [sd * 0.08, 0.6, -0.15], b: [sd * 0.2, 0.45, -0.05], r: 0.035, tag: 5 });
  }
  return { s, specs, arms, legs, tail };
}

const ARCHI_PARTS = [/^arm/, /^leg/];

export function prepareArchicebus() {
  const { s } = sculptArchicebus();
  furMeshes("archi", s, 0.0095, ARCHI_PARTS);
}

export async function buildArchicebus(): Promise<StageModel> {
  const A = sculptArchicebus();
  const { s, tail } = A;
  const rig = newRig(s);
  const look: OrganicOptions = { roughness: 0.75, sheen: 0.5, sheenColor: "#b08a60", mottle: 0.15, mottleFreq: 4, wrinkleFreq: 40, bump: 0.002 };
  const { skins, shells } = await furry("archi", s, rig, 0.0095, look, { shells: 6, length: 0.04, density: 120, comb: [0, -0.8, -0.3], rootDark: 0.4, tipLight: 0.95, thickness: 0.95 }, {
    count: 115000, length: 0.15, width: 0.0034, lay: 0.6, droop: 0.4, rootDark: 0.42, tipLight: 1.5, tipTint: "#ffe2b0", clump: 0.6, gloss: 0.55, seed: 4,
    comb: (p, n, o) => (p.y > 1.62 ? o.set(p.x * 3, (p.y - 1.85) * 1.6, -0.9 + Math.max(0, n.z) * 0.3) : p.y < 0.35 && p.z < -0.25 ? o.set(0.1, -1, 0.1) : o.set(p.x * 0.7, -1, n.z * 0.25)),
  }, ARCHI_PARTS);
  const eyeMat = eyeMaterial("#c8761a", { sclera: "#2a1a10", irisSize: 0.82, pupil: 0.4 });
  const eyes: THREE.Mesh[] = [];
  for (const sd of [1, -1]) {
    const e = new THREE.Mesh(new THREE.SphereGeometry(0.094, 36, 26), eyeMat);
    e.position.set(sd * 0.122, 1.885 - 1.68, 0.268 - 0.12);
    e.rotation.y = sd * 0.16;
    rig.bones.head.add(e);
    eyes.push(e);
  }
  const g = new THREE.Group();
  g.add(rig.root);
  const xr = xrayController({
    key: "archi",
    rig,
    skins,
    hide: [shells],
    voxel: 0.008,
    ghostColor: "#ffe0c0",
    skeleton: () =>
      skeletonFrom(s, A.specs, (k) => {
        k.sphere([0, 1.86, 0.08], 0.24, { bone: "head", tag: 1, k: 0.03 });
        k.ellipsoid([0, 1.75, 0.3], [0.12, 0.09, 0.1], null, { bone: "head", tag: 1, k: 0.03 });
        for (const sd of [1, -1]) {
          k.torus([sd * 0.12, 1.9, 0.3], 0.1, 0.015, null, { bone: "head", tag: 1 });
          k.chain([[sd * 0.16, 1.8, 0.05], [sd * 0.14, 1.66, 0.15], [sd * 0.05, 1.66, 0.36]], [0.02, 0.02, 0.018], { bone: "head", tag: 2 });
        }
      }),
  });
  const P = new Poser(rig);
  let mode: string | null = null;
  let modeT = 0;
  const bug = new THREE.Mesh(new THREE.SphereGeometry(0.035, 10, 8), new THREE.MeshBasicMaterial({ color: "#fff6c0" }));
  g.add(bug);
  // 蹲坐的树枝与跳跃的目标树枝
  const bark = trunkMaterial("#6a563e", { freq: 5, moss: 0.95 });
  const mossRand = rng(77);
  const fern = new Batch(frondGeometry(1.2, 0.4, 9), leafMat(leafTexture("fern", "#4a8a2a", 4), { trans: 1.4, transColor: "#d8f050", sway: 0.04 }));
  const mossG = new Batch(new THREE.ConeGeometry(0.006, 0.06, 3, 1).translate(0, 0.03, 0), new THREE.MeshStandardMaterial({ color: "#7a9a2c", roughness: 0.9 }), false);
  const bn3 = new Noise3(12);
  const branch = (pts: THREE.Vector3[], r: number) => {
    const cv = new THREE.CatmullRomCurve3(pts);
    const geo = new THREE.TubeGeometry(cv, 160, 1, 26);
    const p = geo.attributes.position as THREE.BufferAttribute, uv = geo.attributes.uv as THREE.BufferAttribute;
    const c = new THREE.Vector3(), q = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      const t = uv.getX(i);
      cv.getPointAt(Math.min(1, t), c);
      q.fromBufferAttribute(p, i).sub(c);
      const rr = r * (1 + bn3.fbm(t * 16 + q.x, q.y * 1.4, q.z * 1.4, 3) * 0.3);
      p.setXYZ(i, c.x + q.x * rr, c.y + q.y * rr, c.z + q.z * rr);
      uv.setXY(i, uv.getY(i), t * 2.2);
    }
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, bark);
    m.castShadow = m.receiveShadow = true;
    m.userData.noStream = true;
    g.add(m);
    // 立体的苔藓绒毛与附生小蕨
    const nrm = geo.attributes.normal as THREE.BufferAttribute, n = new THREE.Vector3();
    for (let i = 0; i < 5200; i++) {
      const k = Math.floor(mossRand() * p.count);
      n.fromBufferAttribute(nrm, k);
      if (n.y < -0.1 + mossRand() * 0.7 || bn3.fbm(p.getX(k) * 1.3, 3, p.getZ(k) * 1.3 + uv.getX(k) * 2, 2) < -0.12) continue;
      c.fromBufferAttribute(p, k).add(new THREE.Vector3(mossRand() - 0.5, 0, mossRand() - 0.5).multiplyScalar(0.03));
      n.add(new THREE.Vector3(mossRand() - 0.5, mossRand() * 0.6, mossRand() - 0.5).multiplyScalar(0.9)).normalize();
      const v = 0.6 + mossRand() * 0.8;
      mossG.add(c.clone(), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), n), 0.6 + mossRand() * 0.9, new THREE.Color(v, v, v * 0.8));
    }
  };
  branch([new THREE.Vector3(-9, -1.6, -1.5), new THREE.Vector3(-4.5, -0.4, 0.3), new THREE.Vector3(-1.5, 0.02, 0.28), new THREE.Vector3(0, 0.08, 0.22), new THREE.Vector3(1.4, 0.12, 0.3), new THREE.Vector3(2.6, -0.1, 0.1), new THREE.Vector3(5.5, -0.9, -2.5)], 0.16);
  branch([new THREE.Vector3(2.2, 0.4, -2.6), new THREE.Vector3(3.4, 0.6, 0.22), new THREE.Vector3(4.2, 0.9, 2.5)], 0.12);
  for (const [x, y, z] of [[-1.7, 0.1, 0.3], [1.25, 0.24, 0.28], [-2.9, -0.05, 0.38], [3.3, 0.7, -0.4]]) rosette(fern, new THREE.Vector3(x, y, z), 7, 0.7, mossRand, { tilt: [0.2, 1.1] });
  g.add(fern.build(), mossG.build());
  const anchors = {
    eyes: anchor(rig, "head", [0.2, 1.95, 0.4]),
    hand: anchor(rig, "armH.R", [-0.24, 0.45, 0.4]),
    tail: anchor(rig, "tl4", [0.25, -1.1, -0.3]),
  };
  return {
    group: g,
    lift: 0,
    focus: new THREE.Vector3(0.1, 1.05, 0.1),
    distance: 5.2,
    azimuth: 0.42,
    elevation: 0.06,
    anchors,
    actions: [
      { id: "leap", label: "跃向另一根树枝" },
      { id: "catch", label: "伸手抓虫" },
    ],
    play: (a) => {
      if (mode) return;
      mode = a;
      modeT = 0;
    },
    activeAction: () => mode,
    follow: rig.root,
    metersPerUnit: 0.07 / 1.6,
    xrayLegend: [1, 2, 3, 4, 5, 6, 7, 8, 9],
    setXray: (v) => xr.set(v),
    update(t, dt) {
      modeT += dt;
      let crouch = 0, stretch = 0, reach = 0;
      rig.root.position.set(0, 0, 0);
      rig.root.rotation.y = 0;
      bug.position.set(0.6 + Math.sin(t * 1.9) * 0.5, 2.3 + Math.sin(t * 3.3) * 0.2, 0.8 + Math.cos(t * 1.4) * 0.4);
      bug.visible = true;
      if (mode === "leap") {
        const k = modeT / 3.2;
        crouch = keys(k, [[0, 0], [0.15, 1], [0.22, 0], [0.8, 0], [0.9, 0.6], [1, 0]]);
        stretch = keys(k, [[0, 0], [0.2, 0], [0.26, 1], [0.44, 1], [0.5, 0], [0.56, 0], [0.62, 1], [0.78, 1], [0.84, 0]]);
        // 跳到 x=3.4 的另一根树枝，再跳回来
        const go = keys(k, [[0, 0], [0.22, 0], [0.46, 1], [0.58, 1], [0.82, 0]]);
        const arc = Math.sin(Math.PI * (k < 0.52 ? THREE.MathUtils.clamp((k - 0.22) / 0.24, 0, 1) : THREE.MathUtils.clamp((k - 0.58) / 0.24, 0, 1)));
        rig.root.position.set(go * 3.4, go * 0.5 + arc * 1.1, 0);
        rig.root.rotation.y = k < 0.52 ? -0.9 * Math.min(1, stretch + go * 0) : 0.9 * stretch;
        if (k >= 1) mode = null;
      } else if (mode === "catch") {
        const k = modeT / 2;
        reach = keys(k, [[0, 0], [0.3, 1], [0.5, 1], [0.7, 0.3], [1, 0]]);
        bug.position.lerp(new THREE.Vector3(-0.25, 1.9, 0.9), Math.min(1, reach * 1.2));
        bug.visible = k < 0.55;
        if (k >= 1) mode = null;
      }
      const br = Math.sin(t * 4.5) * 0.01;
      P.rot("hips", 0.18, 0, 0);
      P.rot("neck", -0.3, 0, 0);
      P.rot("chest", br + reach * -0.2, 0, 0);
      P.rot("spine", crouch * 0.3 - stretch * 0.5, 0, 0);
      P.rot("head", Math.sin(t * 0.7) * 0.08, Math.sin(t * 0.45) * 0.5 * (1 - stretch), Math.sin(t * 0.33) * 0.12);
      P.move("hips", 0, -crouch * 0.12, 0);
      for (const [S, sg] of [["L", 1], ["R", -1]] as const) {
        P.rot(`legU.${S}`, crouch * -0.3 + stretch * 1.5, 0, 0);
        P.rot(`legL.${S}`, crouch * 0.4 - stretch * 1.4, 0, 0);
        P.rot(`armU.${S}`, -stretch * 1.8 - (S === "R" ? reach * 1.9 : 0), 0, sg * stretch * 0.2);
        P.rot(`armL.${S}`, stretch * 0.4 + (S === "R" ? reach * 0.6 : 0), 0, 0);
      }
      tail.forEach((b, i) => P.rot(b, Math.sin(t * 0.9 - i * 0.6) * 0.06 - stretch * 0.25, 0, Math.sin(t * 0.7 - i * 0.4) * 0.05));
      P.apply();
      void eyes;
    },
    dispose: () => {
      disposeGroup(g);
      xr.ghost.dispose();
    },
  };
}
