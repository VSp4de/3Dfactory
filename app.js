const CONFIG = {
  field: {
    width: 280,
    depth: 260
  },
  patrolHeight: 20,
  noFlyOffset: 5,
  patrolOffset: 8,
  droneSpeed: 26
};

// 厂房布局数据：长度沿 X 轴，宽度沿 Z 轴，高度沿 Y 轴，坐标为厂房中心点。
const BUILDINGS = [
  { name: "A", length: 52, width: 42, height: 50, center: { x: -78, z: -58 }, color: "#4d86ff" },
  { name: "B", length: 62, width: 20, height: 50, center: { x: 0, z: -72 }, color: "#3db7ff" },
  { name: "C", length: 30, width: 118, height: 30, center: { x: 90, z: -12 }, color: "#4cb8a5" },
  { name: "D", length: 50, width: 42, height: 40, center: { x: -78, z: 14 }, color: "#7f88ff" },
  { name: "E", length: 60, width: 78, height: 60, center: { x: 0, z: 8 }, color: "#5c7cfa" },
  { name: "F", length: 196, width: 40, height: 25, center: { x: 0, z: 82 }, color: "#4d9de0" }
];

// 每个厂房 2 个人员禁止进入区域，面积不同，采用一组固定随机化布局方便后续修改。
const PERSONNEL_ZONES = [
  { id: "A-1", building: "A", center: { x: -118, z: -96 }, length: 18, width: 12 },
  { id: "A-2", building: "A", center: { x: -36, z: -46 }, length: 12, width: 20 },
  { id: "B-1", building: "B", center: { x: 0, z: -104 }, length: 24, width: 10 },
  { id: "B-2", building: "B", center: { x: 44, z: -44 }, length: 14, width: 18 },
  { id: "C-1", building: "C", center: { x: 51, z: -18 }, length: 14, width: 24 },
  { id: "C-2", building: "C", center: { x: 115, z: -96 }, length: 12, width: 16 },
  { id: "D-1", building: "D", center: { x: -120, z: 44 }, length: 12, width: 16 },
  { id: "D-2", building: "D", center: { x: -36, z: -8 }, length: 14, width: 18 },
  { id: "E-1", building: "E", center: { x: -54, z: 12 }, length: 16, width: 22 },
  { id: "E-2", building: "E", center: { x: -44, z: -50 }, length: 18, width: 12 },
  { id: "F-1", building: "F", center: { x: -84, z: 118 }, length: 24, width: 12 },
  { id: "F-2", building: "F", center: { x: 82, z: 116 }, length: 16, width: 10 }
];

let scene;
let camera;
let renderer;
let controls;
let clock;
let drone;
let rotorMeshes = [];
let pathState;

init();

function init() {
  clock = new THREE.Clock();

  scene = new THREE.Scene();
  scene.background = new THREE.Color("#08111d");
  scene.fog = new THREE.Fog("#08111d", 220, 460);

  camera = new THREE.PerspectiveCamera(52, window.innerWidth / window.innerHeight, 0.1, 1600);
  camera.position.set(220, 165, 230);

  renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  if ("outputColorSpace" in renderer) {
    renderer.outputColorSpace = THREE.SRGBColorSpace;
  }
  document.getElementById("scene-container").appendChild(renderer.domElement);

  controls = new THREE.OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.target.set(0, 28, 8);
  controls.maxPolarAngle = Math.PI / 2.05;
  controls.minDistance = 90;
  controls.maxDistance = 500;

  addLights();
  addGround();

  const buildingMap = new Map();
  BUILDINGS.forEach((building) => {
    buildingMap.set(building.name, building);
    addBuilding(building);
    addNoFlyZone(building);
  });

  PERSONNEL_ZONES.forEach(addPersonnelZone);

  const patrolData = createPatrolPath(buildingMap);
  addPatrolRoute(patrolData.points);
  addStartMarker(patrolData.startPoint);
  createDrone(patrolData.startPoint);
  pathState = buildPathState(patrolData.points);

  fillLayoutTable();
  fillStats(patrolData.startPoint, patrolData.totalLength);

  window.addEventListener("resize", onResize);
  animate();
}

function addLights() {
  const hemi = new THREE.HemisphereLight("#bde6ff", "#102032", 1.08);
  scene.add(hemi);

  const dir = new THREE.DirectionalLight("#ffffff", 1.15);
  dir.position.set(150, 220, 90);
  dir.castShadow = true;
  dir.shadow.mapSize.set(2048, 2048);
  dir.shadow.camera.left = -220;
  dir.shadow.camera.right = 220;
  dir.shadow.camera.top = 220;
  dir.shadow.camera.bottom = -220;
  scene.add(dir);
}

function addGround() {
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(CONFIG.field.width, CONFIG.field.depth),
    new THREE.MeshStandardMaterial({
      color: "#16334c",
      roughness: 0.95,
      metalness: 0.02
    })
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  const grid = new THREE.GridHelper(CONFIG.field.width, 28, "#2d5f8c", "#21425f");
  grid.position.y = 0.05;
  scene.add(grid);

  const boundary = [
    new THREE.Vector3(-CONFIG.field.width / 2, 0.16, -CONFIG.field.depth / 2),
    new THREE.Vector3(CONFIG.field.width / 2, 0.16, -CONFIG.field.depth / 2),
    new THREE.Vector3(CONFIG.field.width / 2, 0.16, CONFIG.field.depth / 2),
    new THREE.Vector3(-CONFIG.field.width / 2, 0.16, CONFIG.field.depth / 2)
  ];
  const boundaryLoop = new THREE.LineLoop(
    new THREE.BufferGeometry().setFromPoints(boundary),
    new THREE.LineBasicMaterial({ color: "#85c5ff", transparent: true, opacity: 0.42 })
  );
  scene.add(boundaryLoop);
}

function addBuilding(building) {
  const geometry = new THREE.BoxGeometry(building.length, building.height, building.width);
  const material = new THREE.MeshStandardMaterial({
    color: building.color,
    roughness: 0.4,
    metalness: 0.16
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(building.center.x, building.height / 2, building.center.z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  scene.add(mesh);

  const edge = new THREE.LineSegments(
    new THREE.EdgesGeometry(geometry),
    new THREE.LineBasicMaterial({ color: "#e8f1ff", transparent: true, opacity: 0.42 })
  );
  edge.position.copy(mesh.position);
  scene.add(edge);

  const roofPlate = new THREE.Mesh(
    new THREE.PlaneGeometry(building.length * 0.85, building.width * 0.85),
    new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.08, side: THREE.DoubleSide })
  );
  roofPlate.rotation.x = -Math.PI / 2;
  roofPlate.position.set(building.center.x, building.height + 0.05, building.center.z);
  scene.add(roofPlate);

  const label = createLabelSprite(`厂房 ${building.name}\n${building.height}m`, {
    width: 420,
    height: 150,
    background: "rgba(8, 17, 29, 0.82)",
    color: "#f5fbff"
  });
  label.position.set(building.center.x, building.height + 12, building.center.z);
  label.scale.set(26, 9.5, 1);
  scene.add(label);
}

function addNoFlyZone(building) {
  const outerLength = building.length + CONFIG.noFlyOffset * 2;
  const outerWidth = building.width + CONFIG.noFlyOffset * 2;
  const ringShape = createRectRingShape(outerLength, outerWidth, building.length, building.width);
  const ring = new THREE.Mesh(
    new THREE.ShapeGeometry(ringShape),
    new THREE.MeshBasicMaterial({
      color: "#ff5f61",
      transparent: true,
      opacity: 0.38,
      side: THREE.DoubleSide
    })
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.set(building.center.x, 0.18, building.center.z);
  scene.add(ring);

  const outerLoop = rectLoopLine(outerLength, outerWidth, "#ff8b8d", 0.65);
  outerLoop.position.set(building.center.x, 0.26, building.center.z);
  scene.add(outerLoop);
}

function addPersonnelZone(zone) {
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(zone.length, 1.2, zone.width),
    new THREE.MeshStandardMaterial({
      color: "#f4a340",
      transparent: true,
      opacity: 0.78,
      roughness: 0.9,
      metalness: 0.02
    })
  );
  mesh.position.set(zone.center.x, 0.6, zone.center.z);
  mesh.receiveShadow = true;
  scene.add(mesh);

  const outline = rectLoopLine(zone.length, zone.width, "#ffd28a", 0.86);
  outline.position.set(zone.center.x, 1.24, zone.center.z);
  scene.add(outline);
}

function createPatrolPath(buildingMap) {
  const pathY = CONFIG.patrolHeight;
  const aCorners = getRectCorners(buildingMap.get("A"), CONFIG.patrolOffset, pathY);
  const bCorners = getRectCorners(buildingMap.get("B"), CONFIG.patrolOffset, pathY);
  const cCorners = getRectCorners(buildingMap.get("C"), CONFIG.patrolOffset, pathY);
  const dCorners = getRectCorners(buildingMap.get("D"), CONFIG.patrolOffset, pathY);
  const eCorners = getRectCorners(buildingMap.get("E"), CONFIG.patrolOffset, pathY);
  const fCorners = getRectCorners(buildingMap.get("F"), CONFIG.patrolOffset, pathY);

  // 起点设置为 A 厂房左上角（顶视图左上角，即 A 的西北角），巡逻后返回该点。
  const startPoint = new THREE.Vector3(
    buildingMap.get("A").center.x - buildingMap.get("A").length / 2,
    pathY,
    buildingMap.get("A").center.z - buildingMap.get("A").width / 2
  );

  const points = [];
  pushPoint(points, startPoint);

  // A -> B -> C -> E -> F -> D -> 返回 A
  [
    aCorners.NW, aCorners.NE, aCorners.SE, aCorners.SW, aCorners.NW,
    bCorners.NW, bCorners.NE, bCorners.SE, bCorners.SW, bCorners.NW,
    cCorners.NW, cCorners.NE, cCorners.SE, cCorners.SW, cCorners.NW, cCorners.SW,
    eCorners.NE, eCorners.NW, eCorners.SW, eCorners.SE, eCorners.NE, eCorners.SE,
    fCorners.NE, fCorners.SE, fCorners.SW, fCorners.NW, fCorners.NE, fCorners.NW,
    dCorners.SW, dCorners.NW, dCorners.NE, dCorners.SE, dCorners.SW, dCorners.NW,
    aCorners.SW, aCorners.NW, startPoint
  ].forEach((point) => pushPoint(points, point));

  return {
    startPoint,
    points,
    totalLength: computeTotalLength(points)
  };
}

function addPatrolRoute(points) {
  const curvePath = new THREE.CurvePath();
  for (let i = 0; i < points.length - 1; i += 1) {
    curvePath.add(new THREE.LineCurve3(points[i], points[i + 1]));
  }

  const tube = new THREE.Mesh(
    new THREE.TubeGeometry(curvePath, Math.max(points.length * 8, 280), 1.05, 14, false),
    new THREE.MeshStandardMaterial({
      color: "#6ce0ff",
      emissive: "#39c5ff",
      emissiveIntensity: 0.65,
      roughness: 0.22,
      metalness: 0.15
    })
  );
  scene.add(tube);

  const line = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints(points),
    new THREE.LineBasicMaterial({ color: "#cbf5ff", transparent: true, opacity: 0.92 })
  );
  scene.add(line);

  points.forEach((point, index) => {
    if (index === 0 || index === points.length - 1) {
      return;
    }
    const marker = new THREE.Mesh(
      new THREE.SphereGeometry(0.78, 10, 10),
      new THREE.MeshBasicMaterial({ color: "#c4f5ff", transparent: true, opacity: 0.72 })
    );
    marker.position.copy(point);
    scene.add(marker);
  });
}

function addStartMarker(startPoint) {
  const pole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.6, 0.6, CONFIG.patrolHeight, 16),
    new THREE.MeshStandardMaterial({ color: "#5ef38c", emissive: "#2fb85c", emissiveIntensity: 0.35 })
  );
  pole.position.set(startPoint.x, CONFIG.patrolHeight / 2, startPoint.z);
  scene.add(pole);

  const beacon = new THREE.Mesh(
    new THREE.SphereGeometry(2.6, 18, 18),
    new THREE.MeshStandardMaterial({ color: "#5ef38c", emissive: "#4df69b", emissiveIntensity: 0.85 })
  );
  beacon.position.copy(startPoint);
  scene.add(beacon);

  const halo = new THREE.Mesh(
    new THREE.TorusGeometry(4.5, 0.4, 10, 32),
    new THREE.MeshBasicMaterial({ color: "#b6ffd0", transparent: true, opacity: 0.9 })
  );
  halo.rotation.x = Math.PI / 2;
  halo.position.set(startPoint.x, 1.4, startPoint.z);
  scene.add(halo);

  const label = createLabelSprite("起点 / 终点", {
    width: 360,
    height: 118,
    background: "rgba(10, 44, 25, 0.84)",
    color: "#f3fff7"
  });
  label.position.set(startPoint.x, CONFIG.patrolHeight + 10, startPoint.z);
  label.scale.set(22, 7, 1);
  scene.add(label);
}

function createDrone(startPoint) {
  drone = new THREE.Group();
  rotorMeshes = [];

  const body = new THREE.Mesh(
    new THREE.SphereGeometry(3.1, 24, 24),
    new THREE.MeshStandardMaterial({ color: "#edf6ff", roughness: 0.32, metalness: 0.18 })
  );
  body.scale.set(1.2, 0.72, 1.5);
  drone.add(body);

  const cabin = new THREE.Mesh(
    new THREE.SphereGeometry(1.8, 20, 20),
    new THREE.MeshStandardMaterial({ color: "#7dd3fc", emissive: "#37a3ff", emissiveIntensity: 0.45 })
  );
  cabin.scale.set(1, 0.75, 1.15);
  cabin.position.set(0, 1.45, 0.5);
  drone.add(cabin);

  const armMaterial = new THREE.MeshStandardMaterial({ color: "#90a4bf", roughness: 0.52 });
  const arm1 = new THREE.Mesh(new THREE.BoxGeometry(12, 0.5, 0.5), armMaterial);
  const arm2 = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 12), armMaterial);
  drone.add(arm1);
  drone.add(arm2);

  [
    [6, 0, 6],
    [6, 0, -6],
    [-6, 0, 6],
    [-6, 0, -6]
  ].forEach(([x, y, z]) => {
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 1.8, 8), armMaterial);
    mast.position.set(x, y + 0.9, z);
    drone.add(mast);

    const rotor = new THREE.Mesh(
      new THREE.BoxGeometry(4.6, 0.16, 0.45),
      new THREE.MeshStandardMaterial({ color: "#0f1c2f", roughness: 0.2, metalness: 0.4 })
    );
    rotor.position.set(x, y + 1.85, z);
    rotorMeshes.push(rotor);
    drone.add(rotor);
  });

  const statusLight = new THREE.PointLight("#7cf6ff", 2.2, 32);
  statusLight.position.set(0, 1.5, 0);
  drone.add(statusLight);

  drone.position.copy(startPoint);
  scene.add(drone);
}

function buildPathState(points) {
  const segments = [];
  let total = 0;

  for (let i = 0; i < points.length - 1; i += 1) {
    const start = points[i];
    const end = points[i + 1];
    const length = start.distanceTo(end);
    segments.push({ start, end, length });
    total += length;
  }

  return { total, segments };
}

function samplePath(distance) {
  let remaining = distance;

  for (const segment of pathState.segments) {
    if (remaining <= segment.length || segment.length === 0) {
      const t = segment.length === 0 ? 0 : remaining / segment.length;
      const position = segment.start.clone().lerp(segment.end, t);
      const direction = segment.end.clone().sub(segment.start).normalize();
      return { position, direction };
    }
    remaining -= segment.length;
  }

  const lastSegment = pathState.segments[pathState.segments.length - 1];
  return {
    position: lastSegment.end.clone(),
    direction: new THREE.Vector3(1, 0, 0)
  };
}

function fillLayoutTable() {
  const tableBody = document.getElementById("layout-body");
  tableBody.innerHTML = BUILDINGS.map((building) => `
    <tr>
      <td>${building.name}</td>
      <td>${building.length}</td>
      <td>${building.width}</td>
      <td>${building.height}</td>
      <td>(${building.center.x}, ${building.center.z})</td>
    </tr>
  `).join("");
}

function fillStats(startPoint, totalLength) {
  document.getElementById("path-length").textContent = `${Math.round(totalLength)} 米`;
  document.getElementById("zone-count").textContent = `${PERSONNEL_ZONES.length} 个`;
  document.getElementById("start-point").textContent = `(${startPoint.x}, ${startPoint.z})`;
  document.getElementById("patrol-height").textContent = `${CONFIG.patrolHeight} 米`;
}

function animate() {
  requestAnimationFrame(animate);

  const delta = clock.getDelta();
  const elapsed = clock.elapsedTime;

  if (drone && pathState) {
    const distance = (elapsed * CONFIG.droneSpeed) % pathState.total;
    const sample = samplePath(distance);
    const bobOffset = Math.sin(elapsed * 3.2) * 0.35;

    drone.position.copy(sample.position);
    drone.position.y += bobOffset;
    drone.lookAt(sample.position.clone().add(sample.direction));

    rotorMeshes.forEach((mesh, index) => {
      mesh.rotation.y += delta * (index % 2 === 0 ? 26 : -26);
    });
  }

  controls.update();
  renderer.render(scene, camera);
}

function onResize() {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
}

function getRectCorners(building, offset, y) {
  const halfLength = building.length / 2 + offset;
  const halfWidth = building.width / 2 + offset;

  return {
    NW: new THREE.Vector3(building.center.x - halfLength, y, building.center.z - halfWidth),
    NE: new THREE.Vector3(building.center.x + halfLength, y, building.center.z - halfWidth),
    SE: new THREE.Vector3(building.center.x + halfLength, y, building.center.z + halfWidth),
    SW: new THREE.Vector3(building.center.x - halfLength, y, building.center.z + halfWidth)
  };
}

function createRectRingShape(outerLength, outerWidth, innerLength, innerWidth) {
  const shape = new THREE.Shape();
  shape.moveTo(-outerLength / 2, -outerWidth / 2);
  shape.lineTo(outerLength / 2, -outerWidth / 2);
  shape.lineTo(outerLength / 2, outerWidth / 2);
  shape.lineTo(-outerLength / 2, outerWidth / 2);
  shape.lineTo(-outerLength / 2, -outerWidth / 2);

  const hole = new THREE.Path();
  hole.moveTo(-innerLength / 2, -innerWidth / 2);
  hole.lineTo(-innerLength / 2, innerWidth / 2);
  hole.lineTo(innerLength / 2, innerWidth / 2);
  hole.lineTo(innerLength / 2, -innerWidth / 2);
  hole.lineTo(-innerLength / 2, -innerWidth / 2);
  shape.holes.push(hole);

  return shape;
}

function rectLoopLine(length, width, color, opacity) {
  const points = [
    new THREE.Vector3(-length / 2, 0, -width / 2),
    new THREE.Vector3(length / 2, 0, -width / 2),
    new THREE.Vector3(length / 2, 0, width / 2),
    new THREE.Vector3(-length / 2, 0, width / 2)
  ];
  return new THREE.LineLoop(
    new THREE.BufferGeometry().setFromPoints(points),
    new THREE.LineBasicMaterial({ color, transparent: true, opacity })
  );
}

function createLabelSprite(text, options) {
  const width = options.width || 320;
  const height = options.height || 120;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, width, height);
  drawRoundedRect(ctx, 8, 8, width - 16, height - 16, 22, options.background || "rgba(8,17,29,0.82)");

  ctx.fillStyle = options.color || "#ffffff";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = "600 42px 'Segoe UI', 'Microsoft YaHei', sans-serif";

  const lines = text.split("\n");
  const lineHeight = lines.length > 1 ? 36 : 42;
  const startY = height / 2 - ((lines.length - 1) * lineHeight) / 2;
  lines.forEach((line, index) => {
    ctx.fillText(line, width / 2, startY + index * lineHeight);
  });

  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;
  const material = new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false });
  return new THREE.Sprite(material);
}

function drawRoundedRect(ctx, x, y, width, height, radius, fillStyle) {
  ctx.fillStyle = fillStyle;
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + width - radius, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + radius);
  ctx.lineTo(x + width, y + height - radius);
  ctx.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
  ctx.lineTo(x + radius, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
  ctx.fill();
}

function computeTotalLength(points) {
  let total = 0;
  for (let i = 0; i < points.length - 1; i += 1) {
    total += points[i].distanceTo(points[i + 1]);
  }
  return total;
}

function pushPoint(list, point) {
  list.push(point.clone());
}
