import * as THREE from 'three';
import { bakedFixed as baked, surface } from './textures';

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

const floor = canvasTexture(256, 256, (g) => {
  g.fillStyle = '#b3aa9b'; g.fillRect(0, 0, 256, 256);
  g.strokeStyle = '#968d7f'; g.lineWidth = 3; g.strokeRect(0, 0, 256, 256);
});

const lit = (o: THREE.MeshLambertMaterialParameters) => new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, ...o });
export const MAT = {
  lining: baked({ ...surface('tunnel-concrete'), normalScale: new THREE.Vector2(0.55, 0.55) }),
  slab: baked({ ...surface('track-slab'), normalScale: new THREE.Vector2(0.45, 0.45), side: THREE.DoubleSide }),
  rail: baked({ color: '#69615b', metalness: 0.48, roughness: 0.62 }),
  running: baked({ color: '#d2d2cd', metalness: 0.56, roughness: 0.22 }),
  steel: baked({ color: '#8b969c', metalness: 0.38, roughness: 0.42 }),
  joint: baked({ color: '#655f55', roughness: 0.96 }),
  pocket: baked({ color: '#393733', roughness: 0.94 }),
  pocketRim: baked({ color: '#929089', roughness: 0.9 }),
  drain: baked({ color: '#53504a', roughness: 0.94 }),
  block: baked({ color: '#969289', roughness: 0.93 }),
  hardware: baked({ color: '#51534e', metalness: 0.32, roughness: 0.73 }),
  clip: baked({ color: '#625147', metalness: 0.3, roughness: 0.58 }),
  cable: baked({ color: '#363d3e', roughness: 0.74 }),
  insulator: baked({ color: '#665b50', roughness: 0.5 }),
  contact: baked({ color: '#cbb48b', metalness: 0.5, roughness: 0.26 }),
  door: baked({ color: '#75817b', metalness: 0.12, roughness: 0.61 }),
  phone: baked({ color: '#b07836', roughness: 0.66 }),
  platform: lit({ map: floor }),
  yellow: lit({ color: '#f2b705' }),
  wall: lit({ color: '#c5c0b5' }),
  ceiling: lit({ color: '#8b8d8c' }),
  column: new THREE.MeshLambertMaterial({ color: '#b7babb' }),
  sleeper: new THREE.MeshLambertMaterial({ color: '#5d5b57' }),
  lamp: new THREE.MeshBasicMaterial({ color: new THREE.Color('#eef6ff').multiplyScalar(2.25), toneMapped: false }),
  dark: new THREE.MeshLambertMaterial({ color: '#4b4b49', side: THREE.DoubleSide }),
};
