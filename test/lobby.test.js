'use strict';
const test=require('node:test'),a=require('node:assert/strict');
const {isRouletteLobby,isRouletteCommand}=require('../src/lobby');
const {ARENA}=require('../src/turn');
const {Accounts}=require('../src/accounts');
const now=Date.now();
const lobby={id:'200',author:{id:ARENA,bot:true},createdTimestamp:now,components:[{components:[{type:2,label:'دخول'}]}]};
const command=(content,id='100')=>({id,author:{id:'human',bot:false},content,createdTimestamp:now-1000});
const channel=items=>({messages:{fetch:async()=>new Map(items.map(m=>[m.id,m]))}});
test('Arabic and Latin roulette aliases immediately preceding an Arena lobby authorize joining',async()=>{
 for(const text of ['+روليت',' +روليت ','+r','+R',' +R '])a.equal(await isRouletteLobby(channel([command(text)]),lobby,now),true);
 for(const text of ['+chairs','+r other','+روليت ثاني','+روليتات','+roulette','hello'])a.equal(await isRouletteLobby(channel([command(text)]),lobby,now),false);
 a.equal(await isRouletteLobby(channel([command('+r'),command('+chairs','150')]),lobby,now),false);
 a.equal(await isRouletteLobby(channel([command('+r')]),{...lobby,author:{id:'fake'}},now),false);
 a.equal(await isRouletteLobby(channel([{...command('+r'),createdTimestamp:now-60000}]),lobby,now),false);
 a.equal(await isRouletteLobby(channel([command('+r'),{...lobby,id:'180'}]),lobby,now),false);
 a.equal(await isRouletteLobby(channel([]),lobby,now),false);
});
test('warmup and lobby verification share the same strict roulette aliases',()=>{
 for(const text of ['+روليت',' +روليت ','+r','+R'])a.equal(isRouletteCommand(text),true);
 for(const text of ['+كراسي','+روليتات','+روليت 123','روليت','+roulette'])a.equal(isRouletteCommand(text),false);
});
test('Arabic roulette commands do not authorize a newer different game or stale registration',async()=>{
 a.equal(await isRouletteLobby(channel([command('+روليت'),command('+كراسي','150')]),lobby,now),false);
 a.equal(await isRouletteLobby(channel([{...command('+روليت'),createdTimestamp:now-31000}]),lobby,now),false);
 a.equal(await isRouletteLobby(channel([command('+روليت'),{...lobby,id:'180'}]),lobby,now),false);
});
test('manual joins also refuse other games without clicking',async()=>{
 const accounts=new Accounts('c',()=>{});let clicks=0;
 const live={...lobby,clickButton:async()=>clicks++};
 accounts.clients.set('a',{channels:{fetch:async()=>({messages:{fetch:async arg=>arg.before?new Map([['100',command('+chairs')]]):new Map([['200',live]])}})}});
 await a.rejects(accounts.joinAll({linked:['a']},async()=>{}));a.equal(clicks,0);
});
test('automatic join honors individual switches and stop cancels delayed requests',async()=>{
 const accounts=new Accounts('c',()=>{});accounts.isRouletteLobby=async()=>true;
 let current={linked:['a','b','c'],accountAutoJoin:{b:false},joinDelays:{c:25}};
 accounts.getState=()=>current;const clicks=[];
 for(const id of ['a','b','c']){
  const message={...lobby,components:[{components:[{customId:'join',toJSON:()=>({type:2,label:'دخول'})}]}],clickButton:async()=>clicks.push(id)};
  accounts.clients.set(id,{channels:{fetch:async()=>({messages:{fetch:async arg=>typeof arg==='object'?new Map([['200',message]]):message}})}});
 }
 const task=accounts.joinAll(current,async()=>{},null,true);
 accounts.cancelAccount('c');await task;a.deepEqual(clicks,['a']);
});
