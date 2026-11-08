import {clamp} from './rig-math.js';
// Visual mouth-shape estimation; no microphone or speech recognition.
// Inner-lip gap (13-14) relative to mouth width (61-291); null without usable landmarks.
export function lipGap(points,aspect){
 if(![13,14,61,291].every(i=>points?.[i]&&Number.isFinite(points[i].x)&&Number.isFinite(points[i].y)))return null;
 const distance=(a,b)=>Math.hypot((a.x-b.x)*aspect,a.y-b.y);
 const width=distance(points[61],points[291]);
 return width>.01?distance(points[13],points[14])/width:null;
}
// Some faces never reach zero jaw score or lip gap with the mouth closed. Calibration records
// the closed-mouth values so they can be subtracted; caps keep a mid-sentence calibration usable.
// Pucker, funnel and stretch can also sit well above zero on a relaxed, closed mouth, which then
// shows as a small U or I shape; they are calibrated the same way.
export const MOUTH_REST_LIMITS={jaw:.2,gap:.15,pucker:.5,funnel:.5,stretch:.5};
const stretchOf=weights=>((weights.mouthStretchLeft??0)+(weights.mouthStretchRight??0))/2;
export function mouthRest(weights,points=null,aspect=16/9){
 const L=MOUTH_REST_LIMITS;
 return {jaw:clamp(weights.jawOpen??0,0,L.jaw),gap:clamp(lipGap(points,aspect)??0,0,L.gap),
  pucker:clamp(weights.mouthPucker??0,0,L.pucker),funnel:clamp(weights.mouthFunnel??0,0,L.funnel),stretch:clamp(stretchOf(weights),0,L.stretch)};
}
// Rescales a score so its calibrated resting value becomes 0 and 1 stays 1.
const aboveRest=(value,rest=0)=>clamp((value-rest)/(1-rest),0,1);
export function mouthShapes(weights,strength=1.8,points=null,aspect=16/9,rest={}){
 let jaw=aboveRest(weights.jawOpen??0,rest.jaw);
 const gap=lipGap(points,aspect);
 if(gap!==null)jaw=Math.max(jaw,clamp((gap-(rest.gap??0)-.025)*1.6,0,1));
 const broadOpen=clamp((jaw-.25)/.3,0,1);
 const pucker=aboveRest(weights.mouthPucker??0,rest.pucker);
 const funnel=aboveRest(weights.mouthFunnel??0,rest.funnel);
 const stretch=aboveRest(stretchOf(weights),rest.stretch);
 const roundEvidence=Math.max(pucker,clamp((funnel-.75)/.25,0,1));
 const rounded=clamp(Math.max(roundEvidence,funnel*(1-broadOpen))*1.5,0,1);
 const wide=clamp(Math.max(stretch,((weights.mouthSmileLeft??0)+(weights.mouthSmileRight??0))/2)*1.8,0,1);
 const open=clamp(jaw/.35,0,1);
 const activity=Math.max(Math.max(0,jaw-.015),Math.max(0,rounded-.25)*.35,Math.max(0,stretch-.25)*.3);
 // Amplify subtle openings, and concentrate mixtures so five weak morphs
 // do not wash out the visible change. Transitions remain continuous.
 const amount=clamp(Math.pow(activity,.7)*clamp(strength,.5,3),0,1);
 const priority=broadOpen*(1-clamp((roundEvidence-.2)/.4,0,1))*(1-clamp((stretch-.2)/.4,0,1));
 const shapes={aa:(1-rounded)*(1-wide)*(1-priority)+priority,ih:(1-rounded)*wide*(1-open)*(1-priority),ee:(1-rounded)*wide*open*(1-priority),oh:rounded*open*(1-priority),ou:rounded*(1-open)*(1-priority)};
 const sharpened=Object.fromEntries(Object.entries(shapes).map(([name,value])=>[name,value*value]));
 const total=Object.values(sharpened).reduce((sum,value)=>sum+value,0);
 return Object.fromEntries(Object.entries(sharpened).map(([name,value])=>[name,amount*value/total]));
}
