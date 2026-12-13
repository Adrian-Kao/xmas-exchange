import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { Gift, Smartphone, Star } from 'lucide-react';
import type { CapsuleKind, CapsuleState } from '../../types/game.types';
import { normalizeError } from '../../services/api';
import { ErrorMessage } from './Feedback';

const turns = 5;
const kindNames = { heaven: '天堂', hell: '地獄' };
const balls = [
  [7,44,-26], [31,43,14], [53,46,-18], [75,42,27], [15,27,-8], [40,27,38],
  [63,26,-31], [26,12,21], [52,13,-17], [2,3,33], [37,0,-30], [71,5,10],
];

export function GachaToy({ pulse = 0, pending }: { pulse?: number; pending?: CapsuleKind | null }) {
  return <div className="gacha-toy">
    <div className="gacha-shadow"/>
    <div className="gacha-case" key={pulse} data-bump={pulse > 0}>
      <div className="gacha-finial"/><div className="gacha-crown"><Star size={15} fill="currentColor"/></div>
      <div className="gacha-glass"><div className="gacha-balls">{balls.map(([x,y,r],i)=>
        <i key={i} className={'toy-ball ball-' + i % 3} style={{left:x+'%',bottom:y+'%',rotate:r+'deg'}}/>)}</div></div>
      <div className="gacha-base"><div className="gacha-collar"/><div className="gacha-badge"><Star size={11}/> <Gift size={21}/> <Star size={11}/></div>
        <div className="gacha-hatch">{pending && <i className={'toy-ball dispensed ' + (pending === 'hell' ? 'ball-1' : 'ball-0')}/>}</div>
        <i className="gacha-screw screw-left"/><i className="gacha-screw screw-right"/></div>
      <div className="gacha-foot"/>
    </div>
    <div className="gacha-lever" aria-hidden="true"><i/><b/></div>
  </div>;
}

type MotionAPI = typeof DeviceMotionEvent & { requestPermission?: () => Promise<string> };
function ShakeControls({ pulse, enabled }: { pulse: () => void; enabled: boolean }) {
  const hit = useEffectEvent(pulse);
  const api = window.DeviceMotionEvent as MotionAPI | undefined;
  const [sensor, setSensor] = useState(!window.isSecureContext || !api ? 'unavailable' : api.requestPermission ? 'ask' : 'listening');
  const [quiet, setQuiet] = useState(false);
  useEffect(() => {
    if (!enabled || sensor !== 'listening') return;
    let received = false;
    const timer = setTimeout(() => { if (!received) setQuiet(true); }, 3000);
    let last = -Infinity, armed = true, gravity: number[] | undefined, lastSample = 0;
    function vector(a:DeviceMotionEventAcceleration|null) {
      if(!a || a.x===null || a.y===null || a.z===null)return null;
      const values=[a.x,a.y,a.z];
      return values.every(Number.isFinite)?values:null;
    }
    function motion(e: DeviceMotionEvent) {
      if (document.hidden) {gravity=undefined;return;}
      const now=performance.now(), raw=vector(e.accelerationIncludingGravity), linear=vector(e.acceleration);
      if (!raw && !linear) return;
      if (!received) { received = true; setQuiet(false); }
      let strength=linear?Math.hypot(...linear):0;
      if(raw){
        // Estimate gravity over time. Adjacent 60 Hz samples alone miss gentle oscillations.
        if(!gravity || now-lastSample>700)gravity=[...raw];
        const blend=1-Math.exp(-Math.max(0,now-lastSample)/450);
        const delta=raw.map((v,i)=>v-gravity![i]);
        strength=Math.max(strength,Math.hypot(...delta));
        gravity=gravity.map((v,i)=>v+blend*delta[i]);
      }
      lastSample=now;
      if (strength < 3) armed = true;
      if (armed && strength >= 7 && now-last >= 300) { last=now; armed=false; hit(); }
    }
    window.addEventListener('devicemotion', motion);
    return () => { clearTimeout(timer); window.removeEventListener('devicemotion', motion); };
  }, [enabled, sensor]);

  async function request() {
    try { setSensor(await api?.requestPermission?.() === 'granted' ? 'listening' : 'denied'); }
    catch { setSensor('denied'); }
  }
  if (sensor === 'ask') return <button type="button" className="button primary" onClick={request}><Smartphone size={17}/>允許動作感應</button>;
  return <p className="be-muted" role="status">
    {sensor === 'unavailable' ? '請用支援動作感應的手機，透過 HTTPS 開啟此頁。'
      : sensor === 'denied' ? '動作感應未獲允許。請到瀏覽器設定允許動作感應，再重新整理。'
      : quiet ? '還沒收到感應資料。請用手機瀏覽器開啟，並允許動作感應。'
      : '握穩手機，輕搖五次。每次搖動之間稍停一下。'}
  </p>;
}

export function GachaMachine({ capsules, dispense, open }: {
  capsules: CapsuleState; dispense: (kind: CapsuleKind) => Promise<unknown>;
  open: (kind: CapsuleKind) => Promise<unknown>;
}) {
  const { results, pending } = capsules;
  const kind: CapsuleKind = results?.heaven ? 'hell' : 'heaven';
  const complete = !!results?.hell;
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState<Error|null>(null);
  const [meter,setMeter] = useState({kind,value:0});
  const count = useRef(meter), submitting = useRef(false);
  const charge = meter.kind === kind && !pending ? meter.value : 0;

  async function operation(task:()=>Promise<unknown>) {
    if (submitting.current) return;
    submitting.current=true;
    setBusy(true);
    setError(null);
    try { await task(); }
    catch(e) { setError(normalizeError(e)); }
    finally {
      count.current={kind,value:0};
      setMeter(count.current);
      submitting.current=false;
      setBusy(false);
    }
  }
  function pulse() {
    if (submitting.current || pending || complete) return;
    const n=count.current.kind===kind?count.current.value+1:1;
    count.current={kind,value:n};
    setMeter(count.current);
    if (n>=turns) void operation(()=>dispense(kind));
  }

  // A pending capsule is already reserved by the server, also after a reload.
  const unpack = useEffectEvent((k: CapsuleKind) => void operation(() => open(k)));
  useEffect(() => {
    if (!pending || busy || error) return;
    const timer = setTimeout(() => unpack(pending), 900);
    return () => clearTimeout(timer);
  }, [pending, busy, error]);

  return <section className="toy-room gacha-room" aria-label="天堂地獄扭蛋機">
    <div className="toy-scenery night" aria-label="扭蛋機玩具">
      <GachaToy pulse={charge} pending={pending}/>
    </div>
    <div className="toy-script"><div className="toy-cap">天堂地獄 · 抽禮物</div>
      <h2>{complete?'我的天堂與地獄':pending?'扭蛋掉出來了！':'聖誕扭蛋機'}</h2>
      <div aria-live="polite">{complete?<p>兩份禮物都抽到了，等房主開始開箱。</p>
        :pending?<p>正在拆開{kindNames[pending]}扭蛋…</p>
        :<p>{results?'再搖出一顆紅色的地獄扭蛋。':'先搖出金色的天堂扭蛋，再搖出紅色的地獄扭蛋。'}</p>}</div>
      {results && <div className="pickup-tickets">{(['heaven','hell'] as const).map(k=>results[k] && <div className={'pickup '+k} key={k}>
        <Gift size={16}/><span>{kindNames[k]}領取編號</span><strong>{results[k].label}</strong></div>)}</div>}
      {!complete && <>
        {!pending && <div className="charge-lights" role="progressbar" aria-label={kindNames[kind]+'扭蛋蓄力'} aria-valuemin={0} aria-valuemax={turns} aria-valuenow={charge}>
          {Array.from({length:turns},(_,i)=><i key={i} className={i<charge?'lit':''}/>)}<span>{charge} / {turns}</span></div>}
        <div hidden={!!pending}><ShakeControls enabled={!pending && !busy} pulse={pulse}/></div>
      </>}
      {error && <><ErrorMessage error={error}/>{pending && <button className="text-button" onClick={()=>setError(null)}>重新讀取已抽出的扭蛋</button>}</>}
      {busy && <p role="status">正在保存扭蛋進度…</p>}
    </div>
  </section>;
}
