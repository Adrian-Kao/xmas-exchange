import { useEffect,useEffectEvent,useRef,useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import type { OwnWish,Stroke,StrokeDocument } from '../../types/game.types';
import { drawingService } from '../../services/drawing.service';
import { BackendError,normalizeError } from '../../services/api';
import { ErrorMessage } from '../backend/Feedback';

type DrawingWish=OwnWish & {mode:'draw-wishlist'};
function paint(canvas:HTMLCanvasElement,doc:StrokeDocument,active?:Stroke){
 const ctx=canvas.getContext('2d');if(!ctx)return;ctx.setTransform(canvas.width/800,0,0,canvas.height/500,0,0);ctx.fillStyle='#ffffff';ctx.fillRect(0,0,800,500);
 for(const s of active?[...doc.strokes,active]:doc.strokes){if(!s.points.length)continue;ctx.strokeStyle=s.tool==='eraser'?'#ffffff':s.color;ctx.fillStyle=ctx.strokeStyle;ctx.lineWidth=s.width;ctx.lineCap='round';ctx.lineJoin='round';ctx.beginPath();ctx.moveTo(s.points[0].x*800,s.points[0].y*500);for(const p of s.points.slice(1))ctx.lineTo(p.x*800,p.y*500);if(s.points.length===1){ctx.arc(s.points[0].x*800,s.points[0].y*500,s.width/2,0,Math.PI*2);ctx.fill();}else ctx.stroke();}
}
export function DrawingCanvas({roomId,userId,initial,readOnly,onSubmitted,onReload}:{roomId:string;userId:string;initial:DrawingWish|null;readOnly:boolean;onSubmitted:(wish:OwnWish)=>void;onReload:()=>void}){
 const canvas=useRef<HTMLCanvasElement>(null),active=useRef<Stroke|null>(null),pointer=useRef<number|null>(null);
 const doc=useRef<StrokeDocument>(initial?.payload.strokes||{version:1,strokes:[]}),revision=useRef(initial?.payload.revision||0),drawingId=useRef(initial?.payload.drawing_id||'');
 const queue=useRef<Promise<void>>(Promise.resolve()),version=useRef(0),saved=useRef(0),timer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined),blocked=useRef(false),busyRef=useRef(false),mounted=useRef(true);
 const[color,setColor]=useState('#28483a'),[width,setWidth]=useState(8),[eraser,setEraser]=useState(false),[undo,setUndo]=useState(initial?.payload.strokes.strokes.length||0),[redo,setRedo]=useState<Stroke[]>([]),[status,setStatus]=useState(initial?'已從伺服器恢復':'尚未儲存'),[error,setError]=useState<BackendError|null>(null),[busy,setBusy]=useState(false),[isBlocked,setIsBlocked]=useState(false);
 const redraw=()=>{if(canvas.current)paint(canvas.current,doc.current,active.current||undefined);};
 async function flush(){
  clearTimeout(timer.current);const snapshot=structuredClone(doc.current),v=version.current;
  const task=queue.current.catch(()=>{}).then(async()=>{
   if(blocked.current)throw new BackendError('REVISION_CONFLICT');if(v<=saved.current&&drawingId.current)return;
   if(mounted.current)setStatus('儲存中…');
   try{const result=await drawingService.save(roomId,revision.current,snapshot,userId);revision.current=result.revision;drawingId.current=result.drawing_id;saved.current=v;if(mounted.current){setError(null);setStatus(v===version.current?'已儲存至伺服器':'正在編輯…');}}
   catch(e){const failure=normalizeError(e);if(failure.code==='REVISION_CONFLICT'||failure.code==='INVALID_PHASE'||failure.code==='AUTH_EXPIRED'){blocked.current=true;if(mounted.current)setIsBlocked(true);}if(mounted.current){setError(failure);setStatus('尚未同步，內容保留在此頁');}throw failure;}
  });queue.current=task;return task;
 }
 function changed(){version.current++;setStatus('正在編輯…');clearTimeout(timer.current);timer.current=setTimeout(()=>void flush().catch(()=>{}),900);}
 function endStroke(){if(!active.current)return;doc.current={version:1,strokes:[...doc.current.strokes,active.current]};active.current=null;pointer.current=null;setUndo(doc.current.strokes.length);setRedo([]);redraw();changed();}
 function point(e:ReactPointerEvent<HTMLCanvasElement>){const r=e.currentTarget.getBoundingClientRect();return{x:Math.round(Math.max(0,Math.min(1,(e.clientX-r.left)/r.width))*10000)/10000,y:Math.round(Math.max(0,Math.min(1,(e.clientY-r.top)/r.height))*10000)/10000};}
 function down(e:ReactPointerEvent<HTMLCanvasElement>){if(readOnly||busyRef.current||blocked.current||pointer.current!==null||doc.current.strokes.length>=1000)return;if(e.pointerType==='mouse'&&e.button!==0)return;e.preventDefault();e.currentTarget.setPointerCapture(e.pointerId);pointer.current=e.pointerId;active.current={tool:eraser?'eraser':'pen',color,width,points:[point(e)]};redraw();}
 function move(e:ReactPointerEvent<HTMLCanvasElement>){if(pointer.current!==e.pointerId||!active.current)return;e.preventDefault();const total=doc.current.strokes.reduce((n,s)=>n+s.points.length,0);if(total+active.current.points.length>=20000){endStroke();return;}const p=point(e),last=active.current.points.at(-1)!;if(p.x!==last.x||p.y!==last.y)active.current.points.push(p);redraw();}
 const saveOnExit=useEffectEvent(()=>{if(version.current>saved.current&&!blocked.current)void flush().catch(()=>{});});
 useEffect(()=>{
  mounted.current=true;const el=canvas.current!;const resize=new ResizeObserver(()=>{const r=el.getBoundingClientRect(),dpr=Math.min(devicePixelRatio||1,2);el.width=Math.max(1,Math.round(r.width*dpr));el.height=Math.max(1,Math.round(r.height*dpr));paint(el,doc.current,active.current||undefined);});resize.observe(el);
  const warn=(e:BeforeUnloadEvent)=>{if(version.current>saved.current){e.preventDefault();e.returnValue='';}};window.addEventListener('beforeunload',warn);
  return()=>{mounted.current=false;resize.disconnect();clearTimeout(timer.current);saveOnExit();window.removeEventListener('beforeunload',warn);};
 },[]);
 async function png(){const output=document.createElement('canvas');output.width=800;output.height=500;paint(output,doc.current);return await new Promise<Blob>((resolve,reject)=>output.toBlob(b=>b?resolve(b):reject(new BackendError('MEDIA_INVALID')),'image/png'));}
 async function submit(){if(busyRef.current)return;busyRef.current=true;setBusy(true);setError(null);try{endStroke();await flush();const blob=await png();const result=await drawingService.submit(roomId,drawingId.current,revision.current,blob);if(result.wish)onSubmitted(result.wish);}catch(e){setError(normalizeError(e));}finally{busyRef.current=false;if(mounted.current)setBusy(false);}}
 async function download(){const url=URL.createObjectURL(await png()),a=document.createElement('a');a.href=url;a.download='my-wish.png';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
 function undoStroke(){const last=doc.current.strokes.at(-1);if(!last)return;doc.current={version:1,strokes:doc.current.strokes.slice(0,-1)};setRedo(old=>[last,...old]);setUndo(doc.current.strokes.length);redraw();changed();}
 function redoStroke(){if(!redo.length)return;doc.current={version:1,strokes:[...doc.current.strokes,redo[0]]};setRedo(redo.slice(1));setUndo(doc.current.strokes.length);redraw();changed();}
 return <div className="be-drawing">
 <fieldset className="be-tools" disabled={readOnly||busy||isBlocked}><label>筆色<input type="color" aria-label="筆色" value={color} onChange={e=>{setColor(e.target.value);setEraser(false);}}/></label><label>粗細<input aria-label="粗細" type="range" min={1} max={64} value={width} onChange={e=>setWidth(Number(e.target.value))}/></label><button type="button" aria-pressed={eraser} onClick={()=>setEraser(!eraser)}>{eraser?'切換畫筆':'橡皮擦'}</button><button type="button" disabled={!undo} onClick={undoStroke}>復原</button><button type="button" disabled={!redo.length} onClick={redoStroke}>重做</button><button type="button" onClick={()=>{if(confirm('清空目前畫作？')){doc.current={version:1,strokes:[]};setUndo(0);setRedo([]);redraw();changed();}}}>清空</button></fieldset>
 <canvas ref={canvas} className="be-canvas" aria-label="願望畫板" width={800} height={500} onPointerDown={down} onPointerMove={move} onPointerUp={e=>{if(pointer.current===e.pointerId)endStroke();}} onPointerCancel={endStroke} onLostPointerCapture={endStroke}/>
 <p role="status" className="be-muted">{readOnly?'已提交的畫作無法直接編輯':status} · 800 × 500 · {undo} 筆</p>{error&&<ErrorMessage error={error}/>}
 <div className="be-actions"><button className="button" type="button" onClick={()=>void download()}>下載此頁 PNG</button>{!readOnly&&<><button className="button" disabled={busy||isBlocked} onClick={()=>void flush().catch(()=>{})}>儲存草稿</button><button className="button primary" disabled={busy||isBlocked} onClick={()=>void submit()}>{busy?'正在儲存與驗證畫作…':'提交畫作'}</button></>}{isBlocked&&<button className="button" onClick={()=>{if(confirm('重新載入會捨棄此頁尚未同步內容。需要時請先下載 PNG。'))onReload();}}>重新載入伺服器版本</button>}</div>
 <p className="be-muted">請使用手指、滑鼠或觸控筆畫出線索。系統會自動儲存筆畫，提交後這幅畫會放進送禮人的任務信。</p></div>;
}
