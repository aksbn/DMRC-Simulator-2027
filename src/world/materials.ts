import * as THREE from 'three';

function canvasTexture(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

// Plain stand-ins until the art is approved.
const lining = canvasTexture(256, 256, (g) => {
  g.fillStyle = '#a9aaa6'; g.fillRect(0, 0, 256, 256);
  g.fillStyle = '#6d6e6b'; g.fillRect(0, 0, 5, 256); g.fillRect(0, 0, 256, 3);
});
const floor = canvasTexture(256, 256, (g) => {
  g.fillStyle = '#b3aa9b'; g.fillRect(0, 0, 256, 256);
  g.strokeStyle = '#968d7f'; g.lineWidth = 3; g.strokeRect(0, 0, 256, 256);
});

const lit = (o: THREE.MeshLambertMaterialParameters) => new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, ...o });
export const MAT = {
  lining: lit({ map: lining }),
  slab: lit({ color: '#7d7c78' }),
  rail: lit({ color: '#b9b4ab' }),
  steel: lit({ color: '#8f9498' }),
  platform: lit({ map: floor }),
  yellow: lit({ color: '#f2b705' }),
  wall: lit({ color: '#c5c0b5' }),
  ceiling: lit({ color: '#8b8d8c' }),
  column: new THREE.MeshLambertMaterial({ color: '#b7babb' }),
  sleeper: new THREE.MeshLambertMaterial({ color: '#5d5b57' }),
  lamp: new THREE.MeshBasicMaterial({ color: '#f3f8ff' }),
  dark: new THREE.MeshLambertMaterial({ color: '#4b4b49', side: THREE.DoubleSide }),
};
