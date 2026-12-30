import {Euler,Quaternion,Vector3} from 'three';

// The upper body leads and the pelvis follows from the first degree. The share left
// as twist starts here and falls evenly to zero at 180 degrees, so the pelvis never
// starts or stops suddenly, both turn directions meet at the back, and the twist
// peaks at 29.25 degrees (at a 90 degree turn).
const TWIST_SHARE=.65;
export function splitBodyTurn(rotation,basis=new Quaternion()){
 const world=basis.clone().multiply(rotation).multiply(basis.clone().invert());
 const yaw=new Euler().setFromQuaternion(world,'YXZ').y;
 const twist=yaw*TWIST_SHARE*(1-Math.abs(yaw)/Math.PI);
 const pelvisWorld=new Quaternion().setFromAxisAngle(new Vector3(0,1,0),yaw-twist);
 const pelvis=basis.clone().invert().multiply(pelvisWorld).multiply(basis);
 return {pelvis,twist,upper:pelvis.clone().invert().multiply(rotation)};
}

// chain: the available spine, chest and upper chest bones, from the bottom up.
export function applyBodyTurn(chain,hips,root,target,alpha){
 const torso=chain[0],top=chain.at(-1);
 if(!torso)return;
 let ancestor=torso.parent;
 while(ancestor&&ancestor!==hips)ancestor=ancestor.parent;
 if(!hips||hips===torso||!ancestor){torso.quaternion.slerp(target,alpha);return;}
 const basis=root.getWorldQuaternion(new Quaternion());
 const total=basis.clone().invert().multiply(top.getWorldQuaternion(new Quaternion())).slerp(target,alpha);
 const {pelvis,twist}=splitBodyTurn(total,basis);
 const hipParent=hips.parent?.getWorldQuaternion(new Quaternion())??new Quaternion();
 hips.quaternion.copy(hipParent.invert().multiply(basis.clone().multiply(pelvis)));
 // Share the twist evenly between the joints, around the leaning body's own axis: the lean
 // stays at the lowest joint and the top bone faces exactly the requested direction.
 const world=basis.clone().multiply(total),up=new Vector3(0,1,0).applyQuaternion(basis.clone().invert());
 chain.forEach((node,i)=>{
  const remaining=new Quaternion().setFromAxisAngle(up,-twist*(chain.length-1-i)/chain.length);
  const parent=node.parent.getWorldQuaternion(new Quaternion());
  node.quaternion.copy(parent.invert().multiply(world).multiply(remaining));
 });
}
