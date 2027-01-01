import * as THREE from "../vendor/three.module.min.js";
import { createRibbonCharacterInstance } from "./ribbon-engine/index.js";
import { buildPip, buildBramble, buildLetter, createPocketMaterials } from "./newsletter-outpost-3d.js";

// Use the same meshes, face controls and idle animation as the Arena and Post Outpost.
export function createPresenter(name) {
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
  const size = 480;
  renderer.setSize(size, size, false);
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, .1, 12);
  camera.position.set(0, .08, 4);
  camera.lookAt(0, 0, 0);
  const key = new THREE.DirectionalLight(0xffedd0, 2.3);
  key.position.set(-3, 4, 4);
  const rim = new THREE.DirectionalLight(0xffcb7d, 3);
  rim.position.set(2, 3, -3);
  scene.add(key, rim, new THREE.HemisphereLight(0xfff8ed, 0xffdbbf, 1.65));
  const arena = name === "arena" ? createRibbonCharacterInstance(THREE, { initialAnimation: "idle" }) : null;
  const kit = arena ? null : createPocketMaterials();
  const model = arena ? arena.root : (name === "pip" ? buildPip : buildBramble)(kit);
  if (arena) {
    arena.equipment.equipPreset("rangerHero");
    // Keep the scarf below the talking mouth even when the presenter nods.
    const scarf = model.getObjectByName("ranger_scarf");
    if (scarf) scarf.position.y -= .045;
  } else {
    // Pip wears the postie's cap and Bramble carries the leather satchel.
    const { armR, held } = model.userData;
    const letter = held || buildLetter(kit, .22, true);
    letter.visible = true;
    letter.position.set(.025, -.18, .13);
    armR.add(letter);
    model.userData.held = letter;
  }
  const mouth = model.getObjectByName("expr_mouth_surprised");
  // Pull the existing facial details forward so they stay readable at card size.
  if (arena) {
    const smile = model.getObjectByName("face-smile");
    smile.position.z += .013;
    smile.scale.x = 2.6;
    mouth.position.z += .012;
    mouth.scale.x = 1.75;
  } else if (name === "bramble") {
    model.userData.face.position.z += .018;
  }
  const pivot = new THREE.Group();
  pivot.add(model);
  scene.add(pivot);
  const box = new THREE.Box3().setFromObject(model, true);
  const extent = box.getSize(new THREE.Vector3());
  pivot.scale.setScalar(1.76 / Math.max(extent.x, extent.y));
  const center = box.getCenter(new THREE.Vector3());
  pivot.position.copy(center).multiplyScalar(-pivot.scale.x);
  const baseY = pivot.position.y;
  let last = 0;
  return {
    draw(ctx, time, volume, lean, face, solo) {
      if (renderer.getContext().isContextLost()) throw new Error("3D context lost");
      const wave = Math.sin(time / 460);
      const blink = face ? face.blink : time % 3700 < 115;
      const pitch = face?.pitch || 0;
      const roll = face?.roll || 0;
      const yaw = face?.yaw ?? lean * .72;
      volume = face ? Math.max(face.mouth, volume * .32) : volume;
      const speaking = volume > .09;
      pivot.rotation.y = yaw + wave * .045 + (solo ? 0 : .14);
      pivot.position.y = baseY + wave * .018 + volume * .045 + (face?.lift || 0);
      if (arena) {
        arena.animator.update(Math.min(.065, (time - last) / 1000));
        arena.rig.setExpression(speaking ? "surprised" : "neutral");
        mouth.scale.y = .35 + volume * 1.6;
        arena.rig.joints.head.rotation.x += pitch + volume * .09;
        arena.rig.joints.head.rotation.z += roll - lean * .12;
        if (blink) for (const eye of Object.values(arena.rig.eyes)) eye.scale.y *= .1;
      } else {
        const { body, eyes, smile, laugh, armL, armR } = model.userData;
        body.rotation.z = roll * .55 + wave * .035 - lean * .15;
        body.rotation.x = pitch * .65 + volume * .055;
        smile.visible = !speaking;
        laugh.visible = speaking;
        laugh.scale.y = .2 + volume * .85;
        for (const eye of eyes) eye.scale.y = blink ? .1 : 1;
        armL.rotation.z = -.5 - volume * .45;
        armR.rotation.z = .55 + volume * .6 + wave * .12;
        model.userData.held.rotation.z = -armR.rotation.z + .18;
      }
      last = time;
      renderer.render(scene, camera);
      const side = solo ? 480 : 300;
      ctx.drawImage(renderer.domElement, solo ? 720 : 680 + lean * 30, solo ? 110 : 330, side, side);
    },
    dispose() {
      arena?.dispose();
      // Geometry and painterly maps may also be in use by the live Arena.
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
