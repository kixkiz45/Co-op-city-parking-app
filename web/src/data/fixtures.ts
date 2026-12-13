import type { BaselineFixture, FixtureIndex, GeometryFixture, ScenarioFixture, SiteFixture } from "../contract/types";
import { setPlaceNames } from "../domain/labels";
import { CONTRACT_VERSION } from "../contract/types";

const base = `${import.meta.env.BASE_URL}fixtures/`;

async function getJson<T extends { contract_version: string }>(path: string): Promise<T> {
  const res = await fetch(base + path);
  if (!res.ok) throw new Error(`Could not load ${path} (${res.status})`);
  const doc = (await res.json()) as T;
  if (doc.contract_version !== CONTRACT_VERSION) throw new Error(`${path}: contract ${doc.contract_version}, app expects ${CONTRACT_VERSION}`);
  return doc;
}

export interface StaticData {
  index: FixtureIndex;
  geometry: GeometryFixture;
  baseline: BaselineFixture;
  site: SiteFixture;
}

export async function loadStatic(): Promise<StaticData> {
  const [index, geometry, baseline, site] = await Promise.all([
    getJson<FixtureIndex>("index.json"),
    getJson<GeometryFixture>("geometry.json"),
    getJson<BaselineFixture>("baseline.json"),
    getJson<SiteFixture>("site.json"),
  ]);
  setPlaceNames(geometry);
  return { index, geometry, baseline, site };
}

export async function loadScenario(file: string): Promise<ScenarioFixture> {
  const fx = await getJson<ScenarioFixture>(file);
  if (fx.namespace !== "synthetic") throw new Error("Demo only accepts synthetic scenarios");
  return fx;
}
