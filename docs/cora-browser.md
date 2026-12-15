# Cora in the browser

Open Cora and choose **Show me where to park**. Cora shows the suggested curb, then **Show backup** switches sides or streets. The blue line follows the simulation road graph from the selected starting point or approach. It does not provide turn-by-turn navigation. A scheduled question such as “Tuesday 3 PM + 20 minute drive” previews a location in the current scene. The clock does not jump to Tuesday.

**Hear Cora** enables local speech for the session until mute or close. KittenTTS uses Bella at 1.15 speed. The greeting uses a nine-frame sprite with a reduced-motion alternative.

## What learns

- A nearest-neighbor classifier fits TF-IDF weights at startup using labeled example questions, camera legend labels and transit stop identifiers. See [coraTopics.ts](../web/src/domain/coraTopics.ts). Matching questions select app functions. Current availability, travel estimates and schedules come from the simulation. The router can miss unfamiliar wording or select the wrong topic.
- The [parking estimates](neighborhood-activity.md) use separate statistical calibration from browser observations. Camera coverage is simulated while the scene runs. Storage is local to the browser profile. Clearing site data can erase it. No individual resident schedules are learned.
- **Enable local chat** downloads [SmolLM2 135M Instruct](https://huggingface.co/HuggingFaceTB/SmolLM2-135M-Instruct) in quantized form, about 140 MB plus runtime. Its weights are unchanged. A worker uses [Transformers.js](https://huggingface.co/docs/transformers.js/en/index) with the last four general messages. It can invent facts. Never rely on it for traffic law or real-time travel information. App help works without this download.

## Smaller alternatives

[Tiny-2.1](https://github.com/WollyMonjac/Tiny-2.1) and [Pico-1](https://huggingface.co/Convergent-ch/Pico-1) illustrate floppy-sized language models. A local Pico test gave unreliable parking and reservation answers. Neither ships with this app. No conversation data is used for model training.
