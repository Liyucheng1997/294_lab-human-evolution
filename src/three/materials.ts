import * as THREE from "three";

/**
 * 程序化生物材质：
 * - 顶点色给出分区配色（背深腹浅、面部、指甲……）；
 * - aDetail 通道控制毛发长度 / 鳞片 / 皱纹 / 光泽；
 * - 片元着色器在“静止姿态坐标”上计算 Voronoi 鳞片、皱纹与毛孔，
 *   动画时纹理贴在皮肤上不会滑动；
 * - 同一材质加上 FUR_SHELL 宏即成为壳层毛发的一层。
 */

/**
 * 噪声查找表：每个像素存一个晶格单元四角的随机值，三维值噪声只需两次取样。
 * 比逐角点算哈希快得多，也让 D3D 编译着色器的时间从十秒级降到一秒内。
 */
export const NOISE_TEX: { value: THREE.DataTexture } = (() => {
  const N = 256, h = new Float32Array(N * N), d = new Float32Array(N * N * 4);
  let s = 90210;
  for (let i = 0; i < h.length; i++) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    h[i] = ((s >>> 8) & 0xffffff) / 0xffffff;
  }
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const x1 = (x + 1) & 255, y1 = (y + 1) & 255;
      d.set([h[y * N + x], h[y * N + x1], h[y1 * N + x], h[y1 * N + x1]], (y * N + x) * 4);
    }
  const t = new THREE.DataTexture(d, N, N, THREE.RGBAFormat, THREE.FloatType);
  t.minFilter = t.magFilter = THREE.NearestFilter;
  t.needsUpdate = true;
  return { value: t };
})();

export const GLSL_NOISE = /* glsl */ `
uniform highp sampler2D uNoiseTex;
float hash13(vec3 p3) {
  p3 = fract(p3 * 0.1031);
  p3 += dot(p3, p3.zyx + 31.32);
  return fract((p3.x + p3.y) * p3.z);
}
vec3 hash33(vec3 p3) {
  p3 = fract(p3 * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yxz + 33.33);
  return fract((p3.xxy + p3.yxx) * p3.zyx);
}
float vnoise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = p - i;
  f = f * f * (3.0 - 2.0 * f);
  ivec3 q = ivec3(i);
  ivec2 a = q.xy + ivec2(37, 239) * q.z;
  vec4 A = texelFetch(uNoiseTex, a & 255, 0);
  vec4 B = texelFetch(uNoiseTex, (a + ivec2(37, 239)) & 255, 0);
  vec4 m = mix(A, B, f.z);
  vec2 n = mix(m.xz, m.yw, f.x);
  return mix(n.x, n.y, f.y);
}
float fbm3(vec3 p) {
  float a = 0.5, s = 0.0;
  for (int i = 0; i < 4; i++) { s += a * vnoise(p); p = p * 2.03 + 11.7; a *= 0.5; }
  return s;
}
// Voronoi：返回 (F1, F2)
vec2 voronoi3(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  float d1 = 8.0, d2 = 8.0;
  for (int z = -1; z <= 1; z++)
  for (int y = -1; y <= 1; y++)
  for (int x = -1; x <= 1; x++) {
    vec3 g = vec3(float(x), float(y), float(z));
    vec3 o = hash33(i + g);
    vec3 r = g + o - f;
    float d = dot(r, r);
    if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) { d2 = d; }
  }
  return sqrt(vec2(d1, d2));
}
// Voronoi：返回 (F1, F2, 单元编号)
vec3 voronoi3id(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  float d1 = 8.0, d2 = 8.0, id = 0.0;
  for (int z = -1; z <= 1; z++)
  for (int y = -1; y <= 1; y++)
  for (int x = -1; x <= 1; x++) {
    vec3 g = vec3(float(x), float(y), float(z));
    vec3 o = hash33(i + g) * 0.8 + 0.1;
    vec3 r = g + o - f;
    float d = dot(r, r);
    if (d < d1) { d2 = d1; d1 = d; id = hash13(i + g + 3.0); } else if (d < d2) { d2 = d; }
  }
  return vec3(sqrt(d1), sqrt(d2), id);
}
`;

export interface OrganicOptions {
  roughness?: number;
  metalness?: number;
  sheen?: number;
  sheenColor?: THREE.ColorRepresentation;
  sheenRoughness?: number;
  clearcoat?: number;
  clearcoatRoughness?: number;
  /** 鳞片尺寸（每单位鳞片数） */
  scaleFreq?: number;
  /** 鳞片在各轴向的拉伸（沿身体方向拉长成菱形鳞） */
  scaleAniso?: [number, number, number];
  /** 皱纹频率 */
  wrinkleFreq?: number;
  /** 细节凹凸强度 */
  bump?: number;
  /** 毛孔 / 细颗粒强度 */
  pores?: number;
  poreFreq?: number;
  /** 底色斑驳 */
  mottle?: number;
  mottleFreq?: number;
  /** 半透明（显微镜下的细胞、幼体） */
  opacity?: number;
  transmission?: number;
  emissive?: THREE.ColorRepresentation;
  emissiveIntensity?: number;
  /** 边缘光（细胞膜的菲涅尔） */
  rim?: number;
  rimColor?: THREE.ColorRepresentation;
  side?: THREE.Side;
  flatShading?: boolean;
  /** 条纹：沿某轴的周期性深色带（鱼的肌节、斑纹） */
  stripes?: { axis: [number, number, number]; freq: number; strength: number; chevron?: number };
  vertexColors?: boolean;
  /** 次表面散射：各通道的“绕射”量，皮肤约 [0.45,0.18,0.1] */
  sss?: [number, number, number];
  /** 每片鳞的明暗 / 色相差异 */
  scaleVar?: number;
  /** 皮下血色 / 色斑：低频的偏色 */
  blotch?: number;
  blotchColor?: THREE.ColorRepresentation;
  /** 薄膜虹彩（鱼鳞、细胞膜） */
  irid?: number;
}

export interface FurOptions {
  shells: number;
  /** 毛长（场景单位），会乘以顶点的毛发通道 */
  length: number;
  /** 每单位的毛发根数（格子密度） */
  density: number;
  /** 梳理方向（物体空间），越到毛尖偏移越大 */
  comb?: [number, number, number];
  /** 毛根到毛尖的明暗 */
  rootDark?: number;
  tipLight?: number;
  /** 毛色相对皮肤色的倍率 */
  tint?: THREE.ColorRepresentation;
  /** 毛发粗细 0–1 */
  thickness?: number;
}

let matSerial = 0;

export function organicMaterial(o: OrganicOptions = {}, fur?: { opts: FurOptions; shell: number }) {
  const mat = new THREE.MeshPhysicalMaterial({
    color: "#ffffff",
    vertexColors: o.vertexColors ?? true,
    roughness: o.roughness ?? 0.6,
    metalness: o.metalness ?? 0,
    sheen: o.sheen ?? 0,
    sheenColor: new THREE.Color(o.sheenColor ?? "#ffffff"),
    sheenRoughness: o.sheenRoughness ?? 0.6,
    clearcoat: o.clearcoat ?? 0,
    clearcoatRoughness: o.clearcoatRoughness ?? 0.4,
    transparent: (o.opacity ?? 1) < 1,
    opacity: o.opacity ?? 1,
    transmission: o.transmission ?? 0,
    emissive: new THREE.Color(o.emissive ?? "#000000"),
    emissiveIntensity: o.emissiveIntensity ?? 1,
    side: o.side ?? THREE.FrontSide,
    flatShading: o.flatShading ?? false,
    depthWrite: (o.opacity ?? 1) >= 1,
  });
  const uniforms = {
    uScaleFreq: { value: o.scaleFreq ?? 30 },
    uScaleAniso: { value: new THREE.Vector3(...(o.scaleAniso ?? [1, 1, 1])) },
    uWrinkleFreq: { value: o.wrinkleFreq ?? 40 },
    uBump: { value: o.bump ?? 1 },
    uPores: { value: o.pores ?? 0 },
    uPoreFreq: { value: o.poreFreq ?? 400 },
    uMottle: { value: o.mottle ?? 0.15 },
    uMottleFreq: { value: o.mottleFreq ?? 6 },
    uRim: { value: o.rim ?? 0 },
    uRimColor: { value: new THREE.Color(o.rimColor ?? "#ffffff") },
    uStripeAxis: { value: new THREE.Vector3(...(o.stripes?.axis ?? [1, 0, 0])).normalize() },
    uStripeFreq: { value: o.stripes?.freq ?? 0 },
    uStripeStrength: { value: o.stripes?.strength ?? 0 },
    uStripeChevron: { value: o.stripes?.chevron ?? 0 },
    // 毛发
    uShellT: { value: 0 },
    uFurLen: { value: 0 },
    uFurDensity: { value: 100 },
    uComb: { value: new THREE.Vector3() },
    uRootDark: { value: 0.3 },
    uTipLight: { value: 1.15 },
    uFurTint: { value: new THREE.Color("#ffffff") },
    uFurThick: { value: 0.6 },
    uXray: { value: 0 },
    uSss: { value: new THREE.Vector3(...(o.sss ?? [0, 0, 0])) },
    uScaleVar: { value: o.scaleVar ?? 0.35 },
    uBlotch: { value: o.blotch ?? 0 },
    uBlotchColor: { value: new THREE.Color(o.blotchColor ?? "#a03020") },
    uIrid: { value: o.irid ?? 0 },
  };
  if (fur) {
    const f = fur.opts;
    uniforms.uShellT.value = (fur.shell + 1) / f.shells;
    uniforms.uFurLen.value = f.length;
    uniforms.uFurDensity.value = f.density;
    uniforms.uComb.value.set(...(f.comb ?? [0, -0.4, 0]));
    uniforms.uRootDark.value = f.rootDark ?? 0.3;
    uniforms.uTipLight.value = f.tipLight ?? 1.15;
    uniforms.uFurTint.value.set(f.tint ?? "#ffffff");
    uniforms.uFurThick.value = f.thickness ?? 0.6;
  }
  mat.userData.uniforms = uniforms;
  const key = `organic${fur ? "-fur" : ""}${o.stripes ? "-stripe" : ""}${o.rim ? "-rim" : ""}`;
  mat.customProgramCacheKey = () => key;
  const defs: Record<string, string> = {};
  if (fur) defs.FUR_SHELL = "";
  if (o.stripes) defs.USE_STRIPES = "";
  if (o.rim) defs.USE_RIM = "";
  (mat as unknown as { defines: Record<string, string> }).defines = defs;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms, { uNoiseTex: NOISE_TEX });
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        /* glsl */ `#include <common>
attribute vec4 aDetail;
varying vec4 vDetail;
varying vec3 vRest;
varying vec3 vRestN;
uniform float uShellT;
uniform float uFurLen;
uniform vec3 uComb;`,
      )
      .replace(
        "#include <begin_vertex>",
        /* glsl */ `#include <begin_vertex>
vRest = position;
vRestN = normal;
vDetail = aDetail;`,
      )
      .replace(
        "#include <skinning_vertex>",
        /* glsl */ `#include <skinning_vertex>
#ifdef FUR_SHELL
{
  float fl = uFurLen * aDetail.x;
  transformed += normalize(objectNormal) * uShellT * fl;
  transformed += uComb * uShellT * uShellT * fl;
}
#endif`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        /* glsl */ `#include <common>
${GLSL_NOISE}
varying vec4 vDetail;
varying vec3 vRest;
varying vec3 vRestN;
uniform float uScaleFreq;
uniform vec3 uScaleAniso;
uniform float uWrinkleFreq;
uniform float uBump;
uniform float uPores;
uniform float uPoreFreq;
uniform float uMottle;
uniform float uMottleFreq;
uniform float uRim;
uniform vec3 uRimColor;
uniform vec3 uStripeAxis;
uniform float uStripeFreq;
uniform float uStripeStrength;
uniform float uStripeChevron;
uniform float uShellT;
uniform float uFurDensity;
uniform vec3 uComb;
uniform float uRootDark;
uniform float uTipLight;
uniform vec3 uFurTint;
uniform float uFurThick;
uniform vec3 uSss;
uniform float uScaleVar, uBlotch, uIrid;
uniform vec3 uBlotchColor;
float gCell = 0.5;
float gCavity = 0.0;
float gHeight = 0.0;

vec3 perturbNormalArbX(vec3 surf_pos, vec3 surf_norm, vec2 dHdxy, float faceDir) {
  vec3 vSigmaX = normalize(dFdx(surf_pos.xyz));
  vec3 vSigmaY = normalize(dFdy(surf_pos.xyz));
  vec3 R1 = cross(vSigmaY, surf_norm);
  vec3 R2 = cross(surf_norm, vSigmaX);
  float fDet = dot(vSigmaX, R1) * faceDir;
  vec3 vGrad = sign(fDet) * (dHdxy.x * R1 + dHdxy.y * R2);
  return normalize(abs(fDet) * surf_norm - vGrad);
}

// 表面高度场：鳞片 + 皱纹 + 毛孔。w 为抗锯齿衰减
float surfaceHeight(vec3 p, out float cavity) {
  float h = 0.0;
  cavity = 0.0;
  float px = length(fwidth(p));
  if (vDetail.y > 0.01) {
    vec3 sp = p * uScaleFreq * uScaleAniso;
    vec3 v = voronoi3id(sp);
    gCell = mix(0.5, v.z, 1.0 - smoothstep(0.3, 0.9, px * uScaleFreq));
    float edge = v.y - v.x;
    float fade = 1.0 - smoothstep(0.25, 0.8, px * uScaleFreq);
    float s = smoothstep(0.0, 0.35, edge) * (1.0 - v.x * 0.55);
    h += s * vDetail.y * fade * 0.6;
    cavity += (1.0 - smoothstep(0.0, 0.18, edge)) * vDetail.y * fade;
  }
  if (vDetail.z > 0.01) {
    float fade = 1.0 - smoothstep(0.3, 1.0, px * uWrinkleFreq);
    vec3 wp = p * uWrinkleFreq;
    float r = 1.0 - abs(vnoise(wp * vec3(1.0, 2.6, 1.0)) * 2.0 - 1.0);
    float w2 = vnoise(wp * 2.3 + 5.0);
    h += (r * r * 0.7 + w2 * 0.3) * vDetail.z * fade * 0.5;
    cavity += (1.0 - r) * vDetail.z * fade * 0.4;
  }
  if (uPores > 0.0) {
    float fade = 1.0 - smoothstep(0.3, 1.0, px * uPoreFreq);
    h += (vnoise(p * uPoreFreq) - 0.5) * uPores * fade * 0.08;
  }
  return h;
}`,
      )
      .replace(
        "#include <color_fragment>",
        /* glsl */ `#include <color_fragment>
{
#ifdef FUR_SHELL
  // 每个格子一根毛：随机高度决定能伸到第几层，截面随高度变细
  vec3 fp = (vRest + uComb * uShellT * 0.35) * uFurDensity;
  vec3 cell = floor(fp);
  vec3 f = fract(fp) - hash33(cell) * 0.5 - 0.25;
  float hgt = 0.35 + 0.65 * hash13(cell);
  float rad = uFurThick * (1.0 - uShellT / max(hgt, 0.001)) * 0.5;
  float cov = 1.0 - smoothstep(rad * 0.55, rad, length(f));
  if (vDetail.x < 0.03 || uShellT > hgt || cov < 0.02) discard;
  diffuseColor.a = cov;
  float t = uShellT;
  diffuseColor.rgb *= uFurTint * mix(uRootDark, uTipLight, t) * (0.85 + 0.3 * hash13(cell + 7.0));
#else
  gHeight = surfaceHeight(vRest, gCavity);
  float m = fbm3(vRest * uMottleFreq);
  diffuseColor.rgb *= 1.0 + (m - 0.5) * 2.0 * uMottle;
  diffuseColor.rgb *= 1.0 - clamp(gCavity, 0.0, 1.0) * 0.45;
  if (vDetail.y > 0.01) {
    float cv = (gCell - 0.5) * uScaleVar * vDetail.y;
    diffuseColor.rgb *= 1.0 + cv * vec3(1.1, 1.0, 0.7);
  }
  if (uBlotch > 0.0) {
    float bl = smoothstep(0.45, 0.75, fbm3(vRest * uMottleFreq * 1.7 + 9.0));
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * uBlotchColor * 2.4, bl * uBlotch);
  }
#ifdef USE_STRIPES
  {
    float a = dot(vRest, uStripeAxis);
    vec3 perp = vRest - uStripeAxis * a;
    a += abs(perp.y) * uStripeChevron;
    float st = 0.5 + 0.5 * cos(a * uStripeFreq * 6.2831853);
    diffuseColor.rgb *= 1.0 - uStripeStrength * smoothstep(0.75, 1.0, st);
  }
#endif
#endif
}`,
      )
      .replace(
        "#include <normal_fragment_maps>",
        /* glsl */ `#include <normal_fragment_maps>
#ifndef FUR_SHELL
{
  vec2 dHdxy = vec2(dFdx(gHeight), dFdy(gHeight)) * uBump;
  normal = perturbNormalArbX(-vViewPosition, normal, dHdxy, faceDirection);
}
#endif`,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        /* glsl */ `#include <roughnessmap_fragment>
roughnessFactor = clamp(roughnessFactor * mix(1.0, 0.45, vDetail.w) + gCavity * 0.15, 0.04, 1.0);`,
      )
      .replace(
        "#include <lights_physical_pars_fragment>",
        THREE.ShaderChunk.lights_physical_pars_fragment.replace(
          "reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );",
          /* glsl */ `vec3 wrapNL = clamp((vec3(dot(geometryNormal, directLight.direction)) + uSss) / (1.0 + uSss), 0.0, 1.0);
	wrapNL = mix(vec3(dotNL), wrapNL * wrapNL * (3.0 - 2.0 * wrapNL) * 0.35 + wrapNL * 0.65, step(0.0001, uSss.x));
	reflectedLight.directDiffuse += wrapNL * directLight.color * BRDF_Lambert( material.diffuseColor );`,
        ),
      )
      .replace(
        "#include <aomap_fragment>",
        /* glsl */ `#include <aomap_fragment>
if (uIrid > 0.0) {
  float ir = 1.0 - abs(dot(normalize(normal), normalize(vViewPosition)));
  vec3 film = 0.5 + 0.5 * cos(6.2831853 * (ir * 1.4 + gCell * 0.25 + vec3(0.0, 0.33, 0.67)));
  reflectedLight.directSpecular += film * uIrid * (reflectedLight.directDiffuse + reflectedLight.indirectDiffuse * 0.6) * (0.3 + ir);
}
reflectedLight.indirectDiffuse *= 1.0 - clamp(gCavity, 0.0, 1.0) * 0.55;
reflectedLight.directDiffuse *= 1.0 - clamp(gCavity, 0.0, 1.0) * 0.35;`,
      )
      .replace(
        "#include <opaque_fragment>",
        /* glsl */ `#ifdef USE_RIM
{
  float fr = pow(1.0 - abs(dot(normalize(normal), normalize(vViewPosition))), 2.5);
  outgoingLight += uRimColor * fr * uRim;
  diffuseColor.a = mix(diffuseColor.a, 1.0, fr * 0.6);
}
#endif
#include <opaque_fragment>`,
      );
  };
  mat.name = `organic-${matSerial++}`;
  return mat;
}

/** 为一张蒙皮网格生成壳层毛发（共享同一骨架） */
export function furShells(base: THREE.SkinnedMesh, look: OrganicOptions, fur: FurOptions, geo?: THREE.BufferGeometry) {
  const group = new THREE.Group();
  group.name = "fur";
  for (let i = 0; i < fur.shells; i++) {
    const mat = organicMaterial({ ...look, bump: 0 }, { opts: fur, shell: i });
    mat.alphaToCoverage = true;
    const m = new THREE.SkinnedMesh(geo ?? base.geometry, mat);
    m.bind(base.skeleton, base.bindMatrix);
    m.frustumCulled = false;
    m.castShadow = i < 2;
    m.receiveShadow = true;
    m.renderOrder = 1 + i * 0.01;
    group.add(m);
  }
  return group;
}

export interface StrandOptions {
  count: number;
  /** 毛长（场景单位，再乘以顶点毛发通道） */
  length: number;
  width: number;
  /** 梳理方向：固定向量，或按位置给出 */
  comb: (p: THREE.Vector3, n: THREE.Vector3, out: THREE.Vector3) => void;
  /** 0 直立，1 完全贴伏 */
  lay: number;
  /** 毛尖继续下垂的量 */
  droop?: number;
  curl?: number;
  rootDark?: number;
  tipLight?: number;
  tint?: THREE.ColorRepresentation;
  tipTint?: THREE.ColorRepresentation;
  gloss?: number;
  clump?: number;
  seed?: number;
  /** 只在毛发通道大于该值处生长 */
  min?: number;
  segments?: number;
}

/**
 * 真实毛发丝：在皮肤网格上按面积撒点，每个点长出一根实例化的弯曲细带，
 * 根部随骨骼蒙皮，着色用各向异性高光。让轮廓真正“毛茸茸”，而不是颗粒壳层。
 */
export function furStrands(base: THREE.SkinnedMesh, geo: THREE.BufferGeometry, o: StrandOptions) {
  const pos = geo.attributes.position as THREE.BufferAttribute, nor = geo.attributes.normal as THREE.BufferAttribute;
  const col = geo.attributes.color as THREE.BufferAttribute, det = geo.attributes.aDetail as THREE.BufferAttribute;
  const si = geo.attributes.skinIndex as THREE.BufferAttribute, sw = geo.attributes.skinWeight as THREE.BufferAttribute;
  const idx = geo.index!.array;
  const triN = idx.length / 3;
  let s0 = (o.seed ?? 1) * 7919 + 13;
  const rand = () => {
    s0 = (Math.imul(s0, 1664525) + 1013904223) >>> 0;
    return s0 / 4294967296;
  };
  const cum = new Float64Array(triN);
  const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3();
  let acc = 0;
  const min = o.min ?? 0.06;
  for (let i = 0; i < triN; i++) {
    const a = idx[i * 3], b = idx[i * 3 + 1], c = idx[i * 3 + 2];
    const f = (det.getX(a) + det.getX(b) + det.getX(c)) / 3;
    if (f > min) {
      A.fromBufferAttribute(pos, a);
      B.fromBufferAttribute(pos, b).sub(A);
      C.fromBufferAttribute(pos, c).sub(A);
      acc += B.cross(C).length() * Math.min(1, 0.35 + f);
    }
    cum[i] = acc;
  }
  const seg = o.segments ?? 4;
  const strip = new THREE.InstancedBufferGeometry();
  const sp: number[] = [], sidx: number[] = [];
  for (let k = 0; k <= seg; k++) {
    sp.push(-0.5, k / seg, 0, 0.5, k / seg, 0);
    if (k < seg) sidx.push(k * 2, k * 2 + 1, k * 2 + 2, k * 2 + 1, k * 2 + 3, k * 2 + 2);
  }
  strip.setAttribute("position", new THREE.Float32BufferAttribute(sp, 3));
  strip.setIndex(sidx);
  const n = acc > 0 ? o.count : 0;
  const root = new Float32Array(n * 3), nr = new Float32Array(n * 3), dir = new Float32Array(n * 3), cc = new Float32Array(n * 3), pa = new Float32Array(n * 2);
  const ski = new Uint16Array(n * 4), skw = new Float32Array(n * 4);
  const P = new THREE.Vector3(), N = new THREE.Vector3(), T = new THREE.Vector3();
  const cl = (x: number) => Math.sin(x * 127.1) * 43758.5453 % 1;
  for (let i = 0; i < n; i++) {
    const r = rand() * acc;
    let lo = 0, hi = triN - 1;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (cum[m] < r) lo = m + 1;
      else hi = m;
    }
    const ia = idx[lo * 3], ib = idx[lo * 3 + 1], ic = idx[lo * 3 + 2];
    let u = rand(), v = rand();
    if (u + v > 1) {
      u = 1 - u;
      v = 1 - v;
    }
    const w = 1 - u - v;
    P.set(pos.getX(ia) * w + pos.getX(ib) * u + pos.getX(ic) * v, pos.getY(ia) * w + pos.getY(ib) * u + pos.getY(ic) * v, pos.getZ(ia) * w + pos.getZ(ib) * u + pos.getZ(ic) * v);
    N.set(nor.getX(ia) * w + nor.getX(ib) * u + nor.getX(ic) * v, nor.getY(ia) * w + nor.getY(ib) * u + nor.getY(ic) * v, nor.getZ(ia) * w + nor.getZ(ib) * u + nor.getZ(ic) * v).normalize();
    o.comb(P, N, T);
    T.addScaledVector(N, -T.dot(N));
    if (T.lengthSq() < 1e-6) T.set(0, -1, 0).addScaledVector(N, N.y);
    T.normalize();
    // 成簇：同一小格里的毛朝向相近
    const g = (o.clump ?? 0.5) * 0.9, q = 26 / Math.max(o.length * 20, 0.2);
    const h = Math.floor(P.x * q) * 3.1 + Math.floor(P.y * q) * 7.7 + Math.floor(P.z * q) * 13.3;
    T.x += cl(h) * g + (rand() - 0.5) * 0.45;
    T.y += cl(h + 1.3) * g + (rand() - 0.5) * 0.45;
    T.z += cl(h + 2.7) * g + (rand() - 0.5) * 0.45;
    T.addScaledVector(N, -T.dot(N)).normalize();
    const fur = det.getX(ia) * w + det.getX(ib) * u + det.getX(ic) * v;
    root.set([P.x, P.y, P.z], i * 3);
    nr.set([N.x, N.y, N.z], i * 3);
    dir.set([T.x, T.y, T.z], i * 3);
    cc.set([col.getX(ia) * w + col.getX(ib) * u + col.getX(ic) * v, col.getY(ia) * w + col.getY(ib) * u + col.getY(ic) * v, col.getZ(ia) * w + col.getZ(ib) * u + col.getZ(ic) * v], i * 3);
    pa.set([o.length * Math.min(1, fur) * (0.55 + rand() * 0.6), rand()], i * 2);
    const near = w >= u && w >= v ? ia : u >= v ? ib : ic;
    for (let k = 0; k < 4; k++) {
      ski[i * 4 + k] = si.getComponent(near, k);
      skw[i * 4 + k] = sw.getComponent(near, k);
    }
  }
  const I = (arr: Float32Array | Uint16Array, k: number) => new THREE.InstancedBufferAttribute(arr, k);
  strip.setAttribute("aRoot", I(root, 3));
  strip.setAttribute("aNrm", I(nr, 3));
  strip.setAttribute("aDir", I(dir, 3));
  strip.setAttribute("aCol", I(cc, 3));
  strip.setAttribute("aPar", I(pa, 2));
  strip.setAttribute("skinIndex", I(ski, 4));
  strip.setAttribute("skinWeight", I(skw, 4));
  strip.instanceCount = n;
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.75, side: THREE.DoubleSide });
  const u = {
    uW: { value: o.width },
    uLay: { value: o.lay },
    uDroop: { value: o.droop ?? 0.3 },
    uCurl: { value: o.curl ?? 0 },
    uRootDark: { value: o.rootDark ?? 0.35 },
    uTipLight: { value: o.tipLight ?? 1.25 },
    uTint: { value: new THREE.Color(o.tint ?? "#ffffff") },
    uTipTint: { value: new THREE.Color(o.tipTint ?? "#ffffff") },
    uGloss: { value: o.gloss ?? 0.5 },
  };
  mat.customProgramCacheKey = () => "strand";
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", /* glsl */ `#include <common>
attribute vec3 aRoot, aNrm, aDir, aCol; attribute vec2 aPar;
uniform float uW, uLay, uDroop, uCurl;
varying float vT; varying vec3 vC; varying vec3 vTan; varying float vSeed;
vec3 gTan;`)
      .replace("#include <beginnormal_vertex>", "vec3 objectNormal = aNrm;")
      .replace("#include <begin_vertex>", /* glsl */ `float st = position.y; float L = aPar.x;
vec3 d0 = normalize(aNrm * (1.0 - uLay) + aDir * uLay + aNrm * 0.12);
vec3 bend = (aDir * 0.5 - aNrm * 0.35 * uLay) * uDroop;
vec3 cb = cross(aNrm, aDir);
float ca = st * 9.0 + aPar.y * 6.28;
vec3 curl = (cb * sin(ca) + aNrm * cos(ca)) * uCurl * st;
vec3 transformed = aRoot + (d0 * st + bend * st * st + curl) * L;
gTan = normalize(d0 + bend * 2.0 * st);
vT = st; vC = aCol; vSeed = aPar.y;`)
      .replace("#include <project_vertex>", /* glsl */ `vec4 mvPosition = modelViewMatrix * vec4(transformed, 1.0);
#ifdef USE_SKINNING
gTan = (skinMatrix * vec4(gTan, 0.0)).xyz;
#endif
vTan = normalize((modelViewMatrix * vec4(gTan, 0.0)).xyz);
{
  vec3 sd = normalize(cross(vTan, mvPosition.xyz));
  float scl = length(modelViewMatrix[0].xyz);
  float ww = max(uW * scl, -mvPosition.z * 0.00055);
  mvPosition.xyz += sd * position.x * ww * (1.0 - st * st * 0.92);
}
gl_Position = projectionMatrix * mvPosition;`);
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying float vT; varying vec3 vC; varying vec3 vTan; varying float vSeed; uniform float uRootDark, uTipLight, uGloss; uniform vec3 uTint, uTipTint;")
      .replace("#include <normal_fragment_begin>", "vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal; float faceDirection = 1.0;")
      .replace("#include <color_fragment>", "diffuseColor.rgb = vC * mix(uTint, uTipTint, vT * vT) * mix(uRootDark, uTipLight, smoothstep(0.0, 0.9, vT)) * (0.75 + 0.5 * vSeed);")
      .replace("#include <aomap_fragment>", /* glsl */ `#include <aomap_fragment>
#if NUM_DIR_LIGHTS > 0
{
  vec3 T = normalize(vTan);
  vec3 V = normalize(vViewPosition);
  vec3 kk = vec3(0.0);
  vec3 H = normalize(directionalLights[0].direction + V);
  float th = dot(T, H) + (vSeed - 0.5) * 0.25;
  float s1 = pow(max(0.0, sqrt(max(0.0, 1.0 - th * th))), 90.0);
  float th2 = th + 0.12;
  float s2 = pow(max(0.0, sqrt(max(0.0, 1.0 - th2 * th2))), 24.0);
  // 逆光时毛尖透亮
  float back = pow(clamp(dot(-V, directionalLights[0].direction), 0.0, 1.0), 3.0) * vT;
  reflectedLight.directSpecular += (reflectedLight.directDiffuse * (s1 * vec3(2.2) / (diffuseColor.rgb + 0.12) * 0.25 + s2 * 1.4)) * uGloss;
  reflectedLight.directDiffuse += directionalLights[0].color * (diffuseColor.rgb + 0.03) * back * 0.35;
}
#endif
reflectedLight.indirectDiffuse *= mix(0.35, 1.1, vT);`);
  };
  const m = new THREE.SkinnedMesh(strip, mat);
  m.bind(base.skeleton, base.bindMatrix);
  m.frustumCulled = false;
  m.castShadow = false;
  m.receiveShadow = true;
  m.name = "strands";
  return m;
}

/** 透视模式下的“幽灵皮肤”：边缘亮、中间透明 */
export function ghostMaterial(color: THREE.ColorRepresentation = "#9fd8ff") {
  const mat = new THREE.MeshStandardMaterial({
    color,
    transparent: true,
    depthWrite: false,
    roughness: 1,
    metalness: 0,
    emissive: new THREE.Color(color),
    emissiveIntensity: 0.35,
    side: THREE.FrontSide,
  });
  mat.customProgramCacheKey = () => "ghost";
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <opaque_fragment>",
      /* glsl */ `{
  float fr = pow(1.0 - abs(dot(normalize(normal), normalize(vViewPosition))), 2.2);
  diffuseColor.a = 0.04 + fr * 0.55;
  outgoingLight = mix(outgoingLight, emissive * 2.0, fr * 0.6);
}
#include <opaque_fragment>`,
    );
  };
  return mat;
}

/** 眼球：带虹膜、瞳孔与角膜高光 */
export function eyeMaterial(iris: THREE.ColorRepresentation = "#5a3a1a", opts: { pupil?: number; irisSize?: number; sclera?: THREE.ColorRepresentation; slit?: boolean } = {}) {
  const mat = new THREE.MeshPhysicalMaterial({
    color: "#ffffff",
    roughness: 0.25,
    clearcoat: 1,
    clearcoatRoughness: 0.03,
  });
  const u = {
    uIris: { value: new THREE.Color(iris) },
    uSclera: { value: new THREE.Color(opts.sclera ?? "#e9e2d6") },
    uPupil: { value: opts.pupil ?? 0.35 },
    uIrisSize: { value: opts.irisSize ?? 0.5 },
    uSlit: { value: opts.slit ? 1 : 0 },
  };
  mat.customProgramCacheKey = () => "eye";
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u, { uNoiseTex: NOISE_TEX });
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vEyeP;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvEyeP = normalize(position);");
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
${GLSL_NOISE}
varying vec3 vEyeP;
uniform vec3 uIris; uniform vec3 uSclera; uniform float uPupil; uniform float uIrisSize; uniform float uSlit;`,
      )
      .replace(
        "#include <color_fragment>",
        /* glsl */ `#include <color_fragment>
{
  // 眼球朝 +z：用与 z 轴的夹角判断虹膜 / 瞳孔
  float ang = acos(clamp(vEyeP.z, -1.0, 1.0));
  float r = ang / (3.14159 * 0.5);
  vec2 q = vEyeP.xy;
  float ir = uIrisSize;
  vec3 col = uSclera;
  // 巩膜边缘略红、暗
  col *= mix(1.0, 0.82, smoothstep(0.6, 1.0, r));
  float fib = vnoise(vec3(atan(q.y, q.x) * 12.0, r * 30.0, 0.0));
  vec3 irisCol = uIris * (0.75 + 0.5 * fib) * mix(1.25, 0.7, smoothstep(0.0, ir, r));
  float pupilR = uPupil * ir;
  float pr = uSlit > 0.5 ? length(vec2(q.x * 3.2, q.y)) * 0.64 : r;
  col = mix(col, irisCol, 1.0 - smoothstep(ir - 0.03, ir, r));
  col = mix(col, vec3(0.015), 1.0 - smoothstep(pupilR - 0.02, pupilR, pr));
  // 虹膜外缘深色环
  col *= 1.0 - 0.5 * smoothstep(ir - 0.08, ir - 0.01, r) * (1.0 - smoothstep(ir - 0.01, ir + 0.01, r));
  diffuseColor.rgb = col;
}`,
      );
  };
  return mat;
}

/** 骨骼透视层的同源分类配色 */
export const HOMOLOGY = [
  { id: 0, name: "其他骨骼", color: "#e8e0cc" },
  { id: 1, name: "颅骨", color: "#f1e6c8" },
  { id: 2, name: "颌", color: "#ff8a4c" },
  { id: 3, name: "脊柱 / 脊索", color: "#b9c7d8" },
  { id: 4, name: "肋骨", color: "#a8b0b8" },
  { id: 5, name: "肩带 / 腰带", color: "#b58cff" },
  { id: 6, name: "一根骨：肱骨 / 股骨", color: "#4f9dff" },
  { id: 7, name: "两根骨：桡尺骨 / 胫腓骨", color: "#3fd08a" },
  { id: 8, name: "许多小骨：腕 / 踝", color: "#ffd24a" },
  { id: 9, name: "指 / 趾", color: "#ff6fa8" },
  { id: 10, name: "鳍条 / 鳃弓", color: "#7fe0f0" },
  { id: 11, name: "听小骨", color: "#ff4040" },
] as const;

export function boneMaterial() {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0, emissive: new THREE.Color("#ffffff"), emissiveIntensity: 0.18 });
  mat.customProgramCacheKey = () => "bone";
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance *= diffuseColor.rgb;");
  };
  return mat;
}
