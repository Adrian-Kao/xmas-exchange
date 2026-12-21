import {test,expect} from '@playwright/test';
import type {Browser,Page} from '@playwright/test';
import {join as pathJoin} from 'node:path';
const artifacts=process.env.TEST_ARTIFACT_DIR||'artifacts/backend';

test('workshop preview, deep links and back navigation keep room settings',{tag:'@demo'},async({page})=>{
  await page.goto('/create?mode=keyword');
  await expect(page.getByRole('radio',{name:'關鍵字猜謎'})).toBeChecked();
  await expect(page.locator('.toy-demo-button')).toHaveCount(0);
  await page.locator('label.workshop-option').filter({hasText:'天堂地獄'}).click();
  await page.screenshot({path:pathJoin(artifacts,'create-desktop.png'),fullPage:true});
  await page.getByRole('button',{name:'下一步：設定房間'}).click();
  await page.getByLabel('聖誕樹名稱').fill('冬日聚會');
  await page.getByRole('button',{name:'更換玩法'}).click();
  await page.locator('label.workshop-option').filter({hasText:'你畫我猜'}).click();
  await page.getByRole('button',{name:'下一步：設定房間'}).click();
  await expect(page.getByLabel('聖誕樹名稱')).toHaveValue('冬日聚會');
  await expect(page.locator('input[name=exchangeAt]')).toHaveAttribute('required','');
});
async function person(browser:Browser,mobile=false){const context=await browser.newContext({viewport:mobile?{width:390,height:844}:{width:1280,height:900},hasTouch:mobile,isMobile:mobile});const page=await context.newPage();page.on('dialog',dialog=>void dialog.accept());return{context,page};}
async function create(page:Page,mode:string,preferences=false,maxItems=1){await page.goto('/create');await page.locator('label.workshop-option').filter({has:page.locator('input[value="'+mode+'"]')}).click();await page.getByRole('button',{name:'下一步：設定房間'}).click();await page.getByLabel('你的暱稱').fill('房主小松');await page.getByLabel('聖誕樹名稱').fill(`瀏覽器驗收 ${mode}`);if(preferences)await page.getByLabel('配對前先收集偏好').check();if(mode==='anonymous-wishlist')await page.getByLabel('每人商品數量上限').selectOption(String(maxItems));await page.getByRole('checkbox',{name:/我了解/}).check();await page.getByRole('button',{name:'建立房間',exact:true}).click();await expect(page.locator('.be-code')).toBeVisible();return (await page.locator('.be-code').textContent())!;}
async function join(page:Page,code:string,name:string){await page.goto(`/join/${code}`);await page.getByLabel('你的暱稱').fill(name);await page.getByRole('button',{name:'加入房間',exact:true}).click();await expect(page.locator('.tree-members')).toContainText(name);}
async function draw(page:Page,touch=false,offset=0){const canvas=page.locator('canvas.be-canvas');await canvas.scrollIntoViewIfNeeded();const box=(await canvas.boundingBox())!;const x=box.x+box.width*.2,y=box.y+box.height*(.25+offset),endX=box.x+box.width*.65,endY=box.y+box.height*(.65+offset);
 if(touch){const cdp=await page.context().newCDPSession(page);await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});for(let i=1;i<=8;i++)await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x+(endX-x)*i/8,y:y+(endY-y)*i/8}]});await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await cdp.detach();}
 else{await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(endX,endY,{steps:10});await page.mouse.up();}}


const button=(page:Page,name:string)=>page.getByRole('button',{name,exact:true});
async function closeLetter(page:Page){
  await button(page,'收起信件').click();
  await expect(page.locator('.letter-view')).toHaveCount(0);
}
async function fullScreen(page:Page) {
  const dialog=page.getByRole('dialog',{name:'聖誕任務信'});
  await expect(dialog).toBeVisible();
  const viewport=page.viewportSize()!;
  expect(await dialog.boundingBox()).toEqual({x:0,y:0,...viewport});
  expect(await dialog.evaluate(el=>getComputedStyle(el).backgroundImage)).toContain('rgb(164, 21, 35)');
  expect(await page.locator('.letter-scroll').evaluate(el=>el.scrollWidth===el.clientWidth)).toBeTruthy();
}
const openLetter=async(page:Page)=>{
  await fullScreen(page);
  await button(page,'拆開我的任務信').click();
  await expect(page.locator('.mission-paper')).toBeVisible();
  await fullScreen(page);
  await expect(page.locator('.mission-paper input,.mission-paper button,.mission-paper textarea')).toHaveCount(0);
};
async function fits(page:Page) {
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
}
async function recordLetterExits(page:Page) {
  return page.evaluateHandle(()=>{
    const exits:{kind?:string;locked:boolean;animations:string[];paper:boolean}[]=[];
    document.addEventListener('animationstart',event=>{
      const dialog=event.target;
      if(event.animationName!=='mail-away'||!(dialog instanceof HTMLDialogElement))return;
      exits.push({
        kind:dialog.dataset.exit,
        locked:dialog.open && !!dialog.querySelector('.letter-scroll[inert]') && !!dialog.querySelector('.letter-dismiss:disabled'),
        animations:dialog.getAnimations({subtree:true}).flatMap(a=>a instanceof CSSAnimation?[a.animationName]:[]),
        paper:!!dialog.querySelector('.mission-paper'),
      });
    });
    return exits;
  });
}

test('letter exits handle Escape, interrupted opening, touch, rereading and reduced motion',{tag:'@demo'},async({browser})=>{
  const {page,context}=await person(browser,true);
  try {
    await page.setViewportSize({width:320,height:590});
    await page.goto('/demo?mode=anonymous-wishlist');
    await fullScreen(page);
    const log=await recordLetterExits(page);
    const view=page.locator('.letter-view');
    await page.keyboard.press('Escape');
    await expect(view).toHaveCount(0);
    await expect(button(page,'查看任務信')).toBeFocused();
    await button(page,'查看任務信').tap();
    await button(page,'拆開我的任務信').tap();
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect(view).toHaveCount(0);
    await expect(button(page,'開始開箱')).toBeDisabled();
    await button(page,'查看任務信').tap();
    await openLetter(page);
    const scroll=page.locator('.letter-scroll');
    await scroll.evaluate(el=>el.scrollTop=el.scrollHeight);
    expect(await scroll.evaluate(el=>el.scrollTop)).toBeGreaterThan(0);
    await button(page,'收起信件').tap();
    await expect(view).toHaveCount(0);
    await expect(button(page,'再讀任務信')).toBeFocused();
    await button(page,'再讀任務信').tap();
    await expect(page.locator('.letter-wishes a')).toHaveCount(4);
    await page.keyboard.press('Escape');
    await expect(view).toHaveCount(0);
    const exits=await log.jsonValue();
    expect(exits.map(e=>e.kind)).toEqual(['sealed','sealed','paper','paper']);
    expect(exits.every(e=>e.locked)).toBe(true);
    for(const exit of exits){
      if(exit.kind==='sealed')expect(exit.animations).toContain('stow-unopened');
      else expect(exit.animations).toEqual(expect.arrayContaining(['tuck-sheet','return-envelope','close-flap','press-stamp']));
    }
    await page.emulateMedia({reducedMotion:'reduce'});
    await button(page,'再讀任務信').tap();
    await closeLetter(page);
    expect(await log.jsonValue()).toHaveLength(4);
    await expect(button(page,'再讀任務信')).toBeFocused();
    await expect(button(page,'開始開箱')).toBeEnabled();
  } finally {await context.close();}
});

test('the demo delivers six letters, turns the 3D tree and has no guess steps',{tag:'@demo'},async({page})=>{
  await page.goto('/demo?mode=zhuyin');
  await expect(page.locator('.tree-scene canvas')).toBeVisible();
  await expect(page.locator('.tree-scene')).not.toHaveAttribute('data-fallback','true');
  await expect(page.locator('.ornament')).toHaveCount(4);
  await expect(page.locator('.demo-steps')).toHaveCount(0);
  await fullScreen(page);
  await page.screenshot({path:pathJoin(artifacts,'letter-desktop.png'),animations:'disabled'});
  await page.keyboard.press('Escape');
  await expect(page.locator('.letter-view')).toHaveCount(0);
  const tag=page.locator('.ornament').first();
  const before=await tag.getAttribute('style');
  const box=(await page.locator('.tree-scene').boundingBox())!;
  await page.mouse.move(box.x+90,box.y+100);
  await page.mouse.down();
  await page.mouse.move(box.x+230,box.y+100,{steps:10});
  await page.mouse.up();
  await expect(tag).not.toHaveAttribute('style',before!);
  await button(page,'查看任務信').click();
  await button(page,'拆開我的任務信').click();
  await expect(page.locator('.breaking-seal')).toBeVisible();
  await expect(page.locator('.letter-symbols')).toContainText('ㄅ ㄨ ㄅ');
  await closeLetter(page);
  await button(page,'再讀任務信').click();
  await expect(page.locator('.letter-symbols')).toContainText('ㄅ ㄨ ㄅ');
  await closeLetter(page);
  await page.setViewportSize({width:320,height:740});
  await page.emulateMedia({reducedMotion:'reduce'});
  for(const mode of ['keyword','emoji','anonymous-wishlist','secret-santa','draw-wishlist']){
    await page.getByLabel('換一種玩法').selectOption(mode);
    await openLetter(page);
    await expect(page.locator('.mission-paper')).toBeVisible();
    if(mode==='anonymous-wishlist'){
      const links=page.locator('.letter-wishes a');
      await expect(links).toHaveCount(4);
      expect(new Set(await links.evaluateAll(nodes=>nodes.map(a=>a.getAttribute('href')))).size).toBe(4);
      await expect(page.locator('.letter-wishes img, .letter-wishes small')).toHaveCount(0);
    }
    await closeLetter(page);
    await fits(page);
    await button(page,'開始開箱').click();
    await expect(page.locator('.call-banner')).toContainText('送給 阿花');
    if(mode==='anonymous-wishlist')await expect(page.locator('.call-clue,.letter-wishes')).toHaveCount(0);
    await fits(page);
  }
});

test('all 50 members can be seen by turning a full tree on a small screen',async({browser,request})=>{
  const {page,context}=await person(browser,true);
  try {
    await page.emulateMedia({reducedMotion:'reduce'});
    const code=await create(page,'secret-santa');
    const api='http://127.0.0.1:2568/api/';
    for(let i=1;i<50;i++){
      const nickname='小夥伴'+i;
      const session=await request.post(api+'session',{data:{nickname}});
      expect(session.ok()).toBeTruthy();
      const {token}=await session.json();
      const response=await request.post(api+'rpc/join_room',{
        data:{p_join_code:code,p_nickname:nickname},headers:{Authorization:'Bearer '+token},
      });
      expect(response.ok()).toBeTruthy();
    }
    await expect(page.locator('.ornament')).toHaveCount(50);
    await page.setViewportSize({width:320,height:760});
    await fits(page);
    const tree=page.locator('.tree-scene');
    await tree.focus();
    const seen=new Set<string>();
    for(let i=0;i<16;i++){
      const current=await tree.evaluate(async scene=>{
        await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
        const bounds=scene.getBoundingClientRect();
        return [...scene.querySelectorAll<HTMLElement>('.ornament')]
          .filter(el=>el.style.visibility==='visible' && Number(el.style.opacity)>.7)
          .map(el=>{
            const rect=el.getBoundingClientRect();
            return {name:el.querySelector('strong')!.textContent!,fits:rect.left>=bounds.left && rect.right<=bounds.right && rect.bottom<=bounds.bottom};
          });
      });
      for (const tag of current){ expect(tag.fits).toBeTruthy();seen.add(tag.name); }
      if (i===0) await tree.screenshot({path:pathJoin(artifacts,'tree-full-mobile.png')});
      await tree.press('ArrowRight');
    }
    expect(seen.size).toBe(50);
  }finally{await context.close();}
});

test('blocked motion access leaves the machine locked even after taps and pulls',{tag:'@demo'},async({page})=>{
  await page.addInitScript(()=>Object.defineProperty(window,'DeviceMotionEvent',{configurable:true,value:class {static async requestPermission(){return 'denied';}}}));
  await page.goto('/demo?mode=heaven-hell');
  await button(page,'允許動作感應').click();
  await expect(page.getByRole('status')).toContainText('動作感應未獲允許');
  await expect(page.locator('.gacha-room button')).toHaveCount(0);
  await page.locator('.gacha-toy').click({clickCount:6});
  await expect(page.getByRole('progressbar')).toHaveAttribute('aria-valuenow','0');
  await expect(button(page,'開始開箱')).toBeDisabled();
});

test('private signals reconnect after going offline and a removed guest loses room access',async({browser})=>{
  const host=await person(browser),guest=await person(browser,true);
  try {
    const code=await create(host.page,'keyword');
    await join(guest.page,code,'雪人');
    await expect(guest.page.locator('.room-intro')).toContainText('即時同步中');
    await host.page.locator('.guest-list summary').click();
    await expect(button(host.page,'移除')).toBeVisible();
    await guest.context.setOffline(true);
    await expect(guest.page.locator('.room-intro')).toContainText('重新連線中');
    await button(host.page,'移除').click();
    await expect(button(host.page,'移除')).toHaveCount(0);
    await guest.context.setOffline(false);
    await expect(guest.page.getByText(/找不到房間，或目前身分沒有存取權/)).toBeVisible();
    await expect(guest.page.locator('.room-intro')).toHaveCount(0);
  } finally {await host.context.close();await guest.context.close();}
});

test('three browsers receive private letters and see one giver and one clue at a time',async({browser})=>{
 const host=await person(browser),b=await person(browser,true),c=await person(browser);
 const pages=[host.page,b.page,c.page], names=['房主小松','小雪','小鹿'];
 try{
  const code=await create(host.page,'keyword');
  await join(b.page,code,names[1]);
  await join(c.page,code,names[2]);
  await expect(host.page.locator('.ornament')).toHaveCount(3);
  const target=b.page.url();
  await b.page.goto('/');
  await button(b.page,'回到房間').click();
  await expect(b.page).toHaveURL(/\/rooms$/);
  await expect(b.page.locator('.forest-label')).toHaveCount(1);
  await expect(b.page.locator('.forest-label')).toContainText('3 人');
  const landscape=b.page.locator('.forest-world canvas');
  await expect(landscape).toBeVisible();
  const label=b.page.locator('.forest-label');
  await expect(label).toBeVisible();
  const floor=await label.boundingBox();
  await b.page.screenshot({path:pathJoin(artifacts,'one-tree-mobile.png')});
  const gesture=await b.context.newCDPSession(b.page);
  await gesture.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:160,y:350}]});
  for(let i=1;i<=5;i++)await gesture.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:160+15*i,y:350+8*i}]});
  await gesture.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await gesture.detach();
  await expect.poll(async()=>Math.abs((await label.boundingBox())!.y-floor!.y)).toBeGreaterThan(10);
  await button(b.page,'回到森林入口').click();
  await expect.poll(async()=>Math.abs((await label.boundingBox())!.y-floor!.y)).toBeLessThan(2);
  await b.page.touchscreen.tap(195,410);
  await expect(b.page).toHaveURL(target);
  await expect(b.page.locator('.ornament')).toHaveCount(3);
  await fits(b.page);
  const view=b.page.locator('.tree-scene');
  await view.scrollIntoViewIfNeeded();
  const box=(await view.boundingBox())!;
  const cdp=await b.context.newCDPSession(b.page);
  const tag=b.page.locator('.ornament').first();
  const before=await tag.getAttribute('style');
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:box.x+90,y:box.y+100}]});
  for(let i=1;i<=7;i++)await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:box.x+90+16*i,y:box.y+100}]});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await cdp.detach();
  await expect(tag).not.toHaveAttribute('style',before!);
  await host.page.screenshot({path:pathJoin(artifacts,'lobby-desktop.png'),fullPage:true});
  await button(host.page,'鎖定名單並開始').click();
  for(const [i,p]of pages.entries()){
    await expect(p.getByRole('heading',{name:'寫下我的線索'})).toBeVisible();
    await expect(p.getByLabel('真正想收到的禮物')).toHaveCount(0);
    for(let j=1;j<=3;j++)await p.getByLabel('關鍵字 '+j).fill(['溫暖'+i,'每天','喝水'][j-1]);
    await button(p,'送出線索').click();
    await expect(p.getByText(/已提交，等待房主寄出任務信/)).toBeVisible();
  }
  await button(host.page,'寄出任務信').click();
  const targets:string[]=[];
  for (const p of pages) {
    await expect(button(p,'拆開我的任務信')).toBeVisible();
    await expect(p.locator('.letter-keywords')).toHaveCount(0);
    await openLetter(p);
    const name=await p.locator('.mission-paper h2 strong').innerText();
    targets.push(name);
    await expect(p.locator('.letter-keywords')).toContainText('溫暖'+names.indexOf(name));
  }
  await b.page.screenshot({path:pathJoin(artifacts,'opened-mobile.png'),fullPage:true});
  await closeLetter(host.page);
  await b.page.reload();
  await button(b.page,'再讀任務信').click();
  await expect(b.page.locator('.mission-paper')).toBeVisible();
  await fullScreen(b.page);
  const stageExits=await recordLetterExits(b.page);
  const projection=await host.context.newPage();
  await projection.goto(host.page.url()+'?view=stage');
  await expect(projection.getByText('等候房主開始開箱')).toBeVisible();
  await expect(button(b.page,'開始開箱')).toHaveCount(0);
  await button(host.page,'開始開箱').click();
  for(const [i,name] of names.entries()){
    if (i===1) await c.page.reload();
    for(const p of [...pages,projection]){
      await expect(p.locator('.call-banner h2')).toHaveText(name);
      await expect(p.locator('.call-banner strong')).toHaveText(targets[i]);
      await expect(p.locator('.letter-keywords')).toContainText('溫暖'+names.indexOf(targets[i]));
      await expect(p.locator('.mission-paper,.call-stage input')).toHaveCount(0);
    }
    await expect(button(b.page,'下一位送禮人')).toHaveCount(0);
    if(!i) {
      await expect(b.page.locator('.letter-view')).toHaveCount(0);
      expect(await stageExits.jsonValue()).toMatchObject([{kind:'stage',locked:true,paper:false}]);
      await b.page.screenshot({path:pathJoin(artifacts,'reveal-mobile.png'),fullPage:true});
      await projection.screenshot({path:pathJoin(artifacts,'projector.png')});
      await fits(b.page);
    }
    await button(host.page,i===2?'完成開箱':'下一位送禮人').click();
  }
  await expect(projection.getByText('本場揭曉已完成')).toBeVisible();
  await expect(b.page.getByRole('heading',{name:'活動紀錄'})).toBeVisible();
  await expect(b.page.locator('.be-product')).toHaveCount(3);
  await expect(b.page.getByText(/猜測結果|確認猜中|願望答案/)).toHaveCount(0);
  await host.page.reload();
  await expect(host.page.locator('.be-product')).toHaveCount(3);
  await button(host.page,'封存活動').click();
  await expect(host.page.locator('.be-eyebrow')).toContainText('已封存');
 }finally{for(const p of [host,b,c])await p.context.close();}
});

test('return selects only active rooms and a future opening day is locked',async({browser})=>{
 const host=await person(browser),member=await person(browser);
 try{
   await create(host.page,'zhuyin');
   const code=await create(host.page,'secret-santa');
   const roomUrl=host.page.url();
   await host.page.goto('/');
   await button(host.page,'回到房間').click();
   const signs=host.page.locator('.forest-label');
   await expect(signs).toHaveCount(2);
   await expect(signs.first()).toBeVisible();
   await host.page.screenshot({path:pathJoin(artifacts,'two-trees-desktop.png')});
   const initial=await signs.first().getAttribute('style');
   const view=host.page.locator('.forest-world canvas');
   await view.focus();
   await host.page.keyboard.down('ArrowRight');
   await expect.poll(()=>signs.first().getAttribute('style')).not.toBe(initial);
   await host.page.keyboard.up('ArrowRight');
   await button(host.page,'放大').click();
   await button(host.page,'向右轉').click();
   await button(host.page,'聖誕樹清單').click();
   await button(host.page,'定位 瀏覽器驗收 secret-santa').click();
   await button(host.page,'回到 瀏覽器驗收 secret-santa').click();
   await expect(host.page).toHaveURL(roomUrl);
   await button(host.page,'房間設定').click();
   await host.page.getByLabel('聖誕樹名稱').fill('北極星樹');
   await host.page.getByLabel('開箱日期').fill('2099-12-25');
   await button(host.page,'儲存設定').click();
   await expect(host.page.getByText(/開箱日期 2099/)).toBeVisible();
   await join(member.page,code,'另一位朋友');
   await member.page.goto('/rooms');
   await expect(member.page.locator('.forest-label')).toHaveCount(1);
   await button(member.page,'回到 北極星樹').click();
   await expect(member.page.getByRole('heading',{name:'北極星樹'})).toBeVisible();
   await button(host.page,'鎖定名單並開始').click();
   await expect(button(host.page,'開始開箱')).toBeDisabled();
   await button(host.page,'房間設定').click();
   await host.page.getByLabel('聖誕樹名稱').fill('鎖定後的樹');
   await button(host.page,'儲存設定').click();
   await expect(member.page.getByRole('heading',{name:'鎖定後的樹'})).toBeVisible();
   await openLetter(member.page);
   await expect(button(member.page,'開始開箱')).toHaveCount(0);
 }finally{await host.context.close();await member.context.close();}
});

test('phone forest separates tree signs, pinches, rotates and keeps rooms accessible after WebGL loss',async({browser})=>{
 const {context,page}=await person(browser,true);
 try{
   await page.emulateMedia({reducedMotion:'reduce'});
   await create(page,'emoji');
   const firstRoom=page.url();
   await create(page,'keyword');
   await create(page,'secret-santa');
   const warnings:string[]=[];
   page.on('console',msg=>{if(msg.text().includes('INVALID_OPERATION'))warnings.push(msg.text());});
   await page.goto('/rooms');
   const signs=page.locator('.forest-label:visible');
   await expect(signs).toHaveCount(3);
   const rects=await signs.evaluateAll(nodes=>nodes.map(el=>el.getBoundingClientRect().toJSON()));
   for(const [i,a] of rects.entries()){
     expect(a.left).toBeGreaterThanOrEqual(0);
     expect(a.right).toBeLessThanOrEqual(390);
     for(const b of rects.slice(i+1)){
       expect(a.right<=b.left || a.left>=b.right || a.bottom<=b.top || a.top>=b.bottom).toBe(true);
     }
   }
   await page.screenshot({path:pathJoin(artifacts,'three-trees-mobile.png')});
   const first=page.locator('.forest-label').first();
   const style=await first.getAttribute('style');
   const touch=await context.newCDPSession(page);
   const pinch=(offset:number)=>[{x:195-offset,y:600,id:1},{x:195+offset,y:600,id:2}];
   await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:pinch(65)});
   await touch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:pinch(88)});
   await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
   await touch.detach();
   await expect.poll(()=>first.getAttribute('style')).not.toBe(style);
   await expect(page).toHaveURL(/\/rooms$/);
   await page.setViewportSize({width:844,height:390});
   const canvas=page.locator('.forest-world canvas');
   await expect.poll(()=>canvas.evaluate(el=>(el as HTMLCanvasElement).width)).toBeGreaterThan(800);
   await expect(signs).toHaveCount(3);
   await page.setViewportSize({width:390,height:844});
   await expect.poll(()=>canvas.evaluate(el=>(el as HTMLCanvasElement).width)).toBeLessThan(700);
   await expect(signs).toHaveCount(3);
   expect(warnings).toEqual([]);
   await canvas.evaluate(el=>el.dispatchEvent(new Event('webglcontextlost')));
   await expect(page.locator('.forest-entry')).toHaveCount(3);
   await page.locator('.forest-entry').filter({hasText:'瀏覽器驗收 emoji'}).tap();
   await expect(page).toHaveURL(firstRoom);
   await expect(page.locator('.be-code')).toBeVisible();
 }finally{await context.close();}
});

test('mobile touch canvas, Undo/Redo, autosave, desktop restore, conflict and real PNG',async({browser})=>{
 const host=await person(browser),mobile=await person(browser,true);let restored;try{
  const code=await create(host.page,'draw-wishlist');await join(mobile.page,code,'手機畫家');await host.page.getByRole('button',{name:'鎖定名單並開始'}).click();await expect(mobile.page.locator('canvas.be-canvas')).toBeVisible();await expect(mobile.page.getByLabel('畫作答案')).toHaveCount(0);await draw(mobile.page,true);await draw(mobile.page,true,.1);await expect(mobile.page.getByText(/· 2 筆/)).toBeVisible();await mobile.page.getByRole('button',{name:'復原',exact:true}).click();await expect(mobile.page.getByText(/· 1 筆/)).toBeVisible();await mobile.page.getByRole('button',{name:'重做',exact:true}).click();await expect(mobile.page.getByText(/已儲存至伺服器 · 800 × 500 · 2 筆/)).toBeVisible();const link=mobile.page.url();await mobile.page.reload();await expect(mobile.page.getByText(/· 2 筆/)).toBeVisible();
  restored=await browser.newContext({storageState:await mobile.context.storageState(),viewport:{width:1280,height:900}});const desktop=await restored.newPage();desktop.on('dialog',d=>void d.accept());await desktop.goto(link);await expect(desktop.getByText(/· 2 筆/)).toBeVisible();await draw(desktop,false,.17);await desktop.getByRole('button',{name:'儲存草稿',exact:true}).click();await expect(desktop.getByText(/已儲存至伺服器/)).toBeVisible();
  await draw(mobile.page,true,-.1);await mobile.page.getByRole('button',{name:'儲存草稿',exact:true}).click();await expect(mobile.page.getByRole('alert')).toContainText('另一個分頁或裝置');await expect(mobile.page.getByText(/· 3 筆/)).toBeVisible();await expect(mobile.page.getByRole('button',{name:'提交畫作',exact:true})).toBeDisabled();await mobile.page.getByRole('button',{name:'重新載入伺服器版本'}).click();await expect(mobile.page.getByText(/· 3 筆/)).toBeVisible();await mobile.page.getByRole('button',{name:'提交畫作',exact:true}).click();await expect(mobile.page.getByText(/已提交，等待房主寄出任務信/)).toBeVisible();await mobile.page.reload();await expect(mobile.page.getByText(/已提交的畫作無法直接編輯/)).toBeVisible();await expect(mobile.page.getByText(/· 3 筆/)).toBeVisible();await mobile.page.screenshot({path:pathJoin(artifacts,"drawing-mobile.png"),fullPage:true});
  await draw(host.page);
  await button(host.page,'提交畫作').click();
  await button(host.page,'寄出任務信').click();
  await openLetter(host.page);
  await expect(host.page.getByAltText('願望畫作')).toBeVisible();
  await closeLetter(host.page);
  await button(host.page,'開始開箱').click();
  await expect(mobile.page.getByAltText('願望畫作')).toBeVisible();
 }finally{await host.context.close();await mobile.context.close();await restored?.close();}
});

async function shake(page:Page,n:number){
  await page.evaluate(async turns=>{
    for(let i=0;i<turns;i++){
      const sample=(x:number)=>window.dispatchEvent(Object.assign(new Event('devicemotion'),i<2
        ?{acceleration:{x,y:0,z:0}}:{acceleration:null,accelerationIncludingGravity:{x,y:0,z:9.8}}));
      sample(0);sample(9);sample(10);await new Promise(resolve=>setTimeout(resolve,335));
    }
  },n);
}
test('only motion events dispense capsules, auto-open and resume through a reload',async({browser})=>{
 const host=await person(browser),mobile=await person(browser,true);
 try {
  const p=mobile.page;
  await p.addInitScript(()=>Object.defineProperty(window,'DeviceMotionEvent',{configurable:true,value:class {static async requestPermission(){return 'granted';}}}));
  await host.page.addInitScript(()=>Object.defineProperty(window,'DeviceMotionEvent',{configurable:true,value:class {}}));
  const code=await create(host.page,'heaven-hell');
  await join(p,code,'禮物朋友');
  await button(host.page,'鎖定名單並開始').click();
  await expect(p.getByText('私人備註')).toHaveCount(0);
  await button(p,'允許動作感應').click();
  await expect(p.getByText(/握穩手機/)).toBeVisible();
  await shake(p,4);
  await expect(p.getByRole('progressbar')).toHaveAttribute('aria-valuenow','4');
  await expect(p.locator('.pickup')).toHaveCount(0);
  await p.screenshot({path:pathJoin(artifacts,'gacha-mobile.png'),fullPage:true});
  await shake(p,1);
  await expect(p.locator('.dispensed')).toBeVisible();
  await p.reload();
  await expect(p.locator('.pickup.heaven')).toBeVisible();
  await button(p,'允許動作感應').click();
  await expect(button(host.page,'開始開箱')).toBeDisabled();
  await Promise.all([shake(p,5),shake(host.page,5)]);
  await expect(p.locator('.pickup.hell')).toBeVisible();
  await expect(host.page.locator('.pickup.heaven')).toBeVisible();
  const labels=await p.locator('.pickup strong').allTextContents();
  await p.reload();
  await expect(p.locator('.pickup strong')).toHaveText(labels);
  await shake(host.page,5);
  await button(host.page,'開始開箱').click();
  await expect(p.locator('.call-gifts strong')).toHaveText(['禮物朋友','禮物朋友']);
  await expect(p.locator('.call-gifts span')).toHaveText(['天堂 '+labels[0],'地獄 '+labels[1]]);
  await button(host.page,'下一位送禮人').click();
  await expect(p.locator('.call-gifts strong')).toHaveText(['房主小松','房主小松']);
  await button(host.page,'完成開箱').click();
  await expect(p.locator('.be-product')).toHaveCount(4);
 }finally{await host.context.close();await mobile.context.close();}
});

test('identity code restores the same player and events in a fresh browser',async({browser})=>{
 const first=await person(browser),second=await person(browser);
 try{await create(first.page,'secret-santa');await first.page.goto('/account');await first.page.getByRole('button',{name:'顯示身分碼'}).click();const code=(await first.page.locator('.be-code').textContent())!.trim();expect(code.length).toBeGreaterThan(20);
  await second.page.goto('/account');await second.page.getByLabel('身分碼').fill(code);await second.page.getByRole('button',{name:'恢復身分'}).click();await expect(second.page.getByRole('heading',{name:'我的活動',exact:true})).toBeVisible();await expect(second.page.getByRole('button',{name:/瀏覽器驗收 secret-santa/})).toBeVisible();
  const returning=await person(browser,true);
  try{
   await returning.page.goto('/rooms');
   await button(returning.page,'以身分碼恢復').tap();
   await returning.page.getByLabel('身分碼').fill(code);
   await button(returning.page,'恢復身分').tap();
   await expect(returning.page).toHaveURL(/\/rooms$/);
   await expect(button(returning.page,'回到 瀏覽器驗收 secret-santa')).toBeVisible();
  }finally{await returning.context.close();}
  const wrong=await person(browser);try{await wrong.page.goto('/account');await wrong.page.getByLabel('身分碼').fill('x'.repeat(43));await wrong.page.getByRole('button',{name:'恢復身分'}).click();await expect(wrong.page.getByRole('alert')).toContainText('身分已失效');}finally{await wrong.context.close();}
 }finally{await first.context.close();await second.context.close();}
});
for(const mode of['zhuyin','emoji','secret-santa'])test(`${mode} real forms, private clues, submission and reveal`,async({browser})=>{
 const host=await person(browser),member=await person(browser);try{
  const code=await create(host.page,mode,mode==='secret-santa');await join(member.page,code,'另一位朋友');await host.page.getByRole('button',{name:'鎖定名單並開始'}).click();
  for(const p of [host.page,member.page]){
   await expect(p.getByRole('heading',{name:'寫下我的線索'})).toBeVisible();
   if(mode==='secret-santa'){await p.getByLabel('興趣（以逗號分隔）').fill('閱讀，手作');await p.getByLabel('補充說明').fill('只給指定送禮者的偏好');}
   else{if(mode==='zhuyin'){await p.getByLabel('注音線索').fill('ㄅㄨㄅ');await p.getByLabel('提示').fill('冬天用得到');}else await p.getByLabel('Emoji 線索').fill('☕👍🏽👨‍👩‍👧‍👦🇹🇼');}
   await p.getByRole('button',{name:'送出線索'}).click();await expect(p.getByText(/已提交，等待房主寄出任務信/)).toBeVisible();
  }
  await button(host.page,'寄出任務信').click();
  const p=member.page;
  await openLetter(p);
  await expect(p.locator('.mission-paper h2 strong')).toHaveText('房主小松');
  if(mode==='zhuyin')await expect(p.locator('.letter-symbols')).toContainText('ㄅ ㄨ ㄅ');
  if(mode==='emoji')await expect(p.locator('.letter-symbols')).toContainText('☕ 👍🏽 👨‍👩‍👧‍👦 🇹🇼');
  if(mode==='secret-santa')await expect(p.locator('.mission-paper')).toContainText('只給指定送禮者的偏好');
  await closeLetter(host.page);
  await button(host.page,'開始開箱').click();
  await expect(p.locator('.call-banner h2')).toHaveText('房主小松');
  await expect(p.locator('.call-banner strong')).toHaveText('另一位朋友');
  await expect(p.getByText('只給指定送禮者的偏好')).toHaveCount(0);
  await button(host.page,'下一位送禮人').click();
  await expect(p.locator('.call-banner h2')).toHaveText('另一位朋友');
  await button(host.page,'完成開箱').click();
  await expect(p.locator('.be-product')).toHaveCount(2);
  await expect(p.getByText('只給指定送禮者的偏好')).toHaveCount(0);
 }finally{await host.context.close();await member.context.close();}
});

test('anonymous-wishlist opens whole product cards in new tabs and never reveals wishes on stage or in history',async({browser})=>{
 const host=await person(browser),member=await person(browser,true);
 try{
   const h=host.page,p=member.page;
   const code=await create(h,'anonymous-wishlist',false,2);
   await join(p,code,'小雪');
   await button(h,'鎖定名單並開始').click();
   const urls=['https://example.com/products/cup?color=green&size=M','https://example.com/products/gloves'];
   const names=['綠色杯子','羊毛手套'];
   for(const [i,page] of [h,p].entries()){
     await expect(page.getByLabel('商品名稱')).toBeVisible();
     const url=page.getByLabel('商品連結（選填）');
     await page.getByLabel('商品名稱').fill(names[i]);
     await url.fill('javascript:alert(1)');
     expect(await url.evaluate(el=>(el as HTMLInputElement).checkValidity())).toBe(false);
     await url.fill(urls[i]);
     if(i===0){
       await button(page,'新增商品').click();
       await page.getByLabel('商品名稱').nth(1).fill('柔軟毛毯');
       await button(page,'儲存草稿').click();
       await expect(url.first()).toBeEnabled();
       await page.reload();
       await expect(page.getByLabel('商品名稱').nth(1)).toHaveValue('柔軟毛毯');
       await expect(url.first()).toHaveValue(urls[i]);
       await expect(url.nth(1)).toHaveValue('');
     }
     await expect(page.locator('.be-product input[type=file],.be-product input[type=number],.be-product textarea')).toHaveCount(0);
     await expect(page.getByText(/商品圖片|價格|上傳商品/)).toHaveCount(0);
     await button(page,'送出線索').click();
     await expect(page.getByText(/已提交，等待房主寄出任務信/)).toBeVisible();
   }
   await button(h,'寄出任務信').click();
   await openLetter(p);
   await expect(p.locator('.mission-paper h2 strong')).toHaveText('房主小松');
   await expect(p.locator('.letter-wishes li')).toHaveCount(3);
   await expect(p.locator('.letter-wishes a')).toHaveCount(2);
   await expect(p.locator('.letter-wishes li').filter({hasText:'柔軟毛毯'}).locator('a,svg.lucide-arrow-up-right')).toHaveCount(0);
   await expect(p.locator('.letter-wishes img,.letter-wishes small')).toHaveCount(0);
   const referrers:string[]=[];
   await member.context.route('https://example.com/**',route=>{
     if(route.request().isNavigationRequest())referrers.push(route.request().headers().referer??'');
     return route.fulfill({contentType:'text/html',body:'<p>Product</p>'});
   });
   const roomUrl=p.url();
   for(const [i,name] of names.entries()){
     const item=p.locator('.letter-wishes li').filter({hasText:name});
     const link=item.getByRole('link',{name,exact:true});
     await expect(link).toHaveAttribute('href',urls[i]);
     await expect(link).toHaveAttribute('rel','noopener noreferrer');
     await item.scrollIntoViewIfNeeded();
     expect(await link.boundingBox()).toEqual(await item.boundingBox());
     const next=member.context.waitForEvent('page');
     await item.tap({position:{x:7,y:10}});
     const product=await next;
     await expect(product).toHaveURL(urls[i]);
     expect(await product.evaluate(()=>window.opener===null)).toBe(true);
     await product.close();
     await expect(p).toHaveURL(roomUrl);
     await expect(p.locator('.mission-paper')).toBeVisible();
   }
   expect(referrers).toEqual(['','']);
   await p.screenshot({path:pathJoin(artifacts,'wishlist-letter-mobile.png')});
   await closeLetter(h);
   const projection=await host.context.newPage();
   await projection.goto(h.url()+'?view=stage');
   await expect(projection.getByText('等候房主開始開箱')).toBeVisible();
   await button(h,'開始開箱').click();
   for(const [giver,recipient] of [['房主小松','小雪'],['小雪','房主小松']]){
     for(const page of [h,p,projection]){
       await expect(page.locator('.call-banner h2')).toHaveText(giver);
       await expect(page.locator('.call-banner strong')).toHaveText(recipient);
       await expect(page.locator('.call-clue,.letter-wishes,.letter-view')).toHaveCount(0);
       await expect(page.getByText(/綠色杯子|羊毛手套|柔軟毛毯|收禮人的願望/)).toHaveCount(0);
     }
     if(giver==='房主小松'){
       await p.screenshot({path:pathJoin(artifacts,'wishlist-stage-mobile.png'),fullPage:true});
       await button(h,'下一位送禮人').click();
     }
   }
   await button(h,'完成開箱').click();
   await expect(p.locator('.be-product')).toHaveCount(2);
   await p.reload();
   await expect(p.locator('.be-product h3')).toHaveText(['房主小松 → 小雪','小雪 → 房主小松']);
   await expect(p.locator('.letter-wishes,.wish-card')).toHaveCount(0);
   await expect(p.getByText(/綠色杯子|羊毛手套|柔軟毛毯/)).toHaveCount(0);
 }finally{await host.context.close();await member.context.close();}
});
