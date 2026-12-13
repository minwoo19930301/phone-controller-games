# 광화문 건물 외벽과 거리 전시물

주변 건물의 위치와 평면은 [광화문 지도 자료](../SOURCES.md)를 따릅니다. 입면은 현장 스캔이나 건축 도면을 사용하지 않고 외관 자료에서 관찰한 특징을 조합해 게임용으로 구성했습니다. 일부 건물의 높이와 창호, 옥상 시설, 저층부의 입구와 실내, 간판 위치는 추정입니다. 전시물의 디자인·문구와 점등 패턴은 게임을 위해 만들었습니다. 전시 정보와 영업 현황을 실시간으로 표시하지 않습니다.

## 재질

세 종류 모두 [Poly Haven의 CC0 자료](https://polyhaven.com/license)입니다. 1K JPEG 원본의 Diffuse, Rough, nor_gl 표면 맵을 받아 각 파일의 MD5를 제공 자료와 대조했습니다. 모바일 화면을 고려해 512픽셀 WebP로 인코딩했습니다. 법선과 거칠기 맵은 선형으로, 색상은 sRGB로 읽습니다.

- [Concrete Tile Facade](https://polyhaven.com/a/concrete_tile_facade) — Charlotte Baglioni
- [Exterior Wall Cladding 03](https://polyhaven.com/a/exterior_wall_cladding_03) — Charlotte Baglioni
- [Granite Tile 04](https://polyhaven.com/a/granite_tile_04) — Amal Kumar

각 원본 경로는 `https://api.polyhaven.com/files/<asset>`에서 해당 맵의 `1k.jpg.url`로 확인할 수 있습니다. 변환에 사용한 명령은 아래와 같습니다.

```sh
cwebp -quiet -resize 512 512 -q 82 source.jpg -o asset-map.webp
```

## 입면 참고 자료

- [대한민국역사박물관 소식지](https://www.much.go.kr/webzine/vol38/sub/sub1.html)의 밝은 수직 루버와 전면 전시 현수막
- [전자신문 교보생명 사옥 사진](https://img.etnews.com/photonews/2302/1618790_20230203140735_631_0001.jpg)의 적갈색 수평 띠와 유리창 배열
- [연합뉴스의 광화문 미디어월 기사](https://www.yna.co.kr/view/AKR20250909050600017)에서 설명한 저층부 대형 미디어월
- [서울연구데이터서비스 세종문화회관 자료](https://data.si.re.kr/photo/06W05902Dc80000)의 긴 처마와 열주

외부 사진은 배포물에 삽입하지 않았습니다.
