import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {HandDetectionSchedule} from '../src/hand-detection-schedule.js';

const run=(schedule,frames,handCount=0)=>Array.from({length:frames},()=>{const ran=schedule.shouldDetect();if(ran)schedule.record(handCount);return ran;});

test('hands are searched every frame until they have been missing for five frames',()=>{
 assert.deepEqual(run(new HandDetectionSchedule(),5),[true,true,true,true,true]);
});

test('while hands stay out of view, they are searched every third frame',()=>{
 const schedule=new HandDetectionSchedule();run(schedule,5);
 assert.deepEqual(run(schedule,9),[false,false,true,false,false,true,false,false,true]);
});

test('a found hand returns recognition to every frame at once',()=>{
 const schedule=new HandDetectionSchedule();run(schedule,5);run(schedule,2);
 assert.equal(schedule.shouldDetect(),true);schedule.record(1);
 assert.deepEqual(run(schedule,6,1),[true,true,true,true,true,true]);
});

test('turning hand tracking off and on starts the full-rate search again',()=>{
 const schedule=new HandDetectionSchedule();run(schedule,8);
 schedule.reset();
 assert.deepEqual(run(schedule,5),[true,true,true,true,true]);
});

test('the worker sends empty hands and reports whether the hand model ran',()=>{
 const worker=readFileSync(new URL('../src/tracking-worker.js',import.meta.url),'utf8');
 assert.match(worker,/handSchedule\.shouldDetect\(\)/);
 assert.match(worker,/handsRan:false/);
 assert.match(worker,/data\.detectHands===false\)handSchedule\.reset\(\)/);
});
