import type { Connect, Plugin } from "vite";

const source = "https://www.bxtimes.com/wp-json/wp/v2/posts?per_page=3&_embed=wp:featuredmedia&_fields=title,link,date_gmt,_links,_embedded";
const warnings = "https://api.weather.gov/alerts/active?point=40.8648,-73.8229";
async function read(url:string) {
  const response = await fetch(url,{signal:AbortSignal.timeout(8000),headers:{"User-Agent":"Section5Parking/1.0 (github.com/kixkiz45/Co-op-city-parking-app)"}});
  if (!response.ok) throw Error("Source unavailable");
  return response.json();
}
type Post = {link:string;date_gmt:string;title:{rendered:string};_embedded?:{"wp:featuredmedia"?:{media_details?:{sizes?:{medium?:{source_url:string}}}}[]}};
type Warning = {properties:{event:string;headline:string;ends:string|null;expires:string;sent:string}};
async function refresh() {
  const [news,weather] = await Promise.allSettled([read(source),read(warnings)]);
  const checked = new Date().toISOString();
  const stories = news.status==="fulfilled" && Array.isArray(news.value) ? (news.value as Post[])
    .filter(p=>p.title?.rendered && /^https:\/\/www\.bxtimes\.com\//.test(p.link) && Number.isFinite(Date.parse(p.date_gmt+"Z")))
    .map(p=>({title:p.title.rendered,url:p.link,published:p.date_gmt+"Z"})) : null;
  const alerts = weather.status==="fulfilled" && Array.isArray(weather.value?.features) ? (weather.value.features as Warning[])
    .map(({properties:p})=>({title:p.event,headline:p.headline,expires:p.ends||p.expires}))
    .filter(a=>a.title && Date.parse(a.expires)>Date.now()) : null;
  let photo:{body:Buffer;type:string;story:string}|null=null;
  const lead=news.status==="fulfilled" && Array.isArray(news.value) ? news.value[0] as Post|undefined : undefined;
  const image=lead?._embedded?.["wp:featuredmedia"]?.[0]?.media_details?.sizes?.medium?.source_url;
  if(lead && image?.startsWith("https://www.bxtimes.com/wp-content/uploads/")){
    try{
      const r=await fetch(image,{signal:AbortSignal.timeout(4000),redirect:"error"});
      const type=r.headers.get("content-type")??"";
      if(r.ok && /^image\/(?:jpeg|webp|png)(?:;|$)/i.test(type)){
        const body=Buffer.from(await r.arrayBuffer());
        if(body.length<3000000)photo={body,type,story:lead.link};
      }
    }catch{/* The publisher sometimes omits the thumbnail. */}
  }
  return {stories,alerts,checked,photo};
}
export function localDesk():Plugin {
  let cache:Awaited<ReturnType<typeof refresh>>|undefined;
  let pending:ReturnType<typeof refresh>|undefined;
  const handler:Connect.NextHandleFunction=async(req,res,next)=>{
    if(req.method==="GET" && req.url?.startsWith("/api/local-desk/photo?")){
      const photo=cache?.photo;
      if(photo && new URL(req.url,"http://localhost").searchParams.get("story")===photo.story){
        res.writeHead(200,{"Content-Type":photo.type,"Cache-Control":"public, max-age=300"});res.end(photo.body);
      }else{res.writeHead(204);res.end();}
      return;
    }
    if(req.url!=="/api/local-desk" || req.method!=="GET")return next();
    try {
      if(!cache || Date.now()-Date.parse(cache.checked)>300000) {
        pending??=refresh().finally(()=>{pending=undefined;});
        cache=await pending;
      }
      res.writeHead(200,{"Content-Type":"application/json","Cache-Control":"no-cache"});
      res.end(JSON.stringify({...cache,photo:cache.photo?.story??null}));
    } catch(error){next(error);}
  };
  return {name:"section-five-local-desk",configureServer:s=>{s.middlewares.use(handler);},configurePreviewServer:s=>{s.middlewares.use(handler);}};
}
