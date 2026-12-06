import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { VRM, VRMLoaderPlugin, VRMUtils } from '@pixiv/three-vrm';
import type { StickPose } from '../schemas/storyboard';
import type { SynthesizedScene } from '../types';
import type { ThemePalette } from './motionFx';

export type AnimePalette = ThemePalette;

interface ProceduralAnimeRig {
  root: THREE.Group;
  headGroup: THREE.Group;
  leftEye: THREE.Group;
  rightEye: THREE.Group;
  mouth: THREE.Mesh;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  hairAccentMat: THREE.MeshToonMaterial;
  eyeIrisMat: THREE.MeshBasicMaterial;
  torsoAccentMat: THREE.MeshToonMaterial;
}

let sharedRenderer: THREE.WebGLRenderer | null = null;
let sharedScene: THREE.Scene | null = null;
let sharedCamera: THREE.PerspectiveCamera | null = null;
let proceduralRig: ProceduralAnimeRig | null = null;
let webglUnavailable = false;
let lastVrmUpdateTime = 0;

const vrmCache = new Map<string, VRM>();
const vrmLoadingPromises = new Map<string, Promise<VRM | null>>();

function ensureWebGLRig(): {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  rig: ProceduralAnimeRig;
} | null {
  if (webglUnavailable || typeof document === 'undefined') return null;

  if (!sharedRenderer || !sharedScene || !sharedCamera || !proceduralRig) {
    try {
      const renderer = new THREE.WebGLRenderer({
        alpha: true,
        antialias: true,
        preserveDrawingBuffer: true,
      });
      renderer.setPixelRatio(1);
      renderer.outputColorSpace = THREE.SRGBColorSpace;

      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 30);
      camera.position.set(0, 1.32, 3.1);
      camera.lookAt(0, 1.24, 0);

      // Anime key + rim + ambient lighting
      const ambient = new THREE.AmbientLight(0xffffff, 0.85);
      const keyLight = new THREE.DirectionalLight(0xffffff, 1.35);
      keyLight.position.set(1.8, 2.8, 2.5);
      const rimLight = new THREE.DirectionalLight(0x93c5fd, 0.75);
      rimLight.position.set(-2.0, 1.5, -1.8);
      scene.add(ambient, keyLight, rimLight);

      const rig = buildProceduralAnimeRig();
      scene.add(rig.root);

      sharedRenderer = renderer;
      sharedScene = scene;
      sharedCamera = camera;
      proceduralRig = rig;
    } catch {
      webglUnavailable = true;
      return null;
    }
  }

  return {
    renderer: sharedRenderer,
    scene: sharedScene,
    camera: sharedCamera,
    rig: proceduralRig,
  };
}

function addOutline(mesh: THREE.Mesh, thickness = 1.045, color = 0x111827): void {
  const outline = new THREE.Mesh(
    mesh.geometry,
    new THREE.MeshBasicMaterial({ color, side: THREE.BackSide })
  );
  outline.scale.setScalar(thickness);
  mesh.add(outline);
}

function buildProceduralAnimeRig(): ProceduralAnimeRig {
  const root = new THREE.Group();

  const skinMat = new THREE.MeshToonMaterial({ color: 0xffe4d6 });
  const hairAccentMat = new THREE.MeshToonMaterial({ color: 0x38bdf8 });
  const jacketMat = new THREE.MeshToonMaterial({ color: 0x1e293b });
  const torsoAccentMat = new THREE.MeshToonMaterial({ color: 0xf43f5e });
  const eyeIrisMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
  const whiteMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const darkMat = new THREE.MeshBasicMaterial({ color: 0x0f172a });

  // Torso
  const torsoGeo = new THREE.CylinderGeometry(0.24, 0.3, 0.72, 18);
  const torso = new THREE.Mesh(torsoGeo, jacketMat);
  torso.position.set(0, 0.78, 0);
  addOutline(torso, 1.04);
  root.add(torso);

  // Scarf / collar accent
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.045, 10, 20), torsoAccentMat);
  collar.rotation.x = Math.PI / 2;
  collar.position.set(0, 1.12, 0.02);
  addOutline(collar, 1.06);
  root.add(collar);

  // Neck
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.075, 0.14, 12), skinMat);
  neck.position.set(0, 1.19, 0);
  root.add(neck);

  // Head Group
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 1.44, 0);
  root.add(headGroup);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.26, 24, 24), skinMat);
  head.scale.set(1, 1.06, 0.94);
  addOutline(head, 1.045);
  headGroup.add(head);

  // Stylized Anime Hair Cap + Side Locks + Ahoge
  const hairCap = new THREE.Mesh(
    new THREE.SphereGeometry(0.278, 22, 20, 0, Math.PI * 2, 0, Math.PI * 0.62),
    hairAccentMat
  );
  hairCap.rotation.x = -0.22;
  hairCap.position.set(0, 0.03, -0.02);
  addOutline(hairCap, 1.04);
  headGroup.add(hairCap);

  // Front bangs (3 stylized spikes)
  const bangGeo = new THREE.ConeGeometry(0.065, 0.22, 8);
  [-0.1, 0, 0.1].forEach((bx, idx) => {
    const bang = new THREE.Mesh(bangGeo, hairAccentMat);
    bang.position.set(bx, 0.11 - (idx === 1 ? 0.02 : 0), 0.23);
    bang.rotation.x = Math.PI * 0.92;
    bang.rotation.z = bx * -0.8;
    addOutline(bang, 1.05);
    headGroup.add(bang);
  });

  // Side locks
  [-0.24, 0.24].forEach((sx) => {
    const sideLock = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.34, 8), hairAccentMat);
    sideLock.position.set(sx, -0.05, 0.07);
    sideLock.rotation.x = Math.PI;
    sideLock.rotation.z = sx > 0 ? 0.15 : -0.15;
    addOutline(sideLock, 1.05);
    headGroup.add(sideLock);
  });

  // Anime Eyes
  const createEye = (xOffset: number) => {
    const eyeGroup = new THREE.Group();
    eyeGroup.position.set(xOffset, -0.01, 0.235);

    const sclera = new THREE.Mesh(new THREE.PlaneGeometry(0.088, 0.092), whiteMat);
    const iris = new THREE.Mesh(new THREE.CircleGeometry(0.034, 16), eyeIrisMat);
    iris.position.z = 0.002;
    const pupil = new THREE.Mesh(new THREE.CircleGeometry(0.017, 14), darkMat);
    pupil.position.z = 0.004;
    const highlight = new THREE.Mesh(new THREE.CircleGeometry(0.011, 10), whiteMat);
    highlight.position.set(0.014, 0.016, 0.006);
    const lash = new THREE.Mesh(new THREE.PlaneGeometry(0.096, 0.018), darkMat);
    lash.position.set(0, 0.044, 0.005);

    eyeGroup.add(sclera, iris, pupil, highlight, lash);
    return eyeGroup;
  };

  const leftEye = createEye(-0.095);
  const rightEye = createEye(0.095);
  headGroup.add(leftEye, rightEye);

  // Anime Mouth
  const mouth = new THREE.Mesh(
    new THREE.CircleGeometry(0.034, 16),
    new THREE.MeshBasicMaterial({ color: 0xe11d48 })
  );
  mouth.position.set(0, -0.13, 0.242);
  mouth.scale.set(1.2, 0.25, 1);
  headGroup.add(mouth);

  // Arms
  const createArm = (side: -1 | 1) => {
    const armPivot = new THREE.Group();
    armPivot.position.set(side * 0.28, 1.06, 0);
    const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.05, 0.44, 12), jacketMat);
    upper.position.set(0, -0.22, 0);
    addOutline(upper, 1.06);
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.055, 12, 12), skinMat);
    hand.position.set(0, -0.46, 0);
    addOutline(hand, 1.06);
    armPivot.add(upper, hand);
    return armPivot;
  };

  const leftArm = createArm(-1);
  const rightArm = createArm(1);
  root.add(leftArm, rightArm);

  return {
    root,
    headGroup,
    leftEye,
    rightEye,
    mouth,
    leftArm,
    rightArm,
    hairAccentMat,
    eyeIrisMat,
    torsoAccentMat,
  };
}

/**
 * Preload a user-uploaded .vrm file into the Three-VRM cache.
 */
export async function preloadVrmAsset(blobUrl: string): Promise<VRM | null> {
  if (vrmCache.has(blobUrl)) return vrmCache.get(blobUrl)!;
  if (vrmLoadingPromises.has(blobUrl)) return vrmLoadingPromises.get(blobUrl)!;

  const promise = (async (): Promise<VRM | null> => {
    try {
      const loader = new GLTFLoader();
      loader.register((parser) => new VRMLoaderPlugin(parser));
      const gltf = await loader.loadAsync(blobUrl);
      const vrm = gltf.userData.vrm as VRM | undefined;
      if (!vrm) return null;
      VRMUtils.removeUnnecessaryVertices(gltf.scene);
      VRMUtils.combineSkeletons(gltf.scene);
      vrm.scene.rotation.y = Math.PI; // Face camera
      vrmCache.set(blobUrl, vrm);
      return vrm;
    } catch {
      return null;
    } finally {
      vrmLoadingPromises.delete(blobUrl);
    }
  })();

  vrmLoadingPromises.set(blobUrl, promise);
  return promise;
}

function applyPoseToProceduralRig(
  rig: ProceduralAnimeRig,
  pose: StickPose,
  timeSec: number,
  audioEnergy: number,
  palette: AnimePalette
) {
  rig.hairAccentMat.color.set(palette.accent);
  rig.eyeIrisMat.color.set(palette.accent);
  rig.torsoAccentMat.color.set(palette.accent);

  const bob =
    pose === 'celebrate'
      ? Math.abs(Math.sin(timeSec * 5.2)) * 0.07
      : pose === 'walk'
        ? Math.abs(Math.sin(timeSec * 6.0)) * 0.04
        : Math.sin(timeSec * 2.2) * 0.015;

  rig.root.position.y = bob;
  rig.root.rotation.y = Math.sin(timeSec * 1.1) * 0.08;

  rig.headGroup.rotation.z =
    pose === 'think' ? 0.14 : pose === 'shock' ? Math.sin(timeSec * 24) * 0.05 : Math.sin(timeSec * 1.5) * 0.04;
  rig.headGroup.rotation.x = Math.sin(timeSec * 2.1) * 0.04 + audioEnergy * -0.05;

  // Blink cycle every ~3.2s
  const blinkCycle = timeSec % 3.2;
  const eyeScaleY = blinkCycle > 3.06 ? 0.08 : pose === 'shock' ? 1.18 : 1.0;
  rig.leftEye.scale.y = eyeScaleY;
  rig.rightEye.scale.y = eyeScaleY;

  // Mouth lip-sync
  const mouthOpen = Math.min(1, audioEnergy * 2.4);
  rig.mouth.scale.set(
    pose === 'celebrate' ? 1.35 : 1.1,
    0.22 + mouthOpen * (pose === 'shock' ? 1.25 : 0.95),
    1
  );

  // Arms by pose
  if (pose === 'celebrate') {
    rig.leftArm.rotation.z = -2.4 + Math.sin(timeSec * 6) * 0.25;
    rig.rightArm.rotation.z = 2.4 - Math.sin(timeSec * 6) * 0.25;
    rig.leftArm.rotation.x = 0;
    rig.rightArm.rotation.x = 0;
  } else if (pose === 'point') {
    rig.leftArm.rotation.z = -0.25;
    rig.rightArm.rotation.z = 1.35;
    rig.rightArm.rotation.x = -0.35 + Math.sin(timeSec * 3.5) * 0.08;
    rig.leftArm.rotation.x = 0;
  } else if (pose === 'think') {
    rig.leftArm.rotation.z = -0.22;
    rig.rightArm.rotation.z = 0.7;
    rig.rightArm.rotation.x = -1.1;
    rig.leftArm.rotation.x = 0;
  } else if (pose === 'walk') {
    rig.leftArm.rotation.x = Math.sin(timeSec * 6) * 0.45;
    rig.rightArm.rotation.x = -Math.sin(timeSec * 6) * 0.45;
    rig.leftArm.rotation.z = -0.18;
    rig.rightArm.rotation.z = 0.18;
  } else if (pose === 'shock') {
    rig.leftArm.rotation.z = -1.25;
    rig.rightArm.rotation.z = 1.25;
    rig.leftArm.rotation.x = -0.4;
    rig.rightArm.rotation.x = -0.4;
  } else {
    // explain
    rig.leftArm.rotation.z = -0.35 - Math.sin(timeSec * 3.2) * 0.15;
    rig.rightArm.rotation.z = 0.35 + Math.cos(timeSec * 3.2) * 0.15;
    rig.leftArm.rotation.x = -0.25 - audioEnergy * 0.35;
    rig.rightArm.rotation.x = -0.25 - audioEnergy * 0.35;
  }
}

function applyPoseToLoadedVrm(vrm: VRM, pose: StickPose, timeSec: number, audioEnergy: number) {
  const humanoid = vrm.humanoid;
  if (humanoid) {
    const head = humanoid.getNormalizedBoneNode('head');
    const spine = humanoid.getNormalizedBoneNode('spine');
    const leftUpperArm = humanoid.getNormalizedBoneNode('leftUpperArm');
    const rightUpperArm = humanoid.getNormalizedBoneNode('rightUpperArm');

    if (head) {
      head.rotation.z = pose === 'think' ? 0.14 : Math.sin(timeSec * 1.4) * 0.04;
      head.rotation.x = Math.sin(timeSec * 2.0) * 0.04 - audioEnergy * 0.06;
    }
    if (spine) {
      spine.rotation.y = Math.sin(timeSec * 1.1) * 0.06;
    }
    if (leftUpperArm && rightUpperArm) {
      if (pose === 'celebrate') {
        leftUpperArm.rotation.z = 1.1 + Math.sin(timeSec * 6) * 0.2;
        rightUpperArm.rotation.z = -1.1 - Math.sin(timeSec * 6) * 0.2;
      } else if (pose === 'point') {
        leftUpperArm.rotation.z = 1.15;
        rightUpperArm.rotation.z = -0.35;
        rightUpperArm.rotation.x = -0.4;
      } else {
        leftUpperArm.rotation.z = 1.15 + Math.sin(timeSec * 2.5) * 0.1;
        rightUpperArm.rotation.z = -1.15 - Math.cos(timeSec * 2.5) * 0.1;
      }
    }
  }

  if (vrm.expressionManager) {
    const blinkCycle = timeSec % 3.2;
    vrm.expressionManager.setValue('blink', blinkCycle > 3.06 ? 1 : 0);
    vrm.expressionManager.setValue('aa', Math.min(1, audioEnergy * 2.2));
    vrm.expressionManager.setValue('happy', pose === 'celebrate' ? 0.85 : 0.15);
    vrm.expressionManager.setValue('surprised', pose === 'shock' ? 0.9 : 0);
  }

  const dt = Math.min(0.05, Math.max(0.001, Math.abs(timeSec - lastVrmUpdateTime) || 1 / 30));
  lastVrmUpdateTime = timeSec;
  vrm.update(dt);
}

function draw2DAnimeFallback(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  pose: StickPose,
  timeSec: number,
  audioEnergy: number,
  palette: AnimePalette
) {
  const s = size / 360;
  const bob = Math.sin(timeSec * 2.4) * 5 * s;
  const blink = timeSec % 3.2 > 3.06;

  ctx.save();
  ctx.translate(x, y + bob);

  // Back hair silhouette
  ctx.fillStyle = palette.accent;
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 3 * s;
  ctx.beginPath();
  ctx.arc(0, -45 * s, 68 * s, Math.PI * 0.85, Math.PI * 2.15);
  ctx.lineTo(72 * s, 40 * s);
  ctx.lineTo(-72 * s, 40 * s);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Body / Jacket
  ctx.fillStyle = '#1e293b';
  ctx.beginPath();
  ctx.roundRect(-54 * s, 26 * s, 108 * s, 120 * s, 24 * s);
  ctx.fill();
  ctx.stroke();

  // Face
  ctx.fillStyle = '#ffe4d6';
  ctx.beginPath();
  ctx.arc(0, -35 * s, 54 * s, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Anime Eyes
  [-22 * s, 22 * s].forEach((ex) => {
    if (blink) {
      ctx.beginPath();
      ctx.moveTo(ex - 10 * s, -36 * s);
      ctx.lineTo(ex + 10 * s, -36 * s);
      ctx.stroke();
    } else {
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.ellipse(ex, -36 * s, 11 * s, 13 * s, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = palette.accent;
      ctx.beginPath();
      ctx.arc(ex, -35 * s, 7 * s, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(ex + 3 * s, -39 * s, 2.8 * s, 0, Math.PI * 2);
      ctx.fill();
    }
  });

  // Mouth
  const open = Math.min(1, audioEnergy * 2.3) * 10 * s;
  ctx.fillStyle = '#e11d48';
  ctx.beginPath();
  ctx.ellipse(0, -8 * s, pose === 'celebrate' ? 12 * s : 8 * s, Math.max(2.5 * s, open), 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

export function drawAnimeVrmScene(
  ctx: CanvasRenderingContext2D,
  scene: SynthesizedScene,
  width: number,
  height: number,
  progress: number,
  palette: AnimePalette,
  timeSec: number,
  audioEnergy: number
): void {
  const isPortrait = height > width;
  const pose: StickPose = scene.stickPose || 'explain';

  // Subtle radial anime spotlight behind avatar
  const cx = isPortrait ? width * 0.5 : width * 0.34;
  const cy = isPortrait ? height * 0.42 : height * 0.54;
  const spotR = Math.min(width, height) * 0.42;

  ctx.save();
  const rad = ctx.createRadialGradient(cx, cy, 10, cx, cy, spotR);
  rad.addColorStop(0, palette.accent + '44');
  rad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = rad;
  ctx.beginPath();
  ctx.arc(cx, cy, spotR, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  const renderSize = Math.round(Math.min(width, height) * (isPortrait ? 0.56 : 0.72));
  const gl = ensureWebGLRig();

  if (gl) {
    gl.renderer.setSize(renderSize, renderSize, false);
    gl.camera.aspect = 1;
    gl.camera.updateProjectionMatrix();

    const customVrmUrl = scene.customAsset?.kind === 'vrm' ? scene.customAsset.blobUrl : undefined;
    const loadedVrm = customVrmUrl ? vrmCache.get(customVrmUrl) : undefined;
    if (customVrmUrl && !loadedVrm && !vrmLoadingPromises.has(customVrmUrl)) {
      void preloadVrmAsset(customVrmUrl);
    }

    if (loadedVrm) {
      gl.rig.root.visible = false;
      if (!loadedVrm.scene.parent) {
        gl.scene.add(loadedVrm.scene);
      }
      loadedVrm.scene.visible = true;
      applyPoseToLoadedVrm(loadedVrm, pose, timeSec, audioEnergy);
      gl.renderer.render(gl.scene, gl.camera);
      loadedVrm.scene.visible = false;
    } else {
      gl.rig.root.visible = true;
      applyPoseToProceduralRig(gl.rig, pose, timeSec, audioEnergy, palette);
      gl.renderer.render(gl.scene, gl.camera);
    }

    ctx.drawImage(
      gl.renderer.domElement,
      cx - renderSize / 2,
      cy - renderSize / 2,
      renderSize,
      renderSize
    );
  } else {
    draw2DAnimeFallback(ctx, cx, cy, renderSize, pose, timeSec, audioEnergy, palette);
  }

  // Anime Dialogue / Visual Callout Cards
  const cards = scene.visualElements.slice(0, 4);
  const startX = isPortrait ? width * 0.1 : width * 0.58;
  const cardW = isPortrait ? width * 0.8 : width * 0.34;
  const startY = isPortrait ? height * 0.68 : height * 0.27;
  const gap = isPortrait ? 52 : 72;

  cards.forEach((label, idx) => {
    const enter = Math.min(1, Math.max(0, (progress - idx * 0.12) / 0.25));
    if (enter <= 0.01) return;
    const y = startY + idx * gap + (1 - enter) * 14;

    ctx.save();
    ctx.globalAlpha = enter;
    ctx.fillStyle = palette.cardBg;
    ctx.strokeStyle = palette.accent;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.roundRect(startX, y, cardW, isPortrait ? 42 : 54, 12);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = palette.accent;
    ctx.beginPath();
    ctx.arc(startX + 18, y + (isPortrait ? 21 : 27), 5, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = palette.text;
    ctx.font = `700 ${isPortrait ? 15 : 17}px "Space Grotesk", "Inter", sans-serif`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, startX + 34, y + (isPortrait ? 21 : 27), cardW - 48);
    ctx.restore();
  });
}
