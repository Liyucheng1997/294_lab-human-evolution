import * as THREE from "three";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { GLSL_NOISE, NOISE_TEX } from "../materials";
import { Noise3 } from "../sculpt/noise";
import { rng, disposeGroup } from "../util";
import { CineParams, cineDefaults } from "../cine";

export interface EnvScene {
  group: THREE.Group;
  background: THREE.Color;
  fogColor: THREE.Color;
  fogNear: number;
  fogFar: number;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  hemiIntensity: number;
  sunColor: THREE.Color;
  sunIntensity: number;
  sunPosition: THREE.Vector3;
  rimColor: THREE.Color;
  rimIntensity: number;
  exposure: number;
  bloom: number;
  vignette: number;
  aberration: number;
  tint: THREE.Color;
  envIntensity: number;
  cine: CineParams;
  /** 环境反射取景高度 */
  probeY: number;
  /** 阴影覆盖半径（默认按模型大小推算） */
  shadowExtent?: number;
  update: (t: number, dt: number, camera: THREE.Camera) => void;
  dispose: () => void;
}

/** 让出主线程：环境分段构建，过场动画不会卡住 */
export const tick = () => new Promise<void>((r) => setTimeout(r, 0));

export interface SkyOptions {
  top: string;
  horizon: string;
  bottom: string;
  sunDir?: THREE.Vector3;
  sunColor?: string;
  sunSize?: number;
  sunGlow?: number;
  clouds?: number;
  cloudColor?: string;
  stars?: number;
  cloudShade?: string;
  moon?: boolean;
  gain?: number;
}

export function envDefaults(group: THREE.Group, o: Partial<EnvScene>): EnvScene {
  const base: EnvScene = {
    group,
    background: new THREE.Color("#000"),
    fogColor: new THREE.Color("#000"),
    fogNear: 10,
    fogFar: 60,
    hemiSky: new THREE.Color("#fff"),
    hemiGround: new THREE.Color("#444"),
    hemiIntensity: 0.3,
    sunColor: new THREE.Color("#fff"),
    sunIntensity: 2.5,
    sunPosition: new THREE.Vector3(6, 10, 6),
    rimColor: new THREE.Color("#cfe0ff"),
    rimIntensity: 0.6,
    exposure: 1,
    bloom: 0.2,
    vignette: 0.35,
    aberration: 0,
    tint: new THREE.Color(1, 1, 1),
    envIntensity: 1,
    cine: cineDefaults(),
    probeY: 1,
    update: () => {},
    dispose: () => disposeGroup(group),
  };
  return Object.assign(base, o);
}

/** 天空球：大气渐变、太阳 / 月亮、带自阴影的体积感云层、银河与星空 */
export function skyDome(o: SkyOptions, radius = 700) {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uNoiseTex: NOISE_TEX,
      uTop: { value: new THREE.Color(o.top) },
      uHorizon: { value: new THREE.Color(o.horizon) },
      uBottom: { value: new THREE.Color(o.bottom) },
      uSunDir: { value: (o.sunDir ?? new THREE.Vector3(0.4, 0.5, 0.3)).clone().normalize() },
      uSunColor: { value: new THREE.Color(o.sunColor ?? "#fff6e0") },
      uSunSize: { value: o.sunSize ?? 0.9994 },
      uSunGlow: { value: o.sunGlow ?? 0.35 },
      uClouds: { value: o.clouds ?? 0 },
      uCloudColor: { value: new THREE.Color(o.cloudColor ?? "#ffffff") },
      uCloudShade: { value: new THREE.Color(o.cloudShade ?? "#8d97a8") },
      uStars: { value: o.stars ?? 0 },
      uMoon: { value: o.moon ? 1 : 0 },
      uGain: { value: o.gain ?? 1 },
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }`,
    fragmentShader: /* glsl */ `
      ${GLSL_NOISE}
      uniform vec3 uTop, uHorizon, uBottom, uSunDir, uSunColor, uCloudColor, uCloudShade;
      uniform float uSunSize, uSunGlow, uClouds, uStars, uTime, uMoon, uGain;
      varying vec3 vDir;
      float cloudD(vec2 uv){
        vec3 q = vec3(uv * 1.3 + vec2(uTime * 0.006, 0.0), uTime * 0.004);
        float c = fbm3(q);
        c = c * 0.72 + fbm3(q * 4.1 + 3.0) * 0.28;
        return smoothstep(0.62 - uClouds * 0.28, 0.86 - uClouds * 0.18, c);
      }
      void main(){
        vec3 d = normalize(vDir);
        float y = d.y;
        float sd = max(dot(d, uSunDir), 0.0);
        vec3 col = y > 0.0 ? mix(uHorizon, uTop, 1.0 - pow(1.0 - min(y, 1.0), 3.2)) : mix(uHorizon, uBottom, smoothstep(0.0, 0.25, -y));
        // 地平线附近的散射带，朝太阳一侧更亮更暖
        float band = exp(-abs(y) * 7.0);
        col += uSunColor * band * pow(sd, 3.0) * uSunGlow * 0.8;
        col += uSunColor * (pow(sd, 10.0) * 0.25 + pow(sd, 90.0) * 0.7 + pow(sd, 900.0) * 2.0) * uSunGlow;
        float stars = 0.0;
        if (uStars > 0.0 && y > -0.05) {
          vec3 g = floor(d * 230.0);
          vec3 f = fract(d * 230.0) - 0.5;
          float s = hash13(g);
          float tw = 0.65 + 0.35 * sin(uTime * (1.5 + s * 3.0) + s * 90.0);
          float star = step(0.992, s) * smoothstep(0.35, 0.0, length(f)) * (0.3 + 6.0 * pow(fract(s * 777.0), 6.0));
          float mwA = dot(d, normalize(vec3(0.55, 0.45, 0.7)));
          float mw = exp(-mwA * mwA * 16.0);
          float dust = fbm3(d * 5.0 + 2.0);
          float dust2 = fbm3(d * 14.0);
          vec3 mwc = mix(vec3(0.32, 0.4, 0.62), vec3(0.85, 0.66, 0.52), smoothstep(0.35, 0.7, dust2));
          float hz = smoothstep(-0.02, 0.3, y);
          col += (vec3(star) * tw * mix(vec3(0.8, 0.9, 1.0), vec3(1.0, 0.85, 0.7), fract(s * 33.0)) * (0.5 + mw)
               + mwc * mw * smoothstep(0.32, 0.75, dust) * (0.35 + dust2) * 0.34) * uStars * hz;
        }
        if (uMoon > 0.5) {
          float r = acos(clamp(dot(d, uSunDir), -1.0, 1.0)) / 0.052;
          if (r < 1.0) {
            vec3 T = normalize(cross(vec3(0.0, 1.0, 0.0), uSunDir)); vec3 B = cross(uSunDir, T);
            vec2 m = vec2(dot(d, T), dot(d, B)) / 0.052;
            float maria = fbm3(vec3(m * 1.7, 4.0));
            float cr = 1.0 - smoothstep(0.0, 0.25, voronoi3(vec3(m * 5.0, 1.0)).x);
            vec3 mc = uSunColor * mix(0.62, 1.25, smoothstep(0.35, 0.65, maria)) * (0.92 + cr * 0.25) * (0.75 + 0.25 * sqrt(max(0.0, 1.0 - r * r)));
            col = mix(col, mc * 3.2, smoothstep(1.0, 0.96, r));
          }
        } else col = mix(col, uSunColor * 26.0, smoothstep(uSunSize, uSunSize + 0.00025, sd));
        if (uClouds > 0.0 && y > 0.0) {
          vec2 uv = d.xz / (y + 0.16);
          float c = cloudD(uv);
          vec2 toSun = (uSunDir.xz / (uSunDir.y + 0.3) - uv * 0.3);
          float sh = cloudD(uv + normalize(toSun + 1e-4) * 0.16);
          float light = exp(-sh * 1.9);
          vec3 cc = mix(uCloudShade, uCloudColor, light) + uSunColor * pow(sd, 5.0) * (1.0 - c) * uSunGlow * 1.6;
          col = mix(col, cc, c * smoothstep(0.02, 0.22, y) * 0.94);
        }
        gl_FragColor = vec4(col * uGain, 1.0);
      }`,
  });
  const m = new THREE.Mesh(new THREE.SphereGeometry(radius, 48, 24), mat);
  m.frustumCulled = false;
  m.renderOrder = -10;
  m.name = "sky";
  return m;
}

// ---------------------------------------------------------------------------
// 地面

/** soil 泥土碎石；sand 水下沙纹；mat 微生物席褶皱；litter 落叶；rock 岩壁；mud 湿泥 */
export type GroundKind = "soil" | "sand" | "mat" | "litter" | "rock" | "mud";
const KIND: Record<GroundKind, number> = { soil: 0, sand: 1, mat: 2, litter: 3, rock: 4, mud: 5 };

export interface GroundMatOptions {
  kind?: GroundKind;
  roughness?: number;
  detail?: number;
  detailFreq?: number;
  wet?: number;
  /** 朝上的面长苔藓 */
  moss?: number;
  mossColor?: string;
  /** 第二种颜色（斑驳） */
  alt?: string;
  altAmount?: number;
}

export interface GroundOptions extends GroundMatOptions {
  size: number;
  res?: number;
  height: (x: number, z: number) => number;
  color: (x: number, z: number, h: number, slope: number) => THREE.Color;
}

export function terrain(o: GroundOptions) {
  const res = o.res ?? 220;
  const geo = new THREE.PlaneGeometry(2, 2, res, res);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const S = o.size / 2;
  // 中央加密的网格：近处细、远处粗
  const warp = (u: number) => Math.sign(u) * S * (0.12 * Math.abs(u) + 0.88 * Math.abs(u) ** 3.2);
  for (let i = 0; i < pos.count; i++) {
    const x = warp(pos.getX(i)), z = warp(pos.getZ(i));
    pos.setXYZ(i, x, o.height(x, z), z);
  }
  geo.computeVertexNormals();
  const nrm = geo.attributes.normal as THREE.BufferAttribute;
  const cols = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const c = o.color(pos.getX(i), pos.getZ(i), pos.getY(i), 1 - nrm.getY(i));
    cols[i * 3] = c.r;
    cols[i * 3 + 1] = c.g;
    cols[i * 3 + 2] = c.b;
  }
  geo.setAttribute("color", new THREE.BufferAttribute(cols, 3));
  const m = new THREE.Mesh(geo, groundMaterial(o));
  m.receiveShadow = true;
  m.frustumCulled = false;
  m.name = "terrain";
  return m;
}

export function groundMaterial(o: GroundMatOptions) {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: o.roughness ?? 0.95, metalness: 0 });
  const u = {
    uDetail: { value: o.detail ?? 1 },
    uDetailFreq: { value: o.detailFreq ?? 3 },
    uWet: { value: o.wet ?? 0 },
    uMoss: { value: o.moss ?? 0 },
    uMossColor: { value: new THREE.Color(o.mossColor ?? "#4c5e22") },
    uAlt: { value: new THREE.Color(o.alt ?? "#000000") },
    uAltAmt: { value: o.altAmount ?? 0 },
  };
  const kind = KIND[o.kind ?? "soil"];
  mat.userData.uniforms = u;
  mat.customProgramCacheKey = () => `ground${kind}`;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u, { uNoiseTex: NOISE_TEX });
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vWp; varying vec3 vWn;")
      .replace(
        "#include <project_vertex>",
        `#include <project_vertex>
#ifdef USE_INSTANCING
vWp = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz; vWn = mat3(modelMatrix) * mat3(instanceMatrix) * objectNormal;
#else
vWp = (modelMatrix * vec4(transformed, 1.0)).xyz; vWn = mat3(modelMatrix) * objectNormal;
#endif`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
#define KIND ${kind}
${GLSL_NOISE}
varying vec3 vWp; varying vec3 vWn;
uniform float uDetail, uDetailFreq, uWet, uMoss, uAltAmt;
uniform vec3 uMossColor, uAlt;
float gPx;
vec3 vor2(vec2 p) {
  vec2 i = floor(p), f = p - i; vec3 r = vec3(8.0, 8.0, 0.0);
  for (int k = 0; k < 9; k++) {
    vec2 g = vec2(float(k % 3) - 1.0, float(k / 3) - 1.0);
    ivec2 q = ivec2(i + g);
    vec4 h = texelFetch(uNoiseTex, q & 255, 0); float id = texelFetch(uNoiseTex, (q * ivec2(1, 1) + ivec2(91, 57)) & 255, 0).x;
    vec2 o = g + vec2(h.x, texelFetch(uNoiseTex, (q + ivec2(13, 171)) & 255, 0).x) * 0.8 + 0.1 - f;
    float d = dot(o, o);
    if (d < r.x) r = vec3(d, r.x, id); else if (d < r.y) r.y = d;
  }
  return vec3(sqrt(r.xy), r.z);
}
float gCav = 0.0; float gTone = 0.0; float gChip = 0.0; float gChipId = 0.0;
float ridge(float n){ return 1.0 - abs(n * 2.0 - 1.0); }
float groundH(vec3 w) {
  vec3 p = w * uDetailFreq;
  float px = gPx * uDetailFreq;
  float mid = fbm3(p * 0.35);
  float fine = fbm3(p * 2.6) * (1.0 - smoothstep(0.3, 1.2, px * 2.6));
  float h = 0.0;
#if KIND == 1
  // 波浪形沙纹：流向带扰动
  float warp = fbm3(vec3(w.xz * 0.35, 0.0)) * 5.0;
  float r = ridge(fract((w.x * 0.5 + w.z * 0.22) * uDetailFreq * 0.55 + warp));
  h = pow(r, 1.6) * 0.75 * (0.35 + smoothstep(0.35, 0.65, fbm3(w * 0.25))) + mid * 0.35 + fine * 0.12;
  gCav = 1.0 - r;
#elif KIND == 2
  // “象皮”状微生物席：弯曲的褶皱与小凸起
  vec3 q = p * 0.9 + fbm3(p * 0.6) * 2.6;
  float a = ridge(vnoise(q)); float b = ridge(vnoise(q * 2.3 + 4.0));
  h = pow(a, 3.0) * 0.55 + pow(b, 3.0) * 0.3 + fine * 0.2 + mid * 0.3;
  gCav = 1.0 - max(a, b);
#elif KIND == 3
  // 落叶与针叶：多层随机方向的碎片
  for (int i = 0; i < 3; i++) {
    float fi = float(i);
    vec2 g = w.xz * uDetailFreq * (2.6 + fi * 1.5) + fi * 7.3 + (fbm3(w * 1.3) - 0.5) * 1.4;
    vec2 c = floor(g); vec2 f = fract(g) - 0.5;
    vec3 rnd = hash33(vec3(c, fi));
    float an = rnd.x * 6.2831; mat2 R = mat2(cos(an), -sin(an), sin(an), cos(an));
    vec2 q = R * (f - (rnd.yz - 0.5) * 0.5);
    float leaf = 1.0 - smoothstep(0.75, 1.0, length((q + vec2(0.0, q.x * q.x * (rnd.y - 0.5) * 1.6)) / vec2(0.46, 0.09 + rnd.y * 0.13)));
    leaf *= step(0.3, rnd.z) * (1.0 - smoothstep(0.25, 1.1, px * (2.6 + fi * 1.5)));
    if (leaf > 0.1) { gChip = max(gChip, leaf); gChipId = rnd.z; }
    h = max(h, leaf * (0.14 + 0.08 * fi) - abs(q.y) * 0.4 * leaf);
  }
  h += mid * 0.45 + fine * 0.3;
#elif KIND == 4
  // 岩石：层理 + 裂隙 + 颗粒
  float st = fbm3(vec3(p.x * 0.25, p.y * 1.6, p.z * 0.25));
  vec2 v = voronoi3(p * 0.55 + mid * 1.2).xy;
  float crack = mix(1.0, smoothstep(0.0, 0.05, v.y - v.x), smoothstep(0.5, 0.68, vnoise(p * 0.4 + 7.0)));
  h = st * 0.8 + mid * 0.8 + fine * 0.5 + crack * 0.12;
  gCav = (1.0 - crack) * 0.55 + (1.0 - st) * 0.35;
#elif KIND == 5
  float d = fbm3(p * 0.8 + mid * 2.0);
  vec2 v = vec2(0.0, 1.0);
  h = d * 0.7 + fine * 0.12;
  gCav = (1.0 - smoothstep(0.0, 0.05, v.y - v.x)) * 0.0;
#else
  h = mid * 0.6 + fine * 0.45;
  for (int i = 0; i < 2; i++) {
    vec3 v = vor2(p.xz * (1.2 + float(i) * 1.9) + float(i) * 5.0);
    float keep = step(0.62, v.z);
    float peb = keep * (1.0 - smoothstep(0.16, 0.34, v.x)) * (1.0 - smoothstep(0.4, 1.6, px * (1.2 + float(i) * 1.9)));
    h += peb * (0.5 - float(i) * 0.2);
    if (peb > gChip) { gChip = peb; gChipId = v.z; }
  }
#endif
  gTone = mid;
  return h * uDetail;
}
float gH0 = 0.0;`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
gPx = length(fwidth(vWp));
gH0 = groundH(vWp);
{
  float big = fbm3(vWp * 0.21 + 5.0);
  diffuseColor.rgb *= 0.72 + 0.4 * big + 0.35 * (gTone - 0.4);
  diffuseColor.rgb = mix(diffuseColor.rgb, uAlt, uAltAmt * smoothstep(0.42, 0.66, fbm3(vWp * uDetailFreq * 0.22 + 20.0)));
  diffuseColor.rgb *= 1.0 - gCav * 0.45;
#if KIND == 3
  vec3 lf = mix(vec3(0.11, 0.055, 0.025), vec3(0.30, 0.17, 0.06), fract(gChipId * 7.0));
  lf = mix(lf, vec3(0.13, 0.16, 0.045), step(0.72, fract(gChipId * 13.0)));
  diffuseColor.rgb = mix(diffuseColor.rgb, lf * (0.6 + 0.8 * big), gChip * 0.8);
#endif
#if KIND == 0
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * (0.7 + fract(gChipId * 9.0) * 0.9) + 0.02, gChip);
#endif
  float ms = uMoss * (KIND == 3 ? smoothstep(0.42, 0.62, fbm3(vWp * 0.55 + 3.0)) * (1.0 - gChip * 0.75) : 1.0) * smoothstep(0.25, 0.75, normalize(vWn).y + (fbm3(vWp * uDetailFreq * 0.7) - 0.5) * 1.1);
  diffuseColor.rgb = mix(diffuseColor.rgb, uMossColor * (0.55 + 0.9 * vnoise(vWp * uDetailFreq * 14.0)), ms);
}`,
      )
      .replace(
        "#include <normal_fragment_maps>",
        `#include <normal_fragment_maps>
{
  // 世界空间有限差分求法线，没有 2×2 像素块的锯齿
  vec3 nw = normalize(inverseTransformDirection(normal, viewMatrix));
  float e = max(gPx * 0.8, 0.004 / uDetailFreq);
  vec3 t1 = normalize(abs(nw.y) < 0.9 ? cross(nw, vec3(0.0, 1.0, 0.0)) : cross(nw, vec3(1.0, 0.0, 0.0)));
  vec3 t2 = cross(nw, t1);
  float sv = gCav, sc = gChip, si = gChipId, st = gTone;
  float ha = groundH(vWp + t1 * e), hb = groundH(vWp + t2 * e);
  gCav = sv; gChip = sc; gChipId = si; gTone = st;
  float k = 0.16 / uDetailFreq;
  vec3 g = (t1 * (ha - gH0) + t2 * (hb - gH0)) / e * k * 1.7;
  nw = normalize(nw - g);
  normal = normalize((viewMatrix * vec4(nw, 0.0)).xyz);
}`,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        `#include <roughnessmap_fragment>
{
  float w = uWet * smoothstep(0.35, 0.62, fbm3(vWp * 0.5) + (0.35 - gH0) * 0.35);
  roughnessFactor = mix(roughnessFactor, 0.16, w);
  diffuseColor.rgb *= 1.0 - w * 0.45;
}`,
      );
  };
  return mat;
}

// ---------------------------------------------------------------------------
// 草：实例化草叶 + 风

export interface GrassOptions {
  count: number;
  area: (rand: () => number) => [number, number] | null;
  height: [number, number];
  width: number;
  colorBase: string;
  colorTip: string;
  colorVar?: number;
  heightAt?: (x: number, z: number) => number;
  wind?: number;
  seed?: number;
  bend?: number;
  dry?: number;
  segments?: number;
  /** 穗：草尖加宽、变亮 */
  seedHead?: number;
  scaleAt?: (x: number, z: number) => number;
}

export function grass(o: GrassOptions) {
  const seg = o.segments ?? 5;
  const geo = new THREE.PlaneGeometry(1, 1, 1, seg);
  geo.translate(0, 0.5, 0);
  // 叶片向上收窄
  const p = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    p.setX(i, p.getX(i) * (Math.pow(Math.max(0, 1 - y), 0.8) + (o.seedHead ?? 0) * Math.exp(-((y - 0.86) ** 2) / 0.006)));
  }
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.8, metalness: 0 });
  const u = {
    uTime: { value: 0 },
    uWind: { value: o.wind ?? 1 },
    uBase: { value: new THREE.Color(o.colorBase) },
    uTip: { value: new THREE.Color(o.colorTip) },
    uBend: { value: o.bend ?? 0.25 },
  };
  mat.userData.uniforms = u;
  mat.customProgramCacheKey = () => "grass";
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nuniform float uTime, uWind, uBend; varying float vH; varying vec3 vIC;")
      .replace(
        "#include <beginnormal_vertex>",
        "#include <beginnormal_vertex>\nobjectNormal = normalize(mix(objectNormal, vec3(0.0, 1.0, 0.0), 0.65));",
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
vH = position.y;
#ifdef USE_INSTANCING
vec3 ip = instanceMatrix[3].xyz;
#else
vec3 ip = vec3(0.0);
#endif
#ifdef USE_INSTANCING_COLOR
vIC = instanceColor;
#else
vIC = vec3(1.0);
#endif
float h2 = position.y * position.y;
float gust = sin(uTime * 1.3 + ip.x * 0.35 + ip.z * 0.22) * 0.5 + sin(uTime * 2.7 + ip.x * 1.1) * 0.25 + 0.4;
transformed.z += h2 * (uBend + gust * 0.25 * uWind);
transformed.x += h2 * sin(uTime * 3.1 + ip.z * 2.0) * 0.06 * uWind;
transformed.y -= h2 * 0.12;`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform vec3 uBase, uTip; varying float vH; varying vec3 vIC;")
      .replace("#include <normal_fragment_begin>", "float faceDirection = 1.0; vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;")
      .replace("#include <color_fragment>", "#include <color_fragment>\ndiffuseColor.rgb = mix(uBase, uTip, smoothstep(0.0, 0.85, vH)) * vIC;")
      .replace("#include <aomap_fragment>", `#include <aomap_fragment>
#if NUM_DIR_LIGHTS > 0
{
  // 逆光透亮：草叶是半透明的
  float bk = pow(clamp(dot(normalize(-vViewPosition), directionalLights[0].direction) * 0.5 + 0.5, 0.0, 1.0), 4.0);
  float litAmt = clamp(dot(reflectedLight.directDiffuse, vec3(1.0)) * 4.0, 0.0, 1.0);
  reflectedLight.directDiffuse += directionalLights[0].color * diffuseColor.rgb * bk * vH * 0.5 * litAmt;
}
#endif
reflectedLight.indirectDiffuse *= mix(0.3, 1.0, vH); reflectedLight.directDiffuse *= mix(0.45, 1.0, vH);`);
  };
  const rand = rng(o.seed ?? 1);
  const inst = new THREE.InstancedMesh(geo, mat, o.count);
  const d = new THREE.Object3D();
  const c = new THREE.Color();
  let n = 0;
  for (let i = 0; i < o.count * 3 && n < o.count; i++) {
    const at = o.area(rand);
    if (!at) continue;
    const [x, z] = at;
    const h = (o.height[0] + rand() * (o.height[1] - o.height[0])) * (o.scaleAt ? o.scaleAt(x, z) : 1);
    d.position.set(x, o.heightAt ? o.heightAt(x, z) - 0.01 : 0, z);
    d.rotation.set((rand() - 0.5) * 0.3, rand() * Math.PI * 2, (rand() - 0.5) * 0.3);
    d.scale.set(o.width * (0.7 + rand() * 0.6), h, 1);
    d.updateMatrix();
    inst.setMatrixAt(n, d.matrix);
    const v = 1 + (rand() - 0.5) * (o.colorVar ?? 0.35);
    c.setRGB(v, v * (1 - (o.dry ?? 0) * rand() * 0.3), v * (1 - (o.dry ?? 0) * rand() * 0.5));
    inst.setColorAt(n, c);
    n++;
  }
  inst.count = n;
  inst.receiveShadow = true;
  inst.castShadow = false;
  inst.frustumCulled = false;
  return { mesh: inst, uniforms: u };
}

// ---------------------------------------------------------------------------
// 柔和粒子（尘埃、浮游物、孢子、火星）

let softTex: THREE.Texture | null = null;
export function softSprite() {
  if (softTex) return softTex;
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, "rgba(255,255,255,1)");
  gr.addColorStop(0.35, "rgba(255,255,255,0.55)");
  gr.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  softTex = new THREE.CanvasTexture(c);
  softTex.colorSpace = THREE.SRGBColorSpace;
  return softTex;
}

export function motes(count: number, box: THREE.Vector3, center: THREE.Vector3, color: string, size: number, opacity: number, seed = 1, additive = true) {
  const rand = rng(seed);
  const pos = new Float32Array(count * 3);
  const base = new Float32Array(count * 3);
  const ph = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    base[i * 3] = center.x + (rand() - 0.5) * box.x;
    base[i * 3 + 1] = center.y + (rand() - 0.5) * box.y;
    base[i * 3 + 2] = center.z + (rand() - 0.5) * box.z;
    ph[i] = rand() * 100;
  }
  pos.set(base);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  const mat = new THREE.PointsMaterial({
    color,
    size,
    map: softSprite(),
    transparent: true,
    opacity,
    depthWrite: false,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    sizeAttenuation: true,
  });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  return {
    points: pts,
    /** drift：漂移幅度；fall：下落/上升速度（负为上升） */
    update(t: number, drift: number, fall = 0) {
      const a = geo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < count; i++) {
        let y = base[i * 3 + 1] - fall * t;
        const lo = center.y - box.y / 2;
        y = lo + ((((y - lo) % box.y) + box.y) % box.y);
        a.setXYZ(i, base[i * 3] + Math.sin(t * 0.3 + ph[i]) * drift, y + Math.sin(t * 0.5 + ph[i] * 1.3) * drift * 0.5, base[i * 3 + 2] + Math.cos(t * 0.27 + ph[i]) * drift);
      }
      a.needsUpdate = true;
    },
  };
}

// ---------------------------------------------------------------------------
// 岩石：噪声置换的二十面体

export function rockGeometry(r: number, seed: number, flat = 0.75, rough = 0.35, detail = 22) {
  const base = new THREE.IcosahedronGeometry(1, detail);
  base.deleteAttribute("normal");
  base.deleteAttribute("uv");
  const geo = mergeVertices(base, 1e-4);
  base.dispose();
  const n = new Noise3(seed);
  const p = geo.attributes.position as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  // 先用随机平面切出棱面，再叠噪声：看起来像真石头而不是土豆
  const rand = rng(seed * 31 + 7);
  const planes = Array.from({ length: 14 }, () => ({ d: new THREE.Vector3(rand() - 0.5, rand() - 0.35, rand() - 0.5).normalize(), h: 0.72 + rand() * 0.25 }));
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const d = v.clone().normalize();
    let k = 1;
    for (const q of planes) {
      const c = d.dot(q.d);
      if (c > 0.05) k = Math.min(k, q.h / c + 0.02);
    }
    k *= 1 + n.fbm(d.x * 1.3, d.y * 1.3, d.z * 1.3, 3) * rough + (n.ridged(d.x * 3, d.y * 3, d.z * 3, 4) - 0.5) * rough * 0.5 + n.fbm(d.x * 9, d.y * 9, d.z * 9, 2) * rough * 0.08;
    v.copy(d).multiplyScalar(k * r);
    v.y *= v.y > 0 ? flat : 0.35;
    p.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  return geo;
}

export function rockMaterial(color: string, o: GroundMatOptions = {}) {
  const m = groundMaterial({ kind: "rock", detail: 1.1, detailFreq: 4, roughness: 0.88, ...o });
  m.vertexColors = false;
  m.color.set(color);
  return m;
}

export function scatter(rand: () => number, rMin: number, rMax: number, avoid?: (x: number, z: number) => boolean): [number, number] | null {
  const a = rand() * Math.PI * 2;
  const r = rMin + Math.sqrt(rand()) * (rMax - rMin);
  const x = Math.cos(a) * r, z = Math.sin(a) * r;
  if (avoid && avoid(x, z)) return null;
  return [x, z];
}

/** 递归树枝：返回合并后的枝干几何与末梢点列表 */
export function branchTree(o: {
  seed: number;
  trunkH: number;
  trunkR: number;
  depth: number;
  spread: number;
  up: number;
  lenDecay?: number;
  children?: number;
  flatTop?: boolean;
}) {
  const rand = rng(o.seed);
  const geos: THREE.BufferGeometry[] = [];
  const tips: Array<{ p: THREE.Vector3; dir: THREE.Vector3; r: number }> = [];
  const grow = (from: THREE.Vector3, dir: THREE.Vector3, len: number, r: number, depth: number) => {
    const mid = from.clone().addScaledVector(dir, len * 0.5).add(new THREE.Vector3((rand() - 0.5) * len * 0.15, 0, (rand() - 0.5) * len * 0.15));
    const to = from.clone().addScaledVector(dir, len);
    const curve = new THREE.CatmullRomCurve3([from, mid, to]);
    const tg = new THREE.TubeGeometry(curve, 6, 1, 7, false);
    // 按长度收窄
    const pp = tg.attributes.position as THREE.BufferAttribute;
    const cp = new THREE.Vector3();
    for (let i = 0; i < pp.count; i++) {
      const seg = Math.floor(i / 8);
      const t = seg / 6;
      curve.getPoint(t, cp);
      const rr = r * (1 - t * 0.35);
      pp.setXYZ(i, cp.x + (pp.getX(i) - cp.x) * rr, cp.y + (pp.getY(i) - cp.y) * rr, cp.z + (pp.getZ(i) - cp.z) * rr);
    }
    tg.computeVertexNormals();
    geos.push(tg);
    if (depth === 0) {
      tips.push({ p: to, dir, r });
      return;
    }
    const n = o.children ?? 3;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + rand() * 1.2;
      const nd = dir.clone().multiplyScalar(o.up).add(new THREE.Vector3(Math.cos(a) * o.spread, o.flatTop ? 0.15 : 0.35, Math.sin(a) * o.spread)).normalize();
      grow(to, nd, len * (o.lenDecay ?? 0.72) * (0.8 + rand() * 0.4), r * 0.62, depth - 1);
    }
  };
  grow(new THREE.Vector3(0, 0, 0), new THREE.Vector3((rand() - 0.5) * 0.15, 1, (rand() - 0.5) * 0.15).normalize(), o.trunkH, o.trunkR, o.depth);
  return { geos, tips };
}

export function mergeGeos(geos: THREE.BufferGeometry[]) {
  let total = 0, totalIdx = 0;
  for (const g of geos) {
    total += g.attributes.position.count;
    totalIdx += g.index ? g.index.count : g.attributes.position.count;
  }
  const pos = new Float32Array(total * 3), nor = new Float32Array(total * 3), uv = new Float32Array(total * 2);
  const idx = new Uint32Array(totalIdx);
  let vo = 0, io = 0;
  for (const g of geos) {
    const p = g.attributes.position as THREE.BufferAttribute;
    pos.set(p.array as Float32Array, vo * 3);
    nor.set((g.attributes.normal as THREE.BufferAttribute).array as Float32Array, vo * 3);
    if (g.attributes.uv) uv.set((g.attributes.uv as THREE.BufferAttribute).array as Float32Array, vo * 2);
    if (g.index) {
      const src = g.index.array;
      for (let i = 0; i < src.length; i++) idx[io + i] = src[i] + vo;
      io += src.length;
    } else {
      for (let i = 0; i < p.count; i++) idx[io + i] = vo + i;
      io += p.count;
    }
    vo += p.count;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  out.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
  out.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  return out;
}

export function barkMaterial(color: string, freq = 8) {
  const m = new THREE.MeshStandardMaterial({ color, roughness: 0.95 });
  m.customProgramCacheKey = () => "bark";
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uNoiseTex = NOISE_TEX;
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vOp;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvOp = position;");
    sh.fragmentShader = sh.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
${GLSL_NOISE}
varying vec3 vOp;
float gB = 0.0;
vec3 pnB(vec3 sp, vec3 n, vec2 d, float fd){ vec3 sx=normalize(dFdx(sp)); vec3 sy=normalize(dFdy(sp)); vec3 R1=cross(sy,n); vec3 R2=cross(n,sx); float det=dot(sx,R1)*fd; return normalize(abs(det)*n - sign(det)*(d.x*R1+d.y*R2)); }`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
{ vec3 p = vOp * ${freq.toFixed(2)};
  float r = 1.0 - abs(vnoise(vec3(p.x * 3.0, p.y * 0.35, p.z * 3.0)) * 2.0 - 1.0);
  gB = r * 0.7 + vnoise(p * 2.0) * 0.3;
  diffuseColor.rgb *= 0.6 + 0.55 * gB; }`,
      )
      .replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>\nnormal = pnB(-vViewPosition, normal, vec2(dFdx(gB), dFdy(gB)) * 1.2, faceDirection);");
  };
  return m;
}
