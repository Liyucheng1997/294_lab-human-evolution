import * as THREE from "three";
import { Noise3 } from "../sculpt/noise";
import { rng } from "../util";
import { cineDefaults } from "../cine";
import { organicMaterial } from "../materials";
import { EnvScene, envDefaults, skyDome, terrain, motes, rockGeometry, rockMaterial, scatter, tick } from "./common";
import { Batch, leafMat, leafTexture, setFloraTime } from "./flora";
import { frondMesh, spongeMesh, coralMesh, trilobiteMesh, anomalocaris, nautiloid } from "../creatures/extras";

/**
 * 三片海：埃迪卡拉的海底花园、寒武纪澄江浅海、志留纪礁石。
 * 水下光束与焦散来自同一张“水面花纹”，所以光柱落到哪里，哪里的焦散就亮。
 */

const C = (c: string) => new THREE.Color(c);
const Y = new THREE.Vector3(0, 1, 0);

interface SeaLook {
  deep: string;
  mid: string;
  light: string;
  sun: string;
  density: number;
  shaft: number;
  sunDir: THREE.Vector3;
}

function seaBase(g: THREE.Group, L: SeaLook, update: (t: number, dt: number, cam: THREE.Camera) => void, extra: Partial<EnvScene> = {}): EnvScene {
  const dome = skyDome({ top: L.light, horizon: L.mid, bottom: L.deep, sunDir: L.sunDir, sunColor: L.sun, sunSize: 0.99999, sunGlow: 0.55, gain: 0.95 });
  g.add(dome);
  return envDefaults(g, {
    background: C(L.mid),
    hemiSky: C(L.light).lerp(C("#ffffff"), 0.5),
    hemiGround: C("#a89878"),
    hemiIntensity: 0.75,
    sunColor: C(L.sun),
    sunIntensity: 3.4,
    sunPosition: L.sunDir.clone().multiplyScalar(20),
    rimColor: C("#ffd8b0"),
    rimIntensity: 1.1,
    envIntensity: 0.75,
    exposure: 1.12,
    bloom: 0.32,
    vignette: 0.42,
    aberration: 0.0035,
    probeY: 2,
    cine: cineDefaults({
      fogColor: C(L.mid),
      fogSun: C(L.light),
      fogDensity: L.density,
      fogStart: 3,
      absorb: new THREE.Vector3(0.028, 0.008, 0.004),
      shaft: L.shaft,
      shaftColor: C(L.light),
      shaftDist: 26,
      gobo: 1,
      goboScale: 1.35,
      goboSurface: 1.5,
      phase: 0.45,
      dof: 0.011,
      dofRange: 0.3,
      contrast: 1.12,
      saturation: 1.12,
      shadowTint: new THREE.Color(0.93, 1.0, 1.08),
    }),
    update(t, dt, cam) {
      setFloraTime(t);
      dome.position.copy(cam.position);
      update(t, dt, cam);
    },
    ...extra,
  });
}

/** 海藻丛 */
function kelpBatch(hue: string, trans: string, sway = 0.55) {
  const geo = new THREE.PlaneGeometry(1, 1, 2, 14);
  geo.translate(0, 0.5, 0);
  const p = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    p.setZ(i, Math.sin(y * 9) * 0.05 * y + (Math.abs(p.getX(i)) * 0.1));
    p.setX(i, p.getX(i) + Math.sin(y * 4) * 0.12 * y);
  }
  geo.computeVertexNormals();
  return new Batch(geo, leafMat(leafTexture("kelp", hue, 2), { trans: 1.1, transColor: trans, sway, swayFreq: 0.9, roughness: 0.4 }));
}

export async function buildSeafloor(): Promise<EnvScene> {
  const g = new THREE.Group();
  const noise = new Noise3(5);
  const rand = rng(12);
  const height = (x: number, z: number) => {
    const r = Math.hypot(x, z);
    return noise.fbm(x * 0.07, 0, z * 0.07, 4) * 2.4 * THREE.MathUtils.smoothstep(r, 5, 22) + noise.fbm(x * 0.5, 3, z * 0.5, 2) * 0.05 + THREE.MathUtils.smoothstep(r, 26, 60) * 4;
  };
  const a = C("#5d6a35"), b = C("#8a7440"), c2 = C("#38502f");
  g.add(terrain({
    size: 160, res: 260, height, kind: "mat", detail: 1.25, detailFreq: 2.6, roughness: 0.62, alt: "#7d3f2a", altAmount: 0.4,
    color: (x, z) => {
      const n = noise.fbm(x * 0.16, 7, z * 0.16, 3) * 0.5 + 0.5;
      return a.clone().lerp(b, n).lerp(c2, THREE.MathUtils.clamp(noise.fbm(x * 0.4, 2, z * 0.4, 2) + 0.2, 0, 0.7));
    },
  }));
  await tick();
  // 埃迪卡拉“花园”：羽状的查恩海笔类，成丛直立在水流中
  const fronds = await frondMesh();
  const hues = ["#c98a6a", "#b56a72", "#a98a52", "#8a78a8", "#c9a06a"];
  const place = (n: number, r0: number, r1: number, s0: number, s1: number) => {
    for (let i = 0; i < n; i++) {
      const p = scatter(rand, r0, r1);
      if (!p) continue;
      const cl = 2 + Math.floor(rand() * 4);
      const tint = C(hues[Math.floor(rand() * hues.length)]).multiplyScalar(1.5);
      for (let k = 0; k < cl; k++) {
        const x = p[0] + (rand() - 0.5) * 2.4, z = p[1] + (rand() - 0.5) * 2.4;
        if (Math.hypot(x, z) < r0 * 0.9) continue;
        const s = s0 + rand() * (s1 - s0);
        const q = new THREE.Quaternion().setFromEuler(new THREE.Euler((rand() - 0.5) * 0.3, rand() * 6.28, 0.12 + (rand() - 0.5) * 0.3));
        fronds.add(new THREE.Vector3(x, height(x, z) - 0.05, z), q, s, tint);
      }
    }
  };
  place(16, 7.5, 13, 1.3, 2.6);
  place(38, 13, 34, 2.4, 5.2);
  g.add(fronds.build());
  await tick();
  // 小圆盘状生物（阿卡鲁阿）与石块
  const disc = new THREE.SphereGeometry(1, 40, 14, 0, 6.2832, 0, 1.35);
  const dp = disc.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < dp.count; i++) {
    const x = dp.getX(i), z = dp.getZ(i), r = Math.hypot(x, z), an = Math.atan2(z, x);
    dp.setY(i, dp.getY(i) * 0.32 + Math.cos(an * 5) * 0.05 * Math.sin(r * 3) + Math.sin(r * 26) * 0.012);
  }
  disc.computeVertexNormals();
  const discs = new Batch(disc, new THREE.MeshPhysicalMaterial({ color: "#d8a878", roughness: 0.55, clearcoat: 0.3 }));
  for (let i = 0; i < 46; i++) {
    const p = scatter(rand, 3.9, 17);
    if (p) discs.add(new THREE.Vector3(p[0], height(p[0], p[1]) - 0.02, p[1]), new THREE.Quaternion(), 0.12 + rand() * 0.34, C(hues[i % 5]).multiplyScalar(1.6));
  }
  g.add(discs.build());
  const stone = rockMaterial("#6a6a55", { moss: 0.8, mossColor: "#5a6a2c", detailFreq: 2 });
  for (let i = 0; i < 9; i++) {
    const p = scatter(rand, 12, 32);
    if (!p) continue;
    const r = 0.7 + rand() * 1.8;
    const m = new THREE.Mesh(rockGeometry(r, i + 3, 0.6), stone);
    m.position.set(p[0], height(p[0], p[1]), p[1]);
    m.castShadow = m.receiveShadow = true;
    g.add(m);
  }
  const snow = motes(500, new THREE.Vector3(26, 10, 26), new THREE.Vector3(0, 4.5, 0), "#c8f0d8", 0.045, 0.5, 5);
  g.add(snow.points);
  return seaBase(g, { deep: "#06211f", mid: "#1d6a66", light: "#9fe8cc", sun: "#fff0d0", density: 0.052, shaft: 0.75, sunDir: new THREE.Vector3(-0.5, 1, 0.3).normalize() }, (t) => snow.update(t, 0.25, 0.05), { sunIntensity: 3.8, probeY: 1.6 });
}

export async function buildCambrian(): Promise<EnvScene> {
  const g = new THREE.Group();
  const noise = new Noise3(9);
  const rand = rng(31);
  const height = (x: number, z: number) => {
    const r = Math.hypot(x, z);
    return noise.fbm(x * 0.06, 0, z * 0.06, 4) * 3 * THREE.MathUtils.smoothstep(r, 6, 26) + THREE.MathUtils.smoothstep(r, 28, 70) * 9;
  };
  const a = C("#a89a72"), b = C("#7f8a68");
  g.add(terrain({ size: 180, res: 250, height, kind: "sand", detail: 1.1, detailFreq: 1.5, roughness: 0.85, alt: "#5a6a4c", altAmount: 0.5, color: (x, z) => a.clone().lerp(b, noise.fbm(x * 0.12, 4, z * 0.12, 3) * 0.5 + 0.5) }));
  await tick();
  const sponges = await spongeMesh();
  const cols = ["#e08a4a", "#d8604a", "#e8c060", "#b87ad0", "#e09a8a"];
  for (let i = 0; i < 30; i++) {
    const p = scatter(rand, 6.5, 26);
    if (!p) continue;
    const n = 2 + Math.floor(rand() * 4), c = C(cols[Math.floor(rand() * 5)]).multiplyScalar(1.3);
    for (let k = 0; k < n; k++) {
      const x = p[0] + (rand() - 0.5) * 1.8, z = p[1] + (rand() - 0.5) * 1.8;
      sponges.add(new THREE.Vector3(x, height(x, z) - 0.1, z), new THREE.Quaternion().setFromEuler(new THREE.Euler((rand() - 0.5) * 0.35, rand() * 6, (rand() - 0.5) * 0.35)), 0.6 + rand() * 1.2, c);
    }
  }
  g.add(sponges.build());
  const kelp = kelpBatch("#7d8a2a", "#d8e060");
  const red = kelpBatch("#9a3a3a", "#ff8a60", 0.4);
  for (let i = 0; i < 46; i++) {
    const p = scatter(rand, 8.5, 34);
    if (!p) continue;
    const far = Math.hypot(...p) / 30;
    for (let k = 0; k < 11; k++) {
      const x = p[0] + (rand() - 0.5) * 1.6, z = p[1] + (rand() - 0.5) * 1.6;
      const H = (1.8 + rand() * 4.4) * (0.6 + far * 1.4);
      (i % 4 === 0 ? red : kelp).add(new THREE.Vector3(x, height(x, z) - 0.1, z), new THREE.Quaternion().setFromAxisAngle(Y, rand() * 6.28), new THREE.Vector3(0.35 + rand() * 0.45, i % 4 === 0 ? H * 0.5 : H, 0.8), new THREE.Color().setScalar(0.6 + rand() * 0.6));
    }
  }
  g.add(kelp.build(), red.build());
  await tick();
  const stone = rockMaterial("#7c7a66", { moss: 0.65, mossColor: "#6a7434", detailFreq: 1.8 });
  for (let i = 0; i < 13; i++) {
    const p = scatter(rand, 7.5, 34);
    if (!p) continue;
    const r = 0.7 + rand() * 2.6;
    const m = new THREE.Mesh(rockGeometry(r, i + 20, 0.62), stone);
    m.position.set(p[0], height(p[0], p[1]) - r * 0.1, p[1]);
    m.rotation.y = rand() * 6;
    m.castShadow = m.receiveShadow = true;
    g.add(m);
  }
  // 三叶虫在海底爬行
  const tri = await trilobiteMesh();
  const crawl: Array<{ o: THREE.Object3D; r: number; a: number; v: number; cx: number; cz: number }> = [];
  for (let i = 0; i < 7; i++) {
    const o = tri.clone();
    o.scale.setScalar(0.55 + rand() * 0.6);
    g.add(o);
    const an = rand() * 6.28, R = 2.6 + rand() * 6;
    crawl.push({ o, r: 0.8 + rand() * 2, a: rand() * 6, v: 0.05 + rand() * 0.09, cx: Math.cos(an) * R, cz: Math.sin(an) * R });
  }
  // 远处巡游的奇虾：那个时代的顶级掠食者
  const ano = await anomalocaris();
  g.add(ano.group);
  const snow = motes(600, new THREE.Vector3(26, 10, 26), new THREE.Vector3(0, 4.5, 0), "#d8f4ff", 0.045, 0.5, 5);
  g.add(snow.points);
  return seaBase(g, { deep: "#04203c", mid: "#146087", light: "#9fdcf2", sun: "#fff6e4", density: 0.038, shaft: 0.8, sunDir: new THREE.Vector3(-0.4, 1, 0.42).normalize() }, (t) => {
    snow.update(t, 0.25, 0.05);
    for (const c of crawl) {
      const a = c.a + t * c.v;
      const x = c.cx + Math.cos(a) * c.r, z = c.cz + Math.sin(a) * c.r;
      c.o.position.set(x, height(x, z) + 0.02, z);
      c.o.rotation.y = -a - Math.PI / 2;
    }
    const a = 2.6 + t * 0.055;
    ano.group.position.set(Math.cos(a) * 17, 4.3 + Math.sin(t * 0.3) * 0.7, Math.sin(a) * 15);
    ano.group.rotation.set(0, -a - Math.PI / 2, Math.sin(t * 0.4) * 0.12);
    ano.update(t);
  }, { probeY: 2 });
}

export async function buildSilurian(): Promise<EnvScene> {
  const g = new THREE.Group();
  const noise = new Noise3(14);
  const rand = rng(77);
  const height = (x: number, z: number) => {
    const r = Math.hypot(x, z);
    return noise.fbm(x * 0.07, 0, z * 0.07, 4) * 3.4 * THREE.MathUtils.smoothstep(r, 6, 24) + THREE.MathUtils.smoothstep(r, 24, 60) * 12;
  };
  const a = C("#b0a484"), b = C("#8d8a78");
  g.add(terrain({ size: 180, res: 240, height, kind: "sand", detail: 1, detailFreq: 1.9, roughness: 0.88, alt: "#6a5a50", altAmount: 0.45, color: (x, z) => a.clone().lerp(b, noise.fbm(x * 0.15, 4, z * 0.15, 3) * 0.5 + 0.5) }));
  await tick();
  const corals = await coralMesh();
  const cols = ["#c86a5a", "#d89a58", "#8a6aa0", "#5a8a80", "#c8b080", "#b05878"];
  for (let i = 0; i < 44; i++) {
    const p = scatter(rand, 6.8, 30);
    if (!p) continue;
    const n = 1 + Math.floor(rand() * 3), c = C(cols[Math.floor(rand() * cols.length)]).multiplyScalar(1.35);
    for (let k = 0; k < n; k++) {
      const x = p[0] + (rand() - 0.5) * 2.6, z = p[1] + (rand() - 0.5) * 2.6;
      corals[Math.floor(rand() * corals.length)].add(new THREE.Vector3(x, height(x, z) - 0.12, z), new THREE.Quaternion().setFromAxisAngle(Y, rand() * 6), (0.6 + rand() * 1.5) * (Math.hypot(x, z) > 14 ? 1.8 : 1), c);
    }
  }
  corals.forEach((c) => g.add(c.build()));
  await tick();
  // 海百合：细长的茎托着羽状腕
  const stalk = new Batch(new THREE.CylinderGeometry(0.035, 0.05, 1, 8, 6).translate(0, 0.5, 0), organicStatic("#d8b890"));
  const armGeo = new THREE.PlaneGeometry(1, 1, 2, 10);
  armGeo.translate(0, 0.5, 0);
  const ap = armGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < ap.count; i++) {
    const y = ap.getY(i);
    ap.setXYZ(i, ap.getX(i) * 0.3 * (1.1 - y * 0.6), Math.sin(y * 1.9) * 0.62, 0.42 * (1 - Math.cos(y * 2.1)) + Math.abs(ap.getX(i)) * 0.1);
  }
  armGeo.computeVertexNormals();
  const arms = new Batch(armGeo, leafMat(leafTexture("cycad", "#c86a52", 3), { trans: 0.9, transColor: "#ffb080", sway: 0.12, swayFreq: 1.1 }));
  for (let i = 0; i < 40; i++) {
    const p = scatter(rand, 7.5, 27);
    if (!p) continue;
    const H = 1.6 + rand() * 3.2, x = p[0], z = p[1], y = height(x, z);
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler((rand() - 0.5) * 0.3, 0, (rand() - 0.5) * 0.3));
    stalk.add(new THREE.Vector3(x, y - 0.05, z), q, new THREE.Vector3(1.2, H, 1.2), new THREE.Color("#ffe0c0"));
    const top = new THREE.Vector3(0, H, 0).applyQuaternion(q).add(new THREE.Vector3(x, y - 0.05, z));
    const tint = new THREE.Color().setHSL(0.02 + rand() * 0.1, 0.4, 0.75);
    for (let k = 0; k < 11; k++) arms.add(top, q.clone().multiply(new THREE.Quaternion().setFromAxisAngle(Y, (k / 11) * 6.283)), 0.75 + H * 0.16, tint);
  }
  g.add(stalk.build(), arms.build());
  const kelp = kelpBatch("#5c7a30", "#c8e060");
  for (let i = 0; i < 26; i++) {
    const p = scatter(rand, 10, 34);
    if (!p) continue;
    for (let k = 0; k < 9; k++) {
      const x = p[0] + (rand() - 0.5) * 1.6, z = p[1] + (rand() - 0.5) * 1.6;
      kelp.add(new THREE.Vector3(x, height(x, z) - 0.1, z), new THREE.Quaternion().setFromAxisAngle(Y, rand() * 6.28), new THREE.Vector3(0.4 + rand() * 0.4, 2.5 + rand() * 4.5, 0.8), new THREE.Color().setScalar(0.6 + rand() * 0.6));
    }
  }
  g.add(kelp.build());
  const stone = rockMaterial("#8a8272", { moss: 0.4, mossColor: "#6e4a48", detailFreq: 1.8 });
  for (let i = 0; i < 12; i++) {
    const p = scatter(rand, 8, 34);
    if (!p) continue;
    const r = 1 + rand() * 3;
    const m = new THREE.Mesh(rockGeometry(r, i + 60, 0.75), stone);
    m.position.set(p[0], height(p[0], p[1]) - r * 0.1, p[1]);
    m.castShadow = m.receiveShadow = true;
    g.add(m);
  }
  const nau = await nautiloid();
  g.add(nau.group);
  const nau2 = nau.group.clone();
  nau2.scale.setScalar(0.5);
  g.add(nau2);
  const snow = motes(600, new THREE.Vector3(26, 10, 26), new THREE.Vector3(0, 4.5, 0), "#c8ecff", 0.045, 0.5, 8);
  g.add(snow.points);
  return seaBase(g, { deep: "#031a38", mid: "#0e4f86", light: "#8ecdf5", sun: "#fff4e6", density: 0.036, shaft: 0.85, sunDir: new THREE.Vector3(-0.4, 1, 0.42).normalize() }, (t) => {
    snow.update(t, 0.25, 0.05);
    const a = 3.6 + t * 0.03;
    nau.group.position.set(Math.cos(a) * 13, 5.4 + Math.sin(t * 0.4) * 0.5, Math.sin(a) * 13);
    nau.group.rotation.set(0, -a - Math.PI / 2, 0.08 * Math.sin(t * 0.3));
    nau2.position.set(Math.cos(a + 1.1) * 19, 3.5, Math.sin(a + 1.1) * 19);
    nau2.rotation.y = -a - 1.1 - Math.PI / 2;
  });
}

function organicStatic(color: string) {
  void organicMaterial;
  return new THREE.MeshPhysicalMaterial({ color, roughness: 0.55, clearcoat: 0.2 });
}
