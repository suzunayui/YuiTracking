import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Quaternion,Vector3,Euler} from 'three';
import {idleArmDirection} from '../src/idle-arm.js';
const turn=(x,y,z)=>new Quaternion().setFromEuler(new Euler(x,y,z,'YXZ')),D=Math.PI/180;
const plain=(sign,q)=>new Vector3(sign*.18,-1,0).normalize().applyQuaternion(q);
const close=(a,b,e=1e-6)=>assert.ok(a.distanceTo(b)<e,`${a.toArray()} ${b.toArray()}`);

test('without a sideways lean the arms stay exactly as before',()=>{
 for(const q of [turn(0,0,0),turn(0,70*D,0),turn(25*D,0,0),turn(-20*D,0,0),turn(0,-120*D,0)])for(const sign of [1,-1])close(idleArmDirection(sign,q),plain(sign,q));
});
test('only the arm on the leaning side opens, and it hangs at the resting angle',()=>{
 // A negative turn about Z leans the torso towards the model's left (+X).
 for(const degrees of [5,15,30,45,60])for(const sign of [1,-1]){
  const q=turn(0,0,-sign*degrees*D),near=idleArmDirection(sign,q);
  close(near,plain(sign,new Quaternion()));
  close(idleArmDirection(-sign,q),plain(-sign,q));
 }
});
test('the lean works the same when the body is turned',()=>{
 const yaw=turn(0,40*D,0),q=yaw.clone().multiply(turn(0,0,-30*D));
 close(idleArmDirection(1,q),plain(1,yaw));
});
test('the arm moves continuously through the lean',()=>{
 let previous=null;
 for(let degrees=-60;degrees<=60;degrees+=.5){
  const next=idleArmDirection(1,turn(10*D,15*D,degrees*D));
  assert.ok(Math.abs(next.length()-1)<1e-6);
  if(previous)assert.ok(next.distanceTo(previous)<.02,String(degrees));
  previous=next;
 }
});
