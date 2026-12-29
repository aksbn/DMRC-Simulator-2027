import * as THREE from 'three';

/** Blue-white flashes where a pantograph runs along the wire: rare in the dry, commoner in rain and at speed. */
export class Sparks {
  readonly group = new THREE.Group();
  private readonly flashes: { sprite: THREE.Sprite; left: number; on: number; size: number }[] = [];
  private wait = 1;

  constructor() {
    const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d')!, glow = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    glow.addColorStop(0, 'rgba(255,255,255,1)'); glow.addColorStop(0.08, 'rgba(225,238,255,.95)'); glow.addColorStop(0.22, 'rgba(120,165,255,.38)'); glow.addColorStop(0.55, 'rgba(60,95,220,.09)'); glow.addColorStop(1, 'rgba(30,50,160,0)'); g.fillStyle = glow; g.fillRect(0, 0, 128, 128);
    g.strokeStyle = 'rgba(235,244,255,.8)'; g.lineCap = 'round'; for (let i = 0; i < 9; i++) { const a = i * 2.4, r = 16 + ((i * 37) % 26); g.lineWidth = 0.8 + (i % 3) * 0.5; g.beginPath(); g.moveTo(64 + Math.cos(a) * 4, 64 + Math.sin(a) * 4); g.lineTo(64 + Math.cos(a) * r, 64 + Math.sin(a) * r); g.stroke(); }
    const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace;
    for (let i = 0; i < 4; i++) { const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map, color: new THREE.Color(3.2, 3.6, 4.4), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false, toneMapped: false })); sprite.visible = false; sprite.renderOrder = 6; sprite.userData.noShadow = true; this.group.add(sprite); this.flashes.push({ sprite, left: 0, on: 0, size: 1 }); }
  }

  /** Returns the pantograph that has just sparked, or -1. `power` is how hard the train draws current, 0 to 1. */
  update(dt: number, contacts: readonly THREE.Vector3[], touching: boolean, speed: number, wet: number, power: number, dark: number): number {
    let struck = -1; if (touching && speed > 3) { this.wait -= dt * (0.25 + (speed / 20) * (0.7 + power * 0.6)) * (1 + 2.2 * wet); if (this.wait <= 0 && dt > 0) { this.wait = 1.6 + Math.random() * 6.5; struck = Math.floor(Math.random() * contacts.length); const f = this.flashes[struck]; f.left = 0.08 + Math.random() * 0.22; f.size = 0.5 + Math.random() * 0.8; } }
    this.flashes.forEach((f, i) => {
      f.left -= dt; f.sprite.visible = f.left > 0 && !!contacts[i]; if (!f.sprite.visible) return;
      // It flickers rather than fades.
      f.on = Math.random(); f.sprite.position.copy(contacts[i]); f.sprite.position.y += 0.01; f.sprite.scale.setScalar((0.5 + f.on) * f.size * (0.8 + 0.9 * dark)); f.sprite.material.opacity = f.on > 0.25 ? 0.35 + 0.65 * f.on : 0; f.sprite.material.rotation = f.on * 6.28;
    });
    return struck;
  }
}
