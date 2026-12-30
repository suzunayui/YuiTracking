import {Vector3} from 'three';

// Sideways part of a lowered arm's direction: slightly away from the body.
const REST=new Vector3(.18,-1,0).normalize();

// Direction of a lowered arm. It turns with the torso, but when the torso leans towards this
// arm the arm hangs from the shoulder instead of swinging in through the thigh and skirt.
// sign is 1 for the model's left arm and -1 for the right; rotation is the torso's.
export function idleArmDirection(sign,rotation){
 const direction=new Vector3(sign*REST.x,REST.y,0).applyQuaternion(rotation);
 // The horizontal line through this shoulder, pointing away from the body.
 const outward=new Vector3(sign,0,0).applyQuaternion(rotation).setY(0);
 if(outward.lengthSq()<1e-6)return direction;
 outward.normalize();
 const side=direction.dot(outward);
 if(side>=REST.x-1e-6)return direction;
 const rest=direction.addScaledVector(outward,-side);
 if(rest.lengthSq()<1e-6)rest.set(0,-1,0);
 return rest.normalize().multiplyScalar(Math.sqrt(1-REST.x*REST.x)).addScaledVector(outward,REST.x);
}
