import * as THREE from "three";

/**
 * 生命之流：上一站的生物化作十余万粒光，卷成一条 DNA 双螺旋，
 * 再凝聚成下一站的生物。形体会消亡，被传下去的只有这条螺旋。
 */

const COUNT = 120000;
const UNIQUE = 40000;

export interface Cloud {
  pos: Float32Array;
  col: Float32Array;
}

const _v = new THREE.Vector3();
const _c = new THREE.Color();

/** 在模型当前姿态的表面取样（蒙皮网格会应用骨骼变换） */
export function sampleModel(root: THREE.Object3D): Cloud {
  const list: Array<{ m: THREE.Mesh; n: number }> = [];
  let total = 0;
  root.updateWorldMatrix(true, true);
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !m.geometry?.attributes.position || (m as unknown as THREE.InstancedMesh).isInstancedMesh || (m.geometry as THREE.InstancedBufferGeometry).isInstancedBufferGeometry) return;
    if (m.userData.noStream) return;
    let p: THREE.Object3D | null = m;
    while (p) {
      if (p.name === "fur" || (!p.visible && p !== root)) return;
      p = p.parent;
    }
    const n = m.geometry.attributes.position.count;
    list.push({ m, n });
    total += n;
  });
  const pos = new Float32Array(UNIQUE * 3), col = new Float32Array(UNIQUE * 3);
  if (!total) return { pos, col };
  let w = 0;
  for (const { m, n } of list) {
    const take = Math.min(UNIQUE - w, Math.max(1, Math.round((n / total) * UNIQUE)));
    const attr = m.geometry.attributes.color as THREE.BufferAttribute | undefined;
    const mat = (Array.isArray(m.material) ? m.material[0] : m.material) as THREE.MeshStandardMaterial;
    for (let i = 0; i < take; i++) {
      const vi = Math.floor(Math.random() * n);
      m.getVertexPosition(vi, _v);
      _v.applyMatrix4(m.matrixWorld);
      pos[w * 3] = _v.x;
      pos[w * 3 + 1] = _v.y;
      pos[w * 3 + 2] = _v.z;
      if (attr) _c.setRGB(attr.getX(vi), attr.getY(vi), attr.getZ(vi));
      else _c.copy(mat.color ?? _c.set("#888"));
      col[w * 3] = _c.r;
      col[w * 3 + 1] = _c.g;
      col[w * 3 + 2] = _c.b;
      w++;
    }
    if (w >= UNIQUE) break;
  }
  for (; w < UNIQUE; w++) {
    const s = Math.floor(Math.random() * Math.max(1, w));
    for (let k = 0; k < 3; k++) {
      pos[w * 3 + k] = pos[s * 3 + k];
      col[w * 3 + k] = col[s * 3 + k];
    }
  }
  return { pos, col };
}

/** 序幕：原始汤里的一团星云 */
export function nebula(center: THREE.Vector3, size: number): Cloud {
  const pos = new Float32Array(UNIQUE * 3), col = new Float32Array(UNIQUE * 3);
  for (let i = 0; i < UNIQUE; i++) {
    const r = Math.pow(Math.random(), 0.6) * size * 1.6, a = Math.random() * Math.PI * 2 + r * 0.8, h = (Math.random() - 0.5) * size * 0.35 * (1.6 - r / size / 1.2);
    pos[i * 3] = center.x + Math.cos(a) * r;
    pos[i * 3 + 1] = center.y + h;
    pos[i * 3 + 2] = center.z + Math.sin(a) * r;
    _c.setHSL(0.08 + Math.random() * 0.45, 0.6, 0.45);
    col[i * 3] = _c.r;
    col[i * 3 + 1] = _c.g;
    col[i * 3 + 2] = _c.b;
  }
  return { pos, col };
}

export class LifeStream {
  readonly scene = new THREE.Scene();
  private geo = new THREE.BufferGeometry();
  private mat: THREE.ShaderMaterial;
  private pts: THREE.Points;
  /** 0 → 1；停在 HOLD 等待下一站就绪 */
  t = 1;
  active = false;
  private ready = false;
  private spin = 0;
  static HOLD = 0.5;
  static DURATION = 4.2;

  constructor() {
    for (const n of ["aA", "aB", "aCA", "aCB"]) this.geo.setAttribute(n, new THREE.BufferAttribute(new Float32Array(COUNT * 3), 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(COUNT * 3), 3));
    const r = new Float32Array(COUNT * 4);
    for (let i = 0; i < r.length; i++) r[i] = Math.random();
    this.geo.setAttribute("aR", new THREE.BufferAttribute(r, 4));
    this.mat = new THREE.ShaderMaterial({
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uT: { value: 0 }, uSpin: { value: 0 }, uC: { value: new THREE.Vector3() }, uSize: { value: 5 },
        uX: { value: new THREE.Vector3(1, 0, 0) }, uY: { value: new THREE.Vector3(0, 1, 0) }, uZ: { value: new THREE.Vector3(0, 0, 1) },
        uPx: { value: 2 }, uGain: { value: 1 },
      },
      vertexShader: /* glsl */ `
        attribute vec3 aA, aB, aCA, aCB; attribute vec4 aR;
        uniform float uT, uSpin, uSize, uPx, uGain; uniform vec3 uC, uX, uY, uZ;
        varying vec3 vC; varying float vA;
        float ss(float a, float b, float x){ x = clamp((x - a) / (b - a), 0.0, 1.0); return x * x * x * (x * (x * 6.0 - 15.0) + 10.0); }
        void main(){
          float u = aR.x;
          float s = aR.y < 0.5 ? 0.0 : 3.14159265;
          float turns = 3.6;
          float R = uSize * 0.085;
          vec3 g = vec3(aR.z + aR.w - 1.0, fract(aR.z * 7.3) + fract(aR.w * 5.1) - 1.0, fract(aR.z * 13.7) + fract(aR.w * 11.3) - 1.0);
          vec3 h; vec3 hc;
          if (aR.z > 0.3) {
            float a = u * turns * 6.2831853 + s + uSpin;
            h = vec3(cos(a) * R, (u - 0.5) * uSize * 0.95, sin(a) * R) + g * uSize * 0.0065;
            hc = s < 1.0 ? vec3(1.0, 0.62, 0.25) : vec3(0.25, 0.72, 1.0);
          } else {
            float bp = (floor(u * 40.0) + 0.5) / 40.0;
            float a = bp * turns * 6.2831853 + uSpin;
            float q = aR.w * 2.0 - 1.0;
            h = vec3(cos(a) * R * q, (bp - 0.5) * uSize * 0.95, sin(a) * R * q) + g * uSize * 0.0022;
            float k = fract(sin(bp * 91.7) * 437.5);
            bool l = q < 0.0;
            hc = k < 0.5 ? (l ? vec3(0.95, 0.35, 0.3) : vec3(0.95, 0.85, 0.35)) : (l ? vec3(0.35, 0.9, 0.55) : vec3(0.65, 0.45, 1.0));
          }
          vec3 H = uC + uX * h.x + uY * h.y + uZ * h.z;
          float d1 = 0.02 + aR.w * 0.17, d2 = 0.56 + (0.5 * u + 0.5 * aR.z) * 0.14;
          float p1 = ss(d1, d1 + 0.26, uT), p2 = ss(d2, d2 + 0.23, uT);
          float w1 = sin(p1 * 3.14159), w2 = sin(p2 * 3.14159);
          vec3 sw = vec3(sin(aA.y * 5.0 / uSize + aR.x * 9.0 + uT * 9.0), cos(aA.x * 6.0 / uSize + aR.y * 9.0 + uT * 7.0), sin(aA.z * 6.0 / uSize + aR.z * 8.0 - uT * 8.0));
          vec3 p = mix(mix(aA, H, p1) + sw * uSize * 0.07 * w1, aB, p2) + sw.zxy * uSize * 0.05 * w2;
          vC = mix(mix(aCA * 1.4 + 0.05, hc, p1), aCB * 1.4 + 0.05, p2 * p2);
          float born = smoothstep(0.0, 0.05, uT), die = 1.0 - smoothstep(0.93, 1.0, uT);
          float tw = 0.7 + 0.6 * fract(aR.w * 57.0 + uSpin * 0.35);
          vA = born * die * tw * uGain * mix(0.75, 1.0, w1 + w2);
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          float z = uSize / max(0.1, -mv.z);
          gl_PointSize = clamp(uPx * z * (0.6 + aR.w * aR.w * 1.7), 1.0, 14.0);
        }`,
      fragmentShader: /* glsl */ `varying vec3 vC; varying float vA; void main(){ vec2 q = gl_PointCoord - 0.5; float d = dot(q, q) * 4.0; if (d > 1.0) discard; float a = (1.0 - d); gl_FragColor = vec4(vC * a * a * vA, 1.0); }`,
    });
    this.pts = new THREE.Points(this.geo, this.mat);
    this.pts.frustumCulled = false;
    this.scene.add(this.pts);
    this.pts.visible = false;
  }

  private write(which: "A" | "B", c: Cloud, jitter: number) {
    const p = this.geo.getAttribute(`a${which}`) as THREE.BufferAttribute, k = this.geo.getAttribute(`aC${which}`) as THREE.BufferAttribute;
    const pa = p.array as Float32Array, ka = k.array as Float32Array;
    for (let i = 0; i < COUNT; i++) {
      const s = (i % UNIQUE) * 3, o = i * 3;
      for (let j = 0; j < 3; j++) {
        pa[o + j] = c.pos[s + j] + (Math.random() - 0.5) * jitter;
        ka[o + j] = c.col[s + j];
      }
    }
    p.needsUpdate = true;
    k.needsUpdate = true;
  }

  begin(from: Cloud, size: number) {
    this.write("A", from, size * 0.006);
    this.t = 0;
    this.ready = false;
    this.active = true;
    this.pts.visible = true;
  }

  release(to: Cloud, size: number) {
    this.write("B", to, size * 0.006);
    this.ready = true;
  }

  cancel() {
    this.active = false;
    this.pts.visible = false;
    this.t = 1;
  }

  get atHelix() {
    return !this.active || this.t >= LifeStream.HOLD - 0.02;
  }

  /** 场景亮度：化光时暗下去，凝聚时亮起来 */
  get dim() {
    if (!this.active) return 1;
    const s = (a: number, b: number) => THREE.MathUtils.smoothstep(this.t, a, b);
    return Math.max(1 - s(0.03, 0.3), s(0.66, 0.98));
  }

  update(dt: number, camera: THREE.PerspectiveCamera, center: THREE.Vector3, size: number, px: number) {
    if (!this.active) return;
    const cap = this.ready ? 1 : LifeStream.HOLD;
    this.t = Math.min(cap, this.t + dt / LifeStream.DURATION);
    this.spin += dt * 1.15;
    const u = this.mat.uniforms;
    u.uT.value = this.t;
    u.uSpin.value = this.spin;
    u.uC.value.copy(center);
    u.uSize.value = size;
    u.uPx.value = px;
    camera.updateMatrixWorld();
    const X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3();
    camera.matrixWorld.extractBasis(X, Y, Z);
    // 螺旋在画面中略微倾斜
    const a = 0.5;
    u.uY.value.copy(Y).multiplyScalar(Math.cos(a)).addScaledVector(X, Math.sin(a)).addScaledVector(Z, 0.18).normalize();
    u.uX.value.copy(X).multiplyScalar(Math.cos(a)).addScaledVector(Y, -Math.sin(a)).normalize();
    u.uZ.value.crossVectors(u.uX.value, u.uY.value).normalize();
    if (this.t >= 1) this.cancel();
  }
}
