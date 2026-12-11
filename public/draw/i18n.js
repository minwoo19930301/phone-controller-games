// 그려서 맞혀요 번역 사전(큰 화면 + 폰 공용). 한국어 원문이 열쇠입니다. 공통 문구는 /common/i18n-common.js 에 있습니다.
// 영어(en)만 채웠습니다. 일본어·중국어는 아직 없어서 원문(한국어)으로 보이고, 그 밖의 언어는 자동 번역 위젯이 맡습니다.
// 영어 모드에서는 제시어도 영어 목록(words.mjs 의 en)으로 바뀝니다.
import '/common/i18n-common.js';
import { register } from '/common/i18n.js';

// [원문, en]
const ROWS = [
  ['그려서 맞혀요', 'Draw & Guess'],
  ['그려서 맞혀요 컨트롤러', 'Draw & Guess controller'],
  ['방 {code}', 'Room {code}'],
  ['2~10인 · 그리고 맞히기', '2–10 players · draw and guess'],
  ['폰으로 그리고, 말하거나 써서 맞혀요', 'Draw on your phone, guess by typing or speaking'],
  ['그리는 시간', 'Draw time'], ['60초', '60 s'], ['80초', '80 s'], ['100초', '100 s'],
  ['바퀴 수', 'Rounds'], ['1바퀴', '1 round'], ['2바퀴', '2 rounds'], ['3바퀴', '3 rounds'], ['한 사람이 한 번씩 그려요', 'Everyone draws once'],
  ['제시어 범주', 'Word category'], ['모두', 'All'],
  ['음식', 'Food'], ['동물', 'Animals'], ['물건', 'Things'], ['자연', 'Nature'], ['탈것·장소', 'Vehicles & places'], ['몸·옷', 'Body & clothes'], ['놀이·취미', 'Play & hobbies'], ['직업·상상', 'Jobs & fantasy'],
  ['범주', 'Category'],
  ['화면을 한 번 눌러 소리 켜기', 'Click the screen once to turn the sound on'],
  ['방 코드', 'Room code'], ['턴', 'Turn'],
  ['비어 있음', 'Empty'], ['준비 완료', 'Ready'], ['자리 잡음', 'Seated'], ['연결됨', 'Connected'], ['끊김', 'Offline'],
  ['서버가 다시 시작돼서 대기실로 돌아왔어요', 'The server restarted, so we are back in the lobby'],
  ['2명 이상 있어야 시작해요. 폰을 더 연결해 주세요.', 'You need at least 2 players. Connect more phones.'],
  ['차례예요', 'is up'],
  ['{name} 차례', "{name}'s turn"],
  ['제시어를 고르는 중', 'Picking a word'],
  ['{name} 님이 제시어를 고르는 중', '{name} is picking a word'],
  ['{name} 그리는 중', '{name} is drawing'],
  ['{name} 님이 그려요', '{name} is drawing'],
  ['말하거나 써서 맞혀요', 'Type or speak to guess'],
  ['나머지는 잠깐 기다려요', 'Everyone else, hang on a moment'],
  ['그리는 사람은 말할 수 없어요', 'The drawer cannot chat'],
  ['이미 맞혔어요. 나머지가 맞힐 때까지 기다려요', 'You got it. Wait for the others'],
  ['아까워요!', 'So close!'],
  ['정답!', 'Correct!'],
  ['정답! +{n}점', 'Correct! +{n}'],
  ['{name} 정답! +{n}점', '{name} got it! +{n}'],
  ['{n}명이 맞혔어요', '{n} guessed it'],
  ['아무도 못 맞혔어요', 'Nobody got it'],
  ['정답은', 'The word was'],
  ['최종 순위', 'Final ranking'],
  ['우리가 그린 그림', 'Our drawings'],
  ['모두 준비하면 다시 시작해요', 'Everyone ready to play again'],
  ['다른 화면에서 열었어요', 'Opened on another screen'],
  ['이 방은 마지막으로 연 화면에서 이어져요.', 'This room continues on the screen opened last.'],
  // 폰
  ['그리고 맞히는 파티', 'A party of drawing and guessing'],
  ['한 명이 그리면 나머지가 맞혀요', 'One draws, the rest guess'],
  ['시작하기', 'Start'],
  ['들어가는 중…', 'Joining…'], ['큰 화면과 연결하고 있어요.', 'Connecting to the big screen.'],
  ['서버 연결이 끊겼어요. 다시 잇는 중…', 'Connection lost. Reconnecting…'],
  ['큰 화면이 꺼져 있어요. 다시 열리면 이어서 해요.', 'The big screen is off. We will continue when it reopens.'],
  ['방에 다시 연결하는 중', 'Reconnecting to the room'], ['잠시만 기다려 주세요.', 'Please wait a moment.'],
  ['방을 찾을 수 없어요', 'Room not found'], ['큰 화면의 QR을 다시 찍어 주세요.', 'Scan the QR on the big screen again.'],
  ['10명이 꽉 찼어요', 'All 10 spots are taken'], ['빈자리가 생기면 다시 찍어 주세요.', 'Scan again when a spot opens up.'],
  ['다른 탭에서 열었어요', 'Opened in another tab'], ['마지막으로 연 화면에서 조작해요.', 'Play from the screen opened last.'],
  ['방이 닫혔어요', 'The room is closed'], ['큰 화면의 새 QR을 찍어 주세요.', 'Scan the new QR on the big screen.'],
  ['방 코드가 없어요', 'No room code'], ['큰 화면의 QR을 찍어 주세요.', 'Scan the QR on the big screen.'],
  ['대기실', 'Lobby'], ['최종 결과', 'Final result'], ['2명 이상 모이면 시작할 수 있어요', 'You can start once 2 or more have joined'],
  ['다시 하기', 'Play again'], ['준비', 'Ready'], ['준비 완료 ✓', 'Ready ✓'], ['다른 사람을 기다려요', 'Waiting for the others'],
  ['준비 {a}/{b}', 'Ready {a}/{b}'], ['모두 준비 완료!', 'Everyone is ready!'], ['{names} 기다리는 중', 'Waiting for {names}'],
  ['참가 인원', 'Players'], ['{n}명', '{n}'], ['{n}위', 'No. {n}'], ['{n}점', '{n} pts'], ['{rank}위 · {score}점', 'No. {rank} · {score} pts'],
  ['내 차례예요', 'Your turn'], ['그릴 제시어를 골라요', 'Pick a word to draw'], ['시간이 지나면 저절로 정해져요', 'It is picked for you when time runs out'],
  ['정했어요! 곧 시작해요', 'Picked! Starting soon'], ['제시어를 받는 중…', 'Getting your words…'], ['그릴 낱말', 'Draw'],
  ['곧 그림이 시작돼요', 'The drawing starts soon'], ['잠깐 기다려요', 'Hang on a moment'],
  ['정답! 다른 사람을 기다려요', 'Correct! Waiting for the others'], ['큰 화면을 보고 맞혀요', 'Watch the big screen and guess'],
  ['글자 수 {n}', '{n} letters'], ['이미 맞혔어요', 'Already guessed'], ['정답을 쓰거나 말해요', 'Type or say your guess'], ['한마디 남겨요', 'Say something'],
  ['내 그림이었어요', 'That was your drawing'], ['맞혔어요!', 'You got it!'], ['아쉬워요. 다음엔 맞혀요!', 'Missed it. Next time!']
];
const dict = { en: {} };
for (const [ko, en] of ROWS) dict.en[ko] = en;
register(dict);
