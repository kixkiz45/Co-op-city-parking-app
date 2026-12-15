import {type Conditions} from "./lifecycle";
import {spaceOpen,type NeighborhoodSpace} from "./neighborhood";
import {minutesToVacancy} from "./streetDeparture";

export const cameraColors={
  Parked:"#69b8ff",
  Moving:"#ff883d",
  "≤5 min":"#ffe24d",
  "6–60 min":"#d69aff",
  Vacant:"#32f59d",
  Walking:"#ff6587",
};
export type CameraStatus=keyof typeof cameraColors;
export function bayStatus(space:NeighborhoodSpace,seconds:number,c?:Conditions):CameraStatus{
  if(spaceOpen(space,seconds,c))return "Vacant";
  const minutes=minutesToVacancy(space,seconds,c);
  if(minutes===undefined||minutes>60)return "Parked";
  return minutes<=5?"≤5 min":"6–60 min";
}
