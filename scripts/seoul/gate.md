# 광화문과 월대

2023년 월대와 현판 복원 이후 남쪽 광장에서 바라본 모습을 기준으로 Blender에서 새로 만든 건축 모형입니다. 공개된 발굴·복원 치수와 정면 사진을 참고했습니다. 현장 측량이나 레이저 스캔은 수행하지 않았습니다.

## 치수와 시각 자료

- [문화재청의 광화문지 발굴조사 발표](https://www.newswire.co.kr/newsRead.php?no=279677)에 기단석 기준 동서 34.8m와 남북 14.7m가 기록되어 있습니다. 게임 속 육축의 바닥도 이 크기입니다.
- [복원 상량식 기록](https://www.fnnews.com/news/200911271721334244)에 나온 육축 약 7m와 문루 약 13m를 기준으로 높이를 잡았습니다. 모형의 용마루는 월대 위로 약 19.8m이며 끝 장식이 조금 더 높습니다.
- [한국민족문화대백과사전의 광화문 항목](https://encykorea.aks.ac.kr/Article/E0002439)을 참고해 홍예 세 곳의 폭과 높이를 달리했습니다. 길이는 한 척을 약 0.3094m로 가정해 환산했습니다.
- [정책주간지 K-공감의 월대 해설](https://gonggamadmin.korea.kr/newsContentView.es?b_list=9&code_cd=0102000000&content=NC002&mid=a12602000000&nPage=16&news_id=49d0ab23-ef23-4024-919d-986b58f78e45&section_id=NCCD_PEOPLE)을 따라 월대 본체의 길이는 48.7m, 너비는 29.7m, 어도는 약 7m로 설정했습니다.
- [2023년 현판 공개 기사](https://www.khan.co.kr/article/202310131806001/)에 제시된 알판의 크기 4.276m × 1.138m와 검정 바탕, 금색 글자를 적용했습니다. 글씨는 획을 직접 그려 표현했습니다.
- [세종대왕신문의 월대 사진](https://www.sejongking.co.kr/news/articleView.html?idxno=1501)과 [정면 사진](https://brunch.co.kr/%40dontgiveup/459)을 보며 세부 비례를 조정했습니다. 사진 자체는 모델에 포함하지 않았습니다.

기와의 곡률, 단청 문양, 서수 조각, 계단의 높이, 궁장의 단차, 안쪽 전각과 행각의 배치 등은 거리 시점에 맞춘 추정치입니다. 좌우 궁장은 문 중심에서 각각 약 140m까지 표현했습니다.

## 재질과 재생성

돌 표면에는 Rob Tuytel의 [White Plaster 02](https://polyhaven.com/a/white_plaster_02) 확산색 맵을 광물 입자 표현에 썼습니다. Poly Haven의 [CC0](https://polyhaven.com/license) 자료입니다. 최초 실행 시 이 파일을 내려받고 이후에는 로컬 캐시를 재사용합니다.

저장소 루트에서 Blender 4.5 LTS로 아래 명령을 실행하면 모델이 public/seoul/gate.glb에 저장됩니다. 미리보기는 .work/city 아래에 생깁니다.

~~~sh
blender -b --factory-startup -t 5 -P scripts/seoul/gate.py -- --preview
~~~

glTF의 원점은 문 중심 지면이며 +Y가 위, +Z가 광장 방향입니다. 정점은 KHR_mesh_quantization으로 압축되어 각 노드의 스케일을 유지해야 합니다. 입구에서 약 7.35~53.75m 앞까지 월대가 이어지고, 53.75~56.05m 구간에 계단이 있습니다. 바닥 면 높이는 월대 0.735m, 중앙 어도 0.793m입니다.
