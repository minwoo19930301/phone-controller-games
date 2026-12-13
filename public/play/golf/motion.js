import { requestMotionPermission } from '/common/motion.js';

// 골프와 퍼팅은 기기 방향으로 기준 자세와 실제 이동을 잰다.
// 권한 승인이나 가속도만으로는 아직 조준 자세를 잡을 수 없다.
export function setupMotion({ onOrientation, onMotion }) {
  const byId = id => document.getElementById(id);
  const address = byId('btnAddress');
  const retry = byId('btnSensor');
  let ready = false;
  let checking = false;
  let timeout;

  function status(message, pending = false) {
    checking = pending;
    retry.hidden = ready || pending;
    address.disabled = pending;
    address.textContent = ready ? '기준 자세 잡기' : pending ? '센서 확인 중…' : '동작 센서 다시 연결';
    byId('sensorNote').textContent = message;
    byId('aimNote').textContent = ready ? '' : message;
  }

  function orientation(event) {
    if (!Number.isFinite(event.beta) && !Number.isFinite(event.gamma)) return;
    if (!ready) {
      clearTimeout(timeout);
      ready = true;
      status('동작 센서 연결됨');
    }
    onOrientation(event);
  }

  async function connect() {
    if (checking || ready) return;
    status('폰을 살짝 기울여 센서를 확인하세요.', true);
    const permission = await requestMotionPermission();
    if (!window.isSecureContext) {
      status('동작 센서를 쓰려면 폰에서 HTTPS 주소로 접속하세요.');
    } else if (permission === 'denied') {
      status('동작 접근이 꺼져 있어요. 브라우저의 사이트 설정에서 동작 및 방향을 허용하고 다시 연결하세요.');
    } else if (permission !== 'granted' || !window.DeviceOrientationEvent) {
      status('방향 센서가 필요해요. 폰의 Safari 또는 Chrome에서 열어 주세요.');
    } else {
      window.addEventListener('deviceorientation', orientation);
      window.addEventListener('devicemotion', onMotion);
      timeout = setTimeout(() => {
        if (!ready) status('방향 값이 없어요. 폰을 살짝 기울이거나 동작 권한을 확인하고 다시 연결하세요.');
      }, 1800);
    }
  }

  retry.addEventListener('click', connect);
  return { connect, get ready() { return ready; } };
}
