import "./styles.css";
import { stages, brainComparison, calendarDate, type Chapter, type Hotspot } from "./data/stages";
import { EvolutionApp } from "./three/app";
import { renderTree } from "./tree";
import { Color } from "three";
import { HOMOLOGY } from "./three/materials";
import type { StageModel } from "./three/util";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const canvas = $<HTMLCanvasElement>("scene");
const labelRoot = $("labels");
const veil = $("veil");
const panel = $("panel");
const hotspotCard = $("hotspot-card");
const treeModal = $("tree-modal");
const sourcesModal = $("sources-modal");

let current = 0;
let playing = false;
let playTimer: number | null = null;
const PLAY_INTERVAL = 11000;

// ---------- Three.js ----------
const app = new EvolutionApp({
  canvas,
  labelRoot,
  onHotspot: (h: Hotspot, i: number) => showHotspot(h, i),
  onLoading: (loading) => {
    $("scene-status").hidden = !loading;
    $("scene-status").textContent = "正在构建精细模型…";
    $("behavior-actions").querySelectorAll("button").forEach((b) => (b.disabled = loading));
  },
  onModel: renderModelTools,
});
if (import.meta.env.DEV) {
  // 调试辅助：在后台标签页里手动推进帧、摆相机
  const w = window as unknown as Record<string, unknown>;
  const A = app as unknown as { clock: { oldTime: number }; frame: () => void; camAnim: unknown; controls: { autoRotate: boolean; minDistance: number; target: { set: (...a: number[]) => void } }; camera: { position: { set: (...a: number[]) => void } } };
  w.__app = app;
  w.__step = (n = 30) => {
    for (let i = 0; i < n; i++) {
      A.clock.oldTime -= 33;
      A.frame();
    }
  };
  w.__look = (t: number[], p: number[], n = 3) => {
    A.controls.autoRotate = false;
    A.camAnim = null;
    A.controls.minDistance = 0.02;
    A.controls.target.set(t[0], t[1], t[2]);
    A.camera.position.set(p[0], p[1], p[2]);
    (w.__step as (n: number) => void)(n);
  };
  w.__neutral = () => {
    // 摄影棚：灰底、三点光，用来检查造型
    const X = app as unknown as { env: { group: { visible: boolean }; sunPosition: { set: (...a: number[]) => void } }; cine: { params: Record<string, unknown> } };
    X.env.group.visible = false;
    X.env.sunPosition.set(-0.55, 0.75, 0.75);
    app.scene.background = new Color("#8c9094");
    app.sun.color.set("#fff4e6");
    app.sun.intensity = 3.6;
    app.rim.intensity = 2.2;
    app.hemi.color.set("#cfdcf0");
    app.hemi.groundColor.set("#6a5a50");
    app.hemi.intensity = 1.1;
    app.scene.environmentIntensity = 0.25;
    Object.assign(X.cine.params, { fogDensity: 0, shaft: 0, gobo: 0, goboSurface: 0, dof: 0, saturation: 1 });
    app.cine.params.absorb.set(0, 0, 0);
  };
}

// ---------- 章节导航 ----------
const chapters: Chapter[] = ["微观生命", "海洋时代", "登上陆地", "哺乳与灵长", "人族"];
const chapterNav = $("chapters");
chapters.forEach((c, i) => {
  const b = document.createElement("button");
  b.innerHTML = `<b>${["Ⅰ", "Ⅱ", "Ⅲ", "Ⅳ", "Ⅴ"][i]}</b>${c}`;
  b.addEventListener("click", () => goTo(stages.findIndex((s) => s.chapter === c)));
  chapterNav.appendChild(b);
});

// ---------- 时间轴（对数刻度） ----------
const LOG_MAX = Math.log10(4.0e9);
const LOG_MIN = Math.log10(1.0e5);
const toPct = (yearsAgo: number) => ((LOG_MAX - Math.log10(yearsAgo)) / (LOG_MAX - LOG_MIN)) * 100;

const ticks = $("ticks");
[
  [4e9, "40 亿"],
  [1e9, "10 亿"],
  [1e8, "1 亿"],
  [1e7, "1000 万"],
  [1e6, "100 万"],
  [1e5, "10 万"],
].forEach(([v, label]) => {
  const s = document.createElement("span");
  s.style.left = `${toPct(v as number)}%`;
  s.textContent = String(label);
  ticks.appendChild(s);
});
const markers = $("markers");
const markerEls: HTMLButtonElement[] = stages.map((s, i) => {
  const b = document.createElement("button");
  b.className = "marker";
  b.style.left = `${toPct(s.yearsAgo)}%`;
  b.innerHTML = `<i></i><span>${s.name}</span>`;
  b.title = `${s.name} · ${s.yearsLabel}`;
  b.addEventListener("click", () => goTo(i));
  markers.appendChild(b);
  return b;
});
const progress = $("progress");

// ---------- 面板渲染 ----------
function renderPanel(i: number) {
  const s = stages[i];
  document.documentElement.style.setProperty("--accent", s.accent);
  $("stage-index").textContent = `第 ${String(i + 1).padStart(2, "0")} 站 / ${stages.length}`;
  $("stage-chapter").textContent = s.chapter;
  $("stage-name").textContent = s.name;
  $("stage-organism").textContent = s.organism;
  $("stage-latin").textContent = s.latin;
  $("stage-years").textContent = s.yearsLabel;
  $("stage-era").textContent = s.era;
  $("stage-size").textContent = s.size;
  $("stage-innovation").textContent = s.innovation;
  $("stage-change").textContent = i === 0 ? "从这里开始观察生命如何维持自身、复制遗传信息。各站展示代表性的特征组合，不代表直接祖先关系。" : `上一站：${stages[i - 1].organism}。这一站关注：${s.innovation}`;
  $("stage-summary").textContent = s.summary;
  $("stage-metrics").innerHTML = s.metrics.map((m) => `<div><span>${m.value}</span><small>${m.label}</small></div>`).join("");
  $("stage-calendar").innerHTML = `如果把地球 46 亿年的历史压缩成一年，这一站发生在 <b>${calendarDate(s.yearsAgo)}</b>。`;
  $("stage-points").innerHTML = s.points.map((p) => `<li>${p}</li>`).join("");
  $("stage-evidence").textContent = s.evidence;
  $("stage-legacy").textContent = s.legacy;
  $("stage-habitat").textContent = s.habitat;

  const brainSec = $("brain-sec");
  if (s.brainCc) {
    brainSec.hidden = false;
    const max = 1600;
    const nameOf: Record<string, string> = { ardipithecus: "地猿", australopithecus: "南方古猿", habilis: "能人", erectus: "直立人", sapiens: "智人" };
    $("brain-chart").innerHTML = brainComparison
      .map((b) => `<div class="brain-row ${nameOf[s.id] === b.name ? "current" : ""}"><span>${b.name}</span><div class="bar"><i style="width:${(b.cc / max) * 100}%"></i></div><b>${b.cc}</b></div>`)
      .join("");
  } else {
    brainSec.hidden = true;
  }
  panel.querySelector(".panel-body")!.scrollTop = 0;

  // 章节高亮
  Array.from(chapterNav.children).forEach((c, k) => c.classList.toggle("active", chapters[k] === s.chapter));
  // 时间轴
  markerEls.forEach((m, k) => {
    m.classList.toggle("active", k === i);
    m.classList.toggle("done", k < i);
  });
  progress.style.width = `${toPct(s.yearsAgo)}%`;
  $<HTMLButtonElement>("btn-prev").disabled = i === 0;
  $<HTMLButtonElement>("btn-next").disabled = i === stages.length - 1;
  document.title = `${String(i + 1).padStart(2, "0")} ${s.name} · 人类的进化`;
}

// ---------- 切换阶段 ----------
let navigationToken = 0;
let displayed = current;
async function goTo(i: number, opts: { instant?: boolean; force?: boolean } = {}) {
  i = Math.max(0, Math.min(stages.length - 1, i));
  if (i === current && !opts.instant && !opts.force) return;
  const token = ++navigationToken;
  const previous = displayed;
  const envChanges = stages[i].env !== stages[current].env;
  hideHotspot();
  $("behavior-actions").replaceChildren();
  $("xray-legend").hidden = true;
  $<HTMLButtonElement>("btn-wire").disabled = true;
  $("scene-status").onclick = null;
  current = i;
  renderPanel(i);
  location.hash = stages[i].id;
  if (playTimer) window.clearTimeout(playTimer);
  try {
    const loaded = await app.setStage(stages[i], { animateCamera: !envChanges && !opts.instant });
    if (token !== navigationToken || !loaded) return;
    displayed = i;
    if (playing) schedulePlay();
  } catch (error) {
    if (token !== navigationToken) return;
    console.error("模型加载失败", error);
    setPlaying(false);
    current = previous;
    renderPanel(previous);
    location.hash = stages[previous].id;
    if (app.currentModel) renderModelTools(app.currentModel);
    const status = $("scene-status");
    status.hidden = false;
    status.textContent = "模型加载失败，点击重试";
    status.onclick = () => { status.onclick = null; void goTo(i, { force: true }); };
  } finally {
    if (token === navigationToken) veil.classList.remove("on");
  }
}

function renderModelTools(model: StageModel) {
  const root = $("behavior-actions");
  root.replaceChildren();
  for (const action of model.actions ?? []) {
    const button = document.createElement("button");
    button.className = "btn";
    button.textContent = action.label;
    button.dataset.action = action.id;
    button.addEventListener("click", () => app.play(action.id));
    root.appendChild(button);
  }
  const legend = $("xray-legend");
  legend.innerHTML = HOMOLOGY.filter((h) => model.xrayLegend?.includes(h.id)).map((h) => `<span><i style="background:${h.color}"></i>${h.name}</span>`).join("");
  legend.hidden = !app.xray || !model.xrayLegend?.length;
  const wire = $<HTMLButtonElement>("btn-wire");
  wire.disabled = !model.setXray;
  wire.title = model.setXray ? "观察内部结构与同源骨骼" : "本站暂无内部结构视图";
}

window.setInterval(() => {
  const mpp = app.metersPerPixel();
  if (mpp > 0) {
    const target = mpp * 90;
    const power = 10 ** Math.floor(Math.log10(target));
    const length = [1, 2, 5, 10].find((v) => v * power >= target)! * power;
    $("scale-line").style.width = `${length / mpp}px`;
    $("scale-text").textContent = length < 0.001 ? `${+(length * 1e6).toPrecision(2)} μm` : length < 1 ? `${+(length * 100).toPrecision(2)} cm` : `${+length.toPrecision(2)} m`;
  }
  const active = app.currentModel?.activeAction?.();
  $("behavior-actions").querySelectorAll<HTMLButtonElement>("button").forEach((b) => { b.classList.toggle("active", b.dataset.action === active); b.setAttribute("aria-pressed", String(b.dataset.action === active)); });
}, 200);

function schedulePlay() {
  if (playTimer) window.clearTimeout(playTimer);
  playTimer = window.setTimeout(() => {
    if (!playing) return;
    if (current >= stages.length - 1) {
      setPlaying(false);
      return;
    }
    goTo(current + 1);
  }, PLAY_INTERVAL);
}
function setPlaying(on: boolean) {
  playing = on;
  const b = $("btn-play");
  b.classList.toggle("playing", on);
  b.innerHTML = on ? `<span class="ico">❚❚</span><span>暂停</span>` : `<span class="ico">▶</span><span>自动播放</span>`;
  if (on) {
    if (current >= stages.length - 1) goTo(0);
    schedulePlay();
  } else if (playTimer) {
    window.clearTimeout(playTimer);
    playTimer = null;
  }
}

// ---------- 热点卡片 ----------
function showHotspot(h: Hotspot, i: number) {
  $("hotspot-num").textContent = String(i + 1);
  $("hotspot-title").textContent = h.label;
  $("hotspot-detail").textContent = h.detail;
  hotspotCard.hidden = false;
}
function hideHotspot() {
  hotspotCard.hidden = true;
}
$("hotspot-close").addEventListener("click", hideHotspot);

// ---------- 按钮 ----------
$("btn-prev").addEventListener("click", () => goTo(current - 1));
$("btn-next").addEventListener("click", () => goTo(current + 1));
$("btn-play").addEventListener("click", () => setPlaying(!playing));
$("btn-rotate").addEventListener("click", (e) => {
  const b = e.currentTarget as HTMLElement;
  b.classList.toggle("active");
  app.setAutoRotate(b.classList.contains("active"));
});
$("btn-hotspots").addEventListener("click", (e) => {
  const b = e.currentTarget as HTMLElement;
  b.classList.toggle("active");
  app.setHotspotsVisible(b.classList.contains("active"));
  if (!b.classList.contains("active")) hideHotspot();
});
$("btn-wire").addEventListener("click", (e) => {
  const b = e.currentTarget as HTMLElement;
  b.classList.toggle("active");
  app.setXray(b.classList.contains("active"));
  if (app.currentModel) renderModelTools(app.currentModel);
});
$("btn-reset").addEventListener("click", () => app.resetCamera());
$("btn-collapse").addEventListener("click", () => { panel.classList.toggle("collapsed"); app.resize(); });
$("btn-tree").addEventListener("click", () => {
  renderTree($("tree"), current, (i) => {
    treeModal.hidden = true;
    goTo(i);
  });
  treeModal.hidden = false;
});
$("tree-close").addEventListener("click", () => (treeModal.hidden = true));
treeModal.addEventListener("click", (e) => {
  if (e.target === treeModal) treeModal.hidden = true;
});
$("btn-sources").addEventListener("click", () => (sourcesModal.hidden = false));
$("sources-close").addEventListener("click", () => (sourcesModal.hidden = true));
sourcesModal.addEventListener("click", (e) => {
  if (e.target === sourcesModal) sourcesModal.hidden = true;
});

// 键盘
window.addEventListener("keydown", (e) => {
  if ((e.target as HTMLElement)?.tagName === "INPUT") return;
  if (e.key === "ArrowRight" || e.key === "PageDown") {
    e.preventDefault();
    goTo(current + 1);
  } else if (e.key === "ArrowLeft" || e.key === "PageUp") {
    e.preventDefault();
    goTo(current - 1);
  } else if (e.key === " ") {
    e.preventDefault();
    setPlaying(!playing);
  } else if (e.key === "Escape") {
    treeModal.hidden = true;
    sourcesModal.hidden = true;
    hideHotspot();
  } else if (e.key === "Home") {
    goTo(0);
  } else if (e.key === "End") {
    goTo(stages.length - 1);
  }
});

// 提示淡出
window.setTimeout(() => $("hint").classList.add("fade"), 9000);
labelRoot.addEventListener("pointerdown", () => $("hint").classList.add("fade"), { once: true });

// ---------- 启动 ----------
const startId = location.hash.replace("#", "");
const startIndex = Math.max(0, stages.findIndex((s) => s.id === startId));
current = startIndex;
void goTo(startIndex, { instant: true });
window.addEventListener("hashchange", () => {
  const i = stages.findIndex((s) => s.id === location.hash.slice(1));
  if (i >= 0 && i !== current) void goTo(i);
});
