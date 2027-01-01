import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PERFECT_SYNC_NAMES,perfectSyncExpressions,perfectSyncRest,perfectSyncValues,mirroredFaceWeights,hasWorkingLookAt} from '../src/perfect-sync.js';
const manager=(names,binds=[{}])=>({expressions:names.map(expressionName=>({expressionName,binds}))});

test('the list holds ARKit\'s 52 distinct names',()=>{
 assert.equal(PERFECT_SYNC_NAMES.length,52);assert.equal(new Set(PERFECT_SYNC_NAMES).size,52);
});
test('models are matched in any letter case, and only when the shapes really exist',()=>{
 assert.equal(perfectSyncExpressions(manager(PERFECT_SYNC_NAMES)).size,52);
 const pascal=perfectSyncExpressions(manager(PERFECT_SYNC_NAMES.map(name=>name[0].toUpperCase()+name.slice(1))));
 assert.equal(pascal.size,52);assert.equal(pascal.get('browInnerUp'),'BrowInnerUp');
 assert.equal(perfectSyncExpressions(manager(['aa','blink','happy'])),null);
 assert.equal(perfectSyncExpressions(manager(PERFECT_SYNC_NAMES,[])),null,'Empty placeholders are not perfect sync');
 assert.equal(perfectSyncExpressions(manager(PERFECT_SYNC_NAMES.filter(name=>name!=='jawOpen'))),null);
 assert.equal(perfectSyncExpressions(manager(PERFECT_SYNC_NAMES.filter(name=>name!=='tongueOut'))).size,51);
 assert.equal(perfectSyncExpressions(undefined),null);
});
test('sides are mirrored once, everything else keeps its name',()=>{
 assert.deepEqual(mirroredFaceWeights({eyeBlinkLeft:1,mouthLeft:.5,jawOpen:.2,eyeLookInRight:.3}),{eyeBlinkRight:1,mouthRight:.5,jawOpen:.2,eyeLookInLeft:.3});
 const values=perfectSyncValues({mouthSmileLeft:.6,jawRight:.4,eyeBlinkRight:.9});
 assert.equal(values.mouthSmileRight,.6);assert.equal(values.mouthSmileLeft,0);assert.equal(values.jawLeft,.4);assert.equal(values.eyeBlinkLeft,1);assert.equal(values.eyeBlinkRight,0);
});
test('scores pass through unchanged at initial settings, and every shape has a value in range',()=>{
 const names=PERFECT_SYNC_NAMES.filter(name=>!/^eye(Look|Blink)/.test(name));
 const values=perfectSyncValues(Object.fromEntries(names.map(name=>[name,.37])));
 for(const name of names)assert.ok(Math.abs(values[name]-.37)<1e-9,name);
 for(const name of PERFECT_SYNC_NAMES)assert.ok(values[name]>=0&&values[name]<=1,name);
 for(const name of PERFECT_SYNC_NAMES)assert.equal(perfectSyncValues({})[name],0,name);
});
test('calibration makes the relaxed face neutral but cannot disable a shape',()=>{
 const relaxed={browInnerUp:.3,mouthPucker:.4,jawOpen:.1,eyeBlinkLeft:.2};
 const values=perfectSyncValues(relaxed,perfectSyncRest(relaxed));
 for(const name of PERFECT_SYNC_NAMES)assert.equal(values[name],0,name);
 const strained=perfectSyncValues({browInnerUp:1,jawOpen:1},perfectSyncRest({browInnerUp:.9,jawOpen:.9}));
 assert.equal(strained.browInnerUp,1);assert.equal(strained.jawOpen,1);
 assert.ok(perfectSyncValues({jawOpen:.6},perfectSyncRest({jawOpen:.9})).jawOpen>.4);
});
test('mouth sensitivity scales the jaw only',()=>{
 const values=perfectSyncValues({jawOpen:.3,mouthPucker:.3},{},{mouthSensitivity:3});
 assert.ok(Math.abs(values.jawOpen-.5)<1e-9);assert.equal(values.mouthPucker,.3);
});
test('eye look shapes follow only the calibrated gaze, never the raw scores',()=>{
 assert.equal(perfectSyncValues({eyeLookOutLeft:1}).eyeLookOutLeft,0);assert.equal(perfectSyncValues({eyeLookOutLeft:1}).eyeLookOutRight,0);
 const values=perfectSyncValues({},{},{gaze:{x:.5,y:-.25}});
 assert.equal(values.eyeLookOutLeft,.5);assert.equal(values.eyeLookInRight,.5);assert.equal(values.eyeLookInLeft,0);assert.equal(values.eyeLookUpLeft,.25);assert.equal(values.eyeLookDownLeft,0);
});
test('gaze is left to the look-at only when it can move the eyes',()=>{
 class Bone{static type='bone';}class Expression{static type='expression';}
 const model=(applier,bones,binds)=>({lookAt:applier&&{applier},humanoid:{getRawBoneNode:name=>bones.includes(name)?{}:null},expressionManager:{getExpression:()=>({binds})}});
 assert.equal(hasWorkingLookAt(model(new Bone(),['leftEye'],[])),true);assert.equal(hasWorkingLookAt(model(new Bone(),[],[])),false);
 assert.equal(hasWorkingLookAt(model(new Expression(),[],[{}])),true);assert.equal(hasWorkingLookAt(model(new Expression(),[],[])),false);
 assert.equal(hasWorkingLookAt(model(null,[],[])),false);
});

test('mouthClose never closes the lips further than the jaw opened them',()=>{
 for(const [jawOpen,mouthClose,expected]of [[.5,.5,.5],[.6,.2,.2],[.2,.4,.2],[0,.4,0]]){
  const values=perfectSyncValues({jawOpen,mouthClose});
  assert.equal(values.jawOpen,jawOpen);assert.equal(values.mouthClose,expected);
 }
});

test('landmark gap separates shallow I and more open E when scores barely move',()=>{
 const rest=perfectSyncRest({jawOpen:.01236,mouthStretchLeft:.000175,mouthStretchRight:.000175,mouthFunnel:.00131});
 const frame=(jawOpen,lipGap,mouthSensitivity=1.8)=>perfectSyncValues(
  {jawOpen,mouthStretchLeft:.003,mouthStretchRight:.003,mouthFunnel:.003,eyeBlinkRight:.7},
  rest,{lipGap,restGap:.003896,mouthSensitivity});
 const i=frame(.013,.104),e=frame(.026,.172);
 assert.ok(i.mouthStretchLeft>.45&&i.jawOpen>.03&&i.jawOpen<.06);
 assert.ok(e.mouthStretchRight>.3&&e.mouthStretchRight<i.mouthStretchRight);
 assert.ok(e.jawOpen>.2&&e.mouthUpperUpLeft>i.mouthUpperUpLeft+.15);
 assert.equal(i.eyeBlinkLeft,frame(.013,null).eyeBlinkLeft);
 assert.equal(frame(.013,.104,.9).jawOpen,i.jawOpen/2);
 assert.deepEqual(frame(.013,.104,0),frame(.013,null,0));
});

test('gap assistance leaves resting, rounded, wide open and missing inputs alone',()=>{
 for(const [weights,lipGap,restGap] of [
  [{},.104,.1],[{},null],[{},NaN],[{},.4],[{mouthPucker:.4},.1],
  [{mouthFunnel:.5},.16],[{jawOpen:.5},.16],[{mouthClose:.5},.1]
 ])assert.deepEqual(perfectSyncValues(weights,{},{lipGap,restGap}),perfectSyncValues(weights));
});

test('a mouth opening slowly from E to A does not shrink where the assistance ends',()=>{
 // Lip gap and jaw score pairs seen on a real face, joined by straight lines.
 const path=[[.2,.03],[.25,.07],[.29,.13],[.33,.25],[.38,.42],[.46,.6]];
 let last=0;
 for(let n=0;n<path.length-1;n++)for(let t=0;t<1;t+=.1){
  const [gap,jaw]=path[n].map((value,i)=>value+(path[n+1][i]-value)*t);
  const v=perfectSyncValues({jawOpen:jaw},{},{lipGap:gap});
  assert.ok(v.jawOpen>=last-.005,`jaw ${v.jawOpen} after ${last} at gap ${gap}`);
  assert.ok(v.jawOpen>=jaw);
  last=Math.max(last,v.jawOpen);
 }
});

test('assistance retains stronger mirrored scores and respects lip closure',()=>{
 const v=perfectSyncValues({mouthStretchLeft:.8,mouthUpperUpRight:.6,jawOpen:.01,mouthClose:.03},{},{lipGap:.104});
 assert.equal(v.mouthStretchRight,.8);
 assert.equal(v.mouthUpperUpLeft,.6);
 assert.equal(v.mouthClose,.01);
 assert.ok(Math.abs(v.jawOpen-v.mouthClose-.04)<1e-6);
});
