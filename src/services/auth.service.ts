import { getIdentity, httpJson, setIdentity, type Identity } from '../lib/server';
import { BackendError, normalizeError, rpc } from './api';
let pendingGuest: Promise<Identity>|null = null;
export const authService = {
  session: () => getIdentity(),
  /** 沒有身分時用暱稱建立一個；已有身分就沿用。 */
  async ensureGuest(nickname:string) {
    const existing=getIdentity();if(existing){await rpc('ensure_profile',{p_display_name:nickname});return existing;}
    if(!pendingGuest)pendingGuest=(async()=>{
      try{const created=await httpJson<Identity>('/api/session',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({nickname})});setIdentity(created);return created;}
      catch(e){throw normalizeError(e);}
    })();
    try{return await pendingGuest;}finally{pendingGuest=null;}
  },
  /** 用身分碼在另一個瀏覽器或裝置恢復同一個身分。 */
  async restore(code:string) {
    const token=code.trim();if(token.length<20)throw new BackendError('AUTH_EXPIRED');
    // Never replace the saved identity until its replacement was verified.
    try {
      const me=await httpJson<{player_id:string;display_name:string}>('/api/me',{headers:{Authorization:'Bearer '+token}});
      const restored={player_id:me.player_id,token,display_name:me.display_name};
      setIdentity(restored);return restored;
    } catch(e){throw normalizeError(e);}
  },
  signOut(){setIdentity(null);},
};
