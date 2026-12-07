'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {publish,LINK_CHANNEL,CONTROL_CHANNEL}=require('../src/setupPanel');
test('setup routes panels separately, migrates old messages and reuses existing panels',async()=>{
 let seq=0;const channels=new Map();
 const client={channels:{fetch:async id=>channels.get(id)}};
 for(const id of ['old',LINK_CHANNEL,CONTROL_CHANNEL]){
  const store=new Map();
  const ch={id,guildId:'g',client,store,messages:{fetch:async id=>{if(!store.has(id))throw Object.assign(Error(),{code:10008});return store.get(id);},delete:async id=>store.delete(id)},send:async payload=>{const m={id:String(++seq),payload,edit:async p=>{m.payload=p;return m;}};store.set(m.id,m);return m;}};channels.set(id,ch);
 }
 const old=channels.get('old');const a=await old.send({}),b=await old.send({});
 const state={linked:[],setupChannel:'old',setupMessages:[a.id,b.id]};
 await publish(client,'g',state,{clients:new Map()},()=>{});
 assert.equal(old.store.size,0);assert.equal(channels.get(LINK_CHANNEL).store.size,1);assert.equal(channels.get(CONTROL_CHANNEL).store.size,1);
 assert.match([...channels.get(LINK_CHANNEL).store.values()][0].payload.embeds[0].title,/ربط/);
 assert.match([...channels.get(CONTROL_CHANNEL).store.values()][0].payload.embeds[0].title,/المركزية/);
 const ids=[...state.setupMessages];await publish(client,'g',state,{clients:new Map()},()=>{});assert.deepEqual(state.setupMessages,ids);
});
test('setup tolerates null saved slots and inaccessible obsolete channel',async()=>{
 const sent=[];const client={channels:{fetch:async id=>{
  if(id==='old')throw Object.assign(Error('private'),{code:50001});
  return {id,guildId:'g',messages:{},send:async()=>{sent.push(id);return {id:'new'+id};}};
 }}};
 const state={linked:[],setupLocations:[{id:'old-message',channel:'old'},null]};
 await publish(client,'g',state,{clients:new Map()},async()=>{});
 assert.deepEqual(sent,[LINK_CHANNEL,CONTROL_CHANNEL]);assert.ok(state.setupMessages.every(Boolean));
});
test('setup reports exact target and operation when sending is forbidden',async()=>{
 const client={channels:{fetch:async id=>({id,guildId:'g',messages:{},send:async()=>{throw Object.assign(Error('forbidden'),{code:50013});}})}};
 await assert.rejects(publish(client,'g',{linked:[]},{clients:new Map()},async()=>{}),e=>e.message.includes(LINK_CHANNEL)&&e.message.includes('صلاحيات')&&e.message.includes('نشر اللوحة'));
});
test('setup labels database failure separately from Discord permissions',async()=>{
 const client={channels:{fetch:async id=>({id,guildId:'g',messages:{},send:async()=>({id:'new'})})}};
 await assert.rejects(publish(client,'g',{linked:[]},{clients:new Map()},async()=>{throw Object.assign(Error('SECRET_URI'),{name:'MongoNetworkError'});}),e=>e.message.includes('MongoDB')&&!e.message.includes('SECRET_URI'));
});
test('delay input is milliseconds directly, with strict integer bounds',()=>{
 const {parseDelay,modal,panels}=require('../src/setupPanel');
 assert.equal(parseDelay('400'),400);assert.equal(parseDelay('٤٠٠'),400);
 assert.equal(parseDelay('0'),0);assert.equal(parseDelay('10000'),10000);
 for(const input of ['','-1','10001','0.4','Infinity','1e3'])assert.throws(()=>parseDelay(input));
 assert.throws(()=>modal('delay'),/القائمة/);
 const state={linked:['a'],joinDelays:{a:400}};
 const payload=panels(state,{clients:new Map([['a',{user:{id:'a',username:'A'}}]])});
 assert.match(payload[1].embeds[0].description,/400 ملي ثانية/);
});
test('the auto-choice switch shows the explicit opposite action and survives serialized settings',()=>{
 const {panels}=require('../src/setupPanel');
 for(const enabled of [true,false]){
  const state=JSON.parse(JSON.stringify({linked:[],autoChoice:enabled}));
  const panel=panels(state,{clients:new Map()})[1];
  const buttons=panel.components.flatMap(r=>r.components);
  assert.ok(buttons.some(b=>b.custom_id===(enabled?'control:choice_off':'control:choice_on')));
  assert.match(panel.embeds[0].description,enabled?/اختيار آخر 3 ثوانٍ: ✅ مفعّل/:/اختيار آخر 3 ثوانٍ: ⏸️ متوقف/);
 }
});
