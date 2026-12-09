(() => {
  'use strict';

  // World units are metres. The rendered road moves at the player's speed in m/s.
  const MIN_SPEED_KMH = 10;
  const MAX_SPEED_KMH = 80;
  const MAX_RIVAL_SPEED_KMH = 100;
  const INITIAL_SPEED_KMH = 40;
  const LANE_WIDTH_M = 3.6;
  const ROAD_SEGMENT_M = 90;
  const ROAD_LOOP_M = ROAD_SEGMENT_M * 4;
  const LANE_X = [-LANE_WIDTH_M / 2, LANE_WIDTH_M / 2];

  const mount = document.querySelector('#scene');
  const speedValue = document.querySelector('#speed');
  const speedBar = document.querySelector('#speed-bar');
  const laneIndicator = document.querySelector('#lane-indicator');
  const rivalSpeedValue = document.querySelector('#rival-speed');
  const rivalGapValue = document.querySelector('#rival-gap');
  const rivalStatusValue = document.querySelector('#rival-status');
  const viewLabel = document.querySelector('#view-label');
  const riskHud = document.querySelector('#risk-hud');
  const riskLevelValue = document.querySelector('#risk-level');
  const riskMessageValue = document.querySelector('#risk-message');
  const mirrorMount = document.querySelector('#mirror-view');
  const pauseButton = document.querySelector('#pause-toggle');
  const pauseBanner = document.querySelector('#pause-banner');
  const resultOverlay = document.querySelector('#result-overlay');
  const resultTitle = document.querySelector('#result-title');
  const resultDetail = document.querySelector('#result-detail');

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xb7d1c9);
  scene.fog = new THREE.Fog(0xb7d1c9, 100, 260);

  const camera = new THREE.PerspectiveCamera(69, 1, 0.1, 500);
  camera.position.set(LANE_X[0], 1.58, 0);
  camera.lookAt(LANE_X[0], 1.4, 45);

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(mount.clientWidth, mount.clientHeight);
  renderer.setClearColor(0xb7d1c9);
  renderer.outputEncoding = THREE.sRGBEncoding;
  renderer.shadowMap.enabled = false;
  mount.appendChild(renderer.domElement);

  const mirrorRenderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
  mirrorRenderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  mirrorRenderer.setClearColor(0xb7d1c9);
  mirrorRenderer.outputEncoding = THREE.sRGBEncoding;
  mirrorMount.appendChild(mirrorRenderer.domElement);
  const rearCamera = new THREE.PerspectiveCamera(76, 1, 0.1, 180);

  scene.add(new THREE.HemisphereLight(0xe8f4e9, 0x536b5e, 1.35));
  const sunlight = new THREE.DirectionalLight(0xfff1d5, 1.2);
  sunlight.position.set(-25, 35, 5);
  scene.add(sunlight);

  const material = (color, roughness = 0.9) => new THREE.MeshStandardMaterial({ color, roughness });
  const asphalt = material(0x414a48);
  const shoulder = material(0x747f78);
  const lanePaint = material(0xe6e8d7);
  const railPaint = material(0xb8c5bd, 0.48);
  const grass = material(0x91ac91);
  const treeGreen = material(0x6d8b73);
  const treeGreenLight = material(0x809b79);
  const trunkBrown = material(0x746c59);

  const ground = new THREE.Mesh(new THREE.PlaneGeometry(900, 900), grass);
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(0, -0.2, 120);
  scene.add(ground);

  function addRoadBox(parent, width, height, depth, mat, x, y, z) {
    const object = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), mat);
    object.position.set(x, y, z);
    parent.add(object);
    return object;
  }

  // Four overlapping-in-time road sections are recycled to keep the straight road endless.
  const roadSections = [];
  for (let i = 0; i < 4; i += 1) {
    const section = new THREE.Group();
    const roadbed = new THREE.Mesh(new THREE.PlaneGeometry(10.8, ROAD_SEGMENT_M), asphalt);
    roadbed.rotation.x = -Math.PI / 2;
    roadbed.position.y = -0.07;
    section.add(roadbed);
    [-5.08, 5.08].forEach(x => {
      const shoulderBand = new THREE.Mesh(new THREE.PlaneGeometry(0.62, ROAD_SEGMENT_M), shoulder);
      shoulderBand.rotation.x = -Math.PI / 2;
      shoulderBand.position.set(x, -0.035, 0);
      section.add(shoulderBand);
    });
    [-4.72, 4.72].forEach(x => addRoadBox(section, 0.11, 0.025, ROAD_SEGMENT_M, lanePaint, x, 0.005, 0));
    // Guardrail beams sit just beyond the road shoulder.
    [-6.15, 6.15].forEach(x => addRoadBox(section, 0.14, 0.22, ROAD_SEGMENT_M, railPaint, x, 0.78, 0));
    section.position.z = -45 + i * ROAD_SEGMENT_M;
    scene.add(section);
    roadSections.push(section);
  }

  // The dashed centre marking and roadside posts cycle over the same 360 m interval.
  const centerDashes = [];
  for (let z = -24; z < ROAD_LOOP_M; z += 8) {
    centerDashes.push(addRoadBox(scene, 0.11, 0.035, 3.7, lanePaint, 0, 0.025, z));
  }
  const railPosts = [];
  for (const side of [-1, 1]) {
    for (let z = -24; z < ROAD_LOOP_M; z += 5) {
      const post = addRoadBox(scene, 0.13, 0.72, 0.16, railPaint, side * 6.15, 0.35, z);
      railPosts.push({ mesh: post, side, initialZ: z });
    }
  }

  // Minimal trees provide motion cues while keeping the lanes easy to read.
  const trees = [];
  for (const side of [-1, 1]) {
    for (let z = -18, i = 0; z < ROAD_LOOP_M; z += 22, i += 1) {
      const x = side * (9.2 + (i % 3) * 1.7);
      const tree = new THREE.Group();
      addRoadBox(tree, 0.32, 1.4, 0.32, trunkBrown, 0, 0.68, 0);
      const crown = new THREE.Mesh(new THREE.ConeGeometry(1.3 + (i % 2) * 0.25, 3.2 + (i % 3) * 0.25, 6), i % 2 ? treeGreen : treeGreenLight);
      crown.position.y = 2.7;
      tree.add(crown);
      tree.position.set(x, 0, z);
      scene.add(tree);
      trees.push(tree);
    }
  }

  // Dashboard and bonnet sit in camera space, as seen from inside the player car.
  const cockpit = new THREE.Group();
  const dashMat = material(0x202b29, 0.52);
  const bonnetMat = material(0x527f77, 0.5);
  addRoadBox(cockpit, 2.5, 0.28, 0.75, dashMat, 0, -1.0, -1.55);
  addRoadBox(cockpit, 1.72, 0.12, 1.6, bonnetMat, 0, -0.88, -2.85);
  const hoodMark = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.018, 1.15), material(0xd5ef70, 0.5));
  hoodMark.position.set(0, -0.81, -2.85);
  cockpit.add(hoodMark);
  camera.add(cockpit);
  scene.add(camera);

  function makeCar(bodyColor, cabinColor, frontColor) {
    const car = new THREE.Group();
    addRoadBox(car, 1.8, 0.58, 3.6, material(bodyColor, 0.42), 0, 0.67, 0);
    addRoadBox(car, 1.34, 0.72, 1.85, material(cabinColor, 0.4), 0, 1.27, -0.15);
    const glass = new THREE.MeshStandardMaterial({ color: 0x263b3e, roughness: 0.22, metalness: 0.12 });
    const front = material(frontColor, 0.35);
    addRoadBox(car, 1.14, 0.42, 0.06, glass, 0, 1.3, 0.83);
    addRoadBox(car, 1.7, 0.16, 0.16, front, 0, 0.52, 1.78);
    [-0.58, 0.58].forEach(x => addRoadBox(car, 0.22, 0.16, 0.08, material(0xfff1be, 0.25), x, 0.72, 1.72));
    [-0.93, 0.93].forEach(x => {
      [-1.1, 1.1].forEach(z => {
        const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.2, 16), material(0x202727));
        wheel.rotation.z = Math.PI / 2;
        wheel.position.set(x, 0.34, z);
        car.add(wheel);
      });
    });
    scene.add(car);
    return car;
  }

  const rivalCar = makeCar(0xc46d52, 0xd49a7e, 0xe7ce75);
  const RIVAL_INITIAL_SPEED_KMH = INITIAL_SPEED_KMH;
  const RIVAL_INITIAL_Z_M = 2.2;
  let rivalSpeedKmh = RIVAL_INITIAL_SPEED_KMH;
  rivalCar.position.set(LANE_X[1], 0, RIVAL_INITIAL_Z_M);

  let speedKmh = INITIAL_SPEED_KMH;
  let cameraX = LANE_X[0];
  const heldKeys = new Set();
  const MAX_LATERAL_M = LANE_WIDTH_M;
  const LATERAL_SPEED_MPS = 3.2;
  const behaviorLabels = {
    parallel: '並走中',
    overtake: '追い越し中',
    merge_ahead: '前方へ割込み',
    block_slow: '20 km/hで妨害',
    rear_approach: '後方から接近',
    rear_merge: '後方で車線合流',
    tailgate: '後方から車間を詰める',
  };
  let behavior = 'parallel';
  let speedBand = 'high';
  let mergeTargetX = LANE_X[0];
  let scenarioElapsed = 0;
  let cameraYaw = 0;
  let targetCameraYaw = 0;
  let isPaused = false;
  let isFinished = false;
  let hasSeenHighRisk = false;
  let safeAfterRiskSeconds = 0;
  const clock = new THREE.Clock();

  function setSpeed(nextSpeed) {
    speedKmh = Math.max(MIN_SPEED_KMH, Math.min(MAX_SPEED_KMH, nextSpeed));
    speedValue.textContent = String(Math.round(speedKmh));
    speedBar.style.width = `${((speedKmh - MIN_SPEED_KMH) / (MAX_SPEED_KMH - MIN_SPEED_KMH)) * 100}%`;
  }

  function updateLaneIndicator() {
    laneIndicator.textContent = cameraX < -0.15 ? '左車線' : cameraX > 0.15 ? '右車線' : '車線境界';
  }

  function playerLaneCenter() {
    return cameraX < 0 ? LANE_X[0] : LANE_X[1];
  }

  function nearestOtherLaneCenter() {
    return cameraX < 0 ? LANE_X[1] : LANE_X[0];
  }

  function setBehavior(nextBehavior) {
    behavior = nextBehavior;
    rivalStatusValue.textContent = behaviorLabels[behavior];
    if (behavior === 'merge_ahead') mergeTargetX = playerLaneCenter();
    if (behavior === 'rear_merge') mergeTargetX = playerLaneCenter();
  }

  function setCameraDirection(direction) {
    targetCameraYaw = direction * Math.PI / 2;
    viewLabel.textContent = direction < 0 ? 'LOOK LEFT 90°' : direction > 0 ? 'LOOK RIGHT 90°' : 'DRIVER VIEW';
  }

  function clampRivalSpeed(speed) {
    return Math.max(10, Math.min(MAX_RIVAL_SPEED_KMH, speed));
  }

  function finishScenario(result, detail) {
    if (isFinished) return;
    isFinished = true;
    isPaused = false;
    pauseBanner.hidden = true;
    resultTitle.textContent = result === 'collision' ? '接触' : '回避成功';
    resultDetail.textContent = detail;
    resultOverlay.hidden = false;
    pauseButton.textContent = 'Ⅱ　一時停止';
  }

  function togglePause() {
    if (isFinished) return;
    isPaused = !isPaused;
    if (isPaused) heldKeys.clear();
    pauseBanner.hidden = !isPaused;
    pauseButton.textContent = isPaused ? '▶　再開' : 'Ⅱ　一時停止';
  }

  function renderMirror() {
    const width = mirrorMount.clientWidth;
    const height = mirrorMount.clientHeight;
    if (!width || !height) return;
    rearCamera.aspect = width / height;
    rearCamera.position.set(cameraX, 1.58, 0);
    rearCamera.lookAt(cameraX, 1.4, -45);
    cockpit.visible = false;
    mirrorRenderer.render(scene, rearCamera);
    cockpit.visible = true;
  }

  function updateRisk(dt, playerSpeedMps, rivalSpeedMps) {
    const relativeX = Math.abs(rivalCar.position.x - cameraX);
    const relativeZ = Math.abs(rivalCar.position.z);
    const lateralOverlap = relativeX < 1.8;
    const longitudinalClearance = relativeZ - 3.6;
    const closingSpeed = rivalCar.position.z >= 0
      ? playerSpeedMps - rivalSpeedMps
      : rivalSpeedMps - playerSpeedMps;
    const timeToContact = closingSpeed > 0
      ? Math.max(0, longitudinalClearance) / closingSpeed
      : Number.POSITIVE_INFINITY;
    const actualOverlap = lateralOverlap && longitudinalClearance <= 0;

    let level = 'low';
    if (actualOverlap) {
      level = 'high';
    } else if (lateralOverlap && (longitudinalClearance <= 3.2 || timeToContact <= 2.5)) {
      level = 'high';
    } else if (relativeX < 2.6 && (longitudinalClearance <= 12 || timeToContact <= 5)) {
      level = 'caution';
    }

    const labels = {
      low: ['低', '危険は検知されていません'],
      caution: ['注意', '車間が縮まっています'],
      high: ['高', '接触の危険があります'],
    };
    riskHud.dataset.risk = level;
    riskLevelValue.textContent = labels[level][0];
    riskMessageValue.textContent = labels[level][1];

    if (actualOverlap) {
      finishScenario('collision', '車体の前後・左右の範囲が重なりました。速度を落とし、車間距離を保ってください。');
      return;
    }

    if (level === 'high') hasSeenHighRisk = true;
    const safeNow = hasSeenHighRisk && level === 'low' && (
      relativeX >= 2.6 || longitudinalClearance >= 12 || closingSpeed <= 0
    );
    safeAfterRiskSeconds = safeNow ? safeAfterRiskSeconds + dt : 0;
    if (safeAfterRiskSeconds >= 1.5) {
      finishScenario('evaded', '減速または横移動で接触の危険を避けました。');
    }
  }

  function reset() {
    setSpeed(INITIAL_SPEED_KMH);
    cameraX = LANE_X[0];
    heldKeys.clear();
    rivalSpeedKmh = RIVAL_INITIAL_SPEED_KMH;
    rivalCar.position.set(LANE_X[1], 0, RIVAL_INITIAL_Z_M);
    rivalSpeedValue.textContent = String(rivalSpeedKmh);
    rivalGapValue.textContent = '約2 m前方';
    setBehavior('parallel');
    speedBand = 'high';
    mergeTargetX = LANE_X[0];
    scenarioElapsed = 0;
    cameraYaw = 0;
    targetCameraYaw = 0;
    isPaused = false;
    isFinished = false;
    hasSeenHighRisk = false;
    safeAfterRiskSeconds = 0;
    pauseBanner.hidden = true;
    resultOverlay.hidden = true;
    pauseButton.textContent = 'Ⅱ　一時停止';
    riskHud.dataset.risk = 'low';
    riskLevelValue.textContent = '低';
    riskMessageValue.textContent = '危険は検知されていません';
    viewLabel.textContent = 'DRIVER VIEW';
    updateLaneIndicator();
    roadSections.forEach((section, index) => { section.position.z = -45 + index * ROAD_SEGMENT_M; });
    centerDashes.forEach((dash, index) => { dash.position.z = -24 + index * 8; });
    railPosts.forEach(({ mesh, initialZ }) => { mesh.position.z = initialZ; });
    trees.forEach((tree, index) => {
      const perSide = Math.ceil((ROAD_LOOP_M + 18) / 22);
      const localIndex = index % perSide;
      tree.position.z = -18 + localIndex * 22;
    });
    camera.position.set(cameraX, 1.58, 0);
    camera.lookAt(cameraX, 1.4, 45);
  }

  document.querySelector('#accelerate').addEventListener('click', () => { if (!isPaused && !isFinished) setSpeed(speedKmh + 5); });
  document.querySelector('#brake').addEventListener('click', () => { if (!isPaused && !isFinished) setSpeed(speedKmh - 5); });
  document.querySelector('#reset').addEventListener('click', reset);
  document.querySelector('#result-reset').addEventListener('click', reset);
  pauseButton.addEventListener('click', togglePause);
  document.querySelector('#view-left').addEventListener('click', () => setCameraDirection(-1));
  document.querySelector('#view-front').addEventListener('click', () => setCameraDirection(0));
  document.querySelector('#view-right').addEventListener('click', () => setCameraDirection(1));

  window.addEventListener('keydown', event => {
    const key = event.key.toLowerCase();
    if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(key)) event.preventDefault();
    if (key === 'p' && !event.repeat) { togglePause(); return; }
    if (isPaused || isFinished) return;
    if (key === 'a' || key === 'arrowleft' || key === 'd' || key === 'arrowright') {
      heldKeys.add(key);
      return;
    }
    if (event.repeat) return;
    if (key === 'w' || key === 'arrowup') setSpeed(speedKmh + 1);
    if (key === 's' || key === 'arrowdown') setSpeed(speedKmh - 1);
    if (key === 'q') setCameraDirection(-1);
    if (key === 'e') setCameraDirection(1);
    if (key === 'r') setCameraDirection(0);
  });
  window.addEventListener('keyup', event => heldKeys.delete(event.key.toLowerCase()));
  window.addEventListener('blur', () => heldKeys.clear());

  function animate() {
    requestAnimationFrame(animate);
    const dt = Math.min(clock.getDelta(), 0.05);
    if (isPaused || isFinished) {
      renderer.render(scene, camera);
      renderMirror();
      return;
    }
    const speedMps = speedKmh / 3.6;
    const worldDeltaM = speedMps * dt;
    const steerLeft = heldKeys.has('a') || heldKeys.has('arrowleft');
    const steerRight = heldKeys.has('d') || heldKeys.has('arrowright');
    const steer = Number(steerRight) - Number(steerLeft);
    cameraX = Math.max(-MAX_LATERAL_M, Math.min(MAX_LATERAL_M, cameraX + steer * LATERAL_SPEED_MPS * dt));
    updateLaneIndicator();
    scenarioElapsed += dt;
    if (speedBand === 'high' && speedKmh < 39.5) {
      speedBand = 'low';
      setBehavior('overtake');
    } else if (speedBand === 'low' && speedKmh > 40.5) {
      speedBand = 'high';
      setBehavior('rear_approach');
    } else if (behavior === 'parallel' && scenarioElapsed >= 1.2) {
      setBehavior(speedBand === 'low' ? 'overtake' : 'rear_approach');
    }

    let rivalTargetSpeedKmh = RIVAL_INITIAL_SPEED_KMH;
    switch (behavior) {
      case 'overtake':
        rivalTargetSpeedKmh = clampRivalSpeed(Math.max(speedKmh + 14, 48));
        if (rivalCar.position.z >= 6.5) setBehavior('merge_ahead');
        break;
      case 'merge_ahead':
        rivalTargetSpeedKmh = clampRivalSpeed(speedKmh + Math.max(-4, Math.min(8, (6.5 - rivalCar.position.z) * 1.3)));
        break;
      case 'block_slow':
        rivalTargetSpeedKmh = 20;
        break;
      case 'rear_approach':
        rivalTargetSpeedKmh = 20;
        if (rivalCar.position.z <= -9.5) setBehavior('rear_merge');
        break;
      case 'rear_merge':
        rivalTargetSpeedKmh = clampRivalSpeed(speedKmh + Math.max(-2, Math.min(8, (-9.5 - rivalCar.position.z) * 1.3)));
        break;
      case 'tailgate':
        rivalTargetSpeedKmh = clampRivalSpeed(speedKmh + Math.max(-10, Math.min(10, (-6.5 - rivalCar.position.z) * 1.6)));
        break;
      default:
        rivalTargetSpeedKmh = RIVAL_INITIAL_SPEED_KMH;
    }
    rivalSpeedKmh += (rivalTargetSpeedKmh - rivalSpeedKmh) * Math.min(1, dt * 1.5);
    let rivalTargetX = nearestOtherLaneCenter();
    if (['merge_ahead', 'block_slow', 'rear_merge', 'tailgate'].includes(behavior)) rivalTargetX = mergeTargetX;
    rivalCar.position.x += (rivalTargetX - rivalCar.position.x) * Math.min(1, dt * 2.4);
    if (behavior === 'merge_ahead' && Math.abs(rivalCar.position.x - mergeTargetX) < 0.14) setBehavior('block_slow');
    if (behavior === 'rear_merge' && Math.abs(rivalCar.position.x - mergeTargetX) < 0.14) setBehavior('tailgate');

    const rivalSpeedMps = rivalSpeedKmh / 3.6;
    rivalCar.position.z += (rivalSpeedMps - speedMps) * dt;
    rivalSpeedValue.textContent = String(Math.round(rivalSpeedKmh));
    rivalStatusValue.textContent = behaviorLabels[behavior];
    const relativeGap = Math.round(rivalCar.position.z);
    rivalGapValue.textContent = `${Math.abs(relativeGap)} m ${relativeGap >= 0 ? '前方' : '後方'}`;
    updateRisk(dt, speedMps, rivalSpeedMps);

    roadSections.forEach(section => {
      section.position.z -= worldDeltaM;
      if (section.position.z < -135) section.position.z += ROAD_LOOP_M;
    });
    centerDashes.forEach(dash => {
      dash.position.z -= worldDeltaM;
      if (dash.position.z < -28) dash.position.z += ROAD_LOOP_M;
    });
    railPosts.forEach(({ mesh: post }) => {
      post.position.z -= worldDeltaM;
      if (post.position.z < -28) post.position.z += ROAD_LOOP_M;
    });
    trees.forEach(tree => {
      tree.position.z -= worldDeltaM;
      if (tree.position.z < -28) tree.position.z += ROAD_LOOP_M;
    });

    camera.position.x = cameraX;
    let yawDifference = targetCameraYaw - cameraYaw;
    while (yawDifference > Math.PI) yawDifference -= Math.PI * 2;
    while (yawDifference < -Math.PI) yawDifference += Math.PI * 2;
    cameraYaw += yawDifference * Math.min(1, dt * 8);
    camera.lookAt(cameraX + Math.sin(cameraYaw) * 45, 1.4, Math.cos(cameraYaw) * 45);
    renderer.render(scene, camera);
    renderMirror();
  }

  function resize() {
    const width = mount.clientWidth;
    const height = mount.clientHeight;
    if (!width || !height) return;
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height);
    rearCamera.aspect = mirrorMount.clientWidth / Math.max(1, mirrorMount.clientHeight);
    rearCamera.updateProjectionMatrix();
    mirrorRenderer.setSize(mirrorMount.clientWidth, mirrorMount.clientHeight);
  }

  window.addEventListener('resize', resize);
  resize();
  setSpeed(INITIAL_SPEED_KMH);
  animate();
})();
