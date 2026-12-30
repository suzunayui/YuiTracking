import * as THREE from 'three';
import {clamp} from './rig-math.js';

export const EMOTIONS=Object.freeze(['happy','angry','sad','relaxed','surprised']);
const VOWELS=['aa','ih','ou','ee','oh'];
const SPEECH=new Set([...VOWELS,'jawOpen','mouthClose','mouthFunnel','mouthPucker']);
const FADE_SECONDS=.09;
// Eyes this far shut count as closed: a smile's curved lids must not be pushed flat by a blink.
const CLOSED_EYES=.4;
// Lips keep moving a little even when the emotion already opens the mouth.
const MIN_SPEECH=.3,SWAPPED_MOUTH=.9;
// Shapes that pull the corners of the lips together. A surprised mouth is already round and small, so
// they would pinch it to an upright slit; this much of them remains while surprise is shown.
const ROUNDING=new Set(['ou','mouthPucker','mouthFunnel']),SURPRISED_ROUNDING=.25;
// A smile narrows the eyes, which scores as a blink most of the way shut. From the first smile score on
// this is discounted, fully from the second; lids then start to close at SMILING_SHUT instead of 0.
const SMILE_START=.1,SMILE_FULL=.4,SMILING_SHUT=.8;
// A vertex belongs to the lids by how far a blink moves it, as a share of the furthest one. Brows and
// lips stay below the first value; from the second on the lid is released completely.
const LID_START=.1,LID_FULL=.3;

// Summed vertex offsets of one expression, per geometry.
function offsets(expression){
 const result=new Map();
 for(const bind of expression?.binds??[])for(const mesh of bind.primitives??[]){
  const geometry=mesh.geometry,source=geometry?.morphAttributes?.position?.[bind.index];
  if(!source)continue;
  let sum=result.get(geometry);
  if(!sum)result.set(geometry,sum=new Float32Array(source.count*3));
  for(let i=0;i<source.count;i++){sum[i*3]+=source.getX(i)*bind.weight;sum[i*3+1]+=source.getY(i)*bind.weight;sum[i*3+2]+=source.getZ(i)*bind.weight;}
 }
 return result;
}
function dot(a,b){
 let sum=0;
 for(const [geometry,x]of a){const y=b.get(geometry);if(y)for(let i=0;i<x.length;i++)sum+=x[i]*y[i];}
 return sum;
}
// How much of a shape an emotion already contains: 0 none, 1 all of it, negative the opposite.
export function shapeOverlap(emotion,shape){
 const a=offsets(emotion),b=offsets(shape),size=dot(b,b);
 return size>0?dot(a,b)/size:0;
}

// Surprise lifts the lids, and a blink added on top stops short by just that much. This adds a shape
// per eye, only to the loaded copy of the model, that takes the lift back from the lids alone.
function lidReleases(emotion,sides){
 const lift=offsets(emotion),result=[];
 for(const shapes of sides){
  const reach=new Map();let furthest=0;
  for(const shape of shapes)for(const [geometry,moved]of offsets(shape)){
   let sizes=reach.get(geometry);if(!sizes)reach.set(geometry,sizes=new Float32Array(moved.length/3));
   for(let i=0;i<sizes.length;i++){sizes[i]=Math.max(sizes[i],Math.hypot(moved[i*3],moved[i*3+1],moved[i*3+2]));furthest=Math.max(furthest,sizes[i]);}
  }
  const targets=[];
  for(const [geometry,sizes]of reach){
   const raised=lift.get(geometry);if(!raised)continue;
   const release=new Float32Array(raised.length);let used=false;
   const lids=Array.from(sizes,size=>THREE.MathUtils.smoothstep(size/furthest,LID_START,LID_FULL));
   for(let i=0;i<release.length;i++){release[i]=-raised[i]*lids[Math.floor(i/3)];used||=Math.abs(release[i])>1e-6;}
   if(!used)continue;
   const meshes=new Set(emotion.binds.flatMap(bind=>bind.primitives??[]).filter(mesh=>mesh.geometry===geometry&&mesh.morphTargetInfluences));
   if(!meshes.size)continue;
   const index=geometry.morphAttributes.position.length;
   // Every kind of morph data needs an entry for the new shape.
   for(const attributes of Object.values(geometry.morphAttributes)){
    const size=attributes[0].itemSize;
    attributes.push(new THREE.Float32BufferAttribute(attributes===geometry.morphAttributes.position?release:new Float32Array(sizes.length*size),size));
   }
   for(const mesh of meshes){mesh.morphTargetInfluences[index]=0;targets.push([mesh,index]);}
  }
  result.push(targets);
 }
 return result;
}

// One emotion at a time, chosen with a key or button, shown on top of the tracked face.
export class Emotions {
 constructor(manager=null,detailed=null){
  this.active=null;this.weights=Object.fromEntries(EMOTIONS.map(name=>[name,0]));this.overlap={};
  const get=name=>name&&manager?.getExpression(name);
  this.available=EMOTIONS.filter(name=>get(name)?.binds?.length);
  for(const name of this.available){
   const emotion=get(name),measure=shape=>clamp(shapeOverlap(emotion,get(shape)),0,1);
   this.overlap[name]={blinkLeft:measure('blinkLeft'),blinkRight:measure('blinkRight'),eyeBlinkLeft:measure(detailed?.get('eyeBlinkLeft')),eyeBlinkRight:measure(detailed?.get('eyeBlinkRight')),
    speech:measure('aa'),detailedSpeech:measure(detailed?.get('jawOpen')),
    closesEyes:false};
   const overlap=this.overlap[name];
   overlap.closesEyes=Math.max(overlap.blinkLeft,overlap.blinkRight,overlap.eyeBlinkLeft,overlap.eyeBlinkRight)>=CLOSED_EYES;
   overlap.expression=emotion;overlap.authored={blink:emotion.overrideBlink,mouth:emotion.overrideMouth};
  }
  const surprised=get('surprised');
  this.lids=[];
  if(this.available.includes('surprised')){
   const sides=[['blinkLeft','eyeBlinkLeft'],['blinkRight','eyeBlinkRight']].map(([standard,own])=>[get(standard),get(detailed?.get(own))].filter(shape=>shape?.binds?.length));
   // Lids that surprise already lowers are handled by the measured overlap instead.
   if(sides.flat().every(shape=>shapeOverlap(surprised,shape)<=0))this.lids=lidReleases(surprised,sides);
  }
  // Some models swap the whole mouth: every emotion fully contains the open mouth, even a frown.
  // Adding any speech there exposes the hidden parts, so the lips rest while an emotion is shown.
  const swaps=key=>this.available.every(name=>this.overlap[name][key]>=SWAPPED_MOUTH);
  this.minSpeech={speech:swaps('speech')?0:MIN_SPEECH,detailedSpeech:swaps('detailedSpeech')?0:MIN_SPEECH};
  // How much of each vowel the smiling expression already contains. An author's own rule for the
  // mouth is applied by three-vrm, so it is not applied twice.
  const happy=this.overlap.happy;
  this.smileOverlap=Object.fromEntries(VOWELS.map(name=>[name,happy&&(happy.authored.mouth??'none')==='none'?clamp(shapeOverlap(happy.expression,get(name)),0,1):0]));
 }
 // What remains of a vowel while the camera's smile shows the standard joy. Added in full, the
 // two would stretch the mouth far beyond either of them.
 speechBesideSmile(name,smile){
  const overlap=this.smileOverlap[name]??0;
  return overlap>0?Math.max(1-clamp(smile,0,1)*overlap,this.minSpeech.speech):1;
 }
 // A surprised face keeps its eyes wide open while the person smiles, instead of stopping at a slit
 // that shows half an iris. Really shutting an eye still closes it, and without a smile nothing changes.
 blinkBesideSmile(value,smile){
  const amount=this.weights.surprised*THREE.MathUtils.smoothstep(smile,SMILE_START,SMILE_FULL);
  return value+(THREE.MathUtils.smoothstep(value,SMILING_SHUT,1)-value)*amount;
 }
 // Choosing the shown emotion again returns to the normal face.
 toggle(name){
  if(!this.available.includes(name))return false;
  this.active=this.active===name?null:name;return true;
 }
 update(dt){
  const alpha=1-Math.exp(-Math.max(0,dt)/FADE_SECONDS);
  for(const name of EMOTIONS){
   const target=name===this.active?1:0,next=this.weights[name]+(target-this.weights[name])*alpha;
   this.weights[name]=Math.abs(next-target)<.001?target:next;
   const overlap=this.overlap[name];if(!overlap)continue;
   // Models often stop blinks and speech during an emotion whose eyes are open, which would freeze
   // the face for as long as it is shown. The measured overlap already keeps the shapes from adding
   // up, so it decides while the emotion is chosen; a camera smile keeps the authored rule.
   const chosen=this.weights[name]>0;
   overlap.expression.overrideBlink=chosen&&!overlap.closesEyes?'none':overlap.authored.blink;
   overlap.expression.overrideMouth=chosen?'none':overlap.authored.mouth;
  }
 }
 // left and right: how far each eye is shut at this moment, 0 to 1.
 releaseLids(left,right){
  this.lids.forEach((targets,side)=>{
   const value=this.weights.surprised*clamp(side?right:left,0,1);
   for(const [mesh,index]of targets)mesh.morphTargetInfluences[index]=value;
  });
 }
 get amount(){return Math.min(1,EMOTIONS.reduce((sum,name)=>sum+this.weights[name],0));}
 // What remains of a tracked shape. Blinks and speech only add what the emotion does not already
 // do, so lids and lips stop at closed or open. The emotion replaces everything else.
 share(name){
  const blink=/^(blink|eyeBlink)(Left|Right)$/.test(name),speech=SPEECH.has(name),detailed=!VOWELS.includes(name)&&!name.startsWith('blink');
  if(/^eyeLook/.test(name))return 1;
  if(!blink&&!speech)return 1-this.amount;
  let share=1;
  for(const emotion of this.available){
   const overlap=this.overlap[emotion],weight=this.weights[emotion];
   const key=detailed?'detailedSpeech':'speech';
   share-=weight*(blink?(overlap.closesEyes?1:overlap[name]):this.minSpeech[key]?Math.min(overlap[key],1-this.minSpeech[key]):1);
  }
  if(ROUNDING.has(name))share*=1-this.weights.surprised*(1-SURPRISED_ROUNDING);
  return clamp(share,0,1);
 }
}
