// 그려서 맞혀요: 제시어 목록(직접 쓴 목록입니다). 일상에서 흔히 보는 명사 위주로, 손가락으로 그릴 만한 것만 골랐습니다.
// 형식: 한글/영어 를 쉼표로 이어 씁니다(영어의 띄어쓰기는 그대로). 한글 낱말에는 띄어쓰기를 넣지 않습니다.
// 같은 낱말이 두 범주에 겹치지 않게 합니다(scripts/test-draw.mjs 가 확인).
const RAW = {
  food: ['음식', `사과/apple, 바나나/banana, 딸기/strawberry, 수박/watermelon, 포도/grapes, 귤/tangerine, 복숭아/peach, 레몬/lemon, 파인애플/pineapple,
    당근/carrot, 옥수수/corn, 고구마/sweet potato, 감자/potato, 토마토/tomato, 버섯/mushroom, 양파/onion, 오이/cucumber, 호박/pumpkin,
    피자/pizza, 햄버거/hamburger, 라면/ramen, 김밥/gimbap, 떡볶이/tteokbokki, 치킨/fried chicken, 계란/egg, 빵/bread, 케이크/cake, 쿠키/cookie,
    도넛/donut, 아이스크림/ice cream, 사탕/candy, 초콜릿/chocolate, 팝콘/popcorn, 샌드위치/sandwich, 핫도그/hot dog, 우유/milk, 커피/coffee,
    주스/juice, 김치/kimchi, 만두/dumpling, 국수/noodles, 샐러드/salad, 소시지/sausage, 치즈/cheese, 감/persimmon, 땅콩/peanut, 마카롱/macaron,
    와플/waffle, 푸딩/pudding`],
  animal: ['동물', `강아지/puppy, 고양이/cat, 토끼/rabbit, 곰/bear, 사자/lion, 호랑이/tiger, 코끼리/elephant, 기린/giraffe, 원숭이/monkey, 펭귄/penguin,
    돼지/pig, 소/cow, 말/horse, 양/sheep, 닭/chicken, 오리/duck, 개구리/frog, 뱀/snake, 거북이/turtle, 악어/crocodile, 물고기/fish, 고래/whale,
    상어/shark, 문어/octopus, 오징어/squid, 게/crab, 새우/shrimp, 나비/butterfly, 벌/bee, 개미/ant, 거미/spider, 달팽이/snail, 잠자리/dragonfly,
    부엉이/owl, 독수리/eagle, 앵무새/parrot, 다람쥐/squirrel, 여우/fox, 늑대/wolf, 사슴/deer, 판다/panda, 캥거루/kangaroo, 낙타/camel,
    하마/hippo, 돌고래/dolphin, 박쥐/bat, 공룡/dinosaur, 쥐/mouse, 고슴도치/hedgehog, 해파리/jellyfish, 불가사리/starfish`],
  thing: ['물건', `의자/chair, 책상/desk, 침대/bed, 시계/clock, 우산/umbrella, 가방/bag, 안경/glasses, 모자/hat, 신발/shoes, 양말/socks, 장갑/gloves,
    열쇠/key, 가위/scissors, 연필/pencil, 책/book, 공책/notebook, 지우개/eraser, 컵/cup, 숟가락/spoon, 젓가락/chopsticks, 칼/knife, 냄비/pot,
    프라이팬/frying pan, 전화기/telephone, 컴퓨터/computer, 텔레비전/television, 냉장고/refrigerator, 선풍기/fan, 전구/light bulb, 촛불/candle,
    거울/mirror, 빗/comb, 칫솔/toothbrush, 비누/soap, 수건/towel, 베개/pillow, 이불/blanket, 문/door, 창문/window, 계단/stairs, 사다리/ladder,
    망치/hammer, 톱/saw, 풍선/balloon, 인형/doll, 선물/gift, 카메라/camera, 지갑/wallet, 반지/ring, 왕관/crown, 리모컨/remote, 헤드폰/headphones`],
  nature: ['자연', `해/sun, 달/moon, 별/star, 구름/cloud, 무지개/rainbow, 비/rain, 눈사람/snowman, 번개/lightning, 산/mountain, 바다/sea, 강/river,
    폭포/waterfall, 화산/volcano, 섬/island, 나무/tree, 꽃/flower, 장미/rose, 해바라기/sunflower, 튤립/tulip, 선인장/cactus, 단풍잎/maple leaf,
    잔디/grass, 불/fire, 파도/wave, 사막/desert, 동굴/cave, 지구/earth, 토네이도/tornado, 조개/seashell, 돌/stone, 얼음/ice, 눈송이/snowflake,
    연못/pond, 숲/forest, 씨앗/seed, 모닥불/campfire, 우주/space, 혜성/comet`],
  vehicle: ['탈것·장소', `자동차/car, 버스/bus, 기차/train, 비행기/airplane, 배/ship, 자전거/bicycle, 오토바이/motorcycle, 헬리콥터/helicopter, 로켓/rocket,
    잠수함/submarine, 트럭/truck, 소방차/fire truck, 구급차/ambulance, 택시/taxi, 지하철/subway, 열기구/hot air balloon, 학교/school, 병원/hospital,
    집/house, 성/castle, 다리/bridge, 등대/lighthouse, 텐트/tent, 놀이공원/theme park, 관람차/ferris wheel, 신호등/traffic light, 도서관/library,
    시장/market, 공원/park, 풍차/windmill, 탑/tower, 피라미드/pyramid, 지붕/roof, 수영장/swimming pool, 공항/airport, 주차장/parking lot,
    우체통/mailbox, 분수/fountain, 미끄럼틀/slide, 그네/swing`],
  body: ['몸·옷', `코/nose, 입/mouth, 귀/ear, 손/hand, 발/foot, 머리카락/hair, 이빨/tooth, 혀/tongue, 손가락/finger, 뼈/bone, 심장/heart, 치마/skirt,
    바지/pants, 티셔츠/t-shirt, 원피스/dress, 코트/coat, 잠옷/pajamas, 목도리/scarf, 넥타이/necktie, 운동화/sneakers, 장화/rain boots, 마스크/mask,
    리본/ribbon, 단추/button, 가발/wig, 수영복/swimsuit, 한복/hanbok, 교복/school uniform, 앞치마/apron, 배낭/backpack, 선글라스/sunglasses`],
  play: ['놀이·취미', `축구/soccer, 야구/baseball, 농구/basketball, 배구/volleyball, 테니스/tennis, 볼링/bowling, 탁구/table tennis, 골프/golf, 수영/swimming,
    스키/skiing, 스케이트/ice skating, 낚시/fishing, 줄넘기/jump rope, 연/kite, 눈싸움/snowball fight, 숨바꼭질/hide and seek, 비눗방울/soap bubble,
    블록/building blocks, 퍼즐/puzzle, 체스/chess, 주사위/dice, 카드/playing cards, 바둑/baduk, 윷놀이/yutnori, 팽이/spinning top, 불꽃놀이/fireworks,
    생일/birthday, 파티/party, 노래방/karaoke, 피아노/piano, 기타/guitar, 드럼/drums, 바이올린/violin, 트럼펫/trumpet, 마이크/microphone,
    영화/movie, 그림/painting, 만화/comic book, 게임기/game console, 요요/yo-yo, 곰인형/teddy bear, 눈썰매/sled, 캠핑/camping, 소풍/picnic`],
  fantasy: ['직업·상상', `의사/doctor, 경찰/police officer, 소방관/firefighter, 요리사/chef, 선생님/teacher, 우주인/astronaut, 해적/pirate, 마녀/witch,
    유령/ghost, 용/dragon, 인어/mermaid, 천사/angel, 로봇/robot, 외계인/alien, 공주/princess, 왕/king, 기사/knight, 도깨비/goblin, 요정/fairy,
    산타/Santa Claus, 좀비/zombie, 마법사/wizard, 닌자/ninja, 광대/clown, 간호사/nurse, 농부/farmer, 가수/singer, 화가/painter, 카우보이/cowboy,
    해골/skull, 유니콘/unicorn, 괴물/monster`]
};

/** 범주 목록 [{ id, label }] */
export const CATEGORIES = Object.entries(RAW).map(([id, [label]]) => ({ id, label }));

/** 낱말 전체 [{ ko, en, cat }] */
export const WORDS = [];
for (const [cat, [, body]] of Object.entries(RAW)) {
  for (const part of body.split(',')) {
    const s = part.trim();
    if (!s) continue;
    const [ko, en] = s.split('/');
    WORDS.push({ ko: ko.trim(), en: (en || '').trim(), cat });
  }
}

/** 고른 범주('all' 이면 전부)의 낱말들 */
export function wordsOf(cat) {
  if (!cat || cat === 'all') return WORDS;
  const list = WORDS.filter((w) => w.cat === cat);
  return list.length ? list : WORDS;
}
