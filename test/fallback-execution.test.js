'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {Accounts}=require('../src/accounts');const {ARENA}=require('../src/turn');
const actor='111111111111111111';
function fixture({randomDisabled=false,withdrawDisabled=false,owner=actor,click}={}){
  const calls=[];
  const components=[{type:2,style:1,custom_id:'rand',label:'طرد عشوائي',disabled:randomDisabled},
    {type:2,style:1,custom_id:'quit',label:'انسحاب',disabled:withdrawDisabled}];
  const message={id:'101',author:{id:ARENA},content:'الدور على <@'+owner+'>',guildId:'g',channelId:'c',createdTimestamp:Date.now(),embeds:[],
    components:[{components:components.map(data=>({customId:data.custom_id,disabled:data.disabled,toJSON:()=>data})),toJSON:()=>({type:1,components})}],
    clickButton:async(id,options)=>{calls.push(id);options.onDispatch?.();if(click)await click();}};
  const accounts=new Accounts('c',()=>{}),messages=new Map([['101',message]]);
  accounts.clients.set(actor,{channels:{fetch:async()=>({messages:{fetch:async id=>messages.get(id)}})}});
  const turn={id:'101',actor,kind:'turn',actions:['random','withdraw'],players:[],url:'https://discord.com/channels/g/c/101'};
  const state={turn,parts:[turn],until:Date.now()+20000,links:{random:turn.url,withdraw:turn.url}};
  const options={signal:new AbortController().signal,guard:()=>true};
  return {accounts,state,options,message,messages,calls};
}
test('uses the original random button when both buttons are available',async()=>{
  const f=fixture();const r=await f.accounts.executeFallback(f.state,f.options);assert.equal(r.value,'random');assert.deepEqual(f.calls,['rand']);
});
test('freshly disabled random falls back to the original withdrawal button',async()=>{
  const f=fixture({randomDisabled:true});const r=await f.accounts.executeFallback(f.state,f.options);assert.equal(r.value,'withdraw');assert.deepEqual(f.calls,['quit']);
});
test('both disabled buttons produce no click and an unavailable result',async()=>{
  const f=fixture({randomDisabled:true,withdrawDisabled:true});await assert.rejects(f.accounts.executeFallback(f.state,f.options),{code:'ARENA_CHOICE_UNAVAILABLE'});assert.deepEqual(f.calls,[]);
});
test('a failed or uncertain random request never causes an additional withdrawal request',async()=>{
  const f=fixture({click:async()=>{throw Error('unknown result');}});await assert.rejects(f.accounts.executeFallback(f.state,f.options));assert.deepEqual(f.calls,['rand']);
});
test('changed owner and invalidated turn guard both prevent automatic clicks',async()=>{
  const f=fixture({owner:'222222222222222222'});await assert.rejects(f.accounts.executeFallback(f.state,f.options));assert.deepEqual(f.calls,[]);
  const g=fixture();g.options.guard=()=>false;await assert.rejects(g.accounts.executeFallback(g.state,g.options));assert.deepEqual(g.calls,[]);
});
test('a controls-only page requires a fresh matching owner on its separate anchor page',async()=>{
  const f=fixture();const anchor={...f.message,id:'100',content:'الدور على <@222222222222222222>'};f.messages.set('100',anchor);
  f.message.content='اختر';f.state.parts=[{...f.state.turn,id:'100'}, {...f.state.turn,actor:null}];
  await assert.rejects(f.accounts.executeFallback(f.state,f.options));assert.deepEqual(f.calls,[]);
});
