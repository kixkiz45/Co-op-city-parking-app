import profiles from "./activityProfiles.json";
import type {Conditions} from "./lifecycle";

export type Season="winter"|"spring"|"summer"|"fall";
export type DayPattern="weekday"|"friday"|"sunday"|"holiday"|"eve";
const series=profiles as unknown as Record<string,number[]>;
const peak=(t:number,h:number,width:number)=>Math.max(0,1-Math.abs(t/3600-h)/width);
function interpolate(name:string,t:number){
  const a=series[name]!,hour=t/3600,index=Math.floor(hour);
  return a[index%24]!+(a[(index+1)%24]!-a[index%24]!)*(hour-index);
}
// The Bronx counter measures crossings, not unique residents. Use only its relative profile.
export function activity(c:Conditions,t:number){
  const pattern=c.pattern??(c.holiday?"holiday":"weekday");
  const group=pattern==="eve"?"weekday":pattern;
  const weather=c.weather==="rain"?profiles.rain:c.weather==="snow"?profiles.snow:c.weather==="fog"?.85:1;
  const outdoor=interpolate((c.season??"fall")+"-"+group,t);
  const transit=interpolate("bus-"+group,t);
  const commuters=Math.min(1,transit/280);
  const paths=Math.min(.95,(.015+.68*Math.min(1,outdoor/60)+.24*commuters)*weather);
  const shopping=pattern==="eve"?peak(t,17.5,4):pattern==="friday"?peak(t,18,3)*.78:0;
  const deli=peak(t,7,2)*.45+peak(t,18,2)*.6+peak(t,12.5,1.5)*.35;
  const church=pattern==="sunday"?peak(t,11.12,.42)+peak(t,12.42,.4):0;
  const shops=Math.min(1,paths*.5+(shopping+deli)*weather);
  return {paths,shops,deli:Math.min(1,(deli+shopping*.45)*weather),church:church*weather,shopping,commuters,
    drive:(c.holiday?.72:1)+shopping*.32+church*.12,transit,outdoor};
}
