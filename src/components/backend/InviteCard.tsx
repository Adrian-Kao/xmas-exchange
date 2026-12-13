import { useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Copy, Mail } from 'lucide-react';

export function InviteCard({code}:{code:string}) {
  const link=new URL('/join/'+code,location.origin).href;
  const [copied,setCopied]=useState(false),[manual,setManual]=useState(false);
  async function copy() {
    try { await navigator.clipboard.writeText(link);setCopied(true); }
    catch { setManual(true); }
  }
  return <aside className="invite-card"><Mail size={22}/><h2>聖誕邀請函</h2>
    <p>掃描加入房間，或把邀請碼交給朋友。</p>
    <QRCodeSVG className="invite-qr" value={link} size={128} marginSize={4} fgColor="#193e32" title="加入房間 QR Code"/>
    <small>房間邀請碼</small><strong className="be-code">{code}</strong>
    <button className="button" onClick={()=>void copy()}><Copy size={15}/>{copied?'邀請連結已複製':'複製邀請連結'}</button>
    {manual&&<label>邀請連結<input readOnly value={link} onFocus={e=>e.currentTarget.select()}/></label>}
  </aside>;
}
