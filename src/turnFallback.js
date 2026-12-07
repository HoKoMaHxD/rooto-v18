'use strict';
const {choices}=require('./turn');
const key=s=>s.turn?.actor&&s.until?(s.turnToken||s.turn.actor+':'+s.until):null;
const names={random:'طرد عشوائي',withdraw:'انسحاب'};
function abortable(task,signal){
  return new Promise((resolve,reject)=>{
    const abort=()=>reject(Object.assign(Error('Cancelled.'),{code:'ARENA_JOIN_CANCELLED'}));
    signal.addEventListener('abort',abort,{once:true});
    Promise.resolve(task).then(resolve,reject).finally(()=>signal.removeEventListener('abort',abort));
    if(signal.aborted)abort();
  });
}
class TurnFallback {
  constructor({getState,connected,execute,save,changed,enqueue,now=Date.now,setTimer=setTimeout,clearTimer=clearTimeout}){
    Object.assign(this,{getState,connected,execute,save,changed,enqueue,now,setTimer,clearTimer});
    this.timer=null;this.pending=null;this.closed=false;
  }
  available(s){return ['turn','missing'].includes(s.turn?.kind)&&s.autoChoice!==false&&s.enabled!==false&&s.linked?.includes(s.turn.actor)&&this.connected(s.turn.actor)&&s.until>this.now();}
  choice(s){const values=choices(s.turn).map(c=>c.value);return values.includes('random')?'random':values.includes('withdraw')?'withdraw':null;}
  eligible(s){return this.available(s)&&!s.pick&&s.turnFallback?.key!==key(s)&&this.choice(s);}
  valid(p){const s=this.getState();return !this.closed&&!p.controller.signal.aborted&&this.available(s)&&key(s)===p.key&&s.turnFallback?.kind==='automatic'&&s.turnFallback.key===p.key;}
  sync(){
    this.clearTimer(this.timer);this.timer=null;
    if(this.pending){if(!this.valid(this.pending))this.pending.controller.abort();return;}
    const s=this.getState();if(this.closed||!this.eligible(s))return;
    const expected=key(s);
    this.timer=this.setTimer(()=>{this.timer=null;void this.enqueue(()=>this.run(expected)).catch(()=>{});},Math.max(0,s.until-3000-this.now()));
  }
  manual(){
    const s=this.getState(),current=key(s);if(!current)return false;
    if(s.turnFallback?.key===current&&s.turnFallback.kind==='automatic'&&(!this.pending||this.pending.dispatched))return false;
    s.turnFallback={key:current,kind:'manual'};
    this.pending?.controller.abort();this.sync();return true;
  }
  suspend(){
    const s=this.getState(),current=key(s);
    if(current)s.turnFallback={key:current,kind:'blocked'};
    this.clearTimer(this.timer);this.timer=null;this.pending?.controller.abort();
  }
  observe(page){
    const p=this.pending;if(!p)return;
    const same=p.messageIds.has(page.id),newer=page.created>=p.created;
    if((same&&(page.ambiguous||!['turn','missing'].includes(page.kind)||page.actor&&page.actor!==p.actor))||
      (newer&&(!['turn','missing'].includes(page.kind)||page.actor&&page.actor!==p.actor)))p.controller.abort();
  }
  async run(expected){
    const s=this.getState();
    if(this.closed||key(s)!==expected||!this.eligible(s)||this.now()<s.until-3000)return;
    const p={key:expected,actor:s.turn.actor,created:s.parts?.[0]?.created??s.turn.created,
      messageIds:new Set((s.parts||[s.turn]).map(x=>x.id)),controller:new AbortController(),dispatched:false};
    this.pending=p;s.turnFallback={key:expected,kind:'automatic'};
    const deadline=this.setTimer(()=>p.controller.abort(),Math.max(0,s.until-this.now()));
    try{
      // Persist the reservation before sending so a restart cannot repeat it.
      await abortable(this.save(),p.controller.signal);
      if(!this.valid(p))return;
      const result=await abortable(this.execute(structuredClone(this.getState()),{
        signal:p.controller.signal,guard:()=>this.valid(p),
        onChoice:(value,url)=>{p.choice=value;p.url=url;},
        onDispatch:()=>{
          p.dispatched=true;
          if(this.valid(p)&&p.choice){
            const current=this.getState();current.pick=names[p.choice];current.pickUrl=p.url;current.rev++;
            current.controlStatus='بدأ إرسال اختيار تلقائي: '+names[p.choice]+' دون اختيار يدوي.';
            this.changed();
          }
        }
      }),p.controller.signal);
      if(!this.valid(p))return;
      const current=this.getState();current.pick=names[result.value];
      current.pickUrl=result.url;current.rev++;
      current.controlStatus='أُرسلت ضغطة تلقائية: '+names[result.value]+' عند بقاء 3 ثوانٍ دون اختيار يدوي.';
    }catch(error){
      if(key(this.getState())===expected&&this.getState().turnFallback?.kind==='automatic'){
        this.getState().controlStatus=error.code==='ARENA_CHOICE_UNAVAILABLE'?
          'الطرد العشوائي والانسحاب غير متاحين؛ لم تُرسل ضغطة تلقائية.':
          p.controller.signal.aborted?(p.dispatched?'بدأ إرسال الاختيار التلقائي؛ انتهت المتابعة دون تأكيد.':'أُلغيت المحاولة التلقائية قبل الإرسال لتغير الدور أو انتهاء الوقت.'):
          'تعذر إتمام أو تأكيد الاختيار التلقائي؛ لن تتكرر المحاولة لهذا الدور.';
      }
    }finally{
      const current=this.getState();
      if(!p.dispatched&&p.controller.signal.aborted&&key(current)===expected&&current.turnFallback?.kind==='automatic')
        current.turnFallback={key:expected,kind:'cancelled'};
      this.clearTimer(deadline);p.controller.abort();if(this.pending===p)this.pending=null;
      this.changed();this.sync();
    }
  }
  close(){this.closed=true;this.clearTimer(this.timer);this.timer=null;this.pending?.controller.abort();}
}
module.exports={TurnFallback,key};
