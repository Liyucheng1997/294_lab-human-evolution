import type { StageModel } from "../util";
import { buildProkaryote, prepareProkaryote, buildCyano, prepareCyano, buildEuk, prepareEuk } from "../creatures/micro";
import { buildDickinsonia } from "../creatures/dickinsonia";
import { buildTiktaalik, prepareTiktaalik, buildHylonomus, prepareHylonomus } from "../creatures/tetrapods";
import { buildMorganucodon, prepareMorganucodon, buildArchicebus, prepareArchicebus } from "../creatures/mammals";
import { buildHomininModel, prepareHominin } from "../creatures/hominin";
import { buildMyllokunmingia, prepareMyllokunmingia, buildEntelognathus, prepareEntelognathus } from "../creatures/fish";

type AsyncBuilder = () => Promise<StageModel>;

export const modelBuilders: Record<string, AsyncBuilder> = {
  prokaryote: buildProkaryote,
  cyanobacteria: buildCyano,
  eukaryote: buildEuk,
  ediacaran: buildDickinsonia,
  chordate: buildMyllokunmingia,
  jawed: buildEntelognathus,
  tetrapod: buildTiktaalik,
  amniote: buildHylonomus,
  mammal: buildMorganucodon,
  primate: buildArchicebus,
  ardipithecus: () => buildHomininModel("ardipithecus"),
  australopithecus: () => buildHomininModel("australopithecus"),
  habilis: () => buildHomininModel("habilis"),
  erectus: () => buildHomininModel("erectus"),
  sapiens: () => buildHomininModel("sapiens"),
};

export const prefetchers: Record<string, () => void> = {
  prokaryote: prepareProkaryote,
  cyanobacteria: prepareCyano,
  eukaryote: prepareEuk,
  chordate: prepareMyllokunmingia,
  jawed: prepareEntelognathus,
  tetrapod: prepareTiktaalik,
  amniote: prepareHylonomus,
  mammal: prepareMorganucodon,
  primate: prepareArchicebus,
  ardipithecus: () => void prepareHominin("ardipithecus"),
  australopithecus: () => void prepareHominin("australopithecus"),
  habilis: () => void prepareHominin("habilis"),
  erectus: () => void prepareHominin("erectus"),
  sapiens: () => void prepareHominin("sapiens"),
};
