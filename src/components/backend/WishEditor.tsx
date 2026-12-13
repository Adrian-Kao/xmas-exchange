import { useEffect,useRef,useState } from 'react';
import type { FormEvent } from 'react';
import type { OwnWish,WishlistItem } from '../../types/game.types';
import type { RoomState } from '../../types/room.types';
import { wishService } from '../../services/wish.service';
import { productLink } from '../../../shared/productLink';
import { BackendError,normalizeError } from '../../services/api';
import { DrawingCanvas } from '../DrawingCanvas/DrawingCanvas';
import { ErrorMessage } from './Feedback';
import { checkZhuyinClue,parseZhuyinInitials } from '../../lib/zhuyin';

type DraftItem = Omit<WishlistItem, 'id'> & { id?: string };
const emptyItem = (): DraftItem => ({ product_name: '', product_url: null });

function productPayload(items: DraftItem[]) {
  return { items: items.map(item => {
    const url = productLink(item.product_url);
    if (item.product_url?.trim() && !url) throw new BackendError('VALIDATION_FAILED');
    return { id: item.id, product_name: item.product_name.trim(), product_url: url };
  }) };
}
function TextWish({state,initial,onSaved,onReload}:{state:RoomState;initial:OwnWish|null;onSaved:(w:OwnWish)=>void;onReload:()=>void}){
 const[busy,setBusy]=useState(false),[error,setError]=useState<Error|null>(null),[items,setItems]=useState<DraftItem[]>(initial?.mode==='anonymous-wishlist'?initial.payload.items:[emptyItem()]);
 const currentRevision=useRef(initial?.revision||0);
 const[zhuyinInput,setZhuyinInput]=useState(initial?.mode==='zhuyin'?initial.payload.symbols.join(''):'');
 const mode=state.room.game_mode,editable=state.permissions.can_submit_wish&&(!initial||initial.status==='draft');
 const zhuyinCheck=mode==='zhuyin'?checkZhuyinClue('',zhuyinInput):null;
 async function save(e:FormEvent<HTMLFormElement>){e.preventDefault();const form=e.currentTarget,data=new FormData(form),submit=(e.nativeEvent as SubmitEvent).submitter?.getAttribute('value')==='submit';setBusy(true);setError(null);try{
  let payload:unknown;
  if(mode==='anonymous-wishlist'){
   payload=productPayload(items);
  }else if(mode==='secret-santa'){
   const list=(key:string)=>String(data.get(key)||'').split(/[,，\n]/).map(s=>s.trim()).filter(Boolean);payload={interests:list('interests'),preferred_categories:list('preferred'),avoid_items:list('avoid'),note:String(data.get('note')||'')};
  }else if(mode==='zhuyin'){if(submit&&(!String(data.get('hint')||'').trim()||(zhuyinCheck&&!zhuyinCheck.ok)))throw new BackendError('VALIDATION_FAILED');payload={symbols:parseZhuyinInitials(String(data.get('symbols')||'')).symbols,hint:String(data.get('hint')||'')};}
  else if(mode==='emoji')payload={emojis:[...new Intl.Segmenter('zh-TW',{granularity:'grapheme'}).segment(String(data.get('emojis')||'').replace(/\s/g,''))].map(s=>s.segment),hint:String(data.get('hint')||'')};
  else payload={keywords:[data.get('keyword0'),data.get('keyword1'),data.get('keyword2')]};
  const saved=await wishService.save(state.room.id,currentRevision.current,payload);currentRevision.current=saved.revision;if(saved.mode==='anonymous-wishlist')setItems(saved.payload.items);if(submit)onSaved(await wishService.submit(state.room.id,saved.revision));else onSaved(saved);
 }catch(e){setError(normalizeError(e));}finally{setBusy(false);}}
 function updateProduct(index:number, change:Partial<DraftItem>){
  setItems(old=>old.map((item,i)=>i===index?{...item,...change}:item));
 }
 const value=(key:string)=>initial&&key in initial.payload?String((initial.payload as unknown as Record<string,unknown>)[key]||''):'';
 return <form onSubmit={save}><fieldset disabled={!editable||busy}>
 {mode==='zhuyin'&&<><label>注音線索：每個字的注音開頭<input name="symbols" lang="zh-TW" value={zhuyinInput} onChange={e=>setZhuyinInput(e.target.value)} placeholder="ㄌㄌㄒ" aria-describedby="zhuyin-help"/></label><p id="zhuyin-help" className={zhuyinCheck&&!zhuyinCheck.ok?'be-error':'be-muted'} aria-live="polite">{zhuyinCheck?zhuyinCheck.message:'一個字寫一個注音開頭，例如「拉拉熊」寫 ㄌㄌㄒ、「保溫杯」寫 ㄅㄨㄅ；不需空格或聲調。'}</p></>}
 {mode==='emoji'&&<><label>Emoji 線索<input name="emojis" defaultValue={initial?.mode==='emoji'?initial.payload.emojis.join(''):''} placeholder="☕🎁"/></label><p className="be-muted">最多 {state.room.settings.max_emojis||5} 個 Emoji，支援膚色、旗幟與組合圖示。</p></>}
 {mode==='zhuyin'&&<label>提示（送禮者會和注音開頭一起看到）<input name="hint" maxLength={200} required defaultValue={value('hint')} placeholder="例如：療癒系、可以抱著睡"/></label>}
 {mode==='emoji'&&state.room.settings.allow_hint!==false&&<label>額外提示（選填）<input name="hint" maxLength={200} defaultValue={value('hint')}/></label>}
 {mode==='keyword'&&[0,1,2].map(i=><label key={i}>關鍵字 {i+1}<input name={`keyword${i}`} maxLength={30} defaultValue={initial?.mode==='keyword'?initial.payload.keywords[i]:''}/></label>)}
 {mode==='secret-santa'&&<><p>這些喜好只會放進指定送禮人的私人信件。</p>{[['interests','interests','興趣'],['preferred','preferred_categories','喜歡的禮物類別'],['avoid','avoid_items','希望避開的物品']].map(([name,key,label])=><label key={name}>{label}（以逗號分隔）<input name={name} defaultValue={initial?.mode==='secret-santa'?(initial.payload[key as 'interests'|'avoid_items'|'preferred_categories']).join('，'):''}/></label>)}<label>補充說明<textarea name="note" maxLength={500} defaultValue={value('note')}/></label></>}
 {mode==='anonymous-wishlist'&&<>
   <p>你的願望會和大家的願望一起放進信裡。開箱時只公布誰送給誰。</p>
   {items.map((item,i)=><div className="be-product" key={item.id??i}>
     <label>商品名稱
       <input maxLength={200} required value={item.product_name} placeholder="例如 手沖咖啡濾杯"
         onChange={e=>updateProduct(i,{product_name:e.currentTarget.value})}/>
     </label>
     <label>商品連結（選填）
       <input type="url" inputMode="url" autoCapitalize="none" spellCheck={false} maxLength={2048}
         placeholder="https://…" value={item.product_url??''}
         ref={input=>input?.setCustomValidity(item.product_url?.trim() && !productLink(item.product_url)?'請貼上完整的 http:// 或 https:// 商品網址。':'')}
         onChange={e=>updateProduct(i,{product_url:e.currentTarget.value})}/>
     </label>
     {items.length>1&&<button type="button" className="text-button" onClick={()=>setItems(items.filter((_,j)=>j!==i))}>移除此商品</button>}
   </div>)}
   {items.length<(state.room.settings.max_items_per_member??1)&&
     <button type="button" className="button" onClick={()=>setItems([...items,emptyItem()])}>新增商品</button>}
 </>}
 <div className="be-actions"><button className="button" name="action" value="save">儲存草稿</button><button className="button primary" name="action" value="submit">{busy?'處理中…':'送出線索'}</button></div></fieldset>{error&&<><ErrorMessage error={error}/><button type="button" className="text-button" onClick={()=>{if(confirm('重新載入會捨棄此頁尚未儲存內容，繼續？'))onReload();}}>重新載入伺服器版本</button></>}</form>;
}
export function WishEditor({state,userId,onChange}:{state:RoomState;userId:string;onChange:()=>void}){
 const[wish,setWish]=useState<OwnWish|null>(null),[ready,setReady]=useState(false),[generation,setGeneration]=useState(0),[error,setError]=useState<Error|null>(null),[busy,setBusy]=useState(false);
 const reload=()=>{setReady(false);setGeneration(n=>n+1);};
 useEffect(()=>{let active=true;wishService.get(state.room.id).then(w=>{if(active){setWish(w);setReady(true);setError(null);}}).catch(e=>{if(active){setError(normalizeError(e));setReady(true);}});return()=>{active=false;};},[state.room.id,generation]);
 function saved(w:OwnWish){setWish(w);setGeneration(n=>n+1);onChange();}
 async function withdraw(){if(!wish)return;setBusy(true);try{saved(await wishService.withdraw(state.room.id,wish.revision));}catch(e){setError(normalizeError(e));}finally{setBusy(false);}}
 return <section className="be-card"><h2>寫下我的線索</h2><p className="be-muted">{wish?.status==='locked'?'已鎖定':wish?.status==='submitted'?'已提交，等待房主寄出任務信':'私人草稿'}{state.room.wish_deadline&&` · 截止 ${new Date(state.room.wish_deadline).toLocaleString('zh-TW')}`}</p>{error&&<><ErrorMessage error={error}/><button className="button" onClick={reload}>重新載入</button></>}{!ready?<p>讀取中…</p>:state.room.game_mode==='draw-wishlist'?<DrawingCanvas key={generation} roomId={state.room.id} userId={userId} initial={wish?.mode==='draw-wishlist'?wish:null} readOnly={!state.permissions.can_submit_wish||Boolean(wish&&wish.status!=='draft')} onSubmitted={saved} onReload={reload}/>:<TextWish key={generation} state={state} initial={wish} onSaved={saved} onReload={reload}/>}{wish?.status==='submitted'&&state.permissions.can_submit_wish&&<button className="text-button" disabled={busy} onClick={()=>void withdraw()}>撤回提交並繼續編輯</button>}</section>;
}
