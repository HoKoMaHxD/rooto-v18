'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {TurnFallback,key}=require('../src/turnFallback');
const {receive}=require('../src/window');
const actor='111111111111111111';
function fixture({save,execute}={}){
  let now=100000,id=0;
  const timers=new Map(),jobs=[],calls=[],order=[];
  const page={id:'101',actor,created:now,stamp:now,kind:'turn',actions:['random','withdraw'],players:[{number:'8',name:'Ali'}],url:'arena/101'};
  const state={rev:0,linked:[actor],enabled:true};receive(state,page,false,now);
  const fallback=new TurnFallback({getState:()=>state,connected:()=>true,now:()=>now,
    setTimer:(fn,ms)=>{timers.set(++id,{at:now+ms,fn});return id;},clearTimer:id=>timers.delete(id),
    save:async()=>{order.push('save');if(save)await save();},changed:()=>{},
    enqueue:fn=>{const p=fn();jobs.push(p);return p;},
    execute:async(s,options)=>{
      order.push('execute');
      if(execute)return execute(s,options,calls);
      const value=s.turn.actions.includes('random')?'random':'withdraw';
      options.onChoice(value,s.turn.url);options.onDispatch();calls.push(value);return {value,url:s.turn.url};
    }
  });
  return {state,page,fallback,timers,calls,order,
    async advance(ms){now+=ms;for(const [id,t] of [...timers])if(t.at<=now&&timers.has(id)){timers.delete(id);t.fn();}await Promise.resolve();},
    flush:()=>Promise.all(jobs)};
}
test('fires once at 17 seconds of a 20 second turn, with a saved reservation before dispatch',async()=>{
  const f=fixture();f.fallback.sync();await f.advance(16999);assert.deepEqual(f.calls,[]);
  await f.advance(1);await f.flush();assert.deepEqual(f.calls,['random']);assert.deepEqual(f.order,['save','execute']);
  assert.equal(f.state.pick,'طرد عشوائي');f.fallback.sync();await f.advance(200);await f.flush();assert.equal(f.calls.length,1);
});
test('withdrawal is eligible when random is absent; neither available causes no action',async()=>{
  const f=fixture();f.state.turn.actions=['withdraw'];f.fallback.sync();await f.advance(17000);await f.flush();assert.deepEqual(f.calls,['withdraw']);
  const g=fixture();g.state.turn.actions=[];g.fallback.sync();await g.advance(17000);await g.flush();assert.deepEqual(g.calls,[]);
});
test('any valid manual action suppresses fallback, including a shop action that leaves pick empty',async()=>{
  const f=fixture();f.fallback.sync();assert.equal(f.fallback.manual(),true);f.state.pick=null;
  receive(f.state,{...f.page,stamp:100100,players:[{number:'9',name:'B'}]},false,100100);
  f.fallback.sync();await f.advance(17000);await f.flush();assert.deepEqual(f.calls,[]);
  assert.equal(f.state.turnFallback.kind,'manual');
});
test('manual input arriving while the automatic reservation is saving cancels the unsent action',async()=>{
  let release;const hold=new Promise(r=>{release=r;});const f=fixture({save:()=>hold});
  f.fallback.sync();await f.advance(17000);assert.ok(f.fallback.pending);
  assert.equal(f.fallback.manual(),true);release();await f.flush();assert.deepEqual(f.calls,[]);
});
test('manual input cannot create a second action after automatic dispatch has started',async()=>{
  let release;const hold=new Promise(r=>{release=r;});
  const f=fixture({execute:async(s,o,calls)=>{o.onChoice('random',s.turn.url);o.onDispatch();calls.push('random');await hold;return {value:'random',url:s.turn.url};}});
  f.fallback.sync();await f.advance(17000);await Promise.resolve();
  assert.equal(f.fallback.manual(),false);release();await f.flush();assert.deepEqual(f.calls,['random']);
});
test('a newer owner observed during I/O aborts the old automatic request',async()=>{
  let release;const hold=new Promise(r=>{release=r;});const f=fixture({save:()=>hold});
  f.fallback.sync();await f.advance(17000);
  f.fallback.observe({...f.page,id:'102',actor:'222222222222222222',created:117001});
  assert.equal(f.fallback.pending.controller.signal.aborted,true);release();await f.flush();assert.deepEqual(f.calls,[]);
});
test('expiry during persistence prevents dispatch, and stopping cancels a scheduled action',async()=>{
  let release;const hold=new Promise(r=>{release=r;});const f=fixture({save:()=>hold});
  f.fallback.sync();await f.advance(17000);await f.advance(3000);release();await f.flush();assert.deepEqual(f.calls,[]);
  const g=fixture();g.fallback.sync();g.fallback.suspend();await g.advance(17000);await g.flush();assert.deepEqual(g.calls,[]);
});
test('an unavailable database cannot send an unrecorded action or trigger automatic retries',async()=>{
  const f=fixture({save:async()=>{throw Error('offline');}});f.fallback.sync();await f.advance(17000);await f.flush();
  f.fallback.sync();assert.deepEqual(f.calls,[]);assert.equal(f.state.turnFallback.kind,'automatic');
});
test('a persisted reservation suppresses replay after restart but a genuinely new turn resets it',async()=>{
  const f=fixture();f.state.turnFallback={key:key(f.state),kind:'automatic'};f.fallback.sync();assert.equal(f.timers.size,0);
  receive(f.state,{...f.page,id:'102',created:101000,stamp:101000},false,101000);
  assert.equal(f.state.turnFallback,null);f.fallback.sync();await f.advance(18000);await f.flush();assert.deepEqual(f.calls,['random']);
});
test('an unresponsive transport releases the control queue at expiry without another action',async()=>{
  const f=fixture({execute:async(s,o,calls)=>{
    o.onChoice('random',s.turn.url);o.onDispatch();calls.push('random');return new Promise(()=>{});
  }});
  f.fallback.sync();await f.advance(17000);await Promise.resolve();
  await f.advance(3000);await f.flush();
  assert.equal(f.fallback.pending,null);assert.deepEqual(f.calls,['random']);
});
test('the feature switch prevents automatic choices and can rearm an untouched turn',async()=>{
  const f=fixture();f.state.autoChoice=false;f.fallback.sync();await f.advance(17000);await f.flush();assert.deepEqual(f.calls,[]);
  f.state.autoChoice=true;f.fallback.sync();await f.advance(1);await f.flush();assert.deepEqual(f.calls,['random']);
});
test('turning the feature off cancels a pending unsent choice without disabling manual play',async()=>{
  let release;const hold=new Promise(r=>{release=r;});const f=fixture({save:()=>hold});
  f.fallback.sync();await f.advance(17000);
  f.state.autoChoice=false;f.fallback.sync();release();await f.flush();
  assert.deepEqual(f.calls,[]);assert.equal(f.state.enabled,true);assert.deepEqual(f.state.linked,[actor]);
  assert.equal(f.fallback.manual(),true);
});
