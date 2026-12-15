import type {NeighborhoodSpace} from "./neighborhood";

export type BayReading={bay:NeighborhoodSpace;occupied:boolean;sources:number[];seenAt:number};
export type BayChange={reading:BayReading;refill:number|null};
export class CameraNetwork {
  readonly readings=new Map<number,BayReading>();
  private vacantSince=new Map<number,number>();

  observe(bay:NeighborhoodSpace,occupied:boolean,sources:number[],time:number,scenarioTime=time):BayChange|null {
    if(!sources.length)return null;
    const previous=this.readings.get(bay.seed);
    const reading={bay,occupied,sources,seenAt:time};this.readings.set(bay.seed,reading);
    if(!previous || time<previous.seenAt || time-previous.seenAt>3){
      this.vacantSince.delete(bay.seed);return null;
    }
    if(previous.occupied===occupied)return null;
    const vacant=this.vacantSince.get(bay.seed);
    if(occupied)this.vacantSince.delete(bay.seed);else this.vacantSince.set(bay.seed,scenarioTime);
    return {reading,refill:occupied&&vacant!==undefined&&scenarioTime>=vacant?scenarioTime-vacant:null};
  }
  reset(){this.readings.clear();this.vacantSince.clear();}
  forCamera(index:number,now:number){
    const recent=[...this.readings.values()].filter(row=>now-row.seenAt<=3);
    return {direct:recent.filter(row=>row.sources.includes(index)),shared:recent.filter(row=>!row.sources.includes(index))};
  }
}
