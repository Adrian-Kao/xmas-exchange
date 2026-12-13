import { useEffect, useRef, useState } from 'react';
import { Gift, Snowflake, MoveHorizontal, X, List, CircleHelp, MousePointer2, Paintbrush, Mail, Search, Smile, Blocks, HeartHandshake, LogIn, Plus, History, Play, DoorOpen } from 'lucide-react';
import { gameModes, type GameModeId } from './data/gameModes';
import { SnowGlobeCanvas, type GlobeCommands } from './scene/SnowGlobeCanvas';
import { navigate } from './lib/navigation';

const modeIcons = [Gift, Blocks, Smile, Search, HeartHandshake, Mail, Paintbrush];
export function App() {
  const commands = useRef<GlobeCommands | null>(null);
  const [explored, setExplored] = useState<Set<GameModeId>>(new Set());
  const [interacted, setInteracted] = useState(false);
  const [listOpen, setListOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [preferredMode, setPreferredMode] = useState<GameModeId>('heaven-hell');
  const help = useRef<HTMLDialogElement>(null);
  const listButton = useRef<HTMLButtonElement>(null);

  function exploreMode(id: GameModeId, focusCanvas = false) {
    commands.current?.focusMode(id);
    if (focusCanvas) requestAnimationFrame(() => document.querySelector<HTMLCanvasElement>('canvas')?.focus({ preventScroll: true }));
    setInteracted(true); setListOpen(false); setPreferredMode(id);
    setExplored(previous => new Set([...previous, id]));
  }
  useEffect(() => { if (helpOpen && !help.current?.open) help.current?.showModal(); else if (!helpOpen && help.current?.open) help.current?.close(); }, [helpOpen]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !help.current?.open) {
        if (document.querySelector('.mode-menu')) listButton.current?.focus({ preventScroll: true });
        commands.current?.resetView();
        setListOpen(false);
      }
    };
    window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key);
  }, []);

  return <div className="site-shell">
    <header className="site-header">
      <a className="brand" href="#home" aria-label="GiftExchange 首頁"><span className="brand-symbol"><Gift size={23} strokeWidth={1.5} /></span><span>GiftExchange<span className="brand-dot">.</span></span></a>
      <nav aria-label="主要導覽">
        <button className="nav-link" aria-label="我的活動" onClick={()=>navigate('/events')}><History size={16}/><span>我的活動</span></button>
        <button className={`nav-link ${listOpen ? 'active' : ''}`} ref={listButton} aria-label="玩法一覽" aria-expanded={listOpen} aria-controls="mode-menu" onClick={() => setListOpen(!listOpen)}><List size={16} /><span>玩法一覽</span></button>
        <button className="nav-link" aria-label="如何開始" onClick={() => setHelpOpen(true)}><CircleHelp size={16} /><span>如何開始</span></button>
        <span className="nav-divider" />
        <span className="season-note"><Snowflake size={15} /> A season of giving</span>
      </nav>
    </header>

    {listOpen && <><button className="menu-backdrop" tabIndex={-1} aria-label="關閉玩法選單" onClick={() => setListOpen(false)} /><div className="mode-menu" id="mode-menu" aria-label="無障礙玩法選單">
      <div className="menu-heading"><span>找到你的交換方式</span><button className="icon-button" aria-label="關閉玩法選單" onClick={() => { setListOpen(false); listButton.current?.focus(); }}><X size={18} /></button></div>
      <p>也可以用鍵盤直接選擇，雪景球會轉向對應物件。</p>
      {gameModes.map((m, i) => { const Icon = modeIcons[i]; return <button className="mode-menu-item" key={m.id} onClick={event => exploreMode(m.id, event.detail === 0)}><Icon size={19} /><span>{m.title}<small>{m.object}</small></span></button>; })}
    </div></>}

    <main id="home" className="hero">
      <div className="ambient ambient-one" /><div className="ambient ambient-two" />
      <h1 className="page-title">交換禮物小村落</h1>
      <section className="globe-section" aria-label="旋轉雪景球，探索七種玩法">
        <div className="globe-top-note"><span className="sparkle-mark">✧</span> SHAKE UP THE WAY YOU GIVE <span className="sparkle-mark">✧</span></div>
        <div className="globe-stage">
          <div className="globe-shadow" />
          <SnowGlobeCanvas commandsRef={commands} onSelect={id => exploreMode(id)} onExplore={() => setInteracted(true)} onFallback={() => setListOpen(true)} />
          <div className={`first-hint ${interacted ? 'hint-used' : ''}`} aria-hidden="true"><MoveHorizontal size={21} /><span>輕輕拖曳，轉出驚喜</span></div>
        </div>
        <div className="room-actions" role="group" aria-label="房間操作">
          <button className="button room-demo" onClick={() => navigate(`/demo?mode=${preferredMode}`)}><Play size={18} />直接試玩</button>
          <button className="button room-return" onClick={() => navigate('/rooms')}><DoorOpen size={18} />回到房間</button>
          <button className="button room-join" onClick={() => navigate('/join')}><LogIn size={18} />加入房間</button>
          <button className="button room-create" onClick={() => navigate(`/create?mode=${preferredMode}`)}><Plus size={19} />創建房間</button>
        </div>
        <div className="discovery-count" aria-live="polite"><span className="discovery-dots" aria-hidden="true">{gameModes.map(m => <i key={m.id} className={explored.has(m.id) ? 'discovered' : ''} />)}</span>已探索 {explored.size} / 7 種玩法</div>
      </section>
    </main>

    <dialog className="help-dialog" ref={help} aria-labelledby="help-title" onClose={() => setHelpOpen(false)} onClick={e => { if (e.target === e.currentTarget) { const rect = e.currentTarget.getBoundingClientRect(); if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom) setHelpOpen(false); } }}>
      <button className="icon-button dialog-close" onClick={() => setHelpOpen(false)} aria-label="關閉操作說明"><X size={20} /></button>
      <div className="mode-emblem"><Snowflake size={30} strokeWidth={1.5} /></div><p className="eyebrow">A SMALL GUIDE TO BIG SURPRISES</p><h2 id="help-title">驚喜，從轉動開始。</h2>
      <div className="help-step"><MoveHorizontal /><div><h3>轉一轉，逛逛村落</h3><p>滑鼠或手指水平拖曳雪景球，探索藏在另一面的物件。聚焦雪景球後，也可用左右方向鍵旋轉。</p></div></div>
      <div className="help-step"><MousePointer2 /><div><h3>點一點，拉近看細節</h3><p>點選物件、名稱或「玩法一覽」，會轉到該玩法的正面並放大。拖曳、按 Esc 或「返回全景」即可繼續探索。</p></div></div>
      <div className="help-step"><Gift /><div><h3>邀請朋友，一起交換</h3><p>建立房間並分享邀請碼，或加入朋友的活動。訪客請保留目前瀏覽器，綁定 Email 後可跨裝置恢復進度。</p></div></div>
      <button className="button primary" onClick={() => { setHelpOpen(false); document.querySelector<HTMLCanvasElement>('canvas')?.focus({ preventScroll: true }); }}>準備好探索了</button>
    </dialog>
  </div>;
}
