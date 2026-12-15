import {useEffect,useRef,useState} from "react";

async function loadVoice(){
  const {KittenTTS}=await import("@biwills/kittentts");
  const options={model:"nano-int8",defaultVoice:"Bella",transport:"direct",executionMode:"wasm",ortModuleLoader:()=>import("onnxruntime-web/wasm")} as const;
  return KittenTTS.create(options);
}
let engine:ReturnType<typeof loadVoice>|undefined;
export function CoraVoice({text,open}:{text:string;open:boolean}){
  const [status,setStatus]=useState("Listen");
  const context=useRef<AudioContext>();
  function stop(){
    const ctx=context.current;
    context.current=undefined;
    if(ctx)void ctx.close();
    setStatus("Listen");
  }
  useEffect(()=>stop,[open,text]);
  async function play(){
    if(context.current){stop();return;}
    const ctx=new AudioContext();
    context.current=ctx;
    setStatus("Loading voice… Cancel");
    try{
      await ctx.resume();
      engine??=loadVoice().catch(error=>{engine=undefined;throw error;});
      const model=await engine;
      if(context.current!==ctx)return;
      const result=await model.generate(text.slice(0,500));
      if(context.current!==ctx)return;
      const audio=await ctx.decodeAudioData(new Uint8Array(result.wavData()).buffer);
      if(context.current!==ctx)return;
      const source=ctx.createBufferSource();
      source.buffer=audio;
      source.connect(ctx.destination);
      source.onended=()=>{if(context.current===ctx)stop();};
      source.start();
      setStatus("Stop voice");
    }catch(error){
      if(context.current!==ctx)return;
      console.warn("Cora voice unavailable",error);
      stop();
      setStatus("Voice unavailable · Retry");
    }
  }
  return <button onClick={play} title="Downloads KittenTTS on first use. Speech runs on this device.">{status}</button>;
}
