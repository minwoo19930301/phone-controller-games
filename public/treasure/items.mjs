// 숨길 수 있는 물건. h: 가장 긴 변의 실제 길이(m). glb 가 없으면 models.js 에서 만듭니다.
export const ITEMS = [
  { id: 'succulent', name: '다육 화분', h: 0.2, glb: 'succulent' },
  { id: 'plant', name: '큰 화분', h: 0.5, glb: 'plant' },
  { id: 'sneaker', name: '운동화', h: 0.3 },
  { id: 'boot', name: '장화', h: 0.34, glb: 'boot' },
  { id: 'ball', name: '파란 공', h: 0.17 },
  { id: 'mouse', name: '마우스', h: 0.12 },
  { id: 'headphones', name: '헤드폰', h: 0.23 },
  { id: 'mug', name: '머그컵', h: 0.14 },
  { id: 'umbrella', name: '우산', h: 0.6 },
  { id: 'teddy', name: '곰 인형', h: 0.32 },
  { id: 'duck', name: '오리 장난감', h: 0.2, glb: 'duck' },
  { id: 'books', name: '책', h: 0.26, glb: 'books' },
  { id: 'apple', name: '사과', h: 0.11, glb: 'apple' },
  { id: 'banana', name: '바나나', h: 0.22, glb: 'banana' },
  { id: 'croissant', name: '크루아상', h: 0.18, glb: 'croissant' },
  { id: 'clock', name: '자명종', h: 0.18, glb: 'clock' }
];
export const itemOf = (id) => ITEMS.find((x) => x.id === id) || ITEMS[0];
export const SCALE_MIN = 0.55, SCALE_MAX = 2.4;
