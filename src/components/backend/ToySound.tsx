import { useEffect, useRef, useState } from 'react';
import { Volume2, VolumeX } from 'lucide-react';

export function useToySound() {
  const [enabled, setEnabled] = useState(() => {
    try { return localStorage.getItem('gift:toy-sound') === 'on'; } catch { return false; }
  });
  const audio = useRef<AudioContext | null>(null);
  useEffect(()=>()=>{const ctx=audio.current;audio.current=null;if(ctx)void ctx.close().catch(()=>{});},[]);
  function chime(frequency = 660, force = false) {
    if ((!enabled && !force) || !window.AudioContext) return;
    try {
      const ctx = audio.current ??= new AudioContext();
      void ctx.resume().catch(() => {});
      const tone = ctx.createOscillator(), gain = ctx.createGain(), now = ctx.currentTime;
      tone.type = 'sine';
      tone.frequency.setValueAtTime(frequency, now);
      gain.gain.setValueAtTime(.045, now);
      gain.gain.exponentialRampToValueAtTime(.001, now + .22);
      tone.connect(gain).connect(ctx.destination);
      tone.start(now); tone.stop(now + .23);
      tone.onended = () => { tone.disconnect(); gain.disconnect(); };
    } catch { /* Audio is optional on browsers with restricted playback. */ }
  }
  const toggle = <button type="button" className="toy-sound" aria-label="音效" aria-pressed={enabled} onClick={() => {
    setEnabled(!enabled);
    try { localStorage.setItem('gift:toy-sound', enabled ? 'off' : 'on'); } catch { /* Keep this tab's preference. */ }
    if (!enabled) chime(784, true);
  }}>{enabled ? <Volume2 size={17}/> : <VolumeX size={17}/>}</button>;
  return { chime, toggle };
}
