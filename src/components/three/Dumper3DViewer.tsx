import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { ArrowUpFromLine, Eye, EyeOff, RotateCcw } from 'lucide-react';
import { VehicleImage } from '../VehicleImage.tsx';

export type DumperPaintFinish = 'amber' | 'yellow' | 'white' | 'slate';

export interface Dumper3DViewerProps {
  mode?: 'hero' | 'detail';
  paintFinish?: DumperPaintFinish;
  fallbackImageSrc?: string;
  fallbackAlt?: string;
  registrationLabel?: string;
  className?: string;
}

const FINISH_COLORS: Record<DumperPaintFinish, { cab: number; body: number; accent: number }> = {
  amber: { cab: 0xea580c, body: 0xd97706, accent: 0x1e293b },
  yellow: { cab: 0xf59e0b, body: 0xd97706, accent: 0x10243a },
  white: { cab: 0xf1f5f9, body: 0x334155, accent: 0x0284c7 },
  slate: { cab: 0x334155, body: 0x475569, accent: 0xea580c },
};

const CAMERA_PRESETS = {
  hero: { pos: new THREE.Vector3(6.4, 3.1, 6.8), target: new THREE.Vector3(0.15, 1.15, 0) },
  threeQuarter: { pos: new THREE.Vector3(6.0, 2.9, 6.2), target: new THREE.Vector3(0, 1.2, 0) },
  side: { pos: new THREE.Vector3(0, 2.0, 8.2), target: new THREE.Vector3(0, 1.2, 0) },
  front: { pos: new THREE.Vector3(7.4, 2.2, 0.4), target: new THREE.Vector3(0.4, 1.2, 0) },
} as const;

function detectSoftwareWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function createChevronTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#F59E0B';
  ctx.fillRect(0, 0, 256, 64);
  ctx.fillStyle = '#0F172A';
  for (let x = -64; x < 320; x += 32) {
    ctx.beginPath();
    ctx.moveTo(x, 64);
    ctx.lineTo(x + 16, 64);
    ctx.lineTo(x + 40, 0);
    ctx.lineTo(x + 24, 0);
    ctx.closePath();
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function createFloorGridTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#0E1C2F';
  ctx.fillRect(0, 0, 512, 512);
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
  ctx.lineWidth = 1;
  for (let i = 0; i <= 512; i += 32) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 512);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(512, i);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(8, 8);
  return tex;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(128, 64, 18, 128, 64, 120);
  grad.addColorStop(0, 'rgba(3, 7, 18, 0.72)');
  grad.addColorStop(0.55, 'rgba(3, 7, 18, 0.35)');
  grad.addColorStop(1, 'rgba(3, 7, 18, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildDumperGroup(
  finish: DumperPaintFinish,
  isSoftwareGl: boolean,
  maxAnisotropy: number
): {
  root: THREE.Group;
  tipperPivot: THREE.Group;
  pistonStage1: THREE.Mesh;
  pistonStage2: THREE.Mesh;
  tailgatePivot: THREE.Group;
  wheels: THREE.Group[];
  materials: {
    cabPaint: THREE.MeshPhysicalMaterial;
    bodyPaint: THREE.MeshStandardMaterial;
    accentMetal: THREE.MeshStandardMaterial;
  };
  disposables: Array<{ dispose: () => void }>;
} {
  const disposables: Array<{ dispose: () => void }> = [];
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  const palette = FINISH_COLORS[finish];
  const root = new THREE.Group();

  // Materials with realistic PBR contrast
  const chassisMat = track(
    new THREE.MeshStandardMaterial({ color: 0x16202e, metalness: 0.78, roughness: 0.38 })
  );
  const darkTrimMat = track(
    new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.2, roughness: 0.75 })
  );
  const cabPaint = track(
    new THREE.MeshPhysicalMaterial({
      color: palette.cab,
      metalness: 0.35,
      roughness: 0.28,
      clearcoat: 0.85,
      clearcoatRoughness: 0.16,
    })
  );
  const bodyPaint = track(
    new THREE.MeshStandardMaterial({
      color: palette.body,
      metalness: 0.42,
      roughness: 0.44,
    })
  );
  const accentMetal = track(
    new THREE.MeshStandardMaterial({
      color: palette.accent,
      metalness: 0.65,
      roughness: 0.34,
    })
  );
  const chromeMat = track(
    new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.94, roughness: 0.16 })
  );
  const rubberMat = track(
    new THREE.MeshStandardMaterial({ color: 0x17191d, metalness: 0.04, roughness: 0.88 })
  );
  const glassMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0x0f2740,
      metalness: 0.1,
      roughness: 0.08,
      transmission: isSoftwareGl ? 0 : 0.45,
      transparent: true,
      opacity: isSoftwareGl ? 0.65 : 0.92,
      ior: 1.5,
    })
  );
  const headlightMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xfef3c7,
      emissiveIntensity: 1.4,
      roughness: 0.2,
    })
  );
  const beaconMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xf97316,
      emissiveIntensity: 1.2,
      roughness: 0.25,
    })
  );
  const chevronTex = track(createChevronTexture(maxAnisotropy));
  const chevronMat = track(
    new THREE.MeshStandardMaterial({ map: chevronTex, roughness: 0.45, metalness: 0.1 })
  );

  // 1. Chassis Ladder Frame (bottom of tires sits at y = 0, wheel radius = 0.56)
  const chassisY = 0.72;
  const railGeo = track(new THREE.BoxGeometry(6.7, 0.22, 0.12));
  const leftRail = new THREE.Mesh(railGeo, chassisMat);
  leftRail.position.set(0.05, chassisY, 0.44);
  leftRail.castShadow = true;
  leftRail.receiveShadow = true;
  root.add(leftRail);

  const rightRail = new THREE.Mesh(railGeo, chassisMat);
  rightRail.position.set(0.05, chassisY, -0.44);
  rightRail.castShadow = true;
  rightRail.receiveShadow = true;
  root.add(rightRail);

  // Crossmembers
  const crossGeo = track(new THREE.BoxGeometry(0.14, 0.18, 0.92));
  [-2.8, -1.6, -0.2, 1.3, 2.7].forEach((cx) => {
    const cm = new THREE.Mesh(crossGeo, chassisMat);
    cm.position.set(cx, chassisY, 0);
    cm.castShadow = true;
    root.add(cm);
  });

  // Front Heavy Steel Bumper + Skid Plate
  const bumperGeo = track(new THREE.BoxGeometry(0.32, 0.36, 2.18));
  const bumper = new THREE.Mesh(bumperGeo, darkTrimMat);
  bumper.position.set(3.32, 0.66, 0);
  bumper.castShadow = true;
  root.add(bumper);

  // Twin headlights integrated in bumper
  const lampGeo = track(new THREE.BoxGeometry(0.06, 0.14, 0.26));
  [-0.78, 0.78].forEach((zOff) => {
    const lamp = new THREE.Mesh(lampGeo, headlightMat);
    lamp.position.set(3.46, 0.68, zOff);
    root.add(lamp);
  });

  // Rear Underrun Safety Bar with Chevron Stripe
  const underrunGeo = track(new THREE.BoxGeometry(0.12, 0.2, 2.1));
  const underrun = new THREE.Mesh(underrunGeo, chevronMat);
  underrun.position.set(-3.26, 0.56, 0);
  underrun.castShadow = true;
  root.add(underrun);

  // Fuel Tank & AdBlue Tank along side rails
  const fuelTankGeo = track(new THREE.CylinderGeometry(0.24, 0.24, 0.95, 18));
  fuelTankGeo.rotateZ(Math.PI / 2);
  const fuelTank = new THREE.Mesh(fuelTankGeo, chromeMat);
  fuelTank.position.set(0.65, 0.64, 0.78);
  fuelTank.castShadow = true;
  root.add(fuelTank);

  const batteryBoxGeo = track(new THREE.BoxGeometry(0.65, 0.38, 0.42));
  const batteryBox = new THREE.Mesh(batteryBoxGeo, darkTrimMat);
  batteryBox.position.set(0.75, 0.65, -0.76);
  batteryBox.castShadow = true;
  root.add(batteryBox);

  // Vertical Exhaust Stack behind cab
  const exhaustGeo = track(new THREE.CylinderGeometry(0.065, 0.075, 1.9, 14));
  const exhaust = new THREE.Mesh(exhaustGeo, chromeMat);
  exhaust.position.set(1.22, 1.75, -0.82);
  exhaust.castShadow = true;
  root.add(exhaust);

  // 2. Wheels & Tires (10-wheel 6x4 heavy tipper setup: front single x2 + rear tandem dual x8)
  const wheels: THREE.Group[] = [];
  const tireRadius = 0.56;
  const tireWidth = 0.3;
  const outerTireGeo = track(new THREE.CylinderGeometry(tireRadius, tireRadius, tireWidth, 28));
  outerTireGeo.rotateX(Math.PI / 2);
  const rimGeo = track(new THREE.CylinderGeometry(0.31, 0.31, tireWidth + 0.02, 18));
  rimGeo.rotateX(Math.PI / 2);
  const hubGeo = track(new THREE.CylinderGeometry(0.13, 0.14, tireWidth + 0.06, 12));
  hubGeo.rotateX(Math.PI / 2);

  const addWheelAssembly = (x: number, z: number, dual: boolean) => {
    const wg = new THREE.Group();
    wg.position.set(x, tireRadius, z);
    const offsets = dual ? [-0.17, 0.17] : [0];
    offsets.forEach((dz) => {
      const tire = new THREE.Mesh(outerTireGeo, rubberMat);
      tire.position.z = dz;
      tire.castShadow = true;
      tire.receiveShadow = true;
      wg.add(tire);

      const rim = new THREE.Mesh(rimGeo, chromeMat);
      rim.position.z = dz;
      wg.add(rim);

      const hub = new THREE.Mesh(hubGeo, accentMetal);
      hub.position.z = dz;
      wg.add(hub);
    });
    root.add(wg);
    wheels.push(wg);
  };

  // Front steer axle
  addWheelAssembly(2.35, 0.96, false);
  addWheelAssembly(2.35, -0.96, false);
  // Tandem drive axle 1
  addWheelAssembly(-1.15, 0.9, true);
  addWheelAssembly(-1.15, -0.9, true);
  // Tandem drive axle 2
  addWheelAssembly(-2.38, 0.9, true);
  addWheelAssembly(-2.38, -0.9, true);

  // Rear Mudguards over tandem axles
  const fenderGeo = track(new THREE.BoxGeometry(2.55, 0.08, 0.62));
  [0.9, -0.9].forEach((zPos) => {
    const fender = new THREE.Mesh(fenderGeo, darkTrimMat);
    fender.position.set(-1.76, 1.24, zPos);
    fender.castShadow = true;
    root.add(fender);
  });

  // 3. Sculpted Heavy Commercial Cab (Extruded side profile + windshield + grille + mirrors)
  const cabGroup = new THREE.Group();
  cabGroup.position.set(1.38, 0.85, 0);

  const cabShape = new THREE.Shape();
  cabShape.moveTo(0, 0);
  cabShape.lineTo(1.88, 0);
  cabShape.lineTo(1.88, 0.72);
  cabShape.lineTo(1.66, 0.88);
  cabShape.lineTo(1.34, 1.72);
  cabShape.lineTo(0.05, 1.76);
  cabShape.lineTo(0, 1.65);
  cabShape.closePath();

  const cabGeo = track(
    new THREE.ExtrudeGeometry(cabShape, {
      depth: 2.04,
      bevelEnabled: true,
      bevelThickness: 0.06,
      bevelSize: 0.05,
      bevelSegments: 3,
    })
  );
  cabGeo.translate(0, 0, -1.02);
  cabGeo.computeVertexNormals();
  const cabMesh = new THREE.Mesh(cabGeo, cabPaint);
  cabMesh.castShadow = true;
  cabMesh.receiveShadow = true;
  cabGroup.add(cabMesh);

  // Front Radiator Grille + Slats
  const grilleFrame = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.08, 0.56, 1.48)),
    darkTrimMat
  );
  grilleFrame.position.set(1.9, 0.42, 0);
  cabGroup.add(grilleFrame);

  for (let i = 0; i < 4; i++) {
    const slat = new THREE.Mesh(track(new THREE.BoxGeometry(0.1, 0.05, 1.32)), chromeMat);
    slat.position.set(1.91, 0.24 + i * 0.12, 0);
    cabGroup.add(slat);
  }

  // Windshield Glass (tilted to match cab rake)
  const windshield = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.06, 0.74, 1.84)),
    glassMat
  );
  windshield.position.set(1.5, 1.28, 0);
  windshield.rotation.z = 0.36;
  cabGroup.add(windshield);

  // Side Cab Windows
  const sideWinGeo = track(new THREE.BoxGeometry(0.95, 0.62, 2.16));
  const sideWin = new THREE.Mesh(sideWinGeo, glassMat);
  sideWin.position.set(0.68, 1.3, 0);
  cabGroup.add(sideWin);

  // Sun Visor & Twin Roof Safety Beacons
  const visor = new THREE.Mesh(track(new THREE.BoxGeometry(0.28, 0.09, 1.96)), darkTrimMat);
  visor.position.set(1.42, 1.72, 0);
  visor.rotation.z = -0.18;
  cabGroup.add(visor);

  const beaconGeo = track(new THREE.CylinderGeometry(0.07, 0.09, 0.14, 12));
  [-0.65, 0.65].forEach((zOff) => {
    const beacon = new THREE.Mesh(beaconGeo, beaconMat);
    beacon.position.set(0.75, 1.88, zOff);
    cabGroup.add(beacon);
  });

  // Side Mirrors
  const mirrorArmGeo = track(new THREE.BoxGeometry(0.12, 0.04, 0.24));
  const mirrorPlateGeo = track(new THREE.BoxGeometry(0.08, 0.32, 0.12));
  [1.16, -1.16].forEach((zSide) => {
    const arm = new THREE.Mesh(mirrorArmGeo, darkTrimMat);
    arm.position.set(1.32, 1.36, zSide * 0.94);
    cabGroup.add(arm);
    const plate = new THREE.Mesh(mirrorPlateGeo, darkTrimMat);
    plate.position.set(1.34, 1.24, zSide * 1.04);
    cabGroup.add(plate);
  });

  // Front Wheel Arch Steps
  const stepGeo = track(new THREE.BoxGeometry(0.45, 0.06, 2.22));
  const step = new THREE.Mesh(stepGeo, chromeMat);
  step.position.set(0.98, 0.06, 0);
  cabGroup.add(step);

  root.add(cabGroup);

  // 4. Telescopic Hydraulic Lift Cylinder (between chassis and front of tipper bed)
  const pistonBase = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.12, 0.14, 0.85, 16)),
    darkTrimMat
  );
  pistonBase.position.set(0.92, 1.15, 0);
  pistonBase.rotation.z = -0.16;
  root.add(pistonBase);

  const pistonStage1 = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.09, 0.09, 0.9, 16)),
    chromeMat
  );
  pistonStage1.position.set(0.95, 1.2, 0);
  pistonStage1.rotation.z = -0.16;
  root.add(pistonStage1);

  const pistonStage2 = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.065, 0.065, 0.9, 16)),
    chromeMat
  );
  pistonStage2.position.set(0.98, 1.25, 0);
  pistonStage2.rotation.z = -0.16;
  root.add(pistonStage2);

  // 5. Heavy Ribbed Rock-Body Tipper Bed (pivoted at rear hinge x = -2.9, y = 0.92)
  const tipperPivot = new THREE.Group();
  tipperPivot.position.set(-2.9, 0.92, 0);

  // Tipper Floor Deck (length 4.1m extending forward from x = -0.25 to +3.85 relative to pivot)
  const bedFloor = new THREE.Mesh(
    track(new THREE.BoxGeometry(4.15, 0.16, 2.24)),
    bodyPaint
  );
  bedFloor.position.set(1.85, 0.08, 0);
  bedFloor.castShadow = true;
  bedFloor.receiveShadow = true;
  tipperPivot.add(bedFloor);

  // Side Walls
  const sideWallGeo = track(new THREE.BoxGeometry(4.1, 1.24, 0.12));
  [1.06, -1.06].forEach((zOff) => {
    const wall = new THREE.Mesh(sideWallGeo, bodyPaint);
    wall.position.set(1.85, 0.72, zOff);
    wall.castShadow = true;
    wall.receiveShadow = true;
    tipperPivot.add(wall);
  });

  // Structural Vertical Side Ribs (5 ribs per side)
  const ribGeo = track(new THREE.BoxGeometry(0.12, 1.28, 0.08));
  [0.15, 1.0, 1.85, 2.7, 3.55].forEach((rx) => {
    [1.14, -1.14].forEach((rz) => {
      const rib = new THREE.Mesh(ribGeo, accentMetal);
      rib.position.set(rx, 0.72, rz);
      rib.castShadow = true;
      tipperPivot.add(rib);
    });
  });

  // Top Side Rail Bevel Caps
  const topRailGeo = track(new THREE.BoxGeometry(4.16, 0.1, 0.18));
  [1.08, -1.08].forEach((zOff) => {
    const tr = new THREE.Mesh(topRailGeo, accentMetal);
    tr.position.set(1.85, 1.36, zOff);
    tipperPivot.add(tr);
  });

  // Front Headboard & Cab Canopy Shield
  const headboard = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.14, 1.38, 2.24)),
    bodyPaint
  );
  headboard.position.set(3.88, 0.78, 0);
  headboard.castShadow = true;
  tipperPivot.add(headboard);

  const canopyShield = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.92, 0.1, 2.22)),
    bodyPaint
  );
  canopyShield.position.set(4.28, 1.46, 0);
  canopyShield.rotation.z = -0.06;
  canopyShield.castShadow = true;
  tipperPivot.add(canopyShield);

  // Articulated Rear Tailgate
  const tailgatePivot = new THREE.Group();
  tailgatePivot.position.set(-0.2, 1.32, 0);
  const tailgate = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.12, 1.22, 2.16)),
    accentMetal
  );
  tailgate.position.set(0, -0.58, 0);
  tailgate.castShadow = true;
  tailgatePivot.add(tailgate);
  tipperPivot.add(tailgatePivot);

  // Subtle Aggregate Rock Load inside Tipper Bed
  const loadGeo = track(new THREE.DodecahedronGeometry(0.95, 1));
  loadGeo.scale(1.85, 0.45, 0.92);
  const loadMat = track(
    new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.94, metalness: 0.05 })
  );
  const aggregate = new THREE.Mesh(loadGeo, loadMat);
  aggregate.position.set(1.8, 0.85, 0);
  aggregate.receiveShadow = true;
  tipperPivot.add(aggregate);

  root.add(tipperPivot);

  return {
    root,
    tipperPivot,
    pistonStage1,
    pistonStage2,
    tailgatePivot,
    wheels,
    materials: { cabPaint, bodyPaint, accentMetal },
    disposables,
  };
}

export function Dumper3DViewer({
  mode = 'detail',
  paintFinish = 'amber',
  fallbackImageSrc = '/src/assets/images/hero_dumper_fleet_1796100037766.jpg',
  fallbackAlt = 'Commercial heavy-duty construction tipper dumper',
  registrationLabel = 'FLEETBRIDGE 3D ENGINEERING VIEW',
  className = '',
}: Dumper3DViewerProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [webglFailed, setWebglFailed] = useState(false);
  const [bedRaised, setBedRaised] = useState(false);
  const [autoRotate, setAutoRotate] = useState(mode === 'hero');
  const [activeFinish, setActiveFinish] = useState<DumperPaintFinish>(paintFinish);
  const [controlsCollapsed, setControlsCollapsed] = useState(false);

  const targetDumpRef = useRef(0);
  const autoRotateRef = useRef(mode === 'hero');
  const cameraGoalRef = useRef<{ pos: THREE.Vector3; target: THREE.Vector3 } | null>(null);
  const finishRef = useRef<DumperPaintFinish>(paintFinish);
  const sceneSyncRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    setActiveFinish(paintFinish);
  }, [paintFinish]);

  useEffect(() => {
    targetDumpRef.current = bedRaised ? 0.52 : 0;
    sceneSyncRef.current?.();
  }, [bedRaised]);

  useEffect(() => {
    autoRotateRef.current = autoRotate;
    sceneSyncRef.current?.();
  }, [autoRotate]);

  useEffect(() => {
    finishRef.current = activeFinish;
    sceneSyncRef.current?.();
  }, [activeFinish]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced && mode === 'hero') {
      autoRotateRef.current = false;
      setAutoRotate(false);
    }

    const isSoftwareGl = detectSoftwareWebGL();
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
        alpha: false,
      });
    } catch {
      setWebglFailed(true);
      return;
    }

    const width = Math.max(container.clientWidth, 320);
    const height = Math.max(container.clientHeight, 260);
    renderer.setSize(width, height);
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const bgHex = 0x0b1726;
    scene.background = new THREE.Color(bgHex);
    scene.fog = new THREE.FogExp2(bgHex, 0.032);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTex = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 80);
    const initialPreset = mode === 'hero' ? CAMERA_PRESETS.hero : CAMERA_PRESETS.threeQuarter;
    camera.position.copy(initialPreset.pos);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.copy(initialPreset.target);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.enablePan = false;
    controls.minDistance = 4.5;
    controls.maxDistance = 12.5;
    controls.minPolarAngle = 0.25;
    controls.maxPolarAngle = Math.PI / 2 - 0.04;
    controls.autoRotate = !isSoftwareGl && autoRotateRef.current;
    controls.autoRotateSpeed = 0.85;
    controls.update();

    // 3-point warm/cool industrial studio lighting rig
    const hemi = new THREE.HemisphereLight(0xcbd5e1, 0x1e293b, 0.72);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff1dc, 2.2);
    keyLight.position.set(8, 12, 7);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 30;
    keyLight.shadow.camera.left = -6;
    keyLight.shadow.camera.right = 6;
    keyLight.shadow.camera.top = 6;
    keyLight.shadow.camera.bottom = -6;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x60a5fa, 0.9);
    rimLight.position.set(-8, 5, -7);
    scene.add(rimLight);

    const maxAniso = renderer.capabilities.getMaxAnisotropy();

    // Ground bay disc + subtle contact shadow
    const gridTex = createFloorGridTexture(maxAniso);
    const groundGeo = new THREE.CircleGeometry(22, 64);
    groundGeo.rotateX(-Math.PI / 2);
    const groundMat = new THREE.MeshStandardMaterial({
      map: gridTex,
      roughness: 0.88,
      metalness: 0.12,
    });
    const groundMesh = new THREE.Mesh(groundGeo, groundMat);
    groundMesh.receiveShadow = true;
    scene.add(groundMesh);

    const shadowTex = createContactShadowTexture();
    const shadowPlaneGeo = new THREE.PlaneGeometry(8.6, 3.8);
    shadowPlaneGeo.rotateX(-Math.PI / 2);
    const shadowPlaneMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.82,
    });
    const shadowPlane = new THREE.Mesh(shadowPlaneGeo, shadowPlaneMat);
    shadowPlane.position.set(0.1, 0.015, 0);
    scene.add(shadowPlane);

    const dumper = buildDumperGroup(finishRef.current, isSoftwareGl, maxAniso);
    scene.add(dumper.root);

    if (!isSoftwareGl) {
      try {
        renderer.compile(scene, camera);
      } catch {
        // Safe ignore on partial shader warm-up
      }
    }

    const onContextLost = (ev: Event) => {
      ev.preventDefault();
      setWebglFailed(true);
    };
    const onContextRestored = () => {
      setWebglFailed(false);
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    controls.addEventListener('start', () => {
      cameraGoalRef.current = null;
      if (autoRotateRef.current) {
        autoRotateRef.current = false;
        controls.autoRotate = false;
        setAutoRotate(false);
      }
    });

    let disposed = false;
    let frameId = 0;
    let currentDump = 0;
    let lastTime = performance.now();

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (gl && typeof gl.fenceSync === 'function') {
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          if (disposed) return;
          const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
          if (state === gl.UNSIGNALED) {
            frameId = window.setTimeout(poll, 5);
          } else {
            if (sync) gl.deleteSync(sync);
            frameId = window.setTimeout(cb, 80);
          }
        };
        frameId = window.setTimeout(poll, 5);
      } else {
        frameId = window.setTimeout(cb, 80);
      }
    };

    const syncMaterials = () => {
      const pal = FINISH_COLORS[finishRef.current];
      dumper.materials.cabPaint.color.setHex(pal.cab);
      dumper.materials.bodyPaint.color.setHex(pal.body);
      dumper.materials.accentMetal.color.setHex(pal.accent);
      controls.autoRotate = !isSoftwareGl && autoRotateRef.current;
    };

    let renderBusy = false;
    let renderDirty = false;
    const requestRender = () => {
      if (disposed) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame((now) => {
        if (disposed) return;
        renderDirty = false;
        const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
        lastTime = now;

        syncMaterials();

        // Smooth hydraulic tipper bed tilt + telescopic piston extension
        if (Math.abs(currentDump - targetDumpRef.current) > 0.001) {
          currentDump = THREE.MathUtils.damp(currentDump, targetDumpRef.current, 6, dt);
          dumper.tipperPivot.rotation.z = currentDump;
          dumper.tailgatePivot.rotation.z = -currentDump * 0.65;
          dumper.pistonStage1.position.y = 1.2 + currentDump * 0.65;
          dumper.pistonStage2.position.y = 1.25 + currentDump * 1.25;
          renderDirty = true;
        }

        // Smooth camera preset transitions
        if (cameraGoalRef.current) {
          camera.position.lerp(cameraGoalRef.current.pos, 1 - Math.exp(-7 * dt));
          controls.target.lerp(cameraGoalRef.current.target, 1 - Math.exp(-7 * dt));
          if (camera.position.distanceTo(cameraGoalRef.current.pos) < 0.03) {
            camera.position.copy(cameraGoalRef.current.pos);
            controls.target.copy(cameraGoalRef.current.target);
            cameraGoalRef.current = null;
          } else {
            renderDirty = true;
          }
        }

        if (autoRotateRef.current && !isSoftwareGl) {
          dumper.wheels.forEach((w) => {
            w.rotation.z -= dt * 0.35;
          });
          renderDirty = true;
        }

        controls.update();
        renderer.render(scene, camera);

        const done = () => {
          renderBusy = false;
          if (!disposed && renderDirty) requestRender();
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    };

    sceneSyncRef.current = requestRender;
    controls.addEventListener('change', requestRender);

    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(entry.contentRect.width, 280);
        const h = Math.max(entry.contentRect.height, 220);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
        requestRender();
      }
    });
    resizeObserver.observe(container);

    requestRender();

    return () => {
      disposed = true;
      sceneSyncRef.current = null;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      controls.dispose();
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
      dumper.disposables.forEach((d) => d.dispose());
      gridTex.dispose();
      groundGeo.dispose();
      groundMat.dispose();
      shadowTex.dispose();
      shadowPlaneGeo.dispose();
      shadowPlaneMat.dispose();
      envTex.dispose();
      renderer.dispose();
    };
  }, [mode]);

  const applyCameraPreset = (presetKey: keyof typeof CAMERA_PRESETS) => {
    const preset = CAMERA_PRESETS[presetKey];
    cameraGoalRef.current = {
      pos: preset.pos.clone(),
      target: preset.target.clone(),
    };
    sceneSyncRef.current?.();
  };

  if (webglFailed) {
    return (
      <div className={`relative overflow-hidden bg-[#0B1726] ${className}`}>
        <VehicleImage
          src={fallbackImageSrc}
          alt={fallbackAlt}
          registration={registrationLabel}
          className="h-full w-full object-cover"
        />
      </div>
    );
  }

  return (
    <div className={`relative overflow-hidden bg-[#0B1726] select-none ${className}`}>
      <div
        ref={mountRef}
        className="h-full w-full cursor-grab active:cursor-grabbing"
        aria-label="Interactive 3D construction dumper model"
      />

      {/* Quiet top-left label — zero viewport occlusion */}
      <div className="pointer-events-none absolute top-3.5 left-3.5 z-10 flex items-center gap-2 text-[11px] font-mono text-slate-300 bg-[#0B1726]/85 border border-white/10 rounded-md px-2.5 py-1">
        <span>3D Engineering Model</span>
        <span aria-hidden="true">·</span>
        <span className="text-slate-400">Drag to orbit · Scroll to zoom</span>
      </div>

      {/* Unified Collapsible Bottom Control Dock */}
      <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-10 flex flex-col items-center max-w-[94%]">
        <button
          type="button"
          onClick={() => setControlsCollapsed((v) => !v)}
          className="mb-1.5 inline-flex items-center gap-1.5 rounded-md bg-[#0B1726]/90 border border-white/15 px-2.5 py-1 text-[11px] font-medium text-slate-300 hover:text-white transition-colors"
        >
          {controlsCollapsed ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
          <span>{controlsCollapsed ? 'Show 3D Controls' : 'Hide Controls'}</span>
        </button>

        {!controlsCollapsed && (
          <div className="flex flex-wrap items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-[#0F1E31]/95 px-2.5 py-2 shadow-xl">
            <button
              type="button"
              onClick={() => setBedRaised((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                bedRaised
                  ? 'bg-[#EA580C] text-white'
                  : 'bg-white/10 text-slate-200 hover:bg-white/20'
              }`}
            >
              <ArrowUpFromLine className="h-3.5 w-3.5" />
              <span>{bedRaised ? 'Lower Tipper Bed' : 'Hydraulic Lift'}</span>
            </button>

            <div className="h-4 w-px bg-white/15 mx-0.5 hidden sm:block" />

            {(
              [
                ['threeQuarter', '3/4 View'],
                ['side', 'Side'],
                ['front', 'Front'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => applyCameraPreset(k)}
                className="rounded-lg bg-white/10 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/20 transition-colors whitespace-nowrap"
              >
                {label}
              </button>
            ))}

            <button
              type="button"
              onClick={() => {
                setBedRaised(false);
                setAutoRotate(mode === 'hero');
                applyCameraPreset(mode === 'hero' ? 'hero' : 'threeQuarter');
              }}
              aria-label="Reset camera view"
              className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/20 transition-colors whitespace-nowrap"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Reset</span>
            </button>

            {mode === 'detail' && (
              <>
                <div className="h-4 w-px bg-white/15 mx-0.5 hidden sm:block" />
                <div className="flex items-center gap-1.5 px-1" aria-label="Chassis paint finish">
                  {(
                    [
                      ['amber', '#EA580C', 'Amber'],
                      ['yellow', '#F59E0B', 'Fleet Yellow'],
                      ['white', '#F1F5F9', 'Industrial White'],
                      ['slate', '#475569', 'Slate Grey'],
                    ] as const
                  ).map(([finishKey, hex, title]) => (
                    <button
                      key={finishKey}
                      type="button"
                      title={title}
                      aria-label={`Select ${title} finish`}
                      onClick={() => setActiveFinish(finishKey)}
                      className={`h-4 w-4 rounded-full border transition-transform ${
                        activeFinish === finishKey
                          ? 'scale-110 border-white ring-2 ring-[#EA580C]'
                          : 'border-white/40 hover:scale-105'
                      }`}
                      style={{ backgroundColor: hex }}
                    />
                  ))}
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
