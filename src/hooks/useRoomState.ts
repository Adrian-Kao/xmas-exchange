import { useEffect,useRef,useState } from 'react';
import { roomConnection,subscribeRoom } from '../lib/server';
import { roomService } from '../services/room.service';
import { BackendError,normalizeError } from '../services/api';
import type { ProjectorState } from '../types/room.types';
/** 活動狀態：連上 Colyseus 房間後，伺服器有變動就主動推送；斷線時定期重連與重新讀取。 */
function useRoomFeed<T extends Pick<ProjectorState,'room'>>(roomId:string,read:(id:string)=>Promise<T>,projector:boolean){
  const [state,setState]=useState<T|null>(null),[error,setError]=useState<BackendError|null>(null),[live,setLive]=useState(false);
  const loader=useRef<()=>Promise<void>>(async()=>{});
  useEffect(()=>{
    let active=true;
    const accept=(next:T)=>setState(current=>current?.room.id===next.room.id && current.room.revision>next.room.revision ? current : next);
    const load=async()=>{try{const next=await read(roomId);if(active){accept(next);setError(null);}}catch(e){if(active)setError(normalizeError(e));}};
    loader.current=load;
    const unsubscribe=subscribeRoom(roomId,result=>{
      if(!active)return;
      if(result.error)setError(new BackendError(result.error.code));
      else{accept(result.data as T);setError(null);}
    },value=>{if(active)setLive(value);},projector);
    // 每建立一條新連線就重新讀取一次，補上斷線期間錯過的變動。
    let current:unknown=null;
    const connect=()=>{roomConnection(roomId,projector).then(room=>{if(active&&room!==current){current=room;setLive(true);void load();}}).catch(e=>{if(active){setLive(false);setError(normalizeError(e));}});};
    connect();
    const retry=setInterval(()=>{if(!document.hidden)connect();},8000);
    const wake=()=>{if(!document.hidden)connect();};
    window.addEventListener('online',wake);document.addEventListener('visibilitychange',wake);
    return()=>{active=false;unsubscribe();clearInterval(retry);window.removeEventListener('online',wake);document.removeEventListener('visibilitychange',wake);};
  },[roomId,read,projector]);
  return{state,error,live,refresh:()=>loader.current()};
}

export const useRoomState=(id:string)=>useRoomFeed(id,roomService.get,false);
export const useProjectorState=(id:string)=>useRoomFeed(id,roomService.projector,true);
