import * as THREE from 'three';
import type { ForestRoom } from '../types/room.types';
import { makeLandscape } from './forestLandscape';

type View = { x:number; z:number; yaw:number; distance:number };
const clamp=THREE.MathUtils.clamp;
const fov=40;
const span=2*Math.tan(THREE.MathUtils.degToRad(fov/2));

export function mountForest(element:HTMLDivElement,rooms:ForestRoom[],enter:(index:number)=>void,unavailable:()=>void) {
  const canvas=element.querySelector('canvas')!;
  const labels=Array.from(element.querySelectorAll<HTMLButtonElement>('.forest-label'));
  const context=canvas.getContext('webgl2',{alpha:true,antialias:true});
  if(!context) { unavailable(); return; }
  const renderer=new THREE.WebGLRenderer({canvas,context,alpha:true,antialias:true});
  const portrait=element.clientWidth/element.clientHeight<.86;
  const {scene,roots,halfWidth,farZ,snow,dispose}=makeLandscape(rooms,portrait);
  let tilt=.36;
  const camera=new THREE.PerspectiveCamera(fov,1,.1,140);
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const ray=new THREE.Raycaster();
  const point=new THREE.Vector3();
  const labelPoints=roots.map((root,index)=>({pos:root.position.clone(),label:labels[index],depth:0,x:0,y:0,scale:1}));
  const current:View={x:0,z:0,yaw:0,distance:14};
  const goal={...current};
  const keys=new Set<string>();
  let width=0,height=0,homeDistance=14,frame=0,prev=0,transition:number|undefined;
  let entering=false,hover=-1;
  const pointer=new Map<number,{x:number;y:number}>();
  let startX=0,startY=0,moved=false;

  function positionCamera() {
    const {x,z,yaw,distance}=current;
    tilt=.36+clamp((distance-15)*.022,0,.43);
    const head=distance*Math.cos(tilt);
    camera.position.set(x+Math.sin(yaw)*head,2.15+Math.sin(tilt)*distance,z+Math.cos(yaw)*head);
    camera.lookAt(x,2.15,z);
    camera.updateMatrixWorld();
    if(scene.fog instanceof THREE.Fog){
      scene.fog.near=distance+2;
      scene.fog.far=distance+24;
    }
    camera.updateProjectionMatrix();
    for(const p of labelPoints) {
      point.copy(p.pos).applyMatrix4(camera.matrixWorldInverse);
      p.depth=-point.z;
      point.applyMatrix4(camera.projectionMatrix);
      p.x=width*(1+point.x)/2;
      p.y=height*(1-point.y)/2;
    }
    const placed:typeof labelPoints=[];
    const maxWidth=Math.min(width*.405,205);
    for(const p of labelPoints.sort((a,b)=>a.depth-b.depth)) {
      p.scale=clamp(distance/p.depth,.76,1);
      const edge=maxWidth*p.scale/2+5;
      const cx=clamp(p.x,edge,width-edge);
      const show=p.depth>camera.near && p.depth<distance+16 &&
        p.x>0 && p.x<width && p.y>55 && p.y<height-(width<650?153:73) &&
        !placed.some(q=>Math.abs(q.x-cx)<maxWidth*(p.scale+q.scale)/2+3 && Math.abs(q.y-p.y)<78*Math.max(p.scale,q.scale) ||
          Math.abs(q.x-cx)<1.5*height/(q.depth*span) && q.y>p.y && q.y-p.y<5*height/(q.depth*span));
      p.label.hidden=!show;
      if(!show) continue;
      p.x=cx;
      placed.push(p);
      p.label.style.transform='translate3d('+cx+'px,'+(p.y+7)+'px,0) translateX(-50%) scale('+p.scale+')';
    }
  }
  function pan(dx:number,dy:number){
    const c=Math.cos(goal.yaw),s=Math.sin(goal.yaw);
    goal.x=clamp(goal.x+dx*c+dy*s,-halfWidth-1,halfWidth+1);
    goal.z=clamp(goal.z-dx*s+dy*c,farZ-4,5);
    wake();
  }
  function tick(now:number) {
    frame=0;
    const idle=!keys.size && !pointer.size && current.distance===goal.distance &&
      current.x===goal.x && current.z===goal.z && current.yaw===goal.yaw;
    if(!reduced.matches && idle && now-prev<32){wake();return;}
    const dt=prev ? Math.min((now-prev)/1000,.05) : 1/60;
    prev=now;
    if(keys.size && !entering){
      const pressed=(a:string,b:string)=>Number(keys.has(a)||keys.has(b));
      const speed=dt*current.distance*.54;
      pan((pressed('d','arrowright')-pressed('a','arrowleft'))*speed,(pressed('s','arrowdown')-pressed('w','arrowup'))*speed);
      goal.yaw+=(pressed('e','e')-pressed('q','q'))*dt*1.5;
    }
    const factor=reduced.matches?1:-Math.expm1(-dt*(pointer.size?32:entering?5.5:11));
    let moving=false;
    for(const k of ['x','z','yaw','distance'] as const) {
      const delta=goal[k]-current[k];
      current[k]=Math.abs(delta)<.0003?goal[k]:current[k]+delta*factor;
      if(current[k]!==goal[k])moving=true;
    }
    if(!idle)positionCamera();
    if(!reduced.matches)snow(dt,current.x,current.z);
    renderer.render(scene,camera);
    if(moving || keys.size || !reduced.matches)wake();
  }
  function wake(){ if(!frame && !document.hidden)frame=requestAnimationFrame(tick); }
  function reset() {
    if(entering)return;
    Object.assign(goal,{x:0,z:0,yaw:0,distance:homeDistance});
    wake();
  }
  function resize(){
    width=element.clientWidth;height=element.clientHeight;
    if(!width||!height)return;
    const atHome=goal.distance===homeDistance;
    camera.aspect=width/height;
    const visibleWidth=rooms.length===1?6.45:rooms.length===2||portrait?13.6:20.7;
    homeDistance=clamp(visibleWidth/(camera.aspect*span),13.9,44);
    if(atHome)current.distance=goal.distance=homeDistance;
    renderer.setPixelRatio(Math.min(1.65,window.devicePixelRatio));
    renderer.setSize(width,height,false);
    positionCamera();
    wake();
  }
  function zoom(scale:number){
    if(entering)return;
    goal.distance=clamp(goal.distance*scale,8.5,Math.max(29,homeDistance*1.3));
    wake();
  }
  function rotate(direction:number){
    if(entering)return;
    goal.yaw+=direction*Math.PI/6;
    wake();
  }
  function locate(index:number){
    const anchor=roots[index].position;
    goal.x=anchor.x;
    goal.z=anchor.z;
    goal.distance=Math.max(13.2,6.35/(camera.aspect*span));
    wake();
  }
  function visit(index:number){
    if(entering)return;
    if(reduced.matches){enter(index);return;}
    entering=true;
    keys.clear();
    locate(index);
    goal.distance=7;
    element.classList.add('forest-entering');
    transition=window.setTimeout(()=>enter(index),640);
  }
  function hit(x:number,y:number) {
    const rect=canvas.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2((x-rect.left)/width*2-1,1-(y-rect.top)/height*2),camera);
    ray.near=camera.near;
    const first=ray.intersectObjects(roots,true).find(i=>!(i.object instanceof THREE.Sprite));
    if(!first || first.distance>current.distance+17)return -1;
    let root=first.object;
    while(root.parent && root.parent!==scene)root=root.parent;
    return root.userData.roomIndex as number;
  }
  function down(e:PointerEvent){
    if(entering || e.button!==0)return;
    canvas.setPointerCapture(e.pointerId);
    pointer.set(e.pointerId,{x:e.clientX,y:e.clientY});
    moved=pointer.size>1;
    startX=e.clientX;
    startY=e.clientY;
    canvas.style.cursor='grabbing';
  }
  function move(e:PointerEvent){
    if(entering)return;
    const p=pointer.get(e.pointerId);
    if(!p){
      if(e.pointerType!=='mouse' || pointer.size)return;
      const index=hit(e.clientX,e.clientY);
      if(index!==hover){
        labels[hover]?.classList.remove('is-lit');
        labels[index]?.classList.add('is-lit');
        hover=index;
      }
      canvas.style.cursor=index<0?'grab':'pointer';
      return;
    }
    if(Math.hypot(e.clientX-startX,e.clientY-startY)>5)moved=true;
    if(!moved)return;
    const other=Array.from(pointer.values()).find(v=>v!==p);
    if(other) {
      const before=Math.hypot(p.x-other.x,p.y-other.y);
      const after=Math.hypot(e.clientX-other.x,e.clientY-other.y);
      if(before>8 && after>8)zoom(before/after);
    }else{
      const unit=goal.distance*span/height;
      pan((p.x-e.clientX)*unit,(p.y-e.clientY)*unit/Math.sin(tilt));
    }
    p.x=e.clientX;
    p.y=e.clientY;
  }
  function up(e:PointerEvent){
    if(!pointer.delete(e.pointerId))return;
    canvas.style.cursor='grab';
    if(e.type!=='pointerup'||moved||pointer.size||entering)return;
    const index=hit(e.clientX,e.clientY);
    if(index>=0)visit(index);
  }
  function wheel(e:WheelEvent){
    e.preventDefault();
    zoom(Math.exp(clamp(e.deltaY,-130,130)*.0018));
  }
  function keydown(e:KeyboardEvent){
    if(entering||e.ctrlKey||e.metaKey||e.altKey)return;
    const key=e.key.toLowerCase();
    if(!['w','a','s','d','q','e','arrowup','arrowdown','arrowleft','arrowright'].includes(key))return;
    e.preventDefault();
    keys.add(key);
    wake();
  }
  function keyup(e:KeyboardEvent){ keys.delete(e.key.toLowerCase()); }
  function blur(){ keys.clear();pointer.clear(); }
  function visibility(){
    blur();
    if(document.hidden){ cancelAnimationFrame(frame);frame=0; }
    else wake();
  }

  const observer=new ResizeObserver(resize);
  observer.observe(element);
  resize();
  const events=new AbortController();
  const options={signal:events.signal};
  canvas.addEventListener('pointerdown',down,options);
  canvas.addEventListener('pointermove',move,options);
  canvas.addEventListener('pointerup',up,options);
  canvas.addEventListener('pointercancel',up,options);
  canvas.addEventListener('lostpointercapture',up,options);
  canvas.addEventListener('wheel',wheel,{...options,passive:false});
  canvas.addEventListener('keydown',keydown,options);
  canvas.addEventListener('keyup',keyup,options);
  canvas.addEventListener('blur',blur,options);
  canvas.addEventListener('webglcontextlost',unavailable,options);
  window.addEventListener('blur',blur,options);
  document.addEventListener('visibilitychange',visibility,options);
  reduced.addEventListener('change',wake,options);
  return { visit,locate,reset,rotate,zoom, destroy(){
    observer.disconnect();
    events.abort();
    cancelAnimationFrame(frame);
    clearTimeout(transition);
    element.classList.remove('forest-entering');
    labels[hover]?.classList.remove('is-lit');
    dispose();
    // A layout change reuses this canvas and its WebGL texture upload settings.
    renderer.resetState();
    renderer.dispose();
  }};
}
