import * as THREE from 'three';
import { mat, addBox, addCyl, addCone, addIco } from '../prims';

// ================================================================== wild game critters
// Low-poly rabbits, turkeys and boars in the game's flat-shaded primitive style.
// Species indices match GAME_SPECIES in src/sim/types.ts: 0 rabbit, 1 turkey, 2 boar.

/** Small brown-grey rabbit, facing +z. ~0.37 tall with ears, ~0.33 long. */
export function makeRabbit(): THREE.Group {
  const g = new THREE.Group();
  const fur = mat('#a89484');
  const furDark = mat('#8a7666');
  const belly = mat('#ded4c6');
  const pink = mat('#d9a5a0');
  const dark = mat('#2b241e');
  // body + rounded haunch
  addIco(g, 0.088, fur, 0, 0.13, -0.03, 1.0, 0.95, 1.3);
  addIco(g, 0.072, furDark, 0, 0.12, -0.075, 1.05, 0.95, 0.95);
  addIco(g, 0.06, belly, 0, 0.095, 0.03, 0.85, 0.7, 1.1, 0, 0, { cast: false });
  // chest + head
  addIco(g, 0.06, fur, 0, 0.185, 0.085, 0.95, 0.95, 1.0);
  addIco(g, 0.036, belly, 0, 0.165, 0.135, 1.0, 0.85, 0.95, 0, 0, { cast: false });
  // upright ears with pink inner blades
  for (const sx of [-1, 1]) {
    const ear = addBox(g, 0.026, 0.145, 0.016, fur, sx * 0.032, 0.298, 0.075, 0, { cast: false });
    ear.rotation.z = sx * -0.16;
    ear.rotation.x = -0.18;
    const inner = addBox(g, 0.014, 0.1, 0.012, pink, sx * 0.034, 0.293, 0.084, 0, { cast: false });
    inner.rotation.z = sx * -0.16;
    inner.rotation.x = -0.18;
  }
  // eyes, nose, cotton tail, paws
  for (const sx of [-1, 1]) addBox(g, 0.014, 0.016, 0.012, dark, sx * 0.04, 0.198, 0.128, 0, { cast: false });
  addIco(g, 0.016, pink, 0, 0.172, 0.168, 1, 0.9, 0.9, 0, 0, { cast: false });
  addIco(g, 0.034, belly, 0, 0.13, -0.145, 1, 1, 1, 0, 0, { cast: false });
  for (const sx of [-1, 1]) {
    addBox(g, 0.03, 0.026, 0.1, furDark, sx * 0.042, 0.016, 0.06, 0, { cast: false });
    addBox(g, 0.036, 0.03, 0.11, fur, sx * 0.05, 0.018, -0.075, 0, { cast: false });
  }
  return g;
}

/** Bronze turkey, facing +z. ~0.44 tall, fan tail behind. */
export function makeTurkey(): THREE.Group {
  const g = new THREE.Group();
  const body = mat('#6e4c33');
  const dark = mat('#543a27');
  const tip = mat('#c39a63');
  const head = mat('#b0473a');
  const red = mat('#c9302c');
  const beak = mat('#e39a3a');
  const leg = mat('#b98a55');
  const darkEye = mat('#2b241e');
  // legs + toes
  for (const sx of [-1, 1]) {
    addCyl(g, 0.011, 0.014, 0.12, leg, sx * 0.036, 0.06, 0.01, 5, 0, 0, { cast: false });
    addBox(g, 0.045, 0.014, 0.075, leg, sx * 0.036, 0.007, 0.035, 0, { cast: false });
  }
  // plump body + breast
  addIco(g, 0.105, body, 0, 0.215, 0, 0.92, 0.98, 1.22);
  addIco(g, 0.072, dark, 0, 0.235, 0.075, 0.85, 0.95, 0.9, 0, 0, { cast: false });
  // tucked wings
  for (const sx of [-1, 1]) addIco(g, 0.07, dark, sx * 0.085, 0.22, -0.015, 0.42, 0.85, 1.15, 0, 0, { cast: false });
  // fan tail: five banded feathers
  const fan = new THREE.Group();
  fan.position.set(0, 0.245, -0.1);
  for (let i = 0; i < 5; i++) {
    const f = new THREE.Group();
    f.rotation.z = (i - 2) * 0.36;
    f.rotation.x = -0.62;
    addBox(f, 0.05, 0.2, 0.016, i % 2 ? dark : body, 0, 0.11, 0, 0, { cast: false });
    addBox(f, 0.054, 0.045, 0.02, tip, 0, 0.2, 0, 0, { cast: false });
    fan.add(f);
  }
  g.add(fan);
  // neck, head, wattle, beak, eyes
  addCyl(g, 0.026, 0.034, 0.13, body, 0, 0.33, 0.085, 6, 0.35, 0, { cast: false });
  addIco(g, 0.044, head, 0, 0.392, 0.118, 1, 1, 1.05);
  addBox(g, 0.024, 0.06, 0.022, red, 0, 0.352, 0.152, 0, { cast: false });
  addCone(g, 0.02, 0.055, beak, 0, 0.39, 0.175, 4, Math.PI / 2, 0, { cast: false });
  for (const sx of [-1, 1]) addBox(g, 0.012, 0.014, 0.012, darkEye, sx * 0.03, 0.408, 0.143, 0, { cast: false });
  return g;
}

/** Wild boar, facing +z. ~0.47 tall, ~0.6 long. */
export function makeBoar(): THREE.Group {
  const g = new THREE.Group();
  const hide = mat('#5b4636');
  const hideDark = mat('#49372a');
  const snout = mat('#7d6350');
  const tusk = mat('#f1ead8');
  const dark = mat('#2b241e');
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) addBox(g, 0.055, 0.17, 0.06, hideDark, sx * 0.09, 0.085, sz * 0.145 + 0.02, 0, { cast: false });
  // barrel body + shoulder hump
  addIco(g, 0.17, hide, 0, 0.265, 0, 1.0, 0.92, 1.36);
  addIco(g, 0.115, hideDark, 0, 0.36, 0.075, 1.05, 0.82, 1.0);
  // head, snout, nose disc, tusks, ears, eyes
  addIco(g, 0.115, hide, 0, 0.285, 0.235, 1.0, 0.95, 1.08);
  addCyl(g, 0.048, 0.062, 0.11, snout, 0, 0.252, 0.345, 7, Math.PI / 2, 0);
  addCyl(g, 0.05, 0.05, 0.022, hideDark, 0, 0.252, 0.402, 7, Math.PI / 2, 0, { cast: false });
  for (const sx of [-1, 1]) {
    addCone(g, 0.022, 0.085, tusk, sx * 0.052, 0.262, 0.37, 5, -0.55, sx * -0.35, { cast: false });
    addCone(g, 0.042, 0.075, hideDark, sx * 0.085, 0.385, 0.225, 4, 0, sx * 0.38, { cast: false });
    addBox(g, 0.016, 0.018, 0.014, dark, sx * 0.07, 0.325, 0.318, 0, { cast: false });
  }
  // bristly ridge + tail
  for (let i = 0; i < 3; i++) addCone(g, 0.035, 0.07, hideDark, 0, 0.445 - i * 0.012, 0.02 - i * 0.09, 4, -0.3, 0, { cast: false });
  addIco(g, 0.028, hideDark, 0, 0.3, -0.235, 1, 1, 1, 0, 0, { cast: false });
  return g;
}

/** Build a critter for species index 0 rabbit / 1 turkey / 2 boar. */
export function makeGameCritter(species: number): THREE.Group {
  const i = ((species % 3) + 3) % 3;
  return i === 0 ? makeRabbit() : i === 1 ? makeTurkey() : makeBoar();
}

// ================================================================== wandering packs

export interface WildSpec {
  homeX: number;
  homeZ: number;
  rx: number;
  rz: number;
  speed: number;
  phase: number;
  baseY?: number;
}

export interface WildHandle {
  group: THREE.Group;
  species: number;
  spec: WildSpec;
}

/** Add a wild critter to a parent group; it wanders an ellipse around its home point. */
export function spawnWild(parent: THREE.Object3D, species: number, spec: WildSpec, scale = 1): WildHandle {
  const i = ((species % 3) + 3) % 3;
  const group = makeGameCritter(i);
  if (scale !== 1) group.scale.setScalar(scale);
  parent.add(group);
  // place immediately so the first frame is already on the path
  group.position.set(spec.homeX + Math.cos(spec.phase) * spec.rx, spec.baseY ?? 0, spec.homeZ + Math.sin(spec.phase) * spec.rz);
  return { group, species: i, spec };
}

/** Animate a pack: rabbits hop, turkeys peck, boars trot; active scales pace (0 = frozen, 1 = lively). */
export function updateWild(list: WildHandle[], t: number, active: number): void {
  for (const h of list) {
    const s = h.spec;
    const pace = 0.25 + 0.75 * active;
    const u = t * s.speed * pace + s.phase;
    const x = s.homeX + Math.cos(u) * s.rx;
    const z = s.homeZ + Math.sin(u) * s.rz;
    const dx = -Math.sin(u) * s.rx;
    const dz = Math.cos(u) * s.rz;
    let y = s.baseY ?? 0.14;
    let peck = 0;
    if (h.species === 0) y += Math.abs(Math.sin(u * 6.2)) * 0.05 * pace;
    else if (h.species === 1) peck = Math.max(0, Math.sin(t * 2.6 * pace + s.phase * 3.1)) * 0.3;
    else y += Math.sin(u * 4) * 0.008 * pace;
    h.group.position.set(x, y, z);
    h.group.rotation.y = Math.atan2(dx, dz);
    h.group.rotation.x = peck;
  }
}
