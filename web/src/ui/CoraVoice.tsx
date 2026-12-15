import {useEffect,useRef,useState} from "react";

async function loadVoice(){
  const {KittenTTS}=await import("@biwills/kittentts");
  const options={model:"nano-int8",defaultVoice:"Bella",transport:"direct",executionMode:"wasm",ortModuleLoader:()=>import("onnxruntime-web/wasm")} as const;
  return KittenTTS.create(options);
}
let engine:ReturnType<typeof loadVoice>|undefined;

export function CoraVoice({text,open}:{text:string;open:boolean}){
  const [status,setStatus]=useState("Voice off");
  const context=useRef<AudioContext>();
  const current=useRef<AudioBufferSourceNode>();
  const sequence=useRef(0);
  function stop(){
    sequence.current++;
    current.current?.stop();
    current.current=undefined;
    const ctx=context.current;
    context.current=undefined;
    if(ctx)void ctx.close();
    setStatus("Voice off");
  }
  async function speak(ctx:AudioContext,words:string){
    const id=++sequence.current;
    current.current?.stop();
    current.current=undefined;
    setStatus(engine?"Preparing voice…":"Loading voice…");
    try{
      await ctx.resume();
      engine??=loadVoice().catch(error=>{engine=undefined;throw error;});
      const model=await engine;
      if(id!==sequence.current)return;
      const result=await model.generate(words.slice(0,500),{speed:1.35});
      if(id!==sequence.current)return;
      const audio=await ctx.decodeAudioData(new Uint8Array(result.wavData()).buffer);
      if(id!==sequence.current)return;
      const source=ctx.createBufferSource();
      current.current=source;
      source.buffer=audio;source.connect(ctx.destination);
      source.onended=()=>{if(sequence.current===id){current.current=undefined;setStatus("Voice on");}};
      source.start();
      setStatus("Speaking");
    }catch{
      if(id!==sequence.current)return;
      stop();setStatus("Voice unavailable · Retry");
    }
  }
  useEffect(()=>stop,[open]);
  useEffect(()=>{if(open&&context.current)void speak(context.current,text);},[text,open]);
  const enabled=!!context.current;
  return <div className="cora-audio">
    <button aria-pressed={enabled} onClick={()=>{
      if(enabled){stop();return;}
      try{context.current=new AudioContext();void speak(context.current,text);}
      catch{setStatus("Voice unavailable · Retry");}
    }}>{enabled?"Mute Cora":"Hear Cora"}</button>
    <span role="status">{status}</span>
    {status==="Voice on"&&<button onClick={()=>{if(context.current)void speak(context.current,text);}}>Replay</button>}
    <small>{enabled?"New replies play aloud until you mute or close chat.":"Downloads a small voice on first use. Speech runs locally."}</small>
  </div>;
}
