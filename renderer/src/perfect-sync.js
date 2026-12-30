import {clamp,calibratedBlink} from './rig-math.js';

const sides=name=>[name+'Left',name+'Right'];
const eyeLook=['eyeLookUp','eyeLookDown','eyeLookIn','eyeLookOut'].flatMap(sides);
// ARKit's 52 blend shape names. Left and right are the model's own.
export const PERFECT_SYNC_NAMES=Object.freeze([
 ...['eyeBlink','eyeSquint','eyeWide'].flatMap(sides),...eyeLook,
 'browInnerUp',...['browDown','browOuterUp'].flatMap(sides),
 'jawForward','jawLeft','jawRight','jawOpen',
 'mouthClose','mouthFunnel','mouthPucker','mouthLeft','mouthRight','mouthRollLower','mouthRollUpper','mouthShrugLower','mouthShrugUpper',
 ...['mouthSmile','mouthFrown','mouthDimple','mouthStretch','mouthPress','mouthLowerDown','mouthUpperUp'].flatMap(sides),
 'cheekPuff',...['cheekSquint','noseSneer'].flatMap(sides),'tongueOut']);
// Without these the standard blink, vowels and smile cannot be replaced.
const REQUIRED=['eyeBlinkLeft','eyeBlinkRight','jawOpen','mouthFunnel','mouthPucker','mouthSmileLeft','mouthSmileRight'];
// Standard expressions that perfect sync replaces.
export const REPLACED_EXPRESSIONS=Object.freeze(['blink','blinkLeft','blinkRight','aa','ih','ou','ee','oh','happy']);
// The mouth sensitivity slider's initial value: scores pass through unchanged there.
const DEFAULT_MOUTH_SENSITIVITY=1.8;

// Canonical name -> the model's expression name, or null when the model is not made for perfect
// sync. Names match in any letter case, and placeholders that move nothing do not count.
export function perfectSyncExpressions(manager){
 const canonical=new Map(PERFECT_SYNC_NAMES.map(name=>[name.toLowerCase(),name]));
 const found=new Map();
 for(const expression of manager?.expressions??[]){
  const name=canonical.get(expression.expressionName?.toLowerCase());
  if(name&&expression.binds?.length&&!found.has(name))found.set(name,expression.expressionName);
 }
 return REQUIRED.every(name=>found.has(name))?found:null;
}

// The avatar moves like a mirror image: the person's left side drives the model's right side.
// Face sources (MediaPipe, ARKit) both name sides from the person's own view.
export function mirroredFaceWeights(weights){
 return Object.fromEntries(Object.entries(weights).map(([name,value])=>
  [name.replace(/(Left|Right)$/,side=>side==='Left'?'Right':'Left'),value]));
}

// A relaxed face rarely scores zero. Calibration records it, capped so that calibrating
// while making a face cannot disable that shape.
export function perfectSyncRest(weights){
 return Object.fromEntries(PERFECT_SYNC_NAMES.filter(name=>!eyeLook.includes(name))
  .map(name=>[name,clamp(weights[name]??0,0,name==='jawOpen'?.2:name.startsWith('eyeBlink')?.95:.5)]));
}

// True when the existing gaze control really moves this model's eyes.
export function hasWorkingLookAt(vrm){
 const applier=vrm?.lookAt?.applier;
 if(!applier)return false;
 if(applier.constructor.type==='bone')return ['leftEye','rightEye'].some(name=>vrm.humanoid?.getRawBoneNode(name));
 return ['lookLeft','lookRight','lookUp','lookDown'].some(name=>vrm.expressionManager?.getExpression(name)?.binds?.length);
}

// weights and rest are named from the person's view, whatever camera or device they come from;
// the result is named from the model's view. gaze is null when the look-at already moves the eyes.
export function perfectSyncValues(weights,rest={},{mouthSensitivity=DEFAULT_MOUTH_SENSITIVITY,gaze=null}={}){
 const own={};
 for(const name of PERFECT_SYNC_NAMES){
  if(eyeLook.includes(name))continue;
  const value=weights[name]??0,neutral=rest[name]??0;
  own[name]=name.startsWith('eyeBlink')?calibratedBlink(value,neutral):clamp((value-neutral)/(1-neutral),0,1);
 }
 const gain=mouthSensitivity/DEFAULT_MOUTH_SENSITIVITY;
 for(const name of ['jawOpen','mouthClose'])own[name]=clamp(own[name]*gain,0,1);
 // mouthClose brings the lips together over an open jaw. Beyond the jaw's own opening it would
 // push them through each other.
 own.mouthClose=Math.min(own.mouthClose,own.jawOpen);
 // Eyes follow the one calibrated gaze: x towards the model's left, y down.
 const x=clamp(gaze?.x??0,-1,1),y=clamp(gaze?.y??0,-1,1),part=value=>Math.max(0,value);
 return {...mirroredFaceWeights(own),
  eyeLookOutLeft:part(x),eyeLookInRight:part(x),eyeLookInLeft:part(-x),eyeLookOutRight:part(-x),
  eyeLookDownLeft:part(y),eyeLookDownRight:part(y),eyeLookUpLeft:part(-y),eyeLookUpRight:part(-y)};
}
