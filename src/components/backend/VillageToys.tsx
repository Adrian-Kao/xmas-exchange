import { ArrowRight, Check } from 'lucide-react';
import { gameModes, getMode, type GameModeId } from '../../data/gameModes';
import { GachaToy } from './GachaMachine';

export const workshops: Record<GameModeId, { name:string }> = {
  'heaven-hell': { name:'聖誕扭蛋機' },
  zhuyin: { name:'注音郵局' },
  emoji: { name:'表情信箱' },
  keyword: { name:'雪夜偵探社' },
  'secret-santa': { name:'小天使信箱' },
  'anonymous-wishlist': { name:'聖誕郵務所' },
  'draw-wishlist': { name:'雪地畫室' },
};

export function ToyPhoto({mode}: {mode:GameModeId|'tree'}) {
  return <img className="toy-photo" src={'/room-toys/'+mode+'.webp'} width={520} height={520} alt="" draggable={false}/>;
}

function WorkshopPreview({mode}:{mode:GameModeId}) {
  const item=getMode(mode), workshop=workshops[mode];
  return <div className={'workshop-preview mode-'+mode}>
    <div className="toy-scenery night"><div className="studio-plinth"/>
      {mode==='heaven-hell'?<GachaToy/>:<div className="photo-stand"><ToyPhoto mode={mode}/></div>}
    </div>
    <div className="workshop-caption"><span className="toy-cap">{item.title}</span><h2>{workshop.name}</h2>
      <p>{item.subtitle}</p><p className="workshop-rule">{item.rules[0]}</p>
      <small>{mode==='heaven-hell'?'用手機搖出兩顆扭蛋，當天一起開箱。':'拆開任務信，依照信裡的線索準備禮物。'}</small>
    </div>
  </div>;
}

export function ModePicker({mode,onChoose,onContinue}:{mode:GameModeId;onChoose:(m:GameModeId)=>void;onContinue:()=>void}) {
  return <><WorkshopPreview key={mode} mode={mode}/>
    <fieldset className="workshop-options"><legend>交換方式</legend><div className="workshop-shelf">
      {gameModes.map(m=><label key={m.id} className={'workshop-option '+(m.id===mode?'selected':'')}>
        <input type="radio" name="workshop-mode" value={m.id} checked={m.id===mode} onChange={()=>onChoose(m.id)}/>
        <ToyPhoto mode={m.id}/><span>{m.title}</span>{m.id===mode&&<Check className="workshop-check" size={13}/>}
      </label>)}
    </div></fieldset>
    <div className="wizard-footer"><button type="button" className="button primary" onClick={onContinue}>下一步：設定房間 <ArrowRight size={17}/></button></div>
  </>;
}
