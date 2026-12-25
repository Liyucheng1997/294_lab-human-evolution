import type { EnvKind } from "../data/stages";
import type { EnvScene } from "./env/common";
import { buildVent, buildSunlit, buildMicro } from "./env/micro";
import { buildSeafloor, buildCambrian, buildSilurian } from "./env/sea";
import { buildShore, buildSwamp, buildNight, buildCanopy, buildPlain, buildCave } from "./env/land";

export type { EnvScene };

const BUILDERS: Record<EnvKind, () => Promise<EnvScene>> = {
  vent: buildVent,
  sunlit: buildSunlit,
  micro: buildMicro,
  seafloor: buildSeafloor,
  cambrian: buildCambrian,
  silurian: buildSilurian,
  shore: buildShore,
  swamp: buildSwamp,
  night: buildNight,
  canopy: buildCanopy,
  woodland: () => buildPlain("woodland"),
  laetoli: () => buildPlain("laetoli"),
  savanna: () => buildPlain("savanna"),
  dusk: () => buildPlain("dusk"),
  cave: buildCave,
};

/** 每一站都有自己的时代场景；分段异步构建，过场动画期间不会卡顿 */
export const buildEnvironment = (kind: EnvKind): Promise<EnvScene> => BUILDERS[kind]();
