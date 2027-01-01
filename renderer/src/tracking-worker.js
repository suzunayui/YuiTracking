import {FaceLandmarker,HandLandmarker,PoseLandmarker,FilesetResolver} from '@mediapipe/tasks-vision';
import {createRecognitionBackend} from './recognition-backend.js';
import {HandDetectionSchedule} from './hand-detection-schedule.js';
const noHands={landmarks:[],worldLandmarks:[],handedness:[]};
const handSchedule=new HandDetectionSchedule();
let face,hands,pose,lastPose=0,generation;
self.onmessage=async({data})=>{
 try{
  if(data.type==='init'){
   const files=await FilesetResolver.forVisionTasks('./wasm');
   const backend=createRecognitionBackend(data.delegate,data.expectedRenderer);
   const gpu=backend.canvas?{canvas:backend.canvas}:{};
   face=await FaceLandmarker.createFromOptions(files,{...gpu,baseOptions:{modelAssetPath:'./face_landmarker.task',delegate:backend.delegate},runningMode:'VIDEO',numFaces:1,outputFaceBlendshapes:true,outputFacialTransformationMatrixes:true});
   hands=await HandLandmarker.createFromOptions(files,{...gpu,baseOptions:{modelAssetPath:'./hand_landmarker.task',delegate:backend.delegate},runningMode:'VIDEO',numHands:2,minHandDetectionConfidence:.6,minTrackingConfidence:.6});
   pose=await PoseLandmarker.createFromOptions(files,{...gpu,baseOptions:{modelAssetPath:'./pose_landmarker.task',delegate:backend.delegate},runningMode:'VIDEO',numPoses:1,minPoseDetectionConfidence:.6,minPosePresenceConfidence:.6,minTrackingConfidence:.6,outputSegmentationMasks:false});
   self.postMessage({type:'ready',delegate:backend.delegate,renderer:backend.renderer});
  }else if(data.type==='frame'){
   const started=performance.now();
   // The engines outlive a stopped camera; a new session searches for hands at the full rate again.
   if(data.generation!==generation){generation=data.generation;handSchedule.reset();lastPose=0;}
   const result={type:'result',time:data.time,generation:data.generation,face:face.detectForVideo(data.bitmap,data.time),hands:noHands,handsRan:false};
   if(data.detectHands===false)handSchedule.reset();
   else if(handSchedule.shouldDetect()){result.hands=hands.detectForVideo(data.bitmap,data.time);result.handsRan=true;handSchedule.record(result.hands.landmarks.length);}
   // Every second camera frame at 30fps, about 15 times a second: enough for a smooth side tilt.
   if(data.time-lastPose>=60){lastPose=data.time;result.pose=pose.detectForVideo(data.bitmap,data.time);}
   result.duration=performance.now()-started;self.postMessage(result);
  }
 }catch(error){face?.close();hands?.close();pose?.close();self.postMessage({type:'error',message:error.message});}
 finally{data.bitmap?.close();}
};
