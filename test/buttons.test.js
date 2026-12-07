'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {render,sync}=require('../src/buttons');
const {importTurn,change}=require('../src/turn');
const mk=(n,id='101',start=1)=>({id,actor:'abc',url:'https://discord.com/channels/1/2/'+id,stamp:1000,kind:'turn',actions:['random','withdraw'],players:Array.from({length:n},(_,i)=>({number:String(start+i),name:'لاعب '+(start+i)}))});
for(const [count,num] of [[1,1],[20,1],[21,2],[40,2],[41,3],[60,3],[61,4]]){
 test(count+' لاعب: '+num+' رسائل، بلا تكرار',()=>{
   const s={turn:mk(count),rev:5},msgs=render(s);
   assert.equal(msgs.length,num);
   const all=msgs.flatMap(m=>m.components.flatMap(r=>r.components));
   assert.equal(all.length,count+2);assert.equal(new Set(all.map(b=>b.custom_id)).size,all.length);
   assert.deepEqual(all.slice(-2).map(b=>b.custom_id),['select:5:random','select:5:withdraw']);
   for(const m of msgs){assert.ok(m.components.length<=5);for(const r of m.components)assert.ok(r.components.length<=5);}
   assert.ok(all.every(b=>b.type===2&&b.style===2));
 });
}
test('ضم صفحات الدور واختيار لاعب من الرسالة الثالثة ورفض الدور القديم',()=>{
 const s={rev:0};importTurn(s,mk(20));importTurn(s,mk(20,'102',21),true);importTurn(s,mk(9,'103',41),true);
 const rev=s.rev;change(s,rev,'p48');assert.match(s.pick,/48/);assert.ok(s.pickUrl.endsWith('/103'));assert.throws(()=>change(s,rev,'p1'));
 const edited=mk(8,'103',42);edited.stamp++;importTurn(s,edited);
 assert.equal(s.turn.players.length,48);assert.ok(!s.turn.players.some(p=>p.number==='41'));
 assert.throws(()=>importTurn(s,{...mk(1,'104'),actor:'other'},true));
});
test('النشر يعدل رسائل الدور ويحذف الزائد ويمسح رسائل اللعب فقط عند النهاية',async()=>{
 const store=new Map();let id=0;const missing=()=>Object.assign(Error(),{code:10008});
 const channel={send:async body=>{store.set(String(++id),body);return {id:String(id)};},messages:{
   edit:async(k,v)=>{if(!store.has(k))throw missing();store.set(k,v);},delete:async k=>{if(!store.delete(k))throw missing();}
 }};
 const s={turn:mk(48),rev:1},save=()=>{};
 await sync(channel,s,save);assert.equal(store.size,3);const first=s.panel;
 await sync(channel,s,save);assert.equal(id,3);
 store.delete(s.slots[1].id);await sync(channel,s,save);assert.equal(store.size,3);assert.equal(s.panel,first);
 s.turn=mk(23);await sync(channel,s,save);assert.equal(store.size,2);
 store.set('setup',{control:true});store.set('central',{control:true});
 s.turn=null;await sync(channel,s,save);assert.deepEqual([...store.keys()],['setup','central']);assert.equal(s.panel,null);assert.deepEqual(s.slots,[]);
 s.turn=mk(2,'200');await sync(channel,s,save);assert.equal(store.size,3);
});
test('لا ينشر رسالة انتظار أو إعلان الجولة الأخيرة',()=>{
 assert.deepEqual(render({rev:0}),[]);
 assert.deepEqual(render({turn:{kind:'final'},rev:1}),[]);
});
