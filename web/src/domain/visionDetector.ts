import { FilesetResolver, ObjectDetector } from "@mediapipe/tasks-vision";
import loader from "../../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_internal.js?url";
import binary from "../../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_internal.wasm?url";
import fallback from "../../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_nosimd_internal.js?url";
import fallbackBinary from "../../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_nosimd_internal.wasm?url";
export async function loadDetector(runningMode:"IMAGE"|"VIDEO"){
      const simd=await FilesetResolver.isSimdSupported();
      return ObjectDetector.createFromOptions({wasmLoaderPath:simd?loader:fallback,wasmBinaryPath:simd?binary:fallbackBinary},{
        baseOptions:{modelAssetPath:import.meta.env.BASE_URL+"detection/vehicle-detector.tflite"},runningMode,scoreThreshold:.42,
        categoryAllowlist:["person","car","truck","bus","motorcycle"]});
}
