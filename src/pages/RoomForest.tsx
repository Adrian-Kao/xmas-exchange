import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ChevronRight, Compass, Crosshair, List, MapPin, Minus, Move, Plus, RotateCcw, RotateCw, Snowflake, Trees, X } from 'lucide-react';
import { roomService } from '../services/room.service';
import { normalizeError } from '../services/api';
import { ErrorMessage } from '../components/backend/Feedback';
import { phaseNames, type ForestRoom } from '../types/room.types';
import { getMode } from '../data/gameModes';
import { navigate } from '../lib/navigation';
import { mountForest } from '../scene/forestCamera';
import './forest.css';

function enter(room:ForestRoom) { navigate('/room/'+room.id); }

export function RoomForest() {
  const [rooms,setRooms]=useState<ForestRoom[]>([]);
  const [cursor,setCursor]=useState<string|null>(null);
  const [busy,setBusy]=useState(true);
  const [error,setError]=useState<Error|null>(null);
  const [list,setList]=useState(false);
  const [fallback,setFallback]=useState(false);
  const world=useRef<HTMLDivElement>(null);
  const controls=useRef<ReturnType<typeof mountForest>>(undefined);
  const panel=useRef<HTMLDialogElement>(null);

  useEffect(()=>{
    let active=true;
    roomService.forest().then(page=>{
      if(active){setRooms(page.rooms);setCursor(page.next_cursor);}
    }).catch(e=>{if(active)setError(normalizeError(e));}).finally(()=>{if(active)setBusy(false);});
    return ()=>{active=false;};
  },[]);

  async function more() {
    setBusy(true);
    setError(null);
    try {
      const page=await roomService.forest(cursor??undefined);
      setRooms(previous=>[...previous,...page.rooms]);
      setCursor(page.next_cursor);
    }catch(e){setError(normalizeError(e));}
    finally {setBusy(false);}
  }

  useEffect(()=>{
    if(!world.current || !rooms.length || fallback)return;
    const element=world.current;
    const orientation=matchMedia('(max-aspect-ratio: 86/100)');
    function mount() {
      controls.current?.destroy();
      controls.current=undefined;
      try{
        controls.current=mountForest(element,rooms,i=>enter(rooms[i]),()=>setFallback(true));
      }catch(e){
        console.warn('Forest rendering unavailable',e);
        setFallback(true);
      }
    }
    const frame=requestAnimationFrame(mount);
    orientation.addEventListener('change',mount);
    return ()=>{
      cancelAnimationFrame(frame);
      orientation.removeEventListener('change',mount);
      controls.current?.destroy();
      controls.current=undefined;
    };
  },[rooms,fallback]);
  useEffect(()=>{
    if(list)panel.current?.showModal();
    else panel.current?.close();
  },[list]);

  const directory=<>
    <h2>我的聖誕樹</h2>
    <ul className="forest-directory">{rooms.map((r,i)=><li key={r.id}>
      <button type="button" className="forest-entry" onClick={()=>enter(r)}>
        <img src="/room-toys/tree.webp" alt=""/>
        <span><strong>{r.name}</strong>
          <small>{getMode(r.game_mode).title} · {r.ornaments.length} 人 · {phaseNames[r.status]}</small>
          <small>{r.role==='host'?'房主':'成員'} · {r.nickname}</small>
        </span><ChevronRight size={16}/>
      </button>
      {!fallback&&<button className="forest-locate" aria-label={'定位 '+r.name} title="在樹林中定位" onClick={()=>{
        setList(false);controls.current?.locate(i);
      }}><MapPin size={19}/></button>}
    </li>)}</ul>
    {cursor && <button className="button" disabled={busy} onClick={()=>void more()}>載入更多聖誕樹</button>}
    {error && <ErrorMessage error={error}/>}
  </>;

  return <main className="backend-shell forest-page">
    {!!rooms.length && !fallback && <div className="forest-world" ref={world}>
      <canvas tabIndex={0} aria-label="聖誕樹林，用方向鍵移動，Q 和 E 轉向，或拖曳探索"/>
      {rooms.map((r,i)=><button key={r.id} type="button" hidden className="forest-label" aria-label={'回到 '+r.name}
        onClick={()=>controls.current?.visit(i)}>
        <strong>{r.name}</strong>
        <small>{r.ornaments.length} 人 · {getMode(r.game_mode).title}</small>
      </button>)}
    </div>}
    <header className="forest-header">
      <button className="forest-tool" aria-label="回到小村落" onClick={()=>navigate('/')}><ArrowLeft size={21}/></button>
      <h1><Snowflake/> 我的聖誕樹林 <Snowflake/></h1>
      {!!rooms.length && !fallback && <button className="forest-tool" aria-label="聖誕樹清單" onClick={()=>setList(true)}><List size={21}/></button>}
    </header>
    {!rooms.length ? <section className="forest-empty">
      <img src="/room-toys/tree.webp" alt=""/>
      {busy ? <p role="status">正在尋找你的聖誕樹…</p> : error ? <><ErrorMessage error={error}/><button className="button" onClick={()=>void more()}>重試</button></> :
        <><h2>還沒有進行中的房間</h2><p>加入朋友的房間，或種下自己的第一棵聖誕樹。</p>
          <button className="button" onClick={()=>navigate('/join')}>加入房間</button>
          <button className="button primary" onClick={()=>navigate('/create')}>創建房間</button>
        </>}
    </section> : fallback ? <section className="forest-empty">
      <p>目前無法顯示 3D 樹林，可以直接選樹回房。</p>{directory}
    </section> : <>
      <div className="forest-tools" role="group" aria-label="探索森林">
        <button aria-label="放大" onClick={()=>controls.current?.zoom(.79)}><Plus/></button>
        <button aria-label="縮小" onClick={()=>controls.current?.zoom(1.26)}><Minus/></button>
        <button aria-label="向左轉" onClick={()=>controls.current?.rotate(-1)}><RotateCcw/></button>
        <button aria-label="向右轉" onClick={()=>controls.current?.rotate(1)}><RotateCw/></button>
        <button aria-label="回到森林入口" title="回到森林入口" onClick={()=>controls.current?.reset()}><Crosshair/></button>
      </div>
      <div className="forest-guide">
        <span><Trees size={18}/> {rooms.length}{cursor?'+':''} 棵樹</span>
        <span><Move size={16}/> 拖曳探索 · 點樹回房</span>
      </div>
      <dialog ref={panel} className="forest-panel" onCancel={()=>setList(false)} aria-label="我的聖誕樹">
        <button className="forest-tool" aria-label="關閉清單" onClick={()=>setList(false)}><X size={18}/></button>
        <Compass size={25}/>{directory}
      </dialog>
    </>}
  </main>;
}
