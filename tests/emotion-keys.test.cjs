const test=require('node:test');
const assert=require('node:assert/strict');
const keys=require('../electron/ui/emotion-keys.js');
const event=(code,...modifiers)=>({code,ctrlKey:modifiers.includes('ctrl'),altKey:modifiers.includes('alt'),shiftKey:modifiers.includes('shift'),metaKey:modifiers.includes('meta')});

test('defaults cover the five emotions without repeating a key',()=>{
 assert.deepEqual(keys.safe(undefined),keys.DEFAULTS);
 assert.equal(new Set(Object.values(keys.DEFAULTS)).size,5);
 for(const key of Object.values(keys.DEFAULTS))assert.equal(keys.parse(key),key);
});
test('keys that would disturb typing or usual shortcuts are refused',()=>{
 for(const text of [null,'','Space','Command+C','Shift+A','Control+Alt','Control+Control+A','Control+Alt+Delete','Control+Alt+あ','Shift+Command+C','Command+Shift+C'])assert.equal(keys.parse(text),null,String(text));
 for(const text of ['F13','Shift+F24','1','num1','A','F5','Control+Alt+num3','Alt+Command+Q'])assert.equal(keys.parse(text),text);
 assert.equal(keys.parse('Command+Alt+Q'),'Alt+Command+Q');
});
test('saved keys keep removals and never share a key',()=>{
 assert.equal(keys.safe({sad:''}).sad,'');
 const clash=keys.safe({happy:'Control+Alt+2'});assert.equal(clash.happy,'Control+Alt+2');assert.equal(clash.angry,'');
 assert.equal(keys.safe({happy:'rm -rf',angry:7}).happy,'');
});
test('pressed keys use the physical key, because Option changes the character',()=>{
 assert.equal(keys.fromEvent(event('Digit1','ctrl','alt')),'Control+Alt+1');
 assert.equal(keys.fromEvent(event('KeyQ','shift','meta')),'Shift+Command+Q');
 assert.equal(keys.fromEvent(event('Numpad3','ctrl','alt')),'Control+Alt+num3');
 assert.equal(keys.fromEvent(event('F13')),'F13');
 assert.equal(keys.fromEvent(event('Digit1')),'1');assert.equal(keys.fromEvent(event('Numpad1')),'num1');assert.equal(keys.fromEvent(event('KeyC','meta')),null);assert.equal(keys.fromEvent(event('Tab','ctrl','alt')),null);
});
test('only single everyday keys carry the typing warning',()=>{
 for(const key of ['1','num1','A','F5'])assert.equal(keys.blocksTyping(key),true,key);
 for(const key of ['','F13','Control+Alt+1'])assert.equal(keys.blocksTyping(key),false,key);
});
test('problems are explained and labels are readable',()=>{
 assert.match(keys.problem(keys.DEFAULTS,'happy','Control+Alt+2'),/怒り/);assert.ok(keys.problem(keys.DEFAULTS,'happy',null));
 assert.equal(keys.problem(keys.DEFAULTS,'happy','Control+Alt+1'),null);
 assert.equal(keys.label('Control+Alt+1'),'⌃⌥1');assert.equal(keys.label(''),'なし');
});
