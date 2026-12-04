import * as THREE from 'three';

export interface BridgeMaterialLibrary {
  asphaltRoad: THREE.MeshStandardMaterial;
  asphaltApproach: THREE.MeshStandardMaterial;
  concretePier: THREE.MeshStandardMaterial;
  concreteWetBase: THREE.MeshStandardMaterial;
  steelTowerBlue: THREE.MeshStandardMaterial;
  steelTrussYellow: THREE.MeshStandardMaterial;
  steelDarkCharcoal: THREE.MeshStandardMaterial;
  steelGalvanized: THREE.MeshStandardMaterial;
  steelMachined: THREE.MeshPhysicalMaterial;
  steelBrakeRed: THREE.MeshStandardMaterial;
  pulleyOrange: THREE.MeshStandardMaterial;
  cableWireRope: THREE.MeshStandardMaterial;
  walkwayPlate: THREE.MeshStandardMaterial;
  barrierStripes: THREE.MeshStandardMaterial;
  clearanceSign: THREE.MeshStandardMaterial;
  glassCabin: THREE.MeshPhysicalMaterial;
  glassVehicle: THREE.MeshPhysicalMaterial;
  waterSurface: THREE.ShaderMaterial;
  grassTerrain: THREE.MeshStandardMaterial;
  rockEmbankment: THREE.MeshStandardMaterial;
  promenadeCobble: THREE.MeshStandardMaterial;
  timberWood: THREE.MeshStandardMaterial;
  terracottaRoof: THREE.MeshStandardMaterial;
  containerBump: THREE.CanvasTexture;
  contactShadowMat: THREE.MeshBasicMaterial;
  cableTexture: THREE.CanvasTexture;
  waterBumpTexture: THREE.CanvasTexture;
  dispose: () => void;
}

function makeDeterministicRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function createCanvas(size: number, height = size): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function createAsphaltTextures(maxAniso: number): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const size = 512;
  const [cColor, ctx] = createCanvas(size);
  const [cBump, bCtx] = createCanvas(size);
  const rand = makeDeterministicRandom(4201);

  ctx.fillStyle = '#3a4354';
  ctx.fillRect(0, 0, size, size);

  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  // Rich indigo-slate mineral aggregate speckle
  for (let i = 0; i < 16000; i++) {
    const x = Math.floor(rand() * size);
    const y = Math.floor(rand() * size);
    const r = rand() > 0.84 ? 2 : 1;
    const v = 46 + Math.floor(rand() * 34);
    ctx.fillStyle = `rgb(${v},${v + 7},${v + 18})`;
    ctx.fillRect(x, y, r, r);

    const bv = 80 + Math.floor(rand() * 96);
    bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
    bCtx.fillRect(x, y, r, r);
  }

  // Subtle tire wear polish along both lanes
  const tracks = [size * 0.24, size * 0.36, size * 0.64, size * 0.76];
  for (const ty of tracks) {
    const grad = ctx.createLinearGradient(0, ty - 18, 0, ty + 18);
    grad.addColorStop(0, 'rgba(18,22,30,0)');
    grad.addColorStop(0.5, 'rgba(18,22,30,0.28)');
    grad.addColorStop(1, 'rgba(18,22,30,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, ty - 18, size, 36);
  }

  // Subtle weathered hairline cracks
  ctx.strokeStyle = 'rgba(16,20,28,0.4)';
  ctx.lineWidth = 1.2;
  for (let i = 0; i < 6; i++) {
    let cx = rand() * size;
    let cy = rand() * size;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    for (let s = 0; s < 5; s++) {
      cx += (rand() - 0.5) * 38;
      cy += (rand() - 0.5) * 28;
      ctx.lineTo(cx, cy);
    }
    ctx.stroke();
  }

  // Crisp warm-cream shoulder edge markings
  ctx.fillStyle = 'rgba(255, 252, 240, 0.94)';
  ctx.fillRect(0, size * 0.075, size, 9);
  ctx.fillRect(0, size * 0.925 - 9, size, 9);

  // Vibrant sunlit golden-amber dashed center line
  ctx.fillStyle = 'rgba(255, 212, 64, 0.98)';
  const dashCount = 4;
  const stride = size / dashCount;
  for (let i = 0; i < dashCount; i++) {
    const x0 = i * stride + stride * 0.16;
    const w = stride * 0.56;
    ctx.fillRect(x0, size * 0.5 - 8, w, 16);
  }

  const map = new THREE.CanvasTexture(cColor);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.ClampToEdgeWrapping;
  map.anisotropy = maxAniso;

  const bumpMap = new THREE.CanvasTexture(cBump);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.ClampToEdgeWrapping;
  bumpMap.anisotropy = maxAniso;

  return { map, bumpMap };
}

function createPaintedSteelTextures(
  baseHex: string,
  darkHex: string,
  lightHex: string,
  seed: number,
  maxAniso: number,
): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } {
  const size = 512;
  const [cColor, ctx] = createCanvas(size);
  const [cBump, bCtx] = createCanvas(size);
  const rand = makeDeterministicRandom(seed);

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, size, size);

  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  // Subtle brushed metal & sun-weathered paint micro-grain
  for (let i = 0; i < 5500; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const len = 8 + rand() * 36;
    ctx.fillStyle = rand() > 0.5 ? darkHex : lightHex;
    ctx.globalAlpha = 0.05 + rand() * 0.09;
    ctx.fillRect(x, y, len, 1.5);
  }
  ctx.globalAlpha = 1;

  // Riveted structural plate seams
  ctx.strokeStyle = darkHex;
  ctx.lineWidth = 3;
  ctx.globalAlpha = 0.42;
  ctx.strokeRect(2, 2, size - 4, size / 2 - 4);
  ctx.strokeRect(2, size / 2 + 2, size - 4, size / 2 - 4);
  ctx.globalAlpha = 1;

  bCtx.strokeStyle = '#383838';
  bCtx.lineWidth = 3;
  bCtx.strokeRect(2, 2, size - 4, size / 2 - 4);
  bCtx.strokeRect(2, size / 2 + 2, size - 4, size / 2 - 4);

  // Rivets & subtle weld highlight dots along seams
  for (let rx = 20; rx < size; rx += 30) {
    for (const ry of [14, size / 2 - 14, size / 2 + 14, size - 14]) {
      ctx.fillStyle = darkHex;
      ctx.globalAlpha = 0.4;
      ctx.beginPath();
      ctx.arc(rx + 1.5, ry + 1.5, 4.2, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = lightHex;
      ctx.globalAlpha = 0.42;
      ctx.beginPath();
      ctx.arc(rx, ry, 3.8, 0, Math.PI * 2);
      ctx.fill();

      bCtx.fillStyle = '#e5e5e5';
      bCtx.beginPath();
      bCtx.arc(rx, ry, 4, 0, Math.PI * 2);
      bCtx.fill();
    }
  }
  ctx.globalAlpha = 1;

  const map = new THREE.CanvasTexture(cColor);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = maxAniso;

  const bumpMap = new THREE.CanvasTexture(cBump);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.anisotropy = maxAniso;

  return { map, bumpMap };
}

function createConcreteTextures(maxAniso: number): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const size = 512;
  const [cColor, ctx] = createCanvas(size);
  const [cBump, bCtx] = createCanvas(size);
  const rand = makeDeterministicRandom(9103);

  ctx.fillStyle = '#e2d4bc'; // Warm sun-baked Hyrule travertine concrete
  ctx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  for (let i = 0; i < 9000; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 1.5 + rand() * 3.5;
    const shade = 208 + Math.floor((rand() - 0.5) * 32);
    ctx.fillStyle = `rgb(${shade},${shade - 10},${shade - 26})`;
    ctx.globalAlpha = 0.38;
    ctx.fillRect(x, y, r, r);

    const bShade = 92 + Math.floor(rand() * 84);
    bCtx.fillStyle = `rgb(${bShade},${bShade},${bShade})`;
    bCtx.fillRect(x, y, r, r);
  }
  ctx.globalAlpha = 1;

  for (let i = 0; i < 42; i++) {
    const x = rand() * size;
    const w = 6 + rand() * 18;
    const grad = ctx.createLinearGradient(0, 0, 0, size);
    grad.addColorStop(0, 'rgba(136, 112, 78, 0.22)');
    grad.addColorStop(0.55, 'rgba(136, 112, 78, 0.04)');
    grad.addColorStop(1, 'rgba(42, 112, 66, 0.38)');
    ctx.fillStyle = grad;
    ctx.fillRect(x, 0, w, size);
  }

  for (let y = 0; y < size; y += 128) {
    ctx.fillStyle = 'rgba(65,64,58,0.34)';
    ctx.fillRect(0, y, size, 2);
    bCtx.fillStyle = '#383838';
    bCtx.fillRect(0, y, size, 2);

    for (let x = 64; x < size; x += 128) {
      ctx.fillStyle = 'rgba(55,54,50,0.45)';
      ctx.beginPath();
      ctx.arc(x, y + 64, 4.5, 0, Math.PI * 2);
      ctx.fill();
      bCtx.fillStyle = '#222222';
      bCtx.beginPath();
      bCtx.arc(x, y + 64, 4.5, 0, Math.PI * 2);
      bCtx.fill();
    }
  }

  const map = new THREE.CanvasTexture(cColor);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = maxAniso;

  const bumpMap = new THREE.CanvasTexture(cBump);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.anisotropy = maxAniso;

  return { map, bumpMap };
}

function createCableTexture(maxAniso: number): THREE.CanvasTexture {
  const size = 256;
  const [canvas, ctx] = createCanvas(size);

  ctx.fillStyle = '#55606e';
  ctx.fillRect(0, 0, size, size);

  ctx.lineWidth = 10;
  for (let i = -size; i < size * 2; i += 24) {
    ctx.strokeStyle = '#aeb9c7';
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + size * 0.75, size);
    ctx.stroke();

    ctx.strokeStyle = '#242a32';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(i + 9, 0);
    ctx.lineTo(i + 9 + size * 0.75, size);
    ctx.stroke();
    ctx.lineWidth = 10;
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 18);
  tex.anisotropy = maxAniso;
  return tex;
}

function createCheckerplateTextures(maxAniso: number): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const size = 256;
  const [cColor, ctx] = createCanvas(size);
  const [cBump, bCtx] = createCanvas(size);

  ctx.fillStyle = '#626c78';
  ctx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#686868';
  bCtx.fillRect(0, 0, size, size);

  const step = 32;
  for (let y = 0; y < size; y += step) {
    for (let x = 0; x < size; x += step) {
      const alt = ((x + y) / step) % 2 === 0;
      const cx = x + step / 2;
      const cy = y + step / 2;

      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(alt ? Math.PI / 4 : -Math.PI / 4);
      ctx.fillStyle = '#8b97a6';
      ctx.fillRect(-7, -2.5, 14, 5);
      ctx.restore();

      bCtx.save();
      bCtx.translate(cx, cy);
      bCtx.rotate(alt ? Math.PI / 4 : -Math.PI / 4);
      bCtx.fillStyle = '#e5e5e5';
      bCtx.fillRect(-7, -2.5, 14, 5);
      bCtx.restore();
    }
  }

  const map = new THREE.CanvasTexture(cColor);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(6, 1.5);
  map.anisotropy = maxAniso;

  const bumpMap = new THREE.CanvasTexture(cBump);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(6, 1.5);
  bumpMap.anisotropy = maxAniso;

  return { map, bumpMap };
}

function createBarrierStripeTexture(maxAniso: number): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(256, 64);
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, 256, 64);

  ctx.fillStyle = '#d92d20';
  for (let x = -64; x < 320; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + 32, 0);
    ctx.lineTo(x + 12, 64);
    ctx.lineTo(x - 20, 64);
    ctx.closePath();
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.repeat.set(3, 1);
  tex.anisotropy = maxAniso;
  return tex;
}

function createClearanceSignTexture(maxAniso: number): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(512, 128);
  ctx.fillStyle = '#f5b81d';
  ctx.fillRect(0, 0, 512, 128);

  // Diagonal black hazard chevrons on outer flanks
  ctx.fillStyle = '#181b20';
  for (const sx of [0, 392]) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(sx, 0, 120, 128);
    ctx.clip();
    for (let x = sx - 128; x < sx + 220; x += 36) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + 18, 0);
      ctx.lineTo(x - 16, 128);
      ctx.lineTo(x - 34, 128);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  ctx.strokeStyle = '#181b20';
  ctx.lineWidth = 6;
  ctx.strokeRect(4, 4, 504, 120);

  ctx.fillStyle = '#181b20';
  ctx.font = 'bold 42px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('MAX 5.5m', 256, 66);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

function createWaterBumpTexture(maxAniso: number): THREE.CanvasTexture {
  const size = 512;
  const [canvas, ctx] = createCanvas(size);
  const img = ctx.createImageData(size, size);
  const d = img.data;

  const tau = Math.PI * 2;
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const w1 = Math.sin((u * 4 + v * 2) * tau) * 0.34;
      const w2 = Math.cos((u * 3 - v * 6) * tau) * 0.27;
      const w3 = Math.sin((u * 11 + v * 7) * tau) * 0.19;
      const w4 = Math.cos((u * 17 - v * 13) * tau) * 0.12;
      const w5 = Math.sin((u * 23 + v * 19) * tau) * 0.08;
      const val = Math.floor(
        Math.max(0, Math.min(255, (0.5 + 0.48 * (w1 + w2 + w3 + w4 + w5)) * 255)),
      );
      const idx = (y * size + x) * 4;
      d[idx] = val;
      d[idx + 1] = val;
      d[idx + 2] = val;
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(16, 22);
  tex.anisotropy = maxAniso;
  return tex;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const [canvas, ctx] = createCanvas(size);
  const grad = ctx.createRadialGradient(size / 2, size / 2, 6, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(0,0,0,0.62)');
  grad.addColorStop(0.55, 'rgba(0,0,0,0.28)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createColorfulMeadowTexture(maxAniso: number): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const size = 512;
  const [canvas, ctx] = createCanvas(size);
  const [cBump, bCtx] = createCanvas(size);
  const rand = makeDeterministicRandom(8842);

  // Lush sun-drenched Breath of the Wild emerald-meadow base
  ctx.fillStyle = '#55a62e';
  ctx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#787878';
  bCtx.fillRect(0, 0, size, size);

  // Sweeping sunlit meadow patches (golden chartreuse, rich clover emerald, deep forest shade)
  for (let i = 0; i < 240; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const rx = 20 + rand() * 58;
    const ry = 14 + rand() * 40;
    const tone = rand();
    if (tone < 0.36) {
      ctx.fillStyle = 'rgba(154, 214, 52, 0.36)'; // sunlit golden-lime grass
    } else if (tone < 0.72) {
      ctx.fillStyle = 'rgba(46, 132, 42, 0.30)'; // lush deep clover
    } else {
      ctx.fillStyle = 'rgba(104, 184, 52, 0.32)'; // vibrant Hyrule green
    }
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, rand() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }

  // Painterly wind-swept grass-blade brushstrokes + subtle bump texture
  ctx.lineWidth = 2.0;
  bCtx.lineWidth = 2.0;
  for (let i = 0; i < 4200; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const len = 6 + rand() * 12;
    const tilt = -0.35 + (rand() - 0.5) * 0.35;
    const t = rand();
    ctx.strokeStyle =
      t < 0.35
        ? 'rgba(182, 228, 72, 0.55)'
        : t < 0.7
          ? 'rgba(42, 118, 36, 0.45)'
          : 'rgba(124, 196, 54, 0.5)';
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(tilt) * len, y + Math.sin(tilt) * len);
    ctx.stroke();

    const bv = t < 0.5 ? 175 : 70;
    bCtx.strokeStyle = `rgb(${bv},${bv},${bv})`;
    bCtx.beginPath();
    bCtx.moveTo(x, y);
    bCtx.lineTo(x + Math.cos(tilt) * len, y + Math.sin(tilt) * len);
    bCtx.stroke();
  }

  // Crisp Hyrule wildflowers (poppy crimson, buttercup gold, sky blue, white daisy)
  const flowerColors = ['#ffd938', '#f24b4b', '#4bb8ff', '#fffdf2', '#ff8c42'];
  for (let i = 0; i < 360; i++) {
    const fx = rand() * size;
    const fy = rand() * size;
    ctx.fillStyle = flowerColors[Math.floor(rand() * flowerColors.length)];
    ctx.beginPath();
    ctx.arc(fx, fy, 1.8 + rand() * 1.4, 0, Math.PI * 2);
    ctx.fill();
  }

  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(16, 16);
  map.anisotropy = maxAniso;

  const bumpMap = new THREE.CanvasTexture(cBump);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(16, 16);
  bumpMap.anisotropy = maxAniso;

  return { map, bumpMap };
}

function createQuayStoneTexture(maxAniso: number): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const size = 512;
  const [cColor, ctx] = createCanvas(size);
  const [cBump, bCtx] = createCanvas(size);
  const rand = makeDeterministicRandom(6129);

  // Warm painted sandstone mortar seams between sun-baked Hyrule stone blocks
  ctx.fillStyle = '#756856';
  ctx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#282828';
  bCtx.fillRect(0, 0, size, size);

  const stoneBlocks = ['#e3d1ab', '#d8c296', '#ebdcb9', '#ceb588', '#dcc89e'];
  const rows = 7;
  const rowH = size / rows;
  for (let r = 0; r < rows; r++) {
    const y = r * rowH;
    const offset = (r % 2) * 36;
    let x = -offset;
    while (x < size) {
      const w = 54 + Math.floor(rand() * 38);
      ctx.fillStyle = stoneBlocks[Math.floor(rand() * stoneBlocks.length)];
      ctx.fillRect(x + 3, y + 3, w - 6, rowH - 6);

      // Subtle sunlit upper bevel & warm lower shadow per stone block for painterly depth
      ctx.fillStyle = 'rgba(255, 250, 232, 0.32)';
      ctx.fillRect(x + 3, y + 3, w - 6, 4);
      ctx.fillStyle = 'rgba(92, 72, 46, 0.22)';
      ctx.fillRect(x + 3, y + rowH - 8, w - 6, 5);

      const bVal = 172 + Math.floor(rand() * 64);
      bCtx.fillStyle = `rgb(${bVal},${bVal},${bVal})`;
      bCtx.fillRect(x + 3, y + 3, w - 6, rowH - 6);
      x += w;
    }
  }

  // Lush mossy-emerald & river-teal damp waterline band near bottom edge
  const damp = ctx.createLinearGradient(0, size * 0.62, 0, size);
  damp.addColorStop(0, 'rgba(34, 118, 86, 0)');
  damp.addColorStop(0.65, 'rgba(38, 122, 82, 0.36)');
  damp.addColorStop(1, 'rgba(26, 98, 92, 0.58)');
  ctx.fillStyle = damp;
  ctx.fillRect(0, size * 0.62, size, size * 0.38);

  const map = new THREE.CanvasTexture(cColor);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.ClampToEdgeWrapping;
  map.repeat.set(28, 1);
  map.anisotropy = maxAniso;

  const bumpMap = new THREE.CanvasTexture(cBump);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.ClampToEdgeWrapping;
  bumpMap.repeat.set(28, 1);
  bumpMap.anisotropy = maxAniso;

  return { map, bumpMap };
}

function createCobbleTexture(maxAniso: number): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const size = 256;
  const [cColor, ctx] = createCanvas(size);
  const [cBump, bCtx] = createCanvas(size);
  const rand = makeDeterministicRandom(5109);

  ctx.fillStyle = '#8b8274';
  ctx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#404040';
  bCtx.fillRect(0, 0, size, size);

  const step = 16;
  for (let y = 0; y < size; y += step) {
    const off = ((y / step) % 2) * 8;
    for (let x = -8; x < size; x += step) {
      const v = 164 + Math.floor((rand() - 0.5) * 34);
      ctx.fillStyle = `rgb(${v + 8},${v + 2},${v - 10})`;
      ctx.fillRect(x + off + 1.5, y + 1.5, step - 3, step - 3);
      bCtx.fillStyle = '#d4d4d4';
      bCtx.fillRect(x + off + 1.5, y + 1.5, step - 3, step - 3);
    }
  }

  const map = new THREE.CanvasTexture(cColor);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(2, 42);
  map.anisotropy = maxAniso;

  const bumpMap = new THREE.CanvasTexture(cBump);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(2, 42);
  bumpMap.anisotropy = maxAniso;

  return { map, bumpMap };
}

function createCorrugatedBumpTexture(maxAniso: number): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(256, 64);
  for (let x = 0; x < 256; x++) {
    const v = Math.floor(128 + 110 * Math.sin((x / 256) * Math.PI * 2 * 16));
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(x, 0, 1, 64);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAniso;
  return tex;
}

export function createBridgeMaterials(
  renderer: THREE.WebGLRenderer,
  isSoftwareGl: boolean,
): BridgeMaterialLibrary {
  const maxAniso = isSoftwareGl ? 1 : Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const textures: THREE.Texture[] = [];
  const materials: THREE.Material[] = [];

  const trackTex = <T extends THREE.Texture>(t: T): T => {
    textures.push(t);
    return t;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  const asphalt = createAsphaltTextures(maxAniso);
  trackTex(asphalt.map);
  trackTex(asphalt.bumpMap);

  const asphaltApproachMap = trackTex(asphalt.map.clone());
  asphaltApproachMap.needsUpdate = true;
  asphaltApproachMap.repeat.set(4.5, 1);
  const asphaltApproachBump = trackTex(asphalt.bumpMap.clone());
  asphaltApproachBump.needsUpdate = true;
  asphaltApproachBump.repeat.set(4.5, 1);

  asphalt.map.repeat.set(1.15, 1);
  asphalt.bumpMap.repeat.set(1.15, 1);

  const concrete = createConcreteTextures(maxAniso);
  trackTex(concrete.map);
  trackTex(concrete.bumpMap);
  concrete.map.repeat.set(2, 2);
  concrete.bumpMap.repeat.set(2, 2);

  // Heroic BotW saturated cobalt-azure structural steel towers
  const blueSteel = createPaintedSteelTextures('#1f6cd4', '#103b82', '#6cb2ff', 1101, maxAniso);
  trackTex(blueSteel.map);
  trackTex(blueSteel.bumpMap);

  // Saturated sunlit marigold-gold trusses & guardrails
  const yellowSteel = createPaintedSteelTextures('#f7bc14', '#b57905', '#ffe470', 2202, maxAniso);
  trackTex(yellowSteel.map);
  trackTex(yellowSteel.bumpMap);

  // Vibrant vermilion-tangerine sheaves & winch flywheels
  const orangePulley = createPaintedSteelTextures('#f25c19', '#a83308', '#ff9c59', 3303, maxAniso);
  trackTex(orangePulley.map);
  trackTex(orangePulley.bumpMap);

  const cableTexture = trackTex(createCableTexture(maxAniso));
  const checker = createCheckerplateTextures(maxAniso);
  trackTex(checker.map);
  trackTex(checker.bumpMap);

  const barrierTex = trackTex(createBarrierStripeTexture(maxAniso));
  const clearanceTex = trackTex(createClearanceSignTexture(maxAniso));
  const waterBumpTexture = trackTex(createWaterBumpTexture(maxAniso));
  const contactShadowTex = trackTex(createContactShadowTexture());
  const grass = createColorfulMeadowTexture(maxAniso);
  trackTex(grass.map);
  trackTex(grass.bumpMap);
  const quayStone = createQuayStoneTexture(maxAniso);
  trackTex(quayStone.map);
  trackTex(quayStone.bumpMap);
  const cobble = createCobbleTexture(maxAniso);
  trackTex(cobble.map);
  trackTex(cobble.bumpMap);
  const containerBump = trackTex(createCorrugatedBumpTexture(maxAniso));

  const asphaltRoad = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: asphalt.map,
      bumpMap: asphalt.bumpMap,
      bumpScale: 0.045,
      roughness: 0.84,
      metalness: 0.05,
    }),
  );

  const asphaltApproach = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: asphaltApproachMap,
      bumpMap: asphaltApproachBump,
      bumpScale: 0.045,
      roughness: 0.84,
      metalness: 0.05,
    }),
  );

  const concretePier = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: concrete.map,
      bumpMap: concrete.bumpMap,
      bumpScale: 0.065,
      roughness: 0.88,
      metalness: 0.03,
    }),
  );

  const concreteWetBase = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x4b8064,
      map: concrete.map,
      bumpMap: concrete.bumpMap,
      bumpScale: 0.06,
      roughness: 0.48,
      metalness: 0.04,
    }),
  );

  const steelTowerBlue = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: blueSteel.map,
      bumpMap: blueSteel.bumpMap,
      bumpScale: 0.026,
      roughness: 0.36,
      metalness: 0.28,
    }),
  );

  const steelTrussYellow = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: yellowSteel.map,
      bumpMap: yellowSteel.bumpMap,
      bumpScale: 0.022,
      roughness: 0.34,
      metalness: 0.22,
    }),
  );

  const steelDarkCharcoal = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x263147,
      roughness: 0.46,
      metalness: 0.46,
    }),
  );

  const steelGalvanized = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xc2d0e0,
      roughness: 0.34,
      metalness: 0.62,
    }),
  );

  const steelMachined = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0xe3ebf5,
      roughness: 0.2,
      metalness: 0.78,
      clearcoat: 0.35,
    }),
  );

  const steelBrakeRed = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xe62e36,
      roughness: 0.32,
      metalness: 0.32,
    }),
  );

  const pulleyOrange = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: orangePulley.map,
      bumpMap: orangePulley.bumpMap,
      bumpScale: 0.022,
      roughness: 0.34,
      metalness: 0.32,
    }),
  );

  const cableWireRope = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: cableTexture,
      bumpMap: cableTexture,
      bumpScale: 0.032,
      roughness: 0.34,
      metalness: 0.65,
    }),
  );

  const walkwayPlate = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xdbe3ed,
      map: checker.map,
      bumpMap: checker.bumpMap,
      bumpScale: 0.035,
      roughness: 0.52,
      metalness: 0.35,
    }),
  );

  const barrierStripes = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: barrierTex,
      roughness: 0.32,
      metalness: 0.1,
    }),
  );

  const clearanceSign = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: clearanceTex,
      roughness: 0.36,
      metalness: 0.14,
    }),
  );

  const glassCabin = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0x8ad8ff,
      roughness: 0.08,
      metalness: 0.14,
      transparent: true,
      opacity: 0.48,
      clearcoat: 1.0,
      depthWrite: false,
    }),
  );

  const glassVehicle = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0x2d4363,
      roughness: 0.09,
      metalness: 0.22,
      clearcoat: 0.9,
      clearcoatRoughness: 0.08,
    }),
  );

  // Vibrant Breath-of-the-Wild sunlit river water shader (deep cerulean-turquoise, stylized cel caustics,
  // sparkling sun glints, animated quay/pier foam, and crystal-clear interior with boundary-only thick mist!)
  const waterSurface = trackMat(
    new THREE.ShaderMaterial({
      fog: false,
      uniforms: {
        uTime: { value: 0 },
        uDeepColor: { value: new THREE.Color(0x0b72b5) },
        uMidColor: { value: new THREE.Color(0x18bce0) },
        uCrestColor: { value: new THREE.Color(0x74f5f2) },
        uFoamColor: { value: new THREE.Color(0xfcffff) },
        uFogColor: { value: new THREE.Color(0xd9eefb) },
        uFogNear: { value: 120.0 },
        uFogFar: { value: 185.0 },
        uFogWorldXNear: { value: 36.0 },
        uFogWorldXFar: { value: 53.0 },
        uFogWorldZNear: { value: 35.0 },
        uFogWorldZFar: { value: 53.0 },
      },
      vertexShader: `
        uniform float uTime;
        varying vec3 vWorldPos;
        varying float vWaveH;
        varying float vFogDepth;

        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          float w1 = sin(wp.z * 0.42 - uTime * 2.1 + wp.x * 0.25) * 0.068;
          float w2 = cos(wp.x * 0.68 + uTime * 1.65 - wp.z * 0.34) * 0.046;
          float w3 = sin((wp.x + wp.z) * 0.95 - uTime * 2.8) * 0.025;
          wp.y += w1 + w2 + w3;
          vWaveH = w1 + w2 + w3;
          vWorldPos = wp.xyz;

          vec4 mvPos = viewMatrix * wp;
          vFogDepth = -mvPos.z;
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform vec3 uDeepColor;
        uniform vec3 uMidColor;
        uniform vec3 uCrestColor;
        uniform vec3 uFoamColor;
        uniform vec3 uFogColor;
        uniform float uFogNear;
        uniform float uFogFar;
        uniform float uFogWorldXNear;
        uniform float uFogWorldXFar;
        uniform float uFogWorldZNear;
        uniform float uFogWorldZFar;

        varying vec3 vWorldPos;
        varying float vWaveH;
        varying float vFogDepth;

        void main() {
          vec2 p = vWorldPos.xz;

          // Multi-layer flowing stylized ripples & Wind-Waker/BotW caustic rings
          float flowZ = p.y - uTime * 2.5;
          float r1 = sin(p.x * 1.05 + sin(flowZ * 0.55) * 1.6) * cos(flowZ * 0.82 + p.x * 0.35);
          float r2 = sin(p.x * 1.9 - flowZ * 1.15 + uTime * 0.8) * sin(flowZ * 1.35 + p.x * 0.9);
          float ripple = r1 * 0.55 + r2 * 0.45;

          // Jewel cobalt-cerulean center channel brightening into sunlit turquoise shallows
          float shoreRatio = smoothstep(5.0, 15.2, abs(p.x));
          vec3 col = mix(uDeepColor, uMidColor, clamp(shoreRatio * 0.78 + (vWaveH * 4.8 + 0.38), 0.0, 1.0));

          // Stylized stepped aqua wave bands (cel-water sheen)
          float causticBand = smoothstep(0.30, 0.44, ripple);
          col = mix(col, uCrestColor, causticBand * 0.52);

          // Crisp sunlit white wave glints dancing downstream
          float sparkle = smoothstep(0.66, 0.74, ripple + vWaveH * 2.3);
          col = mix(col, uFoamColor, sparkle * 0.78);

          // Animated cartoon shoreline foam lapping gently against both sandstone quay walls (|x| ~ 15.65)
          float quayDist = max(0.0, 15.65 - abs(p.x));
          float shoreWave = 0.56 + 0.28 * sin(p.y * 0.9 - uTime * 2.8) + 0.14 * cos(p.y * 2.1 + uTime * 1.9);
          float shoreFoam = 1.0 - smoothstep(shoreWave - 0.14, shoreWave + 0.14, quayDist);
          float shoreLine2 = smoothstep(shoreWave + 0.46, shoreWave + 0.62, quayDist) *
                             (1.0 - smoothstep(shoreWave + 0.62, shoreWave + 0.82, quayDist));

          // Animated foam collar around both concrete bridge piers (center at |x| = 14.0, |z| <= 7.8)
          vec2 pierDelta = vec2(abs(p.x) - 14.0, p.y);
          vec2 pierBox = max(abs(pierDelta) - vec2(3.15, 6.4), 0.0);
          float pierDist = length(pierBox);
          float pierWave = 0.48 + 0.18 * sin((p.x + p.y) * 1.5 - uTime * 3.1);
          float pierFoam = 1.0 - smoothstep(pierWave - 0.12, pierWave + 0.12, pierDist);

          float totalFoam = clamp(max(max(shoreFoam, shoreLine2 * 0.58), pierFoam), 0.0, 1.0);
          col = mix(col, uFoamColor, totalFoam * 0.94);

          // Perimeter-only superellipse thick fog wall (strict GLSL ES safe, zero pow(0) UB)
          float depthFog = smoothstep(uFogNear, uFogFar, vFogDepth);
          float nx = abs(vWorldPos.x) / max(1.0, uFogWorldXFar);
          float nz = abs(vWorldPos.z) / max(1.0, uFogWorldZFar);
          float nx2 = nx * nx;
          float nz2 = nz * nz;
          float edgeMetric = sqrt(sqrt(max(0.0, nx2 * nx2 + nz2 * nz2)));
          float innerRatio = min(uFogWorldXNear / max(1.0, uFogWorldXFar), uFogWorldZNear / max(1.0, uFogWorldZFar));
          float bf = smoothstep(innerRatio, 0.98, edgeMetric);
          float boundaryFog = bf * (1.15 - 0.15 * bf);
          float fogFactor = clamp(max(depthFog, boundaryFog), 0.0, 1.0);

          gl_FragColor = vec4(mix(col, uFogColor, fogFactor), 1.0);
        }
      `,
    }),
  );

  const grassTerrain = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: grass.map,
      bumpMap: grass.bumpMap,
      bumpScale: 0.08,
      roughness: 0.9,
      metalness: 0.02,
    }),
  );

  const rockEmbankment = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: quayStone.map,
      bumpMap: quayStone.bumpMap,
      bumpScale: 0.15,
      roughness: 0.88,
      metalness: 0.04,
    }),
  );

  const promenadeCobble = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: cobble.map,
      bumpMap: cobble.bumpMap,
      bumpScale: 0.07,
      roughness: 0.86,
      metalness: 0.03,
    }),
  );

  const timberWood = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x8a5a36,
      roughness: 0.84,
      metalness: 0.04,
    }),
  );

  const terracottaRoof = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xc25438,
      bumpMap: containerBump,
      bumpScale: 0.06,
      roughness: 0.72,
      metalness: 0.06,
    }),
  );

  const contactShadowMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: contactShadowTex,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
    }),
  );

  return {
    asphaltRoad,
    asphaltApproach,
    concretePier,
    concreteWetBase,
    steelTowerBlue,
    steelTrussYellow,
    steelDarkCharcoal,
    steelGalvanized,
    steelMachined,
    steelBrakeRed,
    pulleyOrange,
    cableWireRope,
    walkwayPlate,
    barrierStripes,
    clearanceSign,
    glassCabin,
    glassVehicle,
    waterSurface,
    grassTerrain,
    rockEmbankment,
    promenadeCobble,
    timberWood,
    terracottaRoof,
    containerBump,
    contactShadowMat,
    cableTexture,
    waterBumpTexture,
    dispose: () => {
      textures.forEach((t) => t.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}
