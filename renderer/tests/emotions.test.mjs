import {test} from 'node:test';
import assert from 'node:assert/strict';
import {BufferAttribute} from 'three';
import {Emotions,EMOTIONS,shapeOverlap} from '../src/emotions.js';
// One vertex per facial part: x of eye left, eye right, mouth opening, brow.
function model(shapes,{overrides={}}={}){
 const names=Object.keys(shapes),geometry={morphAttributes:{position:names.map(name=>new BufferAttribute(new Float32Array(shapes[name].flatMap(x=>[x,0,0])),3))}};
 const map=Object.fromEntries(names.map((name,index)=>[name,{binds:[{primitives:[{geometry}],index,weight:1}],overrideBlink:'none',overrideMouth:'none',...overrides[name]}]));
 return {getExpression:name=>map[name]??null,map};
}
const base={blinkLeft:[1,0,0,0],blinkRight:[0,1,0,0],aa:[0,0,1,0],happy:[.7,.7,1,.2],angry:[.1,.1,0,-1],sad:[.2,.2,.5,1],relaxed:[.1,.1,0,.2],surprised:[-.1,-.1,1,1]};
const settle=(emotions,seconds=1)=>{for(let i=0;i<seconds*60;i++)emotions.update(1/60);};

test('a key shows an emotion, the same key returns, and another key switches',()=>{
 const emotions=new Emotions(model(base));
 assert.deepEqual(emotions.available,[...EMOTIONS]);
 emotions.toggle('sad');settle(emotions);assert.equal(emotions.weights.sad,1);
 emotions.toggle('angry');assert.equal(emotions.active,'angry');
 for(let i=0;i<60;i++){emotions.update(1/60);assert.ok(emotions.weights.sad+emotions.weights.angry<=1+1e-9);}
 assert.equal(emotions.weights.sad,0);assert.equal(emotions.weights.angry,1);
 emotions.toggle('angry');settle(emotions);assert.equal(emotions.active,null);assert.equal(emotions.amount,0);
});
test('emotions fade in smoothly at any frame rate',()=>{
 const run=fps=>{const emotions=new Emotions(model(base));emotions.toggle('sad');for(let i=0;i<fps/10;i++)emotions.update(1/fps);return emotions.weights.sad;};
 assert.ok(run(60)>.5&&run(60)<.9);assert.ok(Math.abs(run(60)-run(30))<1e-6);
});
test('missing and empty emotions cannot be chosen',()=>{
 const {happy,...rest}=base,manager=model(rest);manager.map.sad.binds=[];
 const emotions=new Emotions(manager);
 assert.deepEqual(emotions.available,['angry','relaxed','surprised']);
 for(const name of ['happy','sad','aa','constructor'])assert.equal(emotions.toggle(name),false);
 assert.equal(emotions.active,null);assert.equal(new Emotions().toggle('happy'),false);
});
test('overlap is measured from the shapes themselves',()=>{
 const {map}=model(base);
 assert.ok(Math.abs(shapeOverlap(map.happy,map.blinkLeft)-.7)<1e-6);assert.ok(shapeOverlap(map.surprised,map.blinkLeft)<0);
 assert.equal(shapeOverlap(map.happy,null),0);
});
test('blinks close open eyes fully and leave smiling eyes alone; lips never open twice',()=>{
 for(const [name,blink,speech]of [['happy',0,.3],['angry',.9,1],['sad',.8,.5],['relaxed',.9,1],['surprised',1,.3]]){
  const emotions=new Emotions(model(base));
  assert.equal(emotions.share('blinkLeft'),1);assert.equal(emotions.share('mouthSmileLeft'),1);
  emotions.toggle(name);settle(emotions);
  assert.ok(Math.abs(emotions.share('blinkLeft')-blink)<1e-6,name);assert.ok(Math.abs(emotions.share('aa')-speech)<1e-6,name);
  assert.equal(emotions.share('mouthSmileLeft'),0);assert.equal(emotions.share('happy'),0);assert.equal(emotions.share('eyeLookInLeft'),1);
 }
});
test('puckering is held back only while surprise is shown, and speech keeps opening the mouth',()=>{
 const rounding=['ou','mouthPucker','mouthFunnel'],emotions=new Emotions(model(base));
 for(const name of rounding)assert.equal(emotions.share(name),1,name);
 emotions.toggle('surprised');emotions.update(1/60);
 // It follows the fade, so the lips never jump.
 for(const name of rounding)assert.ok(emotions.share(name)<1&&emotions.share(name)>.5,name);
 settle(emotions);
 for(const [name,open]of [['ou','aa'],['mouthPucker','jawOpen'],['mouthFunnel','jawOpen']])assert.ok(Math.abs(emotions.share(name)-emotions.share(open)*.25)<1e-6&&emotions.share(name)>0,name);
 for(const name of ['aa','oh'])assert.ok(Math.abs(emotions.share(name)-.3)<1e-6,name);
 emotions.toggle('sad');settle(emotions);
 assert.equal(emotions.share('ou'),emotions.share('aa'));assert.equal(emotions.share('mouthPucker'),emotions.share('jawOpen'));
 emotions.toggle('sad');settle(emotions);
 for(const name of rounding)assert.equal(emotions.share(name),1,name);
});
test('a smile does not half shut surprised eyes, while a real blink still closes them',()=>{
 const emotions=new Emotions(model(base));
 for(const value of [0,.5,.82,1])assert.equal(emotions.blinkBesideSmile(value,.8),value,'Only surprise changes blinks');
 emotions.toggle('surprised');settle(emotions);
 for(const value of [0,.3,.82])assert.ok(emotions.blinkBesideSmile(value,.8)<.05,'A smiling squint');
 assert.equal(emotions.blinkBesideSmile(1,.8),1);
 for(const value of [0,.5,.82,1])assert.equal(emotions.blinkBesideSmile(value,0),value,'No smile, no change');
 let last=0;for(let value=0;value<=1;value+=.01){const next=emotions.blinkBesideSmile(value,.8);assert.ok(next>=last-1e-9&&next<=value+.01);last=next;}
 emotions.toggle('sad');settle(emotions);assert.equal(emotions.blinkBesideSmile(.82,.8),.82);
});
test('models that swap the whole mouth keep the emotion\'s mouth',()=>{
 const swapped=Object.fromEntries(Object.entries(base).map(([name,[l,r,m,b]])=>[name,[l,r,EMOTIONS.includes(name)?1:m,b]]));
 const emotions=new Emotions(model(swapped));emotions.toggle('angry');settle(emotions);
 assert.equal(emotions.share('aa'),0);assert.ok(emotions.share('blinkLeft')>.8);
});
test('authored blocks are lifted only while the emotion is chosen, and never for closed eyes',()=>{
 const block={overrideBlink:'blend',overrideMouth:'blend'},manager=model(base,{overrides:{happy:block,relaxed:block}}),emotions=new Emotions(manager);
 emotions.update(1/60);assert.equal(manager.map.relaxed.overrideBlink,'blend');assert.equal(manager.map.happy.overrideMouth,'blend');
 emotions.toggle('relaxed');emotions.update(1/60);assert.equal(manager.map.relaxed.overrideBlink,'none');assert.equal(manager.map.relaxed.overrideMouth,'none');
 emotions.toggle('happy');settle(emotions);assert.equal(manager.map.happy.overrideBlink,'blend');assert.equal(manager.map.happy.overrideMouth,'none');
 assert.equal(manager.map.relaxed.overrideBlink,'blend');
 emotions.toggle('happy');settle(emotions);assert.equal(manager.map.happy.overrideMouth,'blend');
});
test('a camera smile and speech open the mouth together only as far as one of them would',()=>{
 const emotions=new Emotions(model(base));
 assert.equal(emotions.speechBesideSmile('aa',0),1);
 for(const smile of [.2,.5,.7])assert.ok(smile+emotions.speechBesideSmile('aa',smile)<=1+1e-6);
 assert.ok(Math.abs(emotions.speechBesideSmile('aa',1)-.3)<1e-6,'The lips keep moving a little');
 assert.equal(emotions.speechBesideSmile('ih',1),1,'A vowel the model lacks is left alone');
 const authored=new Emotions(model(base,{overrides:{happy:{overrideMouth:'blend'}}}));
 assert.equal(authored.speechBesideSmile('aa',1),1,'three-vrm applies the authored rule itself');
 assert.equal(new Emotions().speechBesideSmile('aa',1),1);
});
test('a blink takes the surprised lift back from the lids only, one eye at a time',()=>{
 const shapes={...base,surprised:[-.2,-.1,1,1]},manager=model(shapes),geometry=manager.map.surprised.binds[0].primitives[0].geometry;
 const mesh={geometry,morphTargetInfluences:Object.keys(shapes).map(()=>0)};
 for(const {binds}of Object.values(manager.map))binds[0].primitives=[mesh];
 geometry.morphAttributes.normal=geometry.morphAttributes.position.map(()=>new BufferAttribute(new Float32Array(12),3));
 const count=geometry.morphAttributes.position.length,emotions=new Emotions(manager);
 assert.equal(geometry.morphAttributes.position.length,count+2);assert.equal(geometry.morphAttributes.normal.length,count+2);
 const names=Object.keys(shapes),face=(left,right)=>{
  names.forEach((name,index)=>mesh.morphTargetInfluences[index]=name==='blinkLeft'?left:name==='blinkRight'?right:emotions.weights[name]??0);
  emotions.releaseLids(left,right);
  return [0,1,2,3].map(i=>mesh.morphTargetInfluences.reduce((sum,weight,index)=>sum+weight*geometry.morphAttributes.position[index].getX(i),0));
 };
 const near=(a,b)=>a.forEach((x,i)=>assert.ok(Math.abs(x-b[i])<1e-6,`${a} != ${b}`));
 near(face(1,1),[1,1,0,0]);
 emotions.toggle('surprised');settle(emotions);
 near(face(0,0),[-.2,-.1,1,1]);near(face(1,1),[1,1,1,1]);near(face(1,0),[1,-.1,1,1]);
 // Half shut lies midway, so the lids never jump.
 near(face(.5,.5),[.4,.45,1,1]);
 emotions.toggle('surprised');emotions.toggle('sad');settle(emotions);
 face(1,1);assert.deepEqual(mesh.morphTargetInfluences.slice(count),[0,0]);
});
test('models whose surprise does not lift the lids are left as they are',()=>{
 const manager=model({...base,surprised:[.2,.2,1,1]}),geometry=manager.map.surprised.binds[0].primitives[0].geometry;
 for(const {binds}of Object.values(manager.map))binds[0].primitives[0].morphTargetInfluences=[];
 const count=geometry.morphAttributes.position.length,emotions=new Emotions(manager);
 assert.equal(geometry.morphAttributes.position.length,count);emotions.releaseLids(1,1);
});
