import * as THREE from "three";
import { Sculpt, PrimOpts } from "../sculpt/sdf";
import { T3, add, sub, mul, madd, norm, cross, rotAxis } from "../sculpt/vec";
import type { RegionItem } from "../sculpt/mesher";

/**
 * 参数化人族身体：同一套解剖结构，靠比例与形态参数区分
 * 地猿 / 南方古猿 / 能人 / 直立人 / 智人。
 * 单位：米。人物面朝 +z，y 向上，x > 0 为人物的左侧。
 */

export interface HomSpec {
  id: string;
  name: string;
  // 身体段长
  ankleH: number;
  shank: number;
  thigh: number;
  torso: number;
  neckUp: number;
  upperArm: number;
  forearm: number;
  hand: number;
  foot: number;
  // 宽度与体型
  shoulderHalf: number;
  hipHalf: number;
  iliacHalf: number;
  chestW: number;
  chestD: number;
  waistW: number;
  bellyD: number;
  /** 0 = 桶状胸，1 = 漏斗状胸（猿类） */
  funnel: number;
  /** 耸肩（猿类肩胛位置更高） */
  shrug: number;
  glutes: number;
  calves: number;
  muscle: number;
  limbThick: number;
  valgus: number;
  // 头
  headScale: number;
  vaultC: T3;
  vaultR: T3;
  progn: number;
  brow: number;
  chin: number;
  nose: number;
  lips: number;
  zygo: number;
  occTorus: number;
  earSize: number;
  // 手脚
  fingerRatio: number;
  thumbRatio: number;
  fingerCurl: number;
  halluxAbduct: number;
  arch: number;
  // 外观
  skin: string;
  faceSkin: string;
  palm: string;
  fur: number;
  furColor: string;
  furLen: number;
  scalpHair: number;
  hairColor: string;
  hairLen: number;
  iris: string;
  sclera: string;
  female?: boolean;
  clothing?: boolean;
  ochre?: boolean;
  /** 站姿：屈髋屈膝程度 */
  crouch: number;
  forwardLean: number;
}

const base: Omit<HomSpec, "id" | "name"> = {
  ankleH: 0.075, shank: 0.42, thigh: 0.43, torso: 0.49, neckUp: 0.145,
  upperArm: 0.3, forearm: 0.255, hand: 0.19, foot: 0.26,
  shoulderHalf: 0.176, hipHalf: 0.085, iliacHalf: 0.135, chestW: 0.31, chestD: 0.21, waistW: 0.27, bellyD: 0.2,
  funnel: 0, shrug: 0, glutes: 1, calves: 1, muscle: 1, limbThick: 1, valgus: 0.02,
  headScale: 1, vaultC: [0, 0.035, -0.006], vaultR: [0.074, 0.088, 0.098],
  progn: 0, brow: 0.15, chin: 1, nose: 1, lips: 1, zygo: 1, occTorus: 0, earSize: 1,
  fingerRatio: 1, thumbRatio: 1, fingerCurl: 0.25, halluxAbduct: 0, arch: 1,
  skin: "#7d5036", faceSkin: "#7d5036", palm: "#a67c62", fur: 0, furColor: "#2a1d15", furLen: 0.02,
  scalpHair: 1, hairColor: "#17100b", hairLen: 0.014, iris: "#3a2415", sclera: "#e6ddd0",
  crouch: 0, forwardLean: 0,
};

export const HOMININS: Record<string, HomSpec> = {
  ardipithecus: {
    ...base, id: "ardipithecus", name: "地猿始祖种",
    ankleH: 0.052, shank: 0.255, thigh: 0.27, torso: 0.36, neckUp: 0.1,
    upperArm: 0.27, forearm: 0.25, hand: 0.2, foot: 0.19,
    shoulderHalf: 0.14, hipHalf: 0.064, iliacHalf: 0.115, chestW: 0.24, chestD: 0.18, waistW: 0.23, bellyD: 0.21,
    funnel: 0.9, shrug: 0.03, glutes: 0.35, calves: 0.55, muscle: 0.8, limbThick: 1.02, valgus: 0.004,
    headScale: 0.86, vaultC: [0, 0.006, -0.03], vaultR: [0.056, 0.058, 0.074],
    progn: 1, brow: 0.45, chin: 0, nose: 0, lips: 0.25, zygo: 1.05, occTorus: 0.2, earSize: 1.25,
    fingerRatio: 1.25, thumbRatio: 0.72, fingerCurl: 0.42, halluxAbduct: 1, arch: 0,
    skin: "#54402f", faceSkin: "#4a382d", palm: "#5e4a3c", fur: 1, furColor: "#3e2c1f", furLen: 0.04,
    scalpHair: 0, iris: "#4a2c14", sclera: "#6e5646", female: true, crouch: 0.32, forwardLean: 0.12,
  },
  australopithecus: {
    ...base, id: "australopithecus", name: "阿法南方古猿",
    ankleH: 0.05, shank: 0.25, thigh: 0.26, torso: 0.325, neckUp: 0.095,
    upperArm: 0.235, forearm: 0.21, hand: 0.158, foot: 0.168,
    shoulderHalf: 0.13, hipHalf: 0.064, iliacHalf: 0.13, chestW: 0.22, chestD: 0.165, waistW: 0.23, bellyD: 0.2,
    funnel: 0.75, shrug: 0.025, glutes: 0.5, calves: 0.65, muscle: 0.85, limbThick: 1.02, valgus: 0.026,
    headScale: 0.84, vaultC: [0, 0.01, -0.026], vaultR: [0.058, 0.06, 0.078],
    progn: 0.85, brow: 0.55, chin: 0, nose: 0.08, lips: 0.3, zygo: 1.12, occTorus: 0.3, earSize: 1.15,
    fingerRatio: 1.08, thumbRatio: 0.85, fingerCurl: 0.36, halluxAbduct: 0, arch: 0.55,
    skin: "#5c4432", faceSkin: "#523d2f", palm: "#62503f", fur: 0.9, furColor: "#5a3c26", furLen: 0.032,
    scalpHair: 0, iris: "#4a2c14", sclera: "#7a6250", female: true, crouch: 0.08, forwardLean: 0.05,
  },
  habilis: {
    ...base, id: "habilis", name: "能人",
    ankleH: 0.055, shank: 0.27, thigh: 0.28, torso: 0.335, neckUp: 0.105,
    upperArm: 0.25, forearm: 0.215, hand: 0.165, foot: 0.18,
    shoulderHalf: 0.14, hipHalf: 0.066, iliacHalf: 0.115, chestW: 0.235, chestD: 0.17, waistW: 0.215, bellyD: 0.18,
    funnel: 0.45, shrug: 0.012, glutes: 0.65, calves: 0.75, muscle: 0.9, limbThick: 1.02, valgus: 0.022,
    headScale: 0.87, vaultC: [0, 0.018, -0.02], vaultR: [0.063, 0.067, 0.086],
    progn: 0.55, brow: 0.6, chin: 0, nose: 0.3, lips: 0.45, zygo: 1.06, occTorus: 0.3, earSize: 1.05,
    fingerRatio: 1.02, thumbRatio: 0.92, fingerCurl: 0.3, halluxAbduct: 0, arch: 0.8,
    skin: "#6a4a34", faceSkin: "#614532", palm: "#77594a", fur: 0.7, furColor: "#4a3222", furLen: 0.022,
    scalpHair: 0.4, hairColor: "#20160f", hairLen: 0.02, iris: "#3f2614", sclera: "#9c8676", crouch: 0.05, forwardLean: 0.03,
  },
  erectus: {
    ...base, id: "erectus", name: "直立人",
    ankleH: 0.072, shank: 0.41, thigh: 0.42, torso: 0.46, neckUp: 0.135,
    upperArm: 0.295, forearm: 0.245, hand: 0.18, foot: 0.25,
    shoulderHalf: 0.176, hipHalf: 0.084, iliacHalf: 0.13, chestW: 0.315, chestD: 0.225, waistW: 0.27, bellyD: 0.19,
    funnel: 0, shrug: 0, glutes: 0.95, calves: 0.95, muscle: 1.05, limbThick: 1.05, valgus: 0.02,
    headScale: 1, vaultC: [0, 0.01, -0.014], vaultR: [0.071, 0.07, 0.106],
    progn: 0.32, brow: 1, chin: 0.1, nose: 0.75, lips: 0.7, zygo: 1.1, occTorus: 1, earSize: 1,
    fingerRatio: 1, thumbRatio: 1, fingerCurl: 0.25, halluxAbduct: 0, arch: 1,
    skin: "#6e452e", faceSkin: "#6e452e", palm: "#8f6a54", fur: 0, furColor: "#231811", furLen: 0.01,
    scalpHair: 1, hairColor: "#1c130d", hairLen: 0.055, iris: "#34200f", sclera: "#ddd2c2", crouch: 0, forwardLean: 0.01,
  },
  sapiens: {
    ...base, id: "sapiens", name: "智人",
    skin: "#80503a", faceSkin: "#80503a", palm: "#b08468", clothing: true, ochre: true,
  },
};

export interface HomGeo {
  hipY: number;
  shoulderY: number;
  O: T3;
  hs: number;
  eyes: T3[];
  eyeR: number;
  wrist: T3[];
  handD: T3[];
  handN: T3[];
  handT: T3[];
  palmLen: number;
  grip: T3[];
  headTop: number;
  mouth: T3;
  regions: {
    hands: Array<{ a: T3; b: T3; r: number; cut: T3; cutN: T3 }>;
    feet: Array<{ a: T3; b: T3; r: number }>;
    neckCut: number;
  };
}

const SIDES = [1, -1] as const;
export const sideName = (s: number) => (s > 0 ? "L" : "R");

function basisQuat(x: T3, y: T3, z: T3) {
  const m = new THREE.Matrix4().makeBasis(new THREE.Vector3(...x), new THREE.Vector3(...y), new THREE.Vector3(...z));
  return new THREE.Quaternion().setFromRotationMatrix(m);
}

function mix(a: string, b: string, t: number) {
  return "#" + new THREE.Color(a).lerp(new THREE.Color(b), t).getHexString();
}

export function sculptHominin(sp: HomSpec): { sculpt: Sculpt; geo: HomGeo } {
  const s = new Sculpt({ k: 0.02, color: sp.skin, fur: sp.fur, wrinkle: 0.15 });
  const hs = sp.headScale;
  const tS = sp.torso / 0.5;
  const legS = ((sp.thigh + sp.shank) / 0.85) * sp.limbThick;
  const armS = ((sp.upperArm + sp.forearm) / 0.555) * sp.limbThick;
  const M = sp.muscle;

  const kneeY = sp.ankleH + sp.shank;
  const hipY = kneeY + sp.thigh;
  const shoulderY = hipY + sp.torso;
  const headBone: T3 = [0, shoulderY + sp.neckUp, -0.012 - sp.forwardLean * 0.05];
  const O: T3 = add(headBone, mul([0, 0.03, 0.022], hs));
  const H = (x: number, y: number, z: number): T3 => add(O, mul([x, y, z], hs));

  // ---------------- 骨骼 ----------------
  s.addBone("hips", "root", [0, hipY + 0.02, 0]);
  s.addBone("spine", "hips", [0, hipY + sp.torso * 0.28, -0.015]);
  s.addBone("chest", "spine", [0, hipY + sp.torso * 0.6, -0.012]);
  s.addBone("neck", "chest", [0, shoulderY + 0.02, -0.018]);
  s.addBone("head", "neck", headBone);
  s.addBone("jaw", "head", H(0, -0.03, 0.035));
  for (const sd of SIDES) {
    const n = sideName(sd);
    s.addBone(`eye.${n}`, "head", H(0.032 * sd, 0.004, 0.071 + sp.progn * 0.006));
  }

  const geo: HomGeo = {
    hipY,
    shoulderY,
    O,
    hs,
    eyes: [],
    eyeR: 0.0118 * hs,
    wrist: [],
    handD: [],
    handN: [],
    handT: [],
    palmLen: sp.hand * 0.5,
    grip: [],
    headTop: 0,
    mouth: H(0, -0.064 - sp.progn * 0.004, 0.106 + sp.progn * 0.035),
    regions: { hands: [], feet: [], neckCut: 0 },
  };

  // ---------------- 躯干 ----------------
  // 截面放样给出整体轮廓（骨盆、收腰、胸廓、肩），再叠加肌肉
  const T = sp.torso, bare = sp.fur < 0.5;
  const Yt = (u: number) => hipY + T * u;
  const cw = sp.chestW / 2, cd = sp.chestD / 2, ww2 = sp.waistW / 2, F = sp.funnel;
  const def = bare ? M : 0.35;
  s.loft(
    [
      { c: [0, Yt(-0.15), -0.012], w: sp.hipHalf + 0.055 * legS, t: 0.066 * tS, b: 0.082 * tS, bone: "hips" },
      { c: [0, Yt(0.0), -0.01], w: Math.max(sp.iliacHalf + 0.03 * tS, sp.hipHalf + 0.076 * legS), t: 0.088 * tS, b: 0.092 * tS, e: 2.2, bone: "hips" },
      { c: [0, Yt(0.17), -0.006], w: sp.iliacHalf + 0.012, t: sp.bellyD / 2 + 0.002, b: 0.082 * tS, e: 2.2, bone: "hips" },
      { c: [0, Yt(0.34), 0.0], w: ww2 * (0.97 + F * 0.1), t: sp.bellyD / 2 + 0.006 + F * 0.006, b: 0.072 * tS, e: 2.2, bone: "spine" },
      { c: [0, Yt(0.52), -0.006], w: cw * (0.94 + 0.12 * F), t: cd * (0.95 + 0.06 * F), b: cd * 0.84, e: 2.25, bone: "spine" },
      { c: [0, Yt(0.7), -0.014], w: cw * (1.04 - 0.1 * F), t: cd * 1.04, b: cd * 1.0, e: 2.3, bone: "chest" },
      { c: [0, Yt(0.86), -0.018], w: cw * (1.05 - 0.2 * F), t: cd * 0.9, b: cd * 0.98, e: 2.3, bone: "chest" },
      { c: [0, Yt(0.96), -0.02], w: sp.shoulderHalf * 0.8, t: cd * 0.72, b: cd * 0.84, bone: "chest" },
      { c: [0, Yt(1.03), -0.02], w: sp.shoulderHalf * 0.56, t: cd * 0.53, b: cd * 0.66, bone: "chest" },
      { c: [0, Yt(1.1), -0.02], w: 0.066 * tS, t: 0.05, b: 0.06, bone: "neck" },
    ],
    { up: [0, 0, 1], k: 0.03, caps: [0.5, 0.4] },
  );
  s.with({ bone: "hips" }, () => {
    for (const sd of SIDES) {
      const g = sp.glutes;
      // 臀大肌与臀中肌
      s.ellipsoid([sd * (0.066 * tS), Yt(-0.045), -0.058 - 0.014 * g], [0.07 * (0.76 + 0.24 * g) * tS ** 0.5, 0.082 * (0.8 + 0.2 * g), 0.05 + 0.02 * g], [0.15, 0, sd * 0.28], { k: 0.022 });
      s.muscle([sd * sp.iliacHalf * 0.95, Yt(0.17), -0.012], [sd * (sp.hipHalf + 0.07 * legS), Yt(-0.07), 0], 0.045 * tS, 0.026, [sd, 0, 0], { k: 0.03 });
      if (bare) s.ellipsoid([sd * sp.iliacHalf * 0.84, Yt(0.165), 0.052 * tS], [0.02, 0.014, 0.016], [0, 0, sd * 0.6], { k: 0.026 });
    }
  });
  if (bare) {
    // 腹直肌：两列，被腱划分成块；中间为白线，下方肚脐
    s.with({ bone: "spine" }, () => {
      for (const sd of SIDES) {
        for (const [u, h] of [[0.24, 0.05], [0.355, 0.034], [0.445, 0.032], [0.53, 0.03]] as const) {
          const zf = sp.bellyD / 2 + (u > 0.4 ? (cd * 0.95 - sp.bellyD / 2) * 0.8 : 0.002) - 0.016;
          s.ellipsoid([sd * 0.029 * tS, Yt(u), zf], [0.031 * tS, h * tS * 1.12, 0.0195 + 0.002 * def], [0.04, sd * 0.22, 0], { k: 0.017 });
        }
        // 腹外斜肌与前锯肌
        s.muscle([sd * cw * 0.98, Yt(0.56), 0.01], [sd * sp.iliacHalf * 0.86, Yt(0.2), 0.052], 0.034, 0.018, [sd, 0, 0.7], { k: 0.026 });
      }
      s.ellipsoid([0, Yt(0.275), sp.bellyD / 2 + 0.013], [0.0055, 0.008, 0.012], null, { op: "sub", k: 0.009 });
    });
  }
  s.with({ bone: "chest" }, () => {
    for (const sd of SIDES) {
      // 胸大肌：锁骨部与胸肋部两束，汇向腋前襞
      const ax: T3 = [sd * (sp.shoulderHalf - 0.03 * tS), Yt(0.8), 0.022];
      s.muscle([sd * 0.02, Yt(0.72), cd * 0.94 - 0.022], ax, 0.046 * tS, 0.024 * (0.55 + 0.45 * def), [sd * 0.3, -0.1, 1], { k: 0.018 }, 1.05);
      s.muscle([sd * 0.024, Yt(0.86), cd * 0.78 - 0.022], ax, 0.034 * tS, 0.021 * (0.55 + 0.45 * def), [sd * 0.3, 0.2, 1], { k: 0.022 }, 1.05);
      if (sp.female) s.ellipsoid([sd * 0.055 * tS, Yt(0.68), cd * 0.94 - 0.004], [0.036, 0.04, 0.028], [0.3, 0, 0], { k: 0.022, fur: sp.fur * 0.35 });
      else s.ellipsoid([sd * 0.074 * tS, Yt(0.69), cd * 0.93 + 0.002], [0.008, 0.008, 0.006], null, { op: "paint", color: mix(sp.skin, "#2a1210", 0.45), falloff: 0.005 });
      // 背阔肌、大圆肌、肩胛骨、冈下肌
      s.muscle([sd * 0.045, Yt(0.36), -0.066 * tS], [sd * (sp.shoulderHalf - 0.035 * tS), Yt(0.82), -0.03], 0.055 * tS, 0.026, [sd * 0.8, 0, -1], { k: 0.03 });
      s.muscle([sd * 0.058 * tS, Yt(0.66), -cd * 0.94], [sd * 0.115 * tS, Yt(0.95), -cd * 0.72], 0.032 * tS, 0.018, [sd * 0.2, 0, -1], { k: 0.018 });
      s.muscle([sd * 0.045 * tS, Yt(0.7), -cd * 0.98], [sd * (sp.shoulderHalf - 0.02), Yt(0.9), -0.05], 0.03 * tS, 0.017, [0, 0, -1], { k: 0.018 });
      // 竖脊肌：两侧隆起，中间形成脊沟
      s.loft([{ c: [sd * 0.026, Yt(0.12), -0.066 * tS], w: 0.02, t: 0.016 }, { c: [sd * 0.027, Yt(0.36), -0.056 * tS], w: 0.022, t: 0.02 }, { c: [sd * 0.026, Yt(0.62), -cd * 0.86], w: 0.02, t: 0.016 }, { c: [sd * 0.022, Yt(0.9), -cd * 0.9], w: 0.014, t: 0.012 }], { up: [0, 0, 1], k: 0.016 });
    }
    if (bare) {
      s.cone([0, Yt(0.62), cd * 0.99 + 0.012], [0, Yt(0.86), cd * 0.8 + 0.008], 0.006, 0.005, { op: "sub", k: 0.016 });
      s.ellipsoid([0, Yt(1.015), cd * 0.55 + 0.008], [0.011, 0.012, 0.01], null, { op: "sub", k: 0.016 });
    }
  });
  // 颈：圆柱 + 斜方肌 + 胸锁乳突肌 + 喉结
  const nr = 0.053 * (0.82 + 0.18 * tS) * (bare ? 1 : 1.14);
  s.loft(
    [
      { c: [0, shoulderY - 0.03, -0.02], w: nr * 1.25, t: nr * 1.0, b: nr * 1.25, bone: "chest" },
      { c: [0, shoulderY + sp.neckUp * 0.35, -0.016], w: nr * 1.02, t: nr * 0.98, b: nr * 1.08, bone: "neck" },
      { c: [0, shoulderY + sp.neckUp * 0.72, -0.008], w: nr * 0.98, t: nr * 0.96, b: nr * 1.05, bone: "neck" },
      { c: [0, headBone[1] + 0.02, headBone[2] + 0.004], w: nr * 0.98, t: nr * 0.94, b: nr * 1.05, bone: "head" },
    ],
    { up: [0, 0, 1], k: 0.026, caps: [0.3, 0.3] },
  );
  s.with({ bone: "neck" }, () => {
    for (const sd of SIDES) {
      s.loft(
        [
          { c: [sd * 0.02, headBone[1] - 0.01, -0.048 * hs], w: 0.02, t: 0.018, bone: "neck" },
          { c: [sd * 0.036, shoulderY + sp.neckUp * 0.36 + sp.shrug * 0.6, -0.044], w: 0.026, t: 0.024, bone: "neck" },
          { c: [sd * sp.shoulderHalf * 0.5, shoulderY + 0.016 + sp.shrug, -0.036], w: 0.034, t: 0.024, bone: "chest" },
          { c: [sd * sp.shoulderHalf * 0.92, shoulderY + 0.008 + sp.shrug * 0.6, -0.018], w: 0.02, t: 0.016, bone: "chest" },
        ],
        { up: [0, 1, 0.3], k: 0.024 },
      );
      if (bare) s.chain([H(sd * 0.052, -0.04, -0.012), [sd * 0.034, shoulderY + sp.neckUp * 0.42, 0.018], [sd * 0.013, shoulderY + 0.0, cd * 0.55 - 0.012]], [0.013, 0.0115, 0.008], { k: 0.013 });
    }
    if (bare && !sp.female) s.ellipsoid([0, shoulderY + sp.neckUp * 0.52, nr * 0.98 - 0.012], [0.011, 0.015, 0.012], null, { k: 0.012 });
  });

  // ---------------- 腿 ----------------
  for (const sd of SIDES) {
    const n = sideName(sd);
    const hip: T3 = [sd * sp.hipHalf, hipY, 0];
    const kneeX = sp.hipHalf - sp.valgus;
    const knee: T3 = [sd * kneeX, kneeY, 0.012];
    const ankle: T3 = [sd * (kneeX - 0.004), sp.ankleH, -0.004];
    const fl = sp.foot;
    const ball: T3 = [ankle[0] - sd * 0.006, 0.022, fl * 0.66 - 0.055];
    s.addBone(`thigh.${n}`, "hips", hip);
    s.addBone(`shin.${n}`, `thigh.${n}`, knee);
    s.addBone(`foot.${n}`, `shin.${n}`, ankle);
    s.addBone(`toes.${n}`, `foot.${n}`, ball);

    const lx = (y: number) => knee[0] + ((hip[0] + sd * 0.012 - knee[0]) * (y - kneeY)) / sp.thigh;
    const th = sp.thigh, sk = sp.shank, L = legS, c = sp.calves;
    // 大腿 → 膝 → 小腿一气呵成的放样：骨骼权重在膝部平滑过渡
    s.loft(
      [
        { c: [lx(hipY), hipY - th * 0.02, -0.006], w: 0.082 * L, t: 0.078 * L, b: 0.082 * L, bone: `thigh.${n}` },
        { c: [lx(hipY - th * 0.22), hipY - th * 0.22, 0.0], w: 0.083 * L, t: 0.084 * L, b: 0.078 * L, bone: `thigh.${n}` },
        { c: [lx(hipY - th * 0.5), hipY - th * 0.5, 0.006], w: 0.071 * L, t: 0.075 * L, b: 0.066 * L, bone: `thigh.${n}` },
        { c: [lx(hipY - th * 0.78), hipY - th * 0.78, 0.008], w: 0.055 * L, t: 0.054 * L, b: 0.053 * L, bone: `thigh.${n}` },
        { c: [knee[0], kneeY, 0.01], w: 0.05 * L, t: 0.046 * L, b: 0.047 * L, e: 2.3, bone: `thigh.${n}` },
        { c: [knee[0], kneeY - sk * 0.13, 0.004], w: 0.046 * L, t: 0.041 * L, b: 0.049 * L, bone: `shin.${n}` },
        { c: [knee[0] + sd * 0.002, kneeY - sk * 0.3, -0.002], w: 0.05 * L * (0.8 + 0.2 * c), t: 0.037 * L, b: 0.06 * L * (0.72 + 0.28 * c), bone: `shin.${n}` },
        { c: [knee[0] + sd * 0.001, kneeY - sk * 0.52, -0.004], w: 0.043 * L * (0.85 + 0.15 * c), t: 0.033 * L, b: 0.049 * L * (0.8 + 0.2 * c), bone: `shin.${n}` },
        { c: [ankle[0], kneeY - sk * 0.78, -0.005], w: 0.03 * L, t: 0.028 * L, b: 0.034 * L, bone: `shin.${n}` },
        { c: [ankle[0], sp.ankleH + 0.012, -0.007], w: 0.0285 * L, t: 0.032 * L, b: 0.034 * L, bone: `shin.${n}` },
      ],
      { up: [0, 0, 1], k: 0.026, caps: [0.6, 0.4] },
    );
    s.with({ bone: `thigh.${n}` }, () => {
      const kz = kneeY;
      // 股直肌、股外侧肌、股内侧肌（膝上“泪滴”）、腘绳肌、内收肌、缝匠肌沟
      s.muscle([lx(hipY) + sd * 0.012, hipY - th * 0.1, 0.05 * L], [knee[0], kz + th * 0.2, 0.046 * L], 0.032 * L, 0.026 * L * M, [0, 0, 1], { k: 0.022 });
      s.muscle([lx(hipY) + sd * 0.052 * L, hipY - th * 0.16, 0.01], [knee[0] + sd * 0.03 * L, kz + th * 0.14, 0.024 * L], 0.036 * L, 0.026 * L * M, [sd, 0, 0.35], { k: 0.02 });
      s.muscle([knee[0] - sd * 0.03 * L, kz + th * 0.42, 0.034 * L], [knee[0] - sd * 0.028 * L, kz + th * 0.07, 0.026 * L], 0.022 * L, 0.02 * L * M, [-sd * 0.8, 0, 1], { k: 0.016 });
      s.muscle([lx(hipY) + sd * 0.012, hipY - th * 0.14, -0.05 * L], [knee[0] + sd * 0.024 * L, kz + th * 0.06, -0.034 * L], 0.026 * L, 0.026 * L, [sd * 0.3, 0, -1], { k: 0.018 });
      s.muscle([lx(hipY) - sd * 0.02, hipY - th * 0.14, -0.044 * L], [knee[0] - sd * 0.026 * L, kz + th * 0.04, -0.03 * L], 0.024 * L, 0.024 * L, [-sd * 0.3, 0, -1], { k: 0.018 });
      s.muscle([lx(hipY) - sd * 0.045 * L, hipY - th * 0.05, 0.0], [knee[0] - sd * 0.03, kz + th * 0.4, 0.004], 0.042 * L, 0.03 * L, [-sd, 0, 0], { k: 0.026 });
    });
    s.with({ bone: `shin.${n}` }, () => {
      // 髌骨、髌韧带、胫骨粗隆、腓肠肌两头、胫骨前肌、比目鱼肌、跟腱
      s.ellipsoid([knee[0], kneeY + 0.012 * L, 0.05 * L], [0.022 * L, 0.025 * L, 0.012 * L], null, { k: 0.012, wrinkle: 0.45 });
      s.cone([knee[0], kneeY - 0.012, 0.05 * L], [knee[0], kneeY - 0.05 * L, 0.041 * L], 0.009 * L, 0.0085 * L, { k: 0.013 });
      for (const q of [1, -1]) s.muscle([knee[0] + q * 0.018 * L, kneeY + 0.008, -0.034 * L], [knee[0] + q * 0.014 * L, kneeY - sk * (q * sd < 0 ? 0.47 : 0.42), -0.042 * L * (0.7 + 0.3 * c)], 0.022 * L, 0.023 * L * (0.45 + 0.55 * c), [q * 0.5, 0, -1], { k: 0.014 });
      s.muscle([knee[0] + sd * 0.024 * L, kneeY - sk * 0.08, 0.022 * L], [ankle[0] + sd * 0.004, kneeY - sk * 0.72, 0.022 * L], 0.018 * L, 0.014 * L, [sd * 0.7, 0, 1], { k: 0.014 });
      s.cone([ankle[0], sp.ankleH + sk * 0.2, -0.036 * L], [ankle[0], sp.ankleH - 0.018, -0.045 * L], 0.0085, 0.0105, { k: 0.016 });
      for (const q of [1, -1]) s.ellipsoid([ankle[0] + q * 0.007, sp.ankleH + 0.03, -0.031 * L], [0.007, 0.03, 0.013], null, { op: "sub", k: 0.013 });
    });
    s.with({ bone: `foot.${n}`, fur: sp.fur * 0.3 }, () => {
      // 踝骨
      s.ellipsoid([ankle[0] + sd * 0.0255 * legS, ankle[1] + 0.002, ankle[2] - 0.002], [0.01, 0.017, 0.013], null, { k: 0.012 });
      s.ellipsoid([ankle[0] - sd * 0.0245 * legS, ankle[1] + 0.011, ankle[2] + 0.005], [0.01, 0.016, 0.014], null, { k: 0.012 });
      // 伸肌腱
      for (let q = 0; q < 4; q++) s.cone([ankle[0] - sd * 0.006 + sd * q * 0.004, sp.ankleH * 0.86, 0.03], [ball[0] + sd * (-0.022 + q * 0.0135), 0.036, ball[2] + 0.004], 0.0036, 0.003, { k: 0.007 });
      s.ellipsoid([ankle[0], 0.036, -0.036], [0.029, 0.035, 0.04], null, { k: 0.025 });
      s.cone([ankle[0], sp.ankleH * 0.72, 0.0], [ball[0], 0.03, ball[2] - 0.01], 0.034, 0.03, { k: 0.03 });
      s.ellipsoid([ankle[0] - sd * 0.004, 0.022, (ball[2] - 0.036) * 0.55], [0.037, 0.022, fl * 0.33], null, { k: 0.03 });
      s.ellipsoid([ball[0], 0.022, ball[2]], [0.044, 0.021, 0.028], [0, sd * 0.12, 0], { k: 0.025 });
      if (sp.arch > 0) {
        s.ellipsoid([ankle[0] - sd * 0.034, -0.004, fl * 0.2 - 0.03], [0.02, 0.018 * sp.arch, fl * 0.2], null, { op: "sub", k: 0.02 });
      }
    });
    s.with({ bone: `toes.${n}`, fur: 0, color: sp.skin }, () => {
      const lens = [0.05, 0.037, 0.033, 0.029, 0.024];
      const rads = [0.0125, 0.0085, 0.0082, 0.0078, 0.0072];
      for (let t = 0; t < 5; t++) {
        const hallux = t === 0;
        let bz = ball[2] + 0.016 - t * 0.006;
        let bx = ball[0] + sd * (-0.027 + t * 0.0135);
        let dir: T3 = norm([sd * (t - 1.5) * 0.04, -0.12, 1]);
        let L = lens[t] * (fl / 0.26);
        if (hallux && sp.halluxAbduct > 0) {
          bz -= 0.03 * sp.halluxAbduct;
          bx -= sd * 0.006;
          dir = norm([-sd * 0.75 * sp.halluxAbduct, -0.1, 1]);
          L *= 1.25;
        }
        const r = rads[t] * (fl / 0.26 + 0.25) / 1.25 * (hallux && sp.halluxAbduct ? 1.15 : 1);
        const p0: T3 = [bx, r * 1.05, bz];
        const p1 = madd(p0, dir, L * 0.55);
        const p2 = madd(p1, norm(add(dir, [0, -0.35, 0])), L * 0.45);
        p2[1] = Math.max(p2[1], r * 0.85);
        s.cone(p0, p1, r, r * 0.92, { k: 0.008 });
        s.cone(p1, p2, r * 0.92, r * 0.86, { k: 0.006 });
        s.ellipsoid(madd(p2, [0, 1, 0], r * 0.55), [r * 0.72, r * 0.3, r * 0.8], null, { op: "paint", color: "#c9a18a", falloff: 0.003, paints: ["color", "gloss"], gloss: 0.8 });
      }
    });
    // 脚底无毛、颜色浅
    s.ellipsoid([ankle[0], 0.0, fl * 0.3 - 0.04], [0.06, 0.018, fl * 0.62], null, { op: "paint", color: sp.palm, fur: 0, falloff: 0.012, paints: ["color", "fur"] });
    geo.regions.feet.push({ a: [ankle[0], 0.03, -0.07], b: [ball[0] - sd * 0.01, 0.02, ball[2] + 0.06 * (fl / 0.26)], r: 0.058 * (fl / 0.26 + 0.2) });
  }

  // ---------------- 手臂与手 ----------------
  // 穿围裙时手臂略张开，避免手与皮裙在静止姿态下粘连
  const abd = sp.clothing ? 0.22 : 0.14;
  for (const sd of SIDES) {
    const n = sideName(sd);
    const sh: T3 = [sd * sp.shoulderHalf, shoulderY + sp.shrug * 0.4, -0.012];
    const el = add(sh, [sd * Math.sin(abd) * sp.upperArm, -Math.cos(abd) * sp.upperArm, -0.012]);
    const wr = add(el, [sd * Math.sin(abd * 0.5) * sp.forearm, -Math.cos(0.14) * sp.forearm, Math.sin(0.14) * sp.forearm]);
    s.addBone(`clavicle.${n}`, "chest", [sd * 0.02, shoulderY + 0.005, 0.03]);
    s.addBone(`upperarm.${n}`, `clavicle.${n}`, sh);
    s.addBone(`forearm.${n}`, `upperarm.${n}`, el);
    s.addBone(`hand.${n}`, `forearm.${n}`, wr);

    const dUp = norm(sub(el, sh)), dFore = norm(sub(wr, el));
    const A = armS;
    s.with({ bone: `clavicle.${n}` }, () => {
s.chain([[sd * 0.016, Yt(0.985), cd * 0.62 - 0.018], [sd * sp.shoulderHalf * 0.42, Yt(1.0) + sp.shrug * 0.3, cd * 0.52 - 0.016], [sd * sp.shoulderHalf * 0.86, shoulderY + 0.02 + sp.shrug * 0.6, -0.008]], [0.0095, 0.0085, 0.011], { k: bare ? 0.02 : 0.03 });
    });
    const at = (a: T3, d: T3, l: number, o: T3 = [0, 0, 0]): T3 => add(madd(a, d, l), o);
    const ua = sp.upperArm, fa = sp.forearm, UB = `upperarm.${n}`, FB = `forearm.${n}`;
    s.loft(
      [
        { c: at(sh, dUp, -0.008), w: 0.045 * A, t: 0.044 * A, b: 0.044 * A, bone: UB },
        { c: at(sh, dUp, ua * 0.24), w: 0.045 * A, t: 0.047 * A, b: 0.045 * A, bone: UB },
        { c: at(sh, dUp, ua * 0.52), w: 0.039 * A, t: 0.043 * A, b: 0.041 * A, bone: UB },
        { c: at(sh, dUp, ua * 0.8), w: 0.034 * A, t: 0.034 * A, b: 0.035 * A, bone: UB },
        { c: el, w: 0.039 * A, t: 0.031 * A, b: 0.033 * A, e: 2.3, bone: UB },
        { c: at(el, dFore, fa * 0.2), w: 0.041 * A, t: 0.039 * A, b: 0.035 * A, bone: FB },
        { c: at(el, dFore, fa * 0.45), w: 0.034 * A, t: 0.036 * A, b: 0.031 * A, bone: FB },
        { c: at(el, dFore, fa * 0.75), w: 0.0235 * A, t: 0.028 * A, b: 0.026 * A, bone: FB },
        { c: at(el, dFore, fa * 1.0), w: 0.0185 * A, t: 0.0265 * A, b: 0.0255 * A, e: 2.4, bone: FB },
      ],
      { up: [0, 0, 1], k: 0.024, caps: [0.7, 0.4] },
    );
    s.with({ bone: UB }, () => {
      // 三角肌三束
      s.muscle(at(sh, [0, 1, 0], 0.03, [sd * 0.004, 0, 0.004]), at(sh, dUp, ua * 0.5, [sd * 0.026 * A, 0, 0]), 0.044 * A, 0.038 * A * M, [sd, 0.1, 0], { k: 0.024 });
      s.muscle(at(sh, [0, 1, 0], 0.016, [-sd * 0.022, 0, 0.026]), at(sh, dUp, ua * 0.46, [sd * 0.018 * A, 0, 0.014]), 0.026 * A, 0.026 * A * M, [sd * 0.4, 0, 1], { k: 0.018 });
      s.muscle(at(sh, [0, 1, 0], 0.014, [-sd * 0.02, 0, -0.028]), at(sh, dUp, ua * 0.46, [sd * 0.018 * A, 0, -0.014]), 0.026 * A, 0.024 * A * M, [sd * 0.4, 0, -1], { k: 0.018 });
      // 肱二头肌、肱三头肌（长头 + 外侧头）、肱肌
      s.muscle(at(sh, dUp, ua * 0.28, [0, 0, 0.024 * A]), at(sh, dUp, ua * 0.93, [0, 0, 0.02 * A]), 0.026 * A, 0.0265 * A * M, [-sd * 0.15, 0, 1], { k: 0.014 });
      s.muscle(at(sh, dUp, ua * 0.2, [-sd * 0.01, 0, -0.026 * A]), at(sh, dUp, ua * 0.8, [-sd * 0.004, 0, -0.025 * A]), 0.022 * A, 0.024 * A * M, [-sd * 0.3, 0, -1], { k: 0.014 });
      s.muscle(at(sh, dUp, ua * 0.3, [sd * 0.018 * A, 0, -0.018 * A]), at(sh, dUp, ua * 0.76, [sd * 0.016 * A, 0, -0.018 * A]), 0.018 * A, 0.02 * A * M, [sd, 0, -0.6], { k: 0.014 });
    });
    s.with({ bone: FB }, () => {
      s.ellipsoid(at(el, dFore, 0.0, [0, 0, -0.033 * A]), [0.013, 0.016, 0.011], null, { k: 0.012, wrinkle: 0.6 });
      // 肱桡肌（拇指侧）、屈肌群（内侧）、伸肌群（外后侧）
      s.muscle(at(sh, dUp, ua * 0.86, [sd * 0.018 * A, 0, 0.018 * A]), at(el, dFore, fa * 0.55, [sd * 0.004, 0, 0.026 * A]), 0.02 * A, 0.019 * A * M, [sd * 0.6, 0, 1], { k: 0.015 });
      s.muscle(at(el, dFore, 0.0, [-sd * 0.02 * A, 0, 0.0]), at(el, dFore, fa * 0.62, [-sd * 0.012 * A, 0, 0.006]), 0.024 * A, 0.02 * A * M, [-sd, 0, 0.2], { k: 0.015 });
      s.muscle(at(el, dFore, 0.01, [sd * 0.02 * A, 0, -0.012 * A]), at(el, dFore, fa * 0.6, [sd * 0.01 * A, 0, -0.014 * A]), 0.02 * A, 0.018 * A * M, [sd, 0, -0.7], { k: 0.015 });
      s.sphere(at(el, dFore, fa * 0.965, [sd * 0.006, 0, -0.02 * A]), 0.0095 * A, { k: 0.009 });
    });

    // 手的局部坐标系：D 指向指尖，N 掌心法向（朝向身体），T 指向拇指一侧
    const D = norm(add(dFore, [0, 0, 0.05]));
    const T = norm(cross(D, [-1, 0, 0]).map((v) => -v) as T3);
    const Z = norm(cross(T, D));
    const N = mul(Z, -sd);
    const HB = basisQuat(T, D, Z);
    const pl = sp.hand * (1 / (1 + 0.8 * sp.fingerRatio)) * 1.02;
    geo.wrist.push(wr);
    geo.handD.push(D);
    geo.handN.push(N);
    geo.handT.push(T);
    geo.palmLen = pl;
    const hw = (sp.hand / 0.19) * 0.95 + 0.05;
    const grip = madd(madd(wr, D, pl * 0.95), N, 0.03);
    geo.grip.push(grip);

    s.with({ bone: `hand.${n}`, fur: sp.fur * 0.8 }, () => {
      s.ellipsoid(wr, [0.027 * hw, 0.022, 0.02 * hw], HB, { k: 0.02 });
      s.box(madd(wr, D, pl * 0.5), [0.036 * hw, pl * 0.5, 0.0115 * hw], HB, 0.011, { k: 0.018 });
      // 大鱼际 / 小鱼际
      s.ellipsoid(add(madd(wr, D, pl * 0.3), add(mul(T, 0.021 * hw), mul(N, 0.011))), [0.017 * hw, 0.03, 0.014 * hw], HB, { k: 0.016, fur: 0 });
      s.ellipsoid(add(madd(wr, D, pl * 0.45), add(mul(T, -0.027 * hw), mul(N, 0.008))), [0.012 * hw, 0.032, 0.011 * hw], HB, { k: 0.014, fur: 0 });
    });
    // 手掌颜色浅、无毛
    s.ellipsoid(add(madd(wr, D, pl * 0.55), mul(N, 0.014)), [0.05 * hw, pl * 0.75, 0.008], HB, { op: "paint", color: sp.palm, fur: 0, falloff: 0.008, paints: ["color", "fur"] });

    // 手指
    const tOff = [0.027, 0.0085, -0.0095, -0.026];
    const dOff = [-0.002, 0, -0.003, -0.01];
    const flen = [0.72, 0.8, 0.76, 0.6];
    const spread = [0.07, 0.015, -0.04, -0.1];
    const fr = [1, 1.03, 0.97, 0.86];
    const names = ["index", "middle", "ring", "pinky"];
    const curl = sp.fingerCurl;
    for (let f = 0; f < 4; f++) {
      const L = pl * sp.fingerRatio * flen[f];
      const segs = [L * 0.49, L * 0.29, L * 0.22];
      let d = norm(add(D, mul(T, spread[f])));
      const p0 = add(madd(wr, D, pl + dOff[f]), add(mul(T, tOff[f] * hw), mul(N, -0.002)));
      const pts: T3[] = [p0];
      const axisOf = (dd: T3) => norm(cross(dd, N));
      d = rotAxis(d, axisOf(d), curl * 0.35);
      for (let k = 0; k < 3; k++) {
        const p = madd(pts[k], d, segs[k]);
        pts.push(p);
        d = rotAxis(d, axisOf(d), curl * (0.6 + k * 0.25));
      }
      const r0 = 0.0092 * fr[f] * hw * sp.limbThick;
      const radii = [r0, r0 * 0.9, r0 * 0.82, r0 * 0.74];
      s.addBone(`${names[f]}1.${n}`, `hand.${n}`, pts[0]);
      s.addBone(`${names[f]}2.${n}`, `${names[f]}1.${n}`, pts[1]);
      s.addBone(`${names[f]}3.${n}`, `${names[f]}2.${n}`, pts[2]);
      for (let k = 0; k < 3; k++) {
        s.cone(pts[k], pts[k + 1], radii[k], radii[k + 1], { bone: `${names[f]}${k + 1}.${n}`, k: 0.006, fur: k === 0 ? sp.fur * 0.5 : 0, wk: 0.006 });
      }
      // 指甲
      const tipDir = norm(sub(pts[3], pts[2]));
      s.ellipsoid(madd(madd(pts[3], N, -radii[3] * 0.85), tipDir, -radii[3] * 0.55), [radii[3] * 0.85, radii[3] * 1.3, radii[3] * 0.35], basisQuat(norm(cross(tipDir, N)), tipDir, N), {
        op: "paint",
        color: mix(sp.palm, "#e8cfc0", 0.4),
        falloff: 0.0025,
        gloss: 0.9,
        paints: ["color", "gloss"],
      });
    }
    // 拇指
    {
      const tr = sp.thumbRatio;
      const cmc = add(madd(wr, D, 0.018), add(mul(T, 0.022 * hw), mul(N, 0.008)));
      let d = norm(add(add(mul(D, 0.62), mul(T, 0.62)), mul(N, 0.42)));
      const segs = [0.045 * tr * hw, 0.031 * tr * hw, 0.026 * tr * hw];
      const pts: T3[] = [cmc];
      for (let k = 0; k < 3; k++) {
        pts.push(madd(pts[k], d, segs[k]));
        d = norm(rotAxis(d, norm(cross(d, N)), curl * 0.35 + 0.08));
      }
      s.addBone(`thumb1.${n}`, `hand.${n}`, pts[0]);
      s.addBone(`thumb2.${n}`, `thumb1.${n}`, pts[1]);
      s.addBone(`thumb3.${n}`, `thumb2.${n}`, pts[2]);
      const r0 = 0.0122 * hw * sp.limbThick;
      const radii = [r0 * 1.15, r0, r0 * 0.9, r0 * 0.8];
      for (let k = 0; k < 3; k++) {
        s.cone(pts[k], pts[k + 1], radii[k], radii[k + 1], { bone: `thumb${k + 1}.${n}`, k: k === 0 ? 0.014 : 0.006, fur: 0, wk: 0.007 });
      }
      const tipDir = norm(sub(pts[3], pts[2]));
      const nailN = norm(cross(tipDir, T));
      s.ellipsoid(madd(pts[3], tipDir, -radii[3] * 0.5), [radii[3] * 0.9, radii[3] * 1.3, radii[3] * 0.35], basisQuat(norm(cross(tipDir, nailN)), tipDir, nailN), {
        op: "paint",
        color: mix(sp.palm, "#e8cfc0", 0.4),
        falloff: 0.0025,
        gloss: 0.9,
        paints: ["color", "gloss"],
      });
    }
    const tipGuess = madd(wr, D, pl * (1 + sp.fingerRatio * 0.8) + 0.01);
    geo.regions.hands.push({ a: madd(wr, D, 0.01), b: tipGuess, r: 0.05 * hw + 0.012, cut: madd(wr, D, 0.004), cutN: D });
  }

  // ---------------- 头 ----------------
  const p = sp.progn;
  const hk = (o?: PrimOpts): PrimOpts | undefined => {
    if (!o) return o;
    const r: PrimOpts = { ...o };
    if (o.k !== undefined) r.k = o.k * hs;
    if (o.falloff !== undefined) r.falloff = o.falloff * hs;
    return r;
  };
  const hE = (c: T3, r: T3, rot: T3 | THREE.Quaternion | null, o?: PrimOpts) => s.ellipsoid(H(...c), mul(r, hs), rot, hk(o));
  const hS = (c: T3, r: number, o?: PrimOpts) => s.sphere(H(...c), r * hs, hk(o));
  const hC = (a: T3, b: T3, ra: number, rb: number, o?: PrimOpts) => s.cone(H(...a), H(...b), ra * hs, rb * hs, hk(o));

  const eyeZ = 0.071 + p * 0.006, eyeY = 0.004;
  const faceSkin = sp.faceSkin;
  const mz = 0.102 + p * 0.036, my = -0.066 - p * 0.004;
  const cz = 0.095 + p * 0.026 - (1 - sp.chin) * 0.016, cy = -0.1 - p * 0.004;
  const br = sp.brow, zy = sp.zygo, mus = (a: T3, b: T3, w: number, t: number, o: T3, op?: PrimOpts) => s.muscle(H(...a), H(...b), w * hs, t * hs, o, hk(op));
  s.with({ bone: "head", wrinkle: 0.1, fur: sp.fur }, () => {
    const vc = sp.vaultC, vr = sp.vaultR;
    hE(vc, vr, null, { k: 0.02 });
    geo.headTop = O[1] + (vc[1] + vr[1]) * hs;
    // 额：智人圆润直立；眉脊发达者后倾
    hE([0, vc[1] + 0.012 - br * 0.012, 0.034 - br * 0.008], [vr[0] * 0.88, vr[1] * 0.62, 0.052], null, { k: 0.035 });
    hE([0, -0.028, -0.036], [0.058, 0.05, 0.062], null, { k: 0.04 });
    if (sp.occTorus > 0) hE([0, -0.008, vc[2] - vr[2] + 0.012], [0.055, 0.012 * sp.occTorus, 0.016], null, { k: 0.02 });
  });
  s.with({ bone: "head", fur: 0, color: faceSkin, wrinkle: 0.2 }, () => {
    // 面部中轴：自额至颏的放样，直接给出侧面轮廓线
    const z0 = 0.022;
    s.loft(
      ([
        [0.05, 0.062, 0.083 - br * 0.006],
        [0.022, 0.066, 0.089 + br * 0.004],
        [0.0, 0.066, 0.078 + p * 0.006],
        [-0.024, 0.063 + p * 0.002, 0.083 + p * 0.016],
        [-0.05, 0.054 + p * 0.005, 0.0905 + p * 0.03],
        [-0.074, 0.046 + p * 0.005, 0.0885 + p * 0.032],
        [cy + 0.004, 0.032 + p * 0.004, cz - 0.004],
      ] as const).map(([y, w, z]) => ({ c: H(0, y, z0), w: w * hs, t: (z - z0) * hs, b: 0.035 * hs, e: 2.35 })),
      { up: [0, 0, 1], k: 0.016 * hs, caps: [0.6, 0.5] },
    );
    for (const sd of SIDES) {
      // 眉弓：从鼻根向外上展开，外端折向颧突
      s.chain([H(sd * 0.01, eyeY + 0.02, eyeZ + 0.017 + br * 0.009), H(sd * 0.03, eyeY + 0.024 + br * 0.002, eyeZ + 0.014 + br * 0.011), H(sd * 0.05, eyeY + 0.016, eyeZ - 0.004 + br * 0.007), H(sd * 0.057, eyeY + 0.002, eyeZ - 0.016)], [0.0065 + br * 0.0045, 0.0062 + br * 0.0052, 0.006 + br * 0.004, 0.006].map((q) => q * hs), { k: (0.015 - br * 0.004) * hs });
      // 颧骨与颧弓
      hE([sd * 0.0525 * zy, -0.0165, 0.06 + p * 0.012], [0.019, 0.0135, 0.02], [0, sd * 0.55, sd * -0.25], { k: 0.018 });
      s.chain([H(sd * 0.058 * zy, -0.014, 0.046 + p * 0.008), H(sd * 0.069 * zy, -0.01, 0.018), H(sd * 0.0705, -0.008, 0.0)], [0.0085 * hs, 0.007 * hs, 0.008 * hs], { k: 0.014 * hs });
      // 面颊
      hE([sd * 0.04, -0.042, 0.06 + p * 0.014], [0.021, 0.026, 0.02], null, { k: 0.02 });
      // 咬肌
      mus([sd * 0.061 * zy, -0.018, 0.03], [sd * 0.053, -0.07, 0.014], 0.02, 0.0115, [sd, 0, 0.1], { bone: "jaw", k: 0.014 });
      // 颞肌
      hE([sd * (sp.vaultR[0] - 0.012), 0.02, 0.024], [0.014, 0.034, 0.036], null, { k: 0.022 });
    }
    // 眼窝、眼睑
    const er = 0.0118;
    for (const sd of SIDES) {
      const ex = 0.0318 * sd;
      geo.eyes.push(H(ex, eyeY, eyeZ));
      hE([ex + sd * 0.001, eyeY + 0.0035, eyeZ + 0.0155], [0.0165, 0.0115, 0.0105], [0, sd * 0.25, 0], { op: "sub", k: 0.011 });
      hE([sd * 0.0155, eyeY + 0.004, eyeZ + 0.017], [0.005, 0.009, 0.007], null, { op: "sub", k: 0.009 });
      hS([ex, eyeY, eyeZ], er + 0.0022, { k: 0.0055 });
      // 上睑褶
      hE([ex, eyeY + 0.0125, eyeZ + 0.0085], [0.0155, 0.0042, 0.0068], [0.3, 0, sd * -0.12], { k: 0.0055 });
      hE([ex, eyeY + 0.0088, eyeZ + 0.0125], [0.0125, 0.0009, 0.003], [0, 0, sd * -0.1], { op: "sub", k: 0.0022 });
      // 下睑与泪沟
      hE([ex, eyeY - 0.0128, eyeZ + 0.007], [0.0145, 0.0048, 0.0058], [-0.25, 0, sd * 0.08], { k: 0.007 });
      // 睑裂：外眦略高
      const open = sp.fur > 0.5 ? 0.0044 : 0.0047;
      hE([ex, eyeY - 0.0004, eyeZ + er * 0.95], [0.0126, open, 0.0085], [0, 0, sd * 0.09], { op: "sub", k: 0.0016 });
      hE([ex - sd * 0.0125, eyeY - 0.0012, eyeZ + er * 0.75], [0.0032, 0.0016, 0.004], null, { op: "sub", k: 0.0015 });
      // 睫毛线与眼睑暗影
      hE([ex, eyeY + 0.0002, eyeZ + er * 1.0], [0.0138, open + 0.0011, 0.009], [0, 0, sd * 0.09], { op: "paint", color: mix(faceSkin, "#0c0605", 0.72), falloff: 0.0016 });
    }
    // 鼻
    const np = sp.nose;
    if (np > 0.2) {
      const nt = 0.1055 + p * 0.03 + 0.0055 * np, ny = -0.034, nw = 1 + (1 - np) * 0.35 + p * 0.3;
      hC([0, eyeY + 0.013, eyeZ + 0.0165 + br * 0.006], [0, ny + 0.006, nt - 0.001], 0.0062, 0.0088, { k: 0.012 });
      hE([0, ny, nt], [0.0108, 0.0092, 0.0098], [0.25, 0, 0], { k: 0.008 });
      for (const sd of SIDES) {
        hE([sd * 0.0148 * nw, ny - 0.0045, nt - 0.0125], [0.0078 * nw, 0.0082, 0.0112], [0.12, sd * 0.45, 0], { k: 0.0055 });
        hE([sd * 0.0082 * nw, ny - 0.0105, nt - 0.006], [0.0045 * nw, 0.0045, 0.0068], [0.35, sd * 0.45, 0], { op: "sub", k: 0.0028, color: mix(faceSkin, "#120605", 0.75) });
      }
      hE([0, ny - 0.0105, nt - 0.005], [0.0036, 0.004, 0.008], [0.3, 0, 0], { k: 0.004 });
    } else {
      // 猿式的扁鼻：低平的鼻翼环绕前向鼻孔
      const fy = -0.03 - p * 0.003, fz = 0.0885 + p * 0.0245;
      hE([0, fy, fz], [0.02, 0.0135, 0.0095], [-0.3, 0, 0], { k: 0.012 });
      hC([0, eyeY + 0.008, eyeZ + 0.014 + br * 0.004], [0, fy + 0.012, fz], 0.006, 0.0085, { k: 0.014 });
      for (const sd of SIDES) {
        s.torus(H(sd * 0.0092, fy - 0.0015, fz + 0.0065), 0.0068 * hs, 0.003 * hs, [Math.PI / 2 - 0.45, 0, sd * 0.3], { k: 0.005 * hs });
        hE([sd * 0.0092, fy - 0.0025, fz + 0.0075], [0.0046, 0.006, 0.0075], [0.35, sd * 0.3, 0], { op: "sub", k: 0.0028, color: "#0c0706" });
      }
    }
    // 口鼻部：前突者上颌饱满，带竖向皱褶
    if (p > 0.2) {
      const q = THREE.MathUtils.smoothstep(p, 0.4, 0.9);
      hE([0, my + 0.012, mz - 0.02 - 0.004 * (1 - q)], [0.041 + p * 0.007, 0.023 + 0.008 * q, 0.021 + 0.006 * q], null, { k: 0.018 });
      if (q > 0) for (const sd of SIDES) hE([sd * 0.022, my + 0.01, mz - 0.008], [0.013, 0.02, 0.006 + 0.006 * q], null, { k: 0.014 });
    } else {
      // 人中
      hE([0, my + 0.0145, mz + 0.0035], [0.0028, 0.0065, 0.0032], null, { op: "sub", k: 0.0045 });
    }
    // 唇
    const Lp = sp.lips, mw = 0.0255 + (1 - Lp) * 0.012 + p * 0.004;
    const lipC = mix(faceSkin, "#5c2420", 0.42), lipD = mix(faceSkin, "#4a1c1a", 0.42);
    const lh = 0.45 + 0.55 * Lp;
    for (const sd of SIDES) {
      s.chain([H(sd * 0.004, my + 0.0058 * lh, mz + 0.0045), H(sd * 0.0125, my + 0.005 * lh, mz + 0.001), H(sd * mw, my - 0.0012 - p * 0.003, mz - 0.0145 - p * 0.004)], [0.0053 * lh * hs, 0.0047 * lh * hs, 0.0022 * hs], { k: 0.0045 * hs, color: lipC, gloss: 0.35 });
      s.chain([H(sd * 0.002, my - 0.0068 * lh, mz + 0.0022), H(sd * 0.0125, my - 0.006 * lh, mz - 0.0015), H(sd * mw * 0.95, my - 0.0022 - p * 0.003, mz - 0.0145 - p * 0.004)], [0.0064 * lh * hs, 0.0055 * lh * hs, 0.002 * hs], { k: 0.0045 * hs, color: lipD, bone: "jaw", gloss: 0.4 });
      hE([sd * (mw + 0.002), my - 0.0004, mz - 0.0145 - p * 0.004], [0.0035, 0.0025, 0.005], null, { op: "sub", k: 0.005 });
    }
    s.chain([H(-mw * 1.0, my - 0.0018 - p * 0.003, mz - 0.0115 - p * 0.004), H(-mw * 0.5, my + 0.0004, mz + 0.002), H(0, my - 0.0004, mz + 0.006), H(mw * 0.5, my + 0.0004, mz + 0.002), H(mw * 1.0, my - 0.0018 - p * 0.003, mz - 0.0115 - p * 0.004)], [0.0009, 0.0011, 0.0011, 0.0011, 0.0009].map((q) => q * hs), { op: "sub", k: 0.0022 * hs, color: "#1c0b0a" });
    // 颏唇沟
    if (sp.chin > 0.5) hE([0, my - 0.0185, mz + 0.0035], [0.015, 0.0038, 0.005], null, { op: "sub", k: 0.008, bone: "jaw" });
    // 下颌
    for (const sd of SIDES) {
      s.chain([H(sd * 0.0575, -0.026, -0.006), H(sd * 0.052, -0.067, 0.002), H(sd * 0.038, cy + 0.011, cz * 0.52), H(sd * 0.013, cy + 0.003, cz - 0.013)], [0.0105, 0.0125, 0.0125, 0.013].map((q) => q * hs), { bone: "jaw", k: 0.016 * hs });
    }
    hE([0, cy + 0.022, cz - 0.05], [0.042, 0.022 + p * 0.004, 0.044 + p * 0.01], null, { bone: "jaw", k: 0.02 });
    if (sp.chin > 0) {
      hE([0, cy + 0.0015, cz - 0.0085], [0.0165, 0.0115, 0.0115], null, { bone: "jaw", k: 0.011 });
      for (const sd of SIDES) hE([sd * 0.011, cy - 0.0005, cz - 0.0105], [0.0095, 0.009, 0.0095], null, { bone: "jaw", k: 0.009 });
    }
    // 耳：耳轮、对耳轮、耳甲、耳屏、耳垂
    for (const sd of SIDES) {
      const es = sp.earSize;
      const E = (y: number, z: number, out = 0): T3 => H(sd * (0.0735 + out + (z < 0 ? -z * 0.32 : 0)), -0.004 + y * es, -0.004 + z * es);
      s.with({ wrinkle: 0.05 }, () => {
        s.ellipsoid(E(0.0, -0.007, 0.001), mul([0.0042, 0.027 * es, 0.0165 * es], hs), [0.18, sd * -0.32, sd * 0.1], { k: 0.004 * hs });
        s.chain([E(0.008, 0.006, 0.004), E(0.022, 0.003, 0.006), E(0.029, -0.007, 0.006), E(0.024, -0.02, 0.006), E(0.008, -0.025, 0.006), E(-0.009, -0.02, 0.005), E(-0.02, -0.011, 0.004)], [0.0024, 0.0029, 0.0031, 0.003, 0.0027, 0.0025, 0.0032].map((q) => q * hs), { k: 0.0024 * hs });
        s.chain([E(0.017, -0.007, 0.0045), E(0.006, -0.0145, 0.005), E(-0.008, -0.012, 0.0045)], [0.0024 * hs, 0.0026 * hs, 0.0024 * hs], { k: 0.003 * hs });
        s.ellipsoid(E(-0.002, -0.0035, 0.006), mul([0.0062, 0.0098 * es, 0.0068 * es], hs), null, { op: "sub", k: 0.003 * hs, color: mix(faceSkin, "#1a0a08", 0.4) });
        s.ellipsoid(E(-0.004, 0.0065, 0.004), mul([0.004, 0.005, 0.0038], hs), null, { k: 0.003 * hs });
        s.ellipsoid(E(-0.024, -0.004, 0.0025), mul([0.0038, 0.0072, 0.0065], hs), null, { k: 0.004 * hs });
      });
    }
    // 眉毛
    if (bare || sp.fur < 0.8) for (const sd of SIDES) {
      s.ellipsoid(H(sd * 0.031, eyeY + 0.0225 + br * 0.003, eyeZ + 0.0165 + br * 0.012), mul([0.0205, 0.0034, 0.012], hs), [0, sd * 0.35, sd * -0.13], { op: "paint", color: mix(faceSkin, sp.hairColor, 0.6), fur: 0.2, falloff: 0.003 * hs, paints: ["color", "fur"] });
    }
  });

  // 头发 / 头部毛发
  if (sp.scalpHair > 0) {
    const vc = sp.vaultC, vr = sp.vaultR;
    hE([vc[0], vc[1] + 0.022 + br * 0.014, vc[2] - 0.018 + br * 0.002], [vr[0] * 1.1, vr[1] * (1.0 + br * 0.1), vr[2] * 1.03], [0.35, 0, 0], {
      op: "paint",
      color: sp.hairColor,
      fur: sp.scalpHair,
      falloff: 0.012,
      paints: ["color", "fur"],
    });
  }
  // 面部中央无毛（有毛的物种）
  if (sp.fur > 0.3) {
    hE([0, -0.03, 0.09 + p * 0.03], [0.05, 0.072, 0.05], null, { op: "paint", fur: 0, falloff: 0.014, paints: ["fur"] });
    // 额顶与鬓角重新长毛，面部只留中央裸露
    hE([0, 0.088, -0.012], [0.085, 0.05, 0.088], [0.12, 0, 0], { op: "paint", fur: sp.fur * 0.75, color: sp.skin, falloff: 0.014, paints: ["fur", "color"] });
    for (const sd of SIDES) hE([sd * 0.074, -0.035, 0.008], [0.016, 0.07, 0.034], null, { op: "paint", fur: sp.fur * 0.8, falloff: 0.014, paints: ["fur"] });
    s.ellipsoid([0, Yt(0.62), cd], [0.07, T * 0.26, 0.05], null, { op: "paint", fur: sp.fur * 0.45, falloff: 0.05, paints: ["fur"] });
    for (const sd of SIDES) hE([sd * 0.08, -0.004, -0.008], [0.012, 0.034, 0.024], null, { op: "paint", fur: 0, falloff: 0.005, paints: ["fur"] });
  }

  // 衣物（智人）：鞣制兽皮围裙，带褶皱、毛边与皮绳
  if (sp.clothing) {
    const hw = sp.iliacHalf + 0.018;
    s.with({ bone: "hips", color: "#8d6440", fur: 0, wrinkle: 0.55, k: 0.006 }, () => {
      s.loft(
        [
          { c: [0, Yt(0.2), -0.004], w: hw + 0.004, t: sp.bellyD / 2 + 0.018, b: 0.1 * tS },
          { c: [0, Yt(0.02), -0.006], w: hw + 0.026, t: 0.108, b: 0.142 },
          { c: [0, Yt(-0.18), -0.004], w: hw + 0.036, t: 0.122, b: 0.142 },
          { c: [0, Yt(-0.42), 0.0], w: hw + 0.044, t: 0.13, b: 0.138 },
        ],
        { up: [0, 0, 1], caps: [0.12, 0.1], noise: [0.006, 13] },
      );
      for (let q = 0; q < 26; q++) {
        const a = (q / 26) * Math.PI * 2 + Math.sin(q * 3.7) * 0.09, r = 0.007 + 0.004 * Math.sin(q * 5.1);
        const cx = Math.cos(a), sz = Math.sin(a);
        s.cone([cx * (hw + 0.038), Yt(-0.0 - 0.08 * Math.abs(Math.sin(q * 2.3))), sz * (sz > 0 ? 0.118 : 0.146)], [cx * (hw + 0.058), Yt(-0.46), sz * (sz > 0 ? 0.144 : 0.152)], r * 0.5, r * 1.5, { op: q % 2 ? "sub" : "add", k: 0.014 });
      }
      s.loft([{ c: [0, Yt(-0.3), 0], w: hw + 0.034, t: 0.118, b: 0.128 }, { c: [0, Yt(-0.47), 0], w: hw + 0.05, t: 0.14, b: 0.146 }], { up: [0, 0, 1], op: "sub", caps: [0.1, 0.02], k: 0.003 });
      s.ellipsoid([0, Yt(-0.415), 0], [0.3, 0.022, 0.3], null, { op: "paint", color: "#c8a878", fur: 0.55, falloff: 0.014, paints: ["color", "fur"] });
      for (const q of [0, 1]) s.loft([{ c: [0, Yt(0.165 - q * 0.03), -0.004], w: hw + 0.012, t: sp.bellyD / 2 + 0.026, b: 0.108 * tS }, { c: [0, Yt(0.18 - q * 0.03), -0.004], w: hw + 0.012, t: sp.bellyD / 2 + 0.026, b: 0.108 * tS }], { up: [0, 0, 1], caps: [0.04, 0.04], color: "#4a2f1c", k: 0.003, dense: 1 });
    });
    // 腿从裙摆下伸出：重新补上被挖空处的大腿
    for (const sd of SIDES) {
      const n = sideName(sd);
      const kx = sp.hipHalf - sp.valgus, xAt = (u: number) => sd * (sp.hipHalf + 0.012 + (kx - sp.hipHalf - 0.012) * u);
      s.loft([{ c: [xAt(0.2), hipY - sp.thigh * 0.2, 0], w: 0.083 * legS, t: 0.086 * legS, b: 0.08 * legS }, { c: [xAt(0.5), hipY - sp.thigh * 0.5, 0.006], w: 0.073 * legS, t: 0.08 * legS, b: 0.072 * legS }, { c: [xAt(0.72), hipY - sp.thigh * 0.72, 0.008], w: 0.06 * legS, t: 0.062 * legS, b: 0.058 * legS }], { up: [0, 0, 1], caps: [0.3, 0.6], bone: `thigh.${n}`, k: 0.012 });
      s.cone([xAt(0.3), hipY - sp.thigh * 0.3, 0.002], [xAt(0.75), hipY - sp.thigh * 0.75, 0.006], 0.084 * legS, 0.064 * legS, { op: "paint", color: sp.skin, fur: 0, falloff: 0.006, paints: ["color", "fur"] });
    }
  }
  // 赭石纹饰
  if (sp.ochre) {
    for (const sd of SIDES) {
      const sh: T3 = [sd * sp.shoulderHalf, shoulderY, -0.012];
      for (let i = 0; i < 3; i++) {
        s.torus(add(sh, [sd * 0.02, -0.08 - i * 0.022, 0]), 0.045, 0.004, [0, 0, sd * 0.13], { op: "paint", color: "#9e3a1c", falloff: 0.004, strength: 0.85 });
      }
      for (let i = 0; i < 2; i++) s.chain([H(sd * 0.026, -0.022 - i * 0.0095, 0.09), H(sd * 0.042, -0.02 - i * 0.0095, 0.082), H(sd * 0.062, -0.014 - i * 0.0095, 0.062)], [0.0026, 0.0028, 0.002], { op: "paint", color: "#a8401c", falloff: 0.0022, strength: 0.75 });
    }
  }

  // ---------------- 精细分区 ----------------
  const neckCut = headBone[1] - 0.045 * hs;
  geo.regions.neckCut = neckCut;
  return { sculpt: s, geo };
}

/** 精细区域 = 头 ∪ 双手 ∪ 双脚（交给网格化 worker 的纯数据） */
export function fineRegion(geo: HomGeo): RegionItem[] {
  const O = geo.O, hs = geo.hs;
  const items: RegionItem[] = [
    { a: [O[0], O[1] - 0.02 * hs, O[2] + 0.02 * hs], b: [O[0], O[1] + 0.06 * hs, O[2]], r: 0.16 * hs, planeP: [0, geo.regions.neckCut, 0], planeN: [0, 1, 0] },
  ];
  for (const h of geo.regions.hands) items.push({ a: h.a, b: h.b, r: h.r, planeP: h.cut, planeN: h.cutN });
  for (const f of geo.regions.feet) items.push({ a: f.a, b: f.b, r: f.r, planeP: [0, 0.075, 0], planeN: [0, -1, 0] });
  return items;
}
