# 광화문광장 조형물과 포장

## 기준과 표현 범위

- [서울미래유산의 세종로 세종대왕 동상 기록과 사진](https://futureheritage.seoul.go.kr/futureHeritageMeet/futureHeritage/view.do?htNo=393)을 참고했다. 김영원의 좌상은 기단 높이 4.2m, 동상 높이 6.2m, 전체 높이 10.4m다. 앞쪽의 해시계·혼천의·측우기는 모델 안에서 기단 중심으로부터 남쪽 14m에 배치했다.
- [서울미래유산의 이순신 동상 기록과 사진](https://futureheritage.seoul.go.kr/futureHeritageMeet/futureHeritage/view.do?htNo=391)을 참고했다. 김세중의 입상은 기단 높이 10.5m에 동상 높이 6.5m로 총 17m다. 게임 속 인물은 빈손으로 서 있다.
- [서울시가 공개한 광장 사진](https://mediahub.seoul.go.kr/archives/2005250)에서 연표 돌판, 세종대왕 동상 뒤의 기둥, 판석 줄눈, 정원과 분수의 생김새를 참고했다. [서울사랑의 분수 소개](https://love.seoul.go.kr/articles/9025)를 참고해 명량분수 안쪽에는 물줄기 133개를 배치하고 외곽에 두 줄의 곡선을 더했다.
- [내 손안에 서울](https://mediahub.seoul.go.kr/archives/2005249)과 [서울문화포털의 광장 소개](https://culture.seoul.go.kr/culture/bbs/B0000001/view.do?menuNo=200051&nttId=6532&pageIndex=1)를 참고해 212m 역사물길과 사헌부 문터를 표현했다. 기둥에 새긴 글은 훈민정음 서문 일부를 현대어로 풀어 썼다. 물길 옆 연표는 연도만 간략히 새겼고, 경관과 보행 폭을 고려해 물길과 유구의 위치를 조정했다.

공개 자료의 높이와 길이를 기준으로 지오메트리를 직접 설계했다. 기단 폭과 층별 비례, 얼굴, 의복, 부조, 식재와 시설물 배치는 사진을 토대로 추정하거나 단순화했다. 현장 측량과 3D 스캔은 하지 않았다. 사진 원본은 게임에 포함하지 않았다.

## 생성과 검증

저장소 루트에서 의존성을 설치한 다음 macOS의 Blender로 생성한다.

```sh
blender -b -t 3 -P scripts/seoul/statues.py
```

마지막에 `-- preview`를 붙이면 검증용 정지 화면을 `.work/statues/`에 저장한다. 모델의 단위는 미터이고 지면의 기단 중심이 원점이다. GLB에서 +Y는 위쪽, +X는 동쪽, +Z는 남쪽을 가리킨다. 그림자 접촉부의 명암은 정점 색상으로 구웠다.

기단에 새긴 Pretendard Bold와 Apple SD 산돌고딕 Neo의 글자는 생성 시 메시로 변환한다. 석재 표면에는 기존 카트 게임의 `public/kart/textures/Concrete.jpg`([Poly Haven Concrete Wall 007](https://polyhaven.com/a/concrete_wall_007), CC0)을 재사용했다. `public/seoul/plaza.js`가 생성하는 바닥과 물길, 연표, 식재 텍스처는 실행 시 캔버스에 그린다.
