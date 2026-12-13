import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { ForestRoom } from '../types/room.types';
import { cottage, createLobbyTree, gift, lantern } from './models';

function randomSequence() {
  let seed = 1225;
  return () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
}

// One shared set of geometry per material, including the little lights and snow caps.
function template(source: THREE.Group) {
  const result = new THREE.Group();
  const byMaterial = new Map<THREE.Material,THREE.BufferGeometry[]>();
  source.updateMatrixWorld();
  source.traverse(node=>{
    if (!(node instanceof THREE.Mesh)) return;
    const parts=byMaterial.get(node.material) ?? [];
    const geometry=node.geometry.index ? node.geometry.toNonIndexed() : node.geometry.clone();
    parts.push(geometry.applyMatrix4(node.matrixWorld));
    byMaterial.set(node.material,parts);
  });
  for(const [material,parts] of byMaterial) {
    const merged=mergeGeometries(parts);
    result.add(new THREE.Mesh(merged, material));
    parts.forEach(g=>g.dispose());
  }
  return result;
}

function radialMap() {
  const canvas = document.createElement('canvas');
  canvas.width=canvas.height=96;
  const ctx=canvas.getContext('2d')!;
  const grad=ctx.createRadialGradient(48,48,0,48,48,48);
  grad.addColorStop(0,'white');
  grad.addColorStop(.46,'#ffffff85');
  grad.addColorStop(1,'#ffffff00');
  ctx.fillStyle=grad;
  ctx.fillRect(0,0,96,96);
  return new THREE.CanvasTexture(canvas);
}

export function makeLandscape(rooms:ForestRoom[],portrait:boolean) {
  const scene=new THREE.Scene(), random=randomSequence();
  scene.background=new THREE.Color('#b5cedc');
  scene.fog=new THREE.Fog('#b5cedc',18,48);
  const sun=new THREE.DirectionalLight(0xffe6be,2.05);
  sun.position.set(-6,9,6);
  const rim=new THREE.DirectionalLight(0xecfaff,1.1);
  rim.position.set(3,4,-7);
  scene.add(sun,rim,new THREE.HemisphereLight(0xfffaff,0xb4cbe1,1.75));
  // Keep the clearing wide on desktops. A winding path runs between pairs
  // of trees on phones so each room has enough room for its sign.
  const columns=portrait ? Math.min(rooms.length,2) : Math.min(rooms.length,Math.max(3,Math.ceil(Math.sqrt(rooms.length))));
  const rows=portrait ? Math.floor(rooms.length/3)*2+Number(rooms.length%3!==0) : Math.ceil(rooms.length/columns);
  const halfWidth=Math.max(5,(columns-1)*3.5+2), farZ=-(rows-1)*9;
  const ground=new THREE.Mesh(new THREE.PlaneGeometry(300+halfWidth*2,300-farZ),new THREE.MeshStandardMaterial({color:'#d5e5f1'}));
  ground.position.z=farZ/2;
  ground.rotation.x=-Math.PI/2;
  scene.add(ground);

  const disc=radialMap();
  const shade=new THREE.MeshBasicMaterial({map:disc,color:0x315377,transparent:true,opacity:.43,depthWrite:false});
  const circle=new THREE.PlaneGeometry(1,1);
  const shadows: THREE.Matrix4[]=[];
  const dummy=new THREE.Object3D();
  function shadow(x:number,z:number,size:number) {
    dummy.position.set(x+.17,.016,z);
    dummy.rotation.set(-Math.PI/2,0,.08);
    dummy.scale.set(size,size*.68,1);
    dummy.updateMatrix();
    shadows.push(dummy.matrix.clone());
  }
  const glow=new THREE.SpriteMaterial({map:disc,color:0xffcd68,opacity:.48,blending:THREE.AdditiveBlending,transparent:true,depthWrite:false});
  function halo(parent:THREE.Object3D,x:number,y:number,z:number,size:number) {
    const light=new THREE.Sprite(glow);
    light.scale.setScalar(size);
    light.position.set(x,y,z);
    parent.add(light);
  }

  const fir=createLobbyTree();
  gift(fir,[-1,.04,1.13],.58,'#b32d3b','#f3d497').rotation.y=-.4;
  gift(fir,[-.42,.05,1.53],.39,'#edc882','#9f3037').rotation.y=.2;
  gift(fir,[1.1,.03,1.18],.45,'#467b6b','#fae6b2').rotation.y=-.25;
  const model=template(fir);
  const bauble=new THREE.SphereGeometry(.133,12,8);
  const enamel=new THREE.MeshStandardMaterial({roughness:.28,metalness:.18});
  const colors=['#f0bd56','#ba303b','#faedbc','#e78057','#ffdf80'].map(c=>new THREE.Color(c));
  const roots=rooms.map((room,index)=>{
    const row=portrait ? Math.floor(index/3)*2+Number(index%3===2) : Math.floor(index/columns);
    const col=portrait ? index%3 : index%columns;
    const inRow=portrait ? Math.min(2,rooms.length-3*Math.floor(index/3)) : Math.min(columns,rooms.length-row*columns);
    const x=portrait && col===2 ? 0 : (col-(inRow-1)/2)*7;
    const z=-row*9+(col%2===1 && inRow>2 ? 1.6 : 0);
    const tree=model.clone();
    tree.position.set(x,0,z);
    tree.rotation.y=(index%3-1)*.23;
    tree.userData.roomIndex=index;
    const ornaments=new THREE.InstancedMesh(bauble,enamel,room.ornaments.length);
    room.ornaments.forEach((name,i)=>{
      const angle=i*2.4, y=1.22+(i*1.33)%3.05, radius=2.36-y*.42;
      ornaments.setMatrixAt(i,new THREE.Matrix4().makeTranslation(Math.sin(angle)*radius,y,Math.cos(angle)*radius));
      ornaments.setColorAt(i,colors[name===room.nickname?0:1+i%4]);
    });
    tree.add(ornaments);
    halo(tree,0,5.26,.12,1.65);
    scene.add(tree);
    shadow(x,z,6.4);
    return tree;
  });

  // Surround the clearings with snow-capped firs. Only room trees have stars.
  const pines: {x:number;z:number;size:number}[]=[];
  for(let i=0;i<3;i++){
    for(let x=-halfWidth-17;x<=halfWidth+17;x+=1.6+random()*1.4){
      const byCottage=i===0 && Math.abs(Math.abs(x)-3.85)<2.55;
      pines.push({x,z:farZ-10-i*5+random()*2-(byCottage?2.8:0),size:2.2+random()*4+i*.9});
      pines.push({x,z:16+i*5+random()*2,size:2.7+random()*4});
    }
    for(const sign of [-1,1]) for(let z=farZ-9;z<=10;z+=2+random()*2){
      pines.push({x:sign*(halfWidth+5+i*4+random()*3),z,size:2.6+random()*4.3});
    }
  }
  const cone=new THREE.ConeGeometry(1,1,10);
  const snowCap=new THREE.MeshStandardMaterial({color:'#e1ebf3',flatShading:true});
  const pineGreen=new THREE.MeshStandardMaterial({color:'#245147',flatShading:true});
  const backdrop=new THREE.Group();
  const tiers=pines.length*3;
  for(const snowy of [false,true]){
    const inst=new THREE.InstancedMesh(cone,snowy?snowCap:pineGreen,tiers);
    pines.forEach(({x,z,size},n)=>{
      for(let level=0;level<3;level++){
        const r=size*(.28-level*.055)*(snowy ? .8 : 1);
        dummy.rotation.set(0,n,0);
        dummy.position.set(x,(.24+level*.256+(snowy ? .098 : 0))*size,z);
        dummy.scale.set(r,(snowy ? .38 : .51)*size,r);
        dummy.updateMatrix();
        inst.setMatrixAt(3*n+level,dummy.matrix);
      }
      if(!snowy)shadow(x,z,size*.86);
    });
    backdrop.add(inst);
  }
  scene.add(backdrop);

  const village=new THREE.Group();
  cottage(village,0,0,0);
  const house=template(village);
  for(const side of [-1,1]) {
    for(let row=0;row<Math.max(2,rows);row++) {
      const hut=house.clone();
      const x=side*(halfWidth+1.7+random()*2), z=2-row*8+random()*1.25;
      hut.position.set(x,0,z);
      hut.scale.setScalar(1.65);
      hut.rotation.y=-side*.74;
      scene.add(hut);
      shadow(x,z,4);
    }
    const hut=house.clone();
    hut.position.set(side*3.85,0,farZ-7.55);
    hut.scale.setScalar(1.22);
    hut.rotation.y=-side*.3;
    scene.add(hut);
    shadow(hut.position.x,hut.position.z,3.4);
  }
  const street=new THREE.Group();
  const footprints:THREE.Matrix4[]=[];
  for(let row=0;row<rows;row++) {
    const z=-row*9;
    for(const side of [-1,1]) {
      const x=side*(columns===1?3.32:halfWidth+.35);
      lantern(street,x,z+2.55);
      halo(scene,x,1.12,z+2.6,1.55);
      shadow(x,z+2.55,1.05);
    }
    for(let i=0;i<20;i++){
      dummy.position.set(Math.sin(i*.22+row)*.77+(i%2 ? .12 : -.12),.021,z+7.6-i*.46);
      dummy.rotation.set(-Math.PI/2,0,.27*Math.cos(i*.22+row));
      dummy.scale.set(.135,.24,1);
      dummy.updateMatrix();
      footprints.push(dummy.matrix.clone());
    }
  }
  scene.add(template(street));
  const steps=new THREE.InstancedMesh(circle,new THREE.MeshBasicMaterial({map:disc,color:0x829baa,opacity:.6,transparent:true,depthWrite:false}),footprints.length);
  footprints.forEach((m,i)=>steps.setMatrixAt(i,m));
  const shadeMesh=new THREE.InstancedMesh(circle,shade,shadows.length);
  shadows.forEach((m,i)=>shadeMesh.setMatrixAt(i,m));
  scene.add(steps,shadeMesh);

  const particles=new THREE.BufferGeometry();
  const positions=new Float32Array(750*3);
  for(let i=0;i<positions.length;i+=3){
    positions[i]=(random()-.5)*36;
    positions[i+1]=random()*16;
    positions[i+2]=(random()-.5)*36;
  }
  particles.setAttribute('position',new THREE.BufferAttribute(positions,3));
  const flurries=new THREE.Points(particles,new THREE.PointsMaterial({
    map:disc,color:0xffffff,size:.13,opacity:.92,transparent:true,depthWrite:false,
  }));
  scene.add(flurries);
  function snow(time:number,x:number,z:number) {
    flurries.position.set(x,0,z);
    for(let i=1;i<positions.length;i+=3) positions[i]=(positions[i]+16-time*(.43+(i%7)*.06))%16;
    particles.attributes.position.needsUpdate=true;
  }
  function dispose(){
    const geometries=new Set<THREE.BufferGeometry>(),materials=new Set<THREE.Material>();
    scene.traverse(node=>{
      if(node instanceof THREE.InstancedMesh)node.dispose();
      if(node instanceof THREE.Mesh || node instanceof THREE.Points || node instanceof THREE.Sprite){
        if(!(node instanceof THREE.Sprite))geometries.add(node.geometry);
        materials.add(node.material);
      }
    });
    geometries.forEach(g=>g.dispose());
    materials.forEach(m=>m.dispose());
    disc.dispose();
  }
  return {scene,roots,halfWidth,farZ,snow,dispose};
}
