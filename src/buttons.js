'use strict';
const {escapeMarkdown}=require('discord.js');
const {choices}=require('./turn');
const {randomBytes}=require('node:crypto');
const perMessage=20;
const row=components=>({type:1,components});
const button=(rev,v,label)=>({type:2,style:2,custom_id:'select:'+rev+':'+v,label});
function shortLabel(label){
  const cut=label.slice(0,80);
  return cut.replace(/[\uD800-\uDBFF]$/,'');
}
function render(state){
  const t=state.turn;
  if(!t||!['turn','missing'].includes(t.kind))return [];
  let description='بانتظار دور أحد الحسابات المتصلة. التحديث تلقائي من أرينا.';
  if(t){
    description=t.actor?'الدور على <@'+t.actor+'>':'صاحب الدور غير مذكور في الرسالة.';
    if(state.until)description+='\nينتهي الاختيار <t:'+Math.ceil(state.until/1000)+':R>.';
    if(t.kind==='final')description='الجولة القادمة هي الأخيرة. ننتظر إعلان الفائز.';
    if(t.kind==='missing')description+='\nشارك الرسالة التي تحتوي أسماء اللاعبين وأرقامهم.';
    if(state.pick)description+='\n'+(state.turnFallback?.kind==='automatic'?'اختيار تلقائي':'اختيار المتحكم')+': **'+escapeMarkdown(state.pick)+'**';
    else description+=state.autoChoice===false?'\nالاختيار التلقائي بآخر 3 ثوانٍ متوقف.':'\nآخر 3 ثوانٍ دون ضغط يدوي: طرد عشوائي، أو انسحاب إذا لم يتوفر.';
    description+='\n[فتح رسالة أرينا الأصلية]('+(state.pickUrl||t.url)+')';
  }
  const messages=[{embeds:[{title:'روليت أرينا',color:0x754598,description}],components:[],allowedMentions:{parse:[]}}];
  if(t?.kind!=='turn')return messages;
  const items=choices(t,true);
  const playerCount=items.filter(x=>/^p\d+$/.test(x.value)).length;
  for(let offset=0;offset<playerCount;offset+=perMessage){
    if(offset)messages.push({components:[],allowedMentions:{parse:[]}});
    const current=messages.at(-1), slice=items.slice(offset,Math.min(offset+perMessage,playerCount));
    for(let n=0;n<slice.length;n+=5){
      current.components.push(row(slice.slice(n,n+5).map(x=>({...button(state.rev,x.value,shortLabel(x.label)),disabled:!!x.disabled,...(x.emoji?{emoji:x.emoji}:{})}))));
    }
  }
  const actions=items.slice(playerCount);
  for(let n=0;n<actions.length;n+=5){
    if(messages.at(-1).components.length===5)messages.push({components:[],allowedMentions:{parse:[]}});
    messages.at(-1).components.push(row(actions.slice(n,n+5).map(x=>({...button(state.rev,x.value,shortLabel(x.label)),disabled:!!x.disabled,...(x.emoji?{emoji:x.emoji}:{})}))));
  }
  if(state.pick||state.enabled===false)for(const message of messages)for(const row of message.components)for(const button of row.components)button.disabled=true;
  return messages;
}
async function remove(ch,id){
  if(!id)return;
  try{await ch.messages.delete(id);}catch(e){if(Number(e.code)!==10008)throw e;}
}
async function sync(ch,s,save){
  const bodies=render(s);
  s.slots??=s.panel?[{id:s.panel}]:[];
  // Persist the desired turn and send nonces before network calls for safe retries.
  while(s.slots.length<bodies.length)s.slots.push({id:null,nonce:randomBytes(12).toString('hex')});
  await save(s);
  for(const [n,body] of bodies.entries()){
    const slot=s.slots[n];
    if(slot.id){
      try{await ch.messages.edit(slot.id,{...body,embeds:body.embeds||[]});continue;}
      catch(e){if(Number(e.code)!==10008)throw e;}
      // Restore this page and every following page in the original message order.
      for(const old of s.slots.slice(n)){await remove(ch,old.id);old.id=null;old.nonce=randomBytes(12).toString('hex');}
      await save(s);
    }
    const message=await ch.send({...body,nonce:slot.nonce,enforceNonce:true});
    slot.id=message.id;if(!n)s.panel=slot.id;await save(s);
  }
  while(s.slots.length>bodies.length){await remove(ch,s.slots.at(-1).id);s.slots.pop();await save(s);}
  s.panel=s.slots[0]?.id||null;await save(s);
}
module.exports={render,sync,remove};
