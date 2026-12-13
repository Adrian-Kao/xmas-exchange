import type { ReactNode } from 'react';
import { ArrowRight, Monitor, Snowflake } from 'lucide-react';
import type { GameModeId } from '../../data/gameModes';
import { getMode } from '../../data/gameModes';
import type { RevealStageState } from '../../types/game.types';
import { ClueTable } from './ClueTable';
import { ToyPhoto } from './VillageToys';

interface Props {
  mode: GameModeId;
  stage: RevealStageState;
  roomId: string;
  onNext?: () => void;
  busy?: boolean;
  projection?: boolean;
  drawing?: ReactNode;
}

export function RevealStage({ mode, stage, roomId, onNext, busy, projection, drawing }: Props) {
  const last = stage.cursor + 1 === stage.total;
  return <section className={'call-stage' + (projection ? ' projection' : '')} aria-label="開箱叫號">
    <header className="call-header">
      <span><Snowflake size={17}/> {getMode(mode).title} · 開箱</span>
      {roomId && !projection && <a href={'/room/' + roomId + '?view=stage'} target="_blank" rel="noopener noreferrer"><Monitor size={16}/> 投影畫面</a>}
    </header>
    <div key={stage.cursor} aria-live="polite" aria-atomic="true" className="call-sheet">
      <div className="night toy-scenery call-banner">
        <ToyPhoto mode={mode}/>
        <div><span>第 {stage.cursor + 1} / {stage.total} 位送禮人</span>
          <h2>{stage.giver}</h2>
          {stage.recipient && <p>送給 <strong>{stage.recipient}</strong></p>}
        </div>
      </div>
      {stage.gifts && <ul className="call-gifts">{stage.gifts.map(g => <li key={g.label}>
        <span>{g.label.startsWith('H') ? '天堂' : '地獄'} {g.label}</span>
        <ArrowRight size={18}/><strong>{g.recipient}</strong>
      </li>)}</ul>}
      {mode !== 'anonymous-wishlist' && stage.clue && <div className="call-clue"><h3>信裡的線索</h3>
        <ClueTable roomId={roomId} clue={stage.clue} drawing={drawing}/></div>}
    </div>
    {onNext && <footer><button type="button" className="button primary" disabled={busy} onClick={onNext}>
      {last ? '完成開箱' : '下一位送禮人'}<ArrowRight size={17}/></button></footer>}
  </section>;
}
