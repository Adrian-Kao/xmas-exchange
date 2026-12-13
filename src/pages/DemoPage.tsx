import { useState } from 'react';
import { gameModes, getMode, type GameModeId } from '../data/gameModes';
import { navigate } from '../lib/navigation';
import { GachaMachine } from '../components/backend/GachaMachine';
import { VillageTree } from '../components/backend/VillageTree';
import { TaskLetter, type Letter } from '../components/backend/TaskLetter';
import { RevealStage } from '../components/backend/RevealStage';
import type { CapsuleState, RevealStageState, WishlistItem } from '../types/game.types';

const players = ['你', '小明', '阿花', '小美'];
const members = players.map((nickname,i)=>({id:nickname,nickname,role:i?'member' as const:'host' as const}));
const pool: WishlistItem[] = [
  { id:'coffee', product_name:'手沖咖啡濾杯', product_url:'https://www.hario.com.tw/?product=v60-neo%E6%A8%B9%E8%84%82%E6%BF%BE%E6%9D%AF02-2' },
  { id:'bear', product_name:'毛絨棕熊玩偶', product_url:'https://www.ikea.com.tw/zh/products/kids-toys/comfort-toys/djungelskog-art-20402831' },
  { id:'candle', product_name:'香草香氛蠟燭', product_url:'https://www.ikea.com.tw/zh/products/home-decoration/home-fragrance/lotsfagel-art-50608369' },
  { id:'earphones', product_name:'無線藍牙耳機', product_url:'https://www.apple.com/tw/airpods-5/' },
];

function sampleLetter(mode: Exclude<GameModeId,'heaven-hell'>, turn: number): Letter {
  const target = [2,3,1,0][turn];
  const recipient = players[target];
  switch (mode) {
    case 'zhuyin': return {recipient,clue:{mode,symbols:[...'ㄅㄨㄅ ㄨㄐ ㄦㄐ ㄒㄈ'.split(' ')[turn]],hint:['冬天喝熱茶用','脖子暖暖的','通勤時聽音樂','房間香香的'][turn]}};
    case 'emoji': return {recipient,clue:{mode,emojis:[['🎧','🎵','🚇'],['☕','📚','🏠'],['🧣','❄️','🧶'],['🎨','🖌️','📒']][turn],hint:null}};
    case 'keyword': return {recipient,clue:{mode,keywords:[
      ['溫暖','隨身','每天用'],['柔軟','沙發','抱著'],['通勤','音樂','安靜'],['香氣','睡前','火光'],
    ][turn] as [string,string,string]}};
    case 'anonymous-wishlist': return {recipient,clue:{mode},items:pool};
    case 'secret-santa': return {recipient,clue:{mode,interests:['露營','拍照'],preferred_categories:['實用小物','植物'],avoid_items:['香水'],note:'最近在學手沖咖啡'}};
    case 'draw-wishlist': return {recipient,clue:{mode,image_asset_id:'sample'},drawing:turn === 0 ? <svg viewBox="0 0 800 500" className="be-canvas" role="img" aria-label="範例願望畫作">
      <rect width="800" height="500" fill="#fff" />
      <path d="M290 180 h200 v170 a40 40 0 0 1 -40 40 h-120 a40 40 0 0 1 -40 -40 z" fill="none" stroke="#b3542f" strokeWidth="10" strokeLinejoin="round" />
      <path d="M490 220 a50 50 0 0 1 0 100" fill="none" stroke="#b3542f" strokeWidth="10" />
      <path d="M340 150 q-20 -30 0 -60 M390 150 q-20 -30 0 -60 M440 150 q-20 -30 0 -60" fill="none" stroke="#8aa0a8" strokeWidth="7" strokeLinecap="round" />
    </svg> :
      <svg viewBox="0 0 400 240" role="img" aria-label="範例願望畫作">
        <path d={['','M150 140 C90 20 10 130 130 130 H300 V210 H130 V130 C130 -10 310 80 150 140 M210 130V210',
          'M68 145 C65 0 330 0 332 145 M70 140 L105 125 L118 194 L72 200Z M330 140 L295 125 L282 194 L328 200Z',
          'M80 205 L100 70 Q145 60 194 95 Q255 50 304 80 L330 205 Q255 180 194 215 Q145 185 80 205 M194 95V215'][turn]}
          stroke="#49765a" strokeWidth="6" fill="none" strokeLinejoin="round"/>
      </svg>};
  }
}

function sampleStage(mode: GameModeId, cursor: number): RevealStageState {
  const base = {giver:players[cursor],total:players.length,cursor};
  if (mode==='heaven-hell') return {...base,gifts:[
    {label:'H0'+(cursor+1),recipient:players[(cursor+2)%4]},
    {label:'D0'+(cursor+1),recipient:players[(cursor+3)%4]},
  ]};
  const {recipient,clue}=sampleLetter(mode,cursor);
  if (mode==='secret-santa' || mode==='anonymous-wishlist') return {...base,recipient};
  return {...base,recipient,clue};
}

function Preview({mode,restart}:{mode:GameModeId;restart:()=>void}) {
  const [cursor,setCursor]=useState(-1);
  const [capsules,setCapsules]=useState<CapsuleState>({pending:null,results:null});
  const letter=mode==='heaven-hell'?null:sampleLetter(mode,0);
  const [opened,setOpened]=useState(false);
  const ready = letter ? opened : !!capsules.results?.hell;
  if (cursor===players.length) return <section className="be-card">
    <h2>開箱完成</h2>
    {players.map((p,i)=>{
      const stage=sampleStage(mode,i);
      return <p key={p}>{p} → {stage.recipient ?? stage.gifts?.map(g=>g.label+' '+g.recipient).join('、')}</p>;
    })}
    <button className="button primary" onClick={restart}>重新試玩</button>
  </section>;
  if (cursor>=0) return <RevealStage mode={mode} roomId="" stage={sampleStage(mode,cursor)}
    drawing={mode==='heaven-hell'?null:sampleLetter(mode,cursor).drawing} onNext={()=>setCursor(cursor+1)}/>;
  return <>
    <section className={'be-card demo-room'+(letter?' demo-letter':'')}>
      <VillageTree members={members} me="你"/>
      {letter ? <TaskLetter nickname="你" sample={letter} onRead={()=>setOpened(true)}/> :
        <GachaMachine capsules={capsules} dispense={async kind=>setCapsules({...capsules,pending:kind})}
          open={async kind=>setCapsules({pending:null,results:{
            heaven:{result_id:'sample-h',gift_number:3,label:'H03'},drawn_at:'sample',
            ...(kind==='hell'?{hell:{result_id:'sample-d',gift_number:2,label:'D02'}}:{}),
          }})}/>}
    </section>
    <section className="be-card opening-day">
      <div><h2>今天是開箱日</h2><p>你是試玩房主，開始後會依序叫出四位送禮人。</p></div>
      <button className="button primary" disabled={!ready} onClick={()=>setCursor(0)}>開始開箱</button>
    </section>
  </>;
}

export function DemoPage({initialMode}:{initialMode:string}) {
  const [mode,setMode]=useState<GameModeId>(gameModes.find(m=>m.id===initialMode)?.id??'zhuyin');
  const [round,setRound]=useState(0);
  const restart=()=>setRound(n=>n+1);
  return <div className="be-room">
    <section className="be-card demo-head">
      <div><p className="be-eyebrow">試玩模式 · 使用範例線索</p><h1>{getMode(mode).title}</h1></div>
      <label>換一種玩法<select value={mode} onChange={e=>{
        const id=e.target.value as GameModeId;
        setMode(id);
        history.replaceState(null,'','/demo?mode='+id);
      }}>{gameModes.map(m=><option key={m.id} value={m.id}>{m.title}</option>)}</select></label>
    </section>
    <Preview key={mode+round} mode={mode} restart={restart}/>
    <div className="be-actions"><button className="button" onClick={()=>navigate('/create?mode='+mode)}>用這個玩法建立真的房間</button></div>
  </div>;
}
