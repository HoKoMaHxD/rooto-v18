'use strict';
const test=require('node:test'),a=require('node:assert/strict');
const {deleteAccount}=require('../src/deleteAccount');
const {restoreAccounts}=require('../src/restore');
test('delete disconnects, cancels join, removes credentials and timings and blocks legacy env reimport',async()=>{
 const events=[];const accounts={tokens:new Map([['a','secret-test'],['b','keep-test']]),clients:new Map([['a',{removeAllListeners:()=>events.push('detach'),destroy:()=>events.push('destroy')}]]),cancelAccount:id=>events.push('cancel:'+id)};
 const state={rev:1,linked:['a','b'],joinDelays:{a:400,b:700},accountAutoJoin:{a:true,b:true},turn:{actor:'a'},parts:[{}],last:{id:'200'},until:Date.now()+10000};
 deleteAccount(state,accounts,'a');a.deepEqual(events,['cancel:a','detach','destroy']);
 a.equal(accounts.tokens.has('a'),false);a.equal(accounts.clients.has('a'),false);a.deepEqual(state.linked,['b']);a.deepEqual(state.joinDelays,{b:700});a.deepEqual(state.accountAutoJoin,{b:true});a.equal(state.turn,null);
 a.ok(!JSON.stringify(state).includes('secret-test'));
 let imported=false;accounts.start=async()=>{imported=true;};await restoreAccounts(accounts,state,[],['secret-test']);a.equal(imported,false);
 a.throws(()=>deleteAccount(state,accounts,'missing'));
});
