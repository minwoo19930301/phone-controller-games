# AR 보물찾기 자료 출처

## 스캔 모델 (Poly Haven, CC0 1.0)
https://polyhaven.com/a/<이름> · 삼각형 수를 줄이고 텍스처를 512~768px webp 로 바꿨습니다.

| 파일 | 원본 |
| --- | --- |
| models/succulent.glb | potted_plant_04 |
| models/plant.glb | potted_plant_02 |
| models/boot.glb | rubber_boots (텍스처의 글자 라벨은 지움) |
| models/books.glb | book_encyclopedia_set_01 (3권만) |
| models/apple.glb | food_apple_01 |
| models/banana.glb | bananas |
| models/duck.glb | rubber_duck_toy |
| models/clock.glb | alarm_clock_01 |
| models/croissant.glb | croissant |
| models/env.hdr | studio_small_09 (256×128 로 줄임) |

## 직접 만든 것
- 파란 공, 마우스, 헤드폰, 머그컵, 우산, 곰 인형, 운동화(상표 없는 캔버스화): `models.js` 에서 three.js 로 만듭니다(텍스처도 코드로 그림).
- thumbs/*.webp: 위 모델을 직접 렌더한 그림.
- 소리: WebAudio 합성(`sfx.js`).

## 방 사진 (시험용 가상 카메라)
- scenes/desk.jpg, floor.jpg, kitchen.jpg: Codex 내장 image_gen 으로 생성(2026-12-23). 상표·글자 없음.

## 시각 인식
- 특징점·매칭·호모그래피(`vision.mjs`)는 직접 작성했습니다. 외부 라이브러리·SDK 를 쓰지 않습니다.
