import * as THREE from "three";
import { Sculpt } from "../sculpt/sdf";
import { meshAsync } from "../sculpt/meshPool";
import { geometryFrom, Poser, anchor, keys } from "../sculpt/rig";
import { organicMaterial, eyeMaterial } from "../materials";
import { StageModel, disposeGroup } from "../util";
import { T3 } from "../sculpt/vec";
import { spineBones, finFan, skeletonFrom, jawedMeshes, jawedSkin, BoneSpec, xrayController, newRig, swimWave, buildLimb, sprawlGait } from "./kit";

const TAU = Math.PI * 2;

// ===========================================================================
// 7. 提塔利克鱼（Tiktaalik roseae）

function sculptTiktaalik() {
  const s = new Sculpt({ k: 0.12, color: "#6d6a3c", scales: 1, gloss: 0.25 });
  const specs: BoneSpec[] = [];
  const pts: T3[] = [[1.7, 0, 0], [1.2, 0, 0], [0.65, 0, 0], [0.1, 0, 0], [-0.45, 0.02, 0], [-1.0, 0.04, 0], [-1.5, 0.06, 0], [-2.0, 0.08, 0], [-2.45, 0.1, 0], [-2.9, 0.12, 0]];
  const spine = spineBones(s, { prefix: "sp", parent: "root", points: pts });
  s.addBone("head", "sp0", [1.75, 0.02, 0]);
  s.addBone("jaw", "head", [1.9, -0.1, 0]);
  const bn = (x: number) => spine[pts.reduce((b, q, k) => (Math.abs(q[0] - x) < Math.abs(pts[b][0] - x) ? k : b), 0)];
  // 躯干与尾：背腹略扁的流线体，后段侧扁
  s.loft(
    ([[1.86, 0.0, 0.42, 0.2, 0.19], [1.55, 0.01, 0.47, 0.27, 0.25], [1.1, 0.02, 0.53, 0.33, 0.3], [0.5, 0.02, 0.55, 0.35, 0.31], [-0.1, 0.02, 0.51, 0.33, 0.3], [-0.7, 0.04, 0.41, 0.29, 0.27], [-1.25, 0.06, 0.29, 0.245, 0.23], [-1.8, 0.08, 0.18, 0.2, 0.18], [-2.35, 0.1, 0.09, 0.14, 0.12], [-2.95, 0.13, 0.03, 0.05, 0.045]] as const).map(([x, y, w, t, b]) => ({ c: [x, y, 0] as T3, w, t, b, e: x > -0.8 ? 2.3 : 2, bone: bn(x) })),
    { k: 0.06, caps: [0.5, 0.5] },
  );
  // 扁平三角形的头：吻端圆钝，颅顶低平
  s.loft(
    ([[2.86, -0.045, 0.17, 0.06, 0.05], [2.76, -0.04, 0.27, 0.09, 0.07], [2.55, -0.03, 0.35, 0.115, 0.08], [2.28, -0.015, 0.41, 0.135, 0.095], [1.98, 0.0, 0.47, 0.165, 0.12], [1.74, 0.0, 0.46, 0.175, 0.15]] as const).map(([x, y, w, t, b]) => ({ c: [x, y, 0] as T3, w, t, b, e: 2.5 })),
    { bone: "head", k: 0.05, caps: [0.9, 0.3] },
  );
  // 配色：橄榄褐背、乳黄腹、不规则深斑
  s.ellipsoid([0, -0.48, 0], [3.6, 0.32, 1.1], null, { op: "paint", color: "#d6c893", falloff: 0.2, strength: 0.92, paints: ["color", "scales"], scales: 0.55 });
  s.ellipsoid([0, 0.55, 0], [3.5, 0.34, 0.7], null, { op: "paint", color: "#3f4526", falloff: 0.28, strength: 0.75 });
  for (let i = 0; i < 40; i++) {
    const x = 1.6 - (i % 20) * 0.21, sd = i < 20 ? 1 : -1, q = Math.sin(i * 12.9) * 0.5;
    s.ellipsoid([x + q * 0.12, 0.2 + q * 0.12, sd * (0.34 + q * 0.14)], [0.085 + Math.abs(q) * 0.07, 0.07, 0.1], null, { op: "paint", color: "#262a14", falloff: 0.055, strength: 0.72 });
  }
  s.with({ bone: "head", k: 0.05 }, () => {
    for (const sd of [1, -1]) {
      // 头顶的眼：隆起的眶脊与上下眼睑
      s.ellipsoid([2.14, 0.135, sd * 0.165], [0.13, 0.075, 0.095], null, { k: 0.05 });
      s.chain([[2.28, 0.14, sd * 0.2], [2.16, 0.235, sd * 0.2], [2.02, 0.2, sd * 0.2]], [0.022, 0.028, 0.024], { k: 0.03 });
      s.sphere([2.14, 0.165, sd * 0.2], 0.079, { k: 0.015, color: "#4a4826" });
      s.ellipsoid([2.14, 0.175, sd * 0.262], [0.062, 0.036, 0.05], [sd * -0.35, 0, 0], { op: "sub", k: 0.008 });
      // 喷水孔、鼻孔、头侧感觉管
      s.ellipsoid([1.8, 0.15, sd * 0.25], [0.075, 0.03, 0.022], [0, sd * 0.4, 0], { op: "sub", k: 0.02, color: "#1e1a10" });
      s.sphere([2.82, 0.01, sd * 0.15], 0.022, { op: "sub", k: 0.014, color: "#1e1a10" });
      for (let q = 0; q < 9; q++) s.sphere([2.7 - q * 0.1, 0.0 + q * 0.006, sd * (0.32 + q * 0.017)], 0.011, { op: "sub", k: 0.01, color: "#2a2814" });
    }
  });
  s.with({ bone: "jaw", k: 0.03, color: "#c2b680", scales: 0.6 }, () => {
    s.loft(
      ([[2.82, -0.115, 0.16, 0.028, 0.03], [2.55, -0.122, 0.32, 0.034, 0.045], [2.2, -0.127, 0.39, 0.04, 0.065], [1.85, -0.12, 0.43, 0.046, 0.085]] as const).map(([x, y, w, t, b]) => ({ c: [x, y, 0] as T3, w, t, b, e: 2.4 })),
      { caps: [0.8, 0.4] },
    );
  });
  for (const sd of [1, -1]) s.chain([[2.84, -0.045, sd * 0.1], [2.55, -0.042, sd * 0.27], [2.2, -0.036, sd * 0.35], [1.85, -0.03, sd * 0.4]], [0.047, 0.05, 0.055, 0.055], { bone: "head", k: 0.05 });
  s.loft([{ c: [3.2, -0.088, 0], w: 0.3, t: 0.011 }, { c: [2.5, -0.094, 0], w: 0.46, t: 0.011 }, { c: [2.0, -0.09, 0], w: 0.56, t: 0.006 }], { op: "sub", k: 0.014, bone: "head", color: "#2e1c12", caps: [0.1, 0.1] });
  for (let q = 0; q < 26; q++) {
    const u = Math.floor(q / 2) / 12, sd = q % 2 ? 1 : -1, x = 2.83 - u * 0.68, z = 0.15 + Math.pow(u, 0.6) * 0.235;
    s.cone([x, -0.072, sd * z], [x, -0.125, sd * z * 1.01], 0.013, 0.003, { bone: "head", k: 0.004, color: "#efe6c8", scales: 0, gloss: 0.9 });
  }
  // 鳃盖后缘的颈褶
  for (const sd of [1, -1]) s.chain([[1.76, 0.12, sd * 0.4], [1.7, -0.04, sd * 0.47], [1.78, -0.17, sd * 0.4]], [0.02, 0.028, 0.02], { op: "sub", k: 0.05, bone: "sp0" });
  // 胸鳍：有肱骨、桡骨尺骨、腕骨的“鳍肢”，末端是鳍条扇
  const finSkin = { color: "#6f6b3c", scales: 0.9 };
  const pec = [1, -1].map((sd) => {
    const l = buildLimb(s, specs, {
      name: "pec",
      side: sd as 1 | -1,
      parent: "sp1",
      up: [1, 0, 0],
      joints: [[1.2, -0.1, sd * 0.42], [1.3, -0.2, sd * 0.8], [1.46, -0.36, sd * 1.0], [1.62, -0.41, sd * 1.12]],
      radii: [0.17, 0.125, 0.1, 0.075],
      digits: { count: 6, base: () => [0, 0, 0], dir: (i) => [Math.cos(-0.5 + i * 0.3), -0.04, sd * (Math.sin(-0.5 + i * 0.3) + 0.4)], len: () => 0.12, r: 0.03, color: "#7a7646" },
      skin: finSkin,
      bulk: 1.2,
    });
    const H = `pecH.${sd > 0 ? "L" : "R"}`;
    finFan(s, { a: [1.66, -0.41, sd * 0.98], b: [1.42, -0.41, sd * 1.2], tips: [[2.05, -0.44, sd * 1.0], [2.08, -0.45, sd * 1.28], [1.92, -0.45, sd * 1.52], [1.62, -0.45, sd * 1.62], [1.3, -0.44, sd * 1.5]], rays: 18, r: 0.018, thin: 0.013, bone: H, color: "#a59a62", ray: "#5e5a30" });
    return l;
  });
  const pel = [1, -1].map((sd) => {
    const l = buildLimb(s, specs, {
      name: "pel",
      side: sd as 1 | -1,
      parent: "sp5",
      up: [1, 0, 0],
      joints: [[-0.95, -0.1, sd * 0.3], [-1.02, -0.2, sd * 0.54], [-1.12, -0.3, sd * 0.68], [-1.2, -0.34, sd * 0.76]],
      radii: [0.12, 0.085, 0.065, 0.05],
      digits: { count: 4, base: () => [0, 0, 0], dir: (i) => [-0.4 + i * 0.15, -0.05, sd * 0.8], len: () => 0.08, r: 0.02, color: "#7a7646" },
      skin: finSkin,
    });
    finFan(s, { a: [-1.08, -0.34, sd * 0.68], b: [-1.3, -0.34, sd * 0.72], tips: [[-0.95, -0.4, sd * 1.05], [-1.2, -0.41, sd * 1.18], [-1.5, -0.41, sd * 1.08], [-1.58, -0.4, sd * 0.85]], rays: 13, r: 0.015, thin: 0.011, bone: `pelH.${sd > 0 ? "L" : "R"}`, color: "#a59a62", ray: "#5e5a30" });
    return l;
  });
  // 尾鳍
  const tb = (u: number) => spine[Math.min(9, 6 + Math.round(u * 3))];
  finFan(s, { a: [-1.35, 0.26, 0], b: [-2.95, 0.16, 0], tips: [[-1.5, 0.42, 0], [-2.0, 0.62, 0], [-2.55, 0.62, 0], [-3.05, 0.42, 0], [-3.3, 0.16, 0]], rays: 34, r: 0.017, thin: 0.012, bone: tb, color: "#8c8450", ray: "#4c4a28" });
  finFan(s, { a: [-1.6, -0.1, 0], b: [-2.95, 0.1, 0], tips: [[-1.75, -0.28, 0], [-2.2, -0.42, 0], [-2.7, -0.34, 0], [-3.25, 0.08, 0]], rays: 26, r: 0.017, thin: 0.012, bone: tb, color: "#8c8450", ray: "#4c4a28" });
  // 骨架规格：脊椎、粗壮的肋骨、肩带
  for (let i = 0; i < pts.length - 1; i++) {
    for (let k = 0; k < 2; k++) {
      const a = pts[i], b = pts[i + 1];
      const x0 = a[0] + (b[0] - a[0]) * (k / 2), x1 = a[0] + (b[0] - a[0]) * ((k + 1) / 2);
      specs.push({ bone: spine[i], kind: "vertebra", a: [x0, a[1] + 0.05, 0], b: [x1, a[1] + 0.05, 0], r: 0.05 * (1 - i / 12), tag: 3 });
      if (i >= 1 && i <= 4) for (const sd of [1, -1]) specs.push({ bone: spine[i], kind: "rib", a: [x0, 0.05, sd * 0.04], b: [x0 - 0.1, -0.35, sd * 0.4], r: 0.022, tag: 4, side: [0, 0, sd], down: [0, -1, 0] });
    }
  }
  for (const sd of [1, -1]) specs.push({ bone: "sp1", kind: "plate", a: [1.35, 0.15, sd * 0.3], b: [1.2, -0.15, sd * 0.42], r: 0.06, tag: 5 });
  for (const sd of [1, -1]) specs.push({ bone: "sp5", kind: "plate", a: [-0.9, 0.0, sd * 0.1], b: [-0.95, -0.12, sd * 0.3], r: 0.05, tag: 5 });
  return { s, spine, pts, specs, pec, pel };
}

export function prepareTiktaalik() {
  const { s } = sculptTiktaalik();
  jawedMeshes("tik:skin", s, 0.0145);
}

export async function buildTiktaalik(): Promise<StageModel> {
  const T = sculptTiktaalik();
  const { s, spine } = T;
  const rig = newRig(s);
  const mat = organicMaterial({ roughness: 0.46, clearcoat: 0.4, clearcoatRoughness: 0.3, scaleFreq: 22, scaleAniso: [0.8, 1.25, 1.05], scaleVar: 0.8, bump: 1, mottle: 0.3, mottleFreq: 1.8, blotch: 0.25, blotchColor: "#6a5a2a", sss: [0.15, 0.12, 0.06] });
  const skin = await jawedSkin("tik:skin", s, rig, 0.0145, mat);
  const eyeMat = eyeMaterial("#b89a3a", { sclera: "#3a3424", irisSize: 0.7, pupil: 0.5 });
  for (const sd of [1, -1]) {
    const e = new THREE.Mesh(new THREE.SphereGeometry(0.07, 32, 22), eyeMat);
    e.position.set(2.14 - 1.75, 0.163 - 0.02, sd * 0.205);
    e.rotation.set(sd > 0 ? -0.35 : 0.35, sd > 0 ? 0.12 : Math.PI - 0.12, 0, "YXZ");
    if (sd < 0) e.rotation.x = -0.35;
    rig.bones.head.add(e);
  }
  const g = new THREE.Group();
  g.add(rig.root);
  rig.root.position.y = 0.42;
  const xr = xrayController({
    key: "tik",
    rig,
    skins: skin,
    voxel: 0.014,
    skeleton: () =>
      skeletonFrom(s, T.specs, (k) => {
        k.ellipsoid([2.15, 0.02, 0], [0.62, 0.12, 0.38], null, { bone: "head", tag: 1, k: 0.04 });
        for (const sd of [1, -1]) k.torus([2.1, 0.14, sd * 0.2], 0.07, 0.015, [Math.PI / 2, 0, 0], { bone: "head", tag: 1 });
        for (const sd of [1, -1]) k.chain([[1.8, -0.12, sd * 0.33], [2.4, -0.13, sd * 0.25], [2.85, -0.12, sd * 0.05]], [0.04, 0.035, 0.03], { bone: "jaw", tag: 2 });
      }),
  });
  const P = new Poser(rig);
  let mode: string | null = null;
  let modeT = 0;
  const anchors = {
    head: anchor(rig, "head", [2.3, 0.3, 0.25]),
    fin: anchor(rig, "pecL.L", [1.4, -0.3, 0.9]),
    ribs: anchor(rig, "sp3", [0.3, 0.35, 0.45]),
  };
  return {
    group: g,
    lift: 0,
    focus: new THREE.Vector3(0.25, 0.62, 0),
    distance: 7.6,
    azimuth: 0.66,
    elevation: 0.09,
    anchors,
    actions: [
      { id: "pushup", label: "用鳍肢撑起身体" },
      { id: "breathe", label: "探出水面呼吸" },
    ],
    play: (a) => {
      if (mode) return;
      mode = a;
      modeT = 0;
    },
    activeAction: () => mode,
    metersPerUnit: 2.7 / 5.8,
    xrayLegend: [1, 2, 3, 4, 5, 6, 7, 8, 9],
    setXray: (v) => xr.set(v),
    update(t, dt) {
      modeT += dt;
      let push = 0.15 + Math.sin(t * 0.6) * 0.05;
      let headUp = Math.max(0, Math.sin(t * 0.35)) * 0.12;
      let gulp = 0;
      if (mode === "pushup") {
        const k = modeT / 4;
        push = keys(k, [[0, 0.15], [0.3, 1], [0.7, 1], [1, 0.15]]);
        if (k >= 1) mode = null;
      } else if (mode === "breathe") {
        const k = modeT / 4.5;
        push = keys(k, [[0, 0.15], [0.25, 0.7], [0.75, 0.7], [1, 0.15]]);
        headUp = keys(k, [[0, 0.1], [0.3, 0.55], [0.7, 0.55], [1, 0.1]]);
        gulp = keys(k, [[0, 0], [0.35, 0], [0.45, 0.35], [0.55, 0], [0.6, 0.3], [0.7, 0], [1, 0]]);
        if (k >= 1) mode = null;
      }
      swimWave(P, spine.slice(3), t, 0.12, 0.35, 0.6);
      // 前半身被鳍肢撑起
      P.rot("sp1", 0, 0, push * 0.12);
      P.rot("sp2", 0, 0, push * 0.1);
      P.rot("sp3", 0, 0, -push * 0.05);
      rig.root.position.y = 0.42 + push * 0.12;
      for (const sd of ["L", "R"]) {
        const sg = sd === "L" ? 1 : -1;
        P.rot(`pecU.${sd}`, sg * push * 0.55, 0, 0);
        P.rot(`pecL.${sd}`, -sg * push * 0.2, 0, 0);
        P.rot(`pecH.${sd}`, -sg * push * 0.3, 0, 0);
      }
      P.rot("head", 0, Math.sin(t * 0.5) * 0.18, headUp);
      P.rot("jaw", 0, 0, -gulp - Math.max(0, Math.sin(t * 0.9)) * 0.03);
      P.apply();
    },
    dispose: () => {
      disposeGroup(g);
      xr.ghost.dispose();
    },
  };
}

// ===========================================================================
// 8. 林蜥（Hylonomus lyelli）+ 羊膜卵剖面

function sculptHylonomus() {
  const s = new Sculpt({ k: 0.05, color: "#6b5a38", scales: 1, gloss: 0.2 });
  const specs: BoneSpec[] = [];
  const pts: T3[] = [[1.45, 0.02, 0], [1.05, 0, 0], [0.6, 0, 0], [0.15, 0, 0], [-0.3, 0, 0], [-0.8, -0.02, 0.05], [-1.35, -0.05, 0.2], [-1.9, -0.08, 0.42], [-2.4, -0.1, 0.6], [-2.9, -0.11, 0.66], [-3.35, -0.12, 0.58]];
  const spine = spineBones(s, { prefix: "sp", parent: "root", points: pts });
  s.addBone("head", "sp0", [1.5, 0.02, 0]);
  s.addBone("jaw", "head", [1.62, -0.06, 0]);
  const bn = (x: number) => spine[pts.reduce((b, q, k) => (Math.abs(q[0] - x) < Math.abs(pts[b][0] - x) ? k : b), 0)];
  s.loft(
    [
      ...([[1.6, 0.03, 0.12, 0.115, 0.1], [1.35, 0.02, 0.145, 0.135, 0.13], [1.05, 0.0, 0.2, 0.17, 0.17], [0.65, -0.01, 0.235, 0.19, 0.2], [0.2, -0.015, 0.255, 0.195, 0.215], [-0.15, -0.01, 0.225, 0.185, 0.185]] as const).map(([x, y, w, t, b]) => ({ c: [x, y, 0] as T3, w, t, b, bone: bn(x) })),
      ...pts.slice(4).map((q, i) => ({ c: q, w: [0.185, 0.125, 0.088, 0.064, 0.045, 0.03, 0.014][i], t: [0.17, 0.125, 0.092, 0.068, 0.048, 0.031, 0.014][i], bone: spine[4 + i] })),
    ],
    { k: 0.05, caps: [0.5, 0.8] },
  );
  // 头：三角形的蜥形头骨，吻尖而颊阔
  s.loft(
    ([[2.36, -0.005, 0.04, 0.035, 0.03], [2.24, 0.005, 0.074, 0.055, 0.05], [2.05, 0.02, 0.112, 0.08, 0.064], [1.85, 0.035, 0.15, 0.105, 0.08], [1.66, 0.035, 0.165, 0.11, 0.09], [1.48, 0.03, 0.135, 0.105, 0.095]] as const).map(([x, y, w, t, b]) => ({ c: [x, y, 0] as T3, w, t, b, e: 2.3 })),
    { bone: "head", k: 0.03, caps: [0.9, 0.4] },
  );
  s.with({ bone: "head", k: 0.02 }, () => {
    for (const sd of [1, -1]) {
      s.chain([[2.02, 0.075, sd * 0.085], [1.88, 0.125, sd * 0.115], [1.72, 0.12, sd * 0.125]], [0.013, 0.02, 0.016], { k: 0.02 });
      s.sphere([1.87, 0.07, sd * 0.107], 0.0475, { k: 0.012, color: "#5a4a2c" });
      s.ellipsoid([1.87, 0.072, sd * 0.15], [0.038, 0.024, 0.03], null, { op: "sub", k: 0.005 });
      s.sphere([2.31, 0.02, sd * 0.042], 0.0105, { op: "sub", k: 0.007, color: "#1a140c" });
    }
  });
  s.with({ bone: "jaw", k: 0.012, color: "#a8966a" }, () => {
    s.loft(([[2.3, -0.046, 0.036, 0.013, 0.016], [2.05, -0.051, 0.084, 0.016, 0.026], [1.8, -0.056, 0.125, 0.02, 0.036], [1.6, -0.052, 0.138, 0.028, 0.05]] as const).map(([x, y, w, t, b]) => ({ c: [x, y, 0] as T3, w, t, b, e: 2.3 })), { caps: [0.8, 0.5] });
  });
  for (const sd of [1, -1]) s.chain([[2.32, -0.014, sd * 0.02], [2.05, -0.013, sd * 0.066], [1.8, -0.012, sd * 0.11], [1.62, -0.006, sd * 0.125]], [0.02, 0.023, 0.025, 0.026], { bone: "head", k: 0.025, color: "#a8925e" });
  s.loft([{ c: [2.5, -0.035, 0], w: 0.12, t: 0.0055 }, { c: [2.0, -0.04, 0], w: 0.2, t: 0.0055 }, { c: [1.68, -0.034, 0], w: 0.26, t: 0.003 }], { op: "sub", k: 0.008, bone: "head", color: "#2a1a10", caps: [0.1, 0.1] });
  // 脊背的小棘鳞
  for (let i = 0; i < 44; i++) {
    const x = 1.42 - i * 0.046, q = pts.findIndex((v, k) => k < pts.length - 1 && x <= v[0] && x >= pts[k + 1][0]);
    if (q < 0) continue;
    const top = x > 1.05 ? 0.15 : x > -0.2 ? 0.185 : 0.16;
    s.cone([x + 0.012, top - 0.02, 0], [x - 0.02, top + 0.028, 0], 0.013, 0.003, { bone: spine[q], k: 0.012, color: "#8a7444" });
  }
  // 配色：褐底、黄绿纵纹、体侧网斑、乳白腹
  s.ellipsoid([0, -0.3, 0], [4, 0.2, 0.7], null, { op: "paint", color: "#dccb98", falloff: 0.12, strength: 0.92 });
  for (const sd of [1, -1]) s.chain([[1.9, 0.1, sd * 0.13], [1.3, 0.11, sd * 0.13], [0.5, 0.13, sd * 0.19], [-0.3, 0.12, sd * 0.16], [-1.0, 0.08, 0.1 + sd * 0.08]], [0.018, 0.022, 0.026, 0.022, 0.014], { op: "paint", color: "#c8b050", falloff: 0.022, strength: 0.9 });
  for (let i = 0; i < 60; i++) {
    const x = 1.35 - (i % 30) * 0.125, sd = i < 30 ? 1 : -1, w = Math.sin(i * 7.7), zc = x < -0.8 ? 0.05 + (-0.8 - x) * 0.27 : 0;
    s.ellipsoid([x, 0.0 + w * 0.07, zc + sd * (x > -0.5 ? 0.21 : 0.11)], [0.034, 0.05, 0.05], [0, 0, w], { op: "paint", color: "#2c2212", falloff: 0.024, strength: 0.8 });
  }
  const skin = { color: "#6b5a38", scales: 1 };
  // 四肢：从身体两侧伸出（外展），肘膝弯折向下
  const arms = [1, -1].map((sd) =>
    buildLimb(s, specs, {
      name: "arm",
      side: sd as 1 | -1,
      parent: "sp1",
      joints: [[1.05, -0.06, sd * 0.18], [1.1, -0.04, sd * 0.46], [1.2, -0.3, sd * 0.52], [1.3, -0.36, sd * 0.56]],
      radii: [0.075, 0.055, 0.04, 0.034],
      up: [1, 0, 0],
      digits: { count: 5, base: (i) => [0, 0, sd * (i - 2) * 0.025], dir: (i) => [0.9 - Math.abs(i - 2) * 0.1, -0.1, sd * (i - 1.5) * 0.35], len: (i) => [0.1, 0.14, 0.165, 0.155, 0.11][i], r: 0.0155, claw: true },
      skin,
      bulk: 0.8,
    }),
  );
  const legs = [1, -1].map((sd) =>
    buildLimb(s, specs, {
      name: "leg",
      side: sd as 1 | -1,
      parent: "sp4",
      joints: [[-0.3, -0.05, sd * 0.18], [-0.25, -0.02, sd * 0.52], [-0.38, -0.3, sd * 0.6], [-0.3, -0.36, sd * 0.68]],
      radii: [0.098, 0.068, 0.045, 0.038],
      up: [1, 0, 0],
      digits: { count: 5, base: (i) => [0, 0, sd * (i - 2) * 0.028], dir: (i) => [0.85 - Math.abs(i - 2) * 0.1, -0.1, sd * (i - 1) * 0.38], len: (i) => [0.11, 0.16, 0.2, 0.225, 0.15][i], r: 0.0165, claw: true },
      skin,
      bulk: 0.9,
    }),
  );
  for (let i = 0; i < pts.length - 1; i++) {
    for (let k = 0; k < 2; k++) {
      const a = pts[i], b = pts[i + 1];
      const u0 = k / 2, u1 = (k + 1) / 2;
      const A: T3 = [a[0] + (b[0] - a[0]) * u0, a[1] + (b[1] - a[1]) * u0 + 0.04, a[2] + (b[2] - a[2]) * u0];
      const B: T3 = [a[0] + (b[0] - a[0]) * u1, a[1] + (b[1] - a[1]) * u1 + 0.04, a[2] + (b[2] - a[2]) * u1];
      specs.push({ bone: spine[i], kind: "vertebra", a: A, b: B, r: 0.03 * (1 - i / 13), tag: 3 });
      if (i >= 1 && i <= 3) for (const sd of [1, -1]) specs.push({ bone: spine[i], kind: "rib", a: A, b: [A[0] - 0.05, -0.18, sd * 0.2], r: 0.011, tag: 4, side: [0, 0, sd], down: [0, -1, 0] });
    }
  }
  for (const sd of [1, -1]) {
    specs.push({ bone: "sp1", kind: "plate", a: [1.1, 0.1, sd * 0.1], b: [1.05, -0.08, sd * 0.18], r: 0.03, tag: 5 });
    specs.push({ bone: "sp4", kind: "plate", a: [-0.25, 0.08, sd * 0.06], b: [-0.3, -0.07, sd * 0.18], r: 0.03, tag: 5 });
  }
  return { s, spine, specs, arms, legs };
}

/** 羊膜卵：半边剖开，露出胚胎、羊膜、卵黄囊、尿囊与绒毛膜 */
function sculptEgg() {
  const s = new Sculpt({ k: 0.01, color: "#efe6cf", gloss: 0.3 });
  // 蛋壳：外椭球减内椭球，再切掉朝向观众的一半
  s.ellipsoid([0, 0, 0], [0.34, 0.26, 0.26], null, { k: 0 });
  s.ellipsoid([0, 0, 0], [0.325, 0.245, 0.245], null, { op: "sub", k: 0 });
  s.box([0, 0, 0.5], [1, 1, 0.5], null, 0, { op: "sub", k: 0.004 });
  // 绒毛膜：紧贴壳内侧的一层
  s.ellipsoid([0, 0, 0], [0.322, 0.242, 0.242], null, { k: 0, color: "#d9a0a0" });
  s.ellipsoid([0, 0, 0], [0.315, 0.235, 0.235], null, { op: "sub", k: 0 });
  s.box([0, 0, 0.5], [1, 1, 0.5], null, 0, { op: "sub", k: 0.004 });
  return s;
}

function sculptEggInside() {
  const s = new Sculpt({ k: 0.02 });
  // 卵黄囊
  s.sphere([0.06, -0.08, -0.04], 0.13, { color: "#f2b53a", gloss: 0.6 });
  // 尿囊
  s.ellipsoid([-0.17, 0.06, -0.06], [0.1, 0.08, 0.09], null, { color: "#c6a2d8", gloss: 0.6 });
  // 羊膜（包住胚胎的液囊）
  s.ellipsoid([0.02, 0.07, -0.02], [0.17, 0.13, 0.13], null, { color: "#bfe0f0", gloss: 0.9 });
  s.ellipsoid([0.02, 0.07, -0.02], [0.16, 0.12, 0.12], null, { op: "sub", k: 0 });
  s.box([0, 0, 0.5], [1, 1, 0.5], null, 0, { op: "sub", k: 0.004 });
  // 胚胎：蜷缩的身体、大头、肢芽、连向卵黄囊的脐带
  s.with({ color: "#e89a8a", k: 0.03, wrinkle: 0.3 }, () => {
    s.sphere([0.09, 0.1, -0.02], 0.055);
    s.chain([[0.06, 0.05, -0.02], [-0.02, 0.02, -0.02], [-0.08, 0.06, -0.02], [-0.06, 0.13, -0.02], [0.0, 0.15, -0.02]], [0.04, 0.042, 0.035, 0.022, 0.012]);
    s.sphere([0.12, 0.12, 0.02], 0.02, { color: "#3a2020" });
    s.cone([0.02, 0.03, 0.02], [0.05, -0.01, 0.04], 0.012, 0.008);
    s.cone([-0.05, 0.04, 0.02], [-0.03, 0.0, 0.05], 0.012, 0.008);
    s.cone([0.0, 0.02, -0.02], [0.04, -0.05, -0.03], 0.012, 0.012, { color: "#d27a6a" });
  });
  return s;
}

export function prepareHylonomus() {
  const { s } = sculptHylonomus();
  jawedMeshes("hylo:skin", s, 0.0078);
  void meshAsync("hylo:egg", sculptEgg().prims, { voxel: 0.004 });
  void meshAsync("hylo:egginside", sculptEggInside().prims, { voxel: 0.004 });
}

export async function buildHylonomus(): Promise<StageModel> {
  const H = sculptHylonomus();
  const { s, spine } = H;
  const rig = newRig(s);
  const [, eggD, insideD] = await Promise.all([
    Promise.all(jawedMeshes("hylo:skin", s, 0.0078)),
    meshAsync("hylo:egg", sculptEgg().prims, { voxel: 0.004 }),
    meshAsync("hylo:egginside", sculptEggInside().prims, { voxel: 0.004 }),
  ]);
  const mat = organicMaterial({ roughness: 0.48, clearcoat: 0.35, scaleFreq: 42, scaleAniso: [0.85, 1.2, 1.0], scaleVar: 0.85, bump: 1, mottle: 0.3, mottleFreq: 4, irid: 0.12, sss: [0.12, 0.08, 0.05] });
  const skin = await jawedSkin("hylo:skin", s, rig, 0.0078, mat);
  const eyeMat = eyeMaterial("#9a7a28", { sclera: "#2a2418", irisSize: 0.8, pupil: 0.45 });
  for (const sd of [1, -1]) {
    const e = new THREE.Mesh(new THREE.SphereGeometry(0.042, 28, 20), eyeMat);
    e.position.set(1.87 - 1.5, 0.07 - 0.02, sd * 0.109);
    e.rotation.y = sd > 0 ? 0.2 : Math.PI - 0.2;
    rig.bones.head.add(e);
  }
  const g = new THREE.Group();
  g.add(rig.root);
  rig.root.position.y = 0.38;

  // 卵
  const eggs = new THREE.Group();
  const toMesh = (dd: typeof eggD, m: THREE.Material) => {
    const geo = geometryFrom(dd);
    geo.deleteAttribute("skinIndex");
    geo.deleteAttribute("skinWeight");
    const mesh = new THREE.Mesh(geo, m);
    mesh.castShadow = mesh.receiveShadow = true;
    return mesh;
  };
  const shellMat = organicMaterial({ roughness: 0.6, mottle: 0.2, mottleFreq: 30, side: THREE.DoubleSide, pores: 0.4, poreFreq: 300 });
  const insideMat = organicMaterial({ roughness: 0.3, clearcoat: 0.8, mottle: 0.12, mottleFreq: 20, wrinkleFreq: 60 });
  const cut = new THREE.Group();
  cut.add(toMesh(eggD, shellMat), toMesh(insideD, insideMat));
  // 蛋清：半透明
  const albumen = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 20, 0, Math.PI), new THREE.MeshPhysicalMaterial({ color: "#fffbe6", transparent: true, opacity: 0.18, roughness: 0.1, depthWrite: false, side: THREE.DoubleSide }));
  albumen.scale.set(0.31, 0.23, 0.23);
  albumen.rotation.y = -Math.PI / 2;
  cut.add(albumen);
  cut.position.set(2.1, 0.16, 1.0);
  cut.scale.setScalar(0.62);
  cut.rotation.set(0, -0.35, 0.12);
  eggs.add(cut);
  for (const [x, z, r] of [[2.5, 0.62, 0.4], [2.45, 1.4, -0.3]] as const) {
    const whole = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 20), organicMaterial({ roughness: 0.55, mottle: 0.2, mottleFreq: 25, vertexColors: false }));
    (whole.material as THREE.MeshPhysicalMaterial).color.set("#efe6cf");
    whole.geometry.setAttribute("aDetail", new THREE.BufferAttribute(new Float32Array(whole.geometry.attributes.position.count * 4), 4));
    whole.scale.set(0.21, 0.16, 0.16);
    whole.position.set(x, 0.155, z);
    whole.rotation.y = r;
    whole.castShadow = true;
    eggs.add(whole);
  }
  g.add(eggs);

  const xr = xrayController({
    key: "hylo",
    rig,
    skins: skin,
    voxel: 0.006,
    skeleton: () =>
      skeletonFrom(s, H.specs, (k) => {
        k.ellipsoid([1.78, 0.04, 0], [0.34, 0.1, 0.13], null, { bone: "head", tag: 1, k: 0.02 });
        for (const sd of [1, -1]) {
          k.torus([1.82, 0.1, sd * 0.1], 0.045, 0.009, [Math.PI / 2, 0, 0], { bone: "head", tag: 1 });
          k.chain([[1.62, -0.06, sd * 0.1], [1.95, -0.07, sd * 0.07], [2.2, -0.05, sd * 0.02]], [0.018, 0.015, 0.012], { bone: "jaw", tag: 2 });
        }
      }),
  });
  const P = new Poser(rig);
  let mode: string | null = null;
  let modeT = 0;
  let ph = 0;
  let pathA = 0;
  const anchors = {
    egg: new THREE.Object3D(),
    amnion: new THREE.Object3D(),
    yolk: new THREE.Object3D(),
    skin: anchor(rig, "sp2", [0.6, 0.25, 0.2]),
    limb: anchor(rig, "armL.L", [1.2, -0.2, 0.55]),
  };
  anchors.egg.position.set(0.2, 0.28, 0);
  anchors.amnion.position.set(0.02, 0.1, 0.1);
  anchors.yolk.position.set(0.06, -0.1, 0.1);
  cut.add(anchors.egg, anchors.amnion, anchors.yolk);
  const legs = [
    { upper: "armU.L", lower: "armL.L", foot: "armH.L", side: 1 as const, front: true },
    { upper: "armU.R", lower: "armL.R", foot: "armH.R", side: -1 as const, front: true },
    { upper: "legU.L", lower: "legL.L", foot: "legH.L", side: 1 as const, front: false },
    { upper: "legU.R", lower: "legL.R", foot: "legH.R", side: -1 as const, front: false },
  ];
  return {
    group: g,
    lift: 0,
    focus: new THREE.Vector3(0.75, 0.62, 0.3),
    distance: 6.3,
    azimuth: 0.5,
    elevation: 0.13,
    anchors,
    actions: [{ id: "crawl", label: "爬行一圈" }],
    play: (a) => {
      if (mode) return;
      mode = a;
      modeT = 0;
      pathA = 0;
    },
    activeAction: () => mode,
    follow: rig.root,
    metersPerUnit: 0.2 / 6.8,
    xrayLegend: [1, 2, 3, 4, 5, 6, 7, 8, 9],
    setXray: (v) => xr.set(v),
    update(t, dt) {
      modeT += dt;
      const walking = mode === "crawl";
      if (walking) {
        ph = (ph + dt * 1.6) % 1;
        pathA += dt * 0.32;
        const R = 2.2;
        rig.root.position.set(R * Math.sin(pathA), 0.38, -(R - R * Math.cos(pathA)));
        rig.root.rotation.y = pathA;
        if (pathA >= TAU) {
          mode = null;
          rig.root.position.set(0, 0.38, 0);
          rig.root.rotation.y = 0;
        }
        sprawlGait(P, spine.slice(0, 7), legs, ph, 1, 0.2);
      } else {
        // 静止时：呼吸、偶尔转头
        P.rot("sp2", 0, 0, Math.sin(t * 2.2) * 0.01);
        P.rot("head", 0, Math.sin(t * 0.5) * 0.3 * Math.max(0, Math.sin(t * 0.21)), Math.sin(t * 0.8) * 0.05);
        swimWave(P, spine.slice(5), t, 0.08, 0.2, 0.5);
      }
      P.apply();
    },
    dispose: () => {
      disposeGroup(g);
      xr.ghost.dispose();
    },
  };
}
