'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {parse,choices,ARENA}=require('../src/turn');
const {render}=require('../src/buttons');
const {Accounts}=require('../src/accounts');
const context={guildId:'g',channelId:'c',source:'c'};
const make=components=>({id:'100',author:{id:ARENA},content:'<@111111111111111111>',createdTimestamp:Date.now(),components:[{type:1,components}]});
test('last three: both opponents survive parsing even with a custom number emoji',()=>{
 const turn=parse(make([{type:2,custom_id:'kick1',label:'1 Ali'},{type:2,custom_id:'kick2',label:'Sami',emoji:{id:'123456789012345678',name:'arena_two'}}]),context);
 const buttons=render({turn,rev:1}).flatMap(m=>m.components.flatMap(r=>r.components));
 assert.equal(buttons.length,2);assert.equal(buttons[1].label,'Sami');assert.equal(buttons[1].emoji.name,'arena_two');
});
test('shop buttons only exist when provided by Arena and keep their labels',()=>{
 const buttons=[{type:2,custom_id:'kick',label:'1 Ali'},{type:2,custom_id:'reveal',label:'الكشف'},{type:2,custom_id:'grenade',label:'قنبلة يدوية'}];
 const turn=parse(make(buttons),context);
 assert.deepEqual(choices(turn).map(x=>x.label),['1 Ali','الكشف','قنبلة يدوية']);
 assert.ok(turn.actions.every(x=>x.startsWith('e')));
 assert.equal(choices(parse(make([buttons[0]]),context)).length,1);
 assert.equal(choices(parse(make([buttons[0],{...buttons[1],disabled:true}]),context)).length,1);
});
test('automatic join pins lobby id and deduplicates observer events',async()=>{
 const accounts=new Accounts('c',()=>{});accounts.isRouletteLobby=async()=>true;accounts.clients.set('a',{});
 const calls=[];accounts.joinAll=async(s,r,id)=>calls.push(id);
 const state={linked:['a'],channel:'control'};
 const message={...make([{type:2,label:'دخول',custom_id:'join'}]),rouletteVerified:true};
 assert.equal(accounts.autoJoin(message,state,async()=>{}),true);
 assert.equal(accounts.autoJoin(message,state,async()=>{}),false);
 assert.deepEqual(calls,['100']);
 assert.equal(accounts.autoJoin({...message,id:'101'},{...state,autoJoin:false},async()=>{}),false);
 assert.equal(accounts.autoJoin({...message,id:'101'},{...state,enabled:false},async()=>{}),false);
});
test('execute forwards a shop button to its original custom id',async()=>{
 const calls=[];const raw={type:2,style:1,custom_id:'original-reveal',label:'الكشف'};
 const message={...make([raw]),guildId:'g',channelId:'c',embeds:[],components:[{components:[{customId:raw.custom_id,toJSON:()=>raw}],toJSON:()=>({type:1,components:[raw]})}],clickButton:async id=>calls.push(id)};
 const turn=parse(make([raw]),context);const accounts=new Accounts('c',()=>{});accounts.isRouletteLobby=async()=>true;
 accounts.clients.set(turn.actor,{channels:{fetch:async()=>({messages:{fetch:async()=>message}})}});
 await accounts.execute({turn,until:Date.now()+20000},turn.actions[0]);
 assert.deepEqual(calls,['original-reveal']);
});
test('screenshot case: show disabled 6, 7 and random alongside active 15, 21 and withdrawal',()=>{
 const data=make([
  {type:2,label:'6 EL KABEeR',disabled:true},
  {type:2,label:'7 RaY',disabled:true},
  {type:2,label:'15 SIREeNO'}, {type:2,label:'21 PEACE'},
  {type:2,label:'طرد عشوائي',disabled:true},{type:2,label:'انسحاب'}
 ]);
 const turn=parse(data,context);
 const buttons=render({turn,rev:1}).flatMap(m=>m.components.flatMap(r=>r.components));
 assert.deepEqual(buttons.map(x=>x.label),['6 EL KABEeR','7 RaY','15 SIREeNO','21 PEACE','انسحاب','طرد عشوائي']);
 assert.equal(buttons.filter(x=>x.disabled).length,3);
 assert.deepEqual(choices(turn).map(x=>x.value),['p15','p21','withdraw']);
});
