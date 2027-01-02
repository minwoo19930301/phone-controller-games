# ar-person: 카메라로 겨눈 사람이 누구인지 알아보기

게임 규칙은 없습니다. 폰 뒤 카메라에서 사람을 찾고(MediaPipe EfficientDet-Lite0, 0.10.35 고정), 옷 색 특징값으로 명단 중 누구인지 고릅니다.
사진·영상은 폰 밖으로 나가지 않습니다. 보내도 되는 것은 `{ d, cu, cl }`(상·하의 특징값 28개씩, 색 두 개)뿐입니다.

| 파일 | 내용 |
| --- | --- |
| `ar-person.js` | 폰에서 쓰는 API (카메라·모델·추적·등록·조준) |
| `track.mjs` | 순수 계산. 가끔 오는 검출과 매 장면의 움직임을 합친 추적, 엇갈림·가림 처리, 누구인지 유지 |
| `flow.mjs` | 순수 계산. 작은 흑백 장면 두 장으로 카메라와 사람이 움직인 만큼 재기 |
| `silhouette.mjs` | 순수 계산. 모델 없이 만드는 부드러운 사람 윤곽(몸에 빛 입히기용) |
| `body.js` `body-worker.js` `body.mjs` | `outline: true` 일 때만. 사람 가르기 모델(MediaPipe Selfie Segmenter 약 250KB)로 진짜 몸 모양을 따로 찾습니다. `body.mjs` 는 순수 계산 |
| `person.mjs` | 순수 계산 (특징값, 비교, `identifyIn`, `aimAt`, `lookalikes`, `suggestColor`, `adapt`, `validDescriptor`, `regions`, `distanceFor`, `lightGain`). 큰 화면·node 에서도 import |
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
  outline: false, // true 면 몸에 빛을 입히는 게임용. ap.silhouette 가 진짜 몸 모양을 돌려줍니다
  view,           // <canvas> (선택). 추적에 쓴 바로 그 장면을 그려 줍니다. 사람에게 효과를 붙일 때는 <video> 대신 이것을 보이세요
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
const hit = ap.aim({ pad: 0.04 });   // { pad, hold: 이미 겨누던 track.id, holdPad: 0.16 } 이면 조금 벗어나도 놓지 않습니다
// null | { slot, confidence, why, box, zone, size, descriptor, track }
//   slot: 명단의 누구 또는 null. confidence: 1 확실 · 0.5 헷갈림(절반만 믿기) · 0 모름
//   why : slot 이 null 인 까닭 'unsure'(비슷한 옷) | 'stranger'(명단에 없음)
//   box : 검출 좌표. ap.toScreen(box, innerWidth, innerHeight) 로 화면 좌표
//   zone: 'torso' | 'limb'.  size: 사람 키 / 화면 높이 (거리 어림은 distanceFor(size))
//   descriptor: 큰 화면에서 다시 판정할 때 보낼 값
ap.cameraStalled; // 카메라 그림이 2초 넘게 멈춤(전화·다른 앱). true 면 안내하고 openCamera 를 다시 부르기. 이때 tracks 는 비어 있습니다
ap.tracks;   // 보이는 모든 사람 [{ id, box, slot, confidence, why, d, shaky }]. box 는 지금 장면의 자리입니다(검출 때가 아니라 매 장면 옮깁니다)
             // box.w 는 벌린 팔다리를 뺀 몸통 폭, box.tall 은 발이 가려져도 기억하는 전체 키. shaky: 화면이 멈칫한 직후라 자리를 믿기 어려움
ap.silhouette(track); // { data(0~255), w, h, rect } 부드러운 윤곽. 부른 사람만 계산합니다. 부르면 옷 색이 몰린 쪽으로 그 사람의 box.x 도 조금 고칩니다
                      // outline: true 이고 모델이 찾은 지 0.4초 안이면 sharp: true 인 진짜 몸 모양(72×90)입니다. 모델이나 워커를 못 쓰면 위의 부드러운 윤곽이 그대로 나옵니다
ap.shift;    // 카메라가 돈 만큼의 합 { x, y }(검출 좌표). 허공에 남는 효과를 그 장소에 붙여 둘 때
ap.picture; ap.seq; // 지금 장면의 작은 사본(긴 변 320, RGBA)과 장면 번호. 빛을 재는 데 쓰고 폰 밖으로 보내지 마세요

// 6) 끄기 (카메라·워커 해제). 다시 쓰려면 새로 만듭니다
ap.stop();
```

누구인지는 여러 번 본 뒤에만 바뀝니다. 처음 알아볼 때는 닮은 정도 0.72, 이어서 알아볼 때는 0.68 이 필요합니다(두 명 판은 상관없음). 같은 사람으로 둘이 보이면 덜 닮은 쪽은 모르는 사람이 됩니다.
특징값은 장면의 노출과 조명 색을 덜어 낸 뒤 만듭니다(`lightGain`). 이 보정이 없던 때 등록한 값과 섞어 쓰지 마세요.
5분이 지나면 발열을 줄이려고 검출을 절반으로 줄이고 그 사이는 움직임 추적이 메웁니다. 폰이 느리거나 5분이 지나면 움직임도 한 장면 걸러 재고 사이는 속도로 옮깁니다(`ap.info.thrifty`).

`<video>`, `<canvas>` 는 CSS `object-fit: cover` 로 전체 화면에 두면 조준점이 화면 가운데와 맞습니다.

## 큰 화면

`import { identifyIn, validDescriptor, lookalikes, similarity } from '/common/ar-person/person.mjs'`.
받은 특징값은 `validDescriptor` 로 확인하고, 판정 권한이 큰 화면이면 폰이 보낸 `descriptor` 를 `identifyIn(d, roster, shooterSlot)` 로 다시 비교합니다.

## 시험

`?fakecam=1` 로 카메라 없이 검출까지 실제로 돕니다. 가짜 상대의 특징값은 `demo/profiles.json` 을 씁니다.
움직이는 화면은 크롬의 `--use-file-for-fake-video-capture` 로 getUserMedia 경로 그대로 확인했습니다. 쓴 영상은 three.js 로 그린 방을 손에 든 카메라처럼 흔들며 찍고, 예시 사진 속 인물을 오려 세워 걷게 한 합성 영상입니다(보통, 어두움, 역광. 촬영한 실제 영상이 아닙니다). 만드는 스크립트는 저장소 밖 `.work/ar/lasertag/tools/` 에 있습니다.
역광: 하얗게 날아간 점이 장면의 12%를 넘으면 옷 밝기를 세 가지로 되돌려 보고 명단과 가장 닮은 것을 씁니다(`bestLift`). 합성 영상으로만 확인했습니다.
확인한 범위는 데스크톱 헤드리스 크롬뿐이고(CPU 4배 느리게 포함) 실제 아이폰·안드로이드는 아직 확인하지 않았습니다.
