import '/common/i18n-common.js'
import {register} from '/common/i18n.js'
const rows=[
 ['{name} 합류','{name} joined','{name}が参加','{name} 加入'],
 ['‹ 게임 목록','‹ Games','‹ ゲーム一覧','‹ 游戏列表'],
 ['각자 집게를 움직여 인형을 모으세요.','Move your claw and collect plushies.','クレーンを動かしてぬいぐるみを集めよう。','移动抓手，收集玩偶。'],
 ['왕관 곰은 300점!','Royal bears are worth 300!','王冠のクマは300点！','皇冠熊值300分！'],
 ['혼자 연습하기','Solo practice','ひとりで練習','单人练习'],
 ['방향키로 이동 · 스페이스로 뽑기','Arrow keys to move · Space to grab','矢印で移動 · スペースでつかむ','方向键移动 · 空格抓取'],
 ['연습 종료','End practice','練習を終了','结束练习'],
 ['대기실로','Back to lobby','待合室へ','返回大厅'],
 ['공동 우승','Tie','同点優勝','并列获胜'],
 ['서버 연결 중…','Connecting…','接続中…','连接中…'],
 ['{n}초','{n} sec','{n}秒','{n}秒'],
 ['뽑기','Grab','つかむ','抓取'],
 ['이동','Move','移動','移动'],
 ['준비 취소','Cancel ready','準備を解除','取消准备'],
 ['큰 화면에서 시작해요','Waiting for the host','大画面でスタート','等待大屏幕开始'],
 ['다음 판에 참가해요','Joining next round','次のラウンドに参加','下一局加入'],
 ['집게 이동 중','Moving','移動中','移动中'],
 ['다시 도전!','Try again!','もう一度！','再来一次！'],
 ['인형을 조준하고 뽑기를 누르세요','Aim at a toy and tap Grab','狙ってボタンをタップ','瞄准后按抓取'],
 ['큰 화면 연결 중…','Waiting for display…','大画面に接続中…','等待大屏幕…'],
 ['새 QR 코드를 찍어주세요','Scan the new QR code','新しいQRコードを読み取ってください','请扫描新的二维码'],
 ['방이 가득 찼어요','Room full','満員です','房间已满']
]
register(Object.fromEntries(['en','ja','zh'].map((lang,i)=>[lang,Object.fromEntries(rows.map(r=>[r[0],r[i+1]]))])))
