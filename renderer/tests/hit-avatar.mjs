// Exchanging the main avatar and the hit avatar: no empty picture, no T pose, and every command order.
// node tests/hit-avatar.mjs main.vrm hit.vrm [picture-prefix]
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';

const assets=path.resolve(import.meta.dirname,'../../src/YuiTracking.App/Assets/Renderer');
const main=await fs.readFile(process.argv[2]),hit=await fs.readFile(process.argv[3]),pictures=process.argv[4];
const browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true,args:process.env.YUI_TEST_GPU?[]:['--disable-gpu','--enable-unsafe-swiftshader']});
try{
 const page=await browser.newPage({viewport:{width:1280,height:720}});
 page.setDefaultTimeout(40000);
 const errors=[];page.on('pageerror',error=>errors.push(error.message));
 await page.addInitScript(()=>{
  window.hostMessages=[];
  window.chrome.webview={postMessage:m=>window.hostMessages.push(m),addEventListener:(type,f)=>{if(type==='message')window.hostListener=f;}};
  // Look at every outgoing picture: how much of it is opaque and how wide the avatar reaches.
  window.frames_=[];const real=window.fetch;
  window.fetch=(url,options)=>{
   if(url!=='/frame')return real(url,options);
   const p=options.body;let count=0,left=1280,right=-1,red=0;
   for(let y=0;y<720;y+=6)for(let x=0;x<1280;x+=6){const i=(y*1280+x)*4;if(p[i+3]>128){count++;red+=p[i]-p[i+2];if(x<left)left=x;if(x>right)right=x;}}
   window.frames_.push({count,width:right-left,tone:count?red/count:0});
   return Promise.resolve(new Response('ok'));
  };
 });
 let bad=false;
 await page.route('https://yuitracking.local/**',async route=>{
  const name=new URL(route.request().url()).pathname;
  if(name==='/avatar.vrm')return route.fulfill({body:main,contentType:'model/gltf-binary'});
  if(name==='/avatar-hit.vrm')return route.fulfill({body:bad?Buffer.from('broken'):hit,contentType:'model/gltf-binary'});
  const file=path.join(assets,name.slice(1));
  return route.fulfill({body:await fs.readFile(file),contentType:file.endsWith('.js')?'text/javascript':file.endsWith('.html')?'text/html':'application/octet-stream'});
 });
 await page.goto('https://yuitracking.local/index.html');
 const send=message=>page.evaluate(m=>window.hostListener({data:m}),message);
 const seen=(type,key,value)=>page.waitForFunction(([t,k,v])=>window.hostMessages.some(m=>m.type===t&&(k===null||m[k]===v)),[type,key??null,value??null],{polling:50});
 const clear=()=>page.evaluate(()=>{window.hostMessages.length=0;window.frames_.length=0;});
 const frames=()=>page.evaluate(()=>window.frames_.slice());
 const take=async n=>{await page.evaluate(()=>{window.frames_.length=0;});await page.waitForFunction(k=>window.frames_.length>=k,n,{polling:50});return frames();};
 const middle=list=>list[list.length>>1];
 const shot=async name=>{if(pictures)await page.screenshot({path:`${pictures}-${name}.png`});};
 await seen('ready');
 await send({type:'output',value:true});
 // Hit chosen and already running before the main avatar is there.
 await send({type:'hit',value:false});
 await send({type:'loadModel',requestId:1});await seen('modelLoaded','requestId',1);
 await seen('modelThumbnail');
 const normal=middle(await take(6));await shot('main');
 await clear();
 await send({type:'loadHit',requestId:1});await seen('hitLoaded','requestId',1);
 const preload=await take(4);
 assert.ok([...await frames(),...preload].every(f=>Math.abs(f.count-normal.count)<normal.count*.05),'preloading stays invisible');

 await clear();
 await send({type:'hit',value:true});await seen('hitShown','value',true);await page.waitForTimeout(1500);
 const during=await frames(),other=during.at(-1);await shot('hit');
 assert.ok(Math.abs(other.tone-normal.tone)>1||Math.abs(other.count-normal.count)>normal.count*.02,'another avatar is shown');
 const wide=Math.max(normal.width,other.width)*1.12;
 assert.ok(during.length>3&&during.every(f=>f.count>Math.min(normal.count,other.count)*.9),'never an empty picture: '+JSON.stringify(during.slice(0,6)));
 assert.ok(during.every(f=>f.width<wide),'never a T pose: '+JSON.stringify(during.map(f=>f.width).slice(0,10)));
 await clear();
 await send({type:'hit',value:false});await seen('hitShown','value',false);await page.waitForTimeout(1500);
 const back=await frames();assert.ok(back.every(f=>f.count>Math.min(normal.count,other.count)*.9&&f.width<wide));
 assert.ok(Math.abs(back.at(-1).count-normal.count)<normal.count*.05,'the main avatar returns');

 // Fast changes, then a new main avatar during a hit: the hit stays, and the new one appears after it.
 for(let i=0;i<7;i++)await send({type:'hit',value:i%2===0});
 await page.waitForTimeout(300);await clear();
 await send({type:'loadModel',requestId:2});await seen('modelLoaded','requestId',2);
 assert.ok(!(await page.evaluate(()=>window.hostMessages.some(m=>m.type==='hitShown'))),'the hit avatar stays');
 assert.ok((await frames()).every(f=>f.count>0),'not hidden while the other one loads');
 await send({type:'hit',value:false});await seen('hitShown','value',false);await seen('modelThumbnail');
 // A hit starting while the main avatar loads waits for it.
 await clear();
 await page.evaluate(()=>{window.hostListener({data:{type:'loadModel',requestId:3}});window.hostListener({data:{type:'hit',value:true}});});
 await seen('modelLoaded','requestId',3);await seen('hitShown','value',true);assert.ok((await take(3)).every(f=>f.count>0));
 // Broken file keeps the earlier hit avatar; removing it returns to the main one; the robot works too.
 bad=true;await send({type:'loadHit',requestId:2});await seen('hitFailed','requestId',2);assert.ok((await take(3)).every(f=>f.count>0));bad=false;
 await clear();await send({type:'demo'});await send({type:'hit',value:false});await seen('hitShown','value',false);const robot=(await take(4)).at(-1);assert.ok(robot.count>0);await shot('robot');
 await send({type:'hit',value:true});await seen('hitShown','value',true);
 await clear();await send({type:'loadHit',requestId:3});await seen('hitLoaded','requestId',3);assert.ok((await take(3)).every(f=>f.count>0));
 await clear();await send({type:'clearHit'});await seen('hitShown','value',false);assert.ok(Math.abs((await take(3)).at(-1).count-robot.count)<robot.count*.05);
 await clear();await send({type:'loadModel',requestId:4});await seen('modelLoaded','requestId',4);await page.waitForTimeout(1500);assert.ok((await take(3)).at(-1).count>0);
 const shownErrors=await page.evaluate(()=>window.hostMessages.filter(m=>m.type==='error'));
 assert.deepEqual([errors,shownErrors],[[],[]]);
 console.log('Hit avatar exchange OK',JSON.stringify({normal,other,frames:during.length}));
}finally{await browser.close();}
