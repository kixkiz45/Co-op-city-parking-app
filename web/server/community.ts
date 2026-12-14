import type { Plugin, Connect } from "vite";

type Reading = {title:string;source:string};
const dateET=(date:string)=>new Intl.DateTimeFormat("en-US",{timeZone:"America/New_York",dateStyle:"medium",timeStyle:"short"}).format(new Date(date))+" ET";
async function read(url:string){
  const response=await fetch(url,{signal:AbortSignal.timeout(6500),headers:{"User-Agent":"Co-op City Parking demo (github.com/kixkiz45/Co-op-city-parking-app)"}});
  if(!response.ok)throw Error("Source unavailable");
  return response;
}
const providers:Record<string,()=>Promise<Reading>>={
  "Digital assets":async()=>{
    const data=await (await read("https://api.exchange.coinbase.com/products/BTC-USD/ticker")).json();
    const price=Number(data.price);if(!Number.isFinite(price)||price<=0)throw Error("Missing price");
    return {title:"Bitcoin traded at "+price.toLocaleString("en-US",{style:"currency",currency:"USD"})+".",source:"Coinbase Exchange · "+dateET(data.time)};
  },
  "Local weather":async()=>{
    const {properties}=await (await read("https://api.weather.gov/gridpoints/OKX/38,50/forecast")).json();
    const p=properties.periods.find((p:{endTime:string})=>Date.parse(p.endTime)>Date.now());
    if(!p)throw Error("Forecast expired");
    return {title:p.name+" · "+p.shortForecast+", "+p.temperature+"°"+p.temperatureUnit,source:"NWS · Issued "+dateET(properties.updateTime)};
  },
  "Markets":async()=>{
    const csv=await (await read("https://fred.stlouisfed.org/graph/fredgraph.csv?id=SP500")).text();
    const row=csv.trim().split(/\r?\n/).reverse().find(line=>/^\d{4}-\d{2}-\d{2},[\d.]+$/.test(line));
    if(!row)throw Error("Missing index");
    const [day,level]=row.split(",");
    return {title:"S&P 500 closed at "+Number(level).toLocaleString("en-US",{minimumFractionDigits:2})+".",source:"FRED · "+day};
  },
  "Fuel":async()=>{
    const html=await (await read("https://www.eia.gov/dnav/pet/hist/LeafHandler.ashx?n=PET&s=EMM_EPMR_PTE_Y35NY_DPG&f=W")).text();
    const rows=html.match(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi)??[];
    for(const row of rows.reverse()){
      const year=row.match(/>(\d{4})-[A-Z][a-z]{2}</)?.[1];
      const quote=[...row.matchAll(/>(\d{2}\/\d{2})&nbsp;<\/td>\s*<td[^>]*>(\d+\.\d+)/g)].pop();
      if(year&&quote)return {title:"NYC regular gasoline averaged $"+quote[2]+" per gallon.",source:"U.S. EIA · Week of "+quote[1]+"/"+year};
    }
    throw Error("Missing weekly quote");
  },
};
export function communityReadings():Plugin {
  const values:Record<string,Reading>={};
  let updated=0,refresh:Promise<void>|undefined;
  const api:Connect.NextHandleFunction=async(req,res,next)=>{
    if(req.url!=="/api/community-readings"||req.method!=="GET")return next();
    if(Date.now()-updated>15*60*1000){
      refresh??=Promise.allSettled(Object.entries(providers).map(async([topic,get])=>{values[topic]=await get();})).then(()=>{updated=Date.now();refresh=undefined;});
      await refresh;
    }
    res.writeHead(200,{"Content-Type":"application/json","Cache-Control":"max-age=300"});res.end(JSON.stringify(values));
  };
  return {name:"community-readings",configureServer:s=>{s.middlewares.use(api);},configurePreviewServer:s=>{s.middlewares.use(api);}};
}
