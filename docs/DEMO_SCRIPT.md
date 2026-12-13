# Two-minute demo script

**Setup (before the call):** `cd web && npm ci && npm run build && npx vite preview`, then open http://127.0.0.1:4173. It opens on SIM-05.

| Time | Do | Say |
| --- | --- | --- |
| 0:00 | Point at the yellow badge. | "Everything here is synthetic: a schematic loop of four roads around four buildings. No real address, and no real data." |
| 0:10 | **Plan my arrival**: Building 2, In 60 min (already set). | "It's 5:05 and I'm leaving work. The last count says Road C has a space. But by 6:05 the app recommends Road B, and here's why: daytime parkers usually leave Road B between 5:40 and 6:05 on simulated weekdays." |
| 0:35 | Point at the **Now / +15 / +30 / +60** table and the disclaimer. | "It compares arrival times, gives a second option when it's close, and says plainly this is not a reservation." |
| 0:50 | Switch to **Simulation**, press **Watch my arrival**. | "Same rules for every car. This simulated driver near my ETA circles once and parks on Road B. Some drivers in the full-loop scenario give up; the demo isn't rigged." |
| 1:15 | Switch scenario to **SIM-04 Observer blocked**, then the **Last observed** tab. | "Now I disconnect a source. Road B says *unknown*, not empty, and the app stops sending people there. Last observed shows counts only, never invented cars." |
| 1:35 | Switch to **SIM-03**, press **Alert me**, scrub to 8:10 PM. | "When the loop is full it says so and offers a later time or a listed garage, marked unverified. Alerts stay in the app, show once, and stay quiet when the evidence is stale." |
| 1:50 | Close. | "Next step is a permissioned manual count study to see whether advice like this actually reduces circling. Synthetic success isn't proof." |

**If 3D is slow on the presenting machine:** untick "3D view". The schematic tells the same story.

**Don't say:** "it works in Co-op City", "it predicts accurately", "it reserves a spot", or anything implying the app is deployed or validated.
