// Tray centre sits 0.60 behind the control plane. The inside floor is
// another 0.14 below it. Rest the full-length roll on the lip when needed.
export function trayPose(length, radius, aspect) {
  const onRim = length > 2.96;
  const tipDistance = onRim ? 1.31 : length / 2;
  const pitch = onRim ? -Math.atan2(.51, 2 + tipDistance) : 0;
  const handle = length * Math.cos(pitch) - tipDistance;
  const width = Math.max(.3,5*aspect-radius-.14);
  const angle = Math.asin(Math.min(Math.sin(1.10),width/handle));
  const dy = Math.cos(angle)*handle;
  const trayY = Math.max(-.3, Math.min(1.25,dy-3.6));
  return {
    trayY, angle, pitch,
    x: Math.sin(angle)*handle, y: trayY-dy,
    z: -.74+radius-length*Math.sin(pitch)
  };
}
