// VRoid Studio can export hair strands attached to clothing with NaN or infinite
// texture coordinates. The GPU samples those as black, so replace them with 0.
export function repairAvatarUvs(scene){
 const seen=new Set();let repaired=0;
 scene.traverse(object=>{
  for(const [name,attribute] of Object.entries(object.geometry?.attributes??{})){
   if(!/^uv\d*$/.test(name)||seen.has(attribute))continue;
   seen.add(attribute);let changed=false;
   for(let i=0;i<attribute.count;i++){
    const x=attribute.getX(i),y=attribute.getY(i);
    if(Number.isFinite(x)&&Number.isFinite(y))continue;
    attribute.setXY(i,Number.isFinite(x)?x:0,Number.isFinite(y)?y:0);changed=true;repaired++;
   }
   if(changed)(attribute.isInterleavedBufferAttribute?attribute.data:attribute).needsUpdate=true;
  }
 });
 return repaired;
}
