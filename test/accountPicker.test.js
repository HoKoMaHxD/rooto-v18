'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {ActionRowBuilder,ModalBuilder}=require('discord.js');
const picker=require('../src/accountPicker');
const {setAccount}=require('../src/switches');
const {deleteAccount}=require('../src/deleteAccount');
const make=(count=3)=>{
  const clients=new Map(),tokens=new Map();
  for(let i=0;i<count;i++){
    const id=String(100000000000000000n+BigInt(i));
    clients.set(id,{user:{id,username:'same-name',globalName:'الاسم '+i},isReady:()=>true,destroy(){}});
    tokens.set(id,'token-'+i);
  }
  const accounts={clients,tokens,cancelAccount(){}};
  return {accounts,state:{linked:[...clients.keys()],accountAutoJoin:{},joinDelays:{}},ids:[...clients.keys()]};
};
test('all four selectors list connected accounts by name with stable IDs even for duplicate names',()=>{
  const {accounts,state,ids}=make();accounts.clients.get(ids[2]).isReady=()=>false;
  for(const action of picker.actions){
    const view=picker.picker(action,accounts,state,'owner');
    for(const row of view.components)assert.doesNotThrow(()=>new ActionRowBuilder(row).toJSON());
    const menu=view.components[0].components[0];assert.equal(menu.options.length,2);
    assert.deepEqual(menu.options.map(o=>o.value),ids.slice(0,2));
    assert.match(menu.options[0].label,/same-name/);
    assert.deepEqual(picker.selection(menu.custom_id,[ids[1]],'owner',accounts),{action,id:ids[1]});
  }
});
test('stopped accounts remain selectable for restarting; selections affect only the chosen account',()=>{
  const {accounts,state,ids}=make();setAccount(state,accounts,ids[1],false);
  const menu=picker.picker('account_on',accounts,state,'owner').components[0].components[0];
  assert.match(menu.options[1].description,/متوقف/);
  const selected=picker.selection(menu.custom_id,[ids[1]],'owner',accounts);
  setAccount(state,accounts,selected.id,true);
  assert.equal(state.accountAutoJoin[ids[1]],true);assert.equal(state.linked.length,3);
  const del=picker.picker('account_delete',accounts,state,'owner').components[0].components[0];
  deleteAccount(state,accounts,picker.selection(del.custom_id,[ids[1]],'owner',accounts).id);
  assert.equal(accounts.clients.has(ids[1]),false);assert.equal(accounts.clients.has(ids[0]),true);
  assert.equal(accounts.tokens.has(ids[1]),false);assert.equal(accounts.tokens.has(ids[2]),true);
});
test('pagination makes all accounts accessible with at most 25 choices per page',()=>{
  const {accounts,state,ids}=make(53),seen=[];
  for(let page=0;page<3;page++){
    const view=picker.picker('delay',accounts,state,'owner',page);
    const options=view.components[0].components[0].options;
    assert.ok(options.length<=25);seen.push(...options.map(o=>o.value));
    for(const row of view.components)assert.doesNotThrow(()=>new ActionRowBuilder(row).toJSON());
    const next=view.components[1].components[1];
    assert.deepEqual(picker.pageRequest(next.custom_id,'owner'),{action:'delay',page:Math.min(page+1,2)});
  }
  assert.deepEqual(seen,ids);
  assert.equal(picker.picker('delay',accounts,state,'owner',999).components[0].components[0].options.length,3);
});
test('menus reject another owner, stale disconnected choices and multiple selected accounts',()=>{
  const {accounts,state,ids}=make();
  const menu=picker.picker('account_delete',accounts,state,'owner').components[0].components[0];
  assert.throws(()=>picker.selection(menu.custom_id,[ids[0]],'other',accounts),/خاصة بك/);
  assert.throws(()=>picker.selection(menu.custom_id,[ids[0],ids[1]],'owner',accounts),/واحد/);
  accounts.clients.delete(ids[0]);assert.throws(()=>picker.selection(menu.custom_id,[ids[0]],'owner',accounts),/متصل/);
  assert.throws(()=>picker.pageRequest('control:accounts:delay:owner:1','other'),/خاصة بك/);
});
test('timing modal carries selected account ID and only asks for milliseconds',()=>{
  const {accounts,state,ids}=make();state.joinDelays[ids[1]]=310;
  const modal=picker.delayModal(ids[1],accounts,state);
  assert.doesNotThrow(()=>new ModalBuilder(modal).toJSON());
  assert.equal(modal.components.length,1);assert.equal(modal.components[0].components[0].custom_id,'value');
  assert.equal(modal.components[0].components[0].value,'310');
  assert.equal(picker.delayAccount(modal.custom_id,accounts),ids[1]);
  accounts.clients.delete(ids[1]);assert.throws(()=>picker.delayAccount(modal.custom_id,accounts),/متصل/);
  assert.throws(()=>picker.delayAccount('control:delay:submit',accounts),/القائمة الجديدة/);
});
test('an empty connected list returns a readable message without an invalid empty select',()=>{
  const {accounts,state}=make(0);const view=picker.picker('account_off',accounts,state,'owner');
  assert.deepEqual(view.components,[]);assert.match(view.content,/لا توجد حسابات متصلة/);
});
