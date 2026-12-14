import type { Vec2 } from "./geometry";

// West-side parking bay opposite the school, traced from the aerial curb line.
export const frontageStart: Vec2 = [-189,-100];
export const frontageEnd: Vec2 = [-132,-13];
export const frontageLength = Math.hypot(frontageEnd[0]-frontageStart[0],frontageEnd[1]-frontageStart[1]);
export const frontageHeading = Math.atan2(frontageEnd[1]-frontageStart[1],frontageEnd[0]-frontageStart[0]);
export const schoolFacingHeading = frontageHeading - 65*Math.PI/180;
export function frontagePoint(distance:number):Vec2 {
  return [frontageStart[0]+Math.cos(frontageHeading)*distance, frontageStart[1]+Math.sin(frontageHeading)*distance];
}
