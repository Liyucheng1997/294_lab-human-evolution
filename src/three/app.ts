import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { CSS2DRenderer, CSS2DObject } from "three/examples/jsm/renderers/CSS2DRenderer.js";
import type { Stage, Hotspot, EnvKind } from "../data/stages";
import { stages } from "../data/stages";
import { modelBuilders, prefetchers } from "./models";
import { buildEnvironment, type EnvScene } from "./environment";
import { envDefaults } from "./env/common";
import type { StageModel } from "./util";
import { CinePipeline } from "./cine";
import { LifeStream, sampleModel, nebula } from "./stream";

export interface AppOptions {
  canvas: HTMLCanvasElement;
  labelRoot: HTMLElement;
  onHotspot: (h: Hotspot, index: number) => void;
  onLoading?: (loading: boolean) => void;
  onModel?: (model: StageModel) => void;
}

const easeInOut = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);

const easeOut = (x: number) => 1 - Math.pow(1 - x, 4);
const reducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

export class EvolutionApp {
  renderer: THREE.WebGLRenderer;
  labelRenderer: CSS2DRenderer;
  scene = new THREE.Scene();
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  hemi: THREE.HemisphereLight;
  sun: THREE.DirectionalLight;
  rim: THREE.DirectionalLight;
  cine: CinePipeline;
  stream = new LifeStream();
  /** 正在切换阶段（加载或过场中） */
  loadingFlag = false;
  private envCache = new Map<EnvKind, Promise<EnvScene>>();
  private streamCenter = new THREE.Vector3(0, 1, 0);
  private streamSize = 6;
  private settledAt = 0;
  private slowWindows = 0;
  private pmrem: THREE.PMREMGenerator;
  private envTex: THREE.WebGLRenderTarget | null = null;

  private model: StageModel | null = null;
  private env: EnvScene | null = null;
  private clock = new THREE.Clock();
  elapsed = 0;
  private camAnim: { from: THREE.Vector3; to: THREE.Vector3; tFrom: THREE.Vector3; tTo: THREE.Vector3; t: number; dur: number; spin?: number; out?: boolean } | null = null;
  private labels: CSS2DObject[] = [];
  private currentStage: Stage | null = null;
  private token = 0;
  private camLocal = new THREE.Vector3();
  private followPrev = new THREE.Vector3();
  private hasFollowPrev = false;
  paused = false;
  xray = false;
  showHotspots = true;
  private opts: AppOptions;
  private fpsAcc = { t: 0, n: 0 };
  private quality = 1;

  constructor(opts: AppOptions) {
    this.opts = opts;
    this.renderer = new THREE.WebGLRenderer({ canvas: opts.canvas, antialias: false, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    // 色调映射在 cine 管线的最后一步完成
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.pmrem = new THREE.PMREMGenerator(this.renderer);

    this.labelRenderer = new CSS2DRenderer({ element: opts.labelRoot });
    this.camera = new THREE.PerspectiveCamera(32, 1, 0.02, 600);
    this.camera.position.set(4, 3, 8);

    this.controls = new OrbitControls(this.camera, opts.labelRoot);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.07;
    this.controls.enablePan = false;
    this.controls.maxPolarAngle = Math.PI * 0.53;
    this.controls.autoRotate = true;
    this.controls.autoRotateSpeed = 0.35;

    this.hemi = new THREE.HemisphereLight("#fff", "#444", 0.4);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight("#fff", 2);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.012;
    this.sun.shadow.radius = 2.4;
    this.scene.add(this.sun, this.sun.target);
    this.rim = new THREE.DirectionalLight("#cfe0ff", 0.8);
    this.scene.add(this.rim);

    this.cine = new CinePipeline(this.renderer);
    this.cine.overlay = this.stream.scene;

    window.addEventListener("resize", () => this.resize());
    this.resize();
    this.renderer.setAnimationLoop(() => this.frame());
  }

  resize() {
    const el = this.opts.canvas.parentElement!;
    const w = el.clientWidth, h = el.clientHeight;
    this.renderer.setSize(w, h, false);
    const pr = this.renderer.getPixelRatio() * this.quality;
    this.cine.setSize(w * pr, h * pr);
    this.labelRenderer.setSize(w, h);
    this.camera.aspect = w / h;
    // 窄屏用更大的视角容纳主角，而不是把镜头拉远（拉远会被前景植物挡住）
    this.camera.fov = 32;
    if (w <= 860) {
      const p = document.getElementById("panel");
      const top = document.querySelector(".topbar")?.getBoundingClientRect().bottom ?? 100;
      const free = p && !p.classList.contains("collapsed") ? p.getBoundingClientRect().top - top : h;
      const k = Math.max(1, (h / Math.max(160, free)) * 0.8, (1.15 * h) / w);
      this.camera.fov = Math.min(68, THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(16)) * k)));
    }
    const panel = document.getElementById("panel");
    if (w > 860 && panel && !panel.classList.contains("collapsed")) {
      this.camera.setViewOffset(w, h, -(panel.getBoundingClientRect().right + 20) / 2, 0, w, h);
    } else if (panel && !panel.classList.contains("collapsed")) {
      const top = document.querySelector(".topbar")?.getBoundingClientRect().bottom ?? 100;
      const bottom = panel.getBoundingClientRect().top;
      this.camera.setViewOffset(w, h, 0, h / 2 - (top + bottom) / 2, w, h);
    } else {
      this.camera.clearViewOffset();
    }
    this.camera.updateProjectionMatrix();
  }

  get currentModel() {
    return this.model;
  }

  private getEnv(kind: EnvKind) {
    let p = this.envCache.get(kind);
    if (p) {
      this.envCache.delete(kind);
    } else {
      // 开发时 ?bare 跳过环境，快速检查造型
      p = import.meta.env.DEV && location.search.includes("bare") ? Promise.resolve(envDefaults(new THREE.Group(), { hemiIntensity: 1 })) : buildEnvironment(kind);
      p.catch(() => this.envCache.delete(kind));
    }
    this.envCache.set(kind, p);
    // 最多保留 3 套环境，淘汰最久未用的
    for (const [k, v] of this.envCache) {
      if (this.envCache.size <= 3) break;
      if (k === kind || k === this.currentEnv) continue;
      this.envCache.delete(k);
      void v.then((e) => e !== this.env && e.dispose());
    }
    return p;
  }
  private currentEnv: EnvKind | null = null;

  private until(cond: () => boolean) {
    return new Promise<void>((r) => {
      const f = () => (cond() ? r() : void setTimeout(f, 16));
      f();
    });
  }

  /** 切换到某个阶段：旧生物化光成螺旋的同时，在后台生成下一站的网格与环境 */
  async setStage(stage: Stage, opts: { animateCamera?: boolean } = {}) {
    const token = ++this.token;
    this.loadingFlag = true;
    const prev = this.currentStage;
    const morph = !reducedMotion();
    const slow = window.setTimeout(() => token === this.token && this.opts.onLoading?.(true), 2600);
    if (morph) {
      if (this.model && this.model.group.visible) {
        this.streamCenter.copy(this.controls.target);
        this.streamSize = this.camera.position.distanceTo(this.controls.target) * 0.62;
        this.stream.begin(sampleModel(this.model.group), this.streamSize);
      } else if (!this.stream.active) {
        this.streamCenter.copy(this.controls.target);
        this.streamSize = this.camera.position.distanceTo(this.controls.target) * 0.62;
        this.stream.begin(nebula(this.streamCenter, this.streamSize), this.streamSize);
        this.stream.t = 0.02;
      }
      this.labels.forEach((l) => (l.visible = false));
    }
    let model: StageModel;
    let env: EnvScene;
    try {
      const [m, e] = await Promise.allSettled([modelBuilders[stage.id](), this.getEnv(stage.env)]);
      if (m.status === "rejected") throw m.reason;
      model = m.value;
      if (e.status === "rejected") {
        model.dispose();
        throw e.reason;
      }
      env = e.value;
      if (morph && token === this.token) await this.until(() => this.stream.atHelix || token !== this.token);
    } catch (error) {
      if (token !== this.token) return false;
      this.opts.onLoading?.(false);
      this.loadingFlag = false;
      this.stream.cancel();
      if (this.model) this.model.group.visible = true;
      this.labels.forEach((l) => (l.visible = this.showHotspots));
      throw error;
    } finally {
      window.clearTimeout(slow);
    }
    if (token !== this.token) {
      model.dispose();
      return false;
    }
    this.opts.onLoading?.(false);
    this.currentStage = stage;

    // 移除旧模型
    if (this.model) {
      this.clearLabels();
      this.scene.remove(this.model.group);
      this.model.dispose();
    }
    this.model = model;
    model.group.position.y = model.lift;
    this.scene.add(model.group);
    this.hasFollowPrev = false;
    model.setXray?.(this.xray);
    this.addLabels(stage, model);

    // 环境
    if (this.env !== env) {
      if (this.env) this.scene.remove(this.env.group);
      this.env = env;
      this.currentEnv = stage.env;
      this.scene.add(env.group);
      env.update(this.elapsed, 0.016, this.camera);
      this.applyEnv(env);
    }
    this.cine.params = { ...env.cine, ...(model.cine ?? {}) };
    this.frameCamera(model, !!prev || morph);
    model.update(this.elapsed, 0.016, { camera: this.camera, cameraLocal: this.camLocal });
    if (morph) {
      try {
        await this.renderer.compileAsync(this.scene, this.camera);
      } catch {
        /* 不支持并行编译时直接渲染 */
      }
      if (token !== this.token) return false;
      const { focus } = this.framing(model);
      this.streamCenter.copy(focus);
      this.streamSize = model.distance * 0.62;
      this.stream.release(sampleModel(model.group), this.streamSize);
      model.group.visible = false;
      this.labels.forEach((l) => (l.visible = false));
      // 相机推进在凝聚阶段才开始
      if (this.camAnim) this.camAnim.t = 0;
    }
    this.opts.onModel?.(model);
    this.loadingFlag = false;
    this.settledAt = performance.now();
    this.prefetchAround(stage);
    return true;
  }

  private prefetchAround(stage: Stage) {
    const ids = Object.keys(modelBuilders);
    const i = ids.indexOf(stage.id);
    const run = () => {
      for (const d of [1, -1, 2]) {
        const id = ids[i + d];
        if (id && prefetchers[id]) prefetchers[id]();
      }
      const next = stages[i + 1];
      if (next && next.env !== stage.env) window.setTimeout(() => this.currentStage === stage && void this.getEnv(next.env), 2500);
    };
    const ric = (window as unknown as { requestIdleCallback?: (f: () => void) => void }).requestIdleCallback;
    if (ric) ric(run);
    else window.setTimeout(run, 400);
  }

  private framing(model: StageModel) {
    const focus = model.focus.clone().add(model.group.position);
    const az = model.azimuth ?? 0.55;
    const el = model.elevation ?? 0.22;
    const d = model.distance;
    const pos = new THREE.Vector3(Math.sin(az) * Math.cos(el) * d, Math.sin(el) * d, Math.cos(az) * Math.cos(el) * d).add(focus);
    return { focus, pos };
  }

  private frameCamera(model: StageModel, animate: boolean) {
    const { focus, pos } = this.framing(model);
    if (animate) {
      // 从远处带弧线推近到主视角
      const wide = pos.clone().sub(focus).applyAxisAngle(new THREE.Vector3(0, 1, 0), -0.75).multiplyScalar(1.45).add(focus);
      wide.y = Math.max(wide.y, focus.y + model.distance * 0.12);
      this.camera.position.copy(wide);
      this.controls.target.copy(focus);
      this.camAnim = { from: wide, to: pos, tFrom: focus.clone(), tTo: focus, t: 0, dur: 4.6, spin: 0.75, out: true };
    } else {
      this.camera.position.copy(pos);
      this.controls.target.copy(focus);
      this.camAnim = null;
    }
    this.controls.minDistance = model.distance * 0.18;
    this.controls.maxDistance = model.distance * 3;
    const ext = this.env?.shadowExtent ?? Math.max(1.5, model.distance * 0.85);
    const sc = this.sun.shadow.camera;
    sc.left = -ext;
    sc.right = ext;
    sc.top = ext;
    sc.bottom = -ext;
    sc.near = 0.1;
    sc.far = Math.max(ext * 8, 60);
    sc.updateProjectionMatrix();
    this.camera.near = Math.max(0.005, model.distance * 0.01);
    this.camera.far = 900;
    this.camera.updateProjectionMatrix();
    this.cine.aoRadius = model.distance * 0.055;
  }

  resetCamera() {
    if (!this.model) return;
    const { focus, pos } = this.framing(this.model);
    if (this.model.follow) {
      const off = this.model.follow.getWorldPosition(new THREE.Vector3());
      focus.x += off.x;
      focus.z += off.z;
      pos.x += off.x;
      pos.z += off.z;
    }
    this.camAnim = { from: this.camera.position.clone(), to: pos, tFrom: this.controls.target.clone(), tTo: focus, t: 0, dur: 1.1 };
  }

  setXray(on: boolean) {
    this.xray = on;
    this.model?.setXray?.(on);
  }

  setHotspotsVisible(on: boolean) {
    this.showHotspots = on;
    this.labels.forEach((l) => (l.visible = on));
  }

  setAutoRotate(on: boolean) {
    this.controls.autoRotate = on;
  }

  play(action: string) {
    this.model?.play?.(action);
  }

  /** 屏幕上 1 像素对应多少米（在对焦平面处），比例尺用 */
  metersPerPixel() {
    if (!this.model) return 0;
    const dist = this.camera.position.distanceTo(this.controls.target);
    const h = this.renderer.domElement.clientHeight || 1;
    const worldH = 2 * dist * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    return (worldH / h) * this.model.metersPerUnit;
  }

  private addLabels(stage: Stage, model: StageModel) {
    stage.hotspots.forEach((h, i) => {
      const el = document.createElement("button");
      el.className = "hotspot";
      el.type = "button";
      el.innerHTML = `<span class="hotspot-dot">${i + 1}</span><span class="hotspot-text">${h.label}</span>`;
      el.addEventListener("pointerdown", (e) => e.stopPropagation());
      el.addEventListener("click", (e) => {
        e.stopPropagation();
        this.opts.onHotspot(h, i);
      });
      const obj = new CSS2DObject(el);
      const host = (h.anchor && model.anchors?.[h.anchor]) || model.group;
      if (host === model.group && h.position) obj.position.set(h.position[0], h.position[1], h.position[2]);
      obj.visible = this.showHotspots;
      host.add(obj);
      this.labels.push(obj);
    });
  }

  private clearLabels() {
    for (const l of this.labels) {
      l.removeFromParent();
      l.element.remove();
    }
    this.labels = [];
  }

  private applyEnv(env: EnvScene) {
    this.scene.background = env.background;
    this.hemi.color.copy(env.hemiSky);
    this.hemi.groundColor.copy(env.hemiGround);
    this.hemi.intensity = env.hemiIntensity;
    this.sun.color.copy(env.sunColor);
    this.sun.intensity = env.sunIntensity;
    this.sun.position.copy(env.sunPosition);
    this.rim.color.copy(env.rimColor);
    this.rim.intensity = env.rimIntensity;
    this.rim.position.copy(env.sunPosition).multiplyScalar(-1).setY(Math.abs(env.sunPosition.y) * 0.6);
    this.cine.bloom.strength = env.bloom;
    const g = this.cine.out.uniforms;
    g.uExposure.value = env.exposure;
    g.uVignette.value = env.vignette;
    g.uAberration.value = env.aberration;
    g.uTint.value.copy(env.tint);
    // 直接用真实环境拍一张全景作为反射与环境光来源
    this.envTex?.dispose();
    this.scene.environment = null;
    if (this.model) this.model.group.visible = false;
    const shadow = this.sun.castShadow;
    this.envTex = this.pmrem.fromScene(this.scene, 0, 0.05, 800, { size: 256, position: new THREE.Vector3(0, env.probeY, 0) });
    this.sun.castShadow = shadow;
    if (this.model) this.model.group.visible = true;
    this.scene.environment = this.envTex.texture;
    this.scene.environmentIntensity = env.envIntensity;
  }

  private frame() {
    const realDt = this.clock.getDelta();
    const dt = Math.min(0.05, realDt);
    if (!this.paused) this.elapsed += dt;
    const t = this.elapsed;

    this.env?.update(t, dt, this.camera);

    const m = this.model;
    if (m) {
      this.camLocal.copy(this.camera.position);
      m.group.worldToLocal(this.camLocal);
      m.update(t, this.paused ? 0 : dt, { camera: this.camera, cameraLocal: this.camLocal });

      // 相机跟随行走中的人物
      if (m.follow) {
        const p = m.follow.getWorldPosition(new THREE.Vector3());
        p.y *= 0.6;
        if (this.hasFollowPrev) {
          const d = p.clone().sub(this.followPrev);
          if (d.lengthSq() > 1e-10) {
            this.controls.target.add(d);
            this.camera.position.add(d);
            if (this.camAnim) {
              this.camAnim.to.add(d);
              this.camAnim.tTo.add(d);
            }
          }
        }
        this.followPrev.copy(p);
        this.hasFollowPrev = true;
      }
      this.sun.target.position.copy(this.controls.target);
      const sp = this.env ? this.env.sunPosition : this.sun.position;
      this.sun.position.copy(this.controls.target).add(sp.clone().normalize().multiplyScalar(Math.max(24, m.distance * 3)));
    }

    if (this.camAnim) {
      const a = this.camAnim;
      a.t = Math.min(1, a.t + dt / a.dur);
      const k = a.out ? easeOut(a.t) : easeInOut(a.t);
      if (a.spin) {
        // 绕目标走弧线，而不是直线穿过去
        const o = a.from.clone().sub(a.tFrom), e = a.to.clone().sub(a.tTo);
        const so = new THREE.Spherical().setFromVector3(o), se = new THREE.Spherical().setFromVector3(e);
        let dth = se.theta - so.theta;
        dth -= Math.round(dth / (Math.PI * 2)) * Math.PI * 2;
        this.camera.position.setFromSphericalCoords(so.radius + (se.radius - so.radius) * k, so.phi + (se.phi - so.phi) * k, so.theta + dth * k).add(a.tTo);
      } else this.camera.position.lerpVectors(a.from, a.to, k);
      this.controls.target.lerpVectors(a.tFrom, a.tTo, k);
      if (a.t >= 1) this.camAnim = null;
    }
    this.controls.update();
    // 过场：粒子、明暗、生物显形
    const st = this.stream;
    if (st.active) {
      st.update(dt, this.camera, this.streamCenter, this.streamSize, 2.1 * this.renderer.getPixelRatio() * this.quality);
      if (m) {
        const wasHidden = !m.group.visible;
        m.group.visible = st.active ? st.t < 0.045 || st.t > 0.86 : true;
        if (wasHidden && m.group.visible) this.flash = st.t > 0.5 ? 1 : 0;
      }
      if (!st.active) this.labels.forEach((l) => (l.visible = this.showHotspots));
    }
    this.flash *= Math.exp(-dt * 3.2);
    this.cine.out.uniforms.uFlash.value = this.flash * 0.35;
    this.cine.dim = st.dim;
    const vo = this.camera.view;
    this.cine.out.uniforms.uCenter.value.set(vo && vo.enabled ? 0.5 - vo.offsetX / vo.fullWidth : 0.5, 0.5);
    this.camera.updateMatrixWorld();
    this.cine.focus = this.camera.position.distanceTo(this.controls.target);
    this.cine.render(this.scene, this.camera, this.sun, this.sun.position.clone().sub(this.sun.target.position), t, dt);
    this.labelRenderer.render(this.scene, this.camera);
    this.adaptQuality(realDt);
  }

  private flash = 0;

  /**
   * 自适应画质：只统计稳定阶段的帧，忽略加载造成的长帧，
   * 连续两个窗口都偏慢才降一档，避免“加载卡一下就永久变糊”。
   */
  private adaptQuality(realDt: number) {
    if (document.hidden || this.loadingFlag || this.stream.active || performance.now() - this.settledAt < 6000 || realDt > 0.2) {
      this.fpsAcc = { t: 0, n: 0 };
      return;
    }
    this.fpsAcc.t += realDt;
    this.fpsAcc.n++;
    if (this.fpsAcc.t < 2.5) return;
    const fps = this.fpsAcc.n / this.fpsAcc.t;
    this.fpsAcc = { t: 0, n: 0 };
    this.slowWindows = fps < 34 ? this.slowWindows + 1 : 0;
    if (this.slowWindows < 2) return;
    this.slowWindows = 0;
    if (this.quality > 0.72) this.quality -= 0.15;
    else if (this.cine.tier < 2) this.cine.tier++;
    else if (this.quality > 0.5) this.quality -= 0.1;
    this.resize();
  }
}
