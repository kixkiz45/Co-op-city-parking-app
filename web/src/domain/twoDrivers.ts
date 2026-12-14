export const curbChoices = ["Einstein Loop North · outside curb", "Einstein Loop East · inside curb"] as const;
export const actions = ["searching","heading","elsewhere","parked"] as const;
export type DriverAction = typeof actions[number];
export interface DriverRoom { action: DriverAction; revision: number }
export const initialRoom: DriverRoom = { action:"searching", revision:0 };

/** Controlled example with one likely opening per curb and the same arrival window. */
export function secondDriver(room: DriverRoom) {
  const pressure = [0,0];
  if (room.action === "heading" || room.action === "parked") pressure[0] = 1;
  if (room.action === "elsewhere") pressure[1] = 1;
  return { street: curbChoices[pressure[0] ? 1 : 0], remaining: pressure.map(p=>1-p) };
}
