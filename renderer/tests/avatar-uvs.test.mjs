import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {repairAvatarUvs} from '../src/avatar-uvs.js';

const sceneWith=attributes=>{
 const geometry=new THREE.BufferGeometry();
 for(const [name,attribute] of Object.entries(attributes))geometry.setAttribute(name,attribute);
 const scene=new THREE.Group();scene.add(new THREE.Mesh(geometry));return scene;
};

test('broken texture coordinates become 0 and valid ones are kept',()=>{
 const uv=new THREE.BufferAttribute(new Float32Array([NaN,.25,Infinity,.5,.75,-Infinity,-.5,1.5]),2);
 assert.equal(repairAvatarUvs(sceneWith({uv})),3);
 assert.deepEqual([...uv.array],[0,.25,0,.5,.75,0,-.5,1.5]);
 assert.equal(uv.version,1);
});

test('a healthy avatar is left untouched',()=>{
 const uv=new THREE.BufferAttribute(new Float32Array([0,0,1,1]),2);
 assert.equal(repairAvatarUvs(sceneWith({uv})),0);
 assert.equal(uv.version,0);
});

test('extra texture coordinate sets are repaired but other attributes are not',()=>{
 const uv1=new THREE.BufferAttribute(new Float32Array([NaN,1]),2);
 const position=new THREE.BufferAttribute(new Float32Array([NaN,0,0]),3);
 assert.equal(repairAvatarUvs(sceneWith({uv1,position})),1);
 assert.deepEqual([...uv1.array],[0,1]);
 assert.ok(Number.isNaN(position.array[0]));
});

test('interleaved buffers and attributes shared between meshes are repaired once',()=>{
 const buffer=new THREE.InterleavedBuffer(new Float32Array([1,2,3,NaN,.5]),5);
 const uv=new THREE.InterleavedBufferAttribute(buffer,2,3);
 const scene=sceneWith({uv});scene.add(...sceneWith({uv}).children);
 assert.equal(repairAvatarUvs(scene),1);
 assert.deepEqual([...buffer.array],[1,2,3,0,.5]);
 assert.equal(buffer.version,1);
});
