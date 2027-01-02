// 별도 설정으로 선택한 카메라 손전등만 담당한다.
import { haptics } from './haptics.js';
const IS_IOS = haptics.isIOS;
const W = typeof window !== 'undefined' ? window : null;
const NAV = typeof navigator !== 'undefined' ? navigator : {};
const params = W ? new URLSearchParams(W.location.search) : new URLSearchParams();
const TORCH_SIM = params.get('torch') === 'sim';
const IS_TOUCH = (NAV.maxTouchPoints || 0) > 0 || (W && 'ontouchstart' in W);

const CSS = `
.pcgh-torchbadge{position:fixed;right:12px;top:calc(env(safe-area-inset-top) + 12px);z-index:2147483001;pointer-events:none;
  padding:6px 10px;border-radius:999px;background:#fff6c9;color:#2a2100;font:800 12px/1 "Pretendard Variable",Pretendard,system-ui,sans-serif;opacity:0;}
.pcgh-toggle{display:flex;align-items:center;gap:12px;width:100%;padding:12px 14px;border-radius:16px;text-align:left;cursor:pointer;
  background:rgba(255,255,255,.06);border:1.5px solid rgba(255,255,255,.12);color:#f3f4f7;margin:0;
  font:inherit;font-family:"Pretendard Variable",Pretendard,-apple-system,system-ui,sans-serif;-webkit-tap-highlight-color:transparent;}
.pcgh-toggle[hidden]{display:none;}
.pcgh-ico{flex:none;width:38px;height:38px;border-radius:12px;display:grid;place-items:center;background:rgba(255,255,255,.08);color:#ffe27a;}
.pcgh-ico svg{width:22px;height:22px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round;}
.pcgh-txt{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px;}
.pcgh-txt b{font-size:15px;font-weight:800;letter-spacing:-.01em;color:#f3f4f7;}
.pcgh-txt span{font-size:12px;font-weight:600;color:#9aa8bf;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.pcgh-sw{flex:none;position:relative;width:50px;height:30px;border-radius:999px;background:rgba(255,255,255,.16);transition:background .2s;}
.pcgh-sw::after{content:"";position:absolute;top:3px;left:3px;width:24px;height:24px;border-radius:50%;background:#fff;
  box-shadow:0 2px 6px rgba(0,0,0,.35);transition:transform .22s cubic-bezier(.3,1.4,.5,1);}
.pcgh-toggle.on .pcgh-sw{background:#ffd23a;}
.pcgh-toggle.on .pcgh-sw::after{transform:translateX(20px);}
.pcgh-toggle.on .pcgh-ico{background:#ffd23a;color:#2a2100;}
.pcgh-toggle.busy .pcgh-sw{opacity:.5;}
.pcgh-toggle.bad .pcgh-txt span{color:#ffb3b5;}
`;
let cssDone = false;
function injectCss() {
  if (cssDone || !W) return;
  cssDone = true;
  const s = document.createElement('style');
  s.id = 'pcg-torch-css';
  s.textContent = CSS;
  document.head.appendChild(s);
}

// ---------- 손전등 ----------
const TORCH_KEY = 'pcg-torch'; // on | off | no(이 폰은 안 됨)
const torchState = { enabled: false, stream: null, track: null, busy: null, lit: false, pref: null };
let cameraTurn = 0, pulseTurn = 0, pulseTimer, away = false;
const background = () => away || (W && document.hidden);
try { torchState.pref = W ? localStorage.getItem(TORCH_KEY) : null; } catch (e) {}
function savePref(v) {
  torchState.pref = v;
  try { localStorage.setItem(TORCH_KEY, v); } catch (e) {}
}
function stopTracks(stream) {
  for (const t of stream.getTracks()) { try { t.stop(); } catch (e) {} }
}
function turnOff() {
  const st = torchState;
  pulseTurn++;
  clearTimeout(pulseTimer);
  if (st.track) {
    try { st.track.applyConstraints({ advanced: [{ torch: false }] }).catch(() => {}); } catch (e) {}
  }
  st.lit = false;
}
function stopCamera() {
  const st = torchState;
  turnOff();
  if (st.stream) stopTracks(st.stream);
  st.stream = null;
  st.track = null;
}
function releaseCamera() {
  // Android may finish a permission prompt after pagehide or after a new
  // room has already obtained a different camera track.
  cameraTurn++;
  torchState.busy = null;
  stopCamera();
}
const denied = e => e?.name === 'NotAllowedError' || e?.name === 'SecurityError';
async function openTorchTrack(turn) {
  const md = NAV.mediaDevices;
  if (!md || !md.getUserMedia) throw new Error('no-media');
  let stream;
  try {
    stream = await md.getUserMedia({ audio: false, video: { facingMode: { exact: 'environment' }, width: { ideal: 640 }, frameRate: { ideal: 15 } } });
  } catch (e) {
    if (turn !== cameraTurn || denied(e)) throw e;
    stream = await md.getUserMedia({ audio: false, video: { facingMode: 'environment' } });
  }
  if (turn !== cameraTurn) { stopTracks(stream); return false; }
  // Register immediately so release() also stops a capability probe.
  torchState.stream = stream;
  const track = torchState.track = stream.getVideoTracks()[0];
  if (!track) throw new Error('no-track');
  // 어떤 폰은 카메라가 켜지고 조금 뒤에야 torch 능력이 보입니다.
  let ok = false;
  for (let i = 0; i < 4 && !ok; i++) {
    const caps = typeof track.getCapabilities === 'function' ? track.getCapabilities() : {};
    if (caps && caps.torch) ok = true;
    else await new Promise((r) => setTimeout(r, 200));
    if (turn !== cameraTurn) return false;
  }
  if (!ok) {
    // 능력 표시가 없어도 실제로 켜지는 폰이 있어 한 번 켜 봅니다.
    try {
      await track.applyConstraints({ advanced: [{ torch: true }] });
      if (turn !== cameraTurn) return false;
      ok = Boolean(track.getSettings && track.getSettings().torch);
      await track.applyConstraints({ advanced: [{ torch: false }] }).catch(() => {});
    } catch (e) { ok = false; }
  }
  if (!ok) throw new Error('no-torch');
  return true;
}
function acquire() {
  const st = torchState;
  if (st.busy) return st.busy;
  releaseCamera();
  const turn = cameraTurn;
  st.busy = openTorchTrack(turn).then(ok => {
    if (!ok || turn !== cameraTurn) return false;
    st.enabled = true;
    if (st.pref !== 'on') savePref('on');
    return true;
  }).catch(e => {
    if (turn !== cameraTurn) return false;
    stopCamera();
    if (!st.enabled || denied(e) || e?.message === 'no-torch') {
      st.enabled = false;
      savePref(e?.message === 'no-torch' ? 'no' : 'off');
    }
    return false;
  }).finally(() => { if (turn === cameraTurn) st.busy = null; });
  return st.busy;
}
let torchBadge = null;
function simPulse(ms) {
  injectCss();
  if (!torchBadge || !torchBadge.isConnected) {
    torchBadge = document.createElement('div');
    torchBadge.className = 'pcgh-torchbadge';
    torchBadge.textContent = '손전등 번쩍';
    document.body.appendChild(torchBadge);
  }
  try { torchBadge.animate([{ opacity: 1 }, { opacity: 1, offset: 0.6 }, { opacity: 0 }], { duration: Math.max(240, ms * 3) }); } catch (e) {}
}

export const torch = {
  /** 손전등을 쓸 수 있을 것 같은지(동기, 추정). iOS·카메라 API 없음·http·이미 안 됐던 폰이면 false. */
  supported() {
    if (TORCH_SIM) return true;
    if (!W || IS_IOS || !W.isSecureContext) return false;
    if (!NAV.mediaDevices || !NAV.mediaDevices.getUserMedia) return false;
    if (torchState.pref === 'no') return false;
    return IS_TOUCH;
  },
  get enabled() { return torchState.enabled; },
  /** 화면 탭 안에서 부릅니다. 카메라 권한을 받고 torch 가 되는지 확인합니다. 되면 true. */
  async enable() {
    if (torchState.enabled) return true;
    if (background()) return false;
    if (TORCH_SIM) { torchState.enabled = true; savePref('on'); return true; }
    if (!torch.supported()) return false;
    return acquire();
  },
  /** 잠금·연결 해제 때 카메라만 놓고 사용자가 고른 설정은 유지합니다. */
  release: releaseCamera,
  /** 끄고 카메라를 놓습니다. */
  disable() {
    torchState.enabled = false;
    releaseCamera();
    savePref('off');
  },
  /** 손전등을 ms 동안 켰다 끕니다(총구 불꽃). 켜지 않았으면 아무것도 안 합니다. */
  pulse(ms = 70) {
    const st = torchState;
    if (!st.enabled || background() || st.busy) return;
    if (TORCH_SIM) { simPulse(ms); return; }
    if (!st.track || st.track.readyState !== 'live') {
      // 화면을 껐다 켜서 카메라를 놓았으면 다시 잡습니다(권한은 이미 있음). 이번 발은 건너뜁니다.
      acquire();
      return;
    }
    if (st.lit) return;
    st.lit = true;
    const tr = st.track, turn = ++pulseTurn;
    tr.applyConstraints({ advanced: [{ torch: true }] }).catch(() => {}).finally(() => {
      if (turn !== pulseTurn) return;
      pulseTimer = setTimeout(() => {
        tr.applyConstraints({ advanced: [{ torch: false }] }).catch(() => {}).finally(() => {
          if (turn === pulseTurn) st.lit = false;
        });
      }, Math.max(30, Math.min(300, ms)));
    });
  },
  /** 지금 켜져 있으면 끕니다(카메라는 유지). */
  off: turnOff,
  /**
   * 시작 화면용 켜기 스위치. 안 되는 폰(iOS, 손전등 없음)에서는 숨깁니다.
   * 반환: 스위치 요소. opts.label / opts.sub 로 글을 바꿀 수 있습니다.
   */
  mountToggle(container, opts = {}) {
    injectCss();
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'pcgh-toggle';
    el.innerHTML = '<span class="pcgh-ico"><svg viewBox="0 0 24 24"><path d="M8 2h8l-1 5H9z"/><path d="M9 7h6v4l-1.5 2v8h-3v-8L9 11z"/><path d="M12 14v2"/></svg></span>' +
      '<span class="pcgh-txt"><b></b><span></span></span><span class="pcgh-sw" aria-hidden="true"></span>';
    const label = opts.label || '총 쏠 때 손전등 번쩍';
    const sub = opts.sub || '안드로이드 · 카메라 권한이 필요해요';
    el.querySelector('b').textContent = label;
    const subEl = el.querySelector('.pcgh-txt span');
    subEl.textContent = sub;
    let holdVisible = false; // '안 돼요' 안내를 잠깐 보여 주는 동안은 숨기지 않습니다
    const paint = () => {
      el.classList.toggle('on', torchState.enabled);
      el.setAttribute('aria-pressed', torchState.enabled ? 'true' : 'false');
      el.hidden = !holdVisible && !torch.supported() && !torchState.enabled;
    };
    el.addEventListener('click', async (e) => {
      e.preventDefault();
      if (torchState.busy) return;
      el.classList.remove('bad');
      if (torchState.enabled) {
        torch.disable();
        subEl.textContent = sub;
        paint();
        return;
      }
      el.classList.add('busy');
      subEl.textContent = '카메라 권한을 확인하는 중…';
      const request = torch.enable(), turn = cameraTurn;
      const ok = await request;
      if (turn !== cameraTurn) {
        if (!torchState.busy) el.classList.remove('busy');
        if (!torchState.busy && !torchState.enabled) subEl.textContent = sub;
        return;
      }
      el.classList.remove('busy');
      if (ok) {
        subEl.textContent = '켜짐 · 쏠 때마다 번쩍여요';
        torch.pulse(90);
        if (typeof opts.onChange === 'function') opts.onChange(true);
      } else {
        el.classList.add('bad');
        subEl.textContent = torchState.pref === 'no' ? '이 폰은 손전등을 켤 수 없어요' : '카메라 권한이 없어 켜지 못했어요';
        if (typeof opts.onChange === 'function') opts.onChange(false);
        if (torchState.pref === 'no') {
          holdVisible = true;
          setTimeout(() => { holdVisible = false; paint(); }, 2400);
        }
      }
      paint();
    });
    paint();
    // 예전에 켜 두었고 카메라 권한이 이미 있으면 조용히 다시 켭니다.
    if (torchState.pref === 'on' && !torchState.enabled && torch.supported()) {
      const tryRestore = () => torch.enable().then((ok) => { paint(); if (ok) subEl.textContent = '켜짐 · 쏠 때마다 번쩍여요'; });
      if (TORCH_SIM) tryRestore();
      else if (NAV.permissions && NAV.permissions.query) {
        const turn = cameraTurn;
        NAV.permissions.query({ name: 'camera' }).then((p) => {
          if (turn === cameraTurn && p.state === 'granted' && !background()) tryRestore();
        }).catch(() => {});
      }
    }
    if (container) container.appendChild(el);
    return el;
  }
};

if (W) {
  document.addEventListener('visibilitychange', () => { if (document.hidden) releaseCamera(); });
  W.addEventListener('pagehide', () => { away = true; releaseCamera(); });
  W.addEventListener('pageshow', () => { away = false; });
}
