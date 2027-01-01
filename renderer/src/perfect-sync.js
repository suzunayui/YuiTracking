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

function ramp(value,start,end){
 const t=clamp((value-start)/(end-start),0,1);
 return t*t*(3-2*t);
}

// A small opening can be visible in landmarks while the jaw and stretch scores
// stay near rest. Gap is measured in mouth widths above the closed-mouth baseline.
// The help fades only while the real jaw score takes over, so that a mouth opening
// slowly from E to A never shrinks on the way.
function assistLipGap(own,gap,restGap){
 if(!Number.isFinite(gap)||!Number.isFinite(restGap))return;
 const open=gap-restGap;
 const rounded=Math.max(own.mouthPucker,own.mouthFunnel);
 const blend=ramp(open,.036,.094)*(1-ramp(open,.31,.4))
  *(1-ramp(rounded,.05,.29))*(1-ramp(own.jawOpen,.2,.5))*(1-ramp(own.mouthClose,.04,.17));
 if(!blend)return;
 // Blend from a wide, shallow I to a more open E without reducing stronger scores.
 const e=ramp(open,.105,.173);
 const raise=(name,target)=>{own[name]+=blend*Math.max(0,target-own[name]);};
 for(const side of ['Left','Right']){
  raise('mouthStretch'+side,.48-.12*e);
  raise('mouthUpperUp'+side,.035+.21*e);
 }
 own.mouthClose=Math.min(own.jawOpen,own.mouthClose);
 raise('jawOpen',own.mouthClose+.04+.2*e);
}

// weights and rest are named from the person's view, whatever camera or device they come from;
// the result is named from the model's view. gaze is null when the look-at already moves the eyes.
export function perfectSyncValues(weights,rest={},{mouthSensitivity=DEFAULT_MOUTH_SENSITIVITY,lipGap=null,restGap=0,gaze=null}={}){
 const own={};
 for(const name of PERFECT_SYNC_NAMES){
  if(eyeLook.includes(name))continue;
  const value=weights[name]??0,neutral=rest[name]??0;
  own[name]=name.startsWith('eyeBlink')?calibratedBlink(value,neutral):clamp((value-neutral)/(1-neutral),0,1);
 }
 const gain=mouthSensitivity/DEFAULT_MOUTH_SENSITIVITY;
 if(gain>0)assistLipGap(own,lipGap,restGap);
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
