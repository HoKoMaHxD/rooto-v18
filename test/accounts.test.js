'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Accounts } = require('../src/accounts');
const { ARENA } = require('../src/turn');

test('executes original button through the turn owner and rejects stale turns', async () => {
  const actor = '123456789012345678';
  const source = '223456789012345678';
  const calls = [];
  const component = {
    type: 'BUTTON', customId: 'kick-original',
    toJSON: () => ({ type: 2, style: 1, custom_id: 'kick-original', label: '7 Ali' })
  };
  const row = { components: [component], toJSON: () => ({ type: 1, components: [component.toJSON()] }) };
  const message = {
    id: '323456789012345678', guildId: '423456789012345678', channelId: source,
    author: { id: ARENA }, content: '<@' + actor + '>', embeds: [],
    createdTimestamp: Date.now(), components: [row],
    clickButton: async id => calls.push(id)
  };
  const accounts = new Accounts(source, () => {});
  accounts.clients.set(actor, { channels: { fetch: async () => ({ messages: { fetch: async () => message } }) } });
  const state = { turn: { actor, url: 'https://discord.com/channels/g/c/' + message.id }, until: Date.now() + 20000 };
  await accounts.execute(state, 'p7');
  assert.deepEqual(calls, ['kick-original']);
  await assert.rejects(accounts.execute({ ...state, until: 0 }, 'p7'));
  message.content = '<@523456789012345678>';
  await assert.rejects(accounts.execute(state, 'p7'));
  assert.equal(calls.length, 1);
});
test('joins each connected account on the original lobby button', async()=>{
 const calls=[];const button={toJSON:()=>({type:2,label:'دخول',custom_id:'join-original'})};
 const lobby={id:'100',createdTimestamp:Date.now(),author:{id:ARENA},components:[{components:[button]}],clickButton:async id=>calls.push(id)};
 const channel={messages:{fetch:async arg=>typeof arg==='object'?new Map([['100',lobby]]):lobby}};
 const accounts=new Accounts('c',()=>{});accounts.isRouletteLobby=async()=>true;
 for(const id of ['a','b'])accounts.clients.set(id,{channels:{fetch:async()=>channel}});
 let report;await accounts.joinAll({linked:['a','b'],joinDelays:{b:5}},async value=>{report=value;});
 assert.deepEqual(calls,['join-original','join-original']);assert.match(report,/<@a>/);assert.match(report,/<@b>/);
 assert.equal(accounts.joinRun,null);
});
test('cancel prevents delayed account joining',async()=>{
 const calls=[];const lobby={id:'100',createdTimestamp:Date.now(),author:{id:ARENA},components:[{components:[{toJSON:()=>({type:2,label:'دخول',custom_id:'j'})}]}],clickButton:async()=>calls.push(1)};
 const accounts=new Accounts('c',()=>{});accounts.isRouletteLobby=async()=>true;
 accounts.clients.set('a',{channels:{fetch:async()=>({messages:{fetch:async()=>new Map([['100',lobby]])}})}});
 const task=accounts.joinAll({linked:['a'],joinDelays:{a:30}},async()=>{});
 accounts.cancelJoin();await task;assert.deepEqual(calls,[]);
});
