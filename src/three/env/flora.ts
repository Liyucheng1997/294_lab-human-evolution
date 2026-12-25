import * as THREE from "three";
import { rng } from "../util";
import { branchTree, mergeGeos, barkMaterial } from "./common";

/**
 * 植物工具箱：叶片贴图（画布绘制）、透光叶材质、弯曲的羽叶、
 * 以及各地质时代的代表植物：鳞木、芦木、树蕨、苏铁、针叶树、阔叶树、海藻。
 */

const shade = (col: THREE.Color, k: number, warm = 0) => {
  const c = col.clone().convertLinearToSRGB();
  return `rgb(${Math.min(255, (c.r * k + warm * 0.12) * 255) | 0},${Math.min(255, (c.g * k + warm * 0.05) * 255) | 0},${Math.min(255, c.b * k * 255) | 0})`;
};

export type LeafKind = "acacia" | "broad" | "fern" | "conifer" | "cycad" | "jungle" | "kelp";

const texCache = new Map<string, THREE.Texture>();

/** 叶片贴图：底色铺满（避免 mipmap 黑边），透明度单独决定轮廓 */
export function leafTexture(kind: LeafKind, hue: string, seed = 1) {
  const key = `${kind}${hue}${seed}`;
  const hit = texCache.get(key);
  if (hit) return hit;
  const W = kind === "fern" || kind === "cycad" || kind === "kelp" ? 512 : 1024, H = 1024;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const g = c.getContext("2d")!;
  const rand = rng(seed * 97 + 5);
  const col = new THREE.Color(hue);
  /** 单片叶：叶脉 + 两侧明暗 */
  const leaf = (x: number, y: number, a: number, L: number, w: number, k: number, warm = 0, tip = 0.5) => {
    g.save();
    g.translate(x, y);
    g.rotate(a);
    const path = (s: number) => {
      g.beginPath();
      g.moveTo(0, 0);
      g.bezierCurveTo(L * 0.25, -w * s, L * (0.55 + tip * 0.2), -w * s * 0.9, L, 0);
      g.bezierCurveTo(L * (0.55 + tip * 0.2), w * s * 0.9, L * 0.25, w * s, 0, 0);
    };
    path(1);
    const gr = g.createLinearGradient(0, -w, 0, w);
    gr.addColorStop(0, shade(col, k * 1.12, warm));
    gr.addColorStop(0.49, shade(col, k * 0.98, warm));
    gr.addColorStop(0.51, shade(col, k * 0.8, warm));
    gr.addColorStop(1, shade(col, k * 0.92, warm));
    g.fillStyle = gr;
    g.fill();
    if (w > 5) {
      g.strokeStyle = shade(col, k * 1.4, 0.3);
      g.lineWidth = Math.max(1, w * 0.07);
      g.beginPath();
      g.moveTo(0, 0);
      g.lineTo(L * 0.96, 0);
      g.stroke();
      if (w > 12) {
        g.globalAlpha = 0.35;
        g.lineWidth = Math.max(0.8, w * 0.03);
        for (let i = 1; i < 8; i++) {
          const t = i / 8;
          for (const s of [-1, 1]) {
            g.beginPath();
            g.moveTo(L * t, 0);
            g.lineTo(L * (t + 0.12), s * w * 0.62 * Math.sin(Math.PI * Math.min(1, t + 0.1)));
            g.stroke();
          }
        }
      }
    }
    g.restore();
  };
  const stem = (x0: number, y0: number, x1: number, y1: number, w: number) => {
    g.strokeStyle = shade(col, 0.55, 0.6);
    g.lineWidth = w;
    g.lineCap = "round";
    g.beginPath();
    g.moveTo(x0, y0);
    g.quadraticCurveTo((x0 + x1) / 2 + (rand() - 0.5) * 30, (y0 + y1) / 2 + (rand() - 0.5) * 30, x1, y1);
    g.stroke();
  };
  if (kind === "acacia") {
    for (let i = 0; i < 70; i++) {
      const cx = 512 + (rand() - 0.5) * 760, cy = 512 + (rand() - 0.5) * 760;
      if (Math.hypot(cx - 512, cy - 512) > 400) continue;
      const a = rand() * Math.PI * 2, L = 90 + rand() * 60;
      stem(cx, cy, cx + Math.cos(a) * L, cy + Math.sin(a) * L, 3);
      for (let k = 0; k < 16; k++) {
        const t = k / 15, px = cx + Math.cos(a) * L * t, py = cy + Math.sin(a) * L * t, kk = 0.75 + rand() * 0.5;
        for (const s of [-1, 1]) leaf(px, py, a + s * 1.25, 22, 5, kk);
      }
    }
  } else if (kind === "broad" || kind === "jungle") {
    const big = kind === "jungle";
    const n = big ? 15 : 20;
    for (let b = 0; b < n; b++) {
      const a0 = (b / n) * Math.PI * 2 + rand() * 0.5, R = 330 + rand() * 130;
      const x1 = 512 + Math.cos(a0) * R * 0.72, y1 = 512 + Math.sin(a0) * R * 0.72;
      stem(512, 512, x1, y1, 5);
      const m = big ? 6 : 10;
      for (let k = 1; k <= m; k++) {
        const t = k / m, px = 512 + (x1 - 512) * t, py = 512 + (y1 - 512) * t;
        for (const s of [-1, 1]) {
          const L = (big ? 150 : 82) * (0.75 + rand() * 0.45) * (1 - t * 0.25);
          leaf(px, py, a0 + s * (0.55 + rand() * 0.5), L, L * (big ? 0.2 : 0.24), 0.62 + rand() * 0.6, rand() < 0.12 ? 0.8 : 0.1, big ? 0.9 : 0.5);
        }
      }
    }
  } else if (kind === "fern" || kind === "cycad") {
    const fern = kind === "fern";
    stem(W / 2, H - 4, W / 2, 10, 7);
    const n = fern ? 34 : 60;
    for (let k = 0; k < n; k++) {
      const t = k / n, y = H - 90 - t * (H - 110);
      const env = fern ? Math.pow(Math.sin(Math.PI * Math.min(1, t * 0.93 + 0.12)), 0.75) : Math.pow(Math.sin(Math.PI * Math.min(1, t * 0.8 + 0.2)), 0.5);
      const L = (W / 2 - 12) * env * (0.94 + rand() * 0.08);
      for (const s of [-1, 1]) {
        const a = (s > 0 ? 0 : Math.PI) - s * (0.32 + t * 0.45);
        if (!fern) {
          leaf(W / 2, y, a, L, 5.5, 0.75 + rand() * 0.4, 0, 1);
          continue;
        }
        // 二回羽状：每根羽片上再排小羽片
        g.strokeStyle = shade(col, 0.6, 0.4);
        g.lineWidth = 2;
        g.beginPath();
        g.moveTo(W / 2, y);
        g.lineTo(W / 2 + Math.cos(a) * L, y + Math.sin(a) * L);
        g.stroke();
        const m = Math.max(4, Math.floor(L / 8));
        for (let q = 0; q < m; q++) {
          const u = q / m, px = W / 2 + Math.cos(a) * L * u, py = y + Math.sin(a) * L * u, l2 = 17 * (1 - u * 0.75) + 3, kk = 0.62 + rand() * 0.5;
          leaf(px, py, a - 1.05, l2, 4.4, kk);
          leaf(px, py, a + 1.05, l2, 4.4, kk * 0.9);
        }
      }
    }
  } else if (kind === "conifer") {
    const twig = (x: number, y: number, a: number, L: number, d: number) => {
      const x1 = x + Math.cos(a) * L, y1 = y + Math.sin(a) * L;
      stem(x, y, x1, y1, 2 + d * 2);
      const n = Math.floor(L / 5);
      for (let k = 0; k < n; k++) {
        const t = k / n, kk = 0.6 + rand() * 0.7;
        for (const s of [-1, 1]) leaf(x + (x1 - x) * t, y + (y1 - y) * t, a + s * (0.75 + rand() * 0.3), 20 + rand() * 10, 2.6, kk);
      }
      if (d > 0) for (let k = 0; k < 7; k++) twig(x + (x1 - x) * (0.12 + k * 0.125), y + (y1 - y) * (0.12 + k * 0.125), a + (k % 2 ? 0.85 : -0.85), L * (0.5 - k * 0.035), d - 1);
    };
    twig(512, 1000, -Math.PI / 2, 900, 1);
    twig(512, 700, -Math.PI / 2 - 0.6, 420, 1);
    twig(512, 700, -Math.PI / 2 + 0.6, 420, 1);
  } else {
    // 海藻：波浪边的带状叶
    const gr = g.createLinearGradient(0, 0, W, 0);
    gr.addColorStop(0, shade(col, 0.8));
    gr.addColorStop(0.5, shade(col, 1.25, 0.2));
    gr.addColorStop(1, shade(col, 0.7));
    g.fillStyle = gr;
    g.beginPath();
    for (let i = 0; i <= 100; i++) {
      const t = i / 100, w = W * 0.4 * Math.pow(Math.sin(Math.PI * Math.min(1, t * 0.95 + 0.04)), 0.45) + Math.sin(t * 40) * 4;
      g.lineTo(W / 2 - w, H - t * H);
    }
    for (let i = 100; i >= 0; i--) {
      const t = i / 100, w = W * 0.4 * Math.pow(Math.sin(Math.PI * Math.min(1, t * 0.95 + 0.04)), 0.45) + Math.sin(t * 34 + 1) * 4;
      g.lineTo(W / 2 + w, H - t * H);
    }
    g.fill();
    g.globalAlpha = 0.25;
    g.strokeStyle = shade(col, 1.7);
    for (let i = 0; i < 26; i++) {
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(W / 2 + (i - 13) * 4, H);
      g.quadraticCurveTo(W / 2 + (i - 13) * 18, H / 2, W / 2 + (i - 13) * 10, 0);
      g.stroke();
    }
  }
  // 把颜色向透明区外扩：先垫一层模糊放大的自身
  const img = g.getImageData(0, 0, W, H), d = img.data;
  const base = col.clone().convertLinearToSRGB();
  for (let i = 0; i < d.length; i += 4) {
    const a = d[i + 3] / 255;
    d[i] = d[i] * a + base.r * 200 * (1 - a);
    d[i + 1] = d[i + 1] * a + base.g * 200 * (1 - a);
    d[i + 2] = d[i + 2] * a + base.b * 200 * (1 - a);
  }
  const data = new Uint8Array(d.buffer.slice(0));
  const tex = new THREE.DataTexture(data, W, H, THREE.RGBAFormat);
  tex.flipY = true;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  texCache.set(key, tex);
  return tex;
}

export interface LeafMatOptions {
  color?: string;
  /** 透光颜色与强度：阳光从叶背照来时透出的黄绿 */
  trans?: number;
  transColor?: string;
  roughness?: number;
  /** 风 / 水流摆动幅度（局部 y 越高越大） */
  sway?: number;
  swayFreq?: number;
  gloss?: number;
}

const swayTime = { value: 0 };
export const setFloraTime = (t: number) => (swayTime.value = t);

export function leafMat(tex: THREE.Texture | null, o: LeafMatOptions = {}) {
  const m = new THREE.MeshStandardMaterial({ map: tex, alphaTest: tex ? 0.42 : 0, side: THREE.DoubleSide, roughness: o.roughness ?? 0.6, color: o.color ?? "#ffffff" });
  m.alphaToCoverage = !!tex;
  const u = {
    uTrans: { value: o.trans ?? 0.9 },
    uTransCol: { value: new THREE.Color(o.transColor ?? "#b8d858") },
    uSway: { value: o.sway ?? 0 },
    uSwayF: { value: o.swayFreq ?? 1.2 },
    uTime: swayTime,
  };
  m.customProgramCacheKey = () => "leaf2" + (tex ? "t" : "");
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nuniform float uTime, uSway, uSwayF;")
      .replace("#include <begin_vertex>", /* glsl */ `#include <begin_vertex>
#ifdef USE_INSTANCING
{
  vec3 ip = instanceMatrix[3].xyz;
  float s = length(instanceMatrix[1].xyz);
  float k = uv.y * uv.y * uSway / max(s, 0.001);
  transformed.x += sin(uTime * uSwayF + ip.x * 0.7 + ip.z * 0.4 + uv.y * 1.5) * k;
  transformed.z += cos(uTime * uSwayF * 0.83 + ip.z * 0.8 + uv.y * 1.8) * k;
}
#endif`);
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform float uTrans; uniform vec3 uTransCol;")
      .replace(
        "#include <lights_physical_pars_fragment>",
        THREE.ShaderChunk.lights_physical_pars_fragment.replace(
          "reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );",
          /* glsl */ `reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );
	float tnl = saturate(dot(-geometryNormal, directLight.direction) * 0.8 + 0.2);
	float fw = pow(saturate(dot(-geometryViewDir, directLight.direction)), 3.0);
	reflectedLight.directDiffuse += (tnl * (0.45 + fw * 1.6)) * directLight.color * material.diffuseColor * uTransCol * uTrans * RECIPROCAL_PI * 1.6;`,
        ),
      );
  };
  return m;
}

/** 弯曲的羽叶条带：根部在原点，向 +y 抽出再沿 +z 弯垂，截面呈浅 V 形 */
export function frondGeometry(arch = 0.9, width = 0.32, seg = 10, vee = 0.25) {
  const p: number[] = [], uv: number[] = [], idx: number[] = [];
  let y = 0, z = 0;
  const dl = 1 / seg;
  for (let i = 0; i <= seg; i++) {
    const t = i / seg;
    const a = arch * t * 1.7;
    const w = width * 0.5;
    for (const s of [-1, 0, 1]) {
      const lift = Math.abs(s) * w * vee;
      p.push(s * w, y + Math.sin(a) * lift, z - Math.cos(a) * -lift);
      uv.push(0.5 + s * 0.5, t);
    }
    y += Math.cos(a) * dl;
    z += Math.sin(a) * dl;
    if (i < seg) {
      const b = i * 3;
      idx.push(b, b + 1, b + 3, b + 1, b + 4, b + 3, b + 1, b + 2, b + 4, b + 2, b + 5, b + 4);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** 收集实例矩阵，最后一次性生成 InstancedMesh */
export class Batch {
  private ms: THREE.Matrix4[] = [];
  private cs: THREE.Color[] = [];
  constructor(private geo: THREE.BufferGeometry, private mat: THREE.Material, private shadow = true) {}
  add(p: THREE.Vector3, q: THREE.Quaternion, s: THREE.Vector3 | number, c?: THREE.Color) {
    this.ms.push(new THREE.Matrix4().compose(p, q, typeof s === "number" ? new THREE.Vector3(s, s, s) : s));
    this.cs.push(c ?? new THREE.Color(1, 1, 1));
  }
  get count() {
    return this.ms.length;
  }
  build() {
    const m = new THREE.InstancedMesh(this.geo, this.mat, Math.max(1, this.ms.length));
    m.count = this.ms.length;
    this.ms.forEach((x, i) => {
      m.setMatrixAt(i, x);
      m.setColorAt(i, this.cs[i]);
    });
    m.castShadow = this.shadow;
    m.receiveShadow = true;
    m.frustumCulled = false;
    return m;
  }
}

const Y = new THREE.Vector3(0, 1, 0);
const E = new THREE.Euler();

/** 一丛放射状羽叶（蕨、苏铁、树蕨冠） */
export function rosette(b: Batch, at: THREE.Vector3, n: number, len: number, rand: () => number, o: { tilt?: [number, number]; tint?: THREE.Color; var?: number; width?: number } = {}) {
  const [t0, t1] = o.tilt ?? [0.25, 0.9];
  const off = rand() * 6;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + off + (rand() - 0.5) * 0.4;
    const q = new THREE.Quaternion().setFromAxisAngle(Y, a).multiply(new THREE.Quaternion().setFromEuler(E.set(t0 + rand() * (t1 - t0), 0, (rand() - 0.5) * 0.35)));
    const L = len * (0.7 + rand() * 0.45);
    const v = 1 + (rand() - 0.5) * (o.var ?? 0.45);
    const c = new THREE.Color(v, v, v * 0.95);
    if (o.tint) c.multiply(o.tint);
    b.add(at, q, new THREE.Vector3(L * (o.width ?? 1), L, L), c);
  }
}

/** 带叶片卡的乔木 / 灌木；叶片卡随枝梢成团，法线朝外翻，明暗像一团真实树冠 */
export interface TreeOptions {
  kind: "acacia" | "broad";
  h: number;
  seed: number;
  cards?: number;
  depth?: number;
}
export function treeInto(group: THREE.Group, leaves: Batch, at: THREE.Vector3, rotY: number, bark: THREE.Material, o: TreeOptions) {
  const ac = o.kind === "acacia", h = o.h;
  const { geos, tips } = branchTree({
    seed: o.seed,
    trunkH: h * (ac ? 0.4 : 0.36),
    trunkR: h * (ac ? 0.026 : 0.034),
    depth: o.depth ?? (ac ? 4 : 4),
    spread: ac ? 1.2 : 0.95,
    up: ac ? 0.6 : 0.85,
    lenDecay: ac ? 0.7 : 0.7,
    children: 3,
    flatTop: ac,
  });
  const wood = new THREE.Mesh(mergeGeos(geos), bark);
  wood.position.copy(at);
  wood.rotation.y = rotY;
  wood.castShadow = wood.receiveShadow = true;
  group.add(wood);
  const rand = rng(o.seed * 7 + 1);
  const top = new THREE.Vector3();
  tips.forEach((t) => top.add(t.p));
  top.multiplyScalar(1 / tips.length);
  const R = new THREE.Quaternion().setFromAxisAngle(Y, rotY);
  const s = h * (ac ? 0.17 : 0.19);
  for (const t of tips) {
    for (let k = 0; k < (o.cards ?? (ac ? 3 : 4)); k++) {
      const p = t.p.clone().add(new THREE.Vector3((rand() - 0.5) * s, (rand() - 0.3) * s * (ac ? 0.25 : 0.7), (rand() - 0.5) * s));
      const out = p.clone().sub(top).normalize();
      const n = ac ? new THREE.Vector3(out.x * 0.3 + (rand() - 0.5) * 0.5, 1, out.z * 0.3 + (rand() - 0.5) * 0.5) : out.add(new THREE.Vector3(rand() - 0.5, 0.5 + rand() * 0.4, rand() - 0.5));
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), n.normalize()).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), rand() * 6.28));
      const depthShade = THREE.MathUtils.clamp(0.62 + (p.y - top.y) / h * 2.2, 0.45, 1.15) * (0.85 + rand() * 0.3);
      leaves.add(p.applyQuaternion(R).add(at), R.clone().multiply(q), s * (0.85 + rand() * 0.6), new THREE.Color(depthShade, depthShade, depthShade * 0.95));
    }
  }
}

/** 树皮：scar=1 为鳞木的菱形叶痕，rib=1 为芦木的纵棱与节 */
export function trunkMaterial(color: string, o: { pattern?: "bark" | "scar" | "rib"; freq?: number; moss?: number } = {}) {
  const pat = o.pattern ?? "bark";
  if (pat === "bark" && !o.moss) return barkMaterial(color, o.freq ?? 8);
  const m = new THREE.MeshStandardMaterial({ color, roughness: 0.9 });
  const id = pat === "scar" ? 1 : pat === "rib" ? 2 : 0;
  const u = { uF: { value: o.freq ?? 1 }, uMs: { value: o.moss ?? 0 } };
  m.customProgramCacheKey = () => `trunk${id}`;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vTuv; varying vec3 vTw; varying vec3 vTn;")
      .replace("#include <project_vertex>", "#include <project_vertex>\nvTuv = uv; vTw = (modelMatrix * vec4(transformed, 1.0)).xyz; vTn = mat3(modelMatrix) * objectNormal;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", /* glsl */ `#include <common>
varying vec2 vTuv; varying vec3 vTw; varying vec3 vTn; uniform float uF, uMs;
float th(vec2 p){ p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
float tn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(th(i), th(i+vec2(1,0)), f.x), mix(th(i+vec2(0,1)), th(i+vec2(1,1)), f.x), f.y); }
float trunkH(vec2 uv) {
  float grain = tn(uv * vec2(220.0, 60.0)) * 0.12;
#if ${id} == 1
  vec2 q = uv * vec2(18.0, 9.0 * uF);
  vec2 r = vec2(q.x + q.y, q.x - q.y);
  vec2 f = abs(fract(r) - 0.5);
  float dia = smoothstep(0.5, 0.36, max(f.x, f.y));
  float scar = 1.0 - smoothstep(0.05, 0.12, length((fract(r) - 0.5)));
  return dia * 0.8 + scar * 0.35 + grain;
#elif ${id} == 2
  float rib = abs(sin(uv.x * 6.2831853 * 14.0));
  float node = smoothstep(0.0, 0.035, abs(fract(uv.y * uF) - 0.5));
  return rib * 0.5 + (1.0 - node) * 0.6 + grain;
#else
  float a = 1.0 - abs(tn(uv * vec2(26.0, 5.0 * uF)) * 2.0 - 1.0);
  return a * 0.7 + tn(uv * vec2(70.0, 16.0 * uF)) * 0.3 + grain;
#endif
}
float gT = 0.0;`)
      .replace("#include <color_fragment>", /* glsl */ `#include <color_fragment>
gT = trunkH(vTuv);
diffuseColor.rgb *= 0.45 + 0.75 * gT;
{
  float ms = uMs * smoothstep(0.25, 0.7, tn(vTw.xz * 1.6 + vTw.y * 0.9) + normalize(vTn).y * 0.6);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.085, 0.125, 0.03) * (0.6 + 1.3 * tn(vTuv * 300.0)), ms);
}`)
      .replace("#include <normal_fragment_maps>", /* glsl */ `#include <normal_fragment_maps>
{
  vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition);
  vec2 dx = dFdx(vTuv), dy = dFdy(vTuv);
  // 纹理坐标接缝处导数会跳变，直接跳过
  if (abs(dx.x) < 0.3 && abs(dy.x) < 0.3) {
    float hx = trunkH(vTuv + dx) - gT, hy = trunkH(vTuv + dy) - gT;
    vec3 R1 = cross(sy, normal), R2 = cross(normal, sx);
    float det = dot(sx, R1);
    float sc = 0.035;
    normal = normalize(abs(det) * normal - sign(det) * (hx * R1 + hy * R2) * sc);
  }
}`);
  };
  return m;
}

/** 锥形弯曲树干；uv.y 按长度 */
export function trunkGeometry(h: number, r0: number, r1: number, o: { bend?: number; seed?: number; flare?: number; radial?: number; seg?: number } = {}) {
  const rand = rng(o.seed ?? 1);
  const seg = o.seg ?? 24, rad = o.radial ?? 20;
  const b = o.bend ?? 0.05, a = rand() * 6.28;
  const g = new THREE.CylinderGeometry(1, 1, h, rad, seg, true);
  g.translate(0, h / 2, 0);
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const t = p.getY(i) / h;
    const th = Math.atan2(p.getZ(i), p.getX(i));
    let r = r0 + (r1 - r0) * t;
    r *= 1 + (o.flare ?? 0.6) * Math.exp(-t * h / (r0 * 2.2)) * (1 + 0.35 * Math.sin(th * 5 + a));
    p.setX(i, Math.cos(th) * r + Math.cos(a) * b * h * Math.sin(t * 2.2));
    p.setZ(i, Math.sin(th) * r + Math.sin(a) * b * h * Math.sin(t * 2.2));
  }
  g.computeVertexNormals();
  return g;
}
export const trunkTop = (h: number, bend: number, seed: number) => {
  const a = rng(seed)() * 6.28;
  return new THREE.Vector3(Math.cos(a) * bend * h * Math.sin(2.2), h, Math.sin(a) * bend * h * Math.sin(2.2));
};
