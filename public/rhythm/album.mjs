// Six original instrumentals for Rhythm Star. A row is one 4/4 bar, eight
// eighth notes in scale degrees (A = 10). Dashes sustain, dots leave space.
// The recording and the playable chart are built from this same score.
const scores = [
  {
    id:'ao-no-shingo', title:'파란 신호', en:'青のシグナル', genre:'Anime Rock', mood:'질주', bpm:174, key:62,
    hue:204, motif:'rays', voice:'rock',
    verse:'1634 2515', lift:'2345', hook:'4536 4525',
    v:'3-3532.1 6-5-3-2. ..345-68 7-5-3--- 232-4-6- 5-.57532 3--.2358 9-7-59-7',
    b:'4--2.456 5-53.578 6.68-9-A 9--7.579',
    h:'A--98658 9--5.579 A-9-8753 6--.5689 A-8-6.68 9-875-32 4-69-864 5--7.589',
    c:'A---9-86 5-7-9-57 8--5.A98 8-------'
  },
  {
    id:'neon-amayadori', title:'네온 비 그늘', en:'ネオンの雨宿り', genre:'Future Bass', mood:'몽환', bpm:146, key:60,
    hue:286, motif:'waves', voice:'future',
    verse:'6425 6415', lift:'2345', hook:'6415 6425',
    v:'.6-335-6 8--.6-4. 2-4..246 5--2.35. 6-8-3.5. 4-6-8--- 7.8.A-85 7---.235',
    b:'6---4.26 7---5.37 8---6.48 9-...579',
    h:'8.6-A--- .8-649-8 5-8.A-95 7--.57-9 A.8-6-3. 4-8-..68 9.6-4.68 7--.5.73',
    c:'6-38-6.. 4-68--.. 7--.57-9 8-------'
  },
  {
    id:'sakura-kairo', title:'벚꽃 회로', en:'桜回路', genre:'Kawaii House', mood:'통통 튀는', bpm:128, key:65,
    hue:340, motif:'petals', voice:'bubble',
    verse:'1564 1255', lift:'4325', hook:'1526 4511',
    v:'3.352.13 2.572-.. 3.356.53 4-6.4-2. 3.588.53 4.642.46 5-2.5-7. .575.792',
    b:'4-68-A86 3-579-A5 4-6-8-6- 7-9-.579',
    h:'8.58A-85 .7597-5. 6.48.64. 3-68A-6. 4.68.A86 7.59.752 3.58A-98 5-3..235',
    c:'6.48.A86 7.59.752 3-58A-98 8-------'
  },
  {
    id:'hoshikuzu-rail', title:'별가루 급행', en:'星屑急行', genre:'Liquid DnB', mood:'야간비행', bpm:168, key:59,
    hue:244, motif:'stars', voice:'liquid',
    verse:'6315 4625', lift:'4325', hook:'6345 6125',
    v:'6---3.56 7-5.3--. 3.58-3-2 5----.57 8---6.48 A-8.6--. 4.69-8-6 7----.35',
    b:'4--6-8-6 3--5-7-5 2--4-6-8 9--7-5-7',
    h:'A---.98A 7-53.5-7 8-6-4..6 9---7.59 A-8.63-6 5-8-A--5 6-4.29-8 7----.59',
    c:'A---8-65 3-58-A-8 9-7.5-7- 6-------'
  },
  {
    id:'natsu-no-yohaku', title:'여름의 여백', en:'夏の余白', genre:'J-City Pop', mood:'노을', bpm:112, key:63,
    hue:18, motif:'moon', voice:'city',
    verse:'4316 2455', lift:'2345', hook:'4325 4361',
    v:'.4-68-64 5--3.2-3 5.8-7-53 .6-3-53. 4--.2642 .4-68-6. 5.57-9-5 7--...35',
    b:'.6-4.2-6 .7-5.3-7 .8-6.4-8 9-.7-5.9',
    h:'.A--9868 7.57-3-5 6--4-2.6 5.79-5-7 8--.A986 7.57-5-3 6-3-6.8A 8---..58',
    c:'9-64-2.6 7-59-757 8--.3-5- 8-------'
  },
  {
    id:'zeroji-prism', title:'자정의 프리즘', en:'零時のプリズム', genre:'J-Trance', mood:'고조', bpm:140, key:61,
    hue:168, motif:'stripes', voice:'trance',
    verse:'6645 6345', lift:'2345', hook:'6453 6415',
    v:'6-3-6356 8-3-8635 6-4-6486 7-5-7523 6-3-6356 7-3-7535 8-4-8648 9-7-5757',
    b:'2-462-46 3-573-57 4-684-68 5-795-79',
    h:'6-6-A-98 6-4-8-64 7-5-9-75 3-57A-75 6-8-A-98 6-48A-86 5-8-3-58 9-7-5759',
    c:'A-8-6-38 9-7-5-27 8-6-8-A- 6-------'
  }
];

const major = [0,2,4,5,7,9,11];
export function pitch(key, d) {
  return key + major[(d-1)%7] + 12*Math.floor((d-1)/7);
}
function build(score) {
  const {id,title,en,genre,mood,bpm,key,hue,motif,voice} = score;
  const bars = [], melody = [], drums = [];
  const drum = (at,id,vel) => drums.push([at,.16,id,vel]);
  function phrase(section, harmony, notes) {
    const roots = harmony.replaceAll(' ','');
    const lines = notes.split(' ');
    if (roots.length !== lines.length) throw Error(id+' section '+section);
    lines.forEach((line,i) => {
      if (line.length !== 8) throw Error(id+' bar '+line);
      const n = bars.length, start = n*4;
      const root = +roots[i];
      const chorus = section==='drop'||section==='final';
      const end = section==='out' && i===3;
      const fill = i===lines.length-1 && !end && section!=='intro';
      bars.push({section,root,start,chorus,fill,end});
      for (let j=0;j<8;j++) {
        if ('-.'.includes(line[j])) continue;
        let steps=1;
        while (line[j+steps]==='-') steps++;
        const deg = parseInt(line[j],16);
        melody.push([start+j/2, steps/2, pitch(key,deg), (chorus?.95:.78)*(j%2?.88:1),deg]);
      }
      if (end) { drum(start,36,1); drum(start,49,.65); return; }
      if (i===0 && section!=='verse') drum(start,49,chorus?.8:.55);
      if (section==='intro' && i<2) { drum(start,36,.7); return; }
      const kicks = {
        rock: n%2 ? [0,.5,2,2.75] : [0,1.5,2,3.5],
        future: n%2 ? [0,1.5,2.75] : [0,.75,1.5,3.5],
        liquid: n%2 ? [0,1.75,2.5] : [0,2.5],
        city: n%2 ? [0,1.5,2.75] : [0,.75,2,3.5],
        bubble:[0,1,2,3], trance:[0,1,2,3]
      }[voice];
      for (const t of kicks) if (!fill || t<3) drum(start+t,36,t%1?.83:1);
      for (const t of (voice==='future'?[2]:[1,3])) drum(start+t,38,.85);
      if (voice==='liquid') drum(start+1.75,38,.28);
      if (fill) for (const t of [3.25,3.5,3.75]) drum(start+t,38,t-3);
      for (let j=0;j<8;j++) {
        const open = j%2===1 && (chorus || voice==='bubble' || voice==='trance');
        drum(start+j*.5, open?46:42, j%2?.54:.32);
        if ((voice==='liquid'||voice==='future') && j%4===3) drum(start+j*.5+.25,42,.33);
      }
    });
  }
  phrase('intro',score.hook.slice(0,4),score.h.split(' ').slice(0,4).join(' '));
  phrase('verse',score.verse,score.v);
  phrase('build',score.lift,score.b);
  phrase('drop',score.hook,score.h);
  phrase('break',score.verse.slice(-4),score.v.split(' ').slice(-4).join(' '));
  phrase('build',score.lift,score.b);
  phrase('final',score.hook,score.h);
  phrase('out',score.hook.slice(0,3)+(voice==='trance'||voice==='liquid'?'6':'1'),score.c);
  drums.sort((a,b)=>a[0]-b[0]);
  const beats=bars.length*4;
  return {id,title,en,composer:'RHYTHM STAR',composerEn:'RHYTHM STAR',genre,mood,voice,key,bpm,
    cover:{hue,motif}, previewBeat:64, beats, barLen:4, timeSig:[4,4], tempos:[[0,bpm]],
    lengthSec:beats*60/bpm,bars,parts:{melody,drums}};
}
export const SONGS = scores.map(build);
export const getSong = id => SONGS.find(s => s.id===id);
