# Two-minute demo script

**Setup (before the call):** `cd web && npm ci && npm run build && npx vite preview`, then open http://127.0.0.1:4173. It opens on SIM-05.

| Time | Do | Say |
| --- | --- | --- |
| 0:00 | Point at the yellow badge, then the 3D map. | "This is the Einstein Loop block in Co-op City, drawn from public OpenStreetMap data. We're modelling the street parking on its four curbs. Every car and every count here is synthetic." |
| 0:05 | Point at the green beams and the street cards. | "Each green light is an open curb space right now. Each street card shows the inside and outside curb, and the big number is the total open on the loop." |
| 0:15 | Read the answer card (North tower, in 60 min, already set), then press **Show on map**. | "It's 5:05 and I'm leaving work. The best side right now is Einstein Loop South, but by 6:05 the app recommends Einstein Loop North, because daytime parkers usually leave there between 5:40 and 6:05 on simulated weekdays. Show on map flies the view to that curb." |
| 0:35 | Point at the **Now / +15 / +30 / +60** table and the disclaimer. | "It compares arrival times, gives a second option when it's close, and says plainly this is not a reservation." |
| 0:50 | Switch to **Simulation**, press **Watch my arrival**. | "Same rules for every car. This simulated driver near my ETA circles once and parks on Einstein Loop North. Some drivers in the full-loop scenario give up; the demo isn't rigged." |
| 1:15 | Switch scenario to **SIM-04 Observer blocked**, then the **Last observed** tab. | "Now I disconnect a source. Einstein Loop North's inside curb says *unknown*, not empty, and the app stops sending people there. Last observed shows counts only, never invented cars." |
| 1:35 | Switch to **SIM-03**, press **Alert me**, scrub to 8:10 PM. | "When the loop is full it says so and offers a later time or a listed garage, marked unverified. Alerts stay in the app, show once, and stay quiet when the evidence is stale." |
| 1:50 | Close. | "Next step is a permissioned manual count study to see whether advice like this actually reduces circling. Synthetic success isn't proof." |

**If 3D is slow on the presenting machine:** untick "3D view". The 2D map tells the same story.

**Don't say:** "it works in Co-op City", "it predicts accurately", "it reserves a spot", or anything implying the app is deployed or validated.
