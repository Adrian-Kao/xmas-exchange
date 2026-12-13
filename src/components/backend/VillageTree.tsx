import { useEffect, useRef } from 'react';
import { MoveHorizontal } from 'lucide-react';
import * as THREE from 'three';
import { createLobbyTree } from '../../scene/models';
import { RotationController } from '../../scene/interaction/RotationController';
import { rotationProfiles } from '../../scene/interaction/rotationConfig';
import type { Member } from '../../types/room.types';

type TreeMember = Pick<Member,'id'|'nickname'|'role'>;
const circle = 2 * Math.PI;

// Keep a pair facing the room on each tier. Larger groups wrap around the back.
function placement(index: number, count: number) {
  const tiers = Math.min(4, Math.ceil(count / 2));
  const tier = Math.floor(index / 2) % tiers;
  const ringSize = Math.floor(count / (2 * tiers)) * 2 + Math.min(2, Math.max(0, count % (2 * tiers) - tier * 2));
  const slot = Math.floor(index / (2 * tiers)) * 2 + index % 2;
  const angle = ringSize <= 2 ? (slot ? 1 : -1) * 1.03 : (slot - .5) * circle / ringSize;
  const y = tiers === 1 ? 3.05 : tiers === 2 ? 3.97 - tier * 1.86 : 4.3 - tier * 3.1 / (tiers - 1);
  const r = 2.34 - y * .39;
  return { tier, angle, ringSize, position: new THREE.Vector3(Math.sin(angle) * r, y, Math.cos(angle) * r) };
}

function mountTree(view: HTMLDivElement) {
  const rotation = new RotationController(rotationProfiles.responsive);
  const canvas = view.querySelector('canvas')!;
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-4, 4, 3.3, -3.3, .1, 40);
  camera.position.set(0, 4.7, 16);
  camera.lookAt(0, 2.7, 0);
  camera.updateMatrixWorld();
  const root = createLobbyTree();
  const light = new THREE.DirectionalLight(0xfff1dc, 2.15);
  light.position.set(-4, 7, 6);
  scene.add(root, light, new THREE.HemisphereLight(0xfff9ec, 0xffecc4, 2.1));
  const globe = new THREE.SphereGeometry(.13, 16, 12);
  const gold = new THREE.MeshStandardMaterial({color:0xffda86, emissive:0x9c5617, metalness:.25, roughness:.34});
  const pendants = new THREE.Group();
  root.add(pendants);
  const tags: (ReturnType<typeof placement> & { label:HTMLElement; line:SVGPathElement; depth:number; x:number; priority:number })[] = [];
  function updateRoster() {
    const labels = view.querySelectorAll<HTMLElement>('.ornament');
    const lines = view.querySelectorAll<SVGPathElement>('.tree-cords path');
    pendants.clear();
    tags.length = 0;
    labels.forEach((label,index) => {
      const anchor = placement(index,labels.length);
      const ornament = new THREE.Mesh(globe,gold);
      ornament.position.copy(anchor.position);
      ornament.scale.setScalar(Math.min(1, 8 / anchor.ringSize));
      pendants.add(ornament);
      tags.push({ ...anchor, label, line:lines[index], depth:0, x:0, priority:0 });
    });
    render();
  }
  const context = canvas.getContext('webgl2', {alpha:true, antialias:true});
  const renderer = context ? new THREE.WebGLRenderer({canvas, context, antialias:true, alpha:true}) : null;
  if (!renderer) view.dataset.fallback = 'true';
  renderer?.setPixelRatio(Math.min(window.devicePixelRatio, 1.8));
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const point = new THREE.Vector3();
  let width=0, height=0, frame=0, last=0;

  function render() {
    root.rotation.y = rotation.yaw;
    root.updateMatrixWorld();
    renderer?.render(scene, camera);
    // Project the cords from the 3D bulbs. A wider radius keeps the cards clear
    // of the branches while preserving a continuous path across the front.
    for (const tag of tags) {
      tag.depth = Math.cos(tag.angle + rotation.yaw);
      const side = Math.sin(tag.angle + rotation.yaw);
      tag.x = .33 * side;
      // In a crowded ring, prefer the two branches facing diagonally outwards.
      tag.priority = tag.ringSize > 4 ? .6 * tag.depth + .8 * Math.abs(side) : tag.depth;
    }
    const visible: typeof tags = [];
    for (const tag of tags.sort((a,b)=>b.priority-a.priority)) {
      const hidden = tag.depth <= -.08 || visible.some(other=>other.tier===tag.tier &&
        (Math.sign(tag.x)===Math.sign(other.x) || Math.abs(tag.x-other.x)<.318));
      tag.label.style.visibility = tag.line.style.visibility = hidden ? 'hidden' : 'visible';
      if (hidden) continue;
      visible.push(tag);
      point.copy(tag.position).applyMatrix4(root.matrixWorld).project(camera);
      const start = width * (1 + point.x) / 2;
      const x = width * (.5 + tag.x);
      const y = height * (1 - point.y) / 2;
      const opacity = String(Math.min(1, (tag.depth + .08) * 4));
      tag.label.style.opacity = tag.line.style.opacity = opacity;
      tag.line.setAttribute('d','M'+start+' '+y+' C'+start+' '+(y-12)+' '+x+' '+(y-24)+' '+x+' '+(y+10));
      tag.label.style.transform = 'translate3d('+x+'px,'+(y+5)+'px,0) translateX(-50%) perspective(430px) rotateY('
        + (tag.x*52) + 'deg) scale(' + (.88 + .12 * tag.depth) + ')';
    }
  }
  function tick(now: number) {
    frame = 0;
    rotation.update(last ? (now-last)/1000 : 1/60, reduced.matches);
    last = now;
    render();
    if (rotation.yaw !== rotation.targetYaw) wake();
  }
  function wake() { if (!frame) frame = requestAnimationFrame(tick); }
  function resize() {
    width=view.clientWidth;
    height=view.clientHeight;
    if (!width || !height) return;
    const half = Math.max(3.22, 2.4 * height / width);
    camera.top=half;
    camera.bottom=-half;
    camera.right=half*width/height;
    camera.left=-camera.right;
    camera.updateProjectionMatrix();
    renderer?.setSize(width,height,false);
    render();
  }
  const observer=new ResizeObserver(resize);
  observer.observe(view);
  resize();
  let pointer: number | undefined, previousX=0, time=0;
  function grab(e:PointerEvent) {
    if (!e.isPrimary || e.button !== 0) return;
    pointer=e.pointerId;
    view.setPointerCapture(pointer);
    previousX=e.clientX;
    time=e.timeStamp;
    rotation.grab();
  }
  function drag(e:PointerEvent) {
    if (pointer!==e.pointerId) return;
    rotation.drag(e.clientX-previousX,(e.timeStamp-time)/1000,e.timeStamp,reduced.matches);
    previousX=e.clientX;
    time=e.timeStamp;
    wake();
  }
  function release(e:PointerEvent) {
    if (pointer!==e.pointerId) return;
    pointer=undefined;
    rotation.release(e.timeStamp,rotation.dragging,reduced.matches || e.type!=='pointerup');
    wake();
  }
  function arrow(e:KeyboardEvent) {
    if (!['ArrowLeft','ArrowRight'].includes(e.key)) return;
    e.preventDefault();
    rotation.targetYaw += (e.key==='ArrowLeft'?-1:1)*circle/16;
    wake();
  }
  view.addEventListener('pointerdown',grab);
  view.addEventListener('pointermove',drag);
  view.addEventListener('pointerup',release);
  view.addEventListener('lostpointercapture',release);
  view.addEventListener('keydown',arrow);
  canvas.addEventListener('webglcontextrestored',wake);
  function dispose() {
    observer.disconnect();
    cancelAnimationFrame(frame);
    rotation.cancel();
    view.removeEventListener('pointerdown',grab);
    view.removeEventListener('pointermove',drag);
    view.removeEventListener('pointerup',release);
    view.removeEventListener('lostpointercapture',release);
    view.removeEventListener('keydown',arrow);
    canvas.removeEventListener('webglcontextrestored',wake);
    pendants.clear();
    gold.dispose();
    globe.dispose();
    root.traverse(node=>{
      if (node instanceof THREE.Mesh) {
        node.geometry.dispose();
        node.material.dispose();
      }
    });
    renderer?.dispose();
  }
  return {updateRoster,dispose};
}

export function VillageTree({members,me}:{members:TreeMember[];me?:string}) {
  const view=useRef<HTMLDivElement>(null);
  const tree=useRef<ReturnType<typeof mountTree> | null>(null);
  const roster = members.map(m=>m.id).join(',');
  useEffect(()=>{
    const scene=mountTree(view.current!);
    tree.current=scene;
    return ()=>{ scene.dispose(); tree.current=null; };
  },[]);
  useEffect(()=>tree.current?.updateRoster(),[roster]);
  return <section className="lobby-tree" aria-label="大廳聖誕樹">
    <div ref={view} className="tree-scene night toy-scenery" tabIndex={0} role="group" aria-label="拖曳或按左右鍵旋轉聖誕樹">
      <canvas aria-hidden="true"/>
      <svg className="tree-cords" aria-hidden="true">{members.map(m=><path key={m.id}/>)}</svg>
      <ul className="tree-members">{members.map(m=><li key={m.id} className="ornament">
        <span className="ornament-dot"/><span className="ornament-copy"><strong title={m.nickname}>{m.nickname}</strong>
          <small>{m.role==='host'?'房主':'已加入'}{m.id===me && m.nickname!=='你'?' · 你':''}</small></span>
      </li>)}</ul>
    </div>
    <div className="tree-foot"><span><i/> {members.length} 位夥伴</span><span><MoveHorizontal size={16}/> 左右拖曳旋轉</span></div>
  </section>;
}
