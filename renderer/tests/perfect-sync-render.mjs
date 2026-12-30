// Loads a sample VRM with made-up perfect sync expressions in the real renderer and checks the displayed morphs.
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {chromium} from 'playwright';
import {PERFECT_SYNC_NAMES} from '../src/perfect-sync.js';
const here=import.meta.dirname,assets=path.resolve(here,'../../src/YuiTracking.App/Assets/Renderer');
const sample=await fs.readFile(path.resolve(here,'../../src/YuiTracking.App/Assets/Samples/AvatarSample_Y.vrm'));
// Reuse the model's own morphs, one per shape where possible, so that each result can be read back.
function withPerfectSync(glb,rename=name=>name){
 const length=glb.readUInt32LE(12),json=JSON.parse(glb.subarray(20,20+length)),rest=glb.subarray(20+length);
 const {expressions}=json.extensions.VRMC_vrm,binds=name=>expressions.preset[name].morphTargetBinds;
 const morphs={eyeBlinkLeft:binds('blinkLeft'),eyeBlinkRight:binds('blinkRight'),jawOpen:binds('aa'),mouthPucker:binds('ou'),mouthFunnel:binds('oh'),mouthSmileLeft:binds('ih'),mouthSmileRight:binds('ee')};
 expressions.custom=Object.fromEntries(PERFECT_SYNC_NAMES.map(name=>[rename(name),{morphTargetBinds:morphs[name]??binds('surprised'),isBinary:false,overrideBlink:'none',overrideLookAt:'none',overrideMouth:'none'}]));
 let text=Buffer.from(JSON.stringify(json));text=Buffer.concat([text,Buffer.alloc((4-text.length%4)%4,0x20)]);
 const head=Buffer.from(glb.subarray(0,20));head.writeUInt32LE(20+text.length+rest.length,8);head.writeUInt32LE(text.length,12);
 return Buffer.concat([head,text,rest]);
}
const models={plain:sample,sync:withPerfectSync(sample),pascal:withPerfectSync(sample,name=>name[0].toUpperCase()+name.slice(1))};
const source=(await fs.readFile(path.resolve(here,'../src/main.js'),'utf8')).replace('function animate(now,dt){','function animate(now,dt){ if(window.testFace)latestFace={time:now,result:{faceBlendshapes:[{categories:Object.entries(window.testFace).map(([categoryName,score])=>({categoryName,score}))}]}};');
const bundle=await build({stdin:{contents:source+`
 window.readFace=()=>({values:Object.fromEntries(vrm.expressionManager.expressions.map(e=>[e.expressionName,e.weight])),morph:Object.fromEntries(['aa','blinkLeft','blinkRight'].map(name=>[name,vrm.expressionManager.getExpression(name).binds.flatMap(b=>b.primitives.map(m=>m.morphTargetInfluences[b.index]))[0]]))});`,resolveDir:path.resolve(here,'../src')},bundle:true,format:'esm',write:false});
const browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
try{
 for(const [name,model]of Object.entries(models)){
  const page=await browser.newPage({viewport:{width:1280,height:720}});
  await page.addInitScript(()=>{window.hostMessages=[];window.chrome.webview={postMessage:m=>window.hostMessages.push(m),addEventListener:(type,f)=>{if(type==='message')window.hostListener=f;}};});
  await page.route('https://yuitracking.local/**',async route=>{
   const file=new URL(route.request().url()).pathname;
   if(file==='/main.js')return route.fulfill({body:bundle.outputFiles[0].text,contentType:'text/javascript'});
   if(file==='/avatar.vrm')return route.fulfill({body:model,contentType:'model/gltf-binary'});
   return fs.readFile(path.join(assets,file.slice(1))).then(body=>route.fulfill({body,contentType:file.endsWith('.html')?'text/html':'application/octet-stream'}),()=>route.fulfill({status:404,body:''}));
  });
  await page.goto('https://yuitracking.local/index.html');
  await page.waitForFunction(()=>window.hostMessages.some(m=>m.type==='ready'));
  const send=data=>page.evaluate(data=>window.hostListener({data}),data);
  await send({type:'loadModel',requestId:1});
  await page.waitForFunction(()=>window.hostMessages.some(m=>['modelLoaded','modelFailed'].includes(m.type)));
  const messages=await page.evaluate(()=>window.hostMessages);
  assert.ok(messages.some(m=>m.type==='modelLoaded'),JSON.stringify(messages.filter(m=>m.type==='error')));
  assert.equal(messages.filter(m=>m.type==='faceCapabilities').at(-1).perfectSync,name==='plain'?0:52);
  const read=async face=>{await page.evaluate(face=>{window.testFace=face;},face);await page.waitForTimeout(1000);return page.evaluate(()=>window.readFace());};
  const near=(a,b,what)=>assert.ok(Math.abs(a-b)<.01,name+' '+what+': '+a+' should be '+b);
  const face={jawOpen:.5,eyeBlinkLeft:.9,browInnerUp:.4,eyeLookOutLeft:.8};
  let result=await read(face);
  if(name==='plain'){
   assert.ok(result.values.aa>.5);near(result.values.blinkRight,1,'standard blink');near(result.values.blinkLeft,0,'other eye');
  }else{
   const own=key=>result.values[name==='pascal'?key[0].toUpperCase()+key.slice(1):key];
   near(own('jawOpen'),.5,'jaw');near(own('browInnerUp'),.4,'brow');near(own('eyeBlinkRight'),1,'mirrored blink');near(own('eyeBlinkLeft'),0,'other eye');
   near(own('eyeLookOutLeft')+own('eyeLookOutRight'),0,'the look-at already moves the eyes');
   for(const key of ['aa','ih','ou','ee','oh','blinkLeft','blinkRight','happy'])near(result.values[key],0,key+' must not be added');
   near(result.morph.aa,.5,'displayed jaw morph');near(result.morph.blinkRight,1,'displayed blink morph');
   await send({type:'settings',mouthOpenStrength:2});result=await read(face);near(result.morph.aa,1,'mouth opening slider');
   await send({type:'settings',perfectSync:false});result=await read(face);
   near(own('jawOpen'),0,'jaw when off');near(own('browInnerUp'),0,'brow when off');near(result.values.blinkRight,1,'standard blink when off');assert.ok(result.values.aa>.5);
   await send({type:'settings',perfectSync:true});result=await read({});
   near(own('jawOpen'),0,'jaw at rest');near(result.morph.blinkRight,0,'blink at rest');
  }
  console.log('PASS perfect sync:',name);await page.close();
 }
}finally{await browser.close();}
