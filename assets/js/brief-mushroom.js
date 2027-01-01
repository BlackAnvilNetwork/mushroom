import * as THREE from "../vendor/three.module.min.js";
import { createRibbonCharacterInstance } from "./ribbon-engine/index.js";
import { buildPip, buildBramble, createPocketMaterials } from "./newsletter-outpost-3d.js";

// Use the same meshes, face controls and idle animation as the Arena and Post Outpost.
export function createPresenter(name, solo) {
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
  const size = solo ? 480 : 300;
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
  const model = arena ? arena.root : (name === "pip" ? buildPip : buildBramble)(createPocketMaterials());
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
    draw(ctx, time, volume, lean) {
      if (renderer.getContext().isContextLost()) throw new Error("3D context lost");
      const wave = Math.sin(time / 460);
      const blink = time % 3700 < 115;
      const speaking = volume > .09;
      pivot.rotation.y = lean * .72 + wave * .08 + (solo ? 0 : .14);
      pivot.position.y = baseY + wave * .018 + volume * .045;
      if (arena) {
        arena.animator.update(Math.min(.065, (time - last) / 1000));
        arena.rig.setExpression(speaking ? "surprised" : "neutral");
        mouth.scale.y = .35 + volume * 1.6;
        arena.rig.joints.head.rotation.x += volume * .09;
        arena.rig.joints.head.rotation.z -= lean * .25;
        if (blink) for (const eye of Object.values(arena.rig.eyes)) eye.scale.y *= .1;
      } else {
        const { body, eyes, smile, laugh, armL, armR } = model.userData;
        body.rotation.z = wave * .035 - lean * .15;
        smile.visible = !speaking;
        laugh.visible = speaking;
        laugh.scale.y = .2 + volume * .85;
        for (const eye of eyes) eye.scale.y = blink ? .1 : 1;
        armL.rotation.z = -.5 - volume * .45;
        armR.rotation.z = .55 + volume * .6 + wave * .12;
      }
      last = time;
      renderer.render(scene, camera);
      ctx.drawImage(renderer.domElement, solo ? 720 : 680 + lean * 30, solo ? 110 : 330, size, size);
    },
    dispose() {
      arena?.dispose();
      // Geometry and painterly maps may also be in use by the live Arena.
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
