# ar-person: 카메라로 겨눈 사람이 누구인지 알아보기

게임 규칙은 없습니다. 폰 뒤 카메라에서 사람을 찾고(MediaPipe EfficientDet-Lite0, 0.10.35 고정), 옷 색 특징값으로 명단 중 누구인지 고릅니다.
사진·영상은 폰 밖으로 나가지 않습니다. 보내도 되는 것은 `{ d, cu, cl }`(상·하의 특징값 28개씩, 색 두 개)뿐입니다.

| 파일 | 내용 |
| --- | --- |
| `ar-person.js` | 폰에서 쓰는 API (카메라·모델·추적·등록·조준) |
| `person.mjs` | 순수 계산 (특징값, 비교, `identifyIn`, `aimAt`, `lookalikes`, `suggestColor`, `adapt`, `validDescriptor`, `regions`, `distanceFor`). 큰 화면·node 에서도 import |
| `camera.js` | 진짜 카메라와 가짜 카메라 |
| `detector.js` `detect-core.js` `detect-worker.js` | 모델 받기, 워커 |
| `demo/` | 예시 사진 3장과 `profiles.json`(사진 속 5명의 특징값) |

## 폰

```js
import { createArPerson } from '/common/ar-person/ar-person.js';
const q = new URLSearchParams(location.search);
const ap = createArPerson({
  video,          // <video> (진짜 카메라)
  canvas,         // <canvas> (가짜 카메라를 그릴 곳)
  fake: q.has('fakecam') ? { scene: q.get('scene') || 1, look: [0.5, 0.4], zoom: 1.3 } : null
});

// 1) 카메라 열기 (탭 안에서). 'environment' 뒤, 'user' 앞. 실패하면 던집니다(e.name).
await ap.openCamera('environment');
// 2) 모델 받기 (처음 한 번 약 11MB, 진행률 0~1). 실패하거나 15초 동안 아무것도 안 오면 던집니다.
await ap.load((p) => bar(p));
ap.start();                       // 매 프레임 검출·추적 시작
ap.onFrame((now) => draw(now));   // 선택

// 3) 옷 등록: 친구가 이 폰으로 나를 찍음(뒤) 또는 앞 카메라로 직접
const profile = await ap.register({ seconds: 4, onState: ({ left, visible }) => {} }); // { d, cu, cl } | null
ap.cancelRegister();

// 4) 명단 넣기 (큰 화면이 돌려준 것). self 는 내 자리
ap.setRoster([{ slot: 1, d }, { slot: 2, d: null }], { self: 1 /*, anyPerson */ });

// 5) 지금 겨눈 사람 (화면 가운데)
const hit = ap.aim({ pad: 0.04 });
// null | { slot, confidence, why, box, zone, size, descriptor, track }
//   slot: 명단의 누구 또는 null. confidence: 1 확실 · 0.5 헷갈림(절반만 믿기) · 0 모름
//   why : slot 이 null 인 까닭 'unsure'(비슷한 옷) | 'stranger'(명단에 없음)
//   box : 검출 좌표. ap.toScreen(box, innerWidth, innerHeight) 로 화면 좌표
//   zone: 'torso' | 'limb'.  size: 사람 키 / 화면 높이 (거리 어림은 distanceFor(size))
//   descriptor: 큰 화면에서 다시 판정할 때 보낼 값
ap.cameraStalled; // 카메라 그림이 2초 넘게 멈춤(전화·다른 앱). true 면 안내하고 openCamera 를 다시 부르기. 이때 tracks 는 비어 있습니다
ap.tracks;   // 보이는 모든 사람 [{ box, slot, confidence, why, d }]

// 6) 끄기 (카메라·워커 해제). 다시 쓰려면 새로 만듭니다
ap.stop();
```

`<video>`, `<canvas>` 는 CSS `object-fit: cover` 로 전체 화면에 두면 조준점이 화면 가운데와 맞습니다.

## 큰 화면

`import { identifyIn, validDescriptor, lookalikes, similarity } from '/common/ar-person/person.mjs'`.
받은 특징값은 `validDescriptor` 로 확인하고, 판정 권한이 큰 화면이면 폰이 보낸 `descriptor` 를 `identifyIn(d, roster, shooterSlot)` 로 다시 비교합니다.

## 시험

`?fakecam=1` 로 카메라 없이 검출까지 실제로 돕니다. 가짜 상대의 특징값은 `demo/profiles.json` 을 씁니다.
확인한 범위는 데스크톱 헤드리스 크롬뿐이고 실제 아이폰·안드로이드는 아직 확인하지 않았습니다.
