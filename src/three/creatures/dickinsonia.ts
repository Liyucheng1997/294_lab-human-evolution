import * as THREE from "three";
import { StageModel, disposeGroup } from "../util";
import { organicMaterial } from "../materials";
import { Noise3 } from "../sculpt/noise";

/**
 * 狄更逊水母（Dickinsonia costata）：约 5.6 亿年前，已由化石胆固醇证实为动物。
 * 直接按生长规律生成曲面：节段从后端不断加入，左右两列沿中线错开半节（滑移对称），
 * 越靠两端，“肋”越向轴线收拢。
 */

const L = 2.7, W = 1.95, SEG = 44;

function outline(phi: number) {
  // 前端圆阔、后端略尖
  const x = Math.cos(phi) * L * (Math.cos(phi) > 0 ? 0.97 : 1.03);
  return [x, Math.sin(phi) * W * (1 + 0.05 * Math.cos(phi))] as const;
}

function sheet(side: 1 | -1, noise: Noise3) {
  const NU = 900, NV = 60;
  const pos: number[] = [], col: number[] = [], det: number[] = [], par: number[] = [], idx: number[] = [];
  const c = new THREE.Color(), ridge = new THREE.Color("#d8925c"), groove = new THREE.Color("#7a3a26"), rim = new THREE.Color("#e8bc84"), axisC = new THREE.Color("#a4583a");
  for (let i = 0; i <= NU; i++) {
    const s = i / NU;
    // 后端节段更密：新节段正在生长
    const phi = Math.PI * Math.pow(s, 0.93);
    const [ex, ez] = outline(phi);
    const ax = Math.cos(phi) * L * 0.9;
    const seg = SEG * Math.pow(s, 0.86) + (side > 0 ? 0.5 : 0);
    const f = Math.abs(Math.sin(Math.PI * seg));
    for (let j = 0; j <= NV; j++) {
      const v = j / NV;
      const bend = Math.sin(v * Math.PI) * 0.1 * Math.cos(phi);
      const x = ax + (ex - ax) * v + bend;
      const z = side * ez * v;
      const wob = 1 + noise.fbm(s * 7, v * 1.5, side, 2) * 0.04;
      const dome = 0.2 * Math.pow(Math.max(0, 1 - v ** 2.6), 0.62) * Math.pow(Math.max(0, Math.sin(phi)), 0.28);
      const bulge = 0.075 * Math.pow(f, 0.55) * Math.pow(Math.sin(Math.min(1, v * 1.02 + 0.03) * Math.PI), 0.35) * Math.min(1, Math.sin(phi) * 3 + 0.15);
      const mid = 0.055 * Math.exp(-((v * W) ** 2) / 0.004) - 0.05 * Math.exp(-((v * W - 0.13) ** 2) / 0.003);
      const y = 0.02 + dome + bulge + mid * Math.min(1, Math.sin(phi) * 2) + noise.fbm(x * 1.6, 2, z * 1.6, 3) * 0.02 * (1 - v);
      pos.push(x * wob, y, z * wob);
      c.copy(groove).lerp(ridge, Math.pow(f, 0.8)).lerp(rim, THREE.MathUtils.smoothstep(v, 0.72, 1) * 0.35).lerp(axisC, Math.exp(-((v * W) ** 2) / 0.02));
      const m = 1 + noise.fbm(x * 0.9, 5, z * 0.9, 3) * 0.3;
      col.push(c.r * m, c.g * m, c.b * m);
      det.push(0, 0, 0.5, 0.5);
      par.push(s, v);
      if (i < NU && j < NV) {
        const a = i * (NV + 1) + j, b = a + NV + 1;
        if (side > 0) idx.push(a, b, a + 1, b, b + 1, a + 1);
        else idx.push(a, a + 1, b, b, a + 1, b + 1);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute("aDetail", new THREE.Float32BufferAttribute(det, 4));
  g.setAttribute("aPar", new THREE.Float32BufferAttribute(par, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export async function buildDickinsonia(): Promise<StageModel> {
  const g = new THREE.Group();
  const noise = new Noise3(5);
  const mat = organicMaterial({ roughness: 0.42, clearcoat: 0.55, clearcoatRoughness: 0.35, wrinkleFreq: 16, bump: 0.8, mottle: 0.18, mottleFreq: 3, sss: [0.55, 0.28, 0.16], pores: 1, poreFreq: 70, side: THREE.DoubleSide });
  const u = { uT: { value: 0 }, uCrawl: { value: 0 } };
  const prev = mat.onBeforeCompile, key = mat.customProgramCacheKey();
  mat.customProgramCacheKey = () => key + "-dick";
  mat.onBeforeCompile = (sh, r) => {
    prev.call(mat, sh, r);
    Object.assign(sh.uniforms, u);
    // 蠕动：收缩波自前向后传过每一节，边缘轻轻掀动
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nattribute vec2 aPar; uniform float uT, uCrawl;").replace(
      "#include <skinning_vertex>",
      `#include <skinning_vertex>
{ float w = sin(aPar.x * 13.0 - uT * (1.5 + uCrawl * 2.5));
  transformed.y *= 1.0 + w * (0.07 + uCrawl * 0.22) * (1.0 - aPar.y * 0.5);
  transformed.y += aPar.y * aPar.y * aPar.y * max(0.0, sin(aPar.x * 21.0 - uT * 1.9 + sign(position.z))) * (0.055 + uCrawl * 0.09);
  transformed.x += w * 0.02 * (1.0 + uCrawl * 3.0); }`,
    );
  };
  const body = new THREE.Group();
  for (const sd of [1, -1] as const) {
    const m = new THREE.Mesh(sheet(sd, noise), mat);
    m.castShadow = m.receiveShadow = true;
    m.frustumCulled = false;
    body.add(m);
  }
  g.add(body);
  // 身后留下的取食印痕：微生物席被“消化”后的浅色椭圆
  const trace = new THREE.MeshStandardMaterial({ color: "#a89a6c", roughness: 0.9, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  trace.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec2 vP;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvP = position.xy;");
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec2 vP;").replace("#include <color_fragment>", "#include <color_fragment>\n{ float r = length(vP); float an = abs(sin(atan(vP.y, vP.x) * 22.0)); diffuseColor.rgb *= 0.75 + 0.35 * an; diffuseColor.a *= smoothstep(1.0, 0.8, r) * (0.35 + 0.2 * an); }");
  };
  for (const [x, z, r] of [[-5.4, 2.2, 0.35], [-9.6, 4.6, 0.6]] as const) {
    const t = new THREE.Mesh(new THREE.CircleGeometry(1, 64), trace);
    t.rotation.set(-Math.PI / 2, 0, r);
    t.scale.set(L, W, 1);
    t.position.set(x, 0.06, z);
    t.receiveShadow = true;
    t.userData.noStream = true;
    g.add(t);
  }
  let mode: string | null = null, modeT = 0;
  return {
    group: g,
    metersPerUnit: 0.1 / 2.2,
    lift: 0.05,
    focus: new THREE.Vector3(0, 0.45, 0),
    distance: 7.8,
    azimuth: 0.55,
    elevation: 0.36,
    actions: [{ id: "crawl", label: "在菌席上蠕动觅食" }],
    play: (a) => {
      if (!mode) {
        mode = a;
        modeT = 0;
      }
    },
    activeAction: () => mode,
    follow: body,
    update(t, dt) {
      modeT += dt;
      u.uT.value = t;
      let k = 0;
      if (mode) {
        const T = modeT / 9;
        k = Math.sin(Math.PI * Math.min(1, T));
        body.position.x = Math.sin(Math.PI * Math.min(1, T)) * 1.6;
        if (T >= 1) {
          mode = null;
          body.position.x = 0;
        }
      }
      u.uCrawl.value = k;
    },
    dispose: () => disposeGroup(g),
  };
}
