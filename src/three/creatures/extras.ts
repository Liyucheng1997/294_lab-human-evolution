import * as THREE from "three";
import { Sculpt, type Station } from "../sculpt/sdf";
import { meshAsync } from "../sculpt/meshPool";
import { geometryFrom, createRig, skinnedFrom, Poser } from "../sculpt/rig";
import { organicMaterial, type OrganicOptions } from "../materials";
import { rng } from "../util";
import { Batch } from "../env/flora";
import type { T3 } from "../sculpt/vec";

/** 配角与布景生物：海底花园、海绵、珊瑚、三叶虫、奇虾、角石、巨脉蜻蜓、远处的巨兽 */

const TAU = Math.PI * 2;

async function solid(key: string, s: Sculpt, voxel: number) {
  const g = geometryFrom(await meshAsync(key, s.prims, { voxel }));
  g.deleteAttribute("skinIndex");
  g.deleteAttribute("skinWeight");
  return g;
}

const sway = { value: 0 };
export const setExtrasTime = (t: number) => (sway.value = t);

/** 在水流中摆动 */
function withSway(mat: THREE.MeshPhysicalMaterial, amp: number) {
  const prev = mat.onBeforeCompile, key = mat.customProgramCacheKey();
  mat.customProgramCacheKey = () => key + "-sway" + amp;
  mat.onBeforeCompile = (sh, r) => {
    prev.call(mat, sh, r);
    sh.uniforms.uSwayT = sway;
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nuniform float uSwayT;").replace(
      "#include <skinning_vertex>",
      `#include <skinning_vertex>
#ifdef USE_INSTANCING
{ vec3 ip = instanceMatrix[3].xyz; float k = transformed.y * transformed.y * ${amp.toFixed(3)};
  transformed.x += sin(uSwayT * 0.8 + ip.x * 0.5 + ip.z * 0.3 + transformed.y) * k;
  transformed.z += cos(uSwayT * 0.6 + ip.z * 0.6 + transformed.y * 1.4) * k; }
#endif`,
    );
  };
  return mat;
}

/** 查恩海笔式的羽状体：中轴两侧交错排列的“被褥状”分枝，分枝上还有次级分枝 */
export async function frondMesh() {
  const s = new Sculpt({ k: 0.012, color: "#b58a70", gloss: 0.3 });
  s.sphere([0, 0.0, 0], 0.075, { k: 0.03 });
  s.loft([{ c: [0, 0, 0], w: 0.03, t: 0.03 }, { c: [0.0, 0.3, 0.02], w: 0.022, t: 0.022 }, { c: [0, 0.7, 0.05], w: 0.014, t: 0.014 }, { c: [0, 1.02, 0.1], w: 0.006, t: 0.006 }], { up: [0, 0, 1] });
  const n = 17;
  for (let i = 0; i < n; i++) {
    for (const sd of [1, -1]) {
      const t = (i + (sd > 0 ? 0.5 : 0)) / n;
      const y = 0.16 + t * 0.84, z = 0.02 + t * t * 0.08;
      const L = 0.27 * Math.pow(Math.sin(Math.PI * Math.min(1, t * 0.86 + 0.13)), 0.8);
      const a = 0.62 + t * 0.35;
      const m = 6;
      for (let k = 1; k <= m; k++) {
        const u = k / m, x = sd * Math.cos(a) * L * u, yy = y + Math.sin(a) * L * u * 0.9;
        const shade = 0.75 + 0.35 * u;
        s.ellipsoid([x, yy, z + 0.018 * Math.sin(u * 3)], [L / m * 0.8, 0.025 * (1.15 - u * 0.45), 0.02], [0, 0, sd * a], { k: 0.007, color: new THREE.Color("#c89a80").multiplyScalar(shade) });
      }
    }
  }
  const geo = await solid("ex:frond", s, 0.0085);
  const mat = withSway(organicMaterial({ roughness: 0.5, sheen: 0.4, sss: [0.5, 0.3, 0.2], mottle: 0.2, mottleFreq: 8, side: THREE.DoubleSide }), 0.12);
  return new Batch(geo, mat);
}

/** 瓶状海绵：网格状骨架外壁，顶端开口 */
export async function spongeMesh() {
  const s = new Sculpt({ k: 0.05, color: "#d8a070" });
  const st: Station[] = [
    { c: [0, 0, 0], w: 0.09, t: 0.09 }, { c: [0, 0.2, 0], w: 0.16, t: 0.16 }, { c: [0.02, 0.55, 0], w: 0.27, t: 0.26 }, { c: [0.03, 0.95, 0], w: 0.3, t: 0.3 }, { c: [0.05, 1.3, 0], w: 0.23, t: 0.23 }, { c: [0.06, 1.5, 0], w: 0.25, t: 0.25 },
  ];
  s.loft(st, { up: [0, 0, 1], caps: [0.5, 0.15], noise: [0.012, 9] });
  s.loft([{ c: [0.03, 0.4, 0], w: 0.12, t: 0.12 }, { c: [0.04, 1, 0], w: 0.21, t: 0.21 }, { c: [0.06, 1.7, 0], w: 0.21, t: 0.21 }], { up: [0, 0, 1], op: "sub", k: 0.02, color: "#5a2a1a" });
  const rand = rng(6);
  for (let r = 0; r < 11; r++)
    for (let i = 0; i < 13; i++) {
      const a = ((i + (r % 2) * 0.5) / 13) * TAU, y = 0.24 + r * 0.115;
      const w = 0.17 + 0.13 * Math.sin(Math.min(1, y / 1.1) * 1.7);
      s.sphere([0.03 + Math.cos(a) * w * 1.02, y, Math.sin(a) * w * 1.02], 0.028 + rand() * 0.012, { op: "sub", k: 0.012, color: "#6a3020" });
    }
  return new Batch(await solid("ex:sponge", s, 0.014), organicMaterial({ roughness: 0.75, sss: [0.4, 0.2, 0.1], mottle: 0.2, mottleFreq: 5, pores: 1, poreFreq: 60 }));
}

/** 志留纪珊瑚：蜂巢珊瑚（六边形杯孔的圆丘）、四射珊瑚（带隔壁的角杯丛）、枝状珊瑚 */
export async function coralMesh() {
  const mat = () => organicMaterial({ roughness: 0.6, sss: [0.35, 0.2, 0.15], mottle: 0.2, mottleFreq: 4, pores: 0.8, poreFreq: 80 });
  const a = new Sculpt({ k: 0.05, color: "#c8a088" });
  a.ellipsoid([0, 0.1, 0], [0.75, 0.62, 0.7], null, { noise: [0.06, 1.6] });
  a.ellipsoid([0.42, 0.02, 0.3], [0.42, 0.42, 0.4], null, { k: 0.12, noise: [0.04, 2] });
  const N = 190;
  for (let i = 0; i < N; i++) {
    const y = 1 - i / N, r = Math.sqrt(Math.max(0, 1 - y * y)), th = i * 2.39996;
    a.sphere([Math.cos(th) * r * 0.77, 0.1 + y * 0.64, Math.sin(th) * r * 0.72], 0.036, { op: "sub", k: 0.02, color: "#6a4038" });
  }
  const b = new Sculpt({ k: 0.03, color: "#d8b090" });
  const rand = rng(5);
  for (let i = 0; i < 13; i++) {
    const an = rand() * TAU, R = Math.sqrt(rand()) * 0.42, h = 0.45 + rand() * 0.55;
    const x = Math.cos(an) * R, z = Math.sin(an) * R, tx = x * 1.7, tz = z * 1.7;
    b.loft([{ c: [x * 0.6, 0, z * 0.6], w: 0.05, t: 0.05 }, { c: [x, h * 0.5, z], w: 0.09, t: 0.09 }, { c: [tx, h, tz], w: 0.14, t: 0.14 }], { up: [0, 0, 1], caps: [0.5, 0.1], noise: [0.006, 22] });
    b.sphere([tx * 1.06, h + 0.06, tz * 1.06], 0.115, { op: "sub", k: 0.02, color: "#5a2a30" });
    for (let k = 0; k < 9; k++) {
      const q = (k / 9) * TAU;
      b.cone([tx, h - 0.03, tz], [tx + Math.cos(q) * 0.115, h + 0.0, tz + Math.sin(q) * 0.115], 0.008, 0.01, { k: 0.01, color: "#ffd8b0" });
    }
  }
  const c = new Sculpt({ k: 0.05, color: "#d09a88" });
  const br = (p: T3, d: T3, L: number, r: number, n: number) => {
    const e: T3 = [p[0] + d[0] * L, p[1] + d[1] * L, p[2] + d[2] * L];
    c.cone(p, e, r, r * 0.8, { noise: [0.008, 14] });
    if (n === 0) return void c.sphere(e, r * 0.95, { color: "#ffe0c8" });
    for (let k = 0; k < 2 + (rand() < 0.4 ? 1 : 0); k++) {
      const nd = new THREE.Vector3(d[0] + (rand() - 0.5) * 1.3, d[1] + 0.25, d[2] + (rand() - 0.5) * 1.3).normalize();
      br(e, [nd.x, nd.y, nd.z], L * 0.8, r * 0.78, n - 1);
    }
  };
  for (let i = 0; i < 4; i++) br([(rand() - 0.5) * 0.3, 0, (rand() - 0.5) * 0.3], [(rand() - 0.5) * 0.7, 0.8, (rand() - 0.5) * 0.7], 0.34, 0.085, 3);
  const [ga, gb, gc] = await Promise.all([solid("ex:coralA", a, 0.018), solid("ex:coralB", b, 0.014), solid("ex:coralC", c, 0.017)]);
  return [new Batch(ga, mat()), new Batch(gb, mat()), new Batch(gc, mat())];
}

/** 三叶虫：头甲、复眼、十余节胸节、尾甲与颊刺 */
export async function trilobiteMesh() {
  const s = new Sculpt({ k: 0.03, color: "#5a4634", gloss: 0.5, scales: 0.2 });
  s.ellipsoid([0.42, 0.02, 0], [0.26, 0.13, 0.36], null);
  s.ellipsoid([0.45, 0.1, 0], [0.19, 0.1, 0.13], null, { color: "#6e563e" });
  for (const sd of [1, -1]) {
    s.ellipsoid([0.42, 0.13, sd * 0.17], [0.07, 0.045, 0.028], [0, sd * 0.5, 0], { k: 0.012, color: "#201810", gloss: 1 });
    s.chain([[0.36, 0.0, sd * 0.34], [0.12, -0.01, sd * 0.4], [-0.16, -0.02, sd * 0.4]], [0.035, 0.022, 0.005], { k: 0.02 });
    s.chain([[0.64, 0.0, sd * 0.08], [0.82, 0.05, sd * 0.2], [1.02, 0.03, sd * 0.36], [1.18, -0.01, sd * 0.58]], [0.012, 0.009, 0.007, 0.003], { k: 0.01 });
  }
  for (let i = 0; i < 13; i++) {
    const t = i / 12, x = 0.2 - i * 0.066, w = 0.33 * (1 - t * 0.55);
    s.ellipsoid([x, 0.075 - t * 0.02, 0], [0.04, 0.075, 0.1 * (1 - t * 0.45)], [0, 0, 0.35], { k: 0.012, color: "#6e563e" });
    for (const sd of [1, -1]) s.chain([[x, 0.05, sd * 0.07], [x - 0.015, 0.045, sd * w * 0.65], [x - 0.07, -0.015, sd * w], [x - 0.12, -0.03, sd * w * 1.06]], [0.036, 0.034, 0.022, 0.006], { k: 0.01 });
  }
  s.ellipsoid([-0.68, 0.0, 0], [0.11, 0.05, 0.14], null, { k: 0.03 });
  const m = new THREE.Mesh(await solid("ex:trilobite", s, 0.011), organicMaterial({ roughness: 0.35, clearcoat: 0.6, scaleFreq: 40, bump: 0.5, mottle: 0.3, mottleFreq: 5, irid: 0.25 }));
  m.castShadow = m.receiveShadow = true;
  return m;
}

/** 奇虾：两侧波动的叶状鳍、带刺的前附肢、柄眼、放射状口器、尾扇 */
export async function anomalocaris() {
  const s = new Sculpt({ k: 0.08, color: "#a8563a", gloss: 0.4 });
  const pts: T3[] = [[1.5, 0, 0], [0.9, 0.02, 0], [0.3, 0.02, 0], [-0.3, 0.0, 0], [-0.9, 0, 0], [-1.5, 0.02, 0], [-2, 0.04, 0]];
  pts.forEach((p, i) => s.addBone(`b${i}`, i ? `b${i - 1}` : "root", p));
  s.loft([
    { c: [1.95, 0.02, 0], w: 0.2, t: 0.16, b: 0.12, bone: "b0" }, { c: [1.5, 0.04, 0], w: 0.42, t: 0.26, b: 0.2, bone: "b0" }, { c: [0.8, 0.04, 0], w: 0.5, t: 0.24, b: 0.2, bone: "b1" },
    { c: [0.1, 0.02, 0], w: 0.45, t: 0.21, b: 0.17, bone: "b2" }, { c: [-0.7, 0, 0], w: 0.33, t: 0.16, b: 0.13, bone: "b4" }, { c: [-1.5, 0.02, 0], w: 0.18, t: 0.1, b: 0.08, bone: "b5" }, { c: [-2.05, 0.04, 0], w: 0.06, t: 0.05, bone: "b6" },
  ]);
  for (let i = 0; i < 12; i++) s.box([1.1 - i * 0.24, 0.2, 0], [0.008, 0.2, 0.5], [0, 0, 0.35], 0, { op: "sub", k: 0.02, bone: `b${Math.min(6, 1 + Math.floor(i / 2.4))}` });
  for (const sd of [1, -1]) {
    s.chain([[1.62, 0.18, sd * 0.3], [1.66, 0.3, sd * 0.52]], [0.05, 0.05], { bone: "b0", k: 0.03 });
    s.sphere([1.67, 0.34, sd * 0.6], 0.14, { bone: "b0", k: 0.02, color: "#160c14", gloss: 1 });
    for (let i = 0; i < 13; i++) {
      const t = i / 12, x = 1.1 - i * 0.235, L = 0.72 * Math.sin(Math.PI * (0.22 + t * 0.7)) + 0.08, b = `b${Math.min(6, 1 + Math.floor(i / 2.4))}`;
      s.addBone(`f${i}.${sd}`, b, [x, -0.02, sd * 0.36 * (1 - t * 0.6)]);
      const base = 0.36 * (1 - t * 0.6);
      s.ellipsoid([x - 0.08, -0.03, sd * (base + L * 0.42)], [0.17, 0.022, L * 0.62], [0, sd * 0.32, 0], { bone: `f${i}.${sd}`, k: 0.03, color: i % 2 ? "#c8764a" : "#8a3a30" });
    }
    // 前附肢：分节、内侧成排的刺
    const arm: T3[] = [[1.9, -0.06, sd * 0.14], [2.25, -0.08, sd * 0.24], [2.6, -0.2, sd * 0.26], [2.85, -0.42, sd * 0.22], [2.92, -0.68, sd * 0.16], [2.82, -0.88, sd * 0.1]];
    s.addBone(`arm.${sd}`, "b0", arm[0]);
    s.chain(arm, [0.11, 0.105, 0.09, 0.07, 0.05, 0.02], { bone: `arm.${sd}`, k: 0.03, color: "#d08050" });
    const cv = new THREE.CatmullRomCurve3(arm.map((p) => new THREE.Vector3(...p)));
    for (let i = 1; i < 13; i++) {
      const p = cv.getPoint(i / 13.5), tg = cv.getTangent(i / 13.5), n = new THREE.Vector3(-tg.y, tg.x, 0).normalize().multiplyScalar(-1);
      s.torus([p.x, p.y, p.z], 0.1 * (1 - i / 15), 0.012, new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), tg), { op: "sub", k: 0.012, bone: `arm.${sd}` });
      s.cone([p.x, p.y, p.z], [p.x + n.x * 0.27, p.y + n.y * 0.27, p.z - sd * 0.05], 0.022, 0.003, { bone: `arm.${sd}`, k: 0.012, color: "#5a2018" });
    }
    for (let i = 0; i < 3; i++) s.ellipsoid([-1.95 - i * 0.12, 0.14 + i * 0.05, sd * (0.14 + i * 0.05)], [0.3, 0.02, 0.1], [sd * 0.7, 0, -0.55], { bone: "b6", k: 0.02, color: "#c8764a" });
  }
  s.torus([1.62, -0.17, 0], 0.13, 0.05, null, { bone: "b0", color: "#3a1a14", k: 0.02 });
  s.ellipsoid([0, 0.4, 0], [2.4, 0.22, 0.4], null, { op: "paint", color: "#5c2430", falloff: 0.14, strength: 0.75 });
  const rig = createRig(s);
  const geo = geometryFrom(await meshAsync("ex:anomalo", s.prims, { voxel: 0.022 }));
  skinnedFrom(rig, geo, organicMaterial({ roughness: 0.35, clearcoat: 0.6, sss: [0.5, 0.25, 0.15], mottle: 0.25, mottleFreq: 3, scaleFreq: 30, irid: 0.2 }));
  const P = new Poser(rig);
  const group = new THREE.Group();
  group.add(rig.root);
  rig.root.scale.setScalar(1.5);
  return {
    group,
    update(t: number) {
      for (let i = 0; i < 13; i++) for (const sd of [1, -1]) P.rot(`f${i}.${sd}`, -sd * Math.sin(t * 3.4 - i * 0.62) * 0.55, 0, 0);
      for (let i = 1; i < 7; i++) P.rot(`b${i}`, 0, Math.sin(t * 1.1 - i * 0.6) * 0.05, Math.sin(t * 1.4 - i * 0.5) * 0.04);
      for (const sd of [1, -1]) P.rot(`arm.${sd}`, 0, sd * (0.06 + Math.sin(t * 0.8) * 0.08), Math.sin(t * 0.9) * 0.14);
      P.apply();
    },
  };
}

/** 直壳角石：长锥形的壳、环纹、触手与大眼 */
export async function nautiloid() {
  const s = new Sculpt({ k: 0.04, color: "#d8c4a0", gloss: 0.6 });
  s.cone([0.4, 0, 0], [-3.6, 0.12, 0], 0.42, 0.03, { k: 0 });
  for (let i = 0; i < 24; i++) {
    const x = 0.3 - i * 0.15;
    s.torus([x, 0.003 * i, 0], 0.42 - (0.39 * (0.4 - x)) / 4, 0.02, [0, 0, Math.PI / 2], { op: "paint", color: i % 2 ? "#8a4a30" : "#b87848", falloff: 0.035, strength: 0.85 });
  }
  s.ellipsoid([0.55, 0, 0], [0.36, 0.33, 0.36], null, { color: "#c87a5a", k: 0.05 });
  for (const sd of [1, -1]) s.sphere([0.68, 0.1, sd * 0.29], 0.1, { color: "#0c0a10", gloss: 1, k: 0.02 });
  const rand = rng(9);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU, r = 0.17, L = 0.9 + rand() * 0.6;
    s.chain([[0.75, Math.sin(a) * r, Math.cos(a) * r], [1.05, Math.sin(a) * r * 1.9 - 0.02, Math.cos(a) * r * 1.9], [0.8 + L * 0.7, Math.sin(a) * r * 2.2 - 0.12, Math.cos(a) * r * 2.4], [0.75 + L, Math.sin(a) * r * 1.6 - 0.28, Math.cos(a) * r * 2]], [0.07, 0.055, 0.035, 0.012], { color: i % 2 ? "#d88a68" : "#b86048", k: 0.03 });
  }
  const m = new THREE.Mesh(await solid("ex:nautiloid", s, 0.022), organicMaterial({ roughness: 0.3, clearcoat: 0.8, sss: [0.3, 0.15, 0.1], mottle: 0.15, mottleFreq: 4, irid: 0.3 }));
  m.castShadow = true;
  const group = new THREE.Group();
  m.scale.setScalar(1.35);
  group.add(m);
  return { group };
}

/** 巨脉蜻蜓：翼展约 70 厘米的石炭纪飞行者 */
export function meganeura() {
  const g = new THREE.Group();
  const c = document.createElement("canvas");
  c.width = 1024;
  c.height = 256;
  const x = c.getContext("2d")!;
  const rand = rng(3);
  x.fillStyle = "rgba(200,220,190,0.22)";
  const outline = () => {
    x.beginPath();
    x.moveTo(0, 120);
    x.bezierCurveTo(200, 40, 700, 30, 1010, 90);
    x.bezierCurveTo(1024, 130, 900, 215, 640, 222);
    x.bezierCurveTo(300, 225, 100, 180, 0, 140);
    x.closePath();
  };
  outline();
  x.fill();
  x.save();
  outline();
  x.clip();
  x.strokeStyle = "rgba(60,45,20,0.95)";
  for (let i = 0; i < 9; i++) {
    x.lineWidth = i < 2 ? 6 : 3;
    x.beginPath();
    x.moveTo(0, 125 + i);
    x.bezierCurveTo(260, 55 + i * 20, 680, 40 + i * 24, 1024, 78 + i * 26);
    x.stroke();
  }
  x.lineWidth = 1.4;
  for (let i = 0; i < 420; i++) {
    const px = rand() * 1024, py = 30 + rand() * 195;
    x.beginPath();
    x.moveTo(px, py);
    x.lineTo(px + (rand() - 0.5) * 10, py + 18);
    x.stroke();
  }
  x.restore();
  x.strokeStyle = "rgba(60,45,20,1)";
  x.lineWidth = 5;
  outline();
  x.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const wm = new THREE.MeshPhysicalMaterial({ map: tex, transparent: true, side: THREE.DoubleSide, roughness: 0.2, iridescence: 1, iridescenceIOR: 1.5, depthWrite: false, clearcoat: 1 });
  const bm = new THREE.MeshPhysicalMaterial({ color: "#3a2c14", roughness: 0.35, clearcoat: 0.8 });
  const wings: THREE.Object3D[] = [];
  for (const [bx, L, w] of [[0.12, 1.55, 0.42], [-0.12, 1.4, 0.52]] as const)
    for (const sd of [1, -1]) {
      const geo = new THREE.PlaneGeometry(L, w, 8, 2);
      geo.translate(L / 2, 0, 0);
      geo.rotateX(-Math.PI / 2);
      const piv = new THREE.Group();
      const wm2 = new THREE.Mesh(geo, wm);
      wm2.rotation.y = sd > 0 ? -Math.PI / 2 - (bx > 0 ? -0.12 : 0.14) : Math.PI / 2 + (bx > 0 ? -0.12 : 0.14);
      piv.add(wm2);
      piv.position.set(bx, 0.07, sd * 0.05);
      piv.userData.sd = sd;
      piv.userData.ph = bx > 0 ? 0 : 1.2;
      g.add(piv);
      wings.push(piv);
    }
  const add = (geo: THREE.BufferGeometry, p: T3, s: T3) => {
    const m = new THREE.Mesh(geo, bm);
    m.position.set(...p);
    m.scale.set(...s);
    m.castShadow = true;
    g.add(m);
    return m;
  };
  const sp = new THREE.SphereGeometry(1, 20, 14);
  add(sp, [0, 0, 0], [0.24, 0.13, 0.12]);
  add(sp, [0.3, 0.01, 0], [0.1, 0.09, 0.12]);
  for (const sd of [1, -1]) add(sp, [0.33, 0.05, sd * 0.07], [0.07, 0.07, 0.06]).material = new THREE.MeshPhysicalMaterial({ color: "#26361a", roughness: 0.1, clearcoat: 1, iridescence: 1 });
  for (let i = 0; i < 9; i++) add(sp, [-0.28 - i * 0.14, -0.005 * i, 0], [0.09, 0.05 - i * 0.002, 0.05 - i * 0.002]);
  return {
    group: g,
    flap(t: number) {
      for (const w of wings) w.rotation.x = -(w.userData.sd as number) * (0.12 + Math.sin(t * 62 + (w.userData.ph as number)) * 0.42);
    },
  };
}

/** 远景巨兽：三叠纪末的板龙类、上新世的恐象类。只在远处出现，轮廓优先 */
async function beast(key: string, s: Sculpt, voxel: number, look: OrganicOptions) {
  const rig = createRig(s);
  const geo = geometryFrom(await meshAsync(key, s.prims, { voxel }));
  const mesh = skinnedFrom(rig, geo, organicMaterial(look));
  mesh.castShadow = false;
  return { rig, poser: new Poser(rig), group: new THREE.Group().add(rig.root) };
}

/** 蜥脚型类恐龙（单位：米，身长约 9 米） */
export async function sauropodomorph() {
  const s = new Sculpt({ k: 0.18, color: "#4a4438", scales: 0.6, wrinkle: 0.6 });
  const neck: T3[] = [[1.3, 2.4, 0], [1.9, 2.9, 0], [2.4, 3.5, 0], [2.8, 4.05, 0], [3.25, 4.35, 0]];
  s.addBone("hip", "root", [-0.6, 2.2, 0]);
  s.addBone("chest", "hip", [0.8, 2.25, 0]);
  neck.forEach((p, i) => s.addBone(`n${i}`, i ? `n${i - 1}` : "chest", p));
  const tail: T3[] = [[-1.3, 2.2, 0], [-2.2, 2.0, 0], [-3.2, 1.75, 0], [-4.2, 1.6, 0], [-5.2, 1.6, 0]];
  tail.forEach((p, i) => s.addBone(`t${i}`, i ? `t${i - 1}` : "hip", p));
  s.loft([
    { c: [-5.4, 1.62, 0], w: 0.03, t: 0.04, bone: "t4" }, { c: [-4.2, 1.62, 0], w: 0.09, t: 0.11, bone: "t3" }, { c: [-3, 1.8, 0], w: 0.18, t: 0.22, bone: "t2" }, { c: [-1.9, 2.05, 0], w: 0.3, t: 0.36, bone: "t0" },
    { c: [-0.9, 2.2, 0], w: 0.48, t: 0.52, b: 0.55, bone: "hip" }, { c: [0, 2.18, 0], w: 0.66, t: 0.6, b: 0.8, bone: "hip" }, { c: [0.8, 2.25, 0], w: 0.55, t: 0.52, b: 0.62, bone: "chest" }, { c: [1.4, 2.5, 0], w: 0.32, t: 0.32, b: 0.36, bone: "n0" },
    { c: [1.95, 3, 0], w: 0.2, t: 0.2, bone: "n1" }, { c: [2.4, 3.5, 0], w: 0.16, t: 0.17, bone: "n2" }, { c: [2.85, 4.05, 0], w: 0.13, t: 0.14, bone: "n3" }, { c: [3.15, 4.3, 0], w: 0.12, t: 0.13, bone: "n4" },
  ]);
  s.loft([{ c: [3.1, 4.33, 0], w: 0.13, t: 0.15, bone: "n4" }, { c: [3.4, 4.3, 0], w: 0.12, t: 0.13, bone: "n4" }, { c: [3.72, 4.2, 0], w: 0.07, t: 0.08, bone: "n4" }], { k: 0.06 });
  for (const sd of [1, -1]) {
    const L = sd > 0 ? "L" : "R";
    s.addBone(`hu.${L}`, "hip", [-0.6, 2.0, sd * 0.45]);
    s.addBone(`hl.${L}`, `hu.${L}`, [-0.35, 1.15, sd * 0.48]);
    s.cone([-0.6, 2.05, sd * 0.42], [-0.35, 1.15, sd * 0.48], 0.42, 0.22, { bone: `hu.${L}` });
    s.chain([[-0.35, 1.15, sd * 0.48], [-0.65, 0.35, sd * 0.48], [-0.35, 0.1, sd * 0.48]], [0.2, 0.13, 0.12], { bone: `hl.${L}`, k: 0.1 });
    s.addBone(`fu.${L}`, "chest", [0.95, 1.95, sd * 0.4]);
    s.addBone(`fl.${L}`, `fu.${L}`, [0.75, 1.15, sd * 0.45]);
    s.cone([0.95, 2, sd * 0.36], [0.75, 1.15, sd * 0.45], 0.28, 0.15, { bone: `fu.${L}` });
    s.chain([[0.75, 1.15, sd * 0.45], [0.95, 0.35, sd * 0.45], [1.05, 0.1, sd * 0.45]], [0.14, 0.1, 0.11], { bone: `fl.${L}`, k: 0.1 });
  }
  const b = await beast("ex:sauro", s, 0.05, { roughness: 0.8, scaleFreq: 9, mottle: 0.25, mottleFreq: 1 });
  return {
    group: b.group,
    walk(ph: number) {
      const P = b.poser;
      for (const [L, o] of [["L", 0], ["R", 0.5]] as const) {
        const a = Math.sin((ph + o) * TAU), c = Math.max(0, Math.cos((ph + o) * TAU));
        P.rot(`hu.${L}`, 0, 0, a * 0.32).rot(`hl.${L}`, 0, 0, -c * 0.5);
        const a2 = Math.sin((ph + o + 0.3) * TAU), c2 = Math.max(0, Math.cos((ph + o + 0.3) * TAU));
        P.rot(`fu.${L}`, 0, 0, a2 * 0.3).rot(`fl.${L}`, 0, 0, c2 * 0.4);
      }
      for (let i = 0; i < 5; i++) {
        P.rot(`t${i}`, 0, Math.sin(ph * TAU - i * 0.6) * 0.08, 0);
        P.rot(`n${i}`, 0, 0, Math.sin(ph * TAU * 2 - i * 0.4) * 0.015);
      }
      P.apply();
    },
  };
}

/** 长鼻类（上新世非洲的象类近亲），单位：米，肩高约 3.4 米 */
export async function elephant() {
  const s = new Sculpt({ k: 0.16, color: "#6b6158", wrinkle: 1 });
  s.addBone("body", "root", [0, 2.2, 0]);
  s.addBone("head", "body", [1.5, 2.7, 0]);
  const tr: T3[] = [[2.15, 2.3, 0], [2.4, 1.7, 0], [2.45, 1.1, 0], [2.5, 0.6, 0]];
  tr.forEach((p, i) => s.addBone(`tr${i}`, i ? `tr${i - 1}` : "head", p));
  s.loft([
    { c: [-1.75, 2.2, 0], w: 0.4, t: 0.5, b: 0.7, bone: "body" }, { c: [-1.1, 2.3, 0], w: 0.85, t: 0.85, b: 0.95, bone: "body" }, { c: [-0.2, 2.25, 0], w: 0.98, t: 0.85, b: 1.05, bone: "body" },
    { c: [0.75, 2.4, 0], w: 0.82, t: 0.9, b: 1.0, bone: "body" }, { c: [1.35, 2.6, 0], w: 0.5, t: 0.6, b: 0.62, bone: "head" },
  ], { k: 0.2 });
  s.ellipsoid([1.8, 2.85, 0], [0.55, 0.62, 0.5], null, { bone: "head", k: 0.25 });
  s.loft([{ c: [2.05, 2.7, 0], w: 0.3, t: 0.34, bone: "head" }, { c: [2.3, 2.2, 0], w: 0.21, t: 0.22, bone: "tr0" }, { c: [2.42, 1.6, 0], w: 0.16, t: 0.16, bone: "tr1" }, { c: [2.47, 1.0, 0], w: 0.12, t: 0.12, bone: "tr2" }, { c: [2.6, 0.5, 0], w: 0.09, t: 0.09, bone: "tr3" }], { up: [1, 0, 0], k: 0.12 });
  for (const sd of [1, -1]) {
    const L = sd > 0 ? "L" : "R";
    s.addBone(`ear.${L}`, "head", [1.55, 2.95, sd * 0.42]);
    s.ellipsoid([1.25, 2.6, sd * 0.72], [0.52, 0.72, 0.045], [sd * 0.12, sd * 0.55, 0.1], { bone: `ear.${L}`, k: 0.06, color: "#5e544c" });
    s.chain([[2.05, 2.15, sd * 0.25], [2.5, 1.85, sd * 0.32], [3.0, 1.95, sd * 0.3], [3.35, 2.25, sd * 0.24]], [0.085, 0.08, 0.055, 0.012], { bone: "head", k: 0.04, color: "#e8dcc0", gloss: 0.8, wrinkle: 0 });
    s.sphere([2.12, 2.85, sd * 0.42], 0.05, { bone: "head", k: 0.02, color: "#120a06", gloss: 1 });
    for (const [n, x] of [["f", 0.85], ["h", -1.1]] as const) {
      s.addBone(`${n}u.${L}`, "body", [x, 2.0, sd * 0.5]);
      s.addBone(`${n}l.${L}`, `${n}u.${L}`, [x, 1.05, sd * 0.52]);
      s.cone([x, 2, sd * 0.45], [x, 1.05, sd * 0.52], 0.42, 0.26, { bone: `${n}u.${L}` });
      s.cone([x, 1.05, sd * 0.52], [x, 0.16, sd * 0.52], 0.25, 0.23, { bone: `${n}l.${L}`, k: 0.1 });
      s.cone([x, 0.16, sd * 0.52], [x + 0.03, 0.06, sd * 0.52], 0.26, 0.27, { bone: `${n}l.${L}`, k: 0.05 });
    }
  }
  s.chain([[-1.8, 2.5, 0], [-2.05, 1.9, 0], [-2.05, 1.1, 0]], [0.09, 0.05, 0.03], { bone: "body", k: 0.08 });
  const b = await beast("ex:elephant", s, 0.045, { roughness: 0.9, wrinkleFreq: 6, bump: 1, mottle: 0.25, mottleFreq: 1 });
  return {
    group: b.group,
    walk(ph: number, t: number) {
      const P = b.poser;
      for (const [n, L, o] of [["f", "L", 0], ["h", "L", 0.75], ["f", "R", 0.5], ["h", "R", 0.25]] as const) {
        const a = Math.sin((ph + o) * TAU), c = Math.max(0, Math.cos((ph + o) * TAU));
        P.rot(`${n}u.${L}`, 0, 0, a * 0.3).rot(`${n}l.${L}`, 0, 0, n === "f" ? c * 0.35 : -c * 0.35);
      }
      for (let i = 0; i < 4; i++) P.rot(`tr${i}`, Math.sin(t * 0.8 - i * 0.5) * 0.08, 0, Math.sin(t * 0.6 - i * 0.6) * 0.12);
      P.rot("ear.L", 0, Math.sin(t * 1.3) * 0.2, 0).rot("ear.R", 0, -Math.sin(t * 1.3) * 0.2, 0);
      P.rot("head", 0, 0, Math.sin(ph * TAU * 2) * 0.03);
      P.apply();
    },
  };
}
