import * as THREE from "three";
import { Noise3 } from "../sculpt/noise";
import { rng } from "../util";
import { cineDefaults, GOBO_GLSL } from "../cine";
import { GLSL_NOISE, NOISE_TEX } from "../materials";
import { EnvScene, SkyOptions, envDefaults, skyDome, terrain, grass, motes, rockGeometry, rockMaterial, scatter, tick, barkMaterial, softSprite } from "./common";
import { Batch, frondGeometry, leafMat, leafTexture, rosette, setFloraTime, treeInto, trunkGeometry, trunkMaterial, trunkTop } from "./flora";
import { elephant, meganeura, sauropodomorph } from "../creatures/extras";

const C = (c: string) => new THREE.Color(c);
const Y = new THREE.Vector3(0, 1, 0);
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const Q = () => new THREE.Quaternion();

/** 水面：解析波浪法线、菲涅尔反射（取自环境贴图）、按水深变色、岸边白沫 */
function water(o: { size: number; y: number; depthAt: (x: number, z: number) => number; deep: string; shallow: string; clarity: number; wave?: number; res?: number }) {
  const res = o.res ?? 160;
  const geo = new THREE.PlaneGeometry(2, 2, res, res);
  geo.rotateX(-Math.PI / 2);
  const p = geo.attributes.position as THREE.BufferAttribute;
  const dep = new Float32Array(p.count);
  const S = o.size / 2;
  for (let i = 0; i < p.count; i++) {
    const w = (u: number) => Math.sign(u) * S * (0.12 * Math.abs(u) + 0.88 * Math.abs(u) ** 3.2);
    const x = w(p.getX(i)), z = w(p.getZ(i));
    p.setXYZ(i, x, 0, z);
    dep[i] = o.y - o.depthAt(x, z);
  }
  geo.setAttribute("aDepth", new THREE.BufferAttribute(dep, 1));
  const mat = new THREE.MeshPhysicalMaterial({ color: "#ffffff", roughness: 0.06, transparent: true, ior: 1.33, specularIntensity: 1 });
  const u = { uTime: { value: 0 }, uDeep: { value: C(o.deep) }, uShallow: { value: C(o.shallow) }, uClar: { value: o.clarity }, uWave: { value: o.wave ?? 1 }, uRip: { value: new THREE.Vector4(0, 0, 0, 0) } };
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u, { uNoiseTex: NOISE_TEX });
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nattribute float aDepth; varying float vDep; varying vec3 vW;").replace("#include <project_vertex>", "#include <project_vertex>\nvDep = aDepth; vW = (modelMatrix * vec4(transformed, 1.0)).xyz;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>\n${GLSL_NOISE}
varying float vDep; varying vec3 vW; uniform float uTime, uClar, uWave; uniform vec3 uDeep, uShallow; uniform vec4 uRip;
float wv(vec2 p){
  float h = 0.0;
  h += vnoise(vec3(p * 0.9 + vec2(uTime * 0.18, uTime * 0.07), uTime * 0.16)) * 0.55;
  h += vnoise(vec3(p * 2.3 - vec2(uTime * 0.13, uTime * 0.2), uTime * 0.25 + 4.0)) * 0.28;
  h += vnoise(vec3(p * 5.7 + vec2(uTime * 0.3, -uTime * 0.2), uTime * 0.4)) * 0.11;
  float r = length(p - uRip.xy);
  h += sin(r * 7.0 - uTime * 4.0) * exp(-r * 0.75) * uRip.z;
  return h * uWave;
}`)
      .replace("#include <color_fragment>", `#include <color_fragment>
float dd = max(vDep, 0.0);
float ab = 1.0 - exp(-dd * uClar);
diffuseColor.rgb = mix(uShallow, uDeep, ab);
float foam = smoothstep(0.10, 0.0, dd + (vnoise(vec3(vW.xz * 5.0, uTime * 0.4)) - 0.5) * 0.1) * step(0.0, vDep);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.75, 0.72, 0.62), foam * 0.35);
diffuseColor.a = clamp(ab * 0.97 + foam * 0.3, 0.0, 1.0) * smoothstep(-0.01, 0.03, vDep);`)
      .replace("#include <normal_fragment_maps>", `{
  float e = 0.03 + length(fwidth(vW.xz)) * 0.6;
  float h0 = wv(vW.xz);
  vec2 gr = vec2(wv(vW.xz + vec2(e, 0.0)) - h0, wv(vW.xz + vec2(0.0, e)) - h0) / e;
  float dist = length(cameraPosition - vW);
  gr *= 0.16 / (1.0 + dist * 0.035);
  normal = normalize((viewMatrix * vec4(normalize(vec3(-gr.x, 1.0, -gr.y)), 0.0)).xyz);
}`)
      .replace("#include <opaque_fragment>", `{
  float fr = pow(1.0 - abs(dot(normalize(normal), normalize(vViewPosition))), 4.0);
  diffuseColor.a = max(diffuseColor.a, (0.06 + fr) * smoothstep(-0.01, 0.05, vDep));
}
#include <opaque_fragment>`);
  };
  const m = new THREE.Mesh(geo, mat);
  m.position.y = o.y;
  m.receiveShadow = true;
  m.frustumCulled = false;
  m.renderOrder = 2;
  return { mesh: m, u };
}

/** 贴地漂移的薄雾 */
function mist(n: number, r0: number, r1: number, y: number, size: number, color: string, opacity: number, seed = 1) {
  const g = new THREE.Group();
  const rand = rng(seed);
  const list: Array<{ s: THREE.Sprite; a: number; r: number; v: number; y: number }> = [];
  for (let i = 0; i < n; i++) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: softSprite(), color, transparent: true, opacity: opacity * (0.5 + rand()), depthWrite: false, rotation: rand() * 6 }));
    s.scale.set(size * (0.8 + rand() * 1.4), size * (0.25 + rand() * 0.3), 1);
    list.push({ s, a: rand() * 6.28, r: r0 + rand() * (r1 - r0), v: 0.004 + rand() * 0.008, y: y * (0.4 + rand()) });
    g.add(s);
  }
  return {
    group: g,
    update(t: number) {
      for (const m of list) m.s.position.set(Math.cos(m.a + t * m.v) * m.r, m.y, Math.sin(m.a + t * m.v) * m.r);
    },
  };
}

function rocks(g: THREE.Group, mat: THREE.Material, n: number, rand: () => number, r0: number, r1: number, s0: number, s1: number, height: (x: number, z: number) => number, seed: number, avoid?: (x: number, z: number) => boolean) {
  const geos = Array.from({ length: 5 }, (_, i) => rockGeometry(1, seed + i * 3, 0.72));
  const bs = geos.map((x) => new Batch(x, mat));
  for (let i = 0; i < n; i++) {
    const p = scatter(rand, r0, r1, avoid);
    if (!p) continue;
    const s = s0 + rand() ** 2.2 * (s1 - s0);
    bs[i % 5].add(V(p[0], height(p[0], p[1]) - s * 0.12, p[1]), Q().setFromEuler(new THREE.Euler((rand() - 0.5) * 0.3, rand() * 6, (rand() - 0.5) * 0.3)), V(s * (0.8 + rand() * 0.5), s, s * (0.8 + rand() * 0.5)), new THREE.Color().setScalar(0.8 + rand() * 0.4));
  }
  bs.forEach((b) => g.add(b.build()));
}

// ===========================================================================
// 泥盆纪河口的清晨

export async function buildShore(): Promise<EnvScene> {
  const g = new THREE.Group();
  const noise = new Noise3(71);
  const rand = rng(19);
  const sunDir = V(-0.88, 0.36, 0.14).normalize();
  const sky: SkyOptions = { top: "#4f7fb0", horizon: "#f3cf9e", bottom: "#8a7a5a", sunDir, sunColor: "#ffdca0", sunGlow: 0.75, clouds: 0.75, cloudColor: "#fff0dc", cloudShade: "#a89aa4" };
  const dome = skyDome(sky);
  g.add(dome);
  // 浅水湾：主角趴在泥滩边缘，一侧是开阔水面
  const height = (x: number, z: number) => {
    const bank = THREE.MathUtils.smoothstep(z * 0.55 - x * 0.35 + noise.fbm(x * 0.09, 0, z * 0.09, 3) * 5, -7, 9);
    const r = Math.hypot(x, z);
    const pool = Math.exp(-((x - 1.2) ** 2 / 22 + (z - 0.4) ** 2 / 9)) * 0.1;
    let h = -0.95 + bank * 1.35 + noise.fbm(x * 0.3, 4, z * 0.3, 3) * 0.12 - pool;
    h += THREE.MathUtils.smoothstep(r, 26, 70) * (2 + noise.fbm(x * 0.03, 8, z * 0.03, 3) * 5) * THREE.MathUtils.smoothstep(z * 0.6 - x * 0.4, -12, 26);
    h += THREE.MathUtils.smoothstep(r, 90, 210) * (6 + noise.fbm(x * 0.015, 9, z * 0.015, 3) * 16);
    // 主角身下保持平整
    return THREE.MathUtils.lerp(h, 0.02 + noise.fbm(x * 0.5, 4, z * 0.5, 2) * 0.05, Math.exp(-(x * x / 16 + z * z / 3.2)));
  };
  const WY = 0.13;
  const mud = C("#6a5238"), wet = C("#43352a"), algae = C("#5a6230"), sand = C("#9a7f58");
  g.add(terrain({
    size: 520, res: 300, height, kind: "mud", detail: 1, detailFreq: 1.3, roughness: 0.75, wet: 0.85, alt: "#55602c", altAmount: 0.35,
    color: (x, z, h) => mud.clone().lerp(sand, THREE.MathUtils.smoothstep(h, 0.35, 1.4)).lerp(wet, 1 - THREE.MathUtils.smoothstep(h, WY - 0.1, WY + 0.25)).lerp(algae, THREE.MathUtils.clamp(noise.fbm(x * 0.14, 6, z * 0.14, 3) * 1.4, 0, 0.6)),
  }));
  const w = water({ size: 500, y: WY, depthAt: height, deep: "#1e3a34", shallow: "#7a7048", clarity: 1.7, wave: 0.8 });
  g.add(w.mesh);
  await tick();
  // 古羊齿树：最早的“真正的树”，针叶树般的树干配蕨类般的叶
  const bark = trunkMaterial("#5d4a38", { freq: 6 });
  const fr = new Batch(frondGeometry(0.75, 0.42, 9), leafMat(leafTexture("fern", "#5a7a30", 4), { trans: 1.2, transColor: "#d8e868", sway: 0.05, swayFreq: 0.8 }));
  const archaeopteris = (x: number, z: number, H: number, seed: number) => {
    const y = height(x, z) - 0.3;
    const tr = new THREE.Mesh(trunkGeometry(H, H * 0.032, H * 0.006, { bend: 0.03, seed, flare: 0.8 }), bark);
    tr.position.set(x, y, z);
    tr.castShadow = tr.receiveShadow = true;
    g.add(tr);
    const top = trunkTop(H, 0.03, seed);
    const N = 86;
    for (let i = 0; i < N; i++) {
      const t = 0.32 + (i / N) * 0.68;
      const L = H * 0.3 * (1.12 - t) * (0.8 + rand() * 0.5) + H * 0.05;
      const a = i * 2.39996 + rand() * 0.4;
      const q = Q().setFromAxisAngle(Y, a).multiply(Q().setFromEuler(new THREE.Euler(1.05 + rand() * 0.35 - t * 0.5, 0, 0)));
      const v = 0.7 + rand() * 0.55;
      const bx = V(top.x * Math.sin(t * 2.2) / Math.sin(2.2), H * t, top.z * Math.sin(t * 2.2) / Math.sin(2.2)).add(V(x, y, z));
      fr.add(bx, q, V(L * 1.15, L, L), new THREE.Color(v, v, v * 0.9));
    }
  };
  const spots: Array<[number, number, number]> = [[-9, 24, 21], [-22, 17, 26], [9, 30, 24], [24, 25, 19], [-34, 30, 30], [38, 38, 28], [-30, -34, 24], [-52, 6, 28], [58, 20, 26], [14, 52, 32], [-12, 58, 30], [-46, -52, 30], [70, 52, 34], [-74, 40, 36]];
  spots.forEach(([x, z, h], i) => archaeopteris(x, z, h, 5 + i));
  for (let i = 0; i < 26; i++) {
    const a = rand() * 6.28, r = 80 + rand() * 90, x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (height(x, z) > 0.3) archaeopteris(x, z, 24 + rand() * 18, 60 + i);
  }
  await tick();
  // 灌木状早期蕨类与倒木
  for (let i = 0; i < 90; i++) {
    const p = scatter(rand, 9, 46);
    if (!p) continue;
    const h = height(p[0], p[1]);
    if (h < 0.2) continue;
    rosette(fr, V(p[0], h - 0.05, p[1]), 7 + Math.floor(rand() * 5), 0.9 + rand() * 1.7, rand, { tilt: [0.1, 0.75] });
  }
  g.add(fr.build());
  // 芦苇状石松：岸边的细茎
  const reed = grass({
    count: 9000,
    area: (r) => {
      const p = scatter(r, 6.5, 44);
      if (!p) return null;
      const h = height(p[0], p[1]);
      return h > -0.35 && h < 0.5 && noise.fbm(p[0] * 0.16, 2, p[1] * 0.16, 2) > 0.05 ? p : null;
    },
    height: [0.5, 1.9], width: 0.045, colorBase: "#38451a", colorTip: "#a8b048", heightAt: height, wind: 0.35, bend: 0.08, seed: 4,
  });
  g.add(reed.mesh);
  const log = new THREE.Mesh(trunkGeometry(11, 0.5, 0.22, { bend: 0.05, seed: 3, flare: 0.7 }), trunkMaterial("#4a3a2c", { freq: 4, moss: 0.8 }));
  log.position.set(-8.5, 0.35, 3.8);
  log.rotation.set(0, 0.65, Math.PI / 2 - 0.05);
  log.castShadow = log.receiveShadow = true;
  g.add(log);
  rocks(g, rockMaterial("#7a6a56", { moss: 0.5, detailFreq: 2 }), 46, rand, 4.8, 34, 0.12, 1.5, height, 31, (x, z) => Math.abs(z) < 2.4 && Math.abs(x) < 5.5);
  const fog = mist(22, 18, 60, 1.6, 26, "#ffe2b8", 0.1, 4);
  g.add(fog.group);
  const flies = motes(240, V(22, 4, 22), V(0, 2, 0), "#fff0c0", 0.035, 0.8, 7);
  g.add(flies.points);
  return envDefaults(g, {
    background: C("#e8c79a"),
    hemiSky: C("#d8e4f8"), hemiGround: C("#a08a68"), hemiIntensity: 0.9,
    sunColor: C("#ffd296"), sunIntensity: 4.6, sunPosition: sunDir.clone().multiplyScalar(20),
    rimColor: C("#a8c8ff"), rimIntensity: 1.4,
    exposure: 0.95, bloom: 0.26, vignette: 0.36, envIntensity: 0.95, probeY: 1.4,
    cine: cineDefaults({ fogColor: C("#d9b993"), fogSun: C("#ffdfa8"), fogDensity: 0.0075, fogFalloff: 0.035, fogStart: 8, shaft: 0.5, shaftColor: C("#ffdca0"), shaftDist: 60, shaftFalloff: 0.12, gobo: 2, goboScale: 0.14, goboSurface: 0.0, phase: 0.72, dof: 0.009, dofRange: 0.32, contrast: 1.1, saturation: 1.1, shadowTint: new THREE.Color(0.95, 0.98, 1.07), highTint: new THREE.Color(1.03, 1, 0.95) }),
    update(t) {
      setFloraTime(t);
      w.u.uTime.value = t;
      w.u.uRip.value.set(2.2, 0.6, 0.05, 0);
      (dome.material as THREE.ShaderMaterial).uniforms.uTime.value = t;
      reed.uniforms.uTime.value = t;
      fog.update(t);
      flies.update(t, 0.6, 0);
    },
  });
}

// ===========================================================================
// 石炭纪煤沼森林：主角只有 20 厘米，鳞木对它来说如同通天巨塔

export async function buildSwamp(): Promise<EnvScene> {
  const g = new THREE.Group();
  const noise = new Noise3(33);
  const rand = rng(40);
  const sunDir = V(-0.62, 0.95, -0.5).normalize();
  const dome = skyDome({ top: "#b0c8b8", horizon: "#ccd4b4", bottom: "#2a3014", sunDir, sunColor: "#fff2b8", sunGlow: 0.6, clouds: 0.3, cloudColor: "#f4f8d8", gain: 0.85 });
  g.add(dome);
  const height = (x: number, z: number) => {
    const r = Math.hypot(x - 0.6, z - 0.4);
    return (noise.fbm(x * 0.05, 0, z * 0.05, 4) * 4.5 + noise.fbm(x * 0.2, 4, z * 0.2, 3) * 0.6) * THREE.MathUtils.smoothstep(r, 3.5, 18) + noise.fbm(x * 0.7, 2, z * 0.7, 2) * 0.05;
  };
  const a = C("#4a3a22"), b = C("#3c4420");
  g.add(terrain({ size: 260, res: 260, height, kind: "litter", detail: 1.2, detailFreq: 1.35, roughness: 0.85, moss: 0.75, mossColor: "#4a6a1c", wet: 0.35, color: (x, z) => a.clone().lerp(b, noise.fbm(x * 0.12, 5, z * 0.12, 3) * 0.5 + 0.5) }));
  const w = water({ size: 240, y: -0.62, depthAt: height, deep: "#14200e", shallow: "#4a4a20", clarity: 1.6, wave: 0.35, res: 120 });
  g.add(w.mesh);
  await tick();
  // 鳞木：菱形叶痕的巨柱
  const scar = trunkMaterial("#6a604a", { pattern: "scar", freq: 7, moss: 0.75 });
  const clear = (x: number, z: number) => Math.hypot(x, z) < 11;
  const trunks: Array<[number, number, number]> = [[-9.5, -13, 2.5], [9, -17, 3], [-22, -5, 3.2], [22, -11, 2.8], [-15, 15, 2.6], [17, 17, 3.4], [1, -32, 3.8], [-30, -28, 3.6], [33, 6, 3.2], [-36, 12, 3.4], [30, -34, 4], [4, 30, 3.2], [-12, -46, 4], [48, -14, 4], [-54, -10, 4], [16, -56, 4.4]];
  trunks.forEach(([x, z, r], i) => {
    const m = new THREE.Mesh(trunkGeometry(130, r, r * 0.7, { bend: 0.018, seed: i + 3, flare: 0.55, radial: 40, seg: 60 }), scar);
    m.position.set(x, height(x, z) - 1.2, z);
    m.rotation.y = rand() * 6;
    m.castShadow = m.receiveShadow = true;
    g.add(m);
  });
  // 芦木：竹节般的纵棱茎，节上轮生细叶
  const rib = trunkMaterial("#6a7a3a", { pattern: "rib", freq: 14, moss: 0.25 });
  const whorl = new Batch(new THREE.PlaneGeometry(0.16, 1, 1, 5).translate(0, 0.5, 0), leafMat(null, { color: "#7a9a38", trans: 1.2, sway: 0.05 }));
  for (let i = 0; i < 26; i++) {
    const p = scatter(rand, 11, 42, clear);
    if (!p) continue;
    const H = 26 + rand() * 30, r = 0.35 + rand() * 0.5, y = height(p[0], p[1]) - 0.4;
    const m = new THREE.Mesh(trunkGeometry(H, r, r * 0.35, { bend: 0.03, seed: 40 + i, flare: 0.1, radial: 28, seg: 30 }), rib);
    m.position.set(p[0], y, p[1]);
    m.castShadow = m.receiveShadow = true;
    g.add(m);
    const top = trunkTop(H, 0.03, 40 + i);
    for (let k = 1; k < 14; k++) {
      const t = (k + 0.5) / 14, s = Math.sin(t * 2.2) / Math.sin(2.2);
      const L = 2.4 + (1 - t) * 1.6;
      for (let q = 0; q < 14; q++) whorl.add(V(p[0] + top.x * s, y + H * t, p[1] + top.z * s), Q().setFromAxisAngle(Y, (q / 14) * 6.28 + k).multiply(Q().setFromEuler(new THREE.Euler(0.8 + rand() * 0.25, 0, 0))), V(1, L, L), new THREE.Color().setScalar(0.7 + rand() * 0.6));
    }
  }
  g.add(whorl.build());
  await tick();
  // 树蕨与地面蕨丛：拱形羽叶在主角头顶搭成穹顶
  const fern = new Batch(frondGeometry(1.0, 0.44, 12), leafMat(leafTexture("fern", "#4a7a24", 4), { trans: 1.35, transColor: "#d8f060", sway: 0.05, swayFreq: 0.7 }));
  const tb = trunkMaterial("#4a3826", { freq: 9, moss: 0.6 });
  for (let i = 0; i < 9; i++) {
    const an = (i / 9) * 6.28 + rand() * 0.4, r = 15 + rand() * 13, x = Math.cos(an) * r, z = Math.sin(an) * r, H = 13 + rand() * 13, y = height(x, z) - 0.5;
    const m = new THREE.Mesh(trunkGeometry(H, 0.9, 0.6, { bend: 0.05, seed: 80 + i, flare: 0.5 }), tb);
    m.position.set(x, y, z);
    m.castShadow = m.receiveShadow = true;
    g.add(m);
    const tp = trunkTop(H, 0.05, 80 + i).add(V(x, y, z));
    rosette(fern, tp, 22, 13, rand, { tilt: [0.35, 1.15] });
  }
  for (let i = 0; i < 74; i++) {
    const p = scatter(rand, 7.2, 40);
    if (!p) continue;
    const r = Math.hypot(...p);
    rosette(fern, V(p[0], height(p[0], p[1]) - 0.1, p[1]), 7 + Math.floor(rand() * 6), (r < 10 ? 2.2 : 4) + rand() * 3.4, rand, { tilt: [0.15, 0.85] });
  }
  // 贴地小苔蕨
  for (let i = 0; i < 90; i++) {
    const p = scatter(rand, 3.2, 12);
    if (!p || Math.abs(p[1] - 0.6) < 1.7) continue;
    rosette(fern, V(p[0], height(p[0], p[1]) - 0.03, p[1]), 6, 0.45 + rand() * 0.6, rand, { tilt: [0.2, 0.9] });
  }
  g.add(fern.build());
  // 倒木：主角脚下世界的“山脉”
  const lg = new THREE.Mesh(trunkGeometry(34, 1.9, 1.3, { bend: 0.02, seed: 9, flare: 0.1, radial: 40, seg: 40 }), trunkMaterial("#4e4230", { pattern: "scar", freq: 3, moss: 1 }));
  lg.position.set(24, 0.4, -15);
  lg.rotation.set(0.0, -0.12, Math.PI / 2 + 0.02);
  lg.castShadow = lg.receiveShadow = true;
  g.add(lg);
  rocks(g, rockMaterial("#5a5444", { moss: 1, mossColor: "#46641c", detailFreq: 1.6 }), 30, rand, 5, 26, 0.2, 1.8, height, 12, (x, z) => Math.abs(z - 0.5) < 2.6 && Math.abs(x) < 5);
  // 巨脉蜻蜓
  const fly = meganeura();
  fly.group.scale.setScalar(4.6);
  g.add(fly.group);
  const spores = motes(700, V(34, 18, 34), V(0, 8, 0), "#f4ffb0", 0.075, 0.75, 7);
  g.add(spores.points);
  const fog = mist(16, 16, 46, 2.5, 26, "#e4e8cc", 0.07, 4);
  g.add(fog.group);
  return envDefaults(g, {
    background: C("#b8c888"),
    hemiSky: C("#eef4ec"), hemiGround: C("#8a7a58"), hemiIntensity: 0.95,
    sunColor: C("#fff0d0"), sunIntensity: 6.5, sunPosition: sunDir.clone().multiplyScalar(20),
    rimColor: C("#c8f0a0"), rimIntensity: 0.9,
    exposure: 1.08, bloom: 0.28, vignette: 0.4, envIntensity: 0.5, probeY: 2.4, shadowExtent: 11,
    cine: cineDefaults({ fogColor: C("#7c8a6a"), fogSun: C("#f4eec0"), fogDensity: 0.012, fogFalloff: 0.012, fogStart: 7, fogMax: 0.96, shaft: 0.8, shaftColor: C("#fff2cc"), shaftDist: 55, shaftFalloff: 0.02, gobo: 2, goboScale: 0.26, goboSurface: 0.55, phase: 0.62, dof: 0.014, dofRange: 0.3, contrast: 1.1, saturation: 1.02, shadowTint: new THREE.Color(0.96, 1.01, 1.03) }),
    update(t) {
      setFloraTime(t);
      w.u.uTime.value = t;
      spores.update(t, 0.8, 0.12);
      fog.update(t);
      fly.flap(t);
      const u = t * 0.16;
      const px = Math.sin(u) * 11, pz = Math.cos(u * 0.8) * 9 - 5, py = 7.2 + Math.sin(u * 2.3) * 1.6;
      const dx = Math.cos(u) * 11, dz = -Math.sin(u * 0.8) * 7.2;
      fly.group.position.set(px, py + Math.sin(t * 3) * 0.08, pz);
      fly.group.rotation.set(0, Math.atan2(-dz, dx), 0.05);
    },
  });
}

// ===========================================================================
// 三叠纪末的月夜：10 厘米的小兽藏在蕨丛里，巨兽从月亮前走过

export async function buildNight(): Promise<EnvScene> {
  const g = new THREE.Group();
  const noise = new Noise3(52);
  const rand = rng(7);
  const moon = V(-0.72, 0.3, -0.74).normalize();
  const dome = skyDome({ top: "#0a1638", horizon: "#3a5684", bottom: "#0a1018", sunDir: moon, sunColor: "#e4ecff", sunGlow: 0.42, clouds: 0.42, cloudColor: "#8aa0c8", cloudShade: "#1c2a48", stars: 1.3, moon: true });
  g.add(dome);
  const height = (x: number, z: number) => {
    const r = Math.hypot(x, z);
    return (noise.fbm(x * 0.05, 0, z * 0.05, 4) * 3.4 + noise.fbm(x * 0.2, 4, z * 0.2, 3) * 0.5) * THREE.MathUtils.smoothstep(r, 4, 20) + noise.fbm(x * 0.7, 2, z * 0.7, 2) * 0.05 - THREE.MathUtils.smoothstep(r, 40, 120) * 9;
  };
  const a = C("#4a4036"), b = C("#3c4430");
  g.add(terrain({ size: 700, res: 260, height, kind: "litter", detail: 1.2, detailFreq: 1.3, roughness: 0.85, moss: 0.8, mossColor: "#38502c", wet: 0.12, color: (x, z) => a.clone().lerp(b, noise.fbm(x * 0.12, 5, z * 0.12, 3) * 0.5 + 0.5) }));
  await tick();
  const fern = new Batch(frondGeometry(1.0, 0.42, 12), leafMat(leafTexture("fern", "#4c7440", 6), { trans: 1.6, transColor: "#a8d8d0", sway: 0.06, swayFreq: 0.7, roughness: 0.42 }));
  const cyc = new Batch(frondGeometry(0.85, 0.36, 12), leafMat(leafTexture("cycad", "#4a6a40", 3), { trans: 1.4, transColor: "#a0c8d0", sway: 0.04, swayFreq: 0.6, roughness: 0.32 }));
  // 月亮方向留出一道视野缺口
  const gap = (x: number, z: number) => {
    const r = Math.hypot(x, z);
    return r > 9 && (x * moon.x + z * moon.z) / r / Math.hypot(moon.x, moon.z) > 0.9;
  };
  for (let i = 0; i < 84; i++) {
    const p = scatter(rand, 5.6, 40, gap);
    if (!p) continue;
    const r = Math.hypot(...p);
    rosette(fern, V(p[0], height(p[0], p[1]) - 0.1, p[1]), 7 + Math.floor(rand() * 6), (r < 9 ? 1.8 : 3.6) + rand() * 3, rand, { tilt: [0.15, 0.9] });
  }
  for (let i = 0; i < 80; i++) {
    const p = scatter(rand, 3, 11);
    if (!p || Math.abs(p[1] - 0.3) < 1.5) continue;
    rosette(fern, V(p[0], height(p[0], p[1]) - 0.03, p[1]), 6, 0.4 + rand() * 0.55, rand, { tilt: [0.2, 0.9] });
  }
  const tb = trunkMaterial("#4a4238", { pattern: "scar", freq: 2.6, moss: 0.5 });
  for (let i = 0; i < 12; i++) {
    const p = scatter(rand, 13, 40, gap);
    if (!p) continue;
    const H = 4 + rand() * 9, r = 1.3 + rand() * 0.9, y = height(p[0], p[1]) - 0.4;
    const m = new THREE.Mesh(trunkGeometry(H, r, r * 0.85, { bend: 0.03, seed: 20 + i, flare: 0.25 }), tb);
    m.position.set(p[0], y, p[1]);
    m.castShadow = m.receiveShadow = true;
    g.add(m);
    rosette(cyc, V(p[0], y + H, p[1]).add(trunkTop(H, 0.03, 20 + i).setY(0)), 30, 9 + rand() * 4, rand, { tilt: [0.2, 1.3] });
  }
  g.add(fern.build(), cyc.build());
  await tick();
  // 远处针叶林的剪影
  const con = new Batch(new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0).rotateX(0.15), leafMat(leafTexture("conifer", "#2e4636", 5), { trans: 0.6, transColor: "#90b0c0" }), false);
  const ct = barkMaterial("#2e2820", 0.6);
  for (let i = 0; i < 40; i++) {
    const p = scatter(rand, 60, 190, (x, z) => (x * moon.x + z * moon.z) / Math.hypot(x, z) / Math.hypot(moon.x, moon.z) > 0.93);
    if (!p) continue;
    const H = 50 + rand() * 60, y = height(p[0], p[1]) - 2;
    const m = new THREE.Mesh(trunkGeometry(H, H * 0.022, H * 0.004, { bend: 0.01, seed: i, radial: 9, seg: 8 }), ct);
    m.position.set(p[0], y, p[1]);
    g.add(m);
    for (let k = 0; k < 40; k++) {
      const t = 0.18 + (k / 40) * 0.82, L = H * 0.24 * (1.12 - t);
      con.add(V(p[0], y + H * t, p[1]), Q().setFromAxisAngle(Y, k * 2.4).multiply(Q().setFromEuler(new THREE.Euler(1.75 - t * 0.9, 0, 0))), V(L * 0.8, L, L), new THREE.Color().setScalar(0.7 + rand() * 0.5));
    }
  }
  g.add(con.build());
  rocks(g, rockMaterial("#565450", { moss: 0.9, mossColor: "#3a5230", detailFreq: 1.6 }), 28, rand, 4.6, 26, 0.18, 1.6, height, 77, (x, z) => (Math.abs(z - 0.3) < 2.2 && Math.abs(x) < 4.5) || gap(x, z));
  const lg = new THREE.Mesh(trunkGeometry(20, 1.0, 0.75, { bend: 0.03, seed: 4, flare: 0.1 }), trunkMaterial("#4a4034", { freq: 4, moss: 0.9 }));
  lg.position.set(17, 0.1, -9);
  lg.rotation.set(0, -0.5, Math.PI / 2);
  lg.castShadow = lg.receiveShadow = true;
  g.add(lg);
  // 巨兽：从月亮前缓缓走过
  const S = 15;
  const herd: Array<Awaited<ReturnType<typeof sauropodomorph>>> = [];
  for (let i = 0; i < 3; i++) {
    const s = await sauropodomorph();
    s.group.scale.setScalar(S * [1, 0.72, 1.12][i]);
    g.add(s.group);
    herd.push(s);
  }
  const perp = V(-moon.z, 0, moon.x).normalize(), fwd = V(moon.x, 0, moon.z).normalize();
  const spores = motes(520, V(26, 9, 26), V(0, 4, 0), "#a8d0ff", 0.05, 0.75, 7);
  g.add(spores.points);
  const fog = mist(18, 24, 90, 4, 50, "#6a88c0", 0.03, 4);
  g.add(fog.group);
  return envDefaults(g, {
    background: C("#1a2848"),
    hemiSky: C("#8aa4d8"), hemiGround: C("#4a4a50"), hemiIntensity: 0.6,
    sunColor: C("#cfdcff"), sunIntensity: 3.6, sunPosition: V(-0.85, 0.75, -0.2).normalize().multiplyScalar(20),
    rimColor: C("#ffd0a0"), rimIntensity: 0.8,
    exposure: 1.12, bloom: 0.4, vignette: 0.45, envIntensity: 1.1, probeY: 1.6, shadowExtent: 9,
    cine: cineDefaults({ fogColor: C("#1c2e52"), fogSun: C("#4a68a0"), fogDensity: 0.0048, fogFalloff: 0.012, fogStart: 8, fogMax: 0.92, shaft: 0.16, shaftColor: C("#90b0f0"), shaftDist: 60, shaftFalloff: 0.05, gobo: 2, goboScale: 0.3, goboSurface: 0.3, phase: 0.7, dof: 0.011, dofRange: 0.3, contrast: 1.1, saturation: 1.05, shadowTint: new THREE.Color(0.9, 0.98, 1.16) }),
    update(t) {
      setFloraTime(t);
      (dome.material as THREE.ShaderMaterial).uniforms.uTime.value = t;
      spores.update(t, 0.7, 0.05);
      fog.update(t);
      herd.forEach((h, i) => {
        const span = 420, v = 4.2;
        const s = ((t * v + i * 92 + 150) % span) - span / 2;
        const p = fwd.clone().multiplyScalar(250 + i * 16).addScaledVector(perp, s);
        h.group.position.set(p.x, height(p.x, p.z) - 3, p.z);
        h.group.rotation.y = Math.atan2(-perp.z, perp.x);
        h.walk((t * 0.17 + i * 0.37) % 1);
      });
    },
  });
}

// ===========================================================================
// 始新世雨林树冠：离地 30 米，枝条是道路，阳光是瀑布

export async function buildCanopy(): Promise<EnvScene> {
  const g = new THREE.Group();
  const rand = rng(61);
  const sunDir = V(-0.7, 0.9, 0.3).normalize();
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    uniforms: { uNoiseTex: NOISE_TEX, uTime: { value: 0 }, uSun: { value: sunDir } },
    vertexShader: `varying vec3 vD; void main(){ vD = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }`,
    fragmentShader: `${GLSL_NOISE} uniform float uTime; uniform vec3 uSun; varying vec3 vD;
      void main(){ vec3 d = normalize(vD);
        float n = fbm3(d * 4.0), m = fbm3(d * 13.0 + 3.0);
        vec3 c = mix(vec3(0.012, 0.035, 0.010), vec3(0.10, 0.19, 0.035), smoothstep(0.3, 0.7, n * 0.6 + m * 0.4));
        c *= 0.35 + 0.9 * smoothstep(-0.7, 0.6, d.y);
        float s = max(dot(d, uSun), 0.0);
        c += vec3(0.85, 0.88, 0.42) * (pow(s, 4.0) * 0.55 + pow(s, 20.0) * 1.2) * smoothstep(0.35, 0.65, n);
        c += vec3(0.8, 0.95, 0.6) * smoothstep(0.62, 0.74, m) * smoothstep(-0.1, 0.8, d.y) * 0.9;
        gl_FragColor = vec4(c, 1.0); }`,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(400, 40, 24), mat);
  dome.renderOrder = -10;
  dome.frustumCulled = false;
  g.add(dome);
  // 苔藓覆盖的大枝
  const bark = trunkMaterial("#5a4a36", { freq: 6, moss: 1 });
  const curves: THREE.CatmullRomCurve3[] = [];
  const limb = (pts: THREE.Vector3[], r0: number, r1: number, near = false) => {
    const cv = new THREE.CatmullRomCurve3(pts);
    const seg = near ? 120 : 60, rad = near ? 28 : 16;
    const geo = new THREE.TubeGeometry(cv, seg, 1, rad);
    const p = geo.attributes.position as THREE.BufferAttribute, uv = geo.attributes.uv as THREE.BufferAttribute;
    const n = new Noise3(Math.floor(r0 * 100) + pts.length), c = new THREE.Vector3(), q = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      const t = uv.getX(i);
      cv.getPointAt(Math.min(1, t), c);
      q.fromBufferAttribute(p, i).sub(c);
      const r = (r0 + (r1 - r0) * t) * (1 + n.fbm(q.x * 1.2 + t * 9, q.y * 1.2, q.z * 1.2, 3) * 0.32);
      p.setXYZ(i, c.x + q.x * r, c.y + q.y * r, c.z + q.z * r);
      uv.setXY(i, uv.getY(i), t * 2);
    }
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, bark);
    m.castShadow = m.receiveShadow = true;
    g.add(m);
    curves.push(cv);
  };
  limb([V(-16, -3, -9), V(-8, 0.5, -7), V(0, 2.6, -8), V(9, 3.4, -10), V(20, 6, -9)], 1.3, 0.8);
  limb([V(-20, 9, -16), V(-8, 7, -14), V(4, 7.6, -13), V(18, 5, -16)], 1.5, 0.9);
  limb([V(12, -14, -14), V(10, -4, -12), V(11, 6, -13), V(9, 20, -14)], 2.2, 1.6);
  limb([V(-14, -16, -20), V(-15, 0, -19), V(-13, 14, -20), V(-16, 30, -19)], 3, 2.4);
  limb([V(16, -3, 9), V(13, 1, 2), V(12, 3, -5), V(8, 6, -12)], 0.8, 0.5);
  limb([V(-14, 1, 12), V(-11, 3.4, 4), V(-13, 5, -6)], 0.7, 0.5);
  limb([V(-26, -16, 24), V(-25, 0, 23), V(-27, 26, 22)], 3.4, 2.8);
  limb([V(26, -16, 20), V(25, 4, 21), V(27, 26, 20)], 3, 2.4);
  await tick();
  // 大叶丛：贴着枝条生长
  const lm = leafMat(leafTexture("jungle", "#3f7a22", 2), { trans: 1.5, transColor: "#d8f050", sway: 0.05, swayFreq: 0.9, roughness: 0.38 });
  const leaves = new Batch(new THREE.PlaneGeometry(1, 1), lm);
  const Z = V(0, 0, 1);
  const spray = (p: THREE.Vector3, s: number, n: number) => {
    for (let k = 0; k < n; k++) {
      const d = V(rand() - 0.5, rand() * 0.9 - 0.15, rand() - 0.5).normalize();
      const nrm = V(d.x * 0.6 + (rand() - 0.5) * 0.7, 0.8, d.z * 0.6 + (rand() - 0.5) * 0.7).normalize();
      const v = 0.6 + rand() * 0.65;
      leaves.add(p.clone().addScaledVector(d, s * 0.55), Q().setFromUnitVectors(Z, nrm).multiply(Q().setFromAxisAngle(Z, rand() * 6.28)), s * (0.7 + rand() * 0.7), new THREE.Color(v, v, v * 0.85));
    }
  };
  for (const cv of curves) for (let i = 0; i < 11; i++) spray(cv.getPoint(rand()).add(V((rand() - 0.5) * 3, 0.6 + rand() * 2, (rand() - 0.5) * 3)), 2.6 + rand() * 1.8, 4);
  for (let i = 0; i < 210; i++) {
    const a = rand() * 6.28, r = 13 + rand() * 34, y = (rand() - 0.42) * 34 + 3;
    if (r < 18 && Math.abs(y - 1.4) < 3.2) continue;
    // 朝太阳的方向留出光的缺口
    const dir = V(Math.cos(a) * r, y, Math.sin(a) * r).normalize();
    if (dir.dot(sunDir) > 0.86) continue;
    spray(V(Math.cos(a) * r, y, Math.sin(a) * r), 3.4 + rand() * 3.4, 6);
  }
  g.add(leaves.build());
  // 附生蕨与藤蔓
  const fern = new Batch(frondGeometry(1.2, 0.4, 10), leafMat(leafTexture("fern", "#4a8a2a", 4), { trans: 1.4, transColor: "#d8f050", sway: 0.05 }));
  for (const cv of curves) for (let i = 0; i < 4; i++) rosette(fern, cv.getPoint(rand()).add(V(0, 0.55, 0)), 9, 1.6 + rand() * 1.7, rand, { tilt: [0.2, 1.1] });
  g.add(fern.build());
  const vine = barkMaterial("#4a4a2a", 3);
  for (let i = 0; i < 9; i++) {
    const x = (rand() - 0.5) * 40, z = -9 - rand() * 18, y = 9 + rand() * 9;
    const cv = new THREE.CatmullRomCurve3([V(x, y + 8, z), V(x + (rand() - 0.5) * 2, y - 4, z + 1), V(x + (rand() - 0.5) * 4, y - 14 - rand() * 6, z + (rand() - 0.5) * 3), V(x + (rand() - 0.5) * 6, y - 30, z)]);
    const m = new THREE.Mesh(new THREE.TubeGeometry(cv, 50, 0.06 + rand() * 0.12, 7), vine);
    m.castShadow = true;
    g.add(m);
  }
  const dust = motes(700, V(30, 18, 30), V(0, 3, 0), "#f8ffb8", 0.055, 0.85, 7);
  g.add(dust.points);
  // 蓝闪蝶般的早期蝶类
  const ws = new THREE.Shape();
  ws.moveTo(0, 0.02);
  ws.bezierCurveTo(0.12, 0.3, 0.42, 0.46, 0.52, 0.36);
  ws.bezierCurveTo(0.56, 0.24, 0.42, 0.08, 0.3, 0.0);
  ws.bezierCurveTo(0.42, -0.08, 0.4, -0.3, 0.26, -0.32);
  ws.bezierCurveTo(0.12, -0.34, 0.04, -0.14, 0, -0.04);
  const wingGeo = new THREE.ShapeGeometry(ws, 14).rotateX(-Math.PI / 2).scale(0.8, 0.8, 0.8);
  const bm = new THREE.MeshPhysicalMaterial({ color: "#2a70d0", side: THREE.DoubleSide, roughness: 0.3, iridescence: 1, emissive: "#0a2a60", emissiveIntensity: 0.4 });
  const flies = Array.from({ length: 5 }, (_, i) => {
    const o = new THREE.Group();
    const l = new THREE.Mesh(wingGeo, bm), r = new THREE.Mesh(wingGeo, bm);
    r.scale.x = -1;
    const lp = new THREE.Group().add(l), rp = new THREE.Group().add(r);
    o.add(lp, rp);
    g.add(o);
    return { o, lp, rp, ph: i * 1.9 };
  });
  return envDefaults(g, {
    background: C("#1a3010"),
    hemiSky: C("#f4f8f0"), hemiGround: C("#8a9068"), hemiIntensity: 1.0,
    sunColor: C("#fff2d4"), sunIntensity: 6, sunPosition: sunDir.clone().multiplyScalar(20),
    rimColor: C("#c8ff90"), rimIntensity: 1.1,
    exposure: 1.02, bloom: 0.3, vignette: 0.42, envIntensity: 0.5, probeY: 1.4, shadowExtent: 9,
    cine: cineDefaults({ fogColor: C("#3c5636"), fogSun: C("#ecf0b8"), fogDensity: 0.014, fogStart: 7, fogMax: 0.93, shaft: 0.8, shaftColor: C("#fdf6c8"), shaftDist: 44, gobo: 2, goboScale: 0.34, goboSurface: 0.4, phase: 0.6, dof: 0.016, dofRange: 0.24, contrast: 1.12, saturation: 1.0, shadowTint: new THREE.Color(0.96, 1.01, 1.02) }),
    update(t) {
      setFloraTime(t);
      dust.update(t, 0.7, 0.06);
      flies.forEach((f) => {
        const u = t * 0.35 + f.ph * 3;
        f.o.position.set(Math.sin(u) * 5 + Math.sin(u * 2.7) * 1.2 - 1, 3.6 + Math.sin(u * 1.7) * 1.4, Math.cos(u * 0.8) * 2.6 - 4.6);
        f.o.rotation.y = u * 1.3;
        const w = Math.sin(t * 13 + f.ph) * 1.05;
        f.lp.rotation.z = w;
        f.rp.rotation.z = -w;
      });
    },
  });
}

// ===========================================================================
// 人族的四种原野

/** 人物行走的圆形路径（圆心 (-2.4, 0)，半径 2.4），植被避开 */
const onPath = (x: number, z: number, w = 0.55) => Math.abs(Math.hypot(x + 2.4, z) - 2.4) < w || Math.hypot(x, z) < 1.1;

export type PlainKind = "woodland" | "laetoli" | "savanna" | "dusk";

interface PlainLook {
  sun: THREE.Vector3; sky: SkyOptions; sunI: number; sunC: string; exposure: number; envI: number;
  soil: [string, string, string]; alt: string; grassA: [string, string]; grassH: [number, number]; grassN: number; far: [string, string];
  fog: string; fogSun: string; fogD: number; trees: number; leaf: string; trans: string; hemi: [string, string, number];
}

const LOOK: Record<PlainKind, PlainLook> = {
  woodland: {
    sun: V(-0.78, 0.66, 0.34), sunI: 5, sunC: "#fff0c4", exposure: 0.92, envI: 1.0,
    sky: { top: "#3f78b8", horizon: "#d6e2cc", bottom: "#5a6438", clouds: 0.62, cloudColor: "#ffffff", cloudShade: "#a8b4c0", sunColor: "#fff2cc", sunGlow: 0.5 },
    soil: ["#6d5c38", "#7d7442", "#5a5a2c"], alt: "#4f5a26", grassA: ["#4a5a20", "#b4c25c"], grassH: [0.14, 0.5], grassN: 90000, far: ["#66753a", "#a8b260"],
    fog: "#c0cfae", fogSun: "#fdf6cc", fogD: 0.0075, trees: 26, leaf: "#4a7228", trans: "#d0e858", hemi: ["#d0e4f0", "#6a7038", 0.35],
  },
  laetoli: {
    sun: V(-0.82, 0.42, 0.42), sunI: 4.6, sunC: "#ffd8a8", exposure: 0.95, envI: 1.05,
    sky: { top: "#54759e", horizon: "#e8c8b0", bottom: "#8a7a68", clouds: 0.85, cloudColor: "#fff0e4", cloudShade: "#9a8c94", sunColor: "#ffdcb0", sunGlow: 0.6 },
    soil: ["#8d8478", "#a39a8a", "#756a5c"], alt: "#b8b0a2", grassA: ["#6a6038", "#cabf88"], grassH: [0.16, 0.5], grassN: 42000, far: ["#8d8258", "#c4b684"],
    fog: "#cdb8a6", fogSun: "#ffe0b8", fogD: 0.0062, trees: 9, leaf: "#66783a", trans: "#d8dc68", hemi: ["#c8d4ec", "#86796a", 0.35],
  },
  savanna: {
    sun: V(-0.86, 0.42, 0.36), sunI: 5.2, sunC: "#ffd48c", exposure: 0.9, envI: 0.95,
    sky: { top: "#3d74b4", horizon: "#f0d6a4", bottom: "#a88d5a", clouds: 0.6, cloudColor: "#fff6e4", cloudShade: "#a8a0a0", sunColor: "#ffe2ac", sunGlow: 0.6 },
    soil: ["#94713f", "#b08c50", "#80502c"], alt: "#a08a4a", grassA: ["#7d602c", "#ecd08a"], grassH: [0.24, 0.78], grassN: 120000, far: ["#a4843f", "#e4c478"],
    fog: "#dcc293", fogSun: "#ffe8b0", fogD: 0.0052, trees: 13, leaf: "#5c7a30", trans: "#d8e060", hemi: ["#c4d8f4", "#96743e", 0.32],
  },
  dusk: {
    sun: V(-0.9, 0.3, 0.5), sunI: 5.4, sunC: "#ffb878", exposure: 1.0, envI: 0.85,
    sky: { top: "#26386e", horizon: "#f0a068", bottom: "#6a4038", clouds: 0.8, cloudColor: "#ffc08a", cloudShade: "#6a4a68", sunColor: "#ff9c4a", sunGlow: 0.85 },
    soil: ["#7a5c40", "#94704a", "#664430"], alt: "#8a6436", grassA: ["#6e5228", "#e8b878"], grassH: [0.24, 0.8], grassN: 110000, far: ["#866438", "#d8a468"],
    fog: "#a87c74", fogSun: "#ffc48a", fogD: 0.0062, trees: 11, leaf: "#4a5a28", trans: "#e8a040", hemi: ["#c0c8ec", "#a08068", 1.25],
  },
};

export async function buildPlain(kind: PlainKind): Promise<EnvScene> {
  const L = LOOK[kind];
  const g = new THREE.Group();
  const seed = { woodland: 21, laetoli: 57, savanna: 31, dusk: 83 }[kind];
  const noise = new Noise3(seed), rand = rng(seed + 9);
  const sunDir = L.sun.clone().normalize();
  const dome = skyDome({ ...L.sky, sunDir });
  g.add(dome);
  const wood = kind === "woodland";
  const height = (x: number, z: number) => {
    const r = Math.hypot(x, z);
    const roll = noise.fbm(x * 0.02, 0, z * 0.02, 4) * 3.2 + noise.fbm(x * 0.08, 3, z * 0.08, 3) * 0.5;
    return roll * THREE.MathUtils.smoothstep(r, 6, 38) + THREE.MathUtils.smoothstep(r, 110, 300) * (10 + noise.fbm(x * 0.008, 7, z * 0.008, 4) * 34) + noise.fbm(x * 0.6, 1, z * 0.6, 2) * 0.028;
  };
  const [s0, s1, s2] = L.soil.map(C);
  g.add(terrain({
    size: 900, res: 300, height, kind: "soil", detail: 1, detailFreq: 3.6, alt: L.alt, altAmount: 0.4,
    color: (x, z, _h, sl) => {
      const c = s0.clone().lerp(s1, noise.fbm(x * 0.05, 11, z * 0.05, 3) * 0.5 + 0.5).lerp(s2, THREE.MathUtils.clamp(sl * 3 + noise.fbm(x * 0.2, 5, z * 0.2, 2) * 0.4, 0, 0.7));
      const r = Math.hypot(x, z);
      return r > 30 ? c.lerp(C(L.far[1]), THREE.MathUtils.smoothstep(r, 30, 90) * 0.7) : c;
    },
  }));
  await tick();
  // 草分三圈：近处细密成簇，中景成片，远景粗放
  const clump = (x: number, z: number) => noise.fbm(x * 0.22, 5, z * 0.22, 3);
  const g1 = grass({
    count: L.grassN,
    area: (r) => {
      const p = r() < 0.6 ? scatter(r, 0.9, 13) : scatter(r, 12, 36);
      if (!p || (onPath(p[0], p[1], 0.5) && r() < 0.97)) return null;
      const c = clump(p[0], p[1]);
      return c < (kind === "laetoli" ? 0.12 : -0.12) && r() < 0.86 ? null : p;
    },
    height: L.grassH, width: 0.016, segments: 5, colorBase: L.grassA[0], colorTip: L.grassA[1], colorVar: 0.5, dry: wood ? 0.35 : 0.5, heightAt: height, wind: 1, bend: 0.3, seed: 3, seedHead: wood ? 0.2 : 0.7,
    // 主角与镜头之间的草矮一些，不遮挡视线
    scaleAt: (x, z) => 0.42 + 0.58 * THREE.MathUtils.smoothstep(Math.hypot(x, z), 3.6, 8),
  });
  g.add(g1.mesh);
  await tick();
  const g2 = grass({ count: 60000, area: (r) => scatter(r, 30, 130), height: [L.grassH[0] * 1.6, L.grassH[1] * 1.5], width: 0.1, segments: 3, colorBase: L.far[0], colorTip: L.far[1], colorVar: 0.4, dry: 0.4, heightAt: height, wind: 0.8, seed: 9 });
  g.add(g2.mesh);
  await tick();
  // 树
  const bark = barkMaterial(wood ? "#5a4a3a" : "#5c4836", 5);
  const lm = leafMat(leafTexture(wood ? "broad" : "acacia", L.leaf, 3), { trans: 1.1, transColor: L.trans, sway: 0.05, swayFreq: 1 });
  const leaves = new Batch(new THREE.PlaneGeometry(1, 1), lm);
  const near: Array<[number, number, number]> = wood
    ? [[-11, -12, 11], [9, -17, 13], [-25, -9, 12], [18, -4, 12], [-3, 24, 11], [14, 15, 13], [1, -30, 15]]
    : [[-13, -19, 7.5], [21, -30, 8.5], [-34, 6, 8], [36, 8, 8.5], [-5, -52, 9], [14, 38, 8]];
  for (let i = 0; i < L.trees; i++) {
    let x: number, z: number, h: number;
    if (i < near.length) [x, z, h] = near[i];
    else {
      const p = scatter(rand, wood ? 24 : 46, wood ? 90 : 170);
      if (!p) continue;
      [x, z] = p;
      h = (wood ? 10 : 7) + rand() * 6;
    }
    treeInto(g, leaves, V(x, height(x, z) - 0.1, z), rand() * 6.28, bark, { kind: wood ? "broad" : "acacia", h, seed: seed + i, depth: i < near.length ? 4 : 3, cards: i < near.length ? undefined : 7 });
    if (i % 5 === 4) await tick();
  }
  const bushes = kind === "laetoli" ? 12 : 26;
  for (let i = 0; i < bushes; i++) {
    const p = scatter(rand, 6.5, 48, (x, z) => onPath(x, z, 2));
    if (p) treeInto(g, leaves, V(p[0], height(p[0], p[1]) - 0.25, p[1]), rand() * 6, bark, { kind: "broad", h: 1.3 + rand() * 1.5, seed: 300 + i, depth: 2, cards: 7 });
  }
  g.add(leaves.build());
  await tick();
  rocks(g, rockMaterial(kind === "laetoli" ? "#8a8078" : "#94785a", { moss: wood ? 0.6 : 0.12, mossColor: wood ? "#5a6a2c" : "#8a7a4a", detailFreq: 3 }), 60, rand, 2.6, 46, 0.05, 1.3, height, seed, (x, z) => onPath(x, z, 0.9));
  // 白蚁丘
  if (!wood) {
    const mm = rockMaterial(kind === "dusk" ? "#8a4a2c" : "#a06a40", { detailFreq: 5 });
    for (const [x, z, h] of [[8.5, -8, 1.9], [-15, 8, 2.5], [22, 12, 2.2], [-9, -31, 2.8]] as const) {
      const geo = new THREE.CylinderGeometry(0.12, 0.55, 1, 48, 50, false);
      const p = geo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < p.count; i++) {
        const y = p.getY(i) + 0.5, a = Math.atan2(p.getZ(i), p.getX(i)), r = Math.hypot(p.getX(i), p.getZ(i));
        const spire = 0.55 + 0.45 * Math.abs(Math.sin(a * 2.5 + y * 2 + h)) + noise.fbm(Math.cos(a) * 2, y * 5, Math.sin(a) * 2, 4) * 0.55;
        p.setXYZ(i, Math.cos(a) * r * spire * 0.85 * h, y * h * (0.82 + 0.25 * noise.noise(Math.cos(a) * 1.5, h, Math.sin(a) * 1.5)), Math.sin(a) * r * spire * 0.85 * h);
      }
      geo.computeVertexNormals();
      const m = new THREE.Mesh(geo, mm);
      m.position.set(x, height(x, z) - 0.1, z);
      m.castShadow = m.receiveShadow = true;
      g.add(m);
    }
  }
  // 火山：莱托里站喷着烟，其余站是远山
  let plume: Array<{ s: THREE.Sprite; ph: number }> = [];
  if (!wood) {
    const big = kind === "laetoli";
    const R = 210, H = big ? 105 : 78;
    const geo = new THREE.PlaneGeometry(R * 2.4, R * 2.4, 150, 150);
    geo.rotateX(-Math.PI / 2);
    const p = geo.attributes.position as THREE.BufferAttribute;
    const cols = new Float32Array(p.count * 3), rock = C(big ? "#6e6462" : "#7a6c66"), low = C(L.far[1]).lerp(rock, 0.5), snow = C(big ? "#a09898" : "#e8e8ee"), c = new THREE.Color();
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i), r = Math.hypot(x, z) / R, a = Math.atan2(z, x);
      const gul = noise.ridged(Math.cos(a) * 3.2, r * 1.6, Math.sin(a) * 3.2, 4);
      let y = H * Math.pow(Math.max(0, 1 - r), 1.9) * (0.86 + gul * 0.3);
      const cr = big ? 0.075 : 0.11;
      if (r < cr) y -= (cr - r) * H * 2.2;
      p.setY(i, y - 4);
      c.copy(low).lerp(rock, THREE.MathUtils.smoothstep(y, H * 0.06, H * 0.4)).lerp(snow, THREE.MathUtils.smoothstep(y + gul * 14, H * 0.66, H * 0.82) * (big ? 0.5 : 0.95)).multiplyScalar(0.7 + gul * 0.5);
      cols.set([c.r, c.g, c.b], i * 3);
    }
    geo.setAttribute("color", new THREE.BufferAttribute(cols, 3));
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }));
    const vp = big ? V(-190, 0, -330) : kind === "dusk" ? V(-300, 0, -470) : V(-160, 0, -430);
    m.position.copy(vp);
    g.add(m);
    if (big)
      for (let i = 0; i < 46; i++) {
        const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: softSprite(), color: new THREE.Color("#a89890").multiplyScalar(0.6 + rand() * 0.6), transparent: true, opacity: 0.5, depthWrite: false, rotation: rand() * 6 }));
        s.position.copy(vp);
        g.add(s);
        plume.push({ s, ph: i / 46 });
      }
  }
  // 远处的象群与天上的鸟
  const herd: Array<{ e: Awaited<ReturnType<typeof elephant>>; o: number; r: number; z: number; s: number }> = [];
  if (!wood) {
    for (let i = 0; i < 5; i++) {
      const e = await elephant();
      const s = [1, 0.9, 1.05, 0.5, 0.82][i];
      e.group.scale.setScalar(s);
      g.add(e.group);
      herd.push({ e, o: i * 6.2 + rand() * 2, r: i * 0.27, z: (rand() - 0.5) * 7, s });
    }
  }
  const birdGeo = new THREE.BufferGeometry();
  birdGeo.setAttribute("position", new THREE.Float32BufferAttribute([0, 0, 0.35, 0, 0, -0.35, 1.5, 0, -0.1, 0, 0, 0.35, 0, 0, -0.35, -1.5, 0, -0.1], 3));
  const birdMat = new THREE.MeshBasicMaterial({ color: "#1c1814", side: THREE.DoubleSide });
  const birds = new THREE.InstancedMesh(birdGeo, birdMat, 22);
  birds.frustumCulled = false;
  birdMat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = birdT;
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nuniform float uTime;").replace("#include <begin_vertex>", "#include <begin_vertex>\ntransformed.y += abs(position.x) * sin(uTime * 7.0 + instanceMatrix[3].x * 0.6) * 0.42;");
  };
  const birdT = { value: 0 };
  g.add(birds);
  const bo = new THREE.Object3D();
  const bd = Array.from({ length: 22 }, (_, i) => ({ x: (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 2.6, z: Math.ceil(i / 2) * 2.3, j: rand() * 9 }));
  const dust = motes(380, V(26, 5, 26), V(0, 2, 0), L.fogSun, 0.022, 0.75, 7);
  g.add(dust.points);
  return envDefaults(g, {
    background: C(L.fog),
    hemiSky: C(L.hemi[0]), hemiGround: C(L.hemi[1]), hemiIntensity: L.hemi[2],
    sunColor: C(L.sunC), sunIntensity: L.sunI, sunPosition: sunDir.clone().multiplyScalar(20),
    rimColor: C("#a8c8ff"), rimIntensity: 0.8,
    exposure: L.exposure, bloom: 0.24, vignette: 0.34, envIntensity: L.envI, probeY: 1.5, shadowExtent: 4.2,
    cine: cineDefaults({ fogColor: C(L.fog), fogSun: C(L.fogSun), fogDensity: L.fogD, fogFalloff: 0.022, fogStart: 10, fogMax: 0.95, shaft: wood ? 0.5 : 0.22, shaftColor: C(L.sunC), shaftDist: 60, shaftFalloff: 0.1, gobo: wood ? 2 : 0, goboScale: 0.32, goboSurface: 0, phase: 0.72, dof: 0.0085, dofRange: 0.3, contrast: 1.1, saturation: 1.08, shadowTint: new THREE.Color(0.95, 0.98, 1.08), highTint: new THREE.Color(1.03, 1.0, 0.95) }),
    update(t) {
      setFloraTime(t);
      g1.uniforms.uTime.value = t;
      g2.uniforms.uTime.value = t;
      birdT.value = t;
      (dome.material as THREE.ShaderMaterial).uniforms.uTime.value = t;
      dust.update(t, 0.6, 0);
      for (const h of herd) {
        const s = ((t * 0.55 + h.o + 20) % 110) - 55;
        const base = V(-26, 0, -58), dir = V(0.92, 0, -0.38);
        const p = base.clone().addScaledVector(dir, s).add(V(h.z * 0.4, 0, h.z));
        h.e.group.position.set(p.x, height(p.x, p.z), p.z);
        h.e.group.rotation.y = Math.atan2(-dir.z, dir.x);
        h.e.walk((t * 0.3 / Math.sqrt(h.s) + h.r) % 1, t + h.r * 9);
      }
      const bs = ((t * 4 + 60) % 260) - 130;
      bd.forEach((b, i) => {
        bo.position.set(-bs + b.x * 0.4 + b.z, 34 + Math.sin(t * 0.5 + b.j) * 0.8, -95 + b.x);
        bo.rotation.y = -Math.PI / 2;
        bo.updateMatrix();
        birds.setMatrixAt(i, bo.matrix);
      });
      birds.instanceMatrix.needsUpdate = true;
      for (const q of plume) {
        const ph = (t * 0.012 + q.ph) % 1;
        q.s.position.set(-190 + ph * 120 + Math.sin(q.ph * 40) * 14 * ph, 94 + ph * 120 + Math.sin(q.ph * 70) * 8, -330 - ph * 20);
        q.s.scale.setScalar(22 + ph * 120);
        q.s.material.opacity = 0.42 * Math.sin(Math.PI * Math.min(1, ph * 1.05)) ** 0.7;
      }
    },
  });
}

// ===========================================================================
// 洞穴：火光、壁画与洞口外的星夜

/** 壁画：反喷手印、野猪、鹿群与赭石刻纹（取意苏拉威西与非洲中石器时代遗存） */
function caveArt() {
  const c = document.createElement("canvas");
  c.width = 2048;
  c.height = 1024;
  const g = c.getContext("2d")!;
  const rand = rng(12);
  const spray = (x: number, y: number, r: number, color: string, n: number) => {
    g.fillStyle = color;
    for (let i = 0; i < n; i++) {
      const a = rand() * 6.28, d = Math.pow(rand(), 0.55) * r;
      g.globalAlpha = (0.05 + rand() * 0.12) * (1 - (d / r) * 0.6);
      g.beginPath();
      g.arc(x + Math.cos(a) * d, y + Math.sin(a) * d, 1 + rand() * 4, 0, 6.28);
      g.fill();
    }
  };
  const hand = (x: number, y: number, s: number, rot: number, color: string) => {
    spray(x, y - 20 * s, 150 * s, color, 5200);
    g.save();
    g.globalCompositeOperation = "destination-out";
    g.globalAlpha = 0.92;
    g.translate(x, y);
    g.rotate(rot);
    g.scale(s * 2, s * 2);
    g.beginPath();
    g.ellipse(0, 4, 19, 23, 0, 0, 6.28);
    g.fill();
    for (const [fx, fy, L, a, w] of [[-17, 2, 30, -0.95, 9], [-12, -14, 38, -0.22, 8.5], [-3, -18, 43, -0.04, 8.5], [6, -17, 39, 0.12, 8.5], [14, -11, 30, 0.32, 7.5]]) {
      g.save();
      g.translate(fx, fy);
      g.rotate(a);
      g.beginPath();
      g.roundRect(-w / 2, -L, w, L + 8, w / 2);
      g.fill();
      g.restore();
    }
    g.beginPath();
    g.roundRect(-11, 18, 22, 40, 8);
    g.fill();
    g.restore();
  };
  hand(230, 330, 1.05, -0.2, "#a8341a");
  hand(470, 230, 0.95, 0.12, "#b8481e");
  hand(380, 600, 1.0, -0.35, "#9c2c16");
  hand(1800, 720, 1.0, 0.3, "#a8341a");
  hand(1640, 860, 0.8, -0.1, "#7a2a18");
  const stroke = (pts: number[][], w: number, col: string, al: number, fill?: number) => {
    g.strokeStyle = g.fillStyle = col;
    g.lineCap = g.lineJoin = "round";
    g.beginPath();
    g.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length - 1; i++) g.quadraticCurveTo(pts[i][0], pts[i][1], (pts[i][0] + pts[i + 1][0]) / 2, (pts[i][1] + pts[i + 1][1]) / 2);
    g.lineTo(pts[pts.length - 1][0], pts[pts.length - 1][1]);
    if (fill) {
      g.globalAlpha = fill;
      g.fill();
    }
    g.globalAlpha = al;
    g.lineWidth = w;
    g.stroke();
  };
  // 野猪
  stroke([[720, 470], [760, 350], [900, 300], [1080, 290], [1200, 330], [1290, 400], [1380, 470], [1420, 520], [1370, 545], [1280, 540], [1180, 570], [1000, 585], [850, 570], [760, 560], [720, 470]], 13, "#8c2a12", 0.9, 0.42);
  for (const [x, d, l] of [[815, -14, 150], [880, 10, 160], [1140, -10, 155], [1210, 16, 150]]) stroke([[x, 555], [x + d, 640], [x + d * 0.4, 555 + l]], 17, "#8c2a12", 0.85);
  for (let i = 0; i < 26; i++) stroke([[800 + i * 17, 340 - Math.sin((i / 25) * 3) * 48], [805 + i * 17, 322 - Math.sin((i / 25) * 3) * 50], [812 + i * 17, 296 - Math.sin((i / 25) * 3) * 52]], 5, "#7a2410", 0.8);
  stroke([[1330, 505], [1345, 480], [1372, 470]], 8, "#e8d8b8", 0.8);
  // 奔鹿与猎人
  const deer = (x: number, y: number, s: number, col: string) => {
    const P = (a: number[][]) => a.map(([u, v]) => [x + u * s, y + v * s]);
    stroke(P([[0, 0], [30, -26], [90, -28], [130, -8], [128, 14], [80, 20], [20, 22], [0, 0]]), 6 * s, col, 0.9, 0.5);
    stroke(P([[125, -6], [150, -42], [172, -48]]), 11 * s, col, 0.9);
    for (const [a, b] of [[10, -30], [24, -6], [108, 22], [122, 46]]) stroke(P([[a, 10], [a + b * 0.4, 40], [a + b, 70]]), 6 * s, col, 0.9);
    stroke(P([[152, -46], [146, -78], [168, -104]]), 4 * s, col, 0.9);
    stroke(P([[156, -48], [172, -74], [196, -90]]), 4 * s, col, 0.9);
  };
  deer(700, 150, 0.95, "#5a1c10");
  deer(960, 130, 0.8, "#6a2414");
  deer(1180, 165, 0.85, "#5a1c10");
  const man = (x: number, y: number, s: number) => {
    const P = (a: number[][]) => a.map(([u, v]) => [x + u * s, y + v * s]);
    g.fillStyle = "#3a120a";
    g.globalAlpha = 0.9;
    g.beginPath();
    g.arc(x, y - 52 * s, 10 * s, 0, 6.28);
    g.fill();
    stroke(P([[0, -42], [2, -10], [0, 0]]), 9 * s, "#3a120a", 0.9);
    stroke(P([[0, 0], [-12, 26], [-24, 50]]), 6 * s, "#3a120a", 0.9);
    stroke(P([[0, 0], [16, 24], [18, 52]]), 6 * s, "#3a120a", 0.9);
    stroke(P([[0, -36], [-22, -40], [-34, -58]]), 5 * s, "#3a120a", 0.9);
    stroke(P([[0, -36], [22, -30], [32, -20]]), 5 * s, "#3a120a", 0.9);
    stroke(P([[-74, -46], [-34, -58], [20, -72]]), 3 * s, "#3a120a", 0.9);
  };
  man(1560, 330, 1.1);
  man(1660, 300, 1);
  man(1745, 345, 1.05);
  // 交叉刻纹与圆点列
  for (let i = 0; i < 9; i++) {
    stroke([[640 + i * 34, 800], [680 + i * 34, 850], [720 + i * 34, 910]], 5, "#5a2a18", 0.7);
    stroke([[720 + i * 34, 800], [680 + i * 34, 850], [640 + i * 34, 910]], 5, "#5a2a18", 0.7);
  }
  for (let i = 0; i < 17; i++) spray(1090 + i * 30, 780 + Math.sin(i * 0.7) * 18, 15, "#b04018", 160);
  // 岁月侵蚀
  g.globalCompositeOperation = "destination-out";
  for (let i = 0; i < 5200; i++) {
    g.globalAlpha = rand() * 0.42;
    g.beginPath();
    g.arc(rand() * 2048, rand() * 1024, rand() * 4.5, 0, 6.28);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function flameMaterial(seed: number) {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    uniforms: { uNoiseTex: NOISE_TEX, uTime: { value: 0 }, uSeed: { value: seed } },
    vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv = uv;
      // 始终朝向相机的竖直火舌
      vec3 c = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz; vec3 toC = cameraPosition - c; toC.y = 0.0; toC = normalize(toC);
      vec3 r = normalize(cross(vec3(0.0, 1.0, 0.0), toC));
      vec3 w = c + r * position.x + vec3(0.0, position.y, 0.0);
      gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0); }`,
    fragmentShader: `${GLSL_NOISE} uniform float uTime, uSeed; varying vec2 vUv;
      void main(){ vec2 uv = vUv; uv.x = (uv.x - 0.5) * 2.0;
        float n = fbm3(vec3(uv.x * 1.7, uv.y * 2.0 - uTime * 2.1, uSeed + uTime * 0.35));
        float n2 = fbm3(vec3(uv.x * 4.2, uv.y * 4.0 - uTime * 3.4, uSeed * 2.0));
        uv.x += (n - 0.5) * 0.95 * uv.y;
        float w = mix(0.62, 0.02, pow(uv.y, 0.75));
        float s = 1.0 - smoothstep(w * 0.25, w, abs(uv.x));
        s *= smoothstep(1.0, 0.2, uv.y + (n2 - 0.4) * 0.85) * smoothstep(0.0, 0.06, uv.y);
        vec3 c = mix(vec3(1.0, 0.14, 0.01), vec3(1.0, 0.52, 0.12), smoothstep(0.1, 0.55, s));
        c = mix(c, vec3(1.0, 0.9, 0.55), smoothstep(0.55, 1.0, s) * (1.0 - uv.y * 0.6));
        gl_FragColor = vec4(c * s * 3.2, s); }`,
  });
}

export async function buildCave(): Promise<EnvScene> {
  const g = new THREE.Group();
  const noise = new Noise3(41), rand = rng(3);
  const mouth = V(-0.97, 0.1, -0.12).normalize();
  const sky: SkyOptions = { top: "#050a20", horizon: "#24457e", bottom: "#0c1424", sunDir: V(-0.9, 0.2, 0.3), sunColor: "#8ab8ff", sunGlow: 0.35, stars: 1.8, clouds: 0.2, cloudColor: "#6a88c0", cloudShade: "#24345c", sunSize: 0.99999, gain: 1.2 };
  const dome = skyDome(sky);
  g.add(dome);
  // 洞壁：高分辨率球壳按岩层、裂隙与垂幕置换；洞口方向直接剔除三角形
  const R = 7.6;
  const geo = new THREE.SphereGeometry(R, 380, 200);
  const p = geo.attributes.position as THREE.BufferAttribute;
  const v = V(0, 0, 0);
  const cut = new Float32Array(p.count);
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const d = v.clone().normalize();
    const a = Math.atan2(d.z, d.x);
    const strata = Math.sin(d.y * 26 + noise.fbm(d.x * 2, d.y * 2, d.z * 2, 2) * 7) * 0.014;
    let r = R * (1 + noise.fbm(d.x * 1.9, d.y * 1.9, d.z * 1.9, 5) * 0.34 + (noise.ridged(d.x * 5, d.y * 3, d.z * 5, 4) - 0.5) * 0.12 + noise.fbm(d.x * 19, d.y * 19, d.z * 19, 3) * 0.018 + strata);
    // 顶部的钟乳垂幕
    if (d.y > 0.35) r *= 1 - THREE.MathUtils.smoothstep(d.y, 0.35, 0.8) * Math.pow(noise.ridged(d.x * 7, 1, d.z * 7, 2), 4) * 0.22;
    void a;
    const m = d.dot(mouth) + noise.fbm(d.x * 4, d.y * 4, d.z * 4, 3) * 0.12;
    cut[i] = m;
    v.copy(d).multiplyScalar(r);
    v.y = v.y * 0.66 + 1.3;
    p.setXYZ(i, v.x, v.y, v.z);
    if (i % 26000 === 0) await tick();
  }
  const idx = geo.index!.array, keep: number[] = [];
  for (let i = 0; i < idx.length; i += 3) if (!(cut[idx[i]] > 0.92 && cut[idx[i + 1]] > 0.92 && cut[idx[i + 2]] > 0.92)) keep.push(idx[i], idx[i + 1], idx[i + 2]);
  geo.setIndex(keep);
  geo.setAttribute("aCut", new THREE.BufferAttribute(cut, 1));
  geo.computeVertexNormals();
  const wallMat = rockMaterial("#b09a80", { detailFreq: 1.7, detail: 1.4, roughness: 0.82, alt: "#7a6858", altAmount: 0.45 });
  wallMat.side = THREE.BackSide;
  // 洞口边缘逐像素裁切，得到自然的岩石轮廓而不是锯齿
  const wprev = wallMat.onBeforeCompile;
  wallMat.customProgramCacheKey = () => "cavewall";
  wallMat.onBeforeCompile = (sh, r) => {
    wprev.call(wallMat, sh, r);
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nattribute float aCut; varying float vCut;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvCut = aCut;");
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vCut;").replace("#include <color_fragment>", "if (vCut + (fbm3(vWp * 1.7) - 0.5) * 0.05 > 0.88) discard;\n#include <color_fragment>");
  };
  const wall = new THREE.Mesh(geo, wallMat);
  wall.receiveShadow = true;
  wall.frustumCulled = false;
  g.add(wall);
  const fireAt = V(1.75, 0, 1.0);
  const height = (x: number, z: number) => noise.fbm(x * 0.45, 1, z * 0.45, 3) * 0.16 * THREE.MathUtils.smoothstep(Math.hypot(x, z), 1.6, 4) + THREE.MathUtils.smoothstep(Math.hypot(x, z), 5, 9) * 1.1 * (x * mouth.x + z * mouth.z > 4 ? 0.1 : 1) + noise.fbm(x * 2, 3, z * 2, 2) * 0.02 + THREE.MathUtils.smoothstep(Math.hypot(x, z), 16, 60) * (2.5 + noise.fbm(x * 0.05, 5, z * 0.05, 4) * 13);
  g.add(terrain({
    size: 130, res: 240, height, kind: "soil", detail: 1.2, detailFreq: 3.4,
    color: (x, z) => {
      const c = C("#7a5f46").lerp(C("#5c4634"), noise.fbm(x * 0.4, 3, z * 0.4, 3) * 0.5 + 0.5);
      return c.lerp(C("#2c2624"), Math.max(0, 1 - Math.hypot(x - fireAt.x, z - fireAt.z) / 1.3) * 0.85);
    },
  }));
  await tick();
  const rm = rockMaterial("#80684f", { detailFreq: 2.6 });
  rocks(g, rm, 60, rand, 3, 7.8, 0.06, 0.75, height, 91, (x, z) => Math.hypot(x, z) < 5 || Math.hypot(x + 2.4, z) < 5 || Math.hypot(x - 1.75, z - 1) < 1.1);
  // 壁画：贴合起伏的洞壁
  const artDir = V(-0.36, 0, -0.93).normalize();
  const right = V(-artDir.z, 0, artDir.x);
  const ag = new THREE.PlaneGeometry(7.4, 3.7, 110, 56);
  const ap = ag.attributes.position as THREE.BufferAttribute;
  const ray = new THREE.Raycaster();
  wall.updateMatrixWorld();
  // 用较粗的射线网格采样墙面，再双线性插值，避免逐点求交过慢
  const gx = 17, gy = 9, samp: number[] = [];
  for (let j = 0; j < gy; j++) {
    for (let i = 0; i < gx; i++) {
      const o = V(0, 0.55 + (j / (gy - 1)) * 3.7, 0).addScaledVector(right, (i / (gx - 1) - 0.5) * 7.4);
      ray.set(o, artDir);
      samp.push(ray.intersectObject(wall)[0]?.distance ?? 7);
    }
    if (j % 4 === 3) await tick();
  }
  for (let i = 0; i < ap.count; i++) {
    const u = ap.getX(i) / 7.4 + 0.5, w = ap.getY(i) / 3.7 + 0.5;
    const fx = THREE.MathUtils.clamp(u * (gx - 1), 0, gx - 1.001), fy = THREE.MathUtils.clamp(w * (gy - 1), 0, gy - 1.001), ix = Math.floor(fx), iy = Math.floor(fy), a = fx - ix, b = fy - iy;
    const S = (x: number, y: number) => samp[y * gx + x];
    const d = (S(ix, iy) * (1 - a) + S(ix + 1, iy) * a) * (1 - b) + (S(ix, iy + 1) * (1 - a) + S(ix + 1, iy + 1) * a) * b - 0.09;
    const q = V(0, 0.55 + w * 3.7, 0).addScaledVector(right, (u - 0.5) * 7.4).addScaledVector(artDir, d);
    ap.setXYZ(i, q.x, q.y, q.z);
  }
  ag.computeVertexNormals();
  const artM = new THREE.MeshStandardMaterial({ map: caveArt(), transparent: true, roughness: 0.95, side: THREE.DoubleSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 });
  const art = new THREE.Mesh(ag, artM);
  art.receiveShadow = true;
  art.renderOrder = 1;
  g.add(art);
  // 火塘
  const fire = new THREE.Group();
  fire.position.copy(fireAt);
  const char = new THREE.MeshStandardMaterial({ color: "#1c1410", roughness: 1 });
  char.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = ft;
    sh.uniforms.uNoiseTex = NOISE_TEX;
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vO;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvO = position;");
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", `#include <common>\n${GLSL_NOISE}\nvarying vec3 vO; uniform float uTime;`).replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
{ vec2 v = voronoi3(vO * vec3(26.0, 11.0, 26.0)).xy; float cr = 1.0 - smoothstep(0.0, 0.16, v.y - v.x);
  float h = smoothstep(0.3, 0.7, fbm3(vO * 6.0 + vec3(0.0, uTime * 0.25, 0.0)));
  totalEmissiveRadiance += vec3(1.0, 0.24, 0.03) * (cr * 5.0 + 0.4) * h * smoothstep(-0.1, 0.4, vO.y); }`);
  };
  const ft = { value: 0 };
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * 6.283;
    const lgeo = new THREE.CylinderGeometry(0.035 + rand() * 0.015, 0.055, 0.78, 12, 6);
    const l = new THREE.Mesh(lgeo, char);
    l.position.set(Math.cos(a) * 0.2, 0.17, Math.sin(a) * 0.2);
    l.quaternion.setFromUnitVectors(Y, V(-Math.cos(a) * 0.75, 0.62, -Math.sin(a) * 0.75).normalize());
    l.castShadow = false;
    fire.add(l);
  }
  const sg = rockGeometry(1, 72, 0.8);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * 6.283, s = new THREE.Mesh(sg, rm);
    s.position.set(Math.cos(a) * 0.52, 0.03, Math.sin(a) * 0.52);
    s.scale.setScalar(0.1 + rand() * 0.05);
    s.rotation.set(rand(), rand() * 6, rand());
    s.receiveShadow = true;
    fire.add(s);
  }
  const bed = new THREE.Mesh(new THREE.CircleGeometry(0.42, 32), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { uNoiseTex: NOISE_TEX, uTime: ft }, vertexShader: `varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`, fragmentShader: `${GLSL_NOISE} varying vec2 vP; uniform float uTime; void main(){ float n = fbm3(vec3(vP * 16.0, uTime * 0.2)); float r = length(vP) / 0.42; float k = smoothstep(0.42, 0.7, n) * (1.0 - r); gl_FragColor = vec4(mix(vec3(0.9, 0.12, 0.01), vec3(1.0, 0.6, 0.2), k) * k * 6.0, (1.0 - r)); }` }));
  bed.rotation.x = -Math.PI / 2;
  bed.position.y = 0.045;
  fire.add(bed);
  const flames: THREE.ShaderMaterial[] = [];
  for (let i = 0; i < 6; i++) {
    const m = flameMaterial(i * 3.7), k = i / 5;
    flames.push(m);
    const f = new THREE.Mesh(new THREE.PlaneGeometry(0.62 - k * 0.26, 1.05 - k * 0.45).translate(0, (1.05 - k * 0.45) / 2, 0), m);
    f.position.set((rand() - 0.5) * 0.28, 0.06, (rand() - 0.5) * 0.28);
    fire.add(f);
  }
  const light = new THREE.PointLight("#ffb880", 24, 18, 1.55);
  light.position.set(0, 0.85, 0);
  light.castShadow = true;
  light.shadow.mapSize.set(1024, 1024);
  light.shadow.bias = -0.002;
  light.shadow.normalBias = 0.02;
  light.shadow.radius = 4;
  light.shadow.camera.near = 0.15;
  fire.add(light);
  const sparks = motes(110, V(0.7, 3.2, 0.7), V(0, 1.7, 0), "#ffa040", 0.02, 1, 5);
  fire.add(sparks.points);
  const smoke = Array.from({ length: 16 }, (_, i) => {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: softSprite(), color: "#a87850", transparent: true, opacity: 0.1, depthWrite: false }));
    fire.add(s);
    return { s, ph: i / 16 };
  });
  g.add(fire);
  // 生活痕迹：兽骨、赭石、石片
  const boneM = new THREE.MeshPhysicalMaterial({ color: "#d8c8a4", roughness: 0.55 });
  for (let i = 0; i < 9; i++) {
    const b = new THREE.Group(), L = 0.16 + rand() * 0.14;
    const shaft = new THREE.Mesh(new THREE.CapsuleGeometry(0.012, L, 5, 10), boneM);
    b.add(shaft);
    for (const e of [1, -1]) for (const s of [1, -1]) {
      const k = new THREE.Mesh(new THREE.SphereGeometry(0.018, 10, 8), boneM);
      k.position.set(s * 0.011, (e * L) / 2 + e * 0.012, 0);
      k.castShadow = true;
      b.add(k);
    }
    shaft.castShadow = true;
    b.rotation.set(Math.PI / 2, 0, rand() * 6);
    const x = 1 + rand() * 1.9, z = 1.9 + rand() * 1.1;
    b.position.set(x, height(x, z) + 0.02, z);
    g.add(b);
  }
  const dust = motes(320, V(11, 4, 11), V(0, 2, 0), "#ffc890", 0.018, 0.7, 2);
  g.add(dust.points);
  return envDefaults(g, {
    background: C("#0c1530"),
    hemiSky: C("#8a9cc0"), hemiGround: C("#8a6a50"), hemiIntensity: 0.32,
    sunColor: C("#a8c4ff"), sunIntensity: 1.9, sunPosition: V(-14, 7.5, -3.6),
    rimColor: C("#ff9a50"), rimIntensity: 0.0,
    exposure: 1.12, bloom: 0.4, vignette: 0.42, envIntensity: 0.55, probeY: 1.7, shadowExtent: 5,
    cine: cineDefaults({ fogColor: C("#1a1a2c"), fogSun: C("#5a80d0"), fogDensity: 0.006, fogStart: 6, shaft: 0.28, shaftColor: C("#7aa0f0"), shaftDist: 26, phase: 0.45, dof: 0.008, dofRange: 0.32, contrast: 1.1, saturation: 0.98, shadowTint: new THREE.Color(0.96, 0.98, 1.07), highTint: new THREE.Color(1.03, 1.0, 0.95) }),
    update(t) {
      ft.value = t;
      flames.forEach((m) => (m.uniforms.uTime.value = t));
      (dome.material as THREE.ShaderMaterial).uniforms.uTime.value = t;
      const fl = Math.sin(t * 11) * 0.5 + Math.sin(t * 23.7) * 0.32 + Math.sin(t * 4.3) * 0.6;
      light.intensity = 24 + fl * 2.6;
      light.position.set(Math.sin(t * 7) * 0.04, 0.85 + Math.sin(t * 9) * 0.03, Math.cos(t * 8) * 0.04);
      sparks.update(t, 0.22, -0.8);
      for (const s of smoke) {
        const ph = (t * 0.1 + s.ph) % 1;
        s.s.position.set(Math.sin(ph * 9 + s.ph * 20) * 0.3 * ph, 0.9 + ph * 3.4, Math.cos(ph * 7) * 0.3 * ph);
        s.s.scale.setScalar(0.4 + ph * 2);
        s.s.material.opacity = 0.075 * Math.sin(ph * Math.PI);
      }
      dust.update(t, 0.35, 0.02);
    },
  });
}
void GOBO_GLSL;
