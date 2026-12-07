'use strict';
const test=require('node:test'),a=require('node:assert/strict');
const {setAll,setAccount}=require('../src/switches');
const {panels}=require('../src/setupPanel');
test('combined switches update control and auto-join together, preserving timings',()=>{
 const cancelled=[];const accounts={tokens:new Map([['a','x'],['b','y']]),clients:new Map(),cancelJoin:()=>cancelled.push('all'),cancelAccount:id=>cancelled.push(id)};
 const state={linked:['a'],autoJoin:false,accountAutoJoin:{b:false},joinDelays:{a:400,b:700}};
 setAll(state,accounts,true);a.deepEqual(state.linked,['a','b']);a.equal(state.autoJoin,true);a.equal(state.accountAutoJoin.b,true);
 setAll(state,accounts,false);a.equal(state.enabled,false);a.deepEqual(state.linked,[]);a.equal(state.autoJoin,false);
 setAccount(state,accounts,'a',true);a.deepEqual(state.linked,['a']);a.equal(state.autoJoin,true);a.equal(state.enabled,true);a.equal(state.accountAutoJoin.b,false);
 setAccount(state,accounts,'a',false);a.deepEqual(state.linked,[]);a.equal(state.accountAutoJoin.a,false);a.ok(cancelled.includes('a'));
 a.deepEqual(state.joinDelays,{a:400,b:700});a.equal(accounts.tokens.size,2);
 const ids=panels(state,accounts).flatMap(p=>p.components.flatMap(r=>r.components.map(b=>b.custom_id)));
 a.ok(!ids.some(id=>id==='control:auto'||id.includes('account_auto')));
});
