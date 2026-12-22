import '/common/i18n-common.js';
import {register} from '/common/i18n.js';
const rows=[
  ['{name} 합류','{name} joined','{name}が参加','{name} 加入'],
  ['농구','Basketball','バスケットボール','篮球'],
  ['5 대 5 · 빈자리는 AI가 채워요','5 on 5 · AI fills empty spots','5対5 · 空き枠はAIが担当','5 对 5 · AI 补位'],
  ['휴대폰 카메라로 참가','Scan to join','カメラで参加','扫码加入'],
  ['큰 화면에서 시작하면 바로 들어가요','Join in as soon as the big screen starts','大画面でスタートするとすぐ参加します','大屏开始后立即加入'],
  ['코트를 준비하고 있어요','Preparing the arena','コートを準備中','球场准备中'],
  ['경기 시간','Game length','試合時間','比赛时长'],
  ['QR을 불러오지 못했어요','QR unavailable','QRを読み込めません','二维码不可用'],
  ['서버에 다시 연결하고 있어요','Reconnecting…','再接続中','重新连接中'],
  ['다른 화면에서 열었어요','Opened on another screen','別の画面で開きました','已在另一屏幕打开'],
  ['3D 화면을 열 수 없어요. 브라우저의 그래픽 가속을 켜 주세요.','Enable graphics acceleration for 3D.','3D表示にはグラフィックアクセラレーションが必要です','请开启图形加速'],
  ['무승부','Draw','引き分け','平局'],
  ['{team}팀 승리','{team} wins','{team}チーム勝利','{team} 队获胜'],
  ['{n}점','{n} pts','{n}点','{n} 分'],
  ['공격','Offense','攻撃','进攻'],
  ['수비','Defense','守備','防守'],
  ['24초 초과 · 공격 교대','Shot clock · Turnover','24秒違反 · 攻守交代','超时 · 交换球权'],
  ['블록','Block','ブロック','盖帽'],
  ['스틸','Steal','スティール','抢断'],
  ['리바운드','Rebound','リバウンド','篮板'],
  ['슛','Shoot','シュート','投篮'],
  ['패스 요청','Call pass','パス要求','要球'],
  ['패스','Pass','パス','传球'],
  ['가속','Sprint','ダッシュ','冲刺'],
  ['참가하기','Join','参加','加入'],
  ['준비','Ready','準備','准备'],
  ['준비 완료','Ready!','準備完了','已准备'],
  ['방에 연결하고 있어요','Joining…','接続中','连接中'],
  ['방을 찾을 수 없어요','Room not found','ルームが見つかりません','未找到房间'],
  ['10명이 꽉 찼어요','All ten spots are taken','10人で満員です','10 人已满'],
  ['큰 화면의 QR을 다시 찍어 주세요.','Scan the QR again.','QRをもう一度読み取ってください。','请重新扫码。'],
  ['큰 화면에서 시작해요','Start on the big screen','大画面で開始','请在大屏开始'],
  ['왼쪽은 이동, 오른쪽은 패스와 슛','Move on the left. Pass and shoot on the right.','左で移動、右でパスとシュート','左侧移动，右侧传球和投篮'],
  ['선택한 팀을 바꿀 수 있어요','Choose your team','チームを選べます','选择你的球队'],
  ['이동','Move','移動','移动'],
  ['공을 가졌어요','Your ball','ボールを保持中','你持球'],
  ['스틸 · 블록','Steal · Block','スティール · ブロック','抢断 · 盖帽'],
  ['눌렀다 떼기','Hold & release','長押しして離す','长按后松开'],
  ['골대 방향','Basket','ゴール方向','篮筐方向'],
  ['경기 종료','Final','試合終了','比赛结束']
];
for(const n of [2,3,5])rows.push([n+'분',n+' min',n+'分',n+' 分钟']);
const dict={en:{},ja:{},zh:{}};
for(const [ko,en,ja,zh] of rows){dict.en[ko]=en;dict.ja[ko]=ja;dict.zh[ko]=zh;}
register(dict);
