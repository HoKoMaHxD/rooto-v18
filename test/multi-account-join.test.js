'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const {performance}=require('node:perf_hooks');
const Handler=require('discord.js-selfbot-v13/src/rest/RequestHandler');
const {Events}=require('discord.js-selfbot-v13/src/util/Constants');
const {Accounts}=require('../src/accounts');
const {ARENA}=require('../src/turn');
const {joinMessage,joinOutcome}=require('../src/join-message');

function fixture(ids=['a','b','c'],transport) {
  const accounts=new Accounts('room',()=>{}),sent=[],handlers=new Map();
  const lobby={id:'200',author:{id:ARENA,bot:true},guildId:'guild',channelId:'room',
    applicationId:'arena-app',flags:64,createdTimestamp:Date.now(),receivedAt:Date.now(),receivedMono:performance.now(),
    rouletteVerified:true,components:[{type:1,components:[{type:2,style:1,custom_id:'original-join',label:'دخول'}]}]};
  for(const id of ids){
    const client=new EventEmitter();client.options={retryLimit:0,restTimeOffset:0};client.sessionId='session-'+id;
    client.balance=0;client.incrementMaxListeners=()=>client.balance++;client.decrementMaxListeners=()=>client.balance--;
    client.channels={cache:new Map(),fetch:()=>{throw Error('Unexpected per-account REST fetch');}};
    const handler=new Handler({client,globalRemaining:50,globalReset:Date.now()+1000,globalLimit:50});
    handlers.set(id,handler);
    client.api={interactions:{post:options=>handler.push({options,retries:0,method:'post',path:'/interactions',route:'/interactions',make:async()=>{
      sent.push({id,data:options.data});
      if(transport)await transport(id,options,client);
      else client.emit(Events.MESSAGE_CREATE,{id:'reply-'+id,nonce:options.data.nonce,content:'تم تسجيل دخولك بنجاح'});
      return new Response(null,{status:204});
    }})}};
    accounts.clients.set(id,client);
  }
  accounts.verifiedLobbies.add(lobby.id);
  const state={linked:ids,channel:'control',joinDelays:{}};
  return {accounts,handlers,lobby,state,sent};
}

test('first verified lobby dispatches all accounts with empty caches and account-specific sessions',async()=>{
  const f=fixture();let report;
  const pending=f.accounts.joinAll(f.state,async text=>{report=text;},f.lobby.id,true,f.lobby);
  assert.deepEqual(f.sent.map(x=>x.id),['a','b','c']);
  for(const {id,data} of f.sent){
    assert.equal(data.session_id,'session-'+id);assert.equal(data.message_id,f.lobby.id);
    assert.equal(data.guild_id,'guild');assert.equal(data.channel_id,'room');
    assert.equal(data.application_id,'arena-app');assert.equal(data.message_flags,64);
    assert.equal(data.data.custom_id,'original-join');
  }
  assert.equal(new Set(f.sent.map(x=>x.data.nonce)).size,3);
  await pending;
  assert.equal((report.match(/✅/g)||[]).length,3);assert.match(report,/رد HTTP: 204/);
  for(const client of f.accounts.clients.values())assert.equal(client.balance,0);
});

test('one held account response does not block other account dispatch or confirmation',async()=>{
  let release;const hold=new Promise(resolve=>{release=resolve;});
  const f=fixture(['a','b'],async(id,options,client)=>{
    if(id==='a')await hold;
    client.emit(Events.MESSAGE_CREATE,{id:'reply-'+id,nonce:options.data.nonce,content:'تم تسجيل دخولك بنجاح'});
  });
  const pending=f.accounts.joinAll(f.state,async()=>{},f.lobby.id,true,f.lobby);
  assert.deepEqual(f.sent.map(x=>x.id),['a','b']);
  await new Promise(setImmediate);
  assert.equal(f.accounts.clients.get('b').balance,0);
  assert.equal(f.accounts.clients.get('a').balance,1);
  release();await pending;
});

test('per-account delay shares the same origin and the zero account is sent first',async()=>{
  const f=fixture(['delayed','zero']);f.state.joinDelays.delayed=35;
  const pending=f.accounts.joinAll(f.state,async()=>{},f.lobby.id,true,f.lobby);
  assert.deepEqual(f.sent.map(x=>x.id),['zero']);await pending;
  assert.deepEqual(f.sent.map(x=>x.id),['zero','delayed']);
  assert.ok(f.accounts.joinMetrics.get('delayed').dispatched-f.lobby.receivedMono>=30);
});

test('stopping one queued account cancels its real REST request but preserves the other',async()=>{
  const f=fixture(['a','b']);await f.handlers.get('a').queue.wait();let report;
  const pending=f.accounts.joinAll(f.state,async text=>{report=text;},f.lobby.id,true,f.lobby);
  assert.deepEqual(f.sent.map(x=>x.id),['b']);
  f.accounts.cancelAccount('a');f.handlers.get('a').queue.shift();await pending;
  assert.deepEqual(f.sent.map(x=>x.id),['b']);assert.match(report,/<@a>: أُلغي قبل الإرسال/);
  assert.match(report,/<@b>: ✅/);assert.equal(f.accounts.clients.get('a').balance,0);
});

test('closing or deleting a lobby cancels unsent accounts including queued REST requests',async()=>{
  for(const action of ['close','delete']){
    const f=fixture(['a']);f.accounts.rememberLobby(f.lobby);await f.handlers.get('a').queue.wait();
    const pending=f.accounts.joinAll(f.state,async()=>{},f.lobby.id,true,f.lobby);
    if(action==='close')f.accounts.rememberLobby({...f.lobby,editedTimestamp:Date.now()+1,components:[]});
    else f.accounts.removeLobby(f.lobby.id);
    f.handlers.get('a').queue.shift();await pending;assert.deepEqual(f.sent,[]);
  }
});

test('stopping all cancels a long configured wait promptly',async()=>{
  const f=fixture(['a']);f.state.joinDelays.a=10000;
  const pending=f.accounts.joinAll(f.state,async()=>{},f.lobby.id,true,f.lobby);
  const signal=f.accounts.joinRun.controllers.get('a').signal;
  f.accounts.cancelJoin();assert.equal(signal.aborted,true);await pending;
  assert.deepEqual(f.sent,[]);assert.equal(f.accounts.joinRun,null);
});

test('reported dispatch time includes the actual REST queue wait',async()=>{
  const f=fixture(['a']);await f.handlers.get('a').queue.wait();
  const pending=f.accounts.joinAll(f.state,async()=>{},f.lobby.id,true,f.lobby);
  const metrics=f.accounts.joinMetrics.get('a');assert.ok(Number.isFinite(metrics.queued));
  assert.equal(metrics.dispatched,undefined);
  await new Promise(resolve=>setTimeout(resolve,20));f.handlers.get('a').queue.shift();await pending;
  assert.ok(metrics.dispatched-metrics.queued>=15);assert.equal(metrics.http,204);
});

test('HTTP success or unrelated text never becomes a fabricated successful registration',async()=>{
  const f=fixture(['a'],async(id,options,client)=>{
    client.emit(Events.MESSAGE_CREATE,{id:'reply',nonce:options.data.nonce,content:'انتظر'});
  });
  let report;await f.accounts.joinAll(f.state,async text=>{report=text;},f.lobby.id,true,f.lobby);
  assert.doesNotMatch(report,/✅/);assert.match(report,/لم يصل تأكيد التسجيل/);
  assert.equal(joinOutcome({...f.lobby,content:'تم تسجيل دخولك بنجاح'},f.lobby),'unknown');
  assert.equal(joinOutcome({id:'reply',content:'التسجيل مغلق'},f.lobby),'closed');
});

test('a known closed lobby does not fall back to an older open account cache',async()=>{
  const f=fixture(['a']);f.accounts.rememberLobby({...f.lobby,components:[]});
  let report;await f.accounts.joinAll(f.state,async text=>{report=text;},f.lobby.id,true,f.lobby);
  assert.deepEqual(f.sent,[]);assert.match(report,/زر التسجيل مغلق/);
});

test('disabled accounts and duplicate observers cannot add extra automatic requests',async()=>{
  const f=fixture();f.state.accountAutoJoin={b:false};
  let complete;const report=new Promise(resolve=>{complete=resolve;});
  assert.equal(f.accounts.autoJoin(f.lobby,f.state,async()=>complete()),true);
  assert.equal(f.accounts.autoJoin(f.lobby,f.state,async()=>{}),false);
  await report;assert.deepEqual(f.sent.map(x=>x.id),['a','c']);
});

test('observed +r authorizes lobby synchronously without a history request',()=>{
  const f=fixture();f.accounts.verifiedLobbies.clear();
  f.accounts.commandHistory.set('100',{id:'100',author:{id:'human'},content:'+r',createdTimestamp:f.lobby.createdTimestamp-1});
  assert.equal(f.accounts.verifyLobby({messages:{fetch:()=>assert.fail('REST history should not be needed')}},f.lobby),true);
  assert.equal(joinMessage(f.accounts.clients.get('a'),{...f.lobby,guildId:null}),null);
});

test('observed +روليت verifies locally and automatically dispatches every enabled account once',async()=>{
  const f=fixture();f.accounts.verifiedLobbies.clear();
  f.accounts.commandHistory.set('100',{id:'100',author:{id:'admin',bot:false},content:'+روليت',createdTimestamp:f.lobby.createdTimestamp-1});
  const verified=f.accounts.verifyLobby({messages:{fetch:()=>assert.fail('No history GET expected')}},f.lobby);
  assert.equal(verified,true);
  let complete;const done=new Promise(resolve=>{complete=resolve;});
  const message={...f.lobby,rouletteVerified:verified};
  assert.equal(f.accounts.autoJoin(message,f.state,async()=>complete()),true);
  assert.equal(f.accounts.autoJoin(message,f.state,async()=>{}),false);
  assert.deepEqual(f.sent.map(x=>x.id),['a','b','c']);await done;
});
