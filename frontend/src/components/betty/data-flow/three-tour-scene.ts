import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

import { OVERVIEW_POSE, TOUR_STEPS, type TourStep, type Vec3 } from "./three-tour-steps";

// The 3D "How Betty works" scene: files are pressed into one shape, land in one Postgres
// (tables, documents, vectors), and Ask Betty reads them to answer a person.
// Colours come from the app's CSS tokens, so light and dark follow the app theme.

export type TourPalette = {
  ground: THREE.Color;
  surface: THREE.Color;
  body: THREE.Color;
  body2: THREE.Color;
  edge: THREE.Color;
  ink: THREE.Color;
  accent: THREE.Color;
  accentSoft: THREE.Color;
  background: THREE.Color;
};

const TOKENS: Record<keyof TourPalette, string> = {
  ground: "--color-muted",
  surface: "--color-card",
  body: "--color-muted",
  body2: "--color-secondary",
  edge: "--color-border",
  ink: "--color-muted-foreground",
  accent: "--color-brand",
  accentSoft: "--color-brand-subtle",
  background: "--color-card",
};

// CSS colours may be oklch() or color-mix(); a 1px canvas turns any of them into plain sRGB.
export function readPalette(host: HTMLElement): TourPalette {
  const canvas = document.createElement("canvas");
  canvas.width = 1;
  canvas.height = 1;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const probe = document.createElement("span");
  host.append(probe);
  const resolve = (token: string) => {
    probe.style.color = `var(${token})`;
    const css = getComputedStyle(probe).color;
    if (!ctx) return new THREE.Color(1, 1, 1);
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = css;
    ctx.fillRect(0, 0, 1, 1);
    const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
    return new THREE.Color().setRGB(r! / 255, g! / 255, b! / 255, THREE.SRGBColorSpace);
  };
  const palette = {} as TourPalette;
  for (const key of Object.keys(TOKENS) as (keyof TourPalette)[])
    palette[key] = resolve(TOKENS[key]);
  probe.remove();
  return palette;
}

export type TourLabelClasses = { label: string; labelActive: string };

export type TourSceneOptions = {
  palette: TourPalette;
  labelLayer: HTMLElement;
  labelClasses: TourLabelClasses;
  /** Resolves a label key to its translated text. */
  labelText: (key: string) => string;
  reducedMotion: boolean;
  initialStep: number;
  onPick: (step: number) => void;
  onUserMove: () => void;
};

export type TourScene = {
  goTo: (step: number, immediate?: boolean) => void;
  resetView: () => void;
  dispose: () => void;
};

type LabelDef = { key: string; at: Vec3; steps: readonly number[]; overview?: true };

const LABELS: readonly LabelDef[] = [
  { key: "sourceFiles", at: [-15.5, 1.5, 1.8], steps: [0], overview: true },
  { key: "press", at: [-12.5, 4.6, 0], steps: [0] },
  { key: "postgres", at: [0, 8.5, 0], steps: [1], overview: true },
  { key: "awsServer", at: [-4.6, 0.4, -3.1], steps: [1] },
  { key: "tables", at: [-3.4, 5.8, 2.4], steps: [1] },
  { key: "documents", at: [-3.4, 3.75, 2.4], steps: [2] },
  { key: "vectors", at: [-3.4, 1.7, 2.4], steps: [3] },
  { key: "s3", at: [-5.6, 3.5, 3.8], steps: [2], overview: true },
  { key: "bedrock", at: [5.6, 3.2, 3.8], steps: [3], overview: true },
  { key: "person", at: [19.5, 3.3, 7.5], steps: [4, 6], overview: true },
  { key: "askBetty", at: [17.5, 5.5, 3], steps: [4, 6], overview: true },
  { key: "agent", at: [13, 5.4, -2], steps: [5], overview: true },
  { key: "webSearch", at: [17.5, 3.1, -5], steps: [5] },
];

type Flow = {
  curve: THREE.Curve<THREE.Vector3>;
  steps: readonly number[];
  count: number;
  speed: number;
};

const smooth = (x: number) => {
  const c = Math.min(1, Math.max(0, x));
  return c * c * (3 - 2 * c);
};
const seeded = (i: number, salt: number) => {
  const s = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453;
  return s - Math.floor(s);
};
const v3 = (p: Vec3) => new THREE.Vector3(p[0], p[1], p[2]);
const curve = (...pts: Vec3[]) => new THREE.CatmullRomCurve3(pts.map(v3), false, "catmullrom", 0.5);

export function createTourScene(host: HTMLElement, options: TourSceneOptions): TourScene {
  const { palette, labelLayer, labelClasses, labelText, reducedMotion, onPick, onUserMove } =
    options;
  const disposables: { dispose: () => void }[] = [];
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  const renderer = track(new THREE.WebGLRenderer({ antialias: true, alpha: false }));
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.setClearColor(palette.background);
  renderer.domElement.style.display = "block";
  renderer.domElement.style.width = "100%";
  renderer.domElement.style.height = "100%";
  host.prepend(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(32, 1, 0.5, 200);
  camera.position.set(...OVERVIEW_POSE.position);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.minDistance = 6;
  controls.maxDistance = 60;
  controls.maxPolarAngle = Math.PI * 0.47;
  controls.target.set(...OVERVIEW_POSE.target);
  controls.screenSpacePanning = true;

  // Lighting: soft sky fill plus one shadow-casting key light from the front-left.
  scene.add(new THREE.HemisphereLight(palette.surface, palette.body, 1.4));
  const key = new THREE.DirectionalLight(new THREE.Color(1, 1, 1), 1.7);
  key.position.set(-14, 26, 20);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.camera.left = -32;
  key.shadow.camera.right = 36;
  key.shadow.camera.top = 22;
  key.shadow.camera.bottom = -22;
  key.shadow.bias = -0.0004;
  key.shadow.radius = 4;
  scene.add(key);

  const edgeMat = track(new THREE.LineBasicMaterial({ color: palette.edge }));
  const accentMat = (opts: THREE.MeshStandardMaterialParameters = {}) =>
    track(new THREE.MeshStandardMaterial({ color: palette.accent, roughness: 0.5, ...opts }));
  const solid = (color: THREE.Color, opts: THREE.MeshStandardMaterialParameters = {}) => {
    return track(new THREE.MeshStandardMaterial({ color, roughness: 0.82, metalness: 0, ...opts }));
  };

  const box = (w: number, h: number, d: number, material: THREE.Material, outline = true) => {
    const geo = track(new THREE.BoxGeometry(w, h, d));
    const mesh = new THREE.Mesh(geo, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    if (outline) {
      const edges = track(new THREE.EdgesGeometry(geo));
      mesh.add(new THREE.LineSegments(edges, edgeMat));
    }
    return mesh;
  };
  const cyl = (rTop: number, rBot: number, h: number, material: THREE.Material, seg = 40) => {
    const geo = track(new THREE.CylinderGeometry(rTop, rBot, h, seg));
    const mesh = new THREE.Mesh(geo, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  };
  const place = <T extends THREE.Object3D>(o: T, x: number, y: number, z: number) => {
    o.position.set(x, y, z);
    return o;
  };

  const surfaceMat = solid(palette.surface);
  const bodyMat = solid(palette.body);
  const body2Mat = solid(palette.body2);
  const groundMat = solid(palette.body);

  // Each station is a group tagged with the step it belongs to, so a click focuses that step.
  const station = (step: number) => {
    const g = new THREE.Group();
    g.userData.step = step;
    scene.add(g);
    return g;
  };
  const glows: { mat: THREE.MeshStandardMaterial; steps: readonly number[]; value: number }[] = [];
  const glowMat = (color: THREE.Color, steps: readonly number[]) => {
    const mat = solid(color, { emissive: palette.accent, emissiveIntensity: 0 });
    glows.push({ mat, steps, value: 0 });
    return mat;
  };

  // Ground
  scene.add(place(box(52, 0.5, 20, groundMat, false), 4, -0.25, 1.5));

  // ---- Station A: files -> belt -> press -------------------------------------------------
  const files = station(0);
  files.add(place(box(10, 0.4, 3, body2Mat), -12.5, 0.2, 0));
  for (const z of [-1.7, 1.7]) files.add(place(box(10, 0.55, 0.22, bodyMat), -12.5, 0.27, z));
  const pressHeadMat = glowMat(palette.surface, [0]);
  const pillarMat = solid(palette.body);
  for (const x of [-14.2, -10.8]) {
    for (const z of [-2.1, 2.1]) files.add(place(cyl(0.22, 0.22, 3.4, pillarMat, 24), x, 1.7, z));
  }
  files.add(place(box(4.6, 0.9, 5, bodyMat), -12.5, 3.75, 0));
  const piston = cyl(0.28, 0.28, 1, pillarMat, 24);
  files.add(piston);
  const pressHead = box(2.8, 0.5, 2.6, pressHeadMat);
  files.add(pressHead);

  const SLABS = 7;
  const BELT_FROM = -16.8;
  const BELT_TO = -8.2;
  const slabs = Array.from({ length: SLABS }, (_, i) => {
    const mat = solid(palette.body, { roughness: 0.7 });
    const mesh = box(1.6, 0.14, 1.1, mat);
    files.add(mesh);
    return { mesh, mat, seed: i };
  });

  // ---- Station B: Postgres cabinet -------------------------------------------------------
  const pg = station(1);
  const BENCH_TOP = 0.5;
  pg.add(place(box(11, 0.5, 7.4, bodyMat), 0, 0.25, 0));
  pg.add(place(box(7, 6.5, 4.4, surfaceMat), 0, BENCH_TOP + 3.25, 0));
  const container = new THREE.LineSegments(
    track(new THREE.EdgesGeometry(track(new THREE.BoxGeometry(8.2, 7.6, 5.6)))),
    track(new THREE.LineDashedMaterial({ color: palette.accent, dashSize: 0.35, gapSize: 0.25 })),
  );
  container.computeLineDistances();
  container.position.set(0, BENCH_TOP + 3.8, 0);
  pg.add(container);

  const BAY_Y = [BENCH_TOP + 5.3, BENCH_TOP + 3.25, BENCH_TOP + 1.2];
  const bayGroups = [1, 2, 3].map((step) => {
    const g = new THREE.Group();
    g.userData.step = step;
    pg.add(g);
    return g;
  });
  const bayMats = [1, 2, 3].map((s) => glowMat(palette.body2, [s]));
  bayGroups.forEach((g, i) => g.add(place(box(6, 1.5, 0.14, bayMats[i]!), 0, BAY_Y[i]!, 2.27)));

  // Tables bay: a row of thin plates
  const plateMat = solid(palette.surface);
  for (let i = 0; i < 8; i++) {
    bayGroups[0]!.add(place(box(0.55, 1.05, 0.08, plateMat), -2.45 + i * 0.7, BAY_Y[0]!, 2.4));
  }
  // Documents bay: book spines of uneven height
  for (let i = 0; i < 16; i++) {
    const h = 0.8 + seeded(i, 1) * 0.45;
    const spine = box(0.22, h, 0.5, i % 3 === 0 ? plateMat : bodyMat);
    bayGroups[1]!.add(place(spine, -2.55 + i * 0.34, BAY_Y[1]! - (1.25 - h) / 2 + 0.05, 2.5));
  }
  // Vectors bay: a cloud of dots, instanced
  const DOTS = 110;
  const dotGeo = track(new THREE.SphereGeometry(0.075, 12, 8));
  const dotMat = accentMat({ emissive: palette.accent, emissiveIntensity: 0.25 });
  const dots = new THREE.InstancedMesh(dotGeo, dotMat, DOTS);
  const dotBase: THREE.Vector3[] = [];
  for (let i = 0; i < DOTS; i++) {
    // Three loose clusters read as "nearby dots mean similar meaning".
    const c = i % 3;
    const cx = -1.9 + c * 1.9;
    dotBase.push(
      new THREE.Vector3(
        cx + (seeded(i, 2) - 0.5) * 1.5,
        BAY_Y[2]! + (seeded(i, 3) - 0.5) * 1.05,
        2.4 + seeded(i, 4) * 0.25,
      ),
    );
  }
  bayGroups[2]!.add(dots);

  // Links between the dots stay hidden until a dot is hovered or clicked. Then that dot is joined to its
  // nearest neighbours (and one dot from another group), so similar chunks read as a group.
  const NEIGHBOURS = 5;
  const nearestOf = dotBase.map((p, i) => {
    const ranked = dotBase
      .map((q, j) => ({ j, d: i === j ? Infinity : p.distanceToSquared(q) }))
      .sort((x, y) => x.d - y.d);
    const picks = ranked.slice(0, NEIGHBOURS).map(({ j }) => j);
    const across = ranked.find(({ j }) => j % 3 !== i % 3);
    if (across) picks.push(across.j);
    return picks;
  });
  // Click a dot to show every link at once: each dot to its 3 nearest, plus a few bridges between groups.
  const allPairs: [number, number][] = [];
  const paired = new Set<number>();
  nearestOf.forEach((list, i) => {
    const wanted = list.slice(0, 3);
    if (i % 11 === 0) wanted.push(list[list.length - 1]!);
    for (const j of wanted) {
      const key = Math.min(i, j) * DOTS + Math.max(i, j);
      if (paired.has(key)) continue;
      paired.add(key);
      allPairs.push([i, j]);
    }
  });
  const MAX_LINKS = allPairs.length + NEIGHBOURS + 1;
  const dotNow = new Float32Array(DOTS * 3);
  const linkGeo = track(new THREE.BufferGeometry());
  linkGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(MAX_LINKS * 6), 3));
  const linkMat = track(
    new THREE.LineBasicMaterial({ color: palette.ink, transparent: true, opacity: 0 }),
  );
  const links = new THREE.LineSegments(linkGeo, linkMat);
  links.frustumCulled = false;
  bayGroups[2]!.add(links);
  bayGroups[2]!.userData.bay = true;
  const dotScale = new Float32Array(DOTS).fill(1);
  let hoverDot = -1;
  let allLinks = false;
  let shownDots: number[] = [];
  let linkAmt = 0;

  // S3 bucket and Bedrock block feed the knowledge-base bays.
  const s3 = station(2);
  s3.add(place(cyl(1.15, 1, 2.2, glowMat(palette.surface, [2]), 40), -5.6, 1.1, 3.8));
  s3.add(place(cyl(1.2, 1.2, 0.18, bodyMat, 40), -5.6, 2.25, 3.8));
  const bedrock = station(3);
  const bedrockMat = track(
    new THREE.MeshStandardMaterial({
      color: palette.surface,
      roughness: 0.4,
      transparent: true,
      opacity: 0.45,
    }),
  );
  const bedrockCube = box(2.2, 2.2, 2.2, bedrockMat);
  bedrock.add(place(bedrockCube, 5.6, 1.1, 3.8));
  const bedrockCore = new THREE.Mesh(
    track(new THREE.IcosahedronGeometry(0.58, 1)),
    accentMat({ emissive: palette.accent, emissiveIntensity: 0.3 }),
  );
  bedrockCore.castShadow = true;
  bedrock.add(place(bedrockCore, 5.6, 1.1, 3.8));

  // ---- Station C: Ask Betty -------------------------------------------------------------
  const stage = station(4);
  stage.add(place(box(13, 0.3, 12, bodyMat), 15, 0.15, 1));
  const agent = station(5);
  agent.add(place(cyl(1.2, 1.4, 0.7, bodyMat), 13, 0.65, -2));
  const agentCoreMat = glowMat(palette.accent, [5]);
  const agentCore = new THREE.Mesh(track(new THREE.IcosahedronGeometry(0.85, 1)), agentCoreMat);
  agentCore.castShadow = true;
  agent.add(place(agentCore, 13, 3.1, -2));
  const agentRing = new THREE.Mesh(
    track(new THREE.TorusGeometry(1.7, 0.1, 16, 64)),
    solid(palette.ink),
  );
  agentRing.castShadow = true;
  agent.add(place(agentRing, 13, 3.1, -2));

  const web = station(5);
  const webMat = glowMat(palette.surface, [5]);
  web.add(
    place(new THREE.Mesh(track(new THREE.SphereGeometry(1.15, 32, 20)), webMat), 17.5, 1.7, -5),
  );
  const webLines = new THREE.LineSegments(
    track(new THREE.WireframeGeometry(track(new THREE.SphereGeometry(1.17, 12, 9)))),
    edgeMat,
  );
  web.add(place(webLines, 17.5, 1.7, -5));

  const chat = station(6);
  const screen = new THREE.Group();
  screen.position.set(17.5, 0, 3);
  screen.rotation.y = -0.38;
  chat.add(screen);
  screen.add(place(box(0.4, 1.7, 0.4, bodyMat), 0, 0.85, 0));
  const screenFrameMat = glowMat(palette.surface, [6]);
  screen.add(place(box(5.6, 3.5, 0.24, screenFrameMat), 0, 3.35, 0));
  screen.add(place(box(5.2, 3.1, 0.06, body2Mat, false), 0, 3.35, 0.13));
  const userBubble = place(box(2.3, 0.55, 0.08, accentMat(), false), 1.35, 4.35, 0.2);
  screen.add(userBubble);
  const answer = new THREE.Group();
  answer.position.set(-0.55, 3.05, 0.2);
  screen.add(answer);
  answer.add(place(box(3.4, 1.7, 0.08, surfaceMat, false), 0, 0, 0));
  for (let i = 0; i < 3; i++)
    answer.add(
      place(
        box(1.4 - i * 0.2, 0.1, 0.05, solid(palette.ink), false),
        -0.85 + -i * 0.1,
        0.55 - i * 0.2,
        0.07,
      ),
    );
  for (let i = 0; i < 4; i++) {
    const h = 0.25 + seeded(i, 5) * 0.4;
    answer.add(place(box(0.2, h, 0.05, accentMat(), false), 0.55 + i * 0.3, -0.5 + h / 2, 0.07));
  }
  for (let i = 0; i < 3; i++)
    answer.add(
      place(box(0.35, 0.12, 0.05, solid(palette.accentSoft), false), -1.3 + i * 0.5, -0.68, 0.07),
    );

  const personMat = glowMat(palette.body, [4, 6]);
  const person = station(4);
  person.add(place(cyl(0.3, 0.55, 1.6, personMat, 32), 19.5, 1.1, 7.5));
  person.add(
    place(
      new THREE.Mesh(track(new THREE.SphereGeometry(0.42, 24, 16)), personMat),
      19.5,
      2.25,
      7.5,
    ),
  );
  person.children.forEach((m) => {
    if (m instanceof THREE.Mesh) m.castShadow = true;
  });

  // ---- Data flows: pulses travelling between the parts ---------------------------------
  const flows: Flow[] = [
    {
      curve: curve([-7.8, 0.9, 0], [-5.8, 2.6, 0.2], [-3.6, 5.8, 0.4]),
      steps: [0, 1],
      count: 9,
      speed: 0.12,
    },
    {
      curve: curve([-5.6, 2.9, 3.8], [-3.8, 4.1, 3.6], [-1.6, 3.75, 2.7]),
      steps: [2],
      count: 6,
      speed: 0.16,
    },
    {
      curve: curve([5.6, 2.5, 3.8], [3.9, 2.7, 3.6], [1.6, 1.7, 2.7]),
      steps: [3],
      count: 6,
      speed: 0.16,
    },
    {
      curve: curve([19.5, 3.0, 7.5], [18.8, 4.2, 5.6], [17.8, 4.4, 3.4]),
      steps: [4],
      count: 5,
      speed: 0.2,
    },
    {
      curve: curve([13, 3.1, -2], [8.5, 4.4, -1.2], [3.7, 3.75, 0]),
      steps: [5],
      count: 8,
      speed: 0.15,
    },
    {
      curve: curve([13, 3.1, -2], [15.5, 3.9, -3.8], [17.5, 2.9, -4.6]),
      steps: [5],
      count: 5,
      speed: 0.18,
    },
    {
      curve: curve([13, 3.1, -2], [15.5, 5, 0.5], [17.4, 4.2, 2.8]),
      steps: [6],
      count: 7,
      speed: 0.17,
    },
  ];
  const pulseGeo = track(new THREE.SphereGeometry(0.11, 16, 12));
  const pulseMat = accentMat({ emissive: palette.accent, emissiveIntensity: 0.7 });
  const pulses = flows.map((f) =>
    Array.from({ length: f.count }, () => {
      const m = new THREE.Mesh(pulseGeo, pulseMat);
      m.visible = false;
      scene.add(m);
      return m;
    }),
  );
  const guideMat = track(
    new THREE.LineBasicMaterial({ color: palette.accent, transparent: true, opacity: 0.22 }),
  );
  const guides = flows.map((f) => {
    const line = new THREE.Line(
      track(new THREE.BufferGeometry().setFromPoints(f.curve.getPoints(48))),
      guideMat,
    );
    scene.add(line);
    return line;
  });

  // ---- Labels (DOM, projected each frame) -----------------------------------------------
  const labelEls = LABELS.map((def) => {
    const el = document.createElement("span");
    el.className = labelClasses.label;
    el.textContent = labelText(def.key);
    labelLayer.append(el);
    return { el, def, anchor: v3(def.at) };
  });

  // ---- Camera tween, picking, resize ------------------------------------------------------
  let step = options.initialStep;
  let showAll = false;
  let tween: {
    start: number;
    from: { p: THREE.Vector3; t: THREE.Vector3 };
    to: { p: THREE.Vector3; t: THREE.Vector3 };
  } | null = null;
  const applyPose = (pose: TourStep["pose"], immediate: boolean) => {
    const to = { p: v3(pose.position), t: v3(pose.target) };
    if (immediate || reducedMotion) {
      camera.position.copy(to.p);
      controls.target.copy(to.t);
      tween = null;
      return;
    }
    tween = {
      start: performance.now(),
      from: { p: camera.position.clone(), t: controls.target.clone() },
      to,
    };
  };
  const TWEEN_MS = 1400;
  controls.addEventListener("start", () => {
    tween = null;
    onUserMove();
  });

  const resize = () => {
    const w = host.clientWidth;
    const h = host.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  const observer = new ResizeObserver(resize);
  observer.observe(host);
  resize();

  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const probe = (event: PointerEvent) => {
    const rect = renderer.domElement.getBoundingClientRect();
    const px = event.clientX - rect.left;
    const py = event.clientY - rect.top;
    pointer.set((px / rect.width) * 2 - 1, -(py / rect.height) * 2 + 1);
    raycaster.setFromCamera(pointer, camera);
    const hit = raycaster
      .intersectObjects(scene.children, true)
      .find((h) => h.object instanceof THREE.Mesh);
    let node: THREE.Object3D | null = hit?.object ?? null;
    while (node && node.userData.step === undefined) node = node.parent;
    // A dot counts only when the vectors bay is what the pointer is over; the nearest dot on screen wins.
    let dot = -1;
    if (node?.userData.bay === true) {
      let best = 18;
      for (let i = 0; i < DOTS; i++) {
        tmp.set(dotNow[i * 3]!, dotNow[i * 3 + 1]!, dotNow[i * 3 + 2]!).project(camera);
        const d = Math.hypot(
          (tmp.x * 0.5 + 0.5) * rect.width - px,
          (-tmp.y * 0.5 + 0.5) * rect.height - py,
        );
        if (d < best) {
          best = d;
          dot = i;
        }
      }
    }
    return { step: node ? (node.userData.step as number) : null, dot };
  };
  let downAt: { x: number; y: number } | null = null;
  const onDown = (e: PointerEvent) => {
    downAt = { x: e.clientX, y: e.clientY };
  };
  const onUp = (e: PointerEvent) => {
    if (!downAt || Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > 5) return;
    const hit = probe(e);
    allLinks = hit.dot >= 0 ? !allLinks : false;
    if (hit.step !== null) onPick(hit.step);
  };
  const onMove = (e: PointerEvent) => {
    const hit = probe(e);
    hoverDot = hit.dot;
    renderer.domElement.style.cursor = hit.step === null ? "grab" : "pointer";
  };
  const onLeave = () => {
    hoverDot = -1;
  };
  renderer.domElement.addEventListener("pointerdown", onDown);
  renderer.domElement.addEventListener("pointerup", onUp);
  renderer.domElement.addEventListener("pointermove", onMove);
  renderer.domElement.addEventListener("pointerleave", onLeave);

  // ---- Frame loop ---------------------------------------------------------------------------
  let last = performance.now();
  const tmp = new THREE.Vector3();
  const dummy = new THREE.Object3D();
  const BELT_LEN = BELT_TO - BELT_FROM;
  const PRESS_X = -12.5;
  let raf = 0;
  let frozenTime = 0;

  const frame = () => {
    raf = requestAnimationFrame(frame);
    const now = performance.now();
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    frozenTime += reducedMotion ? 0 : dt;
    const t = frozenTime;

    if (tween) {
      const u = smooth((performance.now() - tween.start) / TWEEN_MS);
      camera.position.lerpVectors(tween.from.p, tween.to.p, u);
      controls.target.lerpVectors(tween.from.t, tween.to.t, u);
      if (u >= 1) tween = null;
    }
    controls.update();

    // Belt: slabs enter ragged and leave pressed to one shape.
    let nearest = 9;
    slabs.forEach(({ mesh, mat, seed }, i) => {
      const s = (t * 0.045 + i / SLABS) % 1;
      const x = BELT_FROM + s * BELT_LEN;
      const k = smooth((x - (PRESS_X - 1.4)) / 2.8);
      const rawW = 0.72 + seeded(seed, 6) * 0.6;
      const rawD = 0.7 + seeded(seed, 7) * 0.6;
      mesh.position.set(x, 0.47, (1 - k) * (seeded(seed, 8) - 0.5) * 0.7);
      mesh.scale.set(rawW + (1 - rawW) * k, 1, rawD + (1 - rawD) * k);
      mesh.rotation.y = (1 - k) * (seeded(seed, 9) - 0.5) * 0.9;
      mat.color.copy(palette.body).lerp(palette.accentSoft, k);
      nearest = Math.min(nearest, Math.abs(x - PRESS_X));
    });
    const dip = 1 - smooth(nearest / 1.8);
    const headY = 2.45 - dip * 1.35;
    pressHead.position.set(PRESS_X, headY, 0);
    const topY = 3.3;
    piston.position.set(PRESS_X, (topY + headY + 0.25) / 2, 0);
    piston.scale.y = topY - (headY + 0.25);

    // Vector dots drift slightly, as if re-ranked. The hovered or clicked dot, and the dots it links to, swell.
    const focus = hoverDot >= 0 ? [hoverDot] : [];
    if (focus.length) shownDots = focus;
    linkAmt += ((focus.length || allLinks ? 1 : 0) - linkAmt) * 0.15;
    if (linkAmt < 0.01 && !focus.length && !allLinks) shownDots = [];
    const linkAttr = linkGeo.getAttribute("position") as THREE.BufferAttribute;
    const out = linkAttr.array as Float32Array;
    const neighbourSet = new Set<number>();
    let drawn = 0;
    if (allLinks) {
      for (const [a, b] of allPairs) {
        for (let k = 0; k < 3; k++) {
          out[drawn * 6 + k] = dotNow[a * 3 + k]!;
          out[drawn * 6 + 3 + k] = dotNow[b * 3 + k]!;
        }
        drawn += 1;
      }
    }
    for (const d of shownDots) {
      for (const n of nearestOf[d]!) {
        neighbourSet.add(n);
        for (let k = 0; k < 3; k++) {
          out[drawn * 6 + k] = dotNow[d * 3 + k]!;
          out[drawn * 6 + 3 + k] = dotNow[n * 3 + k]!;
        }
        drawn += 1;
      }
    }
    linkGeo.setDrawRange(0, drawn * 2);
    linkAttr.needsUpdate = true;
    linkMat.opacity = (allLinks && !focus.length ? 0.65 : 1) * linkAmt;
    for (let i = 0; i < DOTS; i++) {
      const b = dotBase[i];
      const target = shownDots.includes(i) ? 2.2 : neighbourSet.has(i) ? 1.7 : 1;
      dotScale[i]! += (target - dotScale[i]!) * 0.2;
      dummy.position.set(
        b!.x + Math.sin(t * 0.8 + i) * 0.03,
        b!.y + Math.cos(t * 0.7 + i * 1.3) * 0.03,
        b!.z,
      );
      dummy.scale.setScalar(dotScale[i]!);
      dummy.updateMatrix();
      dots.setMatrixAt(i, dummy.matrix);
      dummy.position.toArray(dotNow, i * 3);
    }
    dots.instanceMatrix.needsUpdate = true;

    agentCore.rotation.y = t * 0.9;
    agentCore.rotation.x = t * 0.5;
    agentRing.rotation.set(Math.PI / 2 + Math.sin(t * 0.6) * 0.25, t * 0.7, 0);
    bedrockCore.rotation.y = -t * 0.8;
    webLines.rotation.y = t * 0.2;

    // Chat contents appear as the story reaches them.
    const askIn = step >= 4 ? 1 : 0;
    userBubble.visible = askIn === 1;
    const ansTarget = step >= 6 ? 1 : 0;
    answer.scale.setScalar(THREE.MathUtils.lerp(answer.scale.x, ansTarget || 0.001, 0.1));
    answer.visible = answer.scale.x > 0.02;

    // Active parts glow; pulses only run for the current step.
    for (const g of glows) {
      const target = g.steps.includes(step) ? 1 : 0;
      g.value += (target - g.value) * 0.12;
      g.mat.emissiveIntensity = 0.5 * g.value;
    }
    flows.forEach((f, i) => {
      const on = f.steps.includes(step);
      guides[i]!.visible = on;
      pulses[i]!.forEach((m, n) => {
        m.visible = on;
        if (!on) return;
        const u = (t * f.speed + n / f.count) % 1;
        f.curve.getPointAt(u, tmp);
        m.position.copy(tmp);
        m.scale.setScalar(0.6 + Math.sin(u * Math.PI) * 0.7);
      });
    });

    renderer.render(scene, camera);

    // Project labels.
    const w = host.clientWidth;
    const h = host.clientHeight;
    for (const { el, def, anchor } of labelEls) {
      tmp.copy(anchor).project(camera);
      const visible = tmp.z < 1 && Math.abs(tmp.x) < 1.1 && Math.abs(tmp.y) < 1.1;
      el.style.display =
        visible && (showAll ? def.overview === true : def.steps.includes(step)) ? "" : "none";
      el.classList.toggle(labelClasses.labelActive, def.steps.includes(step));
      el.style.transform = `translate(${(tmp.x * 0.5 + 0.5) * w}px, ${(-tmp.y * 0.5 + 0.5) * h}px) translate(-50%, -100%)`;
    }
  };

  applyPose(TOUR_STEPS[step]!.pose, true);
  frame();

  return {
    goTo(next, immediate = false) {
      step = Math.min(TOUR_STEPS.length - 1, Math.max(0, next));
      showAll = false;
      applyPose(TOUR_STEPS[step]!.pose, immediate);
    },
    resetView() {
      showAll = true;
      applyPose(OVERVIEW_POSE, false);
    },
    dispose() {
      cancelAnimationFrame(raf);
      observer.disconnect();
      renderer.domElement.removeEventListener("pointerdown", onDown);
      renderer.domElement.removeEventListener("pointerup", onUp);
      renderer.domElement.removeEventListener("pointermove", onMove);
      renderer.domElement.removeEventListener("pointerleave", onLeave);
      controls.dispose();
      for (const { el } of labelEls) el.remove();
      for (const d of disposables) d.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
    },
  };
}
