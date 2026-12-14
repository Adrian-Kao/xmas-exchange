import { httpBlob,httpJson } from '../lib/server';
import type { MediaCommit } from '../types/game.types';
import { BackendError,normalizeError } from './api';
type Purpose='drawing'|'wishlist-image'|'gift-image';
export const mediaService={
  /** 上傳圖片；伺服器驗證、去除中繼資料後才寫入活動。 */
  async upload(room:string,purpose:Purpose,resource:string,revision:number|null,file:Blob):Promise<MediaCommit>{
    const query=new URLSearchParams({room,purpose,resource,...(revision!==null?{revision:String(revision)}:{})});
    try{const result=await httpJson<{data:MediaCommit}>(`/api/media?${query}`,{method:'POST',headers:{'Content-Type':file.type},body:file});return result.data;}
    catch(e){throw normalizeError(e);}
  },
  async download(room:string,asset:string){
    try{return await httpBlob(`/api/media/${encodeURIComponent(room)}/${encodeURIComponent(asset)}`);}catch(e){throw normalizeError(e);}
  },
  async uploadPhoto(room:string,purpose:'wishlist-image'|'gift-image',resource:string,revision:number|null,file:File){
    if(!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>20*1024*1024)throw new BackendError('MEDIA_INVALID');
    let bitmap:ImageBitmap;try{bitmap=await createImageBitmap(file);}catch{throw new BackendError('MEDIA_INVALID');}
    const scale=Math.min(1,2048/Math.max(bitmap.width,bitmap.height)),canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));canvas.getContext('2d')!.drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close();
    const encode=(mime:string,quality:number)=>new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(new BackendError('MEDIA_INVALID')),mime,quality));
    let blob=await encode(file.type,.88);
    // Keep the same pixel dimensions, including transparency, below the function request limit.
    for(const quality of [.9,.8,.7]) {
      if(blob.size <= 4*1024*1024)break;
      blob=await encode('image/webp',quality);
    }
    if(blob.size > 4*1024*1024)throw new BackendError('MEDIA_INVALID');
    return this.upload(room,purpose,resource,revision,blob);
  },
};
