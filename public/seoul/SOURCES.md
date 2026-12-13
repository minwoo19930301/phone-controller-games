# 광화문 배틀로얄의 지도와 제작 자료

서울 광화문을 중심으로 공개 지도의 도로와 건물 윤곽, 지형 고도, 문화유산의 기록 치수와 사진을 종합했습니다. 현장 측량이나 레이저 스캔을 진행하지 않았습니다. 주행 중 보이는 건물 외관, 차로 폭, 시설물 배치, 교통량과 조명에는 추정값과 연출이 포함됩니다.

## 지도 데이터와 이용 조건

지도 데이터 © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). [가공한 데이터베이스 전체 다운로드](./plan.json)에도 원자료와 같은 [Open Data Commons Open Database License 1.0 (ODbL)](https://opendatacommons.org/licenses/odbl/1-0/)을 적용합니다. 아래에 원자료를 선별하고 변환한 절차를 공개합니다. 지형, 3D 모델, 텍스처와 글꼴은 각각 아래의 출처를 참조하세요.

[Overpass API](https://overpass-api.de/)에서 받은 자료의 기준 시각은 **2026년 12월 13일 06:41:58 UTC**입니다. 광화문 부근 동경 126.976815°, 북위 37.57595°를 원점으로 삼았습니다. 게임에서 1단위는 1m이며 +X는 동쪽, +Y는 위쪽, +Z는 남쪽입니다. 위경도를 아래의 지역 평면 근사식으로 변환하고 소수점 둘째 자리까지 저장했습니다. 소수점 자릿수는 좌표의 저장 정밀도입니다.

```text
X = (경도 − 126.976815) × 88,340
Z = (37.57595 − 위도) × 110,990
```

| 항목 | 게임에 넣은 값 | 출처와 가공 방식 |
| --- | --- | --- |
| 도로 | 중심선 297구간, 포장 영역 2개 | OSM 중심선을 X −581~575m, Z −195~978m로 자르고 단순화했습니다. 교차로에서 포장 영역을 합쳤습니다. |
| 차도 폭 | 주요 도로는 차로당 3.24m에 전체 0.72m 추가, 나머지는 차로당 3.05m에 전체 0.4m 추가 | OSM 차로 수가 비어 있으면 도로 등급과 일방통행 여부로 추정했습니다. 세종대로의 8차로 표기 구간은 게임에서 폭 16m, 5차로로 조정했습니다. |
| 건물 외곽 | 1,053개 | OSM 건물 외곽을 단순화했습니다. 일부 지하·공사 중 구조물, 15㎡ 미만 건물, 궁장과 광장에 겹치는 건물을 제외했습니다. 창과 옥상, 간판은 별도로 만들었습니다. |
| 건물 높이 | 높이 태그 119개, 층수 태그 53개, 면적 기반 추정 881개 | `plan.json`의 `buildings` 각 행 마지막 값은 순서대로 `h`, `l`, `a`입니다. 층수에는 3.8m를 곱하고 1.5m를 더했습니다. 세종문화회관 대극장(OSM way 223158436)은 층수 분류를 유지하되 28m로 별도 설정했습니다. 면적 기반 추정에는 OSM ID로 초기화한 난수를 사용했습니다. |
| 동상 중심 | 세종대왕 (8.61, 336.48)m, 이순신 (11.97, 552.93)m | OSM 지점을 (X, Z)로 변환했습니다. 광장 축에 맞춰 두 모델을 약 0.022라디안 돌렸습니다. |
| 수목과 신호 | 수목 113개, 신호 지점 30개 | 지도에 저장한 점의 수입니다. 장면에는 일부 지점만 사용하고 가로수, 화단과 신호등을 별도 배치했습니다. |

## 산 능선과 태양

- [Mapzen Terrain Tiles](https://registry.opendata.aws/terrain-tiles/)를 2026년 12월 13일 AWS 공개 데이터에서 받았습니다. SRTM data courtesy of the U.S. Geological Survey. [원자료 목록](https://github.com/tilezen/joerd/blob/master/docs/data-sources.md), [Mapzen 출처 표기 지침](https://github.com/tilezen/joerd/blob/master/docs/attribution.md), [Skadi 형식 설명](https://github.com/tilezen/joerd/blob/master/docs/formats.md#skadi)을 참고했습니다.
- WGS84 경위도 1° × 1°의 Skadi 타일 [N37E126.hgt.gz](https://s3.amazonaws.com/elevation-tiles-prod/skadi/N37/N37E126.hgt.gz)와 [N37E127.hgt.gz](https://s3.amazonaws.com/elevation-tiles-prod/skadi/N37/N37E127.hgt.gz)에서 각각 3,601 × 3,601개의 고도 표본을 읽었습니다. 광화문 중심 12.8km × 12.8km를 64m 간격으로 최근접 추출한 [relief.bin](./relief.bin)은 북서쪽부터 행마다 동쪽으로 읽는 201 × 201 격자입니다. 단위는 m, 자료형은 리틀엔디언 부호 있는 16비트 정수입니다. 게임은 근경을 평탄하게 처리하고 560~1,200m 구간에서 산으로 이어지도록 높이를 조절합니다.
- [NOAA 태양 위치 계산식](https://gml.noaa.gov/grad/solcalc/solareqns.PDF)을 [sun.mjs](./sun.mjs)에 구현했습니다. 날짜와 한국 표준시(UTC+9)로 연중 경과 비율, 균시차와 태양 적위를 근사해 광화문에서의 태양 방향을 구합니다. ‘서울 현재’는 기기 시계에 따라 분 단위로 갱신합니다. 아침·오후·노을·밤은 2026년 9월 20일의 08:12, 14:42, 17:51, 20:00을 사용합니다. 빛의 세기, 색온도, 안개, 구름과 야간 창문은 게임에서 연출했습니다.

## 문화유산과 광장

게임용 건축물과 동상은 Blender에서 새로 모델링했습니다. 아래 사진은 형태와 색상 참고용으로 보았으며 사진 원본은 모델에 넣지 않았습니다.

| 대상 | 치수 및 표현 근거 |
| --- | --- |
| 광화문 | [문화재청 발굴조사](https://www.newswire.co.kr/newsRead.php?no=279677)의 바닥 34.8 × 14.7m, [복원 상량식 기록](https://www.fnnews.com/news/200911271721334244)의 육축 약 7m와 문루 약 13m를 따랐습니다. 홍예 세 곳은 [한국민족문화대백과사전](https://encykorea.aks.ac.kr/Article/E0002439)을 참고해 1척을 약 0.3094m로 환산했습니다. |
| 월대와 현판 | [K-공감의 복원 해설](https://gonggamadmin.korea.kr/newsContentView.es?b_list=9&code_cd=0102000000&content=NC002&mid=a12602000000&nPage=16&news_id=49d0ab23-ef23-4024-919d-986b58f78e45&section_id=NCCD_PEOPLE)의 월대 길이 48.7m, 너비 29.7m와 어도 약 7m를 반영했습니다. [현판 공개 기사](https://www.khan.co.kr/article/202310131806001/)의 알판 4.276 × 1.138m와 흑색 바탕, 금색 글씨를 참고했습니다. 기와·단청과 계단 비례에는 [월대 사진](https://www.sejongking.co.kr/news/articleView.html?idxno=1501)과 [정면 사진](https://brunch.co.kr/%40dontgiveup/459)을 활용했습니다. |
| 세종대왕 동상 | [서울미래유산의 김영원 작 좌상 기록](https://futureheritage.seoul.go.kr/futureHeritageMeet/futureHeritage/view.do?htNo=393)에 따라 기단 4.2m와 동상 6.2m를 합해 높이 10.4m로 만들었습니다. 해시계·혼천의·측우기는 남쪽 14m에 배치했습니다. |
| 이순신 장군 동상 | [서울미래유산의 김세중 작 입상 기록](https://futureheritage.seoul.go.kr/futureHeritageMeet/futureHeritage/view.do?htNo=391)을 따라 기단 10.5m와 동상 6.5m를 합해 높이 17m로 만들었습니다. 게임에서는 빈손으로 표현했습니다. 두 동상의 얼굴, 의복, 기단 폭과 부조는 사진을 바탕으로 추정했습니다. |
| 광장 | [서울시 광장 사진](https://mediahub.seoul.go.kr/archives/2005250), [서울사랑의 분수 소개](https://love.seoul.go.kr/articles/9025), [내 손안에 서울](https://mediahub.seoul.go.kr/archives/2005249), [서울문화포털](https://culture.seoul.go.kr/culture/bbs/B0000001/view.do?menuNo=200051&nttId=6532&pageIndex=1)을 참고했습니다. 212m 역사물길과 명량분수 안쪽 물줄기 133개를 구현했습니다. 연표는 연도만 새겼고 사헌부 문터, 정원, 벤치와 기둥의 위치는 보행 공간에 맞춰 조정했습니다. |

차량 차체와 표지판, 승강장과 교통 그래픽은 직접 만들었습니다. 버스 색과 노선은 [광화문광장 교통 안내](https://gwanghwamun.seoul.go.kr/ghm/contents/16.do?mid=1009)와 [서울시 교통 안내](https://news.seoul.go.kr/traffic/archives/1706), 승강장과 표지판은 [정류장 사진](https://www.koreatimes.co.kr/southkorea/society/20260113/seoul-commute-disrupted-by-bus-strike-despite-extra-subway-shuttle-service)과 [정류장 01118의 노선 예시](https://allnosun.com/citybus/seoul/stop/01118)를 참고했습니다. 차량 번호는 게임용으로 구성했습니다. 배경 차량은 도로와 광장에 멈춘 잔해로만 등장합니다.

## 재질, 식생, 글꼴과 렌더링

공유 재질과 식생은 [Poly Haven의 CC0 자료](https://polyhaven.com/license)입니다. 바닥과 건물의 일부 패턴, 분수와 물길, 표지판과 화단의 꽃은 실행 중 코드로 그립니다.

- 도로와 보도에는 Dimitrios Savva의 [Clean Asphalt](https://polyhaven.com/a/clean_asphalt), Charlotte Baglioni의 [Concrete Tiles 02](https://polyhaven.com/a/concrete_tiles_02)를 사용했습니다. [공유 표면 자료](../burger/finish/CREDITS.md)에 변환 방법이 있습니다.
- 광화문 석재에는 Rob Tuytel의 [White Plaster 02](https://polyhaven.com/a/white_plaster_02), 동상 기단에는 Dario Barresi, Rico Cilliers, Charlotte Baglioni의 [Concrete Wall 007](https://polyhaven.com/a/concrete_wall_007)을 사용했습니다.
- 하늘은 Greg Zaal과 Jarod Guest의 [Kloppenheim 06 Pure Sky](https://polyhaven.com/a/kloppenheim_06_puresky), 잔디는 Charlotte Baglioni의 [Leafy Grass](https://polyhaven.com/a/leafy_grass)에서 가져왔습니다.
- 나무와 관목은 Rob Tuytel과 Rico Cilliers의 [Island Tree 01](https://polyhaven.com/a/island_tree_01), [Jacaranda Tree](https://polyhaven.com/a/jacaranda_tree), [Fir Tree 01](https://polyhaven.com/a/fir_tree_01), Rico Cilliers의 [Tree Small 02](https://polyhaven.com/a/tree_small_02), James Ray Cock과 Jenelle van Heerden의 [Wild Rooibos Bush](https://polyhaven.com/a/wild_rooibos_bush)를 렌더링해 배치했습니다. 하층 식생은 [Grass Medium 01](https://polyhaven.com/a/grass_medium_01)과 [Grass Medium 02](https://polyhaven.com/a/grass_medium_02)를 사용한 [공유 식생 자료](../golf/nature/CREDITS.md)를 참고하세요.
- 글꼴은 길형진의 [Pretendard](https://github.com/orioncactus/pretendard)와 Jeremy Tribby의 [Barlow Condensed](../kart/Barlow-OFL.txt)이며 둘 다 SIL OFL 1.1입니다. 동상 기단의 일부 한자는 macOS의 Apple SD 산돌고딕 Neo로 윤곽을 만들었습니다. 3D 렌더링은 [Three.js 및 부가 모듈](../kart/Three-LICENSE.txt)의 MIT 라이선스를 따릅니다.

## 데이터와 모델 재생성

[저장소](https://github.com/minwoo19930301/phone-controller-games)의 루트에서 Python 3, NumPy와 Shapely 2를 사용합니다. 아래 질의 범위는 남·서·북·동 순서입니다. 일반 질의는 실행 시점의 자료를 받으므로 OSM 편집 사항에 따라 결과가 달라질 수 있습니다. 배포본에 쓰인 데이터는 [plan.json](./plan.json)에서 바로 받을 수 있습니다.

```sh
mkdir -p .work/city
cat > .work/city/q.txt <<'QUERY'
[out:json][timeout:50][bbox:37.5670,126.9700,37.5778,126.9832];(way[building];way[highway];way[railway=platform];way[place=square];way[leisure=park];way[landuse=grass];node[historic];node[highway=traffic_signals];node[natural=tree];way[amenity=fountain];node[name~"세종대왕|이순신|광화문|월대"];);out geom;
QUERY
curl -fsS --data-urlencode 'data@.work/city/q.txt' https://overpass-api.de/api/interpreter -o .work/city/overpass-api.de.json
curl -fsS https://s3.amazonaws.com/elevation-tiles-prod/skadi/N37/N37E126.hgt.gz -o .work/city/seoul.hgt.gz
curl -fsS https://s3.amazonaws.com/elevation-tiles-prod/skadi/N37/N37E127.hgt.gz -o .work/city/east.hgt.gz
python3 scripts/seoul/map.py .work/city/overpass-api.de.json .work/city/seoul.hgt.gz
```

`map.py`는 첫 고도 파일과 같은 폴더의 `east.hgt.gz`를 자동으로 읽어 동경 127° 동쪽을 채웁니다. 두 결과물의 SHA-256 값은 다음과 같습니다.

```text
1e7032ceb2e072beedbf6a6438ef49d6b928d2401035c6727e45f9ecf43556cd  public/seoul/plan.json
2e8b9cbfeca7c0041d99c2a29c120ca687e6ab267823f45fd30be6532561c827  public/seoul/relief.bin
```

모델은 macOS, 프로젝트 의존성에 포함된 Pretendard와 Blender 4.5 LTS 환경에서 아래 순서로 다시 만들 수 있습니다. 광화문 스크립트는 최초 실행 시 석재 맵을 내려받습니다.

```sh
blender -b --factory-startup -t 5 -P scripts/seoul/gate.py
blender -b -t 3 -P scripts/seoul/statues.py
blender -b -P scripts/seoul/coupe.py
```


## 배틀로얄의 표현

- [외벽 재질과 전시물](./facades/CREDITS.md)에 석재, 금속, 유리 표현과 원본 자료를 기록했습니다. 건물 윤곽을 바탕으로 만든 외벽과 상점 내부는 게임용으로 재구성했습니다.
- 선수는 자신의 휴대폰에서 동물 후드 캐릭터 14종 중 하나를 선택할 수 있습니다. 준비 전에는 본인만 미리 볼 수 있습니다. 준비를 누른 선수만 메인 화면에 등장하며, 준비를 취소하면 다시 비공개로 전환됩니다. 배경 보행자는 등장하지 않으며 AI 선수는 방에서 설정한 경우에만 참가합니다.
- 중계 화면은 각 참가자의 위치와 시선 방향을 받아 1인칭 화면을 그립니다. 휴대폰 화면이나 전면 카메라 영상은 전송하지 않습니다. 멀리서도 참가자를 알아볼 수 있도록 넓은 중계 구도에서는 캐릭터와 탑승 차량을 확대해 표시합니다.
- 무너진 담장과 콘크리트, 뒤집힌 차, 건물의 그을음과 도로의 균열은 게임을 위해 상상한 연출입니다. [엄폐물 배치](./ruin-layout.mjs)는 화면과 서버의 충돌 판정에 공통으로 쓰입니다.
- 지하차도와 승강기, 건물 5동의 외관·1층·옥상은 게임을 위해 설계한 가상의 공간입니다. [지형 정보](./levels.mjs)와 [입체 장면](./level-view.js)은 같은 좌표와 층 높이를 사용합니다. [오토바이·버기·밴](./vehicles.js)은 코드로 제작했습니다.
- 아이템, 장애물, 주차된 경기 차량, 구역 경계와 출발 지점은 이 게임의 경기 규칙에 맞춰 배치했습니다.

## 동물 후드 캐릭터

[Animal Hood Girl VTuber](https://github.com/flam-ing/animal-hood-girl-vtuber/tree/722d97162d9e0deb3469cdc2257b3ce4b8d78ae8)의 VRM 14개와 각 모델에 맞춘 후드, 귀, 손목 장식 등을 사용했습니다. 원본 프로젝트가 밝힌 기반 모델은 pixiv VRoid의 Sendagaya Shino입니다. 각 VRM의 메타데이터에는 `licenseName: CC0`가 기록되어 있습니다. 각 본체 GLB의 `asset.extras`에 원본 VRM의 SHA-256을 보관합니다.

[아바타 로더](./hoods.js)는 원본 머리색과 눈매를 적용하고 눈 깜빡임과 달릴 때의 표정을 조절합니다. [보행 및 손동작 변환](./retarget.js)은 각 모델의 관절 길이에 맞춰 자세를 풉니다. 휴대폰에서 사용할 수 있게 텍스처 해상도와 표정 수를 줄이고 게임용 셀 셰이딩을 적용했습니다. 동물 장식은 뼈대에 부착하고 꼬리는 주행 자세에 맞춰 조정했습니다. 원본 앱의 카메라 추적과 리액션 효과는 포함하지 않습니다.

원본 프로젝트를 위 버전으로 `.work/vrm/upstream`에 체크아웃한 뒤 Node.js 24와 cwebp가 있는 환경에서 아래 명령을 실행하면 모델을 다시 만들 수 있습니다. 배포 서버에서는 변환된 GLB만 사용합니다.

```sh
npm install --prefix .work/vrm/costumes --no-save --ignore-scripts three@0.185.1 typescript@5.9.3 meshoptimizer@0.20.0 @pixiv/three-vrm@3.5.5
node scripts/seoul/bake-avatars.cjs .work/vrm/upstream .work/vrm/costumes
node scripts/seoul/bake-costumes.mjs .work/vrm/upstream
```

## 광장 사운드

중계 음악과 환경음은 `broadcast-audio.js`에서 실시간으로 합성합니다. 장비 9종과 명중음은 [공통 효과음의 CC0 녹음](../common/sfx/CREDITS.md)을 재편집해 만들었습니다. `node scripts/seoul/bake-impacts.mjs`로 원본 녹음 목록과 배합을 확인하고 FFmpeg로 `impact-bank.mp3`를 다시 만들 수 있습니다.
