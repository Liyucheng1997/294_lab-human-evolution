import * as THREE from "three";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { FullScreenQuad } from "three/examples/jsm/postprocessing/Pass.js";

/**
 * 电影级后期管线（自研，替代 EffectComposer 链）：
 *   1. 场景 → 多重采样 HDR 目标（同时解析出深度）
 *   2. 半分辨率：环境光遮蔽 + 体积光（逐步采样平行光阴影图，光束会被生物与枝叶真实遮断）
 *   3. 双边模糊
 *   4. 合成：遮蔽、水下焦散 / 林间光斑、按高度衰减的大气、体积光、弥散圆
 *   5. 景深（黄金角散景）→ 辉光 → 色调映射与调色
 */

export interface CineParams {
  /** 大气：颜色、朝向太阳时的颜色、密度、随高度衰减、起始距离 */
  fogColor: THREE.Color;
  fogSun: THREE.Color;
  fogDensity: number;
  fogFalloff: number;
  fogBase: number;
  fogStart: number;
  fogMax: number;
  /** 介质吸收（水下红光先消失），每单位距离 */
  absorb: THREE.Vector3;
  /** 体积光强度 / 颜色 / 最远距离 / 介质高度衰减 */
  shaft: number;
  shaftColor: THREE.Color;
  shaftDist: number;
  shaftFalloff: number;
  /** 光的“花纹”：0 无，1 水面焦散，2 枝叶缝隙 */
  gobo: 0 | 1 | 2;
  goboScale: number;
  /** 把花纹投到物体表面的强度 */
  goboSurface: number;
  /** 前向散射集中度 */
  phase: number;
  /** 景深：最大弥散圆占画面高度的比例；清晰范围 */
  dof: number;
  dofRange: number;
  ao: number;
  contrast: number;
  saturation: number;
  shadowTint: THREE.Color;
  highTint: THREE.Color;
}

export const cineDefaults = (o: Partial<CineParams> = {}): CineParams => ({
  fogColor: new THREE.Color("#8fa0b0"),
  fogSun: new THREE.Color("#ffe0b0"),
  fogDensity: 0,
  fogFalloff: 0,
  fogBase: 0,
  fogStart: 0,
  fogMax: 1,
  absorb: new THREE.Vector3(0, 0, 0),
  shaft: 0,
  shaftColor: new THREE.Color("#ffffff"),
  shaftDist: 30,
  shaftFalloff: 0,
  gobo: 0,
  goboScale: 1,
  goboSurface: 0,
  phase: 0.6,
  dof: 0.008,
  dofRange: 0.2,
  ao: 1,
  contrast: 1.06,
  saturation: 1.05,
  shadowTint: new THREE.Color(1, 1, 1),
  highTint: new THREE.Color(1, 1, 1),
  ...o,
});

const VERT = /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

/** 水面焦散 / 枝叶光斑：沿太阳方向投影，场景与体积光共用同一张“花纹” */
export const GOBO_GLSL = /* glsl */ `
float caustic(vec2 p, float t) {
  p = mod(p * 6.2831853, 6.2831853) - 250.0;
  vec2 i = p;
  float c = 1.0;
  for (int n = 0; n < 4; n++) {
    float tt = t * (1.0 - (3.5 / float(n + 1)));
    i = p + vec2(cos(tt - i.x) + sin(tt + i.y), sin(tt - i.y) + cos(tt + i.x));
    c += 1.0 / length(vec2(p.x / (sin(i.x + tt) / 0.005), p.y / (cos(i.y + tt) / 0.005)));
  }
  c /= 4.0;
  c = 1.17 - pow(c, 1.4);
  return clamp(pow(abs(c), 8.0), 0.0, 4.0);
}
float gh(vec2 p){ p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
float gn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(gh(i), gh(i+vec2(1,0)), f.x), mix(gh(i+vec2(0,1)), gh(i+vec2(1,1)), f.x), f.y); }
float leafGobo(vec2 p, float t) {
  vec2 sway = vec2(sin(t * 0.7), cos(t * 0.53)) * 0.06;
  float a = gn(p + sway) * 0.6 + gn(p * 2.3 + sway * 2.0 + 7.0) * 0.4;
  return smoothstep(0.42, 0.66, a);
}
`;

const COMMON = /* glsl */ `
#include <packing>
uniform sampler2D tDepth;
uniform mat4 uInvViewProj;
uniform mat4 uInvProj;
uniform vec3 uCam;
uniform vec3 uSunDir;
uniform vec3 uGoboT;
uniform vec3 uGoboB;
uniform int uGobo;
uniform float uGoboScale;
uniform float uTime;
varying vec2 vUv;
${GOBO_GLSL}
vec3 worldAt(vec2 uv, float d){ vec4 p = uInvViewProj * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0); return p.xyz / p.w; }
vec3 viewAt(vec2 uv, float d){ vec4 p = uInvProj * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0); return p.xyz / p.w; }
float goboAt(vec3 w){
  if (uGobo == 0) return 1.0;
  vec2 q = vec2(dot(w, uGoboT), dot(w, uGoboB)) * uGoboScale;
  if (uGobo == 1) return caustic(q * 0.16, uTime * 0.55);
  return leafGobo(q, uTime);
}
float ign(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
`;

const HALF_FRAG = /* glsl */ `
${COMMON}
uniform sampler2D tShadow;
uniform mat4 uShadowMat;
uniform float uShadowOn;
uniform float uShaft, uShaftDist, uShaftFalloff, uFogBase, uPhase;
uniform vec3 uShaftColor;
uniform float uAoRadius, uAoOn;
uniform vec2 uTexel;
uniform float uProjScale;
float lit(vec3 w){
  if (uShadowOn < 0.5) return 1.0;
  vec4 s = uShadowMat * vec4(w, 1.0);
  s.xyz /= s.w;
  if (s.x < 0.0 || s.x > 1.0 || s.y < 0.0 || s.y > 1.0 || s.z > 1.0) return 1.0;
  float d = unpackRGBAToDepth(texture2D(tShadow, s.xy));
  return step(s.z - 0.0015, d);
}
void main(){
  float d = texture2D(tDepth, vUv).x;
  float dither = ign(gl_FragCoord.xy);
  float ao = 1.0;
  if (uAoOn > 0.5 && d < 0.99999) {
    vec3 P = viewAt(vUv, d);
    vec3 Px = viewAt(vUv + vec2(uTexel.x, 0.0), texture2D(tDepth, vUv + vec2(uTexel.x, 0.0)).x) - P;
    vec3 Px2 = P - viewAt(vUv - vec2(uTexel.x, 0.0), texture2D(tDepth, vUv - vec2(uTexel.x, 0.0)).x);
    vec3 Py = viewAt(vUv + vec2(0.0, uTexel.y), texture2D(tDepth, vUv + vec2(0.0, uTexel.y)).x) - P;
    vec3 Py2 = P - viewAt(vUv - vec2(0.0, uTexel.y), texture2D(tDepth, vUv - vec2(0.0, uTexel.y)).x);
    vec3 dx = abs(Px.z) < abs(Px2.z) ? Px : Px2;
    vec3 dy = abs(Py.z) < abs(Py2.z) ? Py : Py2;
    vec3 N = normalize(cross(dx, dy));
    float rad = uAoRadius;
    float sr = clamp(rad * uProjScale / -P.z, 0.004, 0.16);
    float sum = 0.0;
    float a0 = dither * 6.2831853;
    const int S = 14;
    for (int i = 0; i < S; i++) {
      float u = (float(i) + 0.5) / float(S);
      float a = a0 + u * 6.2831853 * 5.0;
      vec2 uv = vUv + vec2(cos(a), sin(a)) * sr * u * vec2(uTexel.x / uTexel.y, 1.0);
      float sd = texture2D(tDepth, uv).x;
      if (sd >= 0.99999) continue;
      vec3 v = viewAt(uv, sd) - P;
      float vv = dot(v, v);
      float vn = dot(v, N) - rad * 0.03 - 0.002 * -P.z;
      float f = max(1.0 - vv / (rad * rad * 1.8), 0.0);
      sum += f * f * max(vn, 0.0) / (sqrt(vv) + 1e-4);
    }
    ao = clamp(1.0 - sum / float(S) * 3.4, 0.0, 1.0);
  }
  vec3 vol = vec3(0.0);
  if (uShaft > 0.0) {
    vec3 W = worldAt(vUv, min(d, 0.99999));
    vec3 ray = W - uCam;
    float L = length(ray);
    ray /= L;
    if (d >= 0.99999) L = uShaftDist;
    L = min(L, uShaftDist);
    const int N = 26;
    float stepL = L / float(N);
    float acc = 0.0;
    for (int i = 0; i < N; i++) {
      float t = (float(i) + dither) * stepL;
      vec3 w = uCam + ray * t;
      float dens = exp(-max(0.0, w.y - uFogBase) * uShaftFalloff);
      float g = goboAt(w);
      if (uGobo == 1) g = min(g, 1.6);
      acc += lit(w) * g * dens;
    }
    acc *= stepL / uShaftDist;
    float c = dot(ray, uSunDir);
    float k = uPhase;
    float ph = (1.0 - k * k) / pow(1.0 + k * k - 2.0 * k * c, 1.5);
    vol = uShaftColor * uShaft * acc * mix(0.35, 1.0, clamp(ph * 0.35, 0.0, 2.2));
  }
  gl_FragColor = vec4(vol, ao);
}`;

const BLUR_FRAG = /* glsl */ `
#include <packing>
uniform sampler2D tIn, tDepth; uniform vec2 uDir; uniform float uNear, uFar; varying vec2 vUv;
float lin(float d){ return -perspectiveDepthToViewZ(d, uNear, uFar); }
void main(){
  float z0 = lin(texture2D(tDepth, vUv).x);
  vec4 s = vec4(0.0); float ws = 0.0;
  for (int i = -4; i <= 4; i++) {
    vec2 uv = vUv + uDir * float(i);
    float z = lin(texture2D(tDepth, uv).x);
    float w = exp(-float(i * i) * 0.09) * exp(-abs(z - z0) / (z0 * 0.03 + 1e-3));
    s += texture2D(tIn, uv) * w; ws += w;
  }
  gl_FragColor = s / ws;
}`;

const COMP_FRAG = /* glsl */ `
${COMMON}
uniform sampler2D tColor, tHalf;
uniform vec3 uFogColor, uFogSun, uAbsorb;
uniform float uDim, uFogDensity, uFogFalloff, uFogBase, uFogStart, uFogMax, uAoAmt, uGoboSurface, uFocus, uDof, uDofRange, uNear, uFar;
uniform vec2 uTexel;
void main(){
  vec3 col = texture2D(tColor, vUv).rgb;
  col = min(col, vec3(60.0));
  float d = texture2D(tDepth, vUv).x;
  vec4 h = texture2D(tHalf, vUv);
  bool sky = d >= 0.99999;
  float coc = 0.0;
  if (!sky) {
    vec3 W = worldAt(vUv, d);
    vec3 ray = W - uCam; float L = length(ray); ray /= L;
    float ao = mix(1.0, h.a, uAoAmt);
    // 遮蔽处偏暖，避免死黑
    col *= mix(vec3(ao), pow(vec3(ao), vec3(0.82, 0.95, 1.05)), 0.7);
    if (uGobo > 0 && uGoboSurface > 0.0) {
      vec3 Wx = worldAt(vUv + vec2(uTexel.x, 0.0), texture2D(tDepth, vUv + vec2(uTexel.x, 0.0)).x) - W;
      vec3 Wy = worldAt(vUv + vec2(0.0, uTexel.y), texture2D(tDepth, vUv + vec2(0.0, uTexel.y)).x) - W;
      vec3 N = normalize(cross(Wx, Wy));
      float nl = clamp(dot(N, uSunDir) * 1.2 + 0.1, 0.0, 1.0);
      float g = goboAt(W);
      if (uGobo == 1) col *= 1.0 + g * uGoboSurface * nl * exp(-L * 0.04);
      else col *= mix(1.0, 0.35 + g * 1.0, uGoboSurface * nl * exp(-L * 0.03));
    }
    col *= exp(-uAbsorb * L);
    float fl = max(0.0, L - uFogStart);
    float dens = uFogDensity;
    if (uFogFalloff > 0.0) {
      // 指数高度雾的解析积分
      float y0 = uCam.y - uFogBase;
      float ry = ray.y * uFogFalloff;
      float k = abs(ry) > 1e-4 ? (1.0 - exp(-min(ry * fl, 40.0))) / (ry * max(fl, 1e-3)) : 1.0;
      dens *= exp(-y0 * uFogFalloff) * clamp(k, 0.0, 8.0);
    }
    float f = min(uFogMax, 1.0 - exp(-fl * dens));
    float sd = pow(max(dot(ray, uSunDir), 0.0), 6.0);
    col = mix(col, mix(uFogColor, uFogSun, sd), f);
    float z = -viewAt(vUv, d).z;
    float c = 1.0 - uFocus / z;
    coc = sign(c) * max(0.0, abs(c) - uDofRange);
  } else {
    coc = max(0.0, 1.0 - uDofRange);
  }
  col = (col + h.rgb) * uDim;
  coc = clamp(coc * uDof, -uDof * 1.2, uDof);
  gl_FragColor = vec4(max(col, vec3(0.0)), coc);
}`;

const DOF_FRAG = /* glsl */ `
uniform sampler2D tIn; uniform vec2 uRes; uniform float uRadScale; uniform float uMaxCoc; varying vec2 vUv;
void main(){
  vec4 c0 = texture2D(tIn, vUv);
  vec3 col = c0.rgb; float tot = 1.0;
  float s0 = abs(c0.a) * uRes.y;
  float maxR = uMaxCoc * uRes.y;
  if (maxR < 0.6) { gl_FragColor = vec4(col, 1.0); return; }
  float r = uRadScale;
  float a = 0.0;
  for (int i = 0; i < 90; i++) {
    if (r > maxR) break;
    a += 2.39996323;
    vec4 s = texture2D(tIn, vUv + vec2(cos(a), sin(a)) * r / uRes);
    float sz = abs(s.a) * uRes.y;
    if (s.a > c0.a) sz = min(sz, s0 * 2.0);
    float m = smoothstep(r - 0.75, r + 0.75, sz);
    vec3 sc = s.rgb / (1.0 + max(max(s.r, s.g), s.b) * 0.05);
    col += mix(col / tot, sc, m);
    tot += 1.0;
    r += uRadScale / r;
  }
  gl_FragColor = vec4(col / tot, 1.0);
}`;

const OUT_FRAG = /* glsl */ `
uniform sampler2D tIn; uniform float uExposure, uTime, uVignette, uGrain, uAberration, uContrast, uSaturation, uFlash;
uniform vec3 uTint, uShadowTint, uHighTint, uFlashColor; uniform vec2 uCenter; varying vec2 vUv;
vec3 RRTAndODTFit(vec3 v){ vec3 a = v * (v + 0.0245786) - 0.000090537; vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081; return a / b; }
vec3 aces(vec3 c){
  const mat3 I = mat3(0.59719,0.07600,0.02840, 0.35458,0.90834,0.13383, 0.04823,0.01566,0.83777);
  const mat3 O = mat3(1.60475,-0.10208,-0.00327, -0.53108,1.10813,-0.07276, -0.07367,-0.00605,1.07602);
  c = I * (c / 0.6); c = RRTAndODTFit(c); return clamp(O * c, 0.0, 1.0);
}
float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
void main(){
  vec2 c = vUv - 0.5;
  vec3 col;
  float ab = uAberration * dot(c, c) * 4.0;
  if (ab > 0.00005) col = vec3(texture2D(tIn, vUv + c * ab).r, texture2D(tIn, vUv).g, texture2D(tIn, vUv - c * ab).b);
  else col = texture2D(tIn, vUv).rgb;
  col += uFlashColor * uFlash * exp(-dot(c, c) * 5.0);
  col *= uExposure * uTint;
  float v = smoothstep(1.0, 0.25, length((vUv - uCenter) * vec2(1.15, 1.0)));
  col *= mix(1.0 - uVignette, 1.0, v);
  col = aces(col);
  float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = mix(vec3(l), col, uSaturation);
  col *= mix(uShadowTint, uHighTint, smoothstep(0.05, 0.7, l));
  col = mix(col, col * col * (3.0 - 2.0 * col), (uContrast - 1.0) * 2.0);
  col = clamp(col, 0.0, 1.0);
  col = mix(col * 12.92, 1.055 * pow(col, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, col));
  col += (h(vUv * 1000.0 + fract(uTime) * 17.0) - 0.5) * uGrain;
  gl_FragColor = vec4(col, 1.0);
}`;

const pass = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>) =>
  new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false, toneMapped: false });

const U = <T>(value: T) => ({ value });

export class CinePipeline {
  private rtScene: THREE.WebGLRenderTarget;
  private rtHalfA: THREE.WebGLRenderTarget;
  private rtHalfB: THREE.WebGLRenderTarget;
  private rtComp: THREE.WebGLRenderTarget;
  private rtDof: THREE.WebGLRenderTarget;
  private quad = new FullScreenQuad();
  readonly bloom: UnrealBloomPass;
  private common = {
    tDepth: U<THREE.Texture | null>(null),
    uInvViewProj: U(new THREE.Matrix4()),
    uInvProj: U(new THREE.Matrix4()),
    uCam: U(new THREE.Vector3()),
    uSunDir: U(new THREE.Vector3(0, 1, 0)),
    uGoboT: U(new THREE.Vector3(1, 0, 0)),
    uGoboB: U(new THREE.Vector3(0, 0, 1)),
    uGobo: U(0),
    uGoboScale: U(1),
    uTime: U(0),
    uTexel: U(new THREE.Vector2()),
    uFogBase: U(0),
    uNear: U(0.1),
    uFar: U(100),
  };
  private half = pass(HALF_FRAG, {
    ...this.common,
    tShadow: U<THREE.Texture | null>(null),
    uShadowMat: U(new THREE.Matrix4()),
    uShadowOn: U(0),
    uShaft: U(0),
    uShaftDist: U(20),
    uShaftFalloff: U(0),
    uPhase: U(0.6),
    uShaftColor: U(new THREE.Color()),
    uAoRadius: U(0.3),
    uAoOn: U(1),
    uProjScale: U(1),
  });
  private blur = pass(BLUR_FRAG, { tIn: U<THREE.Texture | null>(null), tDepth: this.common.tDepth, uDir: U(new THREE.Vector2()), uNear: this.common.uNear, uFar: this.common.uFar });
  private comp = pass(COMP_FRAG, {
    ...this.common,
    tColor: U<THREE.Texture | null>(null),
    tHalf: U<THREE.Texture | null>(null),
    uDim: U(1),
    uFogColor: U(new THREE.Color()),
    uFogSun: U(new THREE.Color()),
    uAbsorb: U(new THREE.Vector3()),
    uFogDensity: U(0),
    uFogFalloff: U(0),
    uFogStart: U(0),
    uFogMax: U(1),
    uAoAmt: U(1),
    uGoboSurface: U(0),
    uFocus: U(5),
    uDof: U(0),
    uDofRange: U(0.2),
  });
  private dof = pass(DOF_FRAG, { tIn: U<THREE.Texture | null>(null), uRes: U(new THREE.Vector2()), uRadScale: U(1.5), uMaxCoc: U(0) });
  readonly out = pass(OUT_FRAG, {
    tIn: U<THREE.Texture | null>(null),
    uExposure: U(1),
    uTime: U(0),
    uVignette: U(0.3),
    uGrain: U(0.025),
    uAberration: U(0),
    uContrast: U(1.05),
    uSaturation: U(1),
    uFlash: U(0),
    uFlashColor: U(new THREE.Color("#ffd9a0")),
    uTint: U(new THREE.Color(1, 1, 1)),
    uShadowTint: U(new THREE.Color(1, 1, 1)),
    uHighTint: U(new THREE.Color(1, 1, 1)),
    uCenter: U(new THREE.Vector2(0.5, 0.5)),
  });
  params: CineParams = cineDefaults();
  aoRadius = 0.4;
  focus = 5;
  dim = 1;
  /** 不受景深与大气影响的叠加场景（粒子） */
  overlay: THREE.Scene | null = null;
  /** 画质档：0 最高，1 省略景深，2 再关闭体积光与遮蔽 */
  tier = 0;
  private w = 1;
  private h = 1;

  constructor(private renderer: THREE.WebGLRenderer) {
    const hdr = { type: THREE.HalfFloatType, depthBuffer: false };
    this.rtScene = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
    this.rtScene.depthTexture = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType);
    this.rtHalfA = new THREE.WebGLRenderTarget(1, 1, hdr);
    this.rtHalfB = new THREE.WebGLRenderTarget(1, 1, hdr);
    this.rtComp = new THREE.WebGLRenderTarget(1, 1, hdr);
    this.rtDof = new THREE.WebGLRenderTarget(1, 1, hdr);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.25, 0.7, 1.0);
    this.bloom.renderToScreen = false;
  }

  setSize(w: number, h: number) {
    w = Math.max(2, Math.floor(w));
    h = Math.max(2, Math.floor(h));
    if (w === this.w && h === this.h) return;
    this.w = w;
    this.h = h;
    this.rtScene.setSize(w, h);
    this.rtComp.setSize(w, h);
    this.rtDof.setSize(w, h);
    const hw = Math.ceil(w / 2), hh = Math.ceil(h / 2);
    this.rtHalfA.setSize(hw, hh);
    this.rtHalfB.setSize(hw, hh);
    this.bloom.setSize(w, h);
    this.common.uTexel.value.set(1 / w, 1 / h);
    this.dof.uniforms.uRes.value.set(w, h);
  }

  private draw(mat: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null) {
    this.quad.material = mat;
    this.renderer.setRenderTarget(target);
    this.quad.render(this.renderer);
  }

  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, sun: THREE.DirectionalLight, sunDir: THREE.Vector3, t: number, dt: number) {
    const r = this.renderer, P = this.params, c = this.common;
    r.setRenderTarget(this.rtScene);
    r.clear();
    r.render(scene, camera);

    c.tDepth.value = this.rtScene.depthTexture;
    c.uInvProj.value.copy(camera.projectionMatrixInverse);
    c.uInvViewProj.value.copy(camera.matrixWorld).multiply(camera.projectionMatrixInverse);
    camera.getWorldPosition(c.uCam.value);
    c.uSunDir.value.copy(sunDir).normalize();
    c.uGoboT.value.set(0, 1, 0).cross(c.uSunDir.value);
    if (c.uGoboT.value.lengthSq() < 1e-3) c.uGoboT.value.set(1, 0, 0);
    c.uGoboT.value.normalize();
    c.uGoboB.value.copy(c.uSunDir.value).cross(c.uGoboT.value).normalize();
    c.uGobo.value = P.gobo;
    c.uGoboScale.value = P.goboScale;
    c.uTime.value = t;
    c.uFogBase.value = P.fogBase;
    c.uNear.value = camera.near;
    c.uFar.value = camera.far;

    const H = this.half.uniforms;
    const low = this.tier >= 2;
    H.tShadow.value = sun.shadow.map?.texture ?? null;
    H.uShadowOn.value = sun.shadow.map && sun.castShadow ? 1 : 0;
    H.uShadowMat.value.copy(sun.shadow.matrix);
    H.uShaft.value = low ? 0 : P.shaft;
    H.uShaftDist.value = P.shaftDist;
    H.uShaftFalloff.value = P.shaftFalloff;
    H.uShaftColor.value.copy(P.shaftColor);
    H.uPhase.value = P.phase;
    H.uAoRadius.value = this.aoRadius;
    H.uAoOn.value = low || P.ao <= 0 ? 0 : 1;
    H.uProjScale.value = 0.5 / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    this.draw(this.half, this.rtHalfA);
    const B = this.blur.uniforms;
    B.tIn.value = this.rtHalfA.texture;
    B.uDir.value.set(1.2 / this.rtHalfA.width, 0);
    this.draw(this.blur, this.rtHalfB);
    B.tIn.value = this.rtHalfB.texture;
    B.uDir.value.set(0, 1.2 / this.rtHalfA.height);
    this.draw(this.blur, this.rtHalfA);

    const C = this.comp.uniforms;
    C.tColor.value = this.rtScene.texture;
    C.tHalf.value = this.rtHalfA.texture;
    C.uFogColor.value.copy(P.fogColor);
    C.uFogSun.value.copy(P.fogSun);
    C.uAbsorb.value.copy(P.absorb);
    C.uFogDensity.value = P.fogDensity;
    C.uFogFalloff.value = P.fogFalloff;
    C.uFogStart.value = P.fogStart;
    C.uFogMax.value = P.fogMax;
    C.uAoAmt.value = P.ao;
    C.uGoboSurface.value = P.goboSurface;
    C.uFocus.value = this.focus;
    C.uDim.value = this.dim;
    const dofOn = this.tier < 1 ? P.dof : 0;
    C.uDof.value = dofOn;
    C.uDofRange.value = P.dofRange;
    this.draw(this.comp, this.rtComp);

    const D = this.dof.uniforms;
    D.tIn.value = this.rtComp.texture;
    D.uMaxCoc.value = dofOn;
    // 弥散圆越大步距越大，采样数保持在约 70 次以内
    D.uRadScale.value = Math.max(1, (dofOn * this.h) / 9);
    this.draw(this.dof, this.rtDof);

    if (this.overlay) {
      const ac = r.autoClear;
      r.autoClear = false;
      r.setRenderTarget(this.rtDof);
      r.render(this.overlay, camera);
      r.autoClear = ac;
    }
    this.bloom.render(r, null as unknown as THREE.WebGLRenderTarget, this.rtDof, dt, false);

    const O = this.out.uniforms;
    O.tIn.value = this.rtDof.texture;
    O.uTime.value = t;
    O.uContrast.value = P.contrast;
    O.uSaturation.value = P.saturation;
    O.uShadowTint.value.copy(P.shadowTint);
    O.uHighTint.value.copy(P.highTint);
    this.draw(this.out, null);
  }
}
