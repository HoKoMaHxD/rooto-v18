'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {PageInbox}=require('../src/pageInbox');
const {render}=require('../src/buttons');
const now=100000,actor='111111111111111111';
const page=(id,offset,count,extra={})=>({id,created:now,stamp:now,actor:null,kind:'turn',players:Array.from({length:count},(_,i)=>({number:String(offset+i),name:'Player '+(offset+i)})),actions:[],url:'https://discord.com/channels/g/c/'+id,...extra});
test('all 60 players across delayed pages plus a separate action message',()=>{
 const inbox=new PageInbox(),state={rev:0,linked:[actor]};
 inbox.receive(state,page('100',1,25,{actor}),now);
 inbox.receive(state,page('101',26,25,{created:now+5000,stamp:now+5000}),now+5000);
 inbox.receive(state,page('102',51,10,{created:now+6000,stamp:now+6000}),now+6000);
 inbox.receive(state,page('103',0,0,{kind:'missing',actions:['random','withdraw'],created:now+8000,stamp:now+8000}),now+8000);
 assert.equal(state.turn.players.length,60);assert.deepEqual(state.turn.actions,['random','withdraw']);
 const messages=render(state);assert.equal(messages.length,3);
 const buttons=messages.flatMap(m=>m.components.flatMap(r=>r.components));assert.equal(buttons.length,62);
 assert.equal(new Set(buttons.map(b=>b.custom_id)).size,62);assert.ok(state.links.p60.endsWith('/102'));assert.ok(state.links.random.endsWith('/103'));
 assert.equal(state.until,now+20000);
});
test('buffers pages observed before owner and accepts page 2 after page 3',()=>{
 const inbox=new PageInbox(),state={rev:0,linked:[actor]};
 inbox.receive(state,page('103',0,0,{kind:'missing',actions:['random','withdraw']}),now);
 inbox.receive(state,page('102',26,10),now);
 inbox.receive(state,page('100',1,10,{actor}),now);
 inbox.receive(state,page('101',11,15),now);
 assert.equal(state.turn.players.length,35);assert.equal(state.turn.actions.length,2);
 inbox.receive(state,page('101',11,15),now);assert.equal(state.turn.players.length,35);
});
test('does not merge pages across another owner or extend expiry',()=>{
 const inbox=new PageInbox(),state={rev:0,linked:[actor]};
 inbox.receive(state,page('100',1,10,{actor}),now);
 inbox.receive(state,page('105',1,10,{actor:'222222222222222222',created:now+1000}),now+1000);
 assert.equal(state.turn,null);
 assert.equal(inbox.receive(state,page('104',11,10),now+1001),false);
 inbox.receive(state,page('110',1,2,{actor,created:now+3000}),now+3000);
 assert.equal(state.turn.players.length,2);
});
