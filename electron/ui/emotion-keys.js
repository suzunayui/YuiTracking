'use strict';
(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.EmotionKeys=factory();})(typeof self!=='undefined'?self:this,function(){
 const EMOTIONS=[['happy','喜び'],['angry','怒り'],['sad','悲しみ'],['relaxed','リラックス'],['surprised','驚き']];
 const DEFAULTS=Object.fromEntries(EMOTIONS.map(([name],index)=>[name,'Control+Alt+'+(index+1)]));
 const MODIFIERS=['Control','Alt','Shift','Command'],SYMBOLS={Control:'⌃',Alt:'⌥',Shift:'⇧',Command:'⌘'};
 // Ordinary keyboards lack these, so nothing else uses them.
 const FREE=/^F(1[3-9]|2[0-4])$/;
 const blocksTyping=key=>!!key&&!key.includes('+')&&!FREE.test(key);
 // ⌘⇧C calibrates.
 const RESERVED=['Shift+Command+C'];
 // Electron accelerators in a fixed modifier order. macOS takes the key away from every other
 // application, so everyday one-modifier shortcuts such as ⌘C are refused. A single key is
 // allowed with a warning, because it cannot be typed until the keys are paused.
 function parse(text){
  if(typeof text!=='string')return null;
  const parts=text.split('+'),key=parts.pop();
  if(!/^([0-9A-Z]|F([1-9]|1\d|2[0-4])|num[0-9])$/.test(key)||new Set(parts).size!==parts.length||parts.some(part=>!MODIFIERS.includes(part)))return null;
  if(parts.length===1&&!FREE.test(key))return null;
  const result=[...MODIFIERS.filter(name=>parts.includes(name)),key].join('+');
  return RESERVED.includes(result)?null:result;
 }
 // Emotions missing from the settings use the defaults; an empty text means no key.
 function safe(value){
  const result={},used=new Set();
  for(const [name]of EMOTIONS){
   const key=value&&typeof value==='object'&&typeof value[name]==='string'?parse(value[name]):DEFAULTS[name];
   result[name]=key&&!used.has(key)?key:'';used.add(key);
  }
  return result;
 }
 function fromEvent(event){
  const key=/^(?:Key([A-Z])|Digit(\d)|(F\d+))$/.exec(event.code)?.slice(1).find(Boolean)??(/^Numpad\d$/.test(event.code)?'num'+event.code.at(-1):null);
  if(!key)return null;
  return parse([event.ctrlKey&&'Control',event.altKey&&'Alt',event.shiftKey&&'Shift',event.metaKey&&'Command',key].filter(Boolean).join('+'));
 }
 function problem(keys,name,key){
  if(!key)return 'このキーは使えません。英数字・テンキーの数字・Fキーを1つだけ、または⌃・⌥・⇧・⌘のうち2つ以上と一緒に押してください。（⌘⇧Cはキャリブレーション用です）';
  const other=EMOTIONS.find(([item])=>item!==name&&keys[item]===key);
  return other?`「${other[1]}」で使っています。`:null;
 }
 const label=key=>key?key.split('+').map(part=>SYMBOLS[part]??part.replace('num','テンキー')).join(''):'なし';
 return {EMOTIONS,DEFAULTS,parse,safe,fromEvent,problem,blocksTyping,label};
});
