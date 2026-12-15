import {activity} from "../domain/activity";
import {streetServices,makeSweeper} from "./streetServices";
import {type Conditions,speedFactor,schoolRush} from "../domain/lifecycle";
import {mallBridge} from "./mallBridge";
import { churchExterior, roofPads, schoolEntrance, schoolFlagPosition, schoolGate, schoolGatePosition } from "./civicBuildings";
import {schoolFlag} from "./schoolFlag";
import { streetCoverage } from "../domain/cameraCoverage";
import { CurbCamera, curbFieldOfView } from "./curbCamera";
import { apartmentWindows, DrivingLights, streetIllumination } from "./nightLighting";
import { polyline } from "../domain/traffic";
import { PassengerFleet, passengerLength } from "./passengerFleet";
import { pineTexture } from "./pine";
import { Pavement } from "./pavement";
import { addCourtyardPlayground, playBoundary } from "./courtyardPlayground";
import residentialCanopy from "./residentialCanopy.json";
import treeInventory from "./section5Trees.json";
import { addParkwayStop } from "./parkwayStop";
import { curbBayWidth } from "../domain/streetLayout";
/**
 * Three.js view of the loop. Original procedural models only (no external models, textures or
 * basemap). It renders a projection of the shared snapshot and never owns state.
 */
import { neighborhoodSpaces, spaceOpen, type NeighborhoodSpace } from "../domain/neighborhood";
import { homeGeometry, isOutskirtsHome, sidingMaterials } from "./homes";
import { crossing, railHeight, riverSurface, addWaterfront, addRailBridge } from "./riverBridge";
import { frontagePoint, frontageLength, frontageHeading, schoolFacingHeading } from "../domain/schoolFrontage";
import { buildEinsteinMall, mallBoundary, mallPoint } from "./einsteinMall";
import { schoolyard, yardPoint, yardBoundary } from "./schoolyard";
import { fleetMesh } from "./fleet";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import type { BuildingId, SegmentId, SiteFixture } from "../contract/types";
import { SEGMENT_IDS } from "../contract/types";
import type { LoopGeometry, Vec2 } from "../domain/geometry";
import type { Pose } from "../domain/motion";
import { PAINT, carGeometries, distToLine, extrudeFootprint, flatPolygon, hashId, pointInRing, ribbon } from "./models";
import { SkyDome, daylight } from "./sky";
import { type Court, type Lane, type Walk, along, courts, gameAt, offsetLine, peopleAt, trafficAt, trafficLanes, trafficLevel, walks } from "./ambient";
import type { Crowd } from "./crowd";
import { schoolBusesAt } from "./schoolBus";
import { Precipitation } from "./precipitation";
import type { Weather } from "../domain/weather";
import { CAR_LEN_M, TRAIN_SPEED_M_S, TRAIN_CARS, type Track, trainAt, tracks } from "./railway";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { CurbCallout } from "../ui/colors";
import { FACADE_TILE_H, FACADE_TILE_W, beamTexture, courtTexture, drawCallout, facadeTextures, glowTexture, openPadTexture, labelSprite, noiseTexture, pavingTexture, seededRandom } from "./textures";

const MAX_CARS = 700;
const MAX_OPEN = 400;
const MAX_THROUGH = 260;
const MAX_PEOPLE = 220;

/** Graphics settings, like a game's: Auto picks from the device and steps down if frames are slow. */
export type GraphicsMode = "auto" | "low" | "medium" | "high";
/** Rocketbox characters drawn at each quality level (0 = best). Everyone else is a simple figure. */
export function detailedPeople(quality: number, phone: boolean): number {
  if (quality === 0) return phone ? 16 : 30;
  if (quality === 1) return 12;
  return 0;
}
const CLOTHES = [0x2f4b7c, 0xc0392b, 0x2e8b57, 0xe1a32a, 0x6c4f9e, 0x333a40, 0xd9d4c7, 0x1f7a8c, 0xb5577a, 0x8a5a3c];
const OPEN = 0x2ee88a;
const SEEKING = 0xff7a1a;
const FOLLOW = 0xffd23f;
const PREVIEW = 0xa46bff;
const YOU = 0x3da5ff;

export interface SceneUpdate {
  capacities?:Record<string,number>;
  conditions?:Conditions;
  poses: Pose[] | null;
  curbColors: Record<SegmentId, string>;
  meters: Partial<Record<SegmentId, { fraction: number; color: string }>> | null;
  selected: SegmentId | null;
  highlight: SegmentId | null;
  followId: string | null;
  ghost: { points: Vec2[]; at: Vec2; heading: number } | null;
  /** Scenario seconds after local midnight; sets sun, sky and lights. */
  neighborhoodTime?: number;
  timeOfDay?: number;
  /** The resident's destination building, drawn with a marker. */
  destination?: BuildingId | null;
  /** Whether the scenario day is a school day (school buses run, the school zone is posted). */
  schoolDay?: boolean;
  /** Synthetic weather at the scenario time: cloud, rain, snow or fog. */
  weather?: Weather | null;
  /** Open curb spaces to light up, by slot number. Only the simulation knows these. */
  openSlots?: Record<SegmentId, number[]> | null;
  /** What each street says, by road id, floating above it. */
  callouts?: Record<string, CurbCallout> | null;
  /** Where the driver says they are, and the driving route from there to the recommended side. */
  origin?: Vec2 | null;
  route?: Vec2[] | null;
}

/** Local (x east, y north) -> three.js (x, y up, z south). */
const v3 = (p: Vec2, h = 0) => new THREE.Vector3(p[0], h, -p[1]);

/** Texture repeat in metres: one tile per 1/k metres of world. */
function rep<T extends THREE.Texture>(t: T, k: number): T {
  t.repeat.set(k, k);
  return t;
}

function neighborhoodTexture(name: string, width: number, height = width) {
  const texture = new THREE.TextureLoader().load(`${import.meta.env.BASE_URL}neighborhood/${name}.webp`);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(1 / width, 1 / height);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

function flat(w: number, d: number, mat: THREE.Material, at: THREE.Vector3, rotY = 0): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat);
  m.rotation.set(-Math.PI / 2, 0, rotY, "YXZ");
  m.position.copy(at);
  m.receiveShadow = true;
  return m;
}

export class LoopScene {
  readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(38, 1, 1, 4000);
  private readonly controls: OrbitControls;
  private readonly sky = new SkyDome();
  private readonly hemi = new THREE.HemisphereLight(0xdfeeff, 0x4a5a3a, 1);
  private readonly sun = new THREE.DirectionalLight(0xffffff, 2);
  private readonly curbs = new Map<SegmentId, { lane: THREE.Mesh; edge: THREE.Mesh }>();
  private readonly meters = new Map<SegmentId, THREE.Mesh>();
  private readonly facades: THREE.MeshStandardMaterial[] = [];
  private readonly nightGlow: THREE.MeshStandardMaterial[] = [];
  private readonly trafficLights = new DrivingLights(MAX_THROUGH);
  private readonly replayLights = new DrivingLights(MAX_CARS);
  private readonly streetField: ReturnType<typeof streetIllumination>;
  private readonly carParts: Record<"body" | "glass" | "wheels" | "head" | "tail" | "shade" | "trim", THREE.InstancedMesh>;
  private readonly seekRings: THREE.InstancedMesh;
  private readonly followRing: THREE.Mesh;
  private readonly bestPin: THREE.Group;
  private readonly openPads: THREE.InstancedMesh;
  /** Through traffic and pedestrians: scenery only, animated by wall clock (see ambient.ts). */
  readonly monitor:CurbCamera;
  frontageQuarterHour:number|null=null;
  private readonly frontageContains:(x:number,y:number)=>boolean;
  private monitorDt=0;
  private readonly lanes: Lane[];
  private readonly walks: Walk[];
  private readonly parkedFleet = new PassengerFleet(MAX_CARS);
  private readonly movingPassengers = new PassengerFleet(MAX_THROUGH);
  private readonly trafficFleet = { bus: fleetMesh("bus", MAX_THROUGH), boxTruck: fleetMesh("boxTruck", MAX_THROUGH) };
  private readonly neighborhood: NeighborhoodSpace[];
  private waterfront: Vec2[] = [];
  private readonly water = riverSurface();
  private readonly visibleOuterSpaces: NeighborhoodSpace[] = [];
  private readonly outerPads: THREE.InstancedMesh;
  private readonly outerLabels = new Map<string,THREE.Sprite>();
  private readonly neighborhoodCars: PassengerFleet;
  private lastStreetMinute = -2;
  private readonly through: THREE.InstancedMesh[] = [];
  private readonly pavement: Pavement;
  private readonly people: THREE.InstancedMesh;
  private showTraffic = true;
  private readonly openBeams: THREE.InstancedMesh;
  private readonly callouts = new Map<string, { sprite: THREE.Sprite; canvas: HTMLCanvasElement; key: string }>();
  private trainCars: THREE.Group[] = [];
  private graphics: GraphicsMode = "auto";
  private crowd: Crowd | null = null;
  private crowdLoading = false;
  private lastAmbient = 0;
  private courts: Court[] = [];
  private balls!: THREE.InstancedMesh;
  /** Police light bars: red and blue halves, flashing in turn. */
  private lightBars: THREE.InstancedMesh[] = [];
  private railTracks: Track[] = [];
  private readonly destMarkers = new Map<BuildingId, { group: THREE.Group; ring: THREE.Mesh; label: THREE.Sprite; home: boolean }>();
  private readonly ghostCar: THREE.Group;
  private readonly ghostPath = new THREE.Group();
  private readonly ghostLabel: THREE.Sprite;
  private ghostKey = "";
  private lastTime = Number.NaN;
  /** Scenario clock (seconds) from the latest update; the train runs on it. */
  private sceneT = 0;
  private schoolDay = false;
  private readonly sweeper=makeSweeper();
  private conditions?:Conditions;
  private trafficClock=0;
  private flag?:ReturnType<typeof schoolFlag>;
  private weather: Weather | null = null;
  private weatherKey = "";
  private readonly precip = new Precipitation();
  /** Street asphalt, which darkens and shines when wet. */
  private asphalt: THREE.MeshStandardMaterial | null = null;
  private readonly schoolBuses: { group: THREE.Group; lights: THREE.Mesh[] }[] = [];
  private highlight: SegmentId | null = null;
  private readonly raycaster = new THREE.Raycaster();
  private readonly resizeObserver: ResizeObserver;
  private readonly visibilityObserver: IntersectionObserver;
  private mapOnscreen=true;
  private readonly softwareRendering:boolean;
  private readonly timer = new THREE.Clock();
  /** Camera move in progress: position and look-at target both ease from -> to. */
  private intro: { from: THREE.Vector3; to: THREE.Vector3; aimFrom: THREE.Vector3; aimTo: THREE.Vector3; t: number } | null = null;
  private lastSelected: SegmentId | null | undefined = undefined;
  /** Inputs that change at most once a simulated second; when none moved, update() only moves cars. */
  private lastCurb: unknown[] = [];
  /** When set, a tap on the ground reports a point (local metres) instead of selecting a curb. */
  onPickPoint: ((p: Vec2) => void) | null = null;
  private youPin!: THREE.Group;
  private readonly routeLine = new THREE.Group();
  private framedOrigin = "";
  /** Drawn pose per car, eased toward the simulated pose so corners and park-ins turn instead of snapping. */
  private drawn = new Map<string, { x: number; y: number; h: number }>();
  private lastCarsAt = 0;
  private raf = 0;
  /** Adaptive quality: 0 full, 1 pixel ratio 1, 2 no shadows and pixel ratio 0.75, 3 also ~20 fps. */
  private quality = 0;
  private slowFrames = 0;
  private lastFrame = 0;
  private skip = 0;
  private disposed = false;
  private down: { x: number; y: number } | null = null;
  onPick: (s: SegmentId) => void = () => {};
  version = -1;

  constructor(
    private readonly host: HTMLElement,
    private readonly geo: LoopGeometry,
    private readonly site: SiteFixture,
    private readonly reducedMotion: boolean,
    graphics: GraphicsMode = "auto",
  ) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance", failIfMajorPerformanceCaveat: false });
    this.softwareRendering=this.softwareGL();
    this.renderer.setPixelRatio(this.softwareRendering ? .65 : Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    host.appendChild(this.renderer.domElement);
    this.renderer.domElement.setAttribute("aria-hidden", "true");

    this.camera.layers.enable(1);
    this.raycaster.layers.enable(1);
    this.scene.environment = this.sky.environment;
    this.scene.fog = new THREE.Fog(0xd3e6f2, 520, 1500);
    this.scene.add(this.sky.group, this.hemi, this.sun, this.sun.target);
    this.sun.castShadow = true;
    const sc = this.sun.shadow.camera;
    sc.left = sc.bottom = -280;
    sc.right = sc.top = 280;
    sc.near = 10;
    sc.far = 900;
    const shadowResolution=this.softwareRendering ? 512 : 4096;
    this.sun.shadow.mapSize.set(shadowResolution,shadowResolution);
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.6;

    this.buildGround();
    schoolyard(this.scene);
    addCourtyardPlayground(this.scene);
    buildEinsteinMall(this.scene);
    this.buildRiverAndRail();
    this.buildCourts();
    this.buildSchoolBuses();
    this.scene.add(this.precip.group);
    this.buildRoads();
    addParkwayStop(this.scene);this.scene.add(this.sweeper);
    this.buildCurbs();
    this.pavement = new Pavement(this.scene);
    this.buildBuildings();
    this.buildTrees();
    const lampPositions=this.buildLamps();
    this.scene.add(this.trafficLights.group,this.replayLights.group);
    this.buildLabels();

    // Cars: one instanced mesh per part, sharing each car's matrix.
    const g = carGeometries();
    const paint = new THREE.MeshPhysicalMaterial({ map: neighborhoodTexture("sedan", 1), roughness: 0.4, metalness: 0.18, clearcoat: 0.8, clearcoatRoughness: 0.2 });
    const glassMat = new THREE.MeshStandardMaterial({ color: 0x18222d, roughness: 0.08, metalness: 0.7 });
    const tyre = new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.85 });
    const headMat = new THREE.MeshStandardMaterial({ color: 0xf2f2ea, emissive: 0xfff3d6, emissiveIntensity: 0 });
    const tailMat = new THREE.MeshStandardMaterial({ color: 0x7a0d0d, emissive: 0xff2a1a, emissiveIntensity: 0.3 });
    tailMat.emissiveIntensity=0;
    const inst = (geo: THREE.BufferGeometry, mat: THREE.Material, shadow: boolean) => {
      const m = new THREE.InstancedMesh(geo, mat, MAX_CARS);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.count = 0;
      m.frustumCulled = false;
      m.castShadow = shadow;
      this.scene.add(m);
      return m;
    };
    const throughPart = (geo: THREE.BufferGeometry, mat: THREE.Material) => {
      const m = new THREE.InstancedMesh(geo, mat, MAX_THROUGH);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.count = 0;
      m.frustumCulled = false;
      m.raycast = () => {};
      this.through.push(m);
      this.scene.add(m);
    };
    const contact = new THREE.PlaneGeometry(6.4, 3.1).rotateX(-Math.PI / 2).translate(0, 0.12, 0);
    const shade = new THREE.MeshBasicMaterial({
      map: glowTexture(), color: 0x16130f, transparent: true, opacity: 0.87, depthWrite: false,
    });
    this.scene.add(this.parkedFleet.group,this.movingPassengers.group, ...Object.values(this.trafficFleet));
    throughPart(g.body, paint);
    throughPart(contact, shade);
    const alloy = new THREE.MeshStandardMaterial({map: neighborhoodTexture("alloy", 1), color: 0xd9dcda, metalness: 0.24, roughness: 0.46});
    throughPart(g.trim, alloy);
    throughPart(g.glass, glassMat);
    throughPart(g.wheels, tyre);
    throughPart(g.head, headMat);
    throughPart(g.tail, tailMat);
    for (const [color, z] of [[0xff2020, 0.32], [0x2050ff, -0.32]] as const) {
      const bar = new THREE.InstancedMesh(new THREE.BoxGeometry(0.32, 0.12, 0.6).translate(-0.4, 1.55, z), new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 2.2 }), MAX_THROUGH);
      bar.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      bar.count = 0;
      bar.frustumCulled = false;
      bar.raycast = () => {};
      this.lightBars.push(bar);
      this.scene.add(bar);
    }
    this.frontageContains=streetCoverage(site,"Hutchinson River Parkway East");
    this.lanes = trafficLanes(site, geo.g.roads);
    this.walks = walks(site);
    const person = mergeGeometries([
      new THREE.CapsuleGeometry(0.24, 0.95, 4, 8).translate(0, 0.72, 0),
      new THREE.SphereGeometry(0.17, 10, 8).translate(0, 1.58, 0),
    ]);
    this.people = new THREE.InstancedMesh(person, new THREE.MeshStandardMaterial({ roughness: 0.8 }), MAX_PEOPLE);
    this.people.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.people.count = 0;
    this.people.frustumCulled = false;
    this.people.castShadow = true;
    this.people.raycast = () => {};
    this.scene.add(this.people);
    this.carParts = {
      body: inst(g.body, paint, true),
      glass: inst(g.glass, glassMat, false),
      trim: inst(g.trim, alloy, false),
      shade: inst(contact, shade, false),
      wheels: inst(g.wheels, tyre, false),
      head: inst(g.head, headMat, false),
      tail: inst(g.tail, tailMat, false),
    };
    this.neighborhood = neighborhoodSpaces(site, geo.g,this.lanes);
    this.monitor=new CurbCamera(this.scene,host,site,this.neighborhood,person);
    this.outerPads = new THREE.InstancedMesh(new THREE.PlaneGeometry(5.7,2.35).rotateX(-Math.PI/2),
      new THREE.MeshBasicMaterial({color:0x20dc99, toneMapped:false}),this.neighborhood.length);
    this.outerPads.count=0;this.outerPads.frustumCulled=false;this.scene.add(this.outerPads);
    this.neighborhoodCars = new PassengerFleet(this.neighborhood.length);
    this.scene.add(this.neighborhoodCars.group);
    this.seekRings = new THREE.InstancedMesh(
      new THREE.RingGeometry(2.3, 3.0, 32).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: SEEKING, transparent: true, opacity: 0.9, depthWrite: false }),
      MAX_CARS,
    );
    this.seekRings.count = 0;
    this.seekRings.frustumCulled = false;
    this.scene.add(this.seekRings);
    this.followRing = new THREE.Mesh(new THREE.RingGeometry(3.2, 4.2, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: FOLLOW, transparent: true, depthWrite: false }));
    this.followRing.visible = false;
    this.scene.add(this.followRing);

    this.bestPin = this.makePin(PREVIEW);
    this.youPin = this.makePin(YOU);
    this.youPin.visible = false;
    this.scene.add(this.bestPin, this.youPin, this.routeLine);

    // Open curb spaces: a glowing painted stall with a light beam over it.
    const padMat = new THREE.MeshBasicMaterial({ map: openPadTexture(), transparent: true, depthWrite: false, toneMapped: false });
    this.openPads = new THREE.InstancedMesh(new THREE.PlaneGeometry(2.3, 5.4).rotateX(-Math.PI / 2), padMat, MAX_OPEN);
    const beamMat = new THREE.MeshBasicMaterial({ map: beamTexture(), opacity: 0.16, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false });
    this.openBeams = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.85, 1.1, 1.1, 12, 1, true).translate(0, 0.55, 0), beamMat, MAX_OPEN);
    for (const m of [this.openPads, this.openBeams]) {
      m.count = 0;
      m.frustumCulled = false;
      m.renderOrder = 4;
      m.raycast = () => {};
      this.scene.add(m);
    }
    for (const r of this.geo.g.roads) {
      const canvas = document.createElement("canvas");
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, depthWrite:false, transparent: true, toneMapped:false, sizeAttenuation: false }));
      sprite.layers.set(1);
      sprite.center.set(0.5, 0);
      sprite.renderOrder = 12;
      sprite.visible = false;
      const at = this.geo.pointAt(r.road_id, this.geo.roadLength(r.road_id) / 2, 0);
      sprite.position.set(at[0], 9, -at[1]);
      this.callouts.set(r.road_id, { sprite, canvas, key: "" });
      this.scene.add(sprite);
    }

    this.ghostCar = new THREE.Group();
    const gb = new THREE.Mesh(g.body, new THREE.MeshBasicMaterial({ color: PREVIEW, transparent: true, opacity: 0.45, depthWrite: false }));
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(g.body, 30), new THREE.LineDashedMaterial({ color: 0xe9dbff, dashSize: 0.4, gapSize: 0.3 }));
    edges.computeLineDistances();
    this.ghostCar.add(gb, edges);
    this.ghostCar.scale.setScalar(1.35);
    this.ghostCar.visible = false;
    this.scene.add(this.ghostCar, this.ghostPath);
    this.ghostLabel = labelSprite("Your arrival preview", "#ffffff", "rgba(115,55,196,0.95)", 5);
    this.ghostLabel.visible = false;
    this.scene.add(this.ghostLabel);

    this.streetField=streetIllumination(this.scene,lampPositions);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = !reducedMotion;
    this.controls.maxPolarAngle = Math.PI / 2 - 0.006;
    this.controls.minDistance = 25;
    this.controls.maxDistance = 1600;
    // Grabbing the view stops any camera move in progress.
    this.controls.addEventListener("start", () => (this.intro = null));
    this.resetCamera(!reducedMotion);
    this.setTime(61500);

    const el = this.renderer.domElement;
    el.addEventListener("pointerdown", (e) => (this.down = { x: e.clientX, y: e.clientY }));
    el.addEventListener("pointerup", (e) => {
      if (this.monitor.index<0 && this.down && Math.hypot(e.clientX - this.down.x, e.clientY - this.down.y) < 6) this.pick(e);
      this.down = null;
    });

    // Without a GPU, start without shadows rather than wait for slow frames to prove it.
    this.setGraphics(graphics);
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(host);
    this.visibilityObserver=new IntersectionObserver(entries=>{this.mapOnscreen=entries.some(e=>e.isIntersecting);});
    this.visibilityObserver.observe(host);
    this.resize();
    const loop = (now: number) => {
      if (this.disposed) return;
      this.raf = requestAnimationFrame(loop);
      this.adapt(now);
      if (this.quality >= 3 && this.skip++ % 3 !== 0) return;
      this.tick();
    };
    this.raf = requestAnimationFrame(loop);
  }

  // --- static world (real streets and footprints from the site file) -------------------------
  private buildGround() {
    const grass = neighborhoodTexture("grass", 5);
    grass.repeat.set(600, 600);
    const ground = flat(3000, 3000, new THREE.MeshStandardMaterial({ map: grass, roughness: 1 }), new THREE.Vector3(0, 0, 0));
    ground.renderOrder = -4;
    this.scene.add(ground);
    const mats: Record<string, THREE.Material> = {
      parking: new THREE.MeshStandardMaterial({ map: rep(noiseTexture(31, "#5a5e63", 0.08, 128, 1), 0.1), roughness: 0.95 }),
      playground: new THREE.MeshStandardMaterial({ color: 0xb4553f, roughness: 0.95 }),
      pitch: new THREE.MeshStandardMaterial({ color: 0x3f8a4a, roughness: 0.95 }),
      park: new THREE.MeshStandardMaterial({ map: neighborhoodTexture("grass", 5), roughness: 1 }),
      grass: new THREE.MeshStandardMaterial({ map: neighborhoodTexture("grass", 5.6), roughness: 1 }),
      scrub: new THREE.MeshStandardMaterial({ color: 0x55703d, roughness: 1 }),
      water: new THREE.MeshStandardMaterial({ color: 0x3d6f8f, roughness: 0.15, metalness: 0.3 }),
      sand: new THREE.MeshStandardMaterial({ color: 0xd6c79a, roughness: 1 }),
    };
    const order = ["park", "grass", "scrub", "sand", "water", "parking", "pitch", "playground"];
    const court = new THREE.MeshStandardMaterial({ map: courtTexture(), roughness: 1 });
    const steel = new THREE.MeshStandardMaterial({ color: 0x687377, metalness: 0.45, roughness: 0.6 });
    const board = new THREE.MeshStandardMaterial({ color: 0xe6e2d4, roughness: 0.58 });
    const hoop = new THREE.MeshStandardMaterial({ color: 0xb4452a, roughness: 0.72 });
    for (const a of [...this.site.areas].sort((x, y) => order.indexOf(x.kind) - order.indexOf(y.kind))) {
      const m = new THREE.Mesh(flatPolygon(a.ring, 0.03 + order.indexOf(a.kind) * 0.004), mats[a.kind] ?? mats.grass!);
      if (a.sport === "basketball" && a.ring.length === 4) {
        const corners = a.ring.map(point => v3(point));
        const across = corners[1]!.clone().sub(corners[0]!);
        const along = corners[3]!.clone().sub(corners[0]!);
        const width = across.length(), length = along.length();
        across.normalize();
        along.normalize();
        const pos = m.geometry.getAttribute("position");
        const uv = m.geometry.getAttribute("uv");
        for (let i = 0; i < pos.count; i++) {
          const local = new THREE.Vector3().fromBufferAttribute(pos, i).sub(corners[0]!);
          uv.setXY(i, local.dot(across) / width, local.dot(along) / length);
        }
        m.material = court;
        for (const end of [0, 1]) {
          const basket = new THREE.Group();
          basket.position.copy(corners[0]!).addScaledVector(across, width / 2).addScaledVector(along, end * length);
          basket.rotation.y = Math.atan2(along.x, along.z) + end * Math.PI;
          const post = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.10, 3.6, 8), steel);
          post.position.set(0, 1.8, -0.25);
          const back = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.05, 0.10), board);
          back.position.set(0, 3.51, -0.12);
          const rim = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.025, 6, 20), hoop);
          rim.rotation.x = Math.PI / 2;
          rim.position.set(0, 3.05, 0.17);
          basket.add(post, back, rim);
          this.scene.add(basket);
        }
      }
      m.receiveShadow = true;
      this.scene.add(m);
    }
  }

  /** The Hutchinson River and the Northeast Corridor, from OpenStreetMap, with a train on a synthetic timetable. */
  private buildRiverAndRail() {
    const water = this.water;
    const bank = new THREE.MeshStandardMaterial({ color: 0x8f8a6a, roughness: 1 });
    // The river is a terrain layer. At grazing angles depth precision cannot
    // reliably separate it from the ground, even a few centimetres above it.
    water.depthFunc = bank.depthFunc = THREE.AlwaysDepth;
    for (const w of this.site.waterways ?? []) {
      if (w.kind !== "river" || w.line.length < 2) continue;
      for (const offset of [-33.5, 33.5]) {
        const shore = new THREE.Mesh(ribbon(w.line, 5, 0.025, offset), bank);
        shore.renderOrder = -3;
        this.scene.add(shore);
      }
      const m = new THREE.Mesh(ribbon(w.line, 62, 0.025), water);
      m.renderOrder = -2;
      m.receiveShadow = true;
      this.scene.add(m);
    }
    this.waterfront=addWaterfront(this.scene,this.site,water);
    addRailBridge(this.scene,this.site);
    const railLabel=labelSprite("Rail bridge · Hutchinson River","#fff","rgba(34,47,64,.92)",9);
    railLabel.position.copy(v3(crossing,18));
    this.scene.add(railLabel);
    const ballast = new THREE.MeshStandardMaterial({ map: rep(noiseTexture(41, "#6d655c", 0.12, 128, 2), 0.3), roughness: 1 });
    const steel = new THREE.MeshStandardMaterial({ color: 0x9aa1a8, roughness: 0.35, metalness: 0.8 });
    this.railTracks = tracks(this.site);
    for (const t of this.railTracks) {
      for (const off of [0,-0.72,0.72]) {
        const rail=off!==0;
        const geometry=ribbon(rail?offsetLine(t.pts,off):t.pts,rail?.12:4.2,rail?.42:.22);
        const pos=geometry.getAttribute("position");
        for(let i=0;i<pos.count;i++)pos.setY(i,pos.getY(i)+railHeight(t.pts[Math.floor(i/2)]![0]));
        this.scene.add(new THREE.Mesh(geometry,rail?steel:ballast));
      }
    }
    const ties: THREE.Matrix4[]=[];
    const tiePose=new THREE.Object3D();
    for (const track of this.railTracks) for(let d=0;d<track.len;d+=.8){
      const p=along(track,d);tiePose.position.set(p.x,railHeight(p.x)+.29,-p.y);
      tiePose.rotation.y=p.heading;tiePose.updateMatrix();ties.push(tiePose.matrix.clone());
    }
    const sleepers=new THREE.InstancedMesh(new THREE.BoxGeometry(.21,.13,2.55),
      new THREE.MeshStandardMaterial({color:0x60594d,roughness:1}),ties.length);
    ties.forEach((m,i)=>sleepers.setMatrixAt(i,m));this.scene.add(sleepers);
    // A plain silver commuter-style train: body, a dark window band and a yellow-nosed lead car.
    const body = new THREE.MeshStandardMaterial({ color: 0xc9cdd2, roughness: 0.35, metalness: 0.6 });
    const band = new THREE.MeshStandardMaterial({ color: 0x1d2630, roughness: 0.2, metalness: 0.3, emissive: 0x000000 });
    const stripe = new THREE.MeshStandardMaterial({ color: 0x2b5fa8, roughness: 0.5 });
    const nose = new THREE.MeshStandardMaterial({ color: 0xf2c230, roughness: 0.5 });
    for (let k = 0; k < TRAIN_CARS; k++) {
      const car = new THREE.Group();
      const shell = new THREE.Mesh(new THREE.BoxGeometry(CAR_LEN_M, 3.9, 3.1), body);
      shell.position.y = 2.55;
      shell.castShadow = true;
      const windows = new THREE.Mesh(new THREE.BoxGeometry(CAR_LEN_M - 2, 0.9, 3.16), band);
      windows.position.y = 3.1;
      const line = new THREE.Mesh(new THREE.BoxGeometry(CAR_LEN_M - 0.4, 0.25, 3.14), stripe);
      line.position.y = 2.2;
      car.add(shell, windows, line);
      const frames = new THREE.MeshStandardMaterial({color:0xa3aab0,metalness:.5,roughness:.46});
      for(let x=-10;x<=10;x+=2){
        const frame=new THREE.Mesh(new THREE.BoxGeometry(.12,.94,3.18),frames);
        frame.position.set(x,3.1,0);car.add(frame);
      }
      if (k === 0) {
        const front = new THREE.Mesh(new THREE.BoxGeometry(0.4, 3.0, 3.12), nose);
        front.position.set(CAR_LEN_M / 2 + 0.1, 2.3, 0);
        car.add(front);
      }
      car.visible = false;
      car.traverse((o) => (o.raycast = () => {}));
      this.trainCars.push(car);
      this.scene.add(car);
    }
    this.host.dataset.railTracks = String(this.railTracks.length);
  }

  /** Hoops at both ends of each mapped basketball court, and the balls the players dribble. */
  private buildCourts() {
    this.courts = courts(this.site);
    this.balls = new THREE.InstancedMesh(new THREE.SphereGeometry(0.12, 12, 8), new THREE.MeshStandardMaterial({ color: 0xd8621f, roughness: 0.7 }), Math.max(1, this.courts.length));
    this.balls.count = 0;
    this.balls.frustumCulled = false;
    this.balls.castShadow = true;
    this.balls.raycast = () => {};
    this.scene.add(this.balls);
    this.host.dataset.courts = String(this.courts.length);
  }

  /** Three yellow school buses (see schoolBus.ts), hidden until a run. */
  private buildSchoolBuses() {
    const yellow = new THREE.MeshStandardMaterial({ color: 0xf2b705, roughness: 0.45 });
    const black = new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.6 });
    const glass = new THREE.MeshStandardMaterial({ color: 0x1c2630, roughness: 0.1, metalness: 0.6 });
    const tyre = new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.85 });
    for (let k = 0; k < 3; k++) {
      const g = new THREE.Group();
      const body = new THREE.Mesh(new THREE.BoxGeometry(9.6, 2.3, 2.45), yellow);
      body.position.set(-0.6, 1.75, 0);
      const hood = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.1, 2.3), yellow);
      hood.position.set(4.8, 1.15, 0);
      const windows = new THREE.Mesh(new THREE.BoxGeometry(9.0, 0.75, 2.5), glass);
      windows.position.set(-0.6, 2.25, 0);
      const stripes = new THREE.Mesh(new THREE.BoxGeometry(9.62, 0.12, 2.47), black);
      stripes.position.set(-0.6, 1.35, 0);
      const bumper = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.3, 2.4), black);
      bumper.position.set(5.55, 0.65, 0);
      g.add(body, hood, windows, stripes, bumper);
      for (const [x, z] of [[4.0, 1.05], [4.0, -1.05], [-3.4, 1.05], [-3.4, -1.05]] as const) {
        const w = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.35, 14).rotateX(Math.PI / 2), tyre);
        w.position.set(x, 0.5, z);
        g.add(w);
      }
      // Keep running lights separate from loading signals.
      for(const side of [-1,1]){
        for(const [x,color] of [[5.53,0xffedcc],[-5.43,0xc63127]] as const){
          const lens=new THREE.Mesh(new THREE.BoxGeometry(.08,.16,.3),new THREE.MeshBasicMaterial({color}));
          lens.position.set(x,.94,side*.85);g.add(lens);
        }
      }
      // Red warning lights at the top corners flash while children get on or off.
      const lights: THREE.Mesh[] = [];
      for (const x of [3.95, -5.35]) {
        for (const z of [0.8, -0.8]) {
          const l = new THREE.Mesh(new THREE.SphereGeometry(0.13, 8, 6), new THREE.MeshStandardMaterial({ color: 0x7a0d0d, emissive: 0xff2a1a, emissiveIntensity: 0 }));
          l.position.set(x, 2.95, z);
          lights.push(l);
          g.add(l);
        }
      }
      g.traverse((o) => {
        o.castShadow = o instanceof THREE.Mesh;
        o.raycast = () => {};
      });
      g.visible = false;
      this.schoolBuses.push({ group: g, lights });
      this.scene.add(g);
    }
  }

  private updateSchoolBuses(t: number, wall: number) {
    const poses = schoolBusesAt(this.geo, t, this.schoolDay);
    const flash = this.reducedMotion ? 1 : Math.floor(wall * 3) % 2;
    this.schoolBuses.forEach((b, i) => {
      const p = poses[i];
      b.group.visible = !!p;
      if (!p) return;
      b.group.position.set(p.x, 0.15, -p.y);
      b.group.rotation.y = p.heading;
      b.lights.forEach((l, j) => ((l.material as THREE.MeshStandardMaterial).emissiveIntensity = p.loading && j % 2 === flash ? 3 : p.loading ? 0.4 : 0));
    });
    this.host.dataset.schoolBuses = String(poses.length);
  }

  private updateTrain(t: number) {
    const poses = trainAt(this.railTracks, t);
    this.trainCars.forEach((car, k) => {
      const p = poses[k];
      car.visible = !!p;
      if (!p) return;
      car.position.set(p.x, railHeight(p.x)+0.42, -p.y);
      car.rotation.y = p.heading;
    });
    this.host.dataset.trainCars = String(poses.length);
  }

  private buildRoads() {
    const g = this.geo.g;
    const asphalt = new THREE.MeshStandardMaterial({ map: neighborhoodTexture("asphalt", 6), roughness: 0.92 });
    this.asphalt = asphalt;
    const highway = new THREE.MeshStandardMaterial({ map: rep(noiseTexture(22, "#2c3035", 0.1, 256, 1), 0.25), roughness: 0.9 });
    const paint = new THREE.MeshStandardMaterial({ color: 0xd4d1c7, roughness: 0.92 });
    const yellow = new THREE.MeshStandardMaterial({ color: 0xd7ac4c, roughness: 0.9 });
    const footMat = new THREE.MeshStandardMaterial({ map: rep(pavingTexture(), 0.35), roughness: 0.95 });
    const cycleMat = new THREE.MeshStandardMaterial({ color: 0x9e8f7a, roughness: 0.95 });
    const add = (geo: THREE.BufferGeometry, mat: THREE.Material) => {
      const m = new THREE.Mesh(geo, mat);
      m.receiveShadow = true;
      this.scene.add(m);
      return m;
    };
    this.scene.add(mallBridge());
    // Every mapped street, at its mapped shape. Highways a touch lower so local streets sit on top at ramps.
    for (const r of this.site.roads) {
      const hw = r.kind === "motorway" || r.kind === "trunk";
      add(ribbon(r.line, r.width_m + (curbBayWidth(r,g.roads) ? 6.2 : 0), hw ? 0.1 : 0.12), hw ? highway : asphalt);
      if (hw || r.kind === "tertiary" || r.kind === "secondary") add(ribbon(r.line, 0.18, 0.135), hw ? paint : yellow);
    }
    for (const p of this.site.paths) add(ribbon(p.line, p.kind === "cycleway" ? 2.6 : 2, 0.07), p.kind === "cycleway" ? cycleMat : footMat);

    // The simulated loop: full-width asphalt along each modelled road, sidewalks, curbs and markings.
    const walkMat = new THREE.MeshStandardMaterial({ map: rep(pavingTexture(), 0.3), roughness: 0.95 });
    const curbMat = new THREE.MeshStandardMaterial({ color: 0xbdb8ae, roughness: 0.9 });
    const roadWidth=g.road_width_m+1.6;
    const half = roadWidth / 2;
    const box = (w: number, h: number, d: number, mat: THREE.Material, at: THREE.Vector3, rotY: number, receive = true) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      // Keep road aggregate and sidewalk joints at a constant world scale.
      if (mat === asphalt || mat === walkMat) {
        const uv = m.geometry.getAttribute("uv");
        for (let i = 8; i < 16; i++) uv.setXY(i, uv.getX(i) * w, uv.getY(i) * d);
      }
      m.position.copy(at);
      m.rotation.y = rotY;
      m.receiveShadow = receive;
      this.scene.add(m);
    };
    for (const r of g.roads) {
      const len = this.geo.roadLength(r.road_id);
      const heading = this.geo.heading(r.road_id);
      const at = (s: number, off = 0, h = 0) => v3(this.geo.pointAt(r.road_id, s, off), h);
      box(len + roadWidth, 0.24, roadWidth, asphalt, at(len / 2, 0, 0.12), heading);
      for (const side of [1, -1]) {
        box(len - roadWidth - 4, 0.34, 4, walkMat, at(len / 2, side * (half + 2), 0.17), heading);
        box(len - roadWidth - 2, 0.38, 0.3, curbMat, at(len / 2, side * half, 0.19), heading);
        box(len - 30, 0.02, 0.14, paint, at(len / 2, side * (half - 2.4), 0.25), heading, false);
      }
      box(len - 30, 0.02, 0.16, yellow, at(len / 2, 0, 0.25), heading, false);
    }
    // The west shoulder widens into a diagonal bay opposite P.S. 160.
    const middle=v3(frontagePoint(frontageLength/2),0.11);
    middle.x += 3*Math.sin(frontageHeading);
    middle.z += 3*Math.cos(frontageHeading);
    box(frontageLength+4,0.2,14.5,asphalt,middle,frontageHeading);
    for(let along=0.4;along<frontageLength;along+=3.2){
      const p=frontagePoint(along);
      if (this.site.bus_stops.some(stop=>Math.hypot(p[0]-stop.at[0],p[1]-stop.at[1])<10)) continue;
      box(5,0.025,0.10,paint,v3(frontagePoint(along),0.235),schoolFacingHeading,false);
    }
    // Stall ticks along every curb segment.
    const tickGeo = new THREE.BoxGeometry(0.12, 0.02, 2.2);
    for (const seg of SEGMENT_IDS) {
      const s = this.geo.segment(seg);
      for (let k = 0; k <= s.capacity; k++) {
        const ss = s.from_s + (k * (s.to_s - s.from_s)) / s.capacity;
        const m = new THREE.Mesh(tickGeo, paint);
        m.position.copy(v3(this.geo.pointAt(s.road_id, ss, this.geo.sideOffset(seg)), 0.25));
        if (this.geo.parksAngled(seg)) {
          const offset = this.geo.sideOffset(seg);
          m.position.copy(v3(this.geo.pointAt(s.road_id, ss, offset - Math.sign(offset) * 1.1), 0.26));
          m.rotation.y = this.geo.parkedHeading(seg) + Math.PI / 2;
          m.scale.z = 2;
        } else m.rotation.y = this.geo.heading(s.road_id);
        this.scene.add(m);
      }
    }
    // Zebra crossings where the map has them near the loop.
    for (const c of this.site.crossings) {
      if (Math.hypot(c.at[0], c.at[1]) > 220) continue;
      const near = this.site.roads.filter((r) => distToLine(c.at[0], c.at[1], r.line) < 3)[0];
      if (!near) continue;
      let k = 0;
      let bestD = Infinity;
      near.line.forEach((p, i) => {
        const d = Math.hypot(p[0] - c.at[0], p[1] - c.at[1]);
        if (d < bestD) [bestD, k] = [d, i];
      });
      const a = near.line[Math.max(0, k - 1)]!;
      const b = near.line[Math.min(near.line.length - 1, k + 1)]!;
      const rot = Math.atan2(b[1] - a[1], b[0] - a[0]);
      for (let i = -4; i <= 4; i++) {
        const m = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.02, 3.2), paint);
        m.position.copy(v3([c.at[0] + Math.cos(rot) * i * 1.1, c.at[1] + Math.sin(rot) * i * 1.1], 0.26));
        m.rotation.y = rot;
        this.scene.add(m);
      }
    }
  }

  private buildCurbs() {
    for (const seg of SEGMENT_IDS) {
      const s = this.geo.segment(seg);
      const len = s.to_s - s.from_s;
      const heading = this.geo.heading(s.road_id);
      // A tinted parking lane under the cars, plus a bright painted curb face.
      const lane = new THREE.Mesh(
        new THREE.BoxGeometry(len, 0.05, 2.3),
        new THREE.MeshStandardMaterial({ color: 0x888888, transparent: true, opacity: 0.5, emissive: 0x000000, roughness: 0.7, depthWrite: false }),
      );
      lane.position.copy(v3(this.geo.midpoint(seg), 0.27));
      lane.rotation.y = heading;
      lane.userData.segment = seg;
      const edge = new THREE.Mesh(new THREE.BoxGeometry(len, 0.5, 0.45), new THREE.MeshStandardMaterial({ color: 0x888888, roughness: 0.5, emissive: 0x000000 }));
      edge.position.copy(v3(this.geo.midpoint(seg, 1.15), 0.32));
      edge.rotation.y = heading;
      edge.userData.segment = seg;
      edge.receiveShadow = true;
      this.curbs.set(seg, { lane, edge });
      this.scene.add(lane, edge);
      const meter = new THREE.Mesh(
        new THREE.BoxGeometry(len, 1, 1.6),
        new THREE.MeshStandardMaterial({ color: 0x888888, transparent: true, opacity: 0.8, emissive: 0x888888, emissiveIntensity: 0.25 }),
      );
      meter.position.copy(v3(this.geo.midpoint(seg), 0));
      meter.rotation.y = heading;
      meter.visible = false;
      meter.userData.segment = seg;
      this.meters.set(seg, meter);
      this.scene.add(meter);
    }
  }

  private buildBuildings() {
    const roofMat = new THREE.MeshStandardMaterial({ color: 0x6d6f72, roughness: 0.95 });
    const concrete = new THREE.MeshStandardMaterial({ color: 0xd7d2c8, roughness: 0.9 });
    const tankMat = new THREE.MeshStandardMaterial({ color: 0x6a4a32, roughness: 0.9 });
    const facade = (seed: number, brick: string) => {
      const { map, emissive } = facadeTextures(seed, brick);
      for (const t of [map, emissive]) t.repeat.set(1 / FACADE_TILE_W, 1 / FACADE_TILE_H);
      const m = new THREE.MeshStandardMaterial({ map, emissiveMap: emissive, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.82 });
      this.facades.push(m);
      return m;
    };
    const brick = neighborhoodTexture("brick",13,-12);
    const apartments = [107,289,433].map(seed => {
      const material = new THREE.MeshStandardMaterial({map:brick,emissiveMap:apartmentWindows(seed),emissive:0xffffff,roughness:.88});
      this.facades.push(material);
      return material;
    });
    const skins = {
      tower: apartments,
      school: [facade(104, "#a9734f")],
      low: [facade(105, "#9a7f68"), facade(106, "#8e6f5a")],
    };
    const solid = (geo: THREE.BufferGeometry, mat: THREE.Material | THREE.Material[], x = 0, y = 0, z = 0) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.castShadow = m.receiveShadow = true;
      this.scene.add(m);
      return m;
    };
    const homeWall = new THREE.MeshStandardMaterial({map:neighborhoodTexture("home",1), side:THREE.DoubleSide, roughness:0.89});
    const cladding=sidingMaterials(homeWall);
    const hedges:THREE.Matrix4[]=[];
    const shingles = [0x444447,0x544c47,0x514c4b].map(color =>
      new THREE.MeshStandardMaterial({color,side:THREE.DoubleSide,roughness:0.96}));
    const balconies: THREE.Matrix4[] = [];
    this.site.buildings.forEach((b, i) => {
      if(b.kind==="school" && b.name==="11x160 Campus"){
        schoolEntrance(this.scene,b.height_m);
        schoolGate(this.scene);
        this.flag=schoolFlag(this.scene,schoolFlagPosition);
      }
      if (isOutskirtsHome(b)) {
        solid(homeGeometry(b),[cladding[i % cladding.length]!,shingles[i % shingles.length]!]);
        // Put the entrance on a substantial wall facing a mapped footpath.
        const frontages=b.residential ? this.site.roads.filter(r=>r.kind==="residential") : this.site.paths;
        let nearest = Infinity;
        let doorway: THREE.Vector3 | undefined;
        let angle = 0;
        for (let j = 0; j < b.footprint.length; j++) {
          const a = b.footprint[j]!, c = b.footprint[(j + 1) % b.footprint.length]!;
          const length = Math.hypot(c[0]-a[0],c[1]-a[1]);
          if (length < 5) continue;
          const x = a[0] + (c[0]-a[0])*0.26, y = a[1]+(c[1]-a[1])*0.26;
          const distance = Math.min(...frontages.map(path => distToLine(x,y,path.line)));
          if (distance >= nearest) continue;
          nearest = distance;
          doorway = v3([x,y]);
          angle = Math.atan2(c[1]-a[1],c[0]-a[0]);
        }
        if (doorway) {
          const porch = solid(new THREE.BoxGeometry(2.3,0.19,2.6),concrete,doorway.x,0.12,doorway.z);
          porch.rotation.y = angle;
          const canopy = solid(new THREE.BoxGeometry(2.4,0.17,2.4),shingles[i % shingles.length]!,doorway.x,2.42,doorway.z);
          canopy.rotation.y = angle;
          const nx=Math.sin(angle), nz=Math.cos(angle);
          const out=pointInRing(doorway.x+nx*.45,-doorway.z-nz*.45,b.footprint)?-1:1;
          if (b.residential) {
            // Follow the entry normal until it reaches the street or another footprint.
            let reach = 1.3;
            for (let d = 1.8; d <= 22; d += .5) {
              const x = doorway.x + nx*out*d, z = doorway.z + nz*out*d;
              if (this.site.roads.some(r => distToLine(x,-z,r.line) <= r.width_m/2+.65) ||
                  this.site.buildings.some(other => pointInRing(x,-z,other.footprint))) break;
              reach = d;
            }
            const path = solid(new THREE.BoxGeometry(1.15,.09,reach),concrete,
              doorway.x+nx*out*reach/2,.065,doorway.z+nz*out*reach/2);
            path.rotation.y=angle;
          }
          for (const side of [-1,1]){
            const entryPost=solid(new THREE.BoxGeometry(.12,2.2,.12),concrete,
              doorway.x+Math.cos(angle)*side*.98+nx*out,1.23,doorway.z-Math.sin(angle)*side*.98+nz*out);
            entryPost.rotation.y=angle;
            const bed=doorway.clone().add(new THREE.Vector3(Math.cos(angle)*side*2.5+nx*out*.8,0,-Math.sin(angle)*side*2.5+nz*out*.8));
            if(!this.site.buildings.some(other=>pointInRing(bed.x,-bed.z,other.footprint)) &&
                !this.site.roads.some(r=>distToLine(bed.x,-bed.z,r.line)<r.width_m/2+2.2)){
              const shrub=new THREE.Object3D();shrub.position.copy(bed);shrub.position.y=.55;shrub.rotation.y=angle;
              shrub.scale.set(2.3,.95,1.12);shrub.updateMatrix();hedges.push(shrub.matrix.clone());
            }
          }
        }
        return;
      }
      if (b.name==="United Methodist Church of Co-op City") {
        churchExterior(this.scene,b.footprint,b.height_m);
        const sign=labelSprite(b.name,"#fff","rgba(45,55,50,.94)",4);
        sign.position.copy(v3([-271,-285],b.height_m+3));this.scene.add(sign);
        return;
      }
      const pool = skins[b.kind];
      const skin = pool[i % pool.length]!;
      solid(extrudeFootprint(b.footprint, b.height_m), [roofMat, skin]);
      if (b.building_id === "B1" || b.building_id === "B2") {
        const roofUnits = new THREE.MeshStandardMaterial({ color: 0x8b918f, roughness: 0.82 });
        const grille = new THREE.MeshStandardMaterial({ color: 0x353e40, roughness: 0.8 });
        for (const [x,y] of roofPads(b.footprint,3.2,4)) {
          const z=-y;
          solid(new THREE.BoxGeometry(4.5, 1.4, 2.5), roofUnits, x, b.height_m + 0.7, z);
          for (const offset of [-1, 1]) {
            solid(new THREE.CylinderGeometry(0.84, 0.84, 0.12, 14), grille, x + offset, b.height_m + 1.44, z);
          }
        }
      }
      if (b.kind !== "tower") return;
      // Rooftop: a pale parapet band, a bulkhead and a timber water tank on legs.
      const H = b.height_m;
      // Recessed shadows and projecting balconies break up the long masonry elevations.
      for (let k = 0; k < b.footprint.length; k++) {
        const [x, y] = b.footprint[k]!;
        const [ex, ey] = b.footprint[(k + 1) % b.footprint.length]!;
        const length = Math.hypot(ex - x, ey - y);
        if (length < 18) continue;
        const transform = new THREE.Object3D();
        transform.rotation.y = Math.atan2(ey - y, ex - x);
        for (let floor = 3; floor < H - 1; floor += 3) {
          transform.position.set((x + ex) / 2, floor, -(y + ey) / 2);
          transform.scale.set(5.4, 0.65, 2.8);
          transform.updateMatrix();
          balconies.push(transform.matrix.clone());
        }
      }
      solid(extrudeFootprint(b.footprint, 1.2), concrete, 0, H, 0);
      const platform=roofPads(b.footprint,9.2,1)[0];
      if(!platform)return;
      const [cx,cy]=platform;
      solid(new THREE.BoxGeometry(7, 4, 6), concrete, cx - 3, H + 2, -cy + 2);
      solid(new THREE.CylinderGeometry(2.6, 2.6, 5, 16), tankMat, cx + 4, H + 6.5, -cy - 3);
      solid(new THREE.ConeGeometry(2.9, 1.8, 16), tankMat, cx + 4, H + 9.9, -cy - 3);
      for (const [lx, lz] of [[-1.6, -1.6], [1.6, -1.6], [-1.6, 1.6], [1.6, 1.6]] as const) {
        solid(new THREE.CylinderGeometry(0.15, 0.15, 4, 6), roofMat, cx + 4 + lx, H + 2, -cy - 3 + lz);
      }
    });
    const shrubs=new THREE.InstancedMesh(new THREE.SphereGeometry(.64,11,7),
      new THREE.MeshStandardMaterial({color:0x708755,map:neighborhoodTexture("grass",1),roughness:1}),hedges.length);
    hedges.forEach((matrix,i)=>shrubs.setMatrixAt(i,matrix));shrubs.castShadow=true;this.scene.add(shrubs);
    const terraces = new THREE.InstancedMesh(new THREE.BoxGeometry(), concrete, balconies.length);
    balconies.forEach((matrix, index) => terraces.setMatrixAt(index, matrix));
    terraces.castShadow = terraces.receiveShadow = true;
    this.scene.add(terraces);
    // Destinations: label above the roof, and a door ring plus yellow tag when chosen.
    for (const b of this.geo.g.buildings) {
      const sb = this.site.buildings.find((x) => x.building_id === b.building_id);
      const H = sb?.height_m ?? b.height_m;
      const shops = b.building_id === "B1";
      const c = v3(shops ? mallPoint(34,-55) : b.center);
      const e = v3(shops ? mallPoint(34,-95) : b.entrance);
      const label = labelSprite(b.name, "#0d1a16", "rgba(255,255,255,0.94)", 8);
      label.position.set(c.x, H + 16, c.z);
      this.scene.add(label);
      const group = new THREE.Group();
      const ring = new THREE.Mesh(new THREE.RingGeometry(4, 5.4, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: FOLLOW, transparent: true, depthWrite: false }));
      ring.position.set(e.x, 0.35, e.z);
      const beacon = labelSprite(`${b.name} · your destination`, "#241c00", "rgba(255,210,63,0.97)", 8);
      beacon.position.set(c.x, H + 16, c.z);
      group.add(ring, beacon);
      group.visible = false;
      this.destMarkers.set(b.building_id, { group, ring, label, home: !!b.home });
      this.scene.add(group);
    }
  }

  private buildTrees() {
    const rand = seededRandom(42);
    // NYC Parks inventory coordinates use the same local metre frame as the OSM scene.
    const spots = treeInventory.trees.flatMap(row => {
      const [x,y,genus,diameter] = row as [number,number,string,number];
      if (pointInRing(x,y,this.waterfront) || pointInRing(x,y,mallBoundary) || pointInRing(x,y,yardBoundary) || pointInRing(x,y,playBoundary) ||
          this.site.buildings.some(b => pointInRing(x,y,b.footprint)) ||
          this.site.roads.some(r => distToLine(x,y,r.line) < r.width_m/2-.3) ||
          this.railTracks.some(t => distToLine(x,y,t.pts) < 2.4) ||
          distToLine(x,y,[frontagePoint(0),frontagePoint(frontageLength)]) < 3) return [];
      const light = ["Gleditsia","Ginkgo","Cercis","Malus","Prunus","Pyrus"].includes(genus);
      const pine = ["Pinus","Picea","Juniperus"].includes(genus);
      const size = Math.sqrt(diameter || 7);
      const height = Math.min(24,(2.4+size*(pine?3.8:3.05))*(.94+rand()*.12));
      const width = height*(pine?.57:light?.69:.82)*(.9+rand()*.2);
      return [{x,y,height,width,form:pine?"pine":light?"locust":"plane"}];
    });
    this.host.dataset.mappedTrees=String(spots.length);
    // These estimated crown centres supplement surveyed street trees on the tower grounds.
    for (const [x,y,width] of residentialCanopy.crowns as [number,number,number][]) {
      if (pointInRing(x,y,this.waterfront) || pointInRing(x,y,mallBoundary) || pointInRing(x,y,yardBoundary) || pointInRing(x,y,playBoundary) ||
          distToLine(x,y,[frontagePoint(0),frontagePoint(frontageLength)]) < 5) continue;
      spots.push({x,y,width,height:width*(1.15+rand()*.4),form:rand()<.32?"locust":"plane"});
    }
    this.host.dataset.residentialCrowns = String(spots.length - Number(this.host.dataset.mappedTrees));
    // Ground contact remains visible on devices that disable shadow maps.
    const shade = new THREE.MeshBasicMaterial({
      map: glowTexture(), color: 0x211b12, transparent: true, opacity: 0.65, depthWrite: false,
    });
    const groundShadows = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), shade, spots.length);
    spots.forEach(({x,y,width},i) => groundShadows.setMatrixAt(i,new THREE.Matrix4().makeScale(width,1,width*.85).setPosition(x,.09,-y)));
    this.scene.add(groundShadows);
    const loader = new THREE.TextureLoader();
    for (const species of ["plane","locust","pine"] as const) {
      const foliage = species === "pine" ? pineTexture() : loader.load(`${import.meta.env.BASE_URL}neighborhood/${species}.webp`);
      foliage.colorSpace = THREE.SRGBColorSpace;
      foliage.anisotropy = Math.min(8,this.renderer.capabilities.getMaxAnisotropy());
      foliage.minFilter=THREE.LinearMipmapLinearFilter;
      const material = new THREE.MeshLambertMaterial({
        map: foliage, color: 0xc3c9ac, alphaTest: 0.32, side: THREE.DoubleSide, alphaToCoverage: true,
      });
      // A symmetric coverage ramp keeps thin leaf clusters from blinking out
      // when their mip level changes during a slow orbit.
      material.onBeforeCompile=shader=>{
        shader.fragmentShader=shader.fragmentShader.replace("#include <alphatest_fragment>",`
          float feather = clamp(fwidth(diffuseColor.a) * 0.65, 0.09, 0.28);
          diffuseColor.a = smoothstep(alphaTest - feather, alphaTest + feather, diffuseColor.a);
          if (diffuseColor.a <= 0.0) discard;
        `);
      };
      const panel = new THREE.PlaneGeometry(1, 1).translate(0, .5, 0);
      const crown = mergeGeometries([panel,panel.clone().rotateY(Math.PI/3),panel.clone().rotateY(2*Math.PI/3)]);
      const trees = new THREE.InstancedMesh(crown, material, spots.length);
      const transform = new THREE.Object3D();
      let count = 0;
      spots.forEach(({x,y,height,width,form}) => {
        if (species !== form) return;
        transform.position.set(x,0,-y);
        transform.rotation.y = rand() * Math.PI;
        transform.scale.set(width,height,width);
        transform.updateMatrix();
        trees.setMatrixAt(count++, transform.matrix);
      });
      trees.count = count;
      trees.castShadow = true;
      this.scene.add(trees);
    }
  }

  private buildLamps() {
    const g = this.geo.g;
    const spots: [Vec2, number][] = [];
    for (const r of g.roads) {
      const len = this.geo.roadLength(r.road_id);
      const heading = this.geo.heading(r.road_id);
      for (let s = 16; s < len - 10; s += 44) {
        // Poles on the sidewalk, arms reaching over the road.
        spots.push([this.geo.pointAt(r.road_id, s, g.road_width_m / 2 + 1.2), heading + Math.PI / 2]);
        spots.push([this.geo.pointAt(r.road_id, Math.min(s + 22,len - 2), -(g.road_width_m / 2 + 1.2)), heading - Math.PI / 2]);
      }
    }
    for(let d=12; d<frontageLength; d+=46){
      const [x,y]=frontagePoint(d);
      spots.push([[x+Math.sin(frontageHeading)*10.8,y-Math.cos(frontageHeading)*10.8],frontageHeading+Math.PI/2]);
    }
    // Extend the same spacing along the mapped road polylines outside the core loop.
    for (const road of this.site.roads) {
      if (road.line.length<2 || road.width_m<4) continue;
      const path={pts:road.line,...polyline(road.line)};
      for(let d=16;d<path.len;d+=48){
        const p=along(path,d), side=Math.floor(d/48)%2===0?1:-1;
        if (g.roads.some(r=>r.name===road.name && distToLine(p.x,p.y,[r.start,r.end])<10)) continue;
        const offset=(road.width_m/2+1.1)*side;
        const x=p.x-Math.sin(p.heading)*offset, y=p.y+Math.cos(p.heading)*offset;
        if(spots.some(([v])=>Math.hypot(x-v[0],y-v[1])<15) ||
            this.site.buildings.some(b=>pointInRing(x,y,b.footprint)) || pointInRing(x,y,this.waterfront)) continue;
        spots.push([[x,y],p.heading-side*Math.PI/2]);
      }
    }
    const pole = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.12, 0.18, 8, 6).translate(0, 4, 0),
      new THREE.MeshStandardMaterial({ color: 0x3b4148, metalness: 0.5, roughness: 0.5 }),
      spots.length,
    );
    const headMat = new THREE.MeshStandardMaterial({ color: 0xdedad0, emissive: 0xffd9a0, emissiveIntensity: 0 });
    this.nightGlow.push(headMat);
    const head = new THREE.InstancedMesh(new THREE.BoxGeometry(2.2, 0.3, 0.6).translate(1.1, 8, 0), headMat, spots.length);
    const lampPositions:THREE.Vector3[]=[];
    const m = new THREE.Matrix4();
    spots.forEach(([p, rot], i) => {
      m.makeRotationY(rot).setPosition(v3(p));
      pole.setMatrixAt(i,m);head.setMatrixAt(i,m);lampPositions.push(new THREE.Vector3(3,8,0).applyMatrix4(m));
    });

    this.host.dataset.streetLamps=String(spots.length);
    pole.castShadow = true;
    this.scene.add(pole, head);
    return lampPositions;
  }

  private buildLabels() {
    // Street names are on the curb callouts (see updateCallouts).
    // A few landmarks from the map, so the block reads at a glance.
    const landmark = (text: string, at: Vec2, h: number) => {
      const sp = labelSprite(text, "#0d1a16", "rgba(255,255,255,0.85)", 7);
      sp.position.copy(v3(at, h));
      this.scene.add(sp);
    };
    const parkway = this.site.roads.filter((r) => r.kind === "motorway" && r.name === "Hutchinson River Parkway");
    const longest = parkway.sort((a, b) => b.line.length - a.line.length)[0];
    if (longest) landmark("Hutchinson River Pkwy", longest.line[Math.floor(longest.line.length / 2)]!, 10);
    landmark("Bay Plaza (JCPenney side)", [-300, 170], 14);
    for (const e of this.geo.g.entries) {
      const sp = labelSprite(e.entry_id, "#0d1a16", "rgba(255,210,63,0.95)", 5);
      sp.position.copy(v3(e.corner, 9));
      this.scene.add(sp);
    }
  }

  private makePin(color: number): THREE.Group {
    const pin = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.6, roughness: 0.4 });
    const head = new THREE.Mesh(new THREE.SphereGeometry(2.2, 20, 14), mat);
    head.position.y = 12;
    const tip = new THREE.Mesh(new THREE.ConeGeometry(1.6, 5, 20).rotateX(Math.PI), mat);
    tip.position.y = 9;
    head.castShadow = tip.castShadow = true;
    pin.add(head, tip);
    pin.visible = false;
    return pin;
  }

  // --- time of day --------------------------------------------------------------------------
  private setTime(secondsOfDay: number) {
    if (Math.abs(secondsOfDay - this.lastTime) < 30) return;
    this.lastTime = secondsOfDay;
    const d = daylight(secondsOfDay);
    (this.scene.fog as THREE.Fog).color.copy(this.sky.set(d, this.cloudCover(),secondsOfDay));
    const night = 1 - d.day;
    const isDay = d.day > 0.25;
    // Sun by day, a cool moon by night, so the scene keeps shape and shadows after dark.
    const dir = isDay ? d.dir : d.moonDir;
    this.sun.position.copy(dir).multiplyScalar(400);
    this.sun.color.set(isDay ? new THREE.Color(0xfff1dc).lerp(new THREE.Color(0xffa060), d.golden) : new THREE.Color(0x9fb6ff));
    this.sun.intensity = isDay ? 0.6 + 2.6 * d.day : 0.55 * Math.max(0, d.moonDir.y);
    this.hemi.color.set(0xdfeeff).lerp(new THREE.Color(0x4a5a8a), night * 0.8);
    this.hemi.groundColor.set(0x4a5a3a).lerp(new THREE.Color(0x1a1f28), night);
    this.hemi.intensity = 0.35 + 0.9 * d.day;
    this.scene.environmentIntensity = 0.15 + 0.6 * d.day;
    this.renderer.toneMappingExposure = 1.0 + 0.25 * night;
    for (const f of this.facades) f.emissiveIntensity = night * (.60 + .30 * Math.min(1,Math.abs(secondsOfDay-3*3600)/(5*3600)));
    const streetlightOutput = 0.45;
    for (const mat of this.nightGlow) mat.emissiveIntensity = streetlightOutput * (0.05 + 1.1 * night);
    this.streetField.strength.value= streetlightOutput * .925 * night;
    this.trafficLights.group.visible=this.replayLights.group.visible=night>.23;
    this.applyWeatherLight();
  }

  /** Takes the synthetic weather: lighting follows on the next time update, precipitation at once. */
  setWeather(w: Weather | null) {
    const key = w ? `${w.kind}:${w.intensity.toFixed(2)}` : "";
    if (key === this.weatherKey) return;
    this.weatherKey = key;
    this.weather = w;
    this.lastTime = Number.NaN;
    this.applyPrecipitation();
    this.host.dataset.weather = w?.kind ?? "none";
  }

  private applyPrecipitation() {
    const w = this.weather;
    const falling = w && (w.kind === "rain" || w.kind === "snow") ? w.kind : null;
    // Low graphics keeps a light sprinkle so the weather still reads; High fills the air.
    const budget = [1, 0.5, 0.15, 0.08][this.quality] ?? 0.15;
    this.precip.set(falling, falling ? budget * (0.35 + 0.65 * w!.intensity) : 0);
    this.host.dataset.precipitation = String(this.precip.drawn);
  }

  /** How overcast the sky is, 0 (clear) to 1. */
  private cloudCover(): number {
    const w = this.weather;
    if (!w || w.kind === "clear") return 0;
    return w.kind === "cloudy" ? 0.35 + 0.5 * w.intensity : w.kind === "fog" ? 0.6 : 0.6 + 0.35 * w.intensity;
  }

  /** Clouds dim the sun and flatten the light; rain wets the road; fog and snow close in the view. */
  private applyWeatherLight() {
    const w = this.weather;
    const k = w?.kind ?? "clear";
    const i = w?.intensity ?? 0;
    const cover = this.cloudCover();
    this.sun.intensity *= 1 - 0.8 * cover;
    this.hemi.intensity *= 1 - 0.15 * cover;
    const fog = this.scene.fog as THREE.Fog;
    fog.near = k === "fog" ? 20 : k === "snow" ? 120 : k === "rain" ? 300 - 150 * i : 520;
    fog.far = k === "fog" ? 180 + 300 * (1 - i) : k === "snow" ? 700 - 350 * i : k === "rain" ? 1300 - 500 * i : 1500;
    if (this.asphalt) {
      const wet = k === "rain" ? 0.5 + 0.5 * i : k === "snow" ? 0.3 : 0;
      this.asphalt.roughness = 0.92 - 0.55 * wet;
      this.asphalt.color.setScalar(1 - 0.3 * wet);
    }
  }

  // --- interaction ---------------------------------------------------------------------------
  private pick(e: PointerEvent) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    if (this.onPickPoint) {
      const hit = this.raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3());
      if (hit) this.onPickPoint([Math.round(hit.x * 10) / 10, Math.round(-hit.z * 10) / 10]);
      return;
    }
    const targets = [...[...this.curbs.values()].flatMap((c) => [c.lane, c.edge]), ...[...this.meters.values()].filter((m) => m.visible)];
    const hit = this.raycaster.intersectObjects([...targets,this.outerPads,...this.outerLabels.values()].filter(o=>o.visible))[0];
    if (hit?.object === this.outerPads && hit.instanceId !== undefined) {
      const space=this.visibleOuterSpaces[hit.instanceId];
      if(space)this.focusPoint(space.at);
      return;
    }
    if(hit?.object.userData.streetPoint){this.focusPoint(hit.object.userData.streetPoint);return;}
    const seg = hit?.object.userData.segment as SegmentId | undefined;
    if (seg) this.onPick(seg);
  }

  resetCamera(animate = false) {
    const bounds = new THREE.Box3();
    for(const space of this.neighborhood) bounds.expandByPoint(v3(space.at));
    bounds.expandByPoint(v3(crossing));
    for (const building of this.geo.g.buildings) bounds.expandByPoint(v3(building.center));
    for (const building of this.site.buildings.filter(isOutskirtsHome))
      for (const p of building.footprint) bounds.expandByPoint(v3(p));
    const center = bounds.getCenter(new THREE.Vector3());
    const portrait = this.host.clientWidth < this.host.clientHeight;
    const extent = bounds.getSize(new THREE.Vector3()).length();
    const offset = new THREE.Vector3(-0.2,0.85,0.67).multiplyScalar(extent*(portrait ? 1.45 : 1.12));
    this.moveCamera(center.clone().add(offset),center,animate);
  }

  /** Eases (or jumps, with reduced motion) the camera to look at a curb side from across the street. */
  flyTo(seg: SegmentId, guided=false) {
    const curb = this.geo.midpoint(seg);
    const out = this.geo.midpoint(seg, 1);
    const dx = out[0] - curb[0];
    const dy = out[1] - curb[1];
    const l = Math.hypot(dx, dy) || 1;
    // Stand back on the far side of the road, raised, so parked cars and open spaces both show.
    const eye: Vec2 = [curb[0] - (dx / l) * 55, curb[1] - (dy / l) * 55];
    // Look over the trees across the road during Cora’s curb tour.
    const viewpoint=guided?v3(curb,60).lerp(v3(eye,60),.48):v3(eye,38);
    this.moveCamera(viewpoint, v3(curb, 0), !this.reducedMotion);
    this.host.dataset.focus = seg;
  }

  selectMonitor(index:number){
    const mount=this.monitor.mounts[index];
    this.monitor.select(index);
    this.controls.enabled=true;
    this.controls.minDistance=25;
    if(mount){
      this.controls.minDistance=1;
      this.moveCamera(mount.eye,mount.aim,false);
      this.camera.layers.disable(1);

      this.controls.enabled=false;
    }else this.resetCamera();
    this.resize();
    this.lastStreetMinute=-2;
  }

  private moveCamera(to: THREE.Vector3, aim: THREE.Vector3, animate: boolean) {
    this.camera.layers.enable(1);
    this.raycaster.layers.enable(1);
    this.controls.maxPolarAngle=Math.PI/2-.006;
    this.camera.zoom=1;this.camera.updateProjectionMatrix();
    if (animate) {
      this.intro = { from: this.camera.position.clone(), to, aimFrom: this.controls.target.clone(), aimTo: aim, t: 0 };
    } else {
      this.intro = null;
      this.camera.position.copy(to);
      this.controls.target.copy(aim);
    }
    this.controls.update();
  }

  private departureMarker?:THREE.Group;
  markDeparture(point?:Vec2){
    if(!point){
      if(this.departureMarker)this.departureMarker.visible=false;
      return;
    }
    if(!this.departureMarker){
      const marker=new THREE.Group();
      const ring=new THREE.Mesh(new THREE.RingGeometry(3,3.45,64),new THREE.MeshBasicMaterial({color:0xffc227,transparent:true,depthTest:false,depthWrite:false,side:THREE.DoubleSide}));
      ring.rotation.x=-Math.PI/2;
      ring.renderOrder=40;
      const label=labelSprite("May leave · ≤5 min","#162033","#ffcf47",10);
      label.layers.set(0);
      label.position.y=5;
      label.renderOrder=41;
      marker.add(ring,label);
      this.scene.add(marker);
      this.departureMarker=marker;
    }
    this.departureMarker.position.copy(v3(point,.45));
    this.departureMarker.visible=true;
  }

  focusPoint(point: Vec2, guided=false) {
    const aim = v3(point, 2);
    this.moveCamera(aim.clone().add(new THREE.Vector3(-38, 47, 34)), aim, guided&&!this.reducedMotion);
  }

  showNeighborhoodTraffic() {
    const target = v3([-38,-165],0);
    const tall = Math.max(1,this.host.clientHeight / this.host.clientWidth);
    this.moveCamera(target.clone().add(new THREE.Vector3(-60,1020,140).multiplyScalar(tall)),target,false);
    this.camera.layers.disable(1);
    this.raycaster.layers.disable(1);
  }

  showMallBridge(){
    const target=v3([97,402],6);
    this.moveCamera(target.clone().add(new THREE.Vector3(64,58,-80)),target,false);
  }

  showParkwayFrontage() {
    const target = v3([-192,-120],1.5);
    this.moveCamera(target.clone().add(new THREE.Vector3(-28,36,55)),target,false);
  }

  showTowerCourtyard() {
    const target = v3([-96,-224],1.5);
    this.moveCamera(target.clone().add(new THREE.Vector3(-15,28,26)),target,false);
  }

  showSchoolFrontage() {
    const aim=v3(frontagePoint(frontageLength*0.53),1.4);
    this.moveCamera(aim.clone().add(new THREE.Vector3(-34,32,9)),aim,false);
  }

  showMall(north: boolean) {
    const aim = v3(mallPoint(32,north ? -92 : 0),2.6);
    const eye = v3(mallPoint(north ? 18 : 16,north ? -117 : 26),6.8);
    this.moveCamera(eye,aim,false);
  }

  showSchoolFlag(){
    const target=schoolFlagPosition.clone().add(new THREE.Vector3(0,3.4,0));
    this.moveCamera(target.clone().add(new THREE.Vector3(9,4,-22)),target,false);
    this.camera.layers.disable(1);
  }

  showSchoolGate(){
    const target=schoolGatePosition.clone().add(new THREE.Vector3(0,1.4,0));
    this.moveCamera(target.clone().add(new THREE.Vector3(-16,4,-8)),target,false);
    this.camera.layers.disable(1);
  }

  showSchoolyard() {
    const aim=v3(yardPoint(14,24),2);
    this.moveCamera(aim.clone().add(new THREE.Vector3(62,68,29)),aim,false);
  }

  showEarhartHomes() {
    const target = new THREE.Vector3(-6, 4, 302);
    this.moveCamera(target.clone().add(new THREE.Vector3(35,27,52)), target, false);
  }

  skyView(moon: boolean) {
    const seconds=(moon?21:15)*3600;
    const d=daylight(seconds);
    const direction=moon?d.moonDir:d.dir;
    const eye=new THREE.Vector3(-85,115,170);
    // OrbitControls permits a horizon view. Frame the disc directly for this preset.
    this.intro=null;
    this.camera.zoom=3;this.camera.updateProjectionMatrix();
    this.controls.maxPolarAngle=Math.PI;
    this.camera.position.copy(eye);
    this.controls.target.copy(eye).addScaledVector(direction,130);
    this.controls.update();
    return seconds;
  }

  showBollerHomes() {
    const aim=v3([-267,-283],4);
    this.moveCamera(aim.clone().add(new THREE.Vector3(36,13,-14)),aim,false);
  }

  previewTrain(residential=false) {
    const target:Vec2=residential?[-154,-531]:crossing;
    const track = this.railTracks[0];
    if (!track) return;
    let distance=0, best=Infinity;
    for(let i=1;i<track.pts.length;i++) {
      const a=track.pts[i-1]!, b=track.pts[i]!, dx=b[0]-a[0],dy=b[1]-a[1];
      const k=THREE.MathUtils.clamp(((target[0]-a[0])*dx+(target[1]-a[1])*dy)/(dx*dx+dy*dy||1),0,1);
      const gap=Math.hypot(a[0]+k*dx-target[0],a[1]+k*dy-target[1]);
      if(gap<best){best=gap;distance=track.cum[i-1]!+k*Math.hypot(dx,dy);}
    }
    const seconds=12*3600+(distance+CAR_LEN_M*1.5)/TRAIN_SPEED_M_S;
    if(residential){
      const aim=v3([-158,-511],2);
      this.moveCamera(aim.clone().add(new THREE.Vector3(55,114,135)),aim,false);
      return seconds;
    }
    const aim=v3(crossing,6);
    this.moveCamera(aim.clone().add(new THREE.Vector3(85,38,25)),aim,false);
    return seconds;
  }

  private updateNeighborhood(seconds: number, visible: boolean) {
    const minute = visible ? Math.floor(seconds/60) : -1;
    if (minute === this.lastStreetMinute) return;
    if(this.lastStreetMinute>=0 && Math.abs(minute-this.lastStreetMinute)>1)this.monitor.network.reset();
    this.monitor.censusMinute=minute;
    this.lastStreetMinute = minute;
    const transform = new THREE.Object3D();
    this.neighborhoodCars.reset();
    this.visibleOuterSpaces.length=0;

    let openings=0;
    const rows=new Map<string,{at:Vec2;open:number}>();
    if (visible) for (const space of this.neighborhood) {
      if(this.monitor.staged.has(space))continue;
      let row=rows.get(space.street);
      if(!row){row={at:space.at,open:0};rows.set(space.street,row);}
      if (spaceOpen(space,minute*60,this.conditions)) {
        transform.position.copy(v3(space.at,.35));transform.rotation.y=space.heading;transform.updateMatrix();
        this.visibleOuterSpaces.push(space);
        this.outerPads.setMatrixAt(openings++,transform.matrix);row.open++;continue;
      }
      transform.position.copy(v3(space.at,0.22));
      transform.rotation.y = space.heading;
      transform.updateMatrix();
      this.neighborhoodCars.place(space.seed,transform.matrix);

    }
    this.neighborhoodCars.finish();
    this.outerPads.count=openings;this.outerPads.instanceMatrix.needsUpdate=true;this.outerPads.computeBoundingSphere();
    for(const label of this.outerLabels.values())label.visible=false;
    for(const [street,row] of rows) {
      const text=street+" · "+row.open+" open";
      let label=this.outerLabels.get(street);
      if(label?.userData.text!==text){
        if(label){this.scene.remove(label);label.material.map?.dispose();label.material.dispose();}
        label=labelSprite(text,"#ffffff","transparent",7);
        label.userData.text=text;label.userData.streetPoint=row.at;label.position.copy(v3(row.at,10));
        this.outerLabels.set(street,label);this.scene.add(label);
      }
      label.userData.open=row.open;
      label.visible=true;
    }
    this.host.dataset.neighborhoodOpen=String(openings);
    this.host.dataset.neighborhoodCars = String(this.neighborhoodCars.count);
  }

  streetView() {
    this.camera.layers.enable(1);
    this.raycaster.layers.enable(1);
    this.controls.maxPolarAngle=Math.PI/2-.006;
    this.camera.zoom=1;this.camera.updateProjectionMatrix();
    // Approach the destination from its street, with the curb in the foreground.
    this.intro = null;
    const first = this.geo.g.buildings.find(b => this.destMarkers.get(b.building_id)?.group.visible)?.faces_road ?? this.geo.g.entries[0]!.first_road;
    this.camera.position.copy(v3(this.geo.pointAt(first, 12, -2), 1.9));
    this.controls.target.copy(v3(this.geo.pointAt(first, 44, 2), 1.7));
    this.controls.update();
  }

  private resize() {
    const w = this.host.clientWidth || 1;
    const h = this.host.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    // Widen the lens on tall, narrow screens so the whole loop stays in view.
    const mount=this.monitor.mounts[this.monitor.index];
    this.camera.fov = mount ? curbFieldOfView(this.camera.aspect) : (w/h<.9?55:38);
    this.camera.updateProjectionMatrix();
  }

  /** Steps rendering cost down when frames are slow (weak phones, software GL), never back up. */
  private adapt(now: number) {
    const dt = this.lastFrame ? now - this.lastFrame : 0;
    this.lastFrame = now;
    if (this.graphics !== "auto" || this.quality >= 3 || dt === 0 || document.hidden || !this.mapOnscreen) return;
    // A stalled frame counts once per 45 ms it took, so a GPU that stalls for seconds steps down at once.
    this.slowFrames = dt > 45 ? this.slowFrames + Math.floor(dt / 45) : Math.max(0, this.slowFrames - 1);
    if (this.slowFrames < 12) return;
    this.slowFrames = 0;
    this.setQuality(this.quality + 1);
  }

  private setQuality(q: number) {
    this.quality = Math.max(0, Math.min(3, q));
    // Drop shadow and crowd cost before undersampling fine edges.
    const high=Math.min(2,Math.max(1.25,window.devicePixelRatio));
    const medium=Math.min(1.5,Math.max(1,window.devicePixelRatio));
    const hardware=[high,medium,1,.85];
    const software=[1.25,1,.65,.55];
    const ratios=this.softwareRendering?software:hardware;
    this.renderer.setPixelRatio(ratios[this.quality]!);
    const shadows = this.quality < 2;
    if (this.renderer.shadowMap.enabled !== shadows) {
      this.renderer.shadowMap.enabled = shadows;
      this.sun.castShadow = shadows;
      this.scene.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
        for (const mat of Array.isArray(m) ? m : m ? [m] : []) mat.needsUpdate = true;
      });
    }
    this.resize();
    this.host.dataset.quality = String(this.quality);
    this.applyPrecipitation();
    this.applyPeople();
  }

  /** Switches the graphics setting. A manual choice is kept; Auto may still step down on slow frames. */
  setGraphics(mode: GraphicsMode) {
    this.graphics = mode;
    this.slowFrames = 0;
    this.host.dataset.graphics = mode;
    const phone = window.matchMedia?.("(pointer: coarse)").matches ?? false;
    const start = this.softwareRendering ? (this.reducedMotion ? 3 : 2) : phone ? 1 : 0;
    this.setQuality(mode === "high" ? 0 : mode === "medium" ? 1 : mode === "low" ? 2 : start);
  }

  private applyPeople() {
    const phone = window.matchMedia?.("(pointer: coarse)").matches ?? false;
    const n = detailedPeople(this.quality, phone);
    this.host.dataset.peopleWanted = String(n);
    if (this.crowd) void this.crowd.setCount(n);
    else if (n > 0 && !this.crowdLoading) {
      // Loaded after the map is up, in its own chunk, so the first view never waits for people.
      this.crowdLoading = true;
      void import("./crowd").then(({ Crowd }) => {
        if (this.disposed) return;
        this.crowd = new Crowd(this.scene, `${import.meta.env.BASE_URL}people/`,this.pavement);
        return this.crowd.setCount(detailedPeople(this.quality, phone));
      }).catch(() => {
        // No people files (or offline): the simple figures carry on.
        this.crowd = null;
      });
    }
  }

  /** True when WebGL runs on the CPU (no GPU: some VMs, remote desktops, CI). */
  private softwareGL(): boolean {
    const gl = this.renderer.getContext();
    const info = gl.getExtension("WEBGL_debug_renderer_info");
    const name = String(info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
    return /swiftshader|llvmpipe|software/i.test(name);
  }

  private tick() {
    this.monitorDt=Math.min(1,this.timer.getDelta());
    const dt = Math.min(0.05, this.monitorDt);
    const t = this.timer.elapsedTime;
    this.updateAmbient(this.reducedMotion ? 0 : t);
    if(this.mapOnscreen&&!this.reducedMotion)this.flag?.update(t);
    this.precip.update(dt, this.camera.position, this.reducedMotion);
    if (this.intro) {
      this.intro.t = Math.min(1, this.intro.t + dt / 1.8);
      const k = 1 - Math.pow(1 - this.intro.t, 3);
      this.camera.position.lerpVectors(this.intro.from, this.intro.to, k);
      this.controls.target.lerpVectors(this.intro.aimFrom, this.intro.aimTo, k);
      if (this.intro.t >= 1) this.intro = null;
    }
    if (this.highlight && !this.reducedMotion) {
      const c = this.curbs.get(this.highlight);
      if (c) (c.edge.material as THREE.MeshStandardMaterial).emissiveIntensity = 0.6 + 0.45 * Math.sin(t * 3);
      this.bestPin.position.y = Math.sin(t * 2) * 0.8;
    }
    if (!this.reducedMotion) {
      const beam = this.openBeams.material as THREE.MeshBasicMaterial;
      beam.opacity = 0.16 + 0.04 * Math.sin(t * 2.4);
      for (const d of this.destMarkers.values()) {
        if (!d.group.visible) continue;
        const s = 1 + 0.15 * Math.sin(t * 2.5);
        d.ring.scale.set(s, 1, s);
      }
    }
    this.controls.update();
    if(!this.reducedMotion)this.water.normalMap!.offset.set(t*.006,t*.012);
    const altitude=Math.max(0,this.camera.position.y);
    for(const c of this.callouts.values()) c.sprite.visible=!!c.sprite.userData.hasInfo && altitude<420;
    // At neighborhood scale show useful openings first and suppress overlapping names.
    const occupied:{x:number;y:number;half:number}[]=[];
    const screen=new THREE.Vector3();
    this.camera.updateMatrixWorld();
    for(const label of this.outerLabels.values()){
      label.visible=false;
      if(this.lastStreetMinute<0 || (altitude>420&&!label.userData.open))continue;
      screen.copy(label.position).project(this.camera);
      if(Math.abs(screen.z)>1||Math.abs(screen.x)>1||Math.abs(screen.y)>1)continue;
      const half=label.scale.x*this.camera.projectionMatrix.elements[0]!/2;
      if(occupied.some(r=>Math.abs(r.y-screen.y)<.07&&Math.abs(r.x-screen.x)<r.half+half+.02))continue;
      occupied.push({x:screen.x,y:screen.y,half});
      label.visible=true;
    }
    const fog=this.scene.fog as THREE.Fog;
    fog.near=520+altitude;fog.far=1500+altitude*1.8;
    this.sky.group.scale.setScalar(1.9);
    this.sky.group.position.copy(this.camera.position);
    if(this.mapOnscreen)this.renderer.render(this.scene, this.camera);
  }

  // --- per-frame projection -------------------------------------------------------------------
  update(u: SceneUpdate, version: number) {
    if (u.weather !== undefined) this.setWeather(u.weather);
    if (u.timeOfDay !== undefined) {
      this.sceneT = this.monitor.scenarioSeconds = u.timeOfDay;
      this.schoolDay = !!u.schoolDay;
      this.setTime(u.timeOfDay);
    }
    if(this.conditions!==u.conditions){
      this.conditions=this.monitor.conditions=u.conditions;
      this.lastStreetMinute=-2;
      this.monitor.resetConditions();
    }
    this.updateNeighborhood(u.neighborhoodTime ?? this.sceneT,u.poses !== null);
    this.highlight = u.highlight;
    // Picking a side anywhere (list, 2D map, answer, a tap here) brings it into view. Not on first load.
    if (this.lastSelected !== undefined && u.selected && u.selected !== this.lastSelected) this.flyTo(u.selected);
    this.lastSelected = u.selected;
    const curb = [u.curbColors, u.openSlots, u.callouts, u.meters, u.selected, u.highlight, u.destination, u.origin, u.route];
    if (curb.some((v, i) => v !== this.lastCurb[i])) {
      this.lastCurb = curb;
      this.updateCurbs(u);
    }
    // "Last observed" promises counts only, never cars, so through traffic hides there too.
    this.showTraffic = u.poses !== null;
    this.updateCars(u);
    this.updateGhost(u);
    this.version = version;
    this.host.dataset.snapshotVersion = String(version);
  }

  private updateCurbs(u: SceneUpdate) {
    for (const [b, d] of this.destMarkers) {
      d.group.visible = u.destination === b;
      // Ten tower labels would bury the curbs: name the shops and the school always, a tower only as your destination.
      d.label.visible = u.destination !== b && !d.home;
    }
    for (const [seg, { lane, edge }] of this.curbs) {
      const color = new THREE.Color(u.curbColors[seg]);
      const strong = u.selected === seg || u.highlight === seg;
      const lm = lane.material as THREE.MeshStandardMaterial;
      lm.color.copy(color);
      lm.emissive.copy(color);
      lm.emissiveIntensity = strong ? 0.6 : 0.25;
      lm.opacity = strong ? 0.42 : 0.13;
      const em = edge.material as THREE.MeshStandardMaterial;
      em.color.copy(color);
      em.emissive.set(u.selected === seg ? FOLLOW : color);
      em.emissiveIntensity = u.selected === seg ? 0.9 : 0.35;
      edge.scale.set(1, strong ? 2.2 : 1, strong ? 1.6 : 1);
    }
    this.bestPin.visible = !!u.highlight;
    if (u.highlight) {
      const p = this.geo.midpoint(u.highlight, 1.2);
      this.bestPin.position.set(p[0], this.bestPin.position.y, -p[1]);
    }
    for (const [seg, meter] of this.meters) {
      const m = u.meters?.[seg];
      meter.visible = !!m;
      if (!m) continue;
      const h = Math.max(0.3, m.fraction * 10);
      meter.scale.y = h;
      meter.position.y = h / 2;
      const mat = meter.material as THREE.MeshStandardMaterial;
      mat.color.set(m.color);
      mat.emissive.set(m.color);
    }
    this.updateOpenSpaces(u);
    this.updateCallouts(u);
    this.updateRoute(u);
  }

  private updateRoute(u: SceneUpdate) {
    this.youPin.visible = !!u.origin;
    if (u.origin) this.youPin.position.set(u.origin[0], 0, -u.origin[1]);
    this.youPin.scale.setScalar(2.2);
    this.host.dataset.origin = u.origin ? u.origin.join(",") : "";
    const first=this.routeLine.children[0] as THREE.Mesh<THREE.BoxGeometry,THREE.MeshBasicMaterial>|undefined;
    first?.material.dispose();
    for (const c of this.routeLine.children) (c as THREE.Mesh).geometry.dispose();
    this.routeLine.clear();
    const pts = u.route ?? [];
    this.host.dataset.routePoints=String(pts.length);
    if (pts.length < 2) return;
    const mat = new THREE.MeshBasicMaterial({ color: YOU, transparent: true, opacity: 0.9, depthWrite: false, toneMapped: false });
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = pts[i]!;
      const b = pts[i + 1]!;
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 0.1) continue;
      const m = new THREE.Mesh(new THREE.BoxGeometry(len + 1.5, 0.3, 3), mat);
      m.position.set((a[0] + b[0]) / 2, 0.45, -(a[1] + b[1]) / 2);
      m.rotation.y = Math.atan2(b[1] - a[1], b[0] - a[0]);
      m.renderOrder = 5;
      m.raycast = () => {};
      this.routeLine.add(m);
    }
    this.host.dataset.routePoints = String(pts.length);
    // A new starting point: frame the whole trip once, from where you are to the curb.
    const key = u.origin ? u.origin.join(",") : "";
    if (key && key !== this.framedOrigin) this.frameTrip([u.origin!, ...pts]);
    this.framedOrigin = key;
  }

  private frameTrip(pts: readonly Vec2[]) {
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    const mid: Vec2 = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
    const span = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), 120);
    const portrait = this.host.clientWidth < this.host.clientHeight * 0.95;
    // Higher than the overview so the whole route reads like a map.
    const dir = new THREE.Vector3(-60, 260, 150).normalize().multiplyScalar(span * (portrait ? 1.7 : 1.25) + 60);
    this.moveCamera(v3(mid, 0).add(dir), v3(mid, 0), !this.reducedMotion);
  }

  private updateAmbient(t: number) {
    const c=this.conditions;
    const demand=c?activity(c,this.sceneT):undefined;
    const level=trafficLevel(this.sceneT)*(demand?.drive??1)*(c?.school&&schoolRush(this.sceneT)?1.16:1);
    this.trafficClock+=Math.max(0,t-this.lastAmbient)*(c?speedFactor(c):1);
    const service=c&&this.showTraffic?streetServices(this.geo,c,this.sceneT):undefined;
    const sweep=service?.sweeper;
    this.sweeper.visible=!!sweep;
    if(sweep){this.sweeper.position.set(sweep.x,0,-sweep.y);this.sweeper.rotation.y=sweep.heading;}
    this.host.dataset.scheduledBuses=service?.buses.map(b=>b.route).join(",")??"";
    this.host.dataset.riders=String(service?.riders.length??0);
    this.host.dataset.sweeping=String(!!sweep);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const one = new THREE.Vector3(1, 1, 1);
    const pos = new THREE.Vector3();
    const color = new THREE.Color();
    const frontage=this.frontageQuarterHour===null?undefined:{quarterHour:this.frontageQuarterHour,contains:this.frontageContains};
    const cars = this.showTraffic ? trafficAt(this.lanes,this.trafficClock,level,MAX_THROUGH-(service?.buses.length??0),frontage).filter(car=>!service?.buses.some(b=>Math.hypot(car.x-b.x,car.y-b.y)<7)) : [];
    if(service)cars.push(...service.buses);
    const [body] = this.through;
    const [red, blue] = this.lightBars;
    const hidden = new THREE.Matrix4().makeScale(0, 0, 0);
    // Red and blue alternate three times a second (held steady with reduced motion).
    const redOn = this.reducedMotion || Math.floor(t * 6) % 2 === 0;
    let police = 0;
    let sedans = 0;
    this.trafficLights.count=0;
    this.movingPassengers.reset();
    for (const mesh of Object.values(this.trafficFleet)) mesh.count = 0;
    cars.forEach(c => {
      m.compose(pos.set(c.x, 0.2, -c.y), q.setFromAxisAngle(up, c.heading), one);
      const variant = c.route?0:c.key % 97||1;
      const heavy=variant<6 && !c.police;
      const passenger=!c.police && variant%4!==0;
      this.trafficLights.place(m,heavy ? (variant===0?10.8:7.2) : passenger?passengerLength(c.key):4.55);
      if (heavy) {
        const mesh = variant === 0 ? this.trafficFleet.bus : this.trafficFleet.boxTruck;
        const index = mesh.count++;
        mesh.setMatrixAt(index, m);
        const liveries = [0xe0edf1, 0x93b5c8, 0xdfc5a0, 0xabc6b2];
        mesh.setColorAt(index,color.setHex(liveries[Math.floor(c.key/97) % liveries.length]!));
        mesh.instanceColor!.needsUpdate = true;
        mesh.instanceMatrix.needsUpdate = true;
        return;
      }
      if (!c.police && variant%4!==0) {this.movingPassengers.place(c.key,m);return;}
      const i = sedans++;
      for (const part of this.through) part.setMatrixAt(i, m);
      body!.setColorAt(i, color.setHex(c.police ? 0xf4f6f8 : PAINT[c.key % PAINT.length]!));
      if (c.police) police++;
      red!.setMatrixAt(i, c.police && redOn ? m : hidden);
      blue!.setMatrixAt(i, c.police && (!redOn || this.reducedMotion) ? m : hidden);
    });
    this.trafficLights.finish();
    this.host.dataset.litTraffic=String(this.trafficLights.count);
    this.movingPassengers.finish();
    for (const part of [...this.through, ...this.lightBars]) {
      part.count = sedans;
      part.instanceMatrix.needsUpdate = true;
    }
    if (body!.instanceColor) body!.instanceColor.needsUpdate = true;
    // Fewer people out late at night.
    const crowd=demand?.paths??Math.min(1,.15+level);
    const game = gameAt(this.courts, t, Number.isNaN(this.lastTime) ? 61200 : this.lastTime);
    const riders=service?.riders??[];
    const folk = [...peopleAt(this.walks, this.trafficClock, crowd, MAX_PEOPLE - game.players.length-riders.length,demand&&{...demand,leaving:this.sceneT>=12*3600}), ...game.players,...riders];
    game.balls.forEach((b, i) => this.balls.setMatrixAt(i, m.makeTranslation(b.x, b.h, -b.y)));
    this.balls.count = game.balls.length;
    this.balls.instanceMatrix.needsUpdate = true;
    const dt = Math.min(0.1, Math.max(0, t - this.lastAmbient));
    const school=schoolBusesAt(this.geo,this.sceneT,this.schoolDay).map(b=>({...b,key:62000000+b.key,route:"School bus"}));
    this.monitor.frame(this.monitorDt,this.camera,[...cars,...school,...(sweep?[sweep]:[])],folk);
    this.lastAmbient = t;
    this.crowd?.update(folk, this.camera, dt, this.reducedMotion);
    const detailed = this.crowd?.detailed;
    const gone = new THREE.Vector3(0, 0, 0);
    folk.forEach((p, i) => {
      const bob = this.reducedMotion ? 0 : Math.abs(Math.sin(t * 7 + p.key)) * 0.06;
      m.compose(pos.set(p.x, this.pavement.height(p.x,-p.y) + bob, -p.y), q.setFromAxisAngle(up, p.heading), detailed?.has(p.key) ? gone : one);
      this.people.setMatrixAt(i, m);
      this.people.setColorAt(i, color.setHex(CLOTHES[p.key % CLOTHES.length]!));
    });
    this.people.count = folk.length;
    this.people.instanceMatrix.needsUpdate = true;
    if (this.people.instanceColor) this.people.instanceColor.needsUpdate = true;
    this.updateTrain(this.sceneT);
    this.updateSchoolBuses(this.sceneT, t);
    this.host.dataset.throughCars = String(cars.length);
    this.host.dataset.people = String(folk.length);
    const output=this.host.parentElement?.querySelector(".pedestrian-count");
    if(output&&output.textContent!==String(folk.length))output.textContent=String(folk.length);
    this.host.dataset.players = String(game.players.length);
    this.host.dataset.police = String(police);
    this.host.dataset.detailedPeople = String(detailed?.size ?? 0);
    this.host.dataset.peopleLoaded = String(this.crowd?.loaded ?? 0);
  }

  private updateOpenSpaces(u: SceneUpdate) {
    this.monitor.loopSpaces.length=0;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const one = new THREE.Vector3(1, 1, 1);
    const color = new THREE.Color(OPEN);
    let n = 0;
    for (const seg of SEGMENT_IDS) {
      const slots = u.openSlots?.[seg];
      if (!slots) continue;
      q.setFromAxisAngle(up, this.geo.parkedHeading(seg) + Math.PI / 2);
      for (const slot of slots) {
        if (n >= MAX_OPEN) break;
        const p = this.geo.slotPoint(seg, slot);
        m.compose(new THREE.Vector3(p[0], 0.34, -p[1]), q, one);
        this.monitor.loopSpaces.push({x:p[0],y:p[1],heading:this.geo.parkedHeading(seg),key:seg+"-"+slot,bay:seg+"-"+slot,street:seg,status:"Vacant"});
        this.openPads.setMatrixAt(n, m);
        this.openBeams.setMatrixAt(n, m);
        this.openPads.setColorAt(n, color);
        this.openBeams.setColorAt(n, color);
        n++;
      }
    }
    for (const mesh of [this.openPads, this.openBeams]) {
      mesh.count = n;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
    this.host.dataset.openSpaces = String(n);
  }

  private updateCallouts(u: SceneUpdate) {
    for (const [road, c] of this.callouts) {
      const info = u.callouts?.[road];
      c.sprite.userData.hasInfo = !!info;
      c.sprite.visible = !!info && this.camera.position.y<420;
      if (!info) continue;
      const key = JSON.stringify(info);
      if (key === c.key) continue;
      c.key = key;
      const [w, h] = drawCallout(c.canvas, info.street, info.sides);
      const mat = c.sprite.material as THREE.SpriteMaterial;
      mat.map!.dispose();
      mat.map = new THREE.CanvasTexture(c.canvas);
      mat.map.colorSpace = THREE.SRGBColorSpace;
      // Screen-sized; a little larger on short (phone) views so the text stays legible.
      const k = (this.host.clientHeight < 520 ? 0.00042 : 0.00032) * h;
      c.sprite.scale.set((k * w) / h, k, 1);
    }
  }

  private updateCars(u: SceneUpdate) {
    this.monitor.loopVehicles.length=0;
    const parts = Object.values(this.carParts);
    const { body } = this.carParts;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const scale = new THREE.Vector3();
    const pos = new THREE.Vector3();
    const one = new THREE.Vector3(1, 1, 1);
    const ident = new THREE.Quaternion();
    const color = new THREE.Color();
    let n = 0;
    let rings = 0;
    let sedans = 0;
    this.replayLights.count=0;
    this.parkedFleet.reset();
    this.followRing.visible = false;
    const now = performance.now();
    const dt = Math.min(0.25, Math.max(0, (now - this.lastCarsAt) / 1000));
    this.lastCarsAt = now;
    const ease = this.reducedMotion ? 1 : 1 - Math.exp(-dt * 10);
    const turn = this.reducedMotion ? 1 : 1 - Math.exp(-dt * 6);
    const seen = new Map<string, { x: number; y: number; h: number }>();
    for (const raw of u.poses ?? []) {
      if (n >= MAX_CARS) break;
      const prev = this.drawn.get(raw.id);
      // A scrub or a jump of the clock moves a car far: place it, do not slide it across the map.
      const far = !prev || Math.hypot(raw.x - prev.x, raw.y - prev.y) > 12;
      const dh = prev ? Math.atan2(Math.sin(raw.heading - prev.h), Math.cos(raw.heading - prev.h)) : 0;
      const d = far ? { x: raw.x, y: raw.y, h: raw.heading } : { x: prev.x + (raw.x - prev.x) * ease, y: prev.y + (raw.y - prev.y) * ease, h: prev.h + dh * turn };
      seen.set(raw.id, d);
      const p = { ...raw, x: d.x, y: d.y, heading: d.h };
      const h = hashId(p.id);
      this.monitor.loopVehicles.push({x:p.x,y:p.y,heading:p.heading,key:p.id,bay:p.bay,street:p.street,status:p.state==="parked"?"Parked":"Moving"});
      // About one car in four is a taller, longer SUV.
      const suv = h % 4 === 0;
      scale.set(suv ? 1.08 : 1, suv ? 1.18 : 1, suv ? 1.06 : 1);
      q.setFromAxisAngle(up, p.heading);
      pos.set(p.x, 0.2, -p.y);
      m.compose(pos, q, scale);
      const followed = p.id === u.followId;
      const style = h % 9;
      if (style < 7 && !followed) {
        m.compose(pos,q,one);
        this.parkedFleet.place(h,m);
      } else {
        for (const part of parts) part.setMatrixAt(sedans, m);
        body.setColorAt(sedans++, color.setHex(followed ? FOLLOW : PAINT[h % PAINT.length]!));
      }
      if (p.state !== "parked") this.replayLights.place(m,style<7&&!followed ? passengerLength(h) : 4.55);
      if (p.state === "seeking" && !followed) {
        m.compose(pos.setY(0.26), ident, one);
        this.seekRings.setMatrixAt(rings++, m);
      }
      if (followed) {
        this.followRing.visible = true;
        this.followRing.position.set(p.x, 0.3, -p.y);
      }
      n++;
    }
    this.replayLights.finish();
    this.parkedFleet.finish();
    this.drawn = seen;
    for (const part of parts) {
      part.count = sedans;
      part.instanceMatrix.needsUpdate = true;
    }
    if (body.instanceColor) body.instanceColor.needsUpdate = true;
    this.seekRings.count = rings;
    this.seekRings.instanceMatrix.needsUpdate = true;
    this.host.dataset.carCount = String(n);
  }

  private updateGhost(u: SceneUpdate) {
    const on = !!u.ghost;
    this.ghostCar.visible = this.ghostLabel.visible = this.ghostPath.visible = on;
    if (!u.ghost) return;
    this.ghostCar.position.copy(v3(u.ghost.at, 0.2));
    this.ghostCar.rotation.y = u.ghost.heading;
    this.ghostLabel.position.copy(v3(u.ghost.at, 8));
    const key = JSON.stringify(u.ghost.points);
    if (key === this.ghostKey) return;
    this.ghostKey = key;
    this.ghostPath.clear();
    const mat = new THREE.MeshBasicMaterial({ color: PREVIEW, transparent: true, opacity: 0.85, depthWrite: false });
    const dash = new THREE.BoxGeometry(1, 0.12, 1.2);
    const pts = u.ghost.points;
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = pts[i]!;
      const b = pts[i + 1]!;
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      // Dashes along each leg: a suggested route, drawn differently from any real movement.
      for (let d = 0; d < len - 1; d += 6) {
        const seg = Math.min(3.5, len - d);
        const f = (d + seg / 2) / len;
        const m = new THREE.Mesh(dash, mat);
        m.scale.x = seg;
        m.position.copy(v3([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f], 0.32));
        m.rotation.y = Math.atan2(b[1] - a[1], b[0] - a[0]);
        this.ghostPath.add(m);
      }
    }
  }

  dispose() {
    this.disposed = true;
    this.flag?.dispose();
    this.monitor.dispose();
    this.streetField.dispose();
    this.precip.dispose();
    this.crowd?.dispose();
    cancelAnimationFrame(this.raf);
    this.resizeObserver.disconnect();
    this.visibilityObserver.disconnect();
    this.controls.dispose();
    this.scene.environment?.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}

export function webglAvailable(): boolean {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch {
    return false;
  }
}
