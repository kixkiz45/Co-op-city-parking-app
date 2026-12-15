import {cameraColors} from "./cameraStatus";
import {stops} from "./lifecycle";

// Site-specific examples. Only learn how to find a topic. Values such as
// vacancy counts and bus times must be resolved again for every question.
const examples={
  hello:["hello","hi cora","hey there","how are you doing","hello cora how are you","who are you","what is your name","good morning","good evening"],
  thanks:["thanks","thank you","great thank you","thanks for helping me"],
  recommend:["show me the best curb","take me there","where should I park","find me parking","which curb is best","is a spot available","how far is the walk","where do you recommend","what are my chances","closest parking","how many spaces are open"],
  alternate:["what is my backup","another option","what if it is full","second choice","where else can I park","what about the other one","alternative curb"],
  reasons:["why this curb","why did you pick it","how did you decide","what evidence is there","explain your recommendation"],
  reserve:["is my parking space reserved","hold a spot for me","can I book a space","what if two drivers want the same spot","guaranteed parking","reserve my spot"],
  departure:["will a car leave soon","which car is about to move","next five minutes","predict departures","is anyone leaving","how do I see the highlighted car"],
  cameras:["how many cameras are there","do the cameras share information","duplicate vehicles","how are cars tracked","are the camera feeds live","which cameras can see my street","overlapping camera views","recording traffic"],
  training:["does cora learn from camera data","where is the training data stored","does the app save observations","how is the model trained","how many scans have been recorded"],
  colors:["what do the colors mean","bounding boxes","camera legend","explain the colours","red boxes","green line",...Object.keys(cameraColors),...["blue","pink","yellow","purple","orange","violet","green"].map(x=>"what does "+x+" mean")],
  bus:["when is the next bus","what time is the bus coming","bus stop","which buses stop here","bus schedule","transit","bx23","q50","bx28","bx26","bx30",...stops.map(s=>s.id)],
  school:["school buses","school pickup","school bus times","teacher parking","school staff","when do faculty leave"],
  activity:["how many pedestrians","neighborhood activity","pedestrian density","church services","shopping","deli hours","how busy are the shops","foot traffic","seasonal crowd","sunday service"],
  weather:["snowing","weather forecast","is it raining","weather alerts","storms","will it snow","how is the weather","blizzard"],
  events:["local events","neighborhood calendar","upcoming holidays","what is happening this weekend"],
  news:["bronx headlines","community news","local news"],
  signs:["street cleaning","parking signs","when is sweeping","sweeper","rules","meter","can I legally park here"],
  voice:["where is your voice","can you speak","how do I hear you","mute","talk to me","use audio"],
};
type Topic=keyof typeof examples;
const stopWords=new Set("a an the what which when is are I do does it to can this me my you your here for at of how in on there and would could please tell about that will did be".toLowerCase().split(" "));
function tokens(s:string){
  const words=s.toLowerCase().replace(/['’]s\b/g,"").match(/[a-z0-9]+/g)??[];
  const terms=words.filter(w=>!stopWords.has(w)).map(w=>w.length>4?w.replace(/s$/,""):w);
  return [...new Set([...terms,...terms.slice(1).map((t,i)=>terms[i]+" "+t)])];
}
function train(){
  const rows=(Object.keys(examples) as Topic[]).flatMap(topic=>examples[topic].map(q=>({topic,terms:tokens(q)})));
  const frequency=new Map<string,number>();
  for(const row of rows)for(const t of row.terms)frequency.set(t,(frequency.get(t)??0)+1);
  const weight=(t:string)=>Math.log(1+rows.length/(frequency.get(t)??1))**2;
  const norm=(terms:string[])=>Math.sqrt(terms.reduce((n,t)=>n+weight(t),0));
  const fitted=rows.map(r=>({...r,length:norm(r.terms)}));
  return (q:string):Topic|undefined=>{
    if(/\b(reserv\w*|guarantee\w*|book a spot|hold a space)\b/i.test(q))return "reserve";
    if(/\b(backup|alternate|second choice|other option)\b/i.test(q))return "alternate";
    if(/\b(where (should|can) i park|show me where to park|find (me )?(a )?(parking|spot))\b/i.test(q))return "recommend";
    if(/^(hi|hello|hey)( cora)?[!. ]*$/i.test(q))return "hello";
    if(/\b(?:bx|q)\s*\d+\b/i.test(q))return "bus";
    if(/^(hi|hello|hey)?[ ,!]*?(cora[ ,!]*)?how are you( doing)?[?!. ]*$/i.test(q)||/what['’]s your name/i.test(q))return "hello";
    const terms=tokens(q),length=norm(terms);
    let best=.32,match:Topic|undefined;
    for(const row of fitted){
      if(!length||!row.length)continue;
      const score=row.terms.reduce((n,t)=>n+(terms.includes(t)?weight(t):0),0)/(length*row.length);
      if(score>best){best=score;match=row.topic;}
    }
    return match;
  };
}
export const topicFor=train();

export function outlook(p:number|null){
  if(p===null)return "I can’t tell yet how busy it’ll be.";
  if(p<.3)return "It’ll probably be full. Have a backup ready.";
  if(p<.6)return "It could go either way. Keep a backup in mind.";
  if(p<.85)return "You’ve got a good chance of finding a spot.";
  return "You’ll probably find a spot there.";
}
export function walk(m:number){
  const minutes=Math.round(m/75);
  return minutes<1?"It’s less than a minute away on foot.":minutes===1?"It’s about a minute away on foot.":"It’s about a "+minutes+" minute walk.";
}
