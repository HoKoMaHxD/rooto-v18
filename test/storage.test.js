'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {MongoStore}=require('../src/storage');
const {restoreAccounts}=require('../src/restore');
function fixture(){
 let doc=null,fail=false,closed=false;const writes=[];
 const collection={findOne:async()=>structuredClone(doc),replaceOne:async(filter,next,opts)=>{
   if(fail){fail=false;throw Error('temporary');}
   assert.equal(opts.upsert,true);assert.equal(opts.writeConcern.w,'majority');
   await new Promise(r=>setTimeout(r,2));doc=structuredClone(next);writes.push(doc.state.rev);return {acknowledged:true};
 }};
 const client={connect:async()=>{},db:()=>({collection:()=>collection}),close:async()=>{closed=true;}};
 return {store:new MongoStore({client,key:'guild:source'}),client,writes,fail:()=>{fail=true;},document:()=>doc,closed:()=>closed};
}
test('snapshots tokens and settings atomically, orders writes and reloads after restart',async()=>{
 const f=fixture();assert.equal(await f.store.connect(),null);
 const state={rev:1,linked:['a'],joinDelays:{a:250},autoJoin:false,enabled:false,setupLocations:[{id:'message',channel:'channel'}]};
 const tokens=new Map([['a','test-only-token']]);const first=f.store.save(state,tokens);
 state.rev=2;state.joinDelays.a=750;const second=f.store.save(state,tokens);tokens.clear();
 await Promise.all([first,second]);assert.deepEqual(f.writes,[1,2]);
 const restart=new MongoStore({client:f.client,key:'guild:source'});const doc=await restart.connect();
 assert.equal(doc.state.joinDelays.a,750);assert.equal(doc.state.autoJoin,false);assert.equal(doc.state.enabled,false);
 assert.deepEqual(doc.accounts,[{id:'a',token:'test-only-token'}]);assert.equal(doc.state.setupLocations[0].id,'message');
 await restart.close();assert.equal(f.closed(),true);
});
test('a failed write is reported and a later write can recover',async()=>{
 const f=fixture();await f.store.connect();f.fail();
 await assert.rejects(f.store.save({rev:1},new Map()));
 await assert.rejects(f.store.flush());
 await f.store.save({rev:2},new Map());await f.store.flush();assert.equal(f.document().state.rev,2);
});
test('database read failure does not silently initialize empty data',async()=>{
 const client={connect:async()=>{},db:()=>({collection:()=>({findOne:async()=>{throw Error('offline');}})})};
 const store=new MongoStore({client,key:'x'});await assert.rejects(store.connect());
});
test('restore preserves disabled accounts and credentials on transient login failure',async()=>{
 const accounts={tokens:new Map(),clients:new Map(),start:async function(tokens,delay,id){
  if(tokens[0]==='bad')throw Error('offline');
  const user=id||'new';this.clients.set(user,{});this.tokens.set(user,tokens[0]);
 }};
 const state={linked:['active'],joinDelays:{disabled:250}};
 const failed=await restoreAccounts(accounts,state,[{id:'active',token:'ok'},{id:'disabled',token:'ok2'},{id:'offline',token:'bad'}],['new-token']);
 assert.equal(failed,1);assert.deepEqual(state.linked,['active','new']);
 assert.equal(accounts.tokens.get('offline'),'bad');assert.equal(state.joinDelays.disabled,250);
});
