import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { Mail, MailOpen, Snowflake, X } from 'lucide-react';
import type { TargetClue, WishlistItem } from '../../types/game.types';
import { assignmentService } from '../../services/assignment.service';
import { normalizeError } from '../../services/api';
import { ErrorMessage } from './Feedback';
import { ClueTable } from './ClueTable';
import './letter.css';

export interface Letter {
  recipient: string;
  clue: TargetClue;
  items?: WishlistItem[];
  drawing?: ReactNode;
}

interface LetterProps {
  roomId?: string;
  active?: boolean;
  nickname: string;
  read?: boolean;
  sample?: Letter;
  onRead?: () => void;
}

async function receiveLetter(roomId: string): Promise<Letter> {
  const [assignment, clue] = await Promise.all([assignmentService.get(roomId), assignmentService.clue(roomId)]);
  const pool = clue.mode === 'anonymous-wishlist' ? await assignmentService.pool(roomId) : null;
  return { recipient: assignment.receiver.nickname, clue, items: pool?.items };
}

type Exit = 'sealed' | 'paper' | 'stage';

interface ViewProps {
  children: ReactNode;
  exit: Exit | undefined;
  trigger: RefObject<HTMLButtonElement | null>;
  dismiss: () => void;
  onClosed: () => void;
}

function LetterView({ children, exit, trigger, dismiss, onClosed }: ViewProps) {
  const dialog=useRef<HTMLDialogElement>(null);
  const finish = useEffectEvent(onClosed);
  const requestDismiss = useEffectEvent(dismiss);
  useLayoutEffect(()=>{
    const el=dialog.current!;
    el.showModal();
    el.querySelector<HTMLElement>('.mission-envelope, .mission-paper h2')?.focus({preventScroll:true});
    // A second native dialog cancel can be non-cancelable while the exit is playing.
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !el.open || event.isComposing || event.defaultPrevented) return;
      event.preventDefault();
      if (!event.repeat) requestDismiss();
    };
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('keydown', escape);
      el.close();
    };
  },[]);
  useLayoutEffect(() => {
    if (!exit) return;
    const el = dialog.current!;
    const target = trigger.current?.getBoundingClientRect();
    if (target && target.bottom > 0 && target.top < el.clientHeight) {
      el.style.setProperty('--return-x', (target.left + target.width/2 - el.clientWidth/2) + 'px');
      el.style.setProperty('--return-y', (target.top + target.height/2 - el.clientHeight*.54) + 'px');
    }
    // The dialog's animation owns the entire sequence. No animation means reduced motion.
    const motion = el.getAnimations?.().find(a => 'animationName' in a && a.animationName === 'mail-away');
    let current = true;
    const done = () => {
      if (!current) return;
      el.close();
      trigger.current?.focus({preventScroll:true});
      finish();
    };
    Promise.resolve(motion?.finished).then(done, done);
    return () => { current = false; };
  }, [exit, trigger]);

  return <dialog ref={dialog} className="letter-view" data-exit={exit} aria-label="聖誕任務信"
    onCancel={event=>{event.preventDefault();dismiss();}}>
    <div className="letter-night" aria-hidden="true">
      {Array.from({length:34},(_,i)=><i key={i} style={{
        left:(i*37.7%100)+'%', top:(i*23.57%100)+'%', animationDelay:-(i%9)+'s', animationDuration:(9+i%7)+'s',
      }}/>)}
    </div>
    {exit && exit !== 'sealed' && <div className="return-envelope return-back" aria-hidden="true">
      <span className="envelope-fold"/>
    </div>}
    <div className="letter-scroll" inert={!!exit}>
      <div className="letter-sheet-area">{children}</div>
    </div>
    {exit && exit !== 'sealed' && <div className="return-envelope return-front" aria-hidden="true">
      <span className="envelope-pocket"/>
      <span className="envelope-fold"/>
      <span className="wax-stamp"><Snowflake strokeWidth={1.25}/></span>
    </div>}
    <button type="button" className="letter-dismiss" disabled={!!exit} onClick={dismiss}><X size={18}/>收起信件</button>
  </dialog>;
}

export function TaskLetter({ roomId, active = true, nickname, read = false, sample, onRead }: LetterProps) {
  const [view, setView] = useState<'hidden' | 'visible' | 'sealed' | 'paper'>(active && !read ? 'visible' : 'hidden');
  const show = active && view === 'visible';
  const trigger=useRef<HTMLButtonElement>(null);
  const notified=useRef(read);
  const [opening, setOpening] = useState(false);
  const [unfolded, setUnfolded] = useState(read);
  const [letter, setLetter] = useState<Letter | null>(sample ?? null);
  const [error, setError] = useState<Error | null>(null);
  const [attempt, setAttempt] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (!opening || !show) return;
    const delay = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 960;
    const timer = setTimeout(() => setUnfolded(true), delay);
    return () => clearTimeout(timer);
  }, [opening,show]);

  useEffect(() => {
    if (!show || letter || !roomId || (!read && !opening)) return;
    let current = true;
    receiveLetter(roomId).then(data => {
      if (current) setLetter(data);
    }).catch(e => { if (current) setError(normalizeError(e)); });
    return () => { current = false; };
  }, [roomId, read, opening, attempt, letter, show]);

  const reportRead = useEffectEvent(() => onRead?.());
  useEffect(() => {
    if (!show || !letter || !unfolded) return;
    heading.current?.focus({preventScroll:true});
    if (notified.current) return;
    notified.current = true;
    reportRead();
    if (roomId && !read) void assignmentService.viewed(roomId).catch(() => { notified.current=false; });
  }, [letter, unfolded, show, read, roomId]);

  function dismiss() {
    if (show) setView(unfolded ? 'paper' : 'sealed');
  }

  function closed() {
    setView('hidden');
    setOpening(false);
    if (!read && !letter) {
      setUnfolded(false);
      setError(null);
    }
  }

  function contents() {
    if (!unfolded) return <div className="mail-arrival">
      <button type="button" className={'mission-envelope' + (opening ? ' breaking-seal' : '')}
        disabled={opening} onClick={() => setOpening(true)} aria-label="拆開我的任務信">
        <span className="inner-stationery" aria-hidden="true"><Snowflake size={25}/></span>
        <span className="envelope-pocket" aria-hidden="true"/>
        <span className="envelope-fold" aria-hidden="true"/>
        <span className="wax-stamp"><Snowflake strokeWidth={1.25}/></span>
        <span className="envelope-caption"><strong>拆開我的任務信</strong><small>致 {nickname}</small></span>
      </button>
    </div>;
    if (error) return <div><ErrorMessage error={error}/><button type="button" className="button" onClick={() => {
      setError(null);
      setAttempt(n => n + 1);
    }}>重新讀取信件</button></div>;
    if (!letter) return <p role="status">正在取出信紙…</p>;
    return <article className={'mission-paper' + (opening ? ' unfolding' : '')}>
      <div className="letter-mast"><Snowflake/> 聖誕任務信 <Snowflake/></div>
      <p className="letter-salutation">親愛的 {nickname}</p>
      <h2 ref={heading} tabIndex={-1}>請為 <strong>{letter.recipient}</strong> 準備禮物</h2>
      {letter.clue.mode === 'anonymous-wishlist' && <p>哪份願望最像{letter.recipient}寫的呢？{letter.items?.some(item=>item.product_url)&&'點有箭頭的卡片就能看看商品。'}</p>}
      <div className="letter-fold-line" aria-hidden="true">✦</div>
      <ClueTable roomId={roomId ?? ''} clue={letter.clue} items={letter.items} drawing={letter.drawing}/>
      <div className="letter-signature" lang="en">Merry Christmas</div>
    </article>;
  }

  const launch = <button ref={trigger} type="button" className="letter-launch" onClick={()=>setView('visible')}>
    {unfolded ? <MailOpen/> : <Mail/>}
    <span>{unfolded?'再讀任務信':'查看任務信'}</span>
  </button>;
  return <>
    {active && (roomId ? <section className="be-card assignment-room">{launch}</section> : launch)}
    {view !== 'hidden' && <LetterView trigger={trigger} dismiss={dismiss} onClosed={closed}
      exit={!active ? 'stage' : view === 'visible' ? undefined : view}>
      {active && contents()}
    </LetterView>}
  </>;
}
