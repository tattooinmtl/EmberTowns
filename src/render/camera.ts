import * as THREE from 'three';

/** RTS-style orbit map camera with smoothed target, yaw, pitch and zoom. */
export class MapCamera {
  readonly camera: THREE.PerspectiveCamera;
  viewW = 1280;
  viewH = 720;

  // desired state
  tx = -0.6;
  tz = 0.0;
  yaw = 0.68;
  pitch = 0.86;
  dist = 31;
  // smoothed state
  private ctx = -0.6;
  private ctz = 0.0;
  private cyaw = 0.68;
  private cpitch = 0.86;
  private cdist = 31;

  readonly minDist = 11;
  maxDist = 45;
  readonly minPitch = 0.5;
  readonly maxPitch = 1.22;
  bounds = 14.5;
  private distScale = 1;

  // Framing presets: portrait screens pull back and re-center to fit the town between HUD panels.
  private narrowDefaults = false;
  private userAdjusted = false;
  private defTx = -0.6;
  private defTz = 0.0;
  private defYaw = 0.68;
  private defPitch = 0.86;
  private defDist = 31;

  private desiredOffset = new THREE.Vector3();
  private target = new THREE.Vector3();

  constructor(camera: THREE.PerspectiveCamera) {
    this.camera = camera;
    this.apply(1);
  }

  setViewport(w: number, h: number): void {
    this.viewW = w;
    this.viewH = h;
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
    const narrow = w / Math.max(1, h) < 0.8;
    if (narrow !== this.narrowDefaults) {
      this.narrowDefaults = narrow;
      this.applyDefaults(narrow);
    }
  }

  private applyDefaults(narrow: boolean): void {
    this.defTx = narrow ? -0.8 : -0.6;
    this.defTz = narrow ? -0.3 : 0.0;
    this.defYaw = 0.68;
    this.defPitch = 0.86;
    this.defDist = (narrow ? 38 : 31) * this.distScale;
    if (!this.userAdjusted) this.snapToDefaults();
  }

  /** Fit pan bounds, zoom range and framing defaults to a map of this half-extent (in world units). */
  setBounds(half: number): void {
    this.bounds = half + 0.5;
    this.distScale = 1 + Math.max(0, half - 14) * 0.04;
    this.maxDist = Math.max(45, this.bounds * 3.1);
    this.applyDefaults(this.narrowDefaults);
    this.snapToDefaults();
    this.userAdjusted = false;
  }

  private snapToDefaults(): void {
    this.tx = this.ctx = this.defTx;
    this.tz = this.ctz = this.defTz;
    this.yaw = this.cyaw = this.defYaw;
    this.pitch = this.cpitch = this.defPitch;
    this.dist = this.cdist = this.defDist;
    this.apply(1);
  }

  private clampTarget(): void {
    this.tx = Math.max(-this.bounds, Math.min(this.bounds, this.tx));
    this.tz = Math.max(-this.bounds, Math.min(this.bounds, this.tz));
  }

  getForward(): [number, number] {
    return [-Math.sin(this.cyaw), -Math.cos(this.cyaw)];
  }

  getRight(): [number, number] {
    return [Math.cos(this.cyaw), -Math.sin(this.cyaw)];
  }

  /** Drag the ground map like a sheet of paper (pixel deltas). */
  panByScreen(dx: number, dy: number): void {
    this.userAdjusted = true;
    const [fx, fz] = this.getForward();
    const [rx, rz] = this.getRight();
    const scale = (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) * this.cdist) / Math.max(1, this.viewH);
    this.tx += (-rx * dx + fx * dy) * scale;
    this.tz += (-rz * dx + fz * dy) * scale;
    this.clampTarget();
  }

  panByWorld(dx: number, dz: number): void {
    this.userAdjusted = true;
    this.tx += dx;
    this.tz += dz;
    this.clampTarget();
  }

  rotateBy(dYaw: number, dPitch: number): void {
    this.userAdjusted = true;
    this.yaw += dYaw;
    this.pitch = Math.max(this.minPitch, Math.min(this.maxPitch, this.pitch + dPitch));
  }

  zoomBy(factor: number): void {
    this.userAdjusted = true;
    this.dist = Math.max(this.minDist, Math.min(this.maxDist, this.dist * factor));
  }

  reset(): void {
    this.userAdjusted = false;
    this.tx = this.defTx;
    this.tz = this.defTz;
    this.yaw = this.defYaw;
    this.pitch = this.defPitch;
    this.dist = this.defDist;
  }

  /** Snap the smoothed camera to its desired state immediately (no easing). */
  settle(): void {
    this.ctx = this.tx;
    this.ctz = this.tz;
    this.cyaw = this.yaw;
    this.cpitch = this.pitch;
    this.cdist = this.dist;
    this.apply(1);
  }

  /** Default framing values for the current viewport width (wide or portrait presets). */
  getDefaultFraming(): { tx: number; tz: number; yaw: number; pitch: number; dist: number } {
    return { tx: this.defTx, tz: this.defTz, yaw: this.defYaw, pitch: this.defPitch, dist: this.defDist };
  }

  /** Continuous keyboard movement: WASD/arrows pan, Q/E rotate, +/- or PageUp/Down zoom. */
  update(dt: number, keys: Set<string>): void {
    const panSpeed = 8.5 * (this.cdist / 30) * dt;
    const [fx, fz] = this.getForward();
    const [rx, rz] = this.getRight();
    let mx = 0;
    let mz = 0;
    if (keys.has('KeyW') || keys.has('ArrowUp')) { mx += fx; mz += fz; }
    if (keys.has('KeyS') || keys.has('ArrowDown')) { mx -= fx; mz -= fz; }
    if (keys.has('KeyD') || keys.has('ArrowRight')) { mx += rx; mz += rz; }
    if (keys.has('KeyA') || keys.has('ArrowLeft')) { mx -= rx; mz -= rz; }
    if (mx !== 0 || mz !== 0) {
      this.userAdjusted = true;
      const len = Math.hypot(mx, mz) || 1;
      this.tx += (mx / len) * panSpeed;
      this.tz += (mz / len) * panSpeed;
      this.clampTarget();
    }
    let rot = 0;
    if (keys.has('KeyQ')) rot += 1;
    if (keys.has('KeyE')) rot -= 1;
    if (rot !== 0) {
      this.userAdjusted = true;
      this.yaw += rot * 1.35 * dt;
    }
    if (keys.has('Equal') || keys.has('NumpadAdd') || keys.has('PageUp')) this.zoomBy(1 - 1.2 * dt);
    if (keys.has('Minus') || keys.has('NumpadSubtract') || keys.has('PageDown')) this.zoomBy(1 + 1.2 * dt);
    this.apply(dt);
  }

  private apply(dt: number): void {
    const k = dt >= 1 ? 1 : 1 - Math.exp(-dt * 11);
    this.ctx += (this.tx - this.ctx) * k;
    this.ctz += (this.tz - this.ctz) * k;
    this.cyaw += (this.yaw - this.cyaw) * k;
    this.cpitch += (this.pitch - this.cpitch) * k;
    this.cdist += (this.dist - this.cdist) * k;
    const ch = Math.cos(this.cpitch) * this.cdist;
    this.desiredOffset.set(Math.sin(this.cyaw) * ch, Math.sin(this.cpitch) * this.cdist, Math.cos(this.cyaw) * ch);
    this.target.set(this.ctx, 0.3, this.ctz);
    this.camera.position.copy(this.target).add(this.desiredOffset);
    this.camera.lookAt(this.target);
    this.camera.updateMatrixWorld();
  }

  /** Project a world point to client pixel coordinates. */
  toScreen(x: number, y: number, z: number): { x: number; y: number } {
    const v = new THREE.Vector3(x, y, z).project(this.camera);
    return { x: (v.x * 0.5 + 0.5) * this.viewW, y: (-v.y * 0.5 + 0.5) * this.viewH };
  }
}
