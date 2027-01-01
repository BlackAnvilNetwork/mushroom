import * as THREE from "../vendor/three.module.min.js";

// A small curved surface follows the existing head joint. Its lip contour,
// inner mouth, teeth and tongue vary continuously rather than swapping poses.
export function buildTalkingFace(model, arena) {
  const parent = arena ? arena.rig.joints.head : model.userData.face;
  const sheet = document.createElement("canvas");
  sheet.width = 160;
  sheet.height = 112;
  const c = sheet.getContext("2d");
  const texture = new THREE.CanvasTexture(sheet);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  const geo = new THREE.PlaneGeometry(.196, .137, 12, 1);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) pos.setZ(i, -2.1 * pos.getX(i) ** 2);
  const material = new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false });
  const lips = new THREE.Mesh(geo, material);
  lips.renderOrder = 3;
  if (arena) {
    parent.position.y += .057;
    parent.scale.setScalar(1.09);
    lips.position.set(0, .044, .213);
    model.getObjectByName("face-smile").removeFromParent();
  } else {
    model.userData.smile.visible = model.userData.laugh.visible = false;
    parent.position.z += .017;
    lips.position.set(0, -.081, .024);
    lips.scale.setScalar(.98);
  }
  parent.add(lips);
  const eyes = (arena ? Object.values(arena.rig.eyes) : model.userData.eyes)
    .slice().sort((a, b) => a.position.x - b.position.x)
    .map(eye => ({ eye, home: eye.position.clone(), scale: eye.scale.clone() }));
  function paint({ open, round, stretch, smile, hiss }) {
    const w = 43 + 13 * open + 14 * stretch + 10 * smile - 21 * round;
    const h = 2 + 34 * open + 5 * round + 6 * hiss;
    const corner = 8 + 13 * smile - 8 * round - 6 * open;
    c.clearRect(0, 0, 160, 112);
    c.save();
    c.translate(80, 51 + open * 4);
    c.beginPath();
    c.moveTo(-w, -corner);
    c.bezierCurveTo(-w * .79, -h, w * .79, -h, w, -corner);
    c.bezierCurveTo(w * .78, h * 1.34, -w * .78, h * 1.34, -w, -corner);
    c.closePath();
    c.fillStyle = "#35141c";
    c.fill();
    c.strokeStyle = "#391718";
    c.lineWidth = 6;
    c.lineJoin = "round";
    c.stroke();
    c.clip();
    if (h > 8) {
      c.fillStyle = "#ec7982";
      c.beginPath();
      c.ellipse(0, h, w * .66, h * .52, 0, 0, Math.PI * 2);
      c.fill();
      if (round < .6) {
        c.fillStyle = "#fff1d3";
        c.fillRect(-w * .78, -h, w * 1.56, h * (.49 + hiss * .48));
      }
    }
    c.restore();
    texture.needsUpdate = true;
  }
  return {
    update(pose, speech, time) {
      paint(speech);
      const idle = Math.max(0, 1 - Math.abs(time % 3850 - 2000) / 93);
      eyes.forEach(({ eye, scale, home }, index) => {
        const lid = pose ? (index ? pose.blinkR : pose.blinkL) : idle;
        eye.scale.copy(scale);
        eye.scale.y *= (.075 + .925 * (1 - lid)) * (1 + .2 * (pose?.wide || 0));
        eye.position.copy(home);
        eye.position.x += (pose?.gazeX || 0) * .015 + (arena ? 0 : Math.sign(home.x) * .009);
        eye.position.y += (pose?.gazeY || 0) * .009 + (arena ? .009 : .016);
        eye.position.z -= Math.sign(home.x) * (eye.position.x - home.x) * .48;
      });
    },
    dispose() { geo.dispose(); material.dispose(); texture.dispose(); },
  };
}
