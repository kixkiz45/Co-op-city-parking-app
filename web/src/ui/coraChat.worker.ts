import {env,pipeline} from "@huggingface/transformers";

env.allowLocalModels=false;
env.useBrowserCache=true;
if(env.backends.onnx.wasm)env.backends.onnx.wasm.numThreads=1;

async function load(){
  const generate=await pipeline("text-generation","HuggingFaceTB/SmolLM2-135M-Instruct",{
    device:"wasm",dtype:"q8",
    progress_callback:event=>{
      if(event.status==="progress"&&event.file.endsWith(".onnx"))
        self.postMessage({progress:Math.round(event.progress)});
    },
  });
  self.postMessage({ready:true});
  return generate;
}
const model=load();
model.catch(()=>self.postMessage({error:true}));
self.onmessage=async({data})=>{
  try{
    const generate=await model;
    const output=await generate([
      {role:"system",content:"You are Cora, a helpful assistant. Answer directly in one or two short sentences."},
      ...data.messages
    ],{max_new_tokens:64,do_sample:false,return_full_text:false});
    const generated=output[0]?.generated_text;
    const text=Array.isArray(generated)?generated.at(-1)?.content:generated;
    if(typeof text!=="string"||!text.trim())throw new Error("empty");
    self.postMessage({id:data.id,text:text.trim()});
  }catch{self.postMessage({error:true});}
};
