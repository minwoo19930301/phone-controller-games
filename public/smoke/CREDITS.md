# 가상 흡연실 출처

상표·로고·글자가 있는 그림은 쓰지 않았습니다.

| 파일 | 만든 방법 | 라이선스 |
| --- | --- | --- |
| `img/lounge.webp` | OpenAI image_gen(Codex CLI)으로 2026-12-23 생성 | 직접 생성한 이미지 |
| `img/hand1.webp` ~ `hand4.webp` | 같은 방법(초록 배경 생성 뒤 ffmpeg 로 배경 제거) | 직접 생성한 이미지 |
| `img/table.webp` | 같은 방법 | 직접 생성한 이미지 |
| `img/ashtray.webp` | 같은 방법(배경 제거) | 직접 생성한 이미지 |

담배·담뱃갑·라이터·불꽃·연기는 코드로 그립니다(three.js). 소리는 모두 WebAudio 합성이고 녹음 파일은 없습니다.

## 3D 라운지

현재 큰 화면의 손은 `scripts/lounge-hand.py`로 만든 자체 모델 `hand.glb`입니다. 실내, 가구, 야경, 시계와 휴대폰용 재떨이도 메시로 렌더링합니다. 위 표의 이미지들은 이전 버전의 자료입니다. 조명과 가구 표면은 [버거 크루와 공유하는 Poly Haven CC0 자료](../burger/finish/CREDITS.md) 중 Warm Restaurant, Kitchen Wood, Herringbone Parquet를 사용합니다.
