import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { BaselineFixture, FixtureIndex, GeometryFixture, ScenarioFixture } from "../src/contract/types";

const dir = resolve(__dirname, "../public/fixtures");
export const readJson = <T>(name: string): T => JSON.parse(readFileSync(resolve(dir, name), "utf8")) as T;
export const index = readJson<FixtureIndex>("index.json");
export const geometry = readJson<GeometryFixture>("geometry.json");
export const baseline = readJson<BaselineFixture>("baseline.json");
const cache = new Map<string, ScenarioFixture>();
export function scenario(id: string): ScenarioFixture {
  if (!cache.has(id)) cache.set(id, readJson<ScenarioFixture>(`scenarios/${id}.json`));
  return cache.get(id)!;
}
export const schema = JSON.parse(readFileSync(resolve(__dirname, "../../contract/coop-parking.schema.json"), "utf8"));
