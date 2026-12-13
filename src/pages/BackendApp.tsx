import { useEffect,useState } from 'react';
import { exchangeDay,exchangeStart } from '../../shared/ceremony';
import { DemoPage } from './DemoPage';
import type { FormEvent } from 'react';
import { Gift,ArrowLeft,LogOut } from 'lucide-react';
import type { Identity } from '../lib/server';
import { gameModes,type GameModeId } from '../data/gameModes';
import { navigate } from '../lib/navigation';
import { useAuth } from '../hooks/useAuth';
import { authService } from '../services/auth.service';
import { roomService,type CreateRoomInput } from '../services/room.service';
import { json,normalizeError } from '../services/api';
import type { RoomSummary } from '../types/room.types';
import { phaseNames } from '../types/room.types';
import { RoomForest } from './RoomForest';
import { RoomPage } from './RoomPage';
import { ModePicker, ToyPhoto, workshops } from '../components/backend/VillageToys';
import { ErrorMessage } from '../components/backend/Feedback';
import './backend.css';
import './village.css';

function LoginGate({forest}:{forest:boolean}){return <section className="be-card"><h1>{forest?'找回我的聖誕樹林':'回到你的活動'}</h1><p>你的身分保存在當初建立或加入活動的瀏覽器。換了裝置或瀏覽器的話，請用「我的身分」頁面的身分碼恢復。</p><button className="button primary" onClick={()=>navigate(forest?'/account?return=forest':'/account')}>以身分碼恢復</button><p>邀請碼不是身分碼，用邀請碼只能以新身分加入尚未開始的活動。</p></section>;}
function Account({identity}:{identity:Identity|null}){
  const[code,setCode]=useState(''),[error,setError]=useState<Error|null>(null),[busy,setBusy]=useState(false),[copied,setCopied]=useState(false),[show,setShow]=useState(false);
  async function restore(e:FormEvent){e.preventDefault();setBusy(true);setError(null);try{await authService.restore(code);navigate(new URLSearchParams(location.search).get('return')==='forest'?'/rooms':'/events');}catch(e){setError(normalizeError(e));}finally{setBusy(false);}}
  async function copy(){if(!identity)return;try{await navigator.clipboard.writeText(identity.token);setCopied(true);}catch{setShow(true);}}
  return <section className="be-card be-narrow"><h1>我的身分</h1>
    {identity?<><p>目前身分：<strong>{identity.display_name||'聖誕玩家'}</strong></p>
      <p className="be-notice">身分只保存在這個瀏覽器。清除瀏覽器資料就會遺失；想在其他裝置繼續，請複製下面的身分碼保存好，到新裝置貼上即可恢復。身分碼等同密碼，不要傳給別人。</p>
      <div className="be-actions"><button className="button primary" onClick={()=>void copy()}>{copied?'身分碼已複製':'複製身分碼'}</button><button className="text-button" onClick={()=>setShow(!show)}>{show?'隱藏身分碼':'顯示身分碼'}</button></div>
      {show&&<p className="be-code" style={{overflowWrap:'anywhere',fontSize:16}}>{identity.token}</p>}</>
      :<p>這個瀏覽器還沒有身分。建立或加入活動時輸入暱稱就會自動建立；在其他裝置用過的話，可以用身分碼恢復。</p>}
    <h2>用身分碼恢復</h2>
    <form onSubmit={restore}><fieldset disabled={busy}><label>身分碼<input required minLength={20} maxLength={100} autoComplete="off" spellCheck={false} value={code} onChange={e=>setCode(e.target.value)}/></label>
      {identity&&<p className="be-muted">恢復後，這個瀏覽器會改用身分碼對應的身分。</p>}
      {error&&<ErrorMessage error={error}/>}<button className="button primary">{busy?'驗證中…':'恢復身分'}</button></fieldset></form>
  </section>;
}
function CreateRoom(){
  const initial=new URLSearchParams(location.search).get('mode');
  const [step,setStep]=useState(1);
  const[mode,setMode]=useState<GameModeId>(gameModes.find(m=>m.id===initial)?.id||'heaven-hell'),[busy,setBusy]=useState(false),[error,setError]=useState<Error|null>(null);
  async function create(e:FormEvent<HTMLFormElement>){e.preventDefault();setBusy(true);setError(null);try{
    const data=new FormData(e.currentTarget),nickname=String(data.get('nickname')).trim();const session=await authService.ensureGuest(nickname);
    const settings=mode==='heaven-hell'?{exclude_own_gifts:data.get('excludeOwn')==='on'}:mode==='anonymous-wishlist'?{max_items_per_member:Number(data.get('maxItems'))}:mode==='secret-santa'?{require_preferences:data.get('requirePreferences')==='on'}:mode==='emoji'?{max_emojis:5,allow_hint:true}:{};
    const date=(key:string)=>data.get(key)?new Date(String(data.get(key))).toISOString():undefined;
    const values={p_nickname:nickname,p_name:String(data.get('name')).trim(),p_mode:mode,p_max_players:Number(data.get('maxPlayers')),p_currency:'TWD',p_settings:json(settings),...(data.get('budgetMin')?{p_budget_min:Number(data.get('budgetMin'))}:{}),...(data.get('budgetMax')?{p_budget_max:Number(data.get('budgetMax'))}:{}),...(date('joinDeadline')?{p_join_deadline:date('joinDeadline')}:{}),...(date('wishDeadline')?{p_wish_deadline:date('wishDeadline')}:{}),p_exchange_at:exchangeStart(String(data.get('exchangeAt')))};
    const fingerprint=JSON.stringify(values),key=`giftexchange:create:${session.player_id}`;let request={fingerprint,id:crypto.randomUUID()};
    try{const previous=JSON.parse(localStorage.getItem(key)||'null');if(previous?.fingerprint===fingerprint&&typeof previous.id==='string')request=previous;}catch{/* invalid local draft */}
    localStorage.setItem(key,JSON.stringify(request));const room=await roomService.create({...values,p_request_id:request.id} as CreateRoomInput);localStorage.removeItem(key);navigate(`/room/${room.room_id}`);
  }catch(e){setError(normalizeError(e));}finally{setBusy(false);}}
  return <section className="be-card workshop-wizard"><header className="wizard-title"><div><p className="toy-cap">聖誕小村落</p><h1>建立交換禮物房間</h1></div>
    <ol className="wizard-steps" aria-label="建立進度">{['選玩法','設定房間','邀請朋友'].map((name,i)=><li key={name} aria-current={i+1===step?'step':undefined}>{name}</li>)}</ol></header>
    {step===1&&<ModePicker mode={mode} onChoose={setMode} onContinue={()=>setStep(2)}/>}
    <form hidden={step!==2} onSubmit={create}><fieldset disabled={busy}>
    <div className="chosen-workshop"><ToyPhoto mode={mode}/><h2>{workshops[mode].name}</h2>
      <button className="text-button" type="button" onClick={()=>setStep(1)}>更換玩法</button></div>
    <div className="be-grid"><label>你的暱稱<input name="nickname" required maxLength={50} autoComplete="nickname" placeholder="朋友認得的名字"/></label><label>聖誕樹名稱<input name="name" required maxLength={100} placeholder="例如 大學同學的聖誕樹"/></label></div>
    <div className="be-grid"><label>人數上限<input name="maxPlayers" type="number" min={2} max={50} defaultValue={8} required/></label><label>最低預算（TWD）<input name="budgetMin" type="number" min={0} step=".01"/></label><label>最高預算（TWD）<input name="budgetMax" type="number" min={0} step=".01"/></label></div>
    <label>開箱日期（台灣時間）<input type="date" name="exchangeAt" min={exchangeDay()} defaultValue={exchangeDay()} required/></label>
    <p className="be-muted">當天由房主開始開箱，依序叫出送禮人。</p>
    <details className="schedule-details"><summary>設定截止時間（選填）</summary><div className="be-grid"><label>加入截止（選填）<input name="joinDeadline" type="datetime-local"/></label><label>願望截止（選填）<input name="wishDeadline" type="datetime-local"/></label></div></details>
    {mode==='heaven-hell'&&<label className="be-check"><input name="excludeOwn" type="checkbox" defaultChecked/>不抽到自己提供的禮物</label>}
    {mode==='anonymous-wishlist'&&<label>每人商品數量上限<select name="maxItems" defaultValue="1"><option>1</option><option>2</option><option>3</option></select></label>}
    {mode==='secret-santa'&&<label className="be-check"><input name="requirePreferences" type="checkbox"/>配對前先收集偏好</label>}
    <label className="be-check"><input type="checkbox" required/>我了解開箱時，同房成員會依序看到配對與公開線索。</label>
    <p className="be-muted">2 人活動可運作，但彼此的送禮身分在邏輯上可推知。</p>
    {error&&<ErrorMessage error={error}/>}<button className="button primary" type="submit">{busy?'正在建立…':'建立房間'}</button>
  </fieldset></form></section>;
}
function JoinRoom({code}:{code:string}){
 const[busy,setBusy]=useState(false),[error,setError]=useState<Error|null>(null);
 async function join(e:FormEvent<HTMLFormElement>){e.preventDefault();const data=new FormData(e.currentTarget);setBusy(true);setError(null);try{const nickname=String(data.get('nickname')).trim();await authService.ensureGuest(nickname);const room=await roomService.join(String(data.get('code')),nickname);navigate(`/room/${room.room_id}`);}catch(e){setError(normalizeError(e));}finally{setBusy(false);}}
 return <section className="be-card be-narrow"><h1>加入朋友的房間</h1><form onSubmit={join}><fieldset disabled={busy}><label>8 位邀請碼<input name="code" defaultValue={code} required minLength={8} maxLength={8} autoCapitalize="characters" pattern="[A-HJ-NP-Za-hj-np-z2-9]{8}"/></label><label>你的暱稱<input name="nickname" required maxLength={50} autoComplete="nickname"/></label><p className="be-notice">揭曉前收禮者不知道送禮者。開箱時，同房成員會依序看到配對與公開線索。</p><p>加入後身分會保存在這個瀏覽器；到「我的身分」複製身分碼，就能在其他裝置恢復。</p>{error&&<ErrorMessage error={error}/>}<button className="button primary">{busy?'正在加入…':'加入房間'}</button></fieldset></form><button className="text-button" onClick={()=>navigate('/account')}>已有活動？用身分碼恢復</button></section>;
}
function MyEvents(){
 const[rooms,setRooms]=useState<RoomSummary[]>([]),[cursor,setCursor]=useState<string|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState<Error|null>(null);
 useEffect(()=>{let active=true;roomService.list().then(data=>{if(active){
   setRooms(data.rooms);setCursor(data.next_cursor);setLoading(false);}}).catch(e=>{if(active){setError(normalizeError(e));setLoading(false);}});return()=>{active=false;};},[]);
 async function more(){setLoading(true);try{const data=await roomService.list('all',cursor||undefined);setRooms(old=>[...old,...data.rooms]);setCursor(data.next_cursor);}catch(e){setError(normalizeError(e));}finally{setLoading(false);}}
 return <section className="be-card"><h1>我的活動</h1>{error&&<ErrorMessage error={error}/>}<p>房間與進度由伺服器保存，重新開啟同一個連結即可繼續。</p>{['active','completed','archived','cancelled'].map(group=><div key={group}><h2>{({active:'進行中的活動',completed:'已揭曉',archived:'已封存',cancelled:'已取消'}[group])}</h2><div className="be-events">{rooms.filter(r=>group==='active'?!['completed','archived','cancelled'].includes(r.status):r.status===group).map(r=><button key={r.id} className="be-event" onClick={()=>navigate(`/room/${r.id}`)}><strong>{r.name}</strong><span>{gameModes.find(m=>m.id===r.game_mode)?.title} · {phaseNames[r.status]}</span><small>{r.role==='host'?'房主':'成員'} · {new Date(r.created_at).toLocaleDateString('zh-TW')}</small></button>)}</div></div>)}{!rooms.length&&!loading&&<><p>目前沒有進行中的活動。</p><button className="button primary" onClick={()=>navigate('/join')}>加入房間</button></>}{loading&&<p role="status">讀取中…</p>}{cursor&&<button className="button" disabled={loading} onClick={()=>void more()}>載入更多</button>}</section>;
}
export default function BackendApp({path}:{path:string}){
 const{identity}=useAuth();const pathname=path.split(/[?#]/)[0];
 function signOut(){if(!confirm('登出後，這個瀏覽器會忘記你的身分。沒有保存身分碼就無法找回，仍要登出嗎？'))return;authService.signOut();navigate('/account');}
 if(pathname==='/rooms' && identity)return <RoomForest key={identity.player_id}/>;
 return <div className="backend-shell"><header className="be-header"><button className="brand" onClick={()=>navigate('/')}><Gift size={24}/>GiftExchange<span className="brand-dot">.</span></button><nav><button onClick={()=>navigate('/events')}>我的活動</button><button onClick={()=>navigate('/account')}>我的身分</button>{identity&&<button aria-label="登出" onClick={signOut}><LogOut size={17}/></button>}</nav></header>
  <main className="be-main"><button className="be-back" onClick={()=>navigate('/')}><ArrowLeft size={16}/>回到小村落</button>
  {pathname==='/demo'?<DemoPage initialMode={new URLSearchParams(path.split('?')[1]?.split('#')[0]||'').get('mode')||''}/>:pathname==='/create'?<CreateRoom/>:pathname==='/join'||pathname.startsWith('/join/')?<JoinRoom code={decodeURIComponent(pathname.split('/')[2]||'')}/>:pathname==='/account'?<Account key={identity?.player_id||'none'} identity={identity}/>:!identity?<LoginGate forest={pathname==='/rooms'}/>:pathname==='/events'?<MyEvents key={identity.player_id}/>: /^\/room\/[0-9a-f-]{36}$/i.test(pathname)?<RoomPage key={`${identity.player_id}:${pathname}`} roomId={pathname.split('/')[2]} userId={identity.player_id}/>:<section className="be-card"><h1>找不到這個頁面</h1><button className="button primary" onClick={()=>navigate('/')}>返回首頁</button></section>}
  </main></div>;
}
