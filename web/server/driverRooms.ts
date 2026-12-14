import { randomUUID } from "node:crypto";
import type { Plugin, Connect } from "vite";
import { actions, initialRoom, type DriverRoom, type DriverAction } from "../src/domain/twoDrivers";

// Anonymous, temporary demonstration rooms. The read link never includes the editor key.
export function driverRooms(): Plugin {
  const rooms = new Map<string,{state:DriverRoom; key:string; expires:number}>();
  const ttl=30*60*1000;
  const api: Connect.NextHandleFunction = async (req,res,next) => {
    const path=(req.url ?? "").split("?")[0]!;
    if(!path.startsWith("/api/driver-rooms")) return next();
    const reply=(status:number,data:unknown)=>{res.writeHead(status,{"Content-Type":"application/json","Cache-Control":"no-store"});res.end(JSON.stringify(data));};
    const now=Date.now();
    for(const [id,room] of rooms) if(room.expires<=now) rooms.delete(id);
    if(path==="/api/driver-rooms" && req.method==="POST"){
      if(rooms.size>=1000) return reply(503,{message:"Demo rooms are busy."});
      const id=randomUUID(), key=randomUUID();
      rooms.set(id,{state:{...initialRoom},key,expires:now+ttl});
      return reply(201,{id,key,state:initialRoom});
    }
    const id=path.match(/^\/api\/driver-rooms\/([a-f0-9-]{36})$/)?.[1];
    const room=id && rooms.get(id);
    if(!room)return reply(404,{message:"This demo room has expired."});
    if(req.method==="GET")return reply(200,room.state);
    if(req.method!=="PATCH")return reply(405,{});
    if(req.headers.authorization!=="Bearer "+room.key)return reply(403,{});
    try {
      let text="";
      for await(const chunk of req){text+=chunk;if(text.length>512)return reply(413,{});}
      const {revision,action}=JSON.parse(text) as {revision:number;action:DriverAction};
      if(!actions.includes(action))return reply(400,{});
      if(revision!==room.state.revision)return reply(409,room.state);
      room.state={action,revision:revision+1};room.expires=Date.now()+ttl;reply(200,room.state);
    } catch {reply(400,{});}
  };
  return {name:"parking-driver-rooms",configureServer:s=>{s.middlewares.use(api);},configurePreviewServer:s=>{s.middlewares.use(api);}};
}
