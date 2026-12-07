'use strict';
const test=require('node:test'),a=require('node:assert/strict');
const {Accounts}=require('../src/accounts');
const {ARENA}=require('../src/turn');
const make=()=>({id:'200',createdTimestamp:Date.now(),receivedAt:Date.now(),author:{id:ARENA,bot:true},components:[{components:[{customId:'join',toJSON:()=>({type:2,custom_id:'join',label:'دخول'})}]}]});
test('cached automatic entry needs no REST fetches and does not wait for earlier account response',async()=>{
 const accounts=new Accounts('c',()=>{}),lobby=make(),calls=[];accounts.verifiedLobbies.add(lobby.id);
 let release;const slow=new Promise(resolve=>{release=resolve;});
 for(const id of ['a','b']){
  const message={...lobby,clickButton:()=>{calls.push(id);return id==='a'?slow:Promise.resolve();}};
  const channel={messages:{cache:new Map([[lobby.id,message]]),fetch:()=>{throw Error('unnecessary message fetch');}}};
  accounts.clients.set(id,{channels:{cache:new Map([['c',channel]]),fetch:()=>{throw Error('unnecessary channel fetch');}}});
 }
 const task=accounts.joinAll({linked:['a','b'],joinDelays:{a:0,b:0}},async()=>{},lobby.id,true,lobby);
 a.deepEqual(calls,['a','b']);release();await task;
});
test('concurrent observers share a single history lookup',async()=>{
 const accounts=new Accounts('c',()=>{});let requests=0,release;
 accounts.isRouletteLobby=async()=>{requests++;return new Promise(r=>{release=r;});};
 const lobby=make();const first=accounts.verifyLobby({},lobby),second=accounts.verifyLobby({},lobby);
 a.equal(requests,1);release(true);a.equal(await first,true);a.equal(await second,true);
 a.equal(await accounts.verifyLobby({},lobby),true);a.equal(requests,1);
});
test('observed roulette command avoids REST history; other game commands still reject',async()=>{
 const accounts=new Accounts('c',()=>{}),lobby=make();
 const channel={messages:{fetch:()=>{throw Error('unnecessary history fetch');}}};
 accounts.commandHistory.set('100',{id:'100',createdTimestamp:lobby.createdTimestamp-1,author:{id:'u',bot:false},content:'+R'});
 a.equal(await accounts.verifyLobby(channel,lobby),true);
 accounts.commandHistory.set('250',{id:'250',createdTimestamp:lobby.createdTimestamp,author:{id:'u',bot:false},content:'+chairs'});
 a.equal(await accounts.verifyLobby(channel,{...lobby,id:'300'}),false);
});
