// While no hand is tracked, MediaPipe searches the whole frame for palms on every call,
// the most expensive part of recognition. Once hands have stayed out of view for a few
// frames, look for them only every third frame; as soon as one is found, run every frame.
export class HandDetectionSchedule{
 constructor(idleAfter=5,every=3){this.idleAfter=idleAfter;this.every=every;this.reset();}
 reset(){this.misses=0;this.waited=0;}
 shouldDetect(){
  if(this.misses<this.idleAfter)return true;
  if(++this.waited<this.every)return false;
  this.waited=0;return true;
 }
 record(handCount){if(handCount>0)this.reset();else this.misses++;}
}
