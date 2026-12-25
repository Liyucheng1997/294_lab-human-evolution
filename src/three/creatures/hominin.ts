import * as THREE from "three";
import { StageModel, FrameContext, disposeGroup } from "../util";
import { createRig, geometryFrom, skinnedFrom, Poser, Rig, anchor, keys } from "../sculpt/rig";
import { meshAsync } from "../sculpt/meshPool";
import { organicMaterial, furShells, furStrands, eyeMaterial, ghostMaterial, boneMaterial, HOMOLOGY } from "../materials";
import { HOMININS, HomSpec, sculptHominin, fineRegion, sideName, HomGeo } from "./homininSculpt";
import { homininSkeleton } from "./homininSkeleton";
import { makeHandaxe, makeHammerstone, makeCore, makeSpear, makeFlake } from "./tools";
import { T3 } from "../sculpt/vec";

type Mode = "idle" | "walk" | "run" | "knap" | "throw";

const ACTIONS: Record<string, Array<{ id: Mode; label: string; loop?: boolean }>> = {
  ardipithecus: [{ id: "walk", label: "双足行走一圈" }],
  australopithecus: [{ id: "walk", label: "走过火山灰（留下足迹）" }],
  habilis: [{ id: "knap", label: "打制石器", loop: true }, { id: "walk", label: "行走" }],
  erectus: [{ id: "run", label: "耐力奔跑" }, { id: "walk", label: "行走" }],
  sapiens: [{ id: "throw", label: "投掷长矛" }, { id: "walk", label: "行走" }],
};

/** 预先在 worker 中网格化（切站前预取） */
export function prepareHominin(id: string) {
  const sp = HOMININS[id];
  const { sculpt, geo } = sculptHominin(sp);
  const region = fineRegion(geo);
  const body = meshAsync(`${id}:body`, sculpt.prims, { voxel: 0.0048, region, regionMode: "outside", overlap: 0.012 });
  const fine = meshAsync(`${id}:fine`, sculpt.prims, { voxel: 0.0019, region, regionMode: "inside" });
  const hasFur = sp.fur > 0.05 || sp.scalpHair > 0;
  const furBounds = sp.fur > 0.05 ? undefined : new THREE.Box3(new THREE.Vector3(-0.3, geo.regions.neckCut, -0.3), new THREE.Vector3(0.3, 3, 0.4));
  const fur = hasFur ? meshAsync(`${id}:fur`, sculpt.prims, { voxel: 0.009, bounds: furBounds }) : Promise.resolve(null);
  return { sp, sculpt, geo, body, fine, fur };
}

export async function buildHomininModel(id: string): Promise<StageModel> {
  const prep = prepareHominin(id);
  const { sp, sculpt, geo } = prep;
  const [bodyData, fineData, furData] = await Promise.all([prep.body, prep.fine, prep.fur]);
  const rig = createRig(sculpt);
  const g = new THREE.Group();
  g.add(rig.root);

  // ---- 皮肤：身体粗网格 + 头/手/脚细网格，交界处无缝 ----
  const skinLook = {
    roughness: sp.fur > 0.5 ? 0.7 : 0.58,
    sheen: 0.2,
    sheenColor: "#b08a78",
    sheenRoughness: 0.5,
    wrinkleFreq: 150,
    bump: 0.0016,
    pores: 1.6,
    poreFreq: 1100,
    mottle: 0.16,
    mottleFreq: 22,
    sss: [0.42, 0.16, 0.09] as [number, number, number],
    blotch: 0.12,
    blotchColor: "#8a3a28",
  };
  const skinMat = organicMaterial(skinLook);
  const body = skinnedFrom(rig, geometryFrom(bodyData), skinMat);
  const fine = skinnedFrom(rig, geometryFrom(fineData), skinMat);
  const skins = [body, fine];

  // ---- 毛发 ----
  let fur: THREE.Group | null = null;
  if (furData) {
    const furGeo = geometryFrom(furData);
    const bodyFur = sp.fur > 0.05;
    fur = new THREE.Group();
    fur.name = "fur";
    // 底绒：少量壳层填满毛根；外层：几万根真实毛发丝
    const tintGeo = furGeo.attributes.color as THREE.BufferAttribute, det = furGeo.attributes.aDetail as THREE.BufferAttribute;
    const fc = new THREE.Color(sp.furColor), hc = new THREE.Color(sp.hairColor);
    const headY = geo.regions.neckCut;
    if (bodyFur) for (let i = 0; i < tintGeo.count; i++) if (det.getX(i) > 0.05) {
      const c = sp.scalpHair > 0 && (furGeo.attributes.position as THREE.BufferAttribute).getY(i) > headY ? hc : fc;
      tintGeo.setXYZ(i, c.r, c.g, c.b);
    }
    const shells = furShells(body, { ...skinLook, roughness: 0.9, sheen: 0 }, { shells: 6, length: (bodyFur ? sp.furLen : Math.min(0.012, sp.hairLen)) * 0.42, density: 700, comb: [0, -0.9, -0.2], rootDark: 0.35, tipLight: 0.8, thickness: 0.95 }, furGeo);
    fur.add(shells);
    const neckY = geo.regions.neckCut, O = geo.O;
    const comb = (p: THREE.Vector3, n: THREE.Vector3, out: THREE.Vector3) => {
      if (p.y > neckY) out.set((p.x - O[0]) * 7, p.z > O[2] - 0.01 ? 0.05 : -0.95, -1.1);
      else if (Math.abs(p.x) > sp.shoulderHalf + 0.03 && p.y < geo.shoulderY - sp.upperArm) out.set(Math.sign(p.x) * 0.25, 0.7, -0.7);
      else out.set(p.x * 0.8, -1, n.z > 0 ? 0.1 : -0.25);
    };
    if (bodyFur) {
      fur.add(furStrands(body, furGeo, { count: 95000, length: sp.furLen, width: 0.00075, comb, lay: 0.68, droop: 0.45, rootDark: 0.5, tipLight: 1.35, tipTint: "#ffe6c8", clump: 0.75, gloss: 0.5, seed: 3 }));
    } else if (id === "sapiens") {
      // 紧密卷曲的短发
      fur.add(furStrands(body, furGeo, { count: 46000, length: 0.017, width: 0.0006, comb: (_p, n, o) => o.set(n.z, n.x, n.y), lay: 0.35, droop: 0, curl: 0.42, rootDark: 0.6, tipLight: 1.5, clump: 1, gloss: 0.35, segments: 7, seed: 5 }));
    } else {
      fur.add(furStrands(body, furGeo, { count: 62000, length: sp.hairLen, width: 0.0007, comb, lay: 0.72, droop: 0.7, curl: 0.05, rootDark: 0.6, tipLight: 1.6, tipTint: "#ffd8b0", clump: 0.8, gloss: 0.45, segments: 6, seed: 5 }));
    }
    rig.root.add(fur);
  }

  // ---- 眼睛 ----
  const eyeMat = eyeMaterial(sp.iris, { sclera: sp.sclera, irisSize: sp.sclera.startsWith("#e") || sp.sclera.startsWith("#d") ? 0.46 : 0.55 });
  const eyes: THREE.Mesh[] = [];
  geo.eyes.forEach((E, i) => {
    const n = sideName(i === 0 ? 1 : -1);
    const m = new THREE.Mesh(new THREE.SphereGeometry(geo.eyeR, 32, 24), eyeMat);
    m.position.set(0, 0, 0);
    rig.bones[`eye.${n}`].add(m);
    eyes.push(m);
  });

  // ---- 工具 ----
  const world = new THREE.Group(); // 与人物同级、不随骨骼的物体（飞出的长矛、石片、足迹）
  g.add(world);
  const gripR = anchor(rig, "hand.R", geo.grip[1]);
  const gripL = anchor(rig, "hand.L", geo.grip[0]);
  let spear: THREE.Group | null = null;
  let hammer: THREE.Object3D | null = null;
  let core: THREE.Object3D | null = null;
  let handaxe: THREE.Object3D | null = null;
  if (id === "sapiens") {
    spear = makeSpear(1.95);
    world.add(spear);
  } else if (id === "habilis") {
    hammer = makeHammerstone(0.034);
    gripR.add(hammer);
    core = makeCore(0.055);
    gripL.add(core);
  } else if (id === "erectus") {
    handaxe = makeHandaxe(0.15);
    gripR.add(handaxe);
    handaxe.rotation.set(0.2, 0, Math.PI / 2 + 0.2);
    handaxe.position.set(0.012, -0.01, 0.0);
  }

  // 贝珠项链（纳萨螺壳，北非约 14 万年前已有）
  if (id === "sapiens") {
    const shell = new THREE.SphereGeometry(0.0072, 14, 10);
    shell.scale(0.8, 1.25, 0.7);
    const N = 30;
    const cord: THREE.Vector3[] = [];
    const beads = new THREE.InstancedMesh(shell, new THREE.MeshPhysicalMaterial({ color: "#e4d4b8", roughness: 0.35, clearcoat: 0.4 }), N);
    const o = new THREE.Object3D(), ray = new THREE.Raycaster();
    const probe = new THREE.Mesh(body.geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
    probe.updateMatrixWorld();
    for (let i = 0; i < N; i++) {
      const u = (i / (N - 1)) * 2 - 1, a = u * 1.25;
      const y = geo.shoulderY + 0.062 - 0.135 * ((1 + Math.cos(a)) / 2) ** 1.8;
      const dir = new THREE.Vector3(Math.sin(a), 0, Math.cos(a));
      ray.set(new THREE.Vector3(0, y, -0.02).addScaledVector(dir, 0.4), dir.clone().negate());
      const h = ray.intersectObject(probe)[0];
      o.position.copy(h ? h.point : new THREE.Vector3(0, y, 0)).addScaledVector(dir, 0.004);
      o.position.sub(rig.rest.chest);
      cord.push(o.position.clone());
      o.rotation.set(0, a, u * 0.9 + (i % 2 ? 0.2 : -0.2));
      o.updateMatrix();
      beads.setMatrixAt(i, o.matrix);
      beads.setColorAt(i, new THREE.Color(i % 7 === 3 ? "#b8543a" : "#ffffff"));
    }
    // 皮绳绕过颈后
    const nk = (x: number, dy: number, z: number) => new THREE.Vector3(x, geo.shoulderY + dy, z).sub(rig.rest.chest);
    cord.push(nk(0.068, 0.036, -0.012), nk(0.052, 0.052, -0.06), nk(0, 0.056, -0.088), nk(-0.052, 0.052, -0.06), nk(-0.068, 0.036, -0.012));
    rig.bones.chest.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(cord, true), 160, 0.0018, 6, true), new THREE.MeshStandardMaterial({ color: "#3a2416", roughness: 0.9 })));
    (probe.material as THREE.Material).dispose();
    beads.castShadow = true;
    beads.frustumCulled = false;
    rig.bones.chest.add(beads);
  }

  // ---- 锚点（热点） ----
  const H = (x: number, y: number, z: number): T3 => [geo.O[0] + x * geo.hs, geo.O[1] + y * geo.hs, geo.O[2] + z * geo.hs];
  const anchors: Record<string, THREE.Object3D> = {
    cranium: anchor(rig, "head", H(0, 0.12, 0.02)),
    brow: anchor(rig, "head", H(0.03, 0.035, 0.1)),
    face: anchor(rig, "head", H(0.02, -0.05, 0.13 + sp.progn * 0.03)),
    chin: anchor(rig, "jaw", H(0, -0.1, 0.09 + sp.progn * 0.02)),
    chest: anchor(rig, "chest", [0.06, geo.shoulderY - 0.12, 0.13]),
    pelvis: anchor(rig, "hips", [0.12, geo.hipY + 0.06, 0.08]),
    knee: anchor(rig, "shin.L", [sp.hipHalf - sp.valgus + 0.02, sp.ankleH + sp.shank, 0.06]),
    foot: anchor(rig, "foot.L", [sp.hipHalf, 0.03, sp.foot * 0.45]),
    toe: anchor(rig, "toes.L", [sp.hipHalf - 0.03, 0.02, sp.foot * 0.62]),
    hand: anchor(rig, "hand.R", geo.grip[1]),
    handL: anchor(rig, "hand.L", geo.grip[0]),
    arm: anchor(rig, "upperarm.L", [sp.shoulderHalf + 0.06, geo.shoulderY - 0.15, 0.02]),
    leg: anchor(rig, "thigh.L", [sp.hipHalf + 0.07, geo.hipY - 0.2, 0.05]),
    tool: anchor(rig, "hand.R", geo.grip[1]),
  };

  // ---- 骨骼透视（按需生成） ----
  let skeletonMesh: THREE.SkinnedMesh | null = null;
  const ghost = ghostMaterial("#ffd9b8");
  let xray = false;
  let skeletonLoading = false;
  let disposed = false;
  const setXray = (on: boolean) => {
    xray = on;
    if (on && !skeletonMesh && !skeletonLoading) {
      skeletonLoading = true;
      const sk = homininSkeleton(sp, geo, rig.sculpt);
      meshAsync(`${id}:skeleton`, sk.prims, { voxel: 0.0035, rigid: true }).then((data) => {
        if (disposed) return;
        const bgeo = geometryFrom(data);
        applyHomologyColors(bgeo);
        skeletonMesh = skinnedFrom(rig, bgeo, boneMaterial());
        skeletonMesh.castShadow = false;
        skeletonMesh.visible = xray;
      }).catch((error) => {
        skeletonLoading = false;
        console.error("骨架生成失败", error);
      });
    }
    if (skeletonMesh) skeletonMesh.visible = on;
    for (const m of skins) {
      m.material = on ? ghost : skinMat;
      m.castShadow = !on;
      m.renderOrder = on ? 5 : 0;
    }
    if (fur) fur.visible = !on;
    eyes.forEach((e) => (e.visible = !on));
  };

  // ---- 动画 ----
  const anim = new HomininAnimator(rig, sp, geo, world, { spear, gripR, hammer, core, handaxe });
  const actions = ACTIONS[id] ?? [];

  const totalH = geo.headTop;
  return {
    group: g,
    lift: 0,
    focus: new THREE.Vector3(0, totalH * 0.55, 0),
    distance: 1.15 + totalH * 1.72,
    azimuth: 0.42,
    elevation: 0.07,
    anchors,
    actions,
    play: (a) => anim.play(a as Mode),
    activeAction: () => (anim.mode === "idle" ? null : anim.mode),
    setXray,
    follow: rig.root,
    metersPerUnit: 1,
    xrayLegend: [1, 2, 3, 4, 5, 6, 7, 8, 9],
    update(t, dt, ctx) {
      anim.update(t, dt, ctx);
      void xray;
    },
    dispose: () => {
      disposed = true;
      disposeGroup(g);
      skinMat.dispose();
      rig.skeleton.dispose();
      ghost.dispose();
    },
  };
}

export function applyHomologyColors(geo: THREE.BufferGeometry) {
  const tags = geo.getAttribute("aTag") as THREE.BufferAttribute;
  const col = geo.getAttribute("color") as THREE.BufferAttribute;
  const c = new THREE.Color();
  for (let i = 0; i < tags.count; i++) {
    const t = Math.round(tags.getX(i));
    c.set(HOMOLOGY[t]?.color ?? HOMOLOGY[0].color);
    col.setXYZ(i, c.r, c.g, c.b);
  }
  col.needsUpdate = true;
}

// ---------------------------------------------------------------------------

interface Props {
  spear: THREE.Group | null;
  gripR: THREE.Object3D;
  hammer: THREE.Object3D | null;
  core: THREE.Object3D | null;
  handaxe: THREE.Object3D | null;
}

const TAU = Math.PI * 2;
const bump = (x: number, c: number, w: number) => {
  let d = x - c;
  d -= Math.round(d);
  return Math.exp(-(d * d) / (2 * w * w));
};

class HomininAnimator {
  mode: Mode = "idle";
  private poser: Poser;
  private modeT = 0;
  private w = { idle: 1, walk: 0, run: 0, knap: 0, throw: 0 };
  private phase = 0;
  private pathAngle = 0;
  private pathR = 2.4;
  private look = { yaw: 0, pitch: 0, ty: 0, tp: 0, next: 0, eyeY: 0, eyeP: 0 };
  private flakes: Array<{ m: THREE.Mesh; v: THREE.Vector3; life: number }> = [];
  private prints: Array<{ m: THREE.Mesh; life: number }> = [];
  private lastStep = 0;
  private spearFlight: { v: THREE.Vector3; t: number } | null = null;
  private knapHit = 0;
  private tmp = new THREE.Vector3();
  private tmpQ = new THREE.Quaternion();

  constructor(
    private rig: Rig,
    private sp: HomSpec,
    readonly geo: HomGeo,
    private world: THREE.Group,
    private props: Props,
  ) {
    this.poser = new Poser(rig);
  }

  play(m: Mode) {
    if (this.mode === m && (m === "knap" || m === "walk" || m === "run")) {
      this.mode = "idle";
      return;
    }
    if (this.mode !== "idle" && this.mode !== m) return;
    this.mode = m;
    this.modeT = 0;
    if (m === "walk" || m === "run") this.pathAngle = 0;
  }

  update(t: number, dt: number, ctx?: FrameContext) {
    const sp = this.sp;
    this.modeT += dt;
    // 模式权重平滑过渡
    const target = { idle: 0, walk: 0, run: 0, knap: 0, throw: 0 };
    target[this.mode] = 1;
    for (const k of Object.keys(this.w) as Mode[]) {
      this.w[k] += (target[k] - this.w[k]) * Math.min(1, dt * 4);
    }
    const P = this.poser;
    const legLen = sp.thigh + sp.shank + sp.ankleH;

    // ---- 基础姿态：屈髋屈膝（早期人族） ----
    const cr = sp.crouch;
    const baseHip = -cr * 0.55;
    const baseKnee = cr * 1.0;
    const drop = sp.thigh * (1 - Math.cos(cr * 0.55)) + sp.shank * (1 - Math.cos(cr * 0.45));
    P.rot("spine", sp.forwardLean + cr * 0.35, 0, 0);
    for (const s of ["L", "R"]) {
      P.rot(`thigh.${s}`, baseHip, 0, 0);
      P.rot(`shin.${s}`, baseKnee, 0, 0);
      P.rot(`foot.${s}`, -cr * 0.45, 0, 0);
    }
    P.move("hips", 0, -drop, 0);
    P.rot("neck", -(sp.forwardLean + cr * 0.35) * 0.6, 0, 0);

    // ---- 待机 ----
    const wi = this.w.idle;
    if (wi > 0.001) {
      const br = Math.sin(t * 1.5);
      P.rot("chest", br * 0.018 * wi, 0, 0);
      P.rot("spine", br * 0.008 * wi, 0, 0);
      const sway = Math.sin(t * 0.37);
      P.move("hips", sway * 0.012 * wi, -Math.abs(sway) * 0.004 * wi, 0);
      P.rot("hips", 0, Math.sin(t * 0.23) * 0.04 * wi, sway * 0.025 * wi);
      P.rot("chest", 0, -Math.sin(t * 0.23) * 0.03 * wi, -sway * 0.02 * wi);
      for (const [s, sg] of [["L", 1], ["R", -1]] as const) {
        const load = sg * sway;
        P.rot(`thigh.${s}`, -0.02 * wi * (1 + load), 0, -sway * 0.025 * wi);
        P.rot(`shin.${s}`, 0.04 * wi * (1 - load), 0, 0);
        P.rot(`foot.${s}`, -0.02 * wi, 0, sway * 0.025 * wi);
        P.rot(`upperarm.${s}`, Math.sin(t * 0.9 + sg) * 0.03 * wi, 0, sg * (0.02 + br * 0.01) * wi);
        P.rot(`forearm.${s}`, -0.18 * wi, 0, 0);
      }
    }

    // ---- 行走 / 奔跑 ----
    const ww = this.w.walk, wr = this.w.run;
    if (ww + wr > 0.001) {
      const running = wr > ww;
      const period = running ? 0.72 * Math.sqrt(legLen / 0.92) : (1.05 + cr * 0.25) * Math.sqrt(legLen / 0.92);
      const stride = running ? legLen * 2.6 : legLen * (1.55 - cr * 0.5);
      const speed = stride / period;
      if (this.mode === "walk" || this.mode === "run") {
        this.phase = (this.phase + dt / period) % 1;
        this.pathAngle += (speed * dt) / this.pathR;
        if (this.pathAngle >= TAU) {
          this.pathAngle = TAU;
          this.mode = "idle";
        }
      }
      const ph = this.phase;
      const W = ww + wr;
      for (const [s, off, sg] of [["L", 0, 1], ["R", 0.5, -1]] as const) {
        const f = (ph + off) % 1;
        const c = Math.cos(TAU * f);
        if (!running) {
          const hip = 0.1 + 0.3 * c;
          const knee = 0.22 * bump(f, 0.1, 0.07) + 1.0 * bump(f, 0.72, 0.13) + cr * 0.3 * bump(f, 0.35, 0.2);
          const ankle = 0.32 * bump(f, 0.6, 0.06) - 0.12 * bump(f, 0.32, 0.12) - 0.15 * bump(f, 0.85, 0.08);
          P.rot(`thigh.${s}`, -hip * ww, 0, 0);
          P.rot(`shin.${s}`, knee * ww, 0, 0);
          P.rot(`foot.${s}`, ankle * ww, 0, 0);
          P.rot(`toes.${s}`, -0.55 * bump(f, 0.56, 0.06) * ww, 0, 0);
          P.rot(`upperarm.${s}`, 0.28 * c * ww, 0, sg * 0.04 * ww);
          P.rot(`forearm.${s}`, (-0.25 - 0.2 * Math.max(0, -c)) * ww, 0, 0);
        } else {
          const hip = 0.2 + 0.55 * c;
          const knee = 0.45 * bump(f, 0.12, 0.08) + 1.9 * bump(f, 0.68, 0.14);
          const ankle = 0.45 * bump(f, 0.45, 0.07) - 0.2 * bump(f, 0.85, 0.1);
          P.rot(`thigh.${s}`, -hip * wr, 0, 0);
          P.rot(`shin.${s}`, knee * wr, 0, 0);
          P.rot(`foot.${s}`, ankle * wr, 0, 0);
          P.rot(`toes.${s}`, -0.6 * bump(f, 0.42, 0.05) * wr, 0, 0);
          P.rot(`upperarm.${s}`, 0.55 * c * wr, 0, sg * 0.08 * wr);
          P.rot(`forearm.${s}`, -1.45 * wr, 0, 0);
          P.rot(`hand.${s}`, 0, 0, 0);
        }
      }
      const bob = running ? 0.045 * Math.cos(TAU * 2 * ph) - 0.03 : -0.018 * Math.cos(TAU * 2 * ph) - 0.008;
      P.move("hips", 0, bob * W, 0);
      const c = Math.cos(TAU * ph);
      P.rot("hips", 0, -0.09 * c * W, 0.035 * Math.sin(TAU * ph) * W * (1 + cr * 2));
      P.rot("chest", running ? 0.12 * wr : 0, 0.12 * c * W, -0.02 * Math.sin(TAU * ph) * W);
      P.rot("spine", running ? 0.08 * wr : 0.02 * ww, 0, 0);
      P.rot("neck", running ? -0.15 * wr : 0, -0.05 * c * W, 0);

      // 沿圆周路径移动
      const a = this.pathAngle;
      const R = this.pathR;
      this.rig.root.position.set(-R + R * Math.cos(a), 0, R * Math.sin(a));
      this.rig.root.rotation.y = -a;

      // 足迹（阿法南方古猿：莱托里）
      if (this.sp.id === "australopithecus" && this.mode === "walk") {
        const step = Math.floor(ph * 2);
        if (step !== this.lastStep) {
          this.lastStep = step;
          this.footprint(step === 0 ? "L" : "R");
        }
      }
    } else {
      this.rig.root.position.set(0, 0, 0);
      this.rig.root.rotation.y = 0;
    }
    // 回到待机时路径归零
    if (this.mode === "idle" && this.w.walk + this.w.run < 0.02) this.pathAngle = 0;

    // ---- 打制石器 ----
    const wk = this.w.knap;
    if (wk > 0.001) {
      const cyc = (this.modeT * 1.25) % 1;
      const lift = keys(cyc, [[0, 0], [0.55, 1], [0.72, 1], [0.8, -0.15], [1, 0]]);
      P.rot("spine", 0.35 * wk, 0, 0);
      P.rot("chest", 0.2 * wk, 0.15 * wk, 0);
      P.rot("neck", 0.3 * wk, 0, 0);
      P.rot("head", 0.25 * wk, 0, 0);
      for (const s of ["L", "R"]) {
        P.rot(`thigh.${s}`, -0.55 * wk, 0, 0);
        P.rot(`shin.${s}`, 0.95 * wk, 0, 0);
        P.rot(`foot.${s}`, -0.4 * wk, 0, 0);
      }
      P.move("hips", 0, -0.09 * wk, -0.04 * wk);
      // 左手托住石核
      P.rot("upperarm.L", -0.5 * wk, 0, -0.15 * wk);
      P.rot("forearm.L", -1.2 * wk, 0.4 * wk, 0);
      // 右手抡起石锤
      P.rot("upperarm.R", (-0.35 - 0.75 * lift) * wk, 0, 0.25 * wk);
      P.rot("forearm.R", (-0.9 - 0.7 * lift) * wk, -0.3 * wk, 0);
      P.rot("hand.R", 0.3 * lift * wk, 0, 0);
      if (cyc > 0.78 && this.knapHit < 0.78) this.spawnFlakes();
      this.knapHit = cyc;
    }

    // ---- 投掷长矛 ----
    const wt = this.w.throw;
    if (wt > 0.001 || this.mode === "throw") {
      const T = this.modeT / 2.4;
      if (this.mode === "throw" && T >= 1) this.mode = "idle";
      const tt = Math.min(1, T);
      const wind = keys(tt, [[0, 0], [0.32, 1], [0.44, 1], [0.52, -0.2], [0.72, -0.35], [1, 0]]);
      const fwd = keys(tt, [[0, 0], [0.42, 0], [0.52, 1], [0.7, 1], [1, 0]]);
      const raise = keys(tt, [[0, 0], [0.25, 1], [0.55, 1], [0.8, 0.3], [1, 0]]);
      P.rot("chest", -0.1 * wind * wt + 0.2 * fwd * wt, -0.55 * wind * wt + 0.45 * fwd * wt, 0);
      P.rot("spine", 0.1 * fwd * wt, -0.2 * wind * wt + 0.15 * fwd * wt, 0);
      P.rot("hips", 0, -0.25 * wind * wt + 0.2 * fwd * wt, 0);
      P.rot("neck", 0, 0.45 * wind * wt - 0.2 * fwd * wt, 0);
      P.rot("upperarm.R", (0.55 * wind - 1.3 * fwd) * wt, 0, -2.3 * raise * wt);
      P.rot("forearm.R", (-1.4 * wind * raise - 0.2 * fwd) * wt, 0, 0);
      P.rot("upperarm.L", (-1.1 * wind) * wt, 0, 0.35 * wind * wt);
      P.rot("forearm.L", -0.4 * wind * wt, 0, 0);
      P.rot("thigh.L", -0.45 * fwd * wt - 0.2 * wind * wt, 0, 0);
      P.rot("shin.L", 0.3 * wind * wt + 0.2 * fwd * wt, 0, 0);
      P.rot("thigh.R", 0.25 * fwd * wt, 0, 0);
      P.rot("shin.R", 0.25 * wind * wt, 0, 0);
      P.move("hips", 0, -0.03 * (wind + fwd) * wt, (-0.08 * wind + 0.12 * fwd) * wt);
      if (this.mode === "throw" && tt > 0.53 && !this.spearFlight && this.props.spear) {
        this.releaseSpear();
      }
    }

    // ---- 视线：环顾 / 看向镜头 ----
    this.updateLook(t, dt, ctx);
    P.rot("neck", this.look.pitch * 0.4, this.look.yaw * 0.35, 0);
    P.rot("head", this.look.pitch * 0.6, this.look.yaw * 0.65, 0);
    for (const s of ["L", "R"]) P.rot(`eye.${s}`, this.look.eyeP, this.look.eyeY, 0);

    // 手指：放松微屈，持物时握紧
    const holdR = this.props.spear || this.props.hammer || this.props.handaxe ? 1 : 0;
    const holdL = this.props.core ? 1 : 0;
    for (const [s, sg, hold] of [["L", 1, holdL], ["R", -1, holdR]] as const) {
      const g = 0.12 + hold * 0.75;
      for (const f of ["index", "middle", "ring", "pinky"]) {
        P.rot(`${f}1.${s}`, 0, 0, -sg * g);
        P.rot(`${f}2.${s}`, 0, 0, -sg * g * 1.2);
        P.rot(`${f}3.${s}`, 0, 0, -sg * g * 0.8);
      }
      P.rot(`thumb2.${s}`, 0, 0, -sg * g * 0.5);
    }

    P.apply();
    this.rig.root.updateMatrixWorld(true);
    this.updateProps(dt);
  }

  private updateLook(t: number, dt: number, ctx?: FrameContext) {
    const L = this.look;
    if (t > L.next) {
      const r = Math.random();
      if (ctx && r < 0.45) {
        // 看向观众
        const head = this.rig.bones.head;
        head.getWorldPosition(this.tmp);
        const cam = ctx.camera.position;
        const d = new THREE.Vector3().subVectors(cam, this.tmp);
        const inv = this.tmpQ.copy(this.rig.root.getWorldQuaternion(new THREE.Quaternion())).invert();
        d.applyQuaternion(inv);
        L.ty = THREE.MathUtils.clamp(Math.atan2(d.x, d.z), -0.9, 0.9);
        L.tp = THREE.MathUtils.clamp(-Math.atan2(d.y, Math.hypot(d.x, d.z)) + 0.05, -0.4, 0.35);
      } else {
        L.ty = (Math.random() - 0.5) * 1.2;
        L.tp = (Math.random() - 0.5) * 0.35;
      }
      if (this.mode !== "idle") {
        L.ty *= 0.25;
        L.tp = 0.1;
      }
      L.next = t + 1.8 + Math.random() * 2.8;
    }
    // 眼睛先动，头随后
    const eyeK = Math.min(1, dt * 18);
    L.eyeY += (THREE.MathUtils.clamp(L.ty - L.yaw, -0.35, 0.35) - L.eyeY) * eyeK;
    L.eyeP += (THREE.MathUtils.clamp(L.tp - L.pitch, -0.2, 0.2) - L.eyeP) * eyeK;
    const k = Math.min(1, dt * 2.2);
    L.yaw += (L.ty - L.yaw) * k;
    L.pitch += (L.tp - L.pitch) * k;
  }

  private footprint(side: "L" | "R") {
    const foot = this.rig.bones[`foot.${side}`];
    foot.getWorldPosition(this.tmp);
    this.world.worldToLocal(this.tmp);
    const shape = new THREE.Shape();
    const L = this.sp.foot * 0.95, Wd = 0.045;
    shape.ellipse(0, L * 0.25, Wd, L * 0.55, 0, TAU, false, 0);
    const m = new THREE.Mesh(new THREE.ShapeGeometry(shape, 16), new THREE.MeshStandardMaterial({ color: "#3a2c20", transparent: true, opacity: 0.6, roughness: 1, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
    m.rotation.x = -Math.PI / 2;
    m.rotation.z = -this.rig.root.rotation.y + Math.PI;
    m.position.set(this.tmp.x, 0.004, this.tmp.z);
    m.receiveShadow = true;
    this.world.add(m);
    this.prints.push({ m, life: 14 });
  }

  private spawnFlakes() {
    const core = this.props.core;
    if (!core) return;
    core.getWorldPosition(this.tmp);
    this.world.worldToLocal(this.tmp);
    for (let i = 0; i < 2; i++) {
      const m = makeFlake(0.012 + Math.random() * 0.01);
      m.position.copy(this.tmp).add(new THREE.Vector3(0.02, 0.02, 0.03));
      const v = new THREE.Vector3((Math.random() - 0.2) * 0.9, 0.8 + Math.random() * 0.8, 0.4 + Math.random() * 0.6);
      this.world.add(m);
      this.flakes.push({ m, v, life: 6 });
    }
  }

  private releaseSpear() {
    const sp = this.props.spear!;
    const dir = new THREE.Vector3(0, 0.35, 1).normalize().applyQuaternion(this.rig.root.quaternion);
    this.spearFlight = { v: dir.multiplyScalar(14), t: 0 };
    void sp;
  }

  private updateProps(dt: number) {
    const spear = this.props.spear;
    if (spear) {
      if (this.spearFlight) {
        const f = this.spearFlight;
        f.t += dt;
        f.v.y -= 9.8 * dt * 0.5;
        spear.position.addScaledVector(f.v, dt);
        spear.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), f.v.clone().normalize());
        if (spear.position.y < -0.5 || f.t > 3.5) {
          this.spearFlight = null;
        }
      } else {
        // 握在手中：待机时矛尾拄地、投掷时水平
        this.props.gripR.getWorldPosition(this.tmp);
        this.world.worldToLocal(this.tmp);
        const tw = this.w.throw;
        const up = new THREE.Vector3(0.05, 1, 0.12).normalize();
        const fwd = new THREE.Vector3(0.08, 0.28, 1).normalize();
        const dir = up.clone().lerp(fwd, Math.min(1, tw * 1.2)).normalize();
        dir.applyQuaternion(this.rig.root.quaternion);
        spear.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
        const hold = 0.95 * (1 - tw) + 0.9 * tw;
        spear.position.copy(this.tmp).addScaledVector(dir, -hold);
      }
    }
    for (const f of this.flakes) {
      f.life -= dt;
      if (f.m.position.y > 0.005) {
        f.v.y -= 9.8 * dt;
        f.m.position.addScaledVector(f.v, dt);
        f.m.rotation.x += dt * 9;
        f.m.rotation.y += dt * 7;
        if (f.m.position.y < 0.005) {
          f.m.position.y = 0.005;
          f.v.set(0, 0, 0);
        }
      }
      if (f.life < 0) {
        f.m.removeFromParent();
        f.m.geometry.dispose();
      }
    }
    this.flakes = this.flakes.filter((f) => f.life >= 0);
    for (const p of this.prints) {
      p.life -= dt;
      (p.m.material as THREE.MeshStandardMaterial).opacity = Math.min(0.6, p.life / 3);
      if (p.life < 0) {
        p.m.removeFromParent();
        p.m.geometry.dispose();
        (p.m.material as THREE.Material).dispose();
      }
    }
    this.prints = this.prints.filter((p) => p.life >= 0);
  }
}
