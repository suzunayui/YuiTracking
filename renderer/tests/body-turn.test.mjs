import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Object3D,Quaternion,Euler,Vector3} from 'three';
import {splitBodyTurn,applyBodyTurn} from '../src/body-turn.js';
const yaw=q=>new Euler().setFromQuaternion(q,'YXZ').y;

test('pelvis follows a turn from the start, keeps bends above the hips, and limits waist yaw to 30 degrees',()=>{
 for(const rootYaw of [0,Math.PI])for(const angle of [0,.2,.7,1.5,2.8,Math.PI,-.2,-.7,-1.5,-2.8,-Math.PI]){
  const basis=new Quaternion().setFromEuler(new Euler(0,rootYaw,0));
  const world=new Quaternion().setFromEuler(new Euler(.25,angle,.1,'YXZ'));
  const local=basis.clone().invert().multiply(world).multiply(basis);
  const split=splitBodyTurn(local,basis);
  assert.ok(split.pelvis.clone().multiply(split.upper).angleTo(local)<1e-7);
  const upperWorld=basis.clone().multiply(split.upper).multiply(basis.clone().invert());
  assert.ok(Math.abs(yaw(upperWorld))<=Math.PI/6+1e-10);
  const pelvisWorld=basis.clone().multiply(split.pelvis).multiply(basis.clone().invert());
  const up=new Vector3(0,1,0).applyQuaternion(pelvisWorld);
  assert.ok(up.distanceTo(new Vector3(0,1,0))<1e-10,'Pelvis follows yaw without bending the legs');
  if(angle&&Math.abs(angle)<Math.PI)assert.ok(yaw(pelvisWorld)/angle>.35&&yaw(pelvisWorld)/angle<1,'Pelvis follows, behind the upper body');
 }
});

test('pelvis speed changes gradually through the whole turn',()=>{
 const step=Math.PI/180,pelvis=degree=>yaw(splitBodyTurn(new Quaternion().setFromAxisAngle(new Vector3(0,1,0),degree*step)).pelvis);
 let previous=null;
 for(let degree=-179;degree<179;degree++){
  const speed=(pelvis(degree+1)-pelvis(degree))/step;
  assert.ok(speed>.3&&speed<1.7);
  if(previous!==null)assert.ok(Math.abs(speed-previous)<.02,'No sudden start or stop at '+degree);
  previous=speed;
 }
});

test('twist is shared evenly along the spine without bending it, and the top faces the target',()=>{
 for(const rootYaw of [0,Math.PI])for(const count of [1,2,3])for(const angle of [.5,-1.5,2.8]){
  const root=new Object3D(),hips=new Object3D(),chain=Array.from({length:count},()=>new Object3D());
  root.rotation.y=rootYaw;root.add(hips);chain.reduce((parent,node)=>(parent.add(node),node),hips);
  const basis=root.getWorldQuaternion(new Quaternion()),world=new Quaternion().setFromEuler(new Euler(.3,angle,.15,'YXZ'));
  const target=basis.clone().invert().multiply(world).multiply(basis);
  applyBodyTurn(chain,hips,root,target,1);
  const {twist}=splitBodyTurn(target,basis);
  assert.ok(chain.at(-1).getWorldQuaternion(new Quaternion()).angleTo(world.clone().multiply(basis))<1e-7);
  for(const node of chain.slice(1)){
   assert.ok(Math.abs(yaw(node.quaternion)-twist/count)<1e-7);
   assert.ok(new Vector3(0,1,0).applyQuaternion(node.quaternion).distanceTo(new Vector3(0,1,0))<1e-7,'Upper joints only twist');
  }
 }
});

test('hips and upper body meet in the same backward pose from either turn direction',()=>{
 const back=new Quaternion().setFromEuler(new Euler(0,Math.PI,0));
 const poses=[-1,1].map(sign=>splitBodyTurn(new Quaternion().setFromEuler(new Euler(0,sign*(Math.PI-1e-6),0))));
 for(const pose of poses){assert.ok(pose.pelvis.angleTo(back)<3e-6);assert.ok(pose.upper.angleTo(new Quaternion())<2e-6);}
 assert.ok(poses[0].pelvis.angleTo(poses[1].pelvis)<5e-6);
});

test('whole-turn smoothing does not accumulate pelvis rotation and returns legs to neutral',()=>{
 const root=new Object3D(),hips=new Object3D(),spine=new Object3D(),leg=new Object3D();
 root.add(hips);hips.add(spine,leg);root.rotation.y=.7;
 const basis=root.getWorldQuaternion(new Quaternion()),back=new Quaternion().setFromEuler(new Euler(0,Math.PI,0));
 const target=basis.clone().invert().multiply(back).multiply(basis);
 const total=()=>basis.clone().invert().multiply(spine.getWorldQuaternion(new Quaternion()));
 let previous=total().angleTo(target);
 for(let i=0;i<120;i++){
  applyBodyTurn([spine],hips,root,target,.2);
  const remaining=total().angleTo(target);assert.ok(remaining<=previous+1e-7);previous=remaining;
 }
 assert.ok(total().angleTo(target)<1e-7);
 assert.ok(leg.getWorldQuaternion(new Quaternion()).angleTo(basis.clone().multiply(target))<1e-7);
 for(let i=0;i<120;i++)applyBodyTurn([spine],hips,root,new Quaternion(),.2);
 assert.ok(hips.quaternion.angleTo(new Quaternion())<1e-7&&spine.quaternion.angleTo(new Quaternion())<1e-7);
});

test('models without a pelvis ancestor keep the existing torso fallback',()=>{
 const root=new Object3D(),spine=new Object3D();root.add(spine);
 const target=new Quaternion().setFromEuler(new Euler(.1,.2,.3));
 applyBodyTurn([spine],null,root,target,1);assert.ok(spine.quaternion.angleTo(target)<1e-7);
});
