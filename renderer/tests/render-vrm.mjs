import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {build} from 'esbuild';

const assets=path.resolve(import.meta.dirname,'../../src/YuiTracking.App/Assets/Renderer');
const model=await fs.readFile(process.argv[2]);
let bodyTestScript;
if(process.argv.includes('--check-distance')||process.argv.includes('--check-gaze')||process.argv.includes('--check-body')||process.argv.includes('--check-hands')||process.argv.includes('--check-mouth')||process.argv.includes('--check-springs')){
 let source=await fs.readFile(path.resolve(import.meta.dirname,'../src/main.js'),'utf8');
 if(process.argv.includes('--check-distance'))source=source.replace('function animate(now,dt){',`function animate(now,dt){ if(typeof window.testDistance==='number')latestFace={time:now,result:{facialTransformationMatrixes:[{data:new THREE.Matrix4().makeTranslation(0,0,-window.testDistance).toArray()}]}};else if(window.testDistance===null)latestFace=null;`);

 // Without a face for 1.5 s the app treats the user as away and ignores hands and body, so keep a face in view.
 // It stays while the hand is lost, so the return to idle is caused by the hand alone.
 if(process.argv.includes('--check-hands')||process.argv.includes('--check-body'))source=source.replace('function animate(now,dt){',`function animate(now,dt){
  latestFace={time:now,result:{facialTransformationMatrixes:[{data:new THREE.Matrix4().makeRotationY(window.testHeadYaw??0).setPosition(0,0,-50).toArray()}]}};
  if(window.testShoulders)latestPose={time:now,result:{landmarks:[window.testShoulders]}};`);
 if(process.argv.includes('--check-mouth'))source=source.replace('function animate(now,dt){','function animate(now,dt){ if(window.testMouthWeights)latestFace={time:now,result:{faceBlendshapes:[{categories:Object.entries(window.testMouthWeights).map(([categoryName,score])=>({categoryName,score}))}]}};');
 const bundle=await build({stdin:{contents:source+`
 window.setTestDistance=depth=>{window.testDistance=depth;};
 window.readTestDistance=()=>{const point=vrm.humanoid.getRawBoneNode('head').getWorldPosition(new THREE.Vector3());return {factor:distanceZoom.factor,zoom:camera.zoom,renderZoom:renderCamera.zoom,center:point.clone().project(renderCamera).toArray(),baseCenter:point.clone().project(camera).toArray(),saved:window.hostMessages.filter(m=>m.type==='framingChanged')};};
 window.setTestRange=value=>{gazeRange=value;};
 window.setTestGaze=(mode,x=0,y=0)=>{gazeMode=mode;eyeGaze.update=()=>({x,y});};
 window.readTestGaze=()=>({yaw:vrm.lookAt?.yaw,pitch:vrm.lookAt?.pitch,eyes:['leftEye','rightEye'].map(n=>vrm.humanoid.getRawBoneNode(n)?.quaternion.toArray()),head:bone('head').quaternion.toArray(),ranges:['HorizontalInner','HorizontalOuter','VerticalDown','VerticalUp'].map(name=>vrm.lookAt.applier['rangeMap'+name].outputScale)});
 window.moveTestCamera=x=>{camera.position.x=x;camera.updateMatrixWorld();};
 window.readTestSprings=()=>[...vrm.springBoneManager.joints].map(j=>({name:j.bone.name,chest:springControl.joints.find(item=>item.joint===j).chest,settings:{stiffness:j.settings.stiffness,drag:j.settings.dragForce},rotation:j.bone.quaternion.toArray()}));
 window.setTestMouth=weights=>{window.testMouthWeights=weights;};
 window.readTestMouthMorph=(name='aa')=>vrm.expressionManager.getExpression(name).binds.flatMap(bind=>bind.primitives?.map(mesh=>mesh.morphTargetInfluences[bind.index])??[]);
 window.readTestMouth=()=>Object.fromEntries(['aa','ih','ou','ee','oh','happy'].map(name=>[name,vrm.expressionManager.getValue(name)]));
 window.setTestHeadYaw=yaw=>{window.testHeadYaw=yaw;};
 window.setTestShoulders=points=>{video={videoWidth:1280,videoHeight:720};window.testShoulders=points;};
 window.readTestBody=()=>{
  const root=vrm.humanoid.normalizedHumanBonesRoot.getWorldQuaternion(new THREE.Quaternion()).invert();
  const angles=node=>{const e=new THREE.Euler().setFromQuaternion(node.getWorldQuaternion(new THREE.Quaternion()).multiply(root),'YXZ');return {pitch:e.x,yaw:e.y,roll:e.z};};
  return {torso:angles(bone('upperChest')??bone('chest')??bone('spine')),head:angles(bone('head'))};
 };
 window.setTestHand=(points)=>{latestHands={result:{landmarks:[points.map(p=>({x:.65+p.x,y:.55+p.y,z:p.z}))],worldLandmarks:[points],handedness:[[{categoryName:'Right'}]]},time:performance.now()};};
 window.readTestHand=()=>Object.fromEntries(['Hand','IndexProximal','IndexIntermediate','IndexDistal','ThumbMetacarpal','ThumbProximal','ThumbDistal'].map(n=>[n,bone('left'+n)?.quaternion.toArray()]));
 `,resolveDir:path.resolve(import.meta.dirname,'../src')},bundle:true,format:'esm',write:false});
 bodyTestScript=bundle.outputFiles[0].text;
}
const browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true,args:['--disable-gpu','--enable-unsafe-swiftshader']});
try{
 console.log('Browser started');
 const page=await browser.newPage({viewport:{width:1280,height:720}});
 console.log('Page created');
 page.setDefaultTimeout(30000);
 page.on('pageerror',error=>console.error(error));
 await page.addInitScript(()=>{
  window.hostMessages=[];window.hostListener=null;
  window.chrome.webview={postMessage:m=>window.hostMessages.push(m),addEventListener:(type,f)=>{if(type==='message')window.hostListener=f;else if(type==='sharedbufferreceived')window.sharedListener=f;}};
 });
 // Mirror the native host origin without external network requests.
 await page.route('https://yuitracking.local/**',route=>{
  if(bodyTestScript&&new URL(route.request().url()).pathname==='/main.js')return route.fulfill({body:bodyTestScript,contentType:'text/javascript'});
  if(new URL(route.request().url()).pathname==='/avatar.vrm')return route.fulfill({body:model,contentType:'model/gltf-binary'});
  const filename=(process.argv.includes('--baseline')&&new URL(route.request().url()).pathname==='/main.js')?path.resolve(import.meta.dirname,'../../artifacts/hair-before.js'):path.join(assets,new URL(route.request().url()).pathname.slice(1));
  return fs.readFile(filename).then(body=>route.fulfill({body,contentType:filename.endsWith('.js')?'text/javascript':filename.endsWith('.wasm')?'application/wasm':filename.endsWith('.html')?'text/html':'application/octet-stream'}));
 });
 await page.goto('https://yuitracking.local/index.html');
 console.log('Renderer loaded');
 await page.waitForFunction(()=>window.hostMessages.some(m=>m.type==='ready'),null,{polling:100});
 if(!process.argv.includes('--check-pan')){
 await page.evaluate(()=>window.hostListener({data:{type:'loadModel',requestId:1}}));
 await page.waitForFunction(()=>window.hostMessages.some(m=>m.type==='modelLoaded'||m.type==='modelFailed'),null,{polling:100});
 assert.ok(await page.evaluate(()=>window.hostMessages.some(m=>m.type==='modelLoaded')), 'VRM must load successfully');
 await page.waitForTimeout(5000);
 }
 if(process.argv.includes('--check-mouth')){
  await page.evaluate(()=>window.hostListener({data:{type:'settings',mouthOpenStrength:2,mouthSensitivity:3,smoothing:.65,sensitivity:1,background:'#00ff00'}}));
  await page.evaluate(()=>window.hostListener({data:{type:'restoreFraming',zoom:2.46,x:0,y:1.6,z:3.08}}));
  await page.evaluate(()=>window.setTestMouth({jawOpen:.8,mouthFunnel:.7,mouthSmileLeft:.5,mouthSmileRight:.5}));
  await page.waitForTimeout(700);
  console.log('Wide-open mouth:',await page.evaluate(()=>window.readTestMouth()));
  // The smile already opens the mouth, so A only adds the rest. Both stay enlarged together.
  const smiling=(await page.evaluate(()=>window.readTestMouth())).aa;
  assert.ok(smiling>.5&&smiling<.95);
  assert.ok((await page.evaluate(()=>window.readTestMouthMorph())).every(value=>Math.abs(value-smiling*2)<.02));
  await page.screenshot({path:path.resolve(assets,'../../../../artifacts/'+process.argv[3]+'-wide.png')});
  await page.evaluate(()=>window.setTestMouth({jawOpen:1}));
  await page.waitForTimeout(700);
  console.log('Full A:',await page.evaluate(()=>window.readTestMouth()));
  assert.ok((await page.evaluate(()=>window.readTestMouth())).aa>.99);
  console.log('PASS wide-open A and enlarged VRM morphs');
  for(const [name,weights] of [
   ['ih',{jawOpen:.02,mouthStretchLeft:.8,mouthStretchRight:.8}],
   ['ou',{jawOpen:.02,mouthPucker:.8}],
   ['ee',{jawOpen:.7,mouthStretchLeft:.8,mouthStretchRight:.8}],
   ['oh',{jawOpen:.7,mouthFunnel:.95}]
  ]){
   await page.evaluate(weights=>window.setTestMouth(weights),weights);await page.waitForTimeout(500);
   const values=await page.evaluate(()=>window.readTestMouth());
   assert.ok(values[name]>.7&&values.aa<.05,`${name} must retain its distinct mouth shape`);
   assert.ok((await page.evaluate(name=>window.readTestMouthMorph(name),name)).every(value=>value>1.4&&value<=2.01));
  }
  await page.evaluate(()=>window.setTestMouth({jawOpen:1}));await page.waitForTimeout(400);
  console.log('PASS all five vowel morphs are enlarged and preserve distinct shapes');
  await page.evaluate(()=>{window.setTestMouth({jawOpen:.1});window.hostListener({data:{type:'settings',mouthOpenStrength:1,mouthSensitivity:3,smoothing:.65,sensitivity:1,background:'#00ff00'}});});
  await page.waitForTimeout(400);
  const small=await page.evaluate(()=>({weight:window.readTestMouth().aa,morph:window.readTestMouthMorph()[0]}));
  await page.evaluate(()=>window.hostListener({data:{type:'settings',mouthOpenStrength:2,mouthSensitivity:3,smoothing:.65,sensitivity:1,background:'#00ff00'}}));await page.waitForTimeout(400);
  const large=await page.evaluate(()=>({weight:window.readTestMouth().aa,morph:window.readTestMouthMorph()[0]}));
  assert.ok(Math.abs(large.weight-small.weight)<.01,'Opening size must not change detection sensitivity');
  assert.ok(large.morph>small.morph*1.95,'Opening size must change rendered morph amplitude');
  await page.evaluate(()=>window.hostListener({data:{type:'settings',mouthOpenStrength:2,mouthSensitivity:.5,smoothing:.65,sensitivity:1,background:'#00ff00'}}));await page.waitForTimeout(400);
  assert.ok((await page.evaluate(()=>window.readTestMouth())).aa<large.weight*.3,'Sensitivity must control response to small input movements');
  console.log('PASS independent mouth size and sensitivity');


 }
 if(process.argv.includes('--check-distance')){
  await page.evaluate(()=>{window.setTestDistance(60);window.hostListener({data:{type:'settings',nearZoomStrength:1,farZoomStrength:1}});});await page.waitForTimeout(200);
  await page.evaluate(()=>window.hostListener({data:{type:'calibrate'}}));await page.waitForTimeout(200);
  const base=await page.evaluate(()=>window.readTestDistance());assert.ok(Math.abs(base.factor-1)<1e-6);
  await page.evaluate(()=>window.setTestDistance(30));await page.waitForTimeout(1000);
  const close=await page.evaluate(()=>window.readTestDistance());assert.ok(close.factor>1.9&&close.factor<=2.01);assert.equal(close.zoom,base.zoom);assert.deepEqual(close.saved,base.saved);
  for(let i=0;i<2;i++)assert.ok(Math.abs(close.center[i]-close.baseCenter[i])<1e-5,'Head remains at manually framed position');
  await page.evaluate(()=>{window.setTestDistance(55);window.hostListener({data:{type:'settings',nearZoomStrength:20}});});await page.waitForTimeout(1000);
  assert.ok((await page.evaluate(()=>window.readTestDistance())).factor>5,'A small approach exceeds the previous 4x ceiling');
  await page.evaluate(()=>window.setTestDistance(30));await page.waitForTimeout(1000);
  const maximum=await page.evaluate(()=>window.readTestDistance());assert.ok(maximum.factor>19.9&&maximum.factor<=20);
  assert.equal(maximum.zoom,base.zoom);assert.deepEqual(maximum.saved,base.saved);
  for(let i=0;i<2;i++)assert.ok(Math.abs(maximum.center[i]-maximum.baseCenter[i])<1e-5,'Head remains framed at 20x');
  await page.screenshot({path:path.resolve(assets,'../../../../artifacts/'+process.argv[3]+'-close.png')});
  await page.evaluate(()=>window.hostListener({data:{type:'settings',zoomCenterX:2,zoomCenterY:-2}}));await page.waitForTimeout(250);
  const shifted=await page.evaluate(()=>window.readTestDistance());
  assert.ok(Math.abs(shifted.center[0]-shifted.baseCenter[0]-(1-shifted.factor)*.02)<1e-5,'Right zoom center shifts the enlarged head left');
  assert.ok(Math.abs(shifted.center[1]-shifted.baseCenter[1]+(1-shifted.factor)*.02)<1e-5,'Lower zoom center shifts the enlarged head up');
  assert.equal(shifted.zoom,base.zoom);assert.deepEqual(shifted.saved,base.saved);
  await page.screenshot({path:path.resolve(assets,'../../../../artifacts/'+process.argv[3]+'-center.png')});
  await page.evaluate(()=>window.hostListener({data:{type:'calibrate'}}));await page.waitForTimeout(200);
  assert.ok(Math.abs((await page.evaluate(()=>window.readTestDistance())).factor-1)<1e-6);
  await page.evaluate(()=>window.setTestDistance(60));await page.waitForTimeout(1000);
  const shrunk=await page.evaluate(()=>window.readTestDistance());assert.ok(shrunk.factor<.51);
  for(let i=0;i<2;i++)assert.ok(Math.abs(shrunk.center[i]-shrunk.baseCenter[i])<1e-5,'Center adjustment does not affect shrinking');
  await page.evaluate(()=>window.setTestDistance(null));await page.waitForTimeout(1300);
  assert.ok(Math.abs((await page.evaluate(()=>window.readTestDistance())).factor-1)<1e-4);
  await page.evaluate(()=>window.hostListener({data:{type:'settings',nearZoomStrength:0,farZoomStrength:0}}));await page.waitForTimeout(100);
  assert.equal((await page.evaluate(()=>window.readTestDistance())).factor,1);
  console.log('PASS VRM distance zoom: close/far, gain, adjustable center, head framing, calibration, face loss, off and unchanged saved framing');
 }
 if(process.argv.includes('--check-gaze')){
  await page.evaluate(()=>window.setTestGaze('fixed'));await page.waitForTimeout(150);
  const neutral=await page.evaluate(()=>window.readTestGaze());assert.ok(Number.isFinite(neutral.yaw));
  await page.evaluate(()=>window.setTestGaze('tracking',.5,.5));await page.waitForTimeout(150);
  const moved=await page.evaluate(()=>window.readTestGaze());assert.ok(moved.yaw>0&&moved.pitch>0);assert.notDeepEqual(moved.eyes,neutral.eyes);assert.deepEqual(moved.head,neutral.head);
  const angle=(a,b)=>2*Math.acos(Math.min(1,Math.abs(a.reduce((sum,v,i)=>sum+v*b[i],0))));
  await page.evaluate(()=>window.setTestRange(4));await page.waitForTimeout(150);
  const wider=await page.evaluate(()=>window.readTestGaze());
  for(let i=0;i<2;i++)assert.ok(angle(wider.eyes[i],neutral.eyes[i])>angle(moved.eyes[i],neutral.eyes[i])*2,'Tracking range must visibly increase eye rotation');
  assert.deepEqual(wider.head,neutral.head);
  await page.evaluate(()=>window.setTestRange(1));await page.waitForTimeout(150);
  assert.deepEqual((await page.evaluate(()=>window.readTestGaze())).eyes,moved.eyes);
  await page.evaluate(()=>window.setTestGaze('fixed'));await page.waitForTimeout(150);
  assert.deepEqual((await page.evaluate(()=>window.readTestGaze())).eyes,neutral.eyes);
  await page.evaluate(()=>{window.setTestGaze('camera');window.moveTestCamera(.5);});await page.waitForTimeout(150);
  const right=await page.evaluate(()=>window.readTestGaze());
  await page.evaluate(()=>window.setTestRange(4));await page.waitForTimeout(150);
  const widerCamera=await page.evaluate(()=>window.readTestGaze());
  for(let i=0;i<2;i++)assert.ok(angle(widerCamera.eyes[i],neutral.eyes[i])>angle(right.eyes[i],neutral.eyes[i])*2,'Camera mode must also use wider range');
  await page.evaluate(()=>window.setTestRange(1));await page.waitForTimeout(150);
  assert.deepEqual((await page.evaluate(()=>window.readTestGaze())).ranges,neutral.ranges);
  await page.evaluate(()=>window.moveTestCamera(-.5));await page.waitForTimeout(150);
  const left=await page.evaluate(()=>window.readTestGaze());assert.ok(right.yaw*left.yaw<0);assert.notDeepEqual(left.eyes,right.eyes);assert.deepEqual(left.head,neutral.head);
  console.log('PASS real VRM eye bones: tracking, fixed reset, camera movement without webcam, unchanged head');
 }
 if(process.argv.includes('--check-springs')){
  const original=await page.evaluate(()=>window.readTestSprings());assert.ok(original.length>0);
  await page.evaluate(()=>window.hostListener({data:{type:'settings',springStrength:3,smoothing:.65,sensitivity:1,background:'#00ff00'}}));await page.waitForTimeout(1500);
  const strong=await page.evaluate(()=>window.readTestSprings());
  assert.ok(strong.every(j=>j.rotation.every(Number.isFinite)));
  assert.ok(strong.some((j,i)=>j.settings.drag<original[i].settings.drag));
  await page.evaluate(()=>window.hostListener({data:{type:'settings',springStrength:1,smoothing:.65,sensitivity:1,background:'#00ff00'}}));await page.waitForTimeout(300);
  assert.deepEqual((await page.evaluate(()=>window.readTestSprings())).map(j=>j.settings),original.map(j=>j.settings));
  console.log('PASS real VRM spring strength changes, finite rotations and restored physics');
  const beforeChest=await page.evaluate(()=>window.readTestSprings());
  await page.evaluate(()=>window.hostListener({data:{type:'settings',chestSpringStrength:20}}));await page.waitForTimeout(1500);
  const afterChest=await page.evaluate(()=>window.readTestSprings());
  for(let i=0;i<afterChest.length;i++){
   assert.ok(afterChest[i].rotation.every(Number.isFinite));
   if(beforeChest[i].chest)assert.ok(afterChest[i].settings.stiffness<beforeChest[i].settings.stiffness);
   else assert.deepEqual(afterChest[i].settings,beforeChest[i].settings,'Chest slider must preserve hair and cloth');
  }
  await page.evaluate(()=>window.hostListener({data:{type:'settings',springStrength:5,chestSpringStrength:20}}));await page.waitForTimeout(1000);
  assert.ok((await page.evaluate(()=>window.readTestSprings())).every(joint=>joint.rotation.every(Number.isFinite)),'Combined maximum must keep finite rotations');
  await page.evaluate(()=>window.hostListener({data:{type:'settings',springStrength:1,chestSpringStrength:1}}));
  assert.deepEqual((await page.evaluate(()=>window.readTestSprings())).map(s=>s.settings),beforeChest.map(s=>s.settings));
  console.log('PASS chest-only adjustment and restore: '+beforeChest.filter(s=>s.chest).length+' authored joints');
 }
 if(process.argv.includes('--check-body')){
  // The torso follows the head (30% of its turn) and the shoulder line in the image, not shoulder depth.
  const near=(value,expected,message)=>assert.ok(Math.abs(value-expected)<.02,`${message}: ${value} instead of ${expected}`);
  const settle=async()=>{await page.waitForTimeout(1500);return page.evaluate(()=>window.readTestBody());};
  const level=(angles,name)=>{for(const axis of ['pitch','yaw','roll'])near(angles[axis],0,name+' '+axis+' must be level');};
  const rest=await settle();level(rest.torso,'Resting torso');level(rest.head,'Resting head');
  for(const yaw of [.5,-.5]){
   await page.evaluate(yaw=>window.setTestHeadYaw(yaw),yaw);
   const turned=await settle();
   near(turned.torso.yaw,-yaw*.3,'VRM torso must follow the head turn');
   near(turned.head.yaw,-yaw,'Head must compensate for torso rotation');
  }
  await page.evaluate(()=>window.setTestHeadYaw(0));
  for(const tilt of [.2,-.2]){
   const points=[],drop=.3*(1280/720)*Math.tan(tilt)/2;
   points[11]={x:.65,y:.6-drop,z:0,visibility:1};points[12]={x:.35,y:.6+drop,z:0,visibility:1};
   await page.evaluate(points=>window.setTestShoulders(points),points);
   const tilted=await settle();
   near(tilted.torso.roll,-tilt,'VRM torso must follow the shoulder tilt');
   near(tilted.torso.yaw,0,'Shoulder tilt must not turn the torso');
   level(tilted.head,'Head above a tilted torso');
  }
  console.log('PASS head turn and shoulder tilt move the VRM torso and the head compensates');
 }
 if(process.argv.includes('--check-hands')){
  const points=[{x:0,y:0,z:0}];
  for(let f=0;f<5;f++)for(let j=0;j<4;j++)points.push({x:(f-2)*.025,y:-.05-j*.025,z:0});
  for(let i=0;i<5;i++){await page.evaluate(p=>window.setTestHand(p),points);await page.waitForTimeout(100);}
  const open=await page.evaluate(()=>window.readTestHand());
  points[7]={x:points[6].x,y:points[6].y-.01,z:-.02};points[8]={x:points[6].x,y:points[6].y-.015,z:-.045};
  const tilted=points.map(v=>({x:v.x,y:v.y*Math.cos(.6)-v.z*Math.sin(.6),z:v.y*Math.sin(.6)+v.z*Math.cos(.6)}));
  for(let i=0;i<5;i++){await page.evaluate(p=>window.setTestHand(p),tilted);await page.waitForTimeout(100);}
  const closed=await page.evaluate(()=>window.readTestHand());
  for(const q of Object.values(closed))assert.ok(q&&q.every(Number.isFinite),'All hand and thumb bones must have finite rotations');
  const difference=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
  assert.ok(difference(open.Hand,closed.Hand)>.05,'VRM hand must follow palm twist');
  assert.ok(difference(open.IndexIntermediate,closed.IndexIntermediate)>.05,'VRM finger must curl');
  assert.ok(difference(closed.IndexIntermediate,closed.IndexDistal)>.02,'Finger joints must have separate rotations');
  console.log('PASS VRM wrist twist, individual finger joints and thumb bones');
  await page.waitForTimeout(1800);
  const idle=await page.evaluate(()=>window.readTestHand());
  assert.ok(Math.hypot(...idle.Hand.slice(0,3))<.04,'Lost hand must ease back to neutral wrist');
  const restingFinger=[0,0,Math.sin(.12/2),Math.cos(.12/2)];
  assert.ok(difference(idle.IndexIntermediate,restingFinger)<.04,'Lost finger must ease back to resting curl');
  console.log('PASS lost VRM hand and fingers return to idle smoothly');
 }
 if(process.argv.includes('--check-transport')){
  await page.evaluate(()=>{
   window.testFrameBuffer=new ArrayBuffer(1280*720*4);
   window.sharedListener({additionalData:{type:'avatarFrame'},getBuffer:()=>window.testFrameBuffer});
   window.hostListener({data:{type:'output',value:true}});
  });
  await page.waitForTimeout(200);
  const first=await page.evaluate(()=>({count:window.hostMessages.filter(m=>m.type==='frameReady').length,pixel:[...new Uint8Array(window.testFrameBuffer).slice(0,4)]}));
  assert.equal(first.count,1,'Only one frame may be in flight');
  assert.deepEqual(first.pixel,[0,0,0,0],'Shared frame must contain avatar canvas pixels');
  await page.evaluate(()=>window.hostListener({data:{type:'privacy',value:true}}));
  await page.evaluate(()=>window.hostListener({data:{type:'frameAck'}}));await page.waitForTimeout(100);
  const next=await page.evaluate(()=>({count:window.hostMessages.filter(m=>m.type==='frameReady').length,pixel:[...new Uint8Array(window.testFrameBuffer).slice(0,4)]}));
  assert.equal(next.count,2,'Acknowledgment must release backpressure');
  assert.deepEqual(next.pixel,[0,0,0,0],'Shared output must stay transparent while the avatar is hidden');
  await page.evaluate(()=>{window.hostListener({data:{type:'output',value:false}});window.hostListener({data:{type:'frameAck'}});});
  console.log('PASS shared-frame pixels, backpressure, acknowledgment and privacy');
 }
 if(process.argv.includes('--check-zoom')){
  await page.evaluate(()=>window.hostListener({data:{type:'demo'}}));
  await page.waitForTimeout(300);
  const snapshot=()=>page.locator('canvas').screenshot();
  const wheel=async(ctrlKey,deltaY)=>{
   const prevented=await page.locator('canvas').evaluate((canvas,{ctrlKey,deltaY})=>{
    const event=new WheelEvent('wheel',{ctrlKey,deltaY,bubbles:true,cancelable:true});
    canvas.dispatchEvent(event);return event.defaultPrevented;
   },{ctrlKey,deltaY});
   await page.waitForTimeout(100);return prevented;
  };
  const framing=()=>page.evaluate(()=>window.hostMessages.filter(m=>m.type==='framingChanged').at(-1));
  // Compare rendered pixels in both zoom directions. Ctrl+wheel is also what a trackpad pinch sends.
  // The demo's arms take a few seconds to settle; wait until the picture stops changing.
  let before=await snapshot(),still=0;
  for(let i=0;i<60&&still<3;i++){await page.waitForTimeout(200);const next=await snapshot();still=next.equals(before)?still+1:0;before=next;}
  assert.equal(still,3,'The idle demo must come to rest');
  // Compare whole images with equals: a failed deepEqual spends minutes printing the difference.
  const same=async(expected,message)=>assert.equal((await snapshot()).equals(before),expected,message);
  for(const [ctrlKey,name]of [[false,'Wheel'],[true,'Ctrl+wheel']]){
   assert.equal(await wheel(ctrlKey,-120),true,name+' must not scroll the page');
   assert.ok((await framing()).zoom>1,name+' up must zoom in');
   await same(false,name+' up must change avatar framing');
   await wheel(ctrlKey,120);
   await same(true,'Opposite '+name+' delta must restore framing');
  }
  // In move mode the ordinary wheel pans without zooming, while Ctrl+wheel still zooms.
  await page.evaluate(()=>window.hostListener({data:{type:'navigationMode',pan:true}}));
  const start=await framing();
  assert.equal(await wheel(false,-120),true);
  const panned=await framing();
  assert.equal(panned.zoom,start.zoom,'Wheel in move mode must not zoom');
  assert.ok(Math.abs(panned.y-start.y)>.01,'Wheel in move mode must move the framing');
  await same(false,'Wheel in move mode must move the avatar');
  await wheel(false,120);
  await same(true,'Opposite wheel in move mode must restore framing');
  await wheel(true,-120);
  const zoomed=await framing();
  assert.ok(zoomed.zoom>start.zoom&&Math.abs(zoomed.y-start.y)<1e-9,'Ctrl+wheel in move mode must only zoom');
  await wheel(true,120);
  await page.evaluate(()=>window.hostListener({data:{type:'navigationMode',pan:false}}));
  console.log('PASS wheel and Ctrl+wheel zoom, and wheel panning in move mode');
 }
 if(process.argv.includes('--check-pan')){
  await page.evaluate(()=>window.hostListener({data:{type:'demo'}}));
  await page.waitForTimeout(300);
  const centroid=()=>page.evaluate(()=>{
   const canvas=document.createElement('canvas');canvas.width=1280;canvas.height=720;
   const ctx=canvas.getContext('2d');ctx.drawImage(document.querySelector('canvas'),0,0);
   const pixels=ctx.getImageData(0,0,1280,720).data;let x=0,y=0,n=0;
   for(let i=0;i<pixels.length;i+=4)if(pixels[i]>20&&pixels[i+2]>20){x+=(i/4)%1280;y+=Math.floor(i/4/1280);n++;}
   return {x:x/n,y:y/n};
  });
  const before=await centroid();
  await page.mouse.move(640,360);await page.mouse.down({button:'middle'});
  await page.mouse.move(720,310,{steps:5});await page.mouse.up({button:'middle'});
  await page.waitForTimeout(200);
  const after=await centroid();
  assert.ok(Math.abs(after.x-before.x-80)<3,'Avatar must follow horizontal drag');
  assert.ok(Math.abs(after.y-before.y+50)<3,'Avatar must follow vertical drag');
  await page.mouse.move(800,450);await page.waitForTimeout(100);
  const released=await centroid();
  assert.ok(Math.abs(released.x-after.x)<1&&Math.abs(released.y-after.y)<1,'Release must stop panning');
  await page.locator('canvas').evaluate(canvas=>canvas.dispatchEvent(new WheelEvent('wheel',{ctrlKey:true,deltaY:-120,cancelable:true})));
  await page.waitForTimeout(100);
  const saved=await page.evaluate(()=>window.hostMessages.filter(m=>m.type==='framingChanged').at(-1));
  assert.ok(saved.zoom>1,'Zoom must be included in saved framing');
  const framed=await centroid();
  await page.evaluate(()=>window.hostListener({data:{type:'restoreFraming',zoom:1,x:0,y:1.35,z:3.1}}));
  await page.waitForTimeout(100);
  const reset=await centroid();
  assert.ok(Math.abs(reset.x-before.x)<1&&Math.abs(reset.y-before.y)<1,'Default framing must restore');
  await page.evaluate(saved=>window.hostListener({data:{...saved,type:'restoreFraming'}}),saved);
  await page.waitForTimeout(100);
  const restored=await centroid();
  assert.ok(Math.abs(restored.x-framed.x)<1&&Math.abs(restored.y-framed.y)<1,'Saved zoom and position must restore');
  console.log('PASS framing save message and restore');
  console.log('PASS middle-button drag moves framing and release stops it');
 }
 const out=path.resolve(import.meta.dirname,'../../artifacts/'+(process.argv[3]||'vrm-render')+'.png');
 await page.locator('canvas').screenshot({path:out});
 if(process.argv.includes('--check-hair')){
  const pixels=await page.evaluate(()=>{
   const canvas=document.createElement('canvas');canvas.width=1280;canvas.height=720;
   const ctx=canvas.getContext('2d');ctx.drawImage(document.querySelector('canvas'),0,0);
   const data=ctx.getImageData(0,0,1280,80).data;
   let n=0;for(let i=0;i<data.length;i+=4)if(data[i]>20&&data[i+2]>20)n++;return n;
  });
  assert.equal(pixels,0,'Hair must not stick upward into the top band of the frame');
  console.log('PASS hair stays below the top of the frame');
 }
 console.log(out);
}finally{await browser.close();}
