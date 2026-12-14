import { expect, it } from "vitest";
import { curbChoices, initialRoom, secondDriver } from "../src/domain/twoDrivers";

it("offers the last likely opening again when the approaching driver parks elsewhere",()=>{
  expect(secondDriver(initialRoom).street).toBe(curbChoices[0]);
  expect(secondDriver({action:"heading",revision:1}).street).toBe(curbChoices[1]);
  expect(secondDriver({action:"elsewhere",revision:2})).toEqual({street:curbChoices[0],remaining:[1,0]});
  expect(secondDriver({action:"parked",revision:3}).street).toBe(curbChoices[1]);
});
