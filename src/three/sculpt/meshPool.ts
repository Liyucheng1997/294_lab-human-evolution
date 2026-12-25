import type { Prim } from "./sdf";
import { meshSculpt, type MeshData, type MeshOptions } from "./mesher";

/**
 * 网格化放到 Web Worker 里并行执行，结果按 key 缓存：
 * 切换站点时不卡界面，回到看过的站点瞬间完成。
 */

type Job = { resolve: (m: MeshData) => void; reject: (e: unknown) => void };

const workers: Worker[] = [];
const busy: number[] = [];
const jobs = new Map<number, Job>();
let serial = 0;
const cache = new Map<string, Promise<MeshData>>();

function pool() {
  if (workers.length) return workers;
  const n = Math.max(2, Math.min(7, (navigator.hardwareConcurrency || 4) - 1));
  for (let i = 0; i < n; i++) {
    const w = new Worker(new URL("./mesh.worker.ts", import.meta.url), { type: "module" });
    w.onmessage = (e: MessageEvent) => {
      const { id, r, error } = e.data;
      busy[i]--;
      const job = jobs.get(id);
      jobs.delete(id);
      if (!job) return;
      if (error) job.reject(new Error(error));
      else job.resolve(r);
    };
    w.onerror = (event) => {
      const error = new Error(event.message || "模型生成线程失败");
      for (const job of jobs.values()) job.reject(error);
      jobs.clear();
      for (const worker of workers) worker.terminate();
      workers.length = 0;
      busy.length = 0;
    };
    workers.push(w);
    busy.push(0);
  }
  return workers;
}

export function meshAsync(key: string, prims: Prim[], opts: MeshOptions): Promise<MeshData> {
  const hit = cache.get(key);
  if (hit) return hit;
  let p: Promise<MeshData>;
  if (typeof Worker === "undefined") {
    p = Promise.resolve(meshSculpt({ prims }, opts));
  } else {
    const ws = pool();
    let wi = 0;
    for (let i = 1; i < ws.length; i++) if (busy[i] < busy[wi]) wi = i;
    const id = ++serial;
    busy[wi]++;
    p = new Promise<MeshData>((resolve, reject) => {
      jobs.set(id, { resolve, reject });
      ws[wi].postMessage({ id, prims, opts });
    });
  }
  cache.set(key, p);
  p.catch(() => cache.delete(key));
  return p;
}
