import { useEffect,useState } from 'react';
import type { FormEvent } from 'react';
import { getMode } from '../data/gameModes';
import { useRoomState, useProjectorState } from '../hooks/useRoomState';
import type { RoomState } from '../types/room.types';
import { phaseNames } from '../types/room.types';
import type { RoomHistory } from '../types/game.types';
import { roomService } from '../services/room.service';
import { HeavenHellRoom } from '../components/backend/HeavenHellRoom';
import { InviteCard } from '../components/backend/InviteCard';
import { VillageTree } from '../components/backend/VillageTree';
import { TaskLetter } from '../components/backend/TaskLetter';
import { exchangeDay, exchangeStart } from '../../shared/ceremony';
import { RevealStage } from '../components/backend/RevealStage';
import { ClueTable } from '../components/backend/ClueTable';
import { revealService } from '../services/reveal.service';
import { json,normalizeError } from '../services/api';
import { navigate } from '../lib/navigation';
import { ErrorMessage } from '../components/backend/Feedback';
import { WishEditor } from '../components/backend/WishEditor';

type Action=(task:()=>Promise<unknown>)=>Promise<void>;
function RoomSettings({state,busy,run}:{state:RoomState;busy:boolean;run:Action}){
  const [snapshot,setSnapshot]=useState(state.room),[open,setOpen]=useState(false);
  const day=snapshot.exchange_at?exchangeDay(snapshot.exchange_at):'',today=exchangeDay();
  // Once the calls begin, the opening date is history.
  const dateOpen=!state.reveal_stage&&state.room.status!=='completed';
  async function save(e:FormEvent<HTMLFormElement>){
    e.preventDefault();
    const d=new FormData(e.currentTarget),amount=(key:string)=>d.get(key)?Number(d.get(key)):null;
    const next={name:String(d.get('name')).trim(),budget_min:amount('min'),budget_max:amount('maxBudget')};
    // Send only what the host changed, so wishes or draws arriving meanwhile do not block saving.
    const patch:Record<string,string|number|null>={};
    for(const key of ['name','budget_min','budget_max'] as const) if(next[key]!==snapshot[key]) patch[key]=next[key];
    const date=String(d.get('date')||'');
    if(dateOpen&&date&&date!==day) patch.exchange_at=exchangeStart(date);
    if(!Object.keys(patch).length){setOpen(false);return;}
    await run(async()=>{
      await roomService.update({p_room_id:snapshot.id,p_expected_revision:state.room.revision,p_patch:json(patch)});
      setOpen(false);
    });
  }
  return <>
    <button className="text-button" aria-expanded={open} disabled={busy} onClick={()=>{setSnapshot(state.room);setOpen(!open);}}>房間設定</button>
    {open&&<form className="be-product" onSubmit={save}><fieldset disabled={busy}>
      <label>聖誕樹名稱<input name="name" defaultValue={snapshot.name} maxLength={100} required/></label>
      <div className="be-grid">
        {dateOpen&&<label>開箱日期（台灣時間）<input type="date" name="date" min={day&&day<today?day:today} defaultValue={day||today} required/></label>}
        <label>最低預算<input type="number" name="min" min={0} step=".01" defaultValue={snapshot.budget_min??''}/></label>
        <label>最高預算<input type="number" name="maxBudget" min={0} step=".01" defaultValue={snapshot.budget_max??''}/></label>
      </div>
      <p className="be-muted">樹名會顯示在每位成員的聖誕樹林中。{!dateOpen&&'已開始開箱，日期不能再更改。'}</p>
      <button className="button">儲存設定</button>
    </fieldset></form>}
  </>;
}
// datetime-local works in the device's own time zone, without an offset.
function localInput(iso:string){
  const d=new Date(iso);
  return new Date(d.getTime()-d.getTimezoneOffset()*60_000).toISOString().slice(0,16);
}
function WishDeadline({roomId,deadline,refresh}:{roomId:string;deadline:string;refresh:()=>Promise<void>}){
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[saved,setSaved]=useState('');
  async function save(e:FormEvent<HTMLFormElement>){
    e.preventDefault();
    const next=new Date(String(new FormData(e.currentTarget).get('deadline')));
    setError('');setSaved('');
    if(!(next.getTime()>Date.now())){setError('截止時間必須晚於現在，請重新選擇。');return;}
    setBusy(true);
    try{
      await roomService.extend(roomId,next.toISOString());
      await refresh();
      setSaved(`已更新，線索截止時間為 ${next.toLocaleString('zh-TW')}`);
    }catch(e){setError(normalizeError(e).message);}
    finally{setBusy(false);}
  }
  return <details><summary>調整線索截止時間</summary>
    <form onSubmit={save}><fieldset disabled={busy}>
      <label>新的線索截止時間<input key={deadline} type="datetime-local" name="deadline" defaultValue={localInput(deadline)} required/></label>
      <p className="be-muted">可以提前或延後。提前後，還沒送出線索的人時間會變短，記得通知大家。</p>
      {error&&<p className="be-error" role="alert">{error}</p>}
      {saved&&<p role="status">{saved}</p>}
      <button className="button">{busy?'更新中…':'更新截止時間'}</button>
    </fieldset></form>
  </details>;
}
function HistoryPanel({state}:{state:RoomState}){
 const[history,setHistory]=useState<RoomHistory|null>(null),[error,setError]=useState<Error|null>(null);
 useEffect(()=>{let active=true;revealService.history(state.room.id).then(h=>{if(active)setHistory(h);}).catch(e=>{if(active)setError(normalizeError(e));});return()=>{active=false;};},[state.room.id,state.room.revision]);
 useEffect(()=>{if(state.room.revealed_at&&!state.my_progress.reveal_viewed_at)void revealService.viewed(state.room.id).catch(()=>{});},[state.room.id,state.room.revealed_at,state.my_progress.reveal_viewed_at]);
 return <section className="be-card"><h2>活動紀錄</h2>
   {error && <ErrorMessage error={error}/>}
   {!history ? <p>讀取中…</p> : history.summary_only ? <p>這場活動在完成開箱前結束，配對與願望仍保密。</p> : <>
     <p>開箱完成於 {new Date(history.revealed_at!).toLocaleString('zh-TW')}</p>
     {history.assignments?.map(a=><article className="be-product" key={a.assignment_id}>
       <h3>{a.giver.nickname} → {a.receiver.nickname}</h3>
       {state.room.game_mode!=='anonymous-wishlist' && a.clue && <ClueTable roomId={state.room.id} clue={a.clue}/>}
     </article>)}
     {history.gifts?.map(g=><article className="be-product" key={g.label}>
       <strong>{g.label}</strong><p>{g.owner.nickname} → {g.recipient.nickname}</p>
     </article>)}
     <details><summary>活動時間軸</summary><ol>{history.events?.map((event,i)=><li key={i}>{event.type} · {new Date(event.at).toLocaleString('zh-TW')}</li>)}</ol></details>
   </>}
 </section>;
}

function OpeningDay({state,run,busy}:{state:RoomState;run:Action;busy:boolean}) {
  const { room, progress } = state;
  const host = state.my_member.role === 'host';
  const [today,setToday] = useState(()=>exchangeDay());
  const day = room.exchange_at ? exchangeDay(room.exchange_at) : today;
  const ready = room.game_mode !== 'heaven-hell' || progress.drawn_count === progress.member_count;
  useEffect(()=>{
    const update = () => setToday(exchangeDay());
    const timer = setInterval(update,15000);
    document.addEventListener('visibilitychange',update);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange',update); };
  },[]);
  return <section className="be-card opening-day">
    <div><h2>{day} 開箱</h2>
      <p>{day < today ? '已錯過開箱日，請房主重新指定日期。' : !ready ? '等大家都搖出兩顆扭蛋。'
        : day > today ? '開箱當天，由房主開始叫號。' : host ? '開始後，所有人的螢幕會同步顯示第一位送禮人。' : '等房主開始，這裡會同步顯示每位送禮人。'}</p>
    </div>
    {host && (day < today ? <form onSubmit={e=>{
      e.preventDefault();
      const date = String(new FormData(e.currentTarget).get('date'));
      void run(()=>revealService.reschedule(room.id,room.revision,exchangeStart(date)));
    }}><label>新開箱日期（台灣時間）<input type="date" name="date" required min={today} defaultValue={today}/></label>
      <button className="button" disabled={busy}>更新開箱日</button></form>
      : <button className="button primary" disabled={busy || day !== today || !ready} onClick={()=>void run(()=>revealService.begin(room.id))}>開始開箱</button>)}
  </section>;
}

function Lobby({state,run}:{state:RoomState;run:Action}) {
  const {room,members,my_member:me} = state;
  const host = me.role === 'host';
  const under = room.max_players !== null && members.length < room.max_players;
  return <>
    <div className={'village-lobby '+(host?'with-invite':'')}>
      <VillageTree members={members} me={me.id}/>
      {host && room.join_code && <InviteCard code={room.join_code}/>}
    </div>
    <details className="guest-list"><summary>參加名單（{members.length}）</summary>
      <ul className="be-members">{members.map(m=><li key={m.id}>
        <strong>{m.nickname}</strong>{m.role==='host'?'房主':''}{m.id===me.id?'（你）':''}
        {host && m.id!==me.id && <button className="text-button be-danger" onClick={()=>{
          if(confirm('將 '+m.nickname+' 移出活動？')) void run(()=>roomService.remove(room.id,m.id));
        }}>移除</button>}
      </li>)}</ul>
    </details>
    <div className="be-actions">{host ? <button className="button primary" disabled={members.length<2} onClick={()=>{
      if(confirm('鎖定 '+members.length+' 人名單並開始？開始後無法再加入。')) void run(()=>roomService.lock(room.id,under));
    }}>鎖定名單並開始</button> : <button className="text-button" onClick={()=>{
      if(confirm('離開這場尚未開始的活動？')) void run(async()=>{await roomService.leave(room.id);navigate('/events');});
    }}>離開房間</button>}</div>
  </>;
}

function Projector({roomId}:{roomId:string}) {
 const {state,error,live,refresh}=useProjectorState(roomId);
 return <div className="projector-view">
   {error&&<><ErrorMessage error={error}/><button className="button" onClick={()=>void refresh()}>重新連線</button></>}
   {state?.reveal_stage?<RevealStage mode={state.room.game_mode} roomId={roomId} stage={state.reveal_stage} projection/>
     :<section className="be-card"><h1>{state?.room.name??'揭曉舞台'}</h1><p>{!state?'讀取舞台中…':state.room.revealed_at?'本場揭曉已完成':
       ['cancelled','archived'].includes(state.room.status)?'活動已結束':'等候房主開始開箱'}</p></section>}
   {state&&!live&&<p role="status">{error||!navigator.onLine?'舞台正在重新連線…':'舞台定期同步中'}</p>}
 </div>;
}

export function RoomPage(props:{roomId:string;userId:string}){
 return new URLSearchParams(location.search).get('view')==='stage'?<Projector roomId={props.roomId}/>:<PlayerRoom {...props}/>;
}
function PlayerRoom({roomId,userId}:{roomId:string;userId:string}){
 const{state,error:loadError,live,refresh}=useRoomState(roomId),[error,setError]=useState<Error|null>(null),[busy,setBusy]=useState(false);
 const run:Action=async task=>{setBusy(true);setError(null);try{await task();await refresh();}catch(e){setError(normalizeError(e));}finally{setBusy(false);}};
 if(!state)return <section className="be-card">{loadError?<><ErrorMessage error={loadError}/><button className="button" onClick={()=>void refresh()}>重試</button></>:<p role="status">正在讀取活動…</p>}</section>;
 const {room:r,my_member:me,progress,reveal_stage:stage}=state;
 const host=me.role==='host';
 const ongoing=!['cancelled','completed','archived'].includes(r.status);
 const receiving=!stage && ['assigned','preparing','drawing','revealing'].includes(r.status);
 return <div className="be-room">
   <section className="be-card room-intro">
     <p className="be-eyebrow">{getMode(r.game_mode).title} · {phaseNames[r.status]}</p>
     <h1>{r.name}</h1>
     <p>你是 {me.nickname}{host?'（房主）':''} · {live?'即時同步中':loadError||!navigator.onLine?'重新連線中…':'定期同步中'} · {progress.member_count}{r.max_players!==null?'／'+r.max_players:''} 人</p>
     {!stage && (r.budget_min!==null || r.budget_max!==null) && <p>預算 {r.currency} {r.budget_min??0}–{r.budget_max??'不限'}</p>}
     {!receiving && !stage && r.exchange_at && <p>開箱日期 {exchangeDay(r.exchange_at)}（台灣時間）</p>}
     {loadError && <ErrorMessage error={loadError}/>}
     {error && <ErrorMessage error={error}/>}
     {r.status==='waiting' && <fieldset disabled={busy}><Lobby state={state} run={run}/></fieldset>}
   </section>
   {r.status==='collecting' && <>
     <WishEditor state={state} userId={userId} onChange={()=>void refresh()}/>
     <section className="be-card"><p>已收到線索 {progress.submitted_count}／{progress.member_count} 人</p>
       {host && <fieldset disabled={busy}>
         <button className="button primary" disabled={progress.submitted_count!==progress.member_count} onClick={()=>void run(()=>roomService.generate(roomId))}>寄出任務信</button>
         {r.wish_deadline && <WishDeadline roomId={roomId} deadline={r.wish_deadline} refresh={refresh}/>}
       </fieldset>}
     </section>
   </>}
   {r.game_mode!=='heaven-hell' && (receiving || !!r.assigned_at) &&
     <TaskLetter active={receiving} roomId={roomId} nickname={me.nickname} read={!!state.my_progress.assignment_viewed_at}/>}
   {receiving && <>
     {r.game_mode==='heaven-hell' && <HeavenHellRoom state={state} refresh={refresh}/>}
     <OpeningDay state={state} busy={busy} run={run}/>
   </>}
   {stage && <RevealStage mode={r.game_mode} roomId={roomId} stage={stage} busy={busy}
     onNext={host?()=>void run(()=>revealService.advance(roomId,stage.cursor)):undefined}/>}
   {!ongoing && <HistoryPanel state={state}/>}
   {host && !['cancelled','archived'].includes(r.status) && <RoomSettings state={state} busy={busy} run={run}/>}
   {host && ongoing && <button className="text-button be-danger" disabled={busy} onClick={()=>{
     if(confirm('取消活動並關閉開箱畫面？')) void run(()=>roomService.cancel(roomId));
   }}>取消活動</button>}
   {host && ['completed','cancelled'].includes(r.status) && <button className="button" disabled={busy} onClick={()=>void run(()=>roomService.archive(roomId))}>封存活動</button>}
 </div>;
}
