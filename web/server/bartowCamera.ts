import type {Connect,Plugin} from "vite";
const source="https://webcams.nyctmc.org/api/cameras/4f806706-c888-4926-932c-f9f3f0255b60/image";
export function bartowCamera():Plugin{
  let cached:Buffer|undefined, fetched=0, pending:Promise<void>|undefined;
  const handle:Connect.NextHandleFunction=async(req,res,next)=>{
    if(req.url!=="/api/bartow-camera"||req.method!=="GET")return next();
    try{
      if(!cached||Date.now()-fetched>30000){
        pending??=(async()=>{
          const r=await fetch(source,{signal:AbortSignal.timeout(7000)});
          if(!r.ok||!r.headers.get("content-type")?.startsWith("image/jpeg"))throw Error();
          cached=Buffer.from(await r.arrayBuffer());fetched=Date.now();
        })().finally(()=>{pending=undefined;});await pending;
      }
      res.writeHead(200,{"Content-Type":"image/jpeg","Cache-Control":"no-store","X-Retrieved-At":new Date(fetched).toISOString()});res.end(cached);
    }catch{res.writeHead(503);res.end("DOT image unavailable");}
  };
  return {name:"bartow-traffic-camera",configureServer:s=>{s.middlewares.use(handle);},configurePreviewServer:s=>{s.middlewares.use(handle);}};
}
