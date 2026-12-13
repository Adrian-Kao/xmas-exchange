import { useEffect, useState } from 'react';
import type { GiftLabel } from '../../types/game.types';
import type { RoomState } from '../../types/room.types';
import { heavenHellService } from '../../services/heavenHell.service';
import { normalizeError } from '../../services/api';
import { ErrorMessage } from './Feedback';
import { GachaMachine } from './GachaMachine';

export function HeavenHellRoom({state,refresh}:{state:RoomState;refresh:()=>Promise<void>}) {
  const id=state.room.id, caps=state.my_capsules!;
  const [labels,setLabels]=useState<GiftLabel[]>([]),[error,setError]=useState<Error|null>(null),[version,reload]=useState(0);
  useEffect(()=>{
    let active=true;
    heavenHellService.labels(id).then(v=>{if(active){setLabels(v.gifts);setError(null);}}).catch(e=>{if(active)setError(normalizeError(e));});
    return()=>{active=false;};
  },[id,version]);
  return <section className="be-card capsule-workshop">
    <GachaMachine capsules={caps}
      dispense={async k=>{await heavenHellService.dispense(id,k);await refresh();}}
      open={async k=>{await heavenHellService.open(id,k);await refresh();}}/>
    <p className="be-muted">已領取兩顆扭蛋 {state.progress.drawn_count}／{state.progress.member_count} 人</p>
    {error && <><ErrorMessage error={error}/><button className="text-button" onClick={()=>reload(n=>n+1)}>重讀標籤</button></>}
    <p className="label-drawer">我帶來的禮物{labels.map(g=><strong key={g.gift_id}>{g.gift_type==='heaven'?'天堂':'地獄'} {g.label}</strong>)}</p>
  </section>;
}
