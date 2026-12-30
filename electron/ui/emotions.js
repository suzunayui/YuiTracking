'use strict';
{
 let keys=EmotionKeys.safe(null),taken=[],available=[],active=null,capturing=null,paused=false;
 const rows=EmotionKeys.EMOTIONS.map(([name,label])=>{
  const show=document.createElement('button');show.textContent=label;show.dataset.emotion=name;show.disabled=true;
  // The renderer decides what is shown; the button only follows its answer.
  show.onclick=()=>send('toggleEmotion',{name});
  $('emotion-bar').append(show);
  const row=document.createElement('div'),text=document.createElement('span'),change=document.createElement('button'),clear=document.createElement('button');
  row.className='emotion-key';text.textContent=label;change.dataset.emotionKey=name;
  change.setAttribute('aria-label',label+'のキーを変更');
  change.title='押してから、使いたいキーを押します。\n英数字・テンキーの数字・Fキーを1つだけ、または⌃・⌥・⇧・⌘のうち2つ以上と一緒に選べます。\nEsc：やめる';
  clear.textContent='×';clear.setAttribute('aria-label',label+'のキーをなくす');clear.title='キーをなくします。画面のボタンは使えます。';
  change.onclick=()=>{if(capturing!==name)begin(name);};
  change.onkeydown=event=>{
   if(capturing!==name)return;
   event.preventDefault();event.stopPropagation();
   if(['Control','Alt','Shift','Meta'].includes(event.key))return;
   if(event.key==='Escape')return void end();
   const key=EmotionKeys.fromEvent(event),problem=EmotionKeys.problem(keys,name,key);
   if(problem)note(problem);else end({...keys,[name]:key});
  };
  change.onblur=()=>{if(capturing===name)end();};
  clear.onclick=()=>apply({...keys,[name]:''});
  row.append(text,change,clear);$('emotion-keys').append(row);
  return {name,show,change,clear};
 });
 const pause=document.createElement('button');pause.id='emotion-pause';
 pause.title='オンの間、表情のキーがすべて効かなくなります。\nチャットなどに文字を打つ前に押してください。画面の表情ボタンは使えます。';
 pause.onclick=()=>{paused=!paused;apply();};
 $('emotion-bar').append(pause);
 function note(text){$('emotion-key-note').textContent=text;}
 function render(){
  pause.textContent=paused?'表情のキー：停止中':'表情のキーを一時停止';pause.setAttribute('aria-pressed',paused);
  const typing=EmotionKeys.EMOTIONS.filter(([name])=>EmotionKeys.blocksTyping(keys[name])).map(([,label])=>label);
  $('emotion-key-hint').textContent=typing.length?`${typing.join('・')}のキーは、使っている間ほかのアプリで打てなくなります。打つ前に「表情のキーを一時停止」を押してください。`:'';
  for(const {name,show,change,clear}of rows){
   show.disabled=!available.includes(name);show.setAttribute('aria-pressed',active===name);
   show.title='この表情にします。もう一度押すと戻ります。'+(keys[name]&&!taken.includes(name)?`\nキー：${EmotionKeys.label(keys[name])}（ほかのアプリを使っていても効きます）`:'');
   change.textContent=capturing===name?'キーを押してください':EmotionKeys.label(keys[name]);clear.disabled=!keys[name];
  }
 }
 // The present keys must reach this window while a new one is being chosen.
 async function begin(name){capturing=name;note('');render();try{await host.emotionKeys({off:true});}catch(error){showError(error);}}
 function end(next=null){capturing=null;return apply(next);}
 async function apply(next){
  try{
   const result=await host.emotionKeys({off:paused,...(next?{keys:next}:{})});
   if(capturing)return;
   keys=result.keys;taken=result.taken;
   const names=EmotionKeys.EMOTIONS.filter(([name])=>taken.includes(name)).map(([,label])=>label);
   note(names.length?`ほかのアプリが使っているキーがあります：${names.join('、')}。別のキーに変えてください。`:'');
  }catch(error){showError(error);}
  render();
 }
 host.onEvent(message=>{if(message.type==='emotions'){available=message.available;active=message.active;if(capturing)render();else apply();}});
 render();apply();
}
