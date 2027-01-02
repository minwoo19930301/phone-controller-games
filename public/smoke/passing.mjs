// The moving camera and the hands share metre coordinates. Anchor to the
// palm, not the end of the cigarette, even when the receiving hand is empty.
import { Group, Vector3 } from 'three';

const TIME = .68, RADIUS = .036;
function palm(hand, out) {
  hand.root.localToWorld(out.set(-.004,.072,0));
  out.z -= .044; // tucked behind the fingers at release and arrival
}

export function createPasses(model, camera, hands) {
  const root = new Group();
  const active = new Map();
  const a = new Vector3(), b = new Vector3();
  function fly(source, destination, onLand) {
    const from = hands.get(source), to = hands.get(destination);
    if (!from || !to || from === to || active.has(source)) return false;
    const body = model.clone();
    root.add(body);
    active.set(source, {from, to, body, onLand, time:0});
    return true;
  }
  function update(dt) {
    const eye = camera.position, pitch = Math.tan(camera.fov * Math.PI / 360);
    for (const [slot, pass] of active) {
      const {from, to, body, onLand} = pass;
      const present = hands.get(slot) === from && hands.get(to.id) === to;
      pass.time += dt;
      if (!present || pass.time >= TIME) {
        active.delete(slot);
        root.remove(body);
        if (present) onLand?.();
        continue;
      }
      palm(from,a);
      palm(to,b);
      const u = pass.time / TIME, arc = 4*u*(1-u);
      const p = body.position.lerpVectors(a,b,u);
      const depth = eye.z - p.z;
      // A slight movement towards the lens clears the fingers. Leave enough
      // room for the whole case when sending along a high or outer row.
      const headroom = depth - (Math.max(Math.abs(p.x-eye.x)/camera.aspect, Math.abs(p.y-eye.y)) + RADIUS) / pitch;
      p.z += arc * Math.max(0,Math.min(.134,headroom));
      const top = eye.y + (eye.z-p.z)*pitch - RADIUS;
      p.y += Math.min(Math.max(0,top-p.y),arc * Math.min(.17,.092 + a.distanceTo(b)*.11));
      const dir = b.x >= a.x ? 1 : -1;
      body.rotation.set(.16 + .22*arc, dir*((u-.5)*2.4+.49), dir*(.48-u*.56));
    }
  }
  return {root, fly, update};
}
