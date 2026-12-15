import {it,expect} from "vitest";
import {topicFor,outlook} from "../src/domain/coraTopics";

it.each([
  ["Hello Cora, how are you?","hello"],["What’s my backup?","alternate"],
  ["Where should I park?","recommend"],["Can you reserve this for me?","reserve"],
  ["Why this curb?","reasons"],["Will a car leave soon?","departure"],
  ["When does the Bx28 come?","bus"],["Do cameras share information?","cameras"],
  ["What do those colors mean?","colors"],["Is it snowing?", "weather"],
  ["Where is the training data stored?", "training"],["Local events?", "events"],
  ["What is the capital of France?",undefined],["Why is the sky blue?",undefined],
])("routes %s", (q,topic)=>expect(topicFor(q!)).toBe(topic));
it("warns about low odds in plain language",()=>expect(outlook(.13)).toContain("full"));
