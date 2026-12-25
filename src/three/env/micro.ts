import * as THREE from "three";
import { Noise3 } from "../sculpt/noise";
import { rng } from "../util";
import { cineDefaults } from "../cine";
import { GLSL_NOISE, NOISE_TEX } from "../materials";
import { EnvScene, envDefaults, motes, tick } from "./common";

/** 显微世界：碱性热液喷口的矿物微孔、阳光照透的表层海水、寂静的深蓝水体 */

const C = (c: string) => new THREE.Color(c);

/** 流动的背景雾：多层噪声扭曲，带方向性的亮部 */
function fluidDome(o: { a: string; b: string; c: string; light: string; dir: THREE.Vector3; power: number; scale?: number }) {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: { uNoiseTex: NOISE_TEX, uA: { value: C(o.a) }, uB: { value: C(o.b) }, uC: { value: C(o.c) }, uL: { value: C(o.light) }, uD: { value: o.dir.clone().normalize() }, uP: { value: o.power }, uS: { value: o.scale ?? 1.4 }, uTime: { value: 0 } },
    vertexShader: `varying vec3 vD; void main(){ vD = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }`,
    fragmentShader: `${GLSL_NOISE}
      uniform vec3 uA, uB, uC, uL, uD; uniform float uP, uS, uTime; varying vec3 vD;
      void main(){
        vec3 d = normalize(vD);
        vec3 q = d * uS;
        float w = fbm3(q * 1.3 + vec3(0.0, uTime * 0.015, 2.0));
        float n = fbm3(q * 1.6 + w * 2.2 + vec3(uTime * 0.01, 0.0, 0.0));
        float m = fbm3(q * 4.0 - w * 1.5);
        vec3 col = mix(uA, uB, smoothstep(0.25, 0.7, n));
        col = mix(col, uC, smoothstep(0.55, 0.85, n * 0.7 + m * 0.3));
        float s = max(dot(d, uD), 0.0);
        col += uL * (pow(s, 3.0) * 0.35 + pow(s, 14.0) * 0.5) * uP * (0.6 + 0.8 * n);
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const m = new THREE.Mesh(new THREE.SphereGeometry(300, 40, 24), mat);
  m.renderOrder = -10;
  m.frustumCulled = false;
  return m;
}

/** 38 亿年前：细胞漂浮在碱性热液喷口的矿物微孔中，孔壁透出地热的微光 */
export async function buildVent(): Promise<EnvScene> {
  const g = new THREE.Group();
  const dome = fluidDome({ a: "#04070d", b: "#0a1a26", c: "#1a3038", light: "#ff8a3a", dir: new THREE.Vector3(-0.4, -0.7, -0.6), power: 0.7 });
  g.add(dome);
  const noise = new Noise3(17);
  const geo = new THREE.SphereGeometry(1, 360, 200);
  const p = geo.attributes.position as THREE.BufferAttribute;
  const glow = new Float32Array(p.count);
  const v = new THREE.Vector3();
  // 蜂窝状孔洞：球壳上的 Worley 噪声
  const rand = rng(4);
  const pts: THREE.Vector3[] = [];
  const N = 150;
  for (let i = 0; i < N; i++) {
    const y = 1 - (2 * (i + 0.5)) / N, r = Math.sqrt(1 - y * y), a = i * 2.39996;
    pts.push(new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r).add(new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).multiplyScalar(0.16)).normalize());
  }
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    const wx = v.x + noise.noise(v.x * 4, v.y * 4, v.z * 4) * 0.06, wy = v.y + noise.noise(v.y * 4, v.z * 4, v.x * 4) * 0.06, wz = v.z + noise.noise(v.z * 4, v.x * 4, v.y * 4) * 0.06;
    let d1 = 9, d2 = 9;
    for (const q of pts) {
      const d = (q.x - wx) ** 2 + (q.y - wy) ** 2 + (q.z - wz) ** 2;
      if (d < d1) {
        d2 = d1;
        d1 = d;
      } else if (d < d2) d2 = d;
    }
    const wall = Math.sqrt(d2) - Math.sqrt(d1);
    const pit = THREE.MathUtils.smoothstep(wall, 0.02, 0.13);
    const r = 13 * (1 + pit * 0.42 + noise.fbm(v.x * 3, v.y * 3, v.z * 3, 4) * 0.1 + noise.ridged(v.x * 9, v.y * 9, v.z * 9, 3) * 0.05);
    glow[i] = pit * THREE.MathUtils.clamp(0.75 - v.y * 0.9 + noise.fbm(v.x * 2, v.y * 2, v.z * 2, 2) * 0.9, 0, 1.4);
    p.setXYZ(i, v.x * r, v.y * r * 0.8 + 1.6, v.z * r);
    if (i % 24000 === 0) await tick();
  }
  geo.setAttribute("aGlow", new THREE.BufferAttribute(glow, 1));
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ color: "#5a4d44", roughness: 0.5, metalness: 0.25, side: THREE.BackSide });
  const u = { uTime: { value: 0 } };
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u, { uNoiseTex: NOISE_TEX });
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nattribute float aGlow; varying float vG; varying vec3 vP;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvG = aGlow; vP = position;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>\n${GLSL_NOISE}\nvarying float vG; varying vec3 vP; uniform float uTime;`)
      .replace("#include <color_fragment>", `#include <color_fragment>
{ float n = fbm3(vP * 1.4); float m = fbm3(vP * 6.0);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.42, 0.33, 0.12), smoothstep(0.5, 0.75, n) * 0.8);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.10, 0.17, 0.15), smoothstep(0.5, 0.7, m) * 0.6);
  diffuseColor.rgb *= 0.55 + 0.8 * m; }`)
      .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
{ float f = fbm3(vP * 0.8 + vec3(0.0, -uTime * 0.18, 0.0));
  float k = vG * vG * (0.35 + 1.1 * f);
  totalEmissiveRadiance += mix(vec3(0.9, 0.16, 0.02), vec3(1.0, 0.62, 0.22), smoothstep(0.3, 1.2, k)) * k * 0.62; }`);
  };
  const wallMesh = new THREE.Mesh(geo, mat);
  wallMesh.frustumCulled = false;
  g.add(wallMesh);
  const dust = motes(900, new THREE.Vector3(18, 13, 18), new THREE.Vector3(0, 2, 0), "#ffb070", 0.05, 0.9, 3);
  const cool = motes(500, new THREE.Vector3(16, 12, 16), new THREE.Vector3(0, 2, 0), "#7ad8d0", 0.035, 0.7, 9);
  g.add(dust.points, cool.points);
  return envDefaults(g, {
    background: C("#04070d"),
    hemiSky: C("#4a90a0"),
    hemiGround: C("#ff8a40"),
    hemiIntensity: 0.5,
    sunColor: C("#bfe8f0"),
    sunIntensity: 2.2,
    sunPosition: new THREE.Vector3(-6, 8, 4),
    rimColor: C("#ff7a2a"),
    rimIntensity: 2.6,
    envIntensity: 1.5,
    exposure: 1.0,
    bloom: 0.34,
    vignette: 0.5,
    aberration: 0.006,
    probeY: 1.6,
    cine: cineDefaults({ fogColor: C("#0c1c22"), fogSun: C("#ff9a50"), fogDensity: 0.022, fogStart: 7, dof: 0.014, dofRange: 0.32, ao: 0.4, contrast: 1.12, saturation: 1.1, shadowTint: new THREE.Color(0.94, 1.0, 1.06) }),
    update(t) {
      u.uTime.value = t;
      (dome.material as THREE.ShaderMaterial).uniforms.uTime.value = t;
      dust.update(t, 0.35, -0.22);
      cool.update(t, 0.3, -0.08);
    },
  });
}

/** 远处虚焦的同类：给显微画面以纵深 */
function ghosts(n: number, geo: THREE.BufferGeometry, color: string, rim: string, rand: () => number, r0: number, r1: number, s0: number, s1: number) {
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    uniforms: { uA: { value: C(color) }, uB: { value: C(rim) } },
    vertexShader: `varying vec3 vN, vV; void main(){ vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * mat3(instanceMatrix) * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform vec3 uA, uB; varying vec3 vN, vV; void main(){ float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.0); gl_FragColor = vec4(uA * 0.10 + uB * f * 0.55, 1.0); }`,
  });
  const m = new THREE.InstancedMesh(geo, mat, n);
  const data = Array.from({ length: n }, () => {
    const a = rand() * 6.28, r = r0 + rand() * (r1 - r0);
    return { p: new THREE.Vector3(Math.cos(a) * r, (rand() - 0.35) * r * 0.75 + 2, Math.sin(a) * r), e: new THREE.Euler(rand() * 6, rand() * 6, rand() * 6), s: s0 + rand() * (s1 - s0), ph: rand() * 9 };
  });
  m.frustumCulled = false;
  const o = new THREE.Object3D();
  return {
    mesh: m,
    update(t: number) {
      data.forEach((d, i) => {
        o.position.copy(d.p);
        o.position.y += Math.sin(t * 0.22 + d.ph) * 0.7;
        o.position.x += Math.cos(t * 0.17 + d.ph) * 0.5;
        o.rotation.set(d.e.x + t * 0.04, d.e.y + t * 0.03, d.e.z);
        o.scale.setScalar(d.s);
        o.updateMatrix();
        m.setMatrixAt(i, o.matrix);
      });
      m.instanceMatrix.needsUpdate = true;
    },
  };
}

/** 27 亿年前的表层海水：阳光穿透，光合作用的舞台 */
export async function buildSunlit(): Promise<EnvScene> {
  const g = new THREE.Group();
  const sun = new THREE.Vector3(-0.35, 1, -0.5).normalize();
  const dome = fluidDome({ a: "#032a33", b: "#0b5a5c", c: "#2a8a78", light: "#f4ffc8", dir: sun, power: 1.5, scale: 1.1 });
  g.add(dome);
  const rand = rng(8);
  const pts = Array.from({ length: 9 }, (_, i) => new THREE.Vector3((i - 4) * 0.9, Math.sin(i * 0.9) * 0.5, 0));
  const beads: THREE.BufferGeometry[] = [];
  const fil = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 120, 0.4, 14);
  const fp = fil.attributes.position as THREE.BufferAttribute;
  const curve = new THREE.CatmullRomCurve3(pts);
  const c = new THREE.Vector3();
  for (let i = 0; i < fp.count; i++) {
    const t = Math.floor(i / 15) / 120;
    curve.getPointAt(Math.min(1, t), c);
    const k = 0.45 + 0.55 * Math.sqrt(Math.abs(Math.sin(t * Math.PI * 9)));
    fp.setXYZ(i, c.x + (fp.getX(i) - c.x) * k, c.y + (fp.getY(i) - c.y) * k, c.z + (fp.getZ(i) - c.z) * k);
  }
  fil.computeVertexNormals();
  void beads;
  const far = ghosts(16, fil, "#2a9a70", "#a8ffd0", rand, 11, 30, 0.8, 2.2);
  g.add(far.mesh);
  const dust = motes(900, new THREE.Vector3(22, 14, 22), new THREE.Vector3(0, 2, 0), "#e8ffd0", 0.04, 0.8, 3);
  g.add(dust.points);
  return envDefaults(g, {
    background: C("#0b5a5c"),
    hemiSky: C("#d8ffe0"),
    hemiGround: C("#0a3a40"),
    hemiIntensity: 0.7,
    sunColor: C("#f8ffd8"),
    sunIntensity: 3.6,
    sunPosition: sun.clone().multiplyScalar(20),
    rimColor: C("#8affd8"),
    rimIntensity: 1.2,
    envIntensity: 1.25,
    exposure: 1.05,
    bloom: 0.42,
    vignette: 0.42,
    aberration: 0.006,
    probeY: 1.8,
    cine: cineDefaults({ fogColor: C("#0b5a5c"), fogDensity: 0.01, fogStart: 8, shaft: 0.85, shaftColor: C("#d8ffc0"), shaftDist: 26, gobo: 1, goboScale: 1.1, goboSurface: 0.7, phase: 0.5, dof: 0.013, dofRange: 0.3, ao: 0.4, contrast: 1.1, saturation: 1.1 }),
    update(t) {
      (dome.material as THREE.ShaderMaterial).uniforms.uTime.value = t;
      far.update(t);
      dust.update(t, 0.35, -0.06);
    },
  });
}

/** 真核细胞：更深、更静的蓝 */
export async function buildMicro(): Promise<EnvScene> {
  const g = new THREE.Group();
  const dome = fluidDome({ a: "#050818", b: "#101c4a", c: "#3a2a6a", light: "#7ab8ff", dir: new THREE.Vector3(-0.5, 0.6, -0.6), power: 1.2, scale: 1.2 });
  g.add(dome);
  const rand = rng(21);
  const cell = new THREE.SphereGeometry(1, 40, 28);
  const n = new Noise3(6);
  const cp = cell.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < cp.count; i++) {
    const k = 1 + n.fbm(cp.getX(i) * 1.2, cp.getY(i) * 1.2, cp.getZ(i) * 1.2, 2) * 0.35;
    cp.setXYZ(i, cp.getX(i) * k, cp.getY(i) * k, cp.getZ(i) * k);
  }
  cell.computeVertexNormals();
  const far = ghosts(18, cell, "#2a50b0", "#9ac8ff", rand, 11, 34, 1.4, 4);
  const rods = ghosts(26, new THREE.CapsuleGeometry(0.3, 0.9, 6, 14), "#b0602a", "#ffc890", rand, 8, 24, 0.4, 0.9);
  g.add(far.mesh, rods.mesh);
  const dust = motes(1000, new THREE.Vector3(22, 14, 22), new THREE.Vector3(0, 2.4, 0), "#a8c8ff", 0.04, 0.8, 3);
  g.add(dust.points);
  return envDefaults(g, {
    background: C("#101c4a"),
    hemiSky: C("#a8c8ff"),
    hemiGround: C("#2a1a50"),
    hemiIntensity: 0.8,
    sunColor: C("#e0ecff"),
    sunIntensity: 3,
    sunPosition: new THREE.Vector3(-7, 9, 3),
    rimColor: C("#c08aff"),
    rimIntensity: 2.2,
    envIntensity: 1.4,
    exposure: 1.1,
    bloom: 0.45,
    vignette: 0.48,
    aberration: 0.006,
    probeY: 2.4,
    cine: cineDefaults({ fogColor: C("#101c4a"), fogDensity: 0.01, fogStart: 9, dof: 0.013, dofRange: 0.34, ao: 0.4, contrast: 1.12, saturation: 1.12 }),
    update(t) {
      (dome.material as THREE.ShaderMaterial).uniforms.uTime.value = t;
      far.update(t);
      rods.update(t * 1.6);
      dust.update(t, 0.35, -0.04);
    },
  });
}
