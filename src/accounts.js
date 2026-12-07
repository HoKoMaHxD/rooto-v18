'use strict';
const { Client } = require('discord.js-selfbot-v13');
const {performance}=require('node:perf_hooks');
const {setTimeout:wait}=require('node:timers/promises');
const { ARENA, parse, choices } = require('./turn');
const {joinButton,isRouletteLobby,lobbyFromHistory,isRouletteCommand}=require('./lobby');
const {joinMessage,joinOutcome}=require('./join-message');
const {JoinWarmup}=require('./join-warmup');

function snapshot(message) {
  return {
    id: message.id, author: message.author, content: message.content,
    attachments: [...(message.attachments?.values() || [])].map(a => ({url:a.url,contentType:a.contentType})),
    embeds: message.embeds, createdTimestamp: message.createdTimestamp,
    editedTimestamp: message.editedTimestamp, reference: message.reference,
    guildId: message.guildId, channelId: message.channelId,
    applicationId:message.applicationId,flags:message.flags?.bitfield??0,
    components: message.components.map(row => row.toJSON())
  };
}

class Accounts {
  constructor(source, onMessage) {
    this.source = source;
    this.onMessage = onMessage;
    this.clients = new Map();
    this.tokens = new Map();
    this.lobby = null;
    this.joinRun = null;
    this.autoSeen = new Set();
    this.verifiedLobbies=new Set();
    this.isRouletteLobby=isRouletteLobby;
    this.verifyingLobbies=new Map();
    this.commandHistory=new Map();
    this.lobbyMessages=new Map();
    this.warmup=new JoinWarmup();
    this.joinMetrics=new Map();
  }

  async start(tokens, delay = 0, expectedUser = null) {
    const startedIds=[];
    for (const token of tokens) {
      if (delay) await new Promise(resolve => setTimeout(resolve, delay));
      const client = new Client({ checkUpdate: false });
      const observe = async message => {
        const receivedAt=Date.now(),receivedMono=performance.now();
        try{
        if(message.partial)message=await message.fetch();
        if (message.channelId === this.source) {
          const data = snapshot(message);
          data.receivedAt=receivedAt;data.receivedMono=receivedMono;
          this.rememberLobby(data);
          if((!message.author?.bot&&/^\s*\+/.test(message.content||''))||message.author?.id===ARENA){
            this.commandHistory.set(message.id,data);
            while(this.commandHistory.size>100)this.commandHistory.delete(this.commandHistory.keys().next().value);
          }
          const state=this.getState?.();
          if(!message.author?.bot&&isRouletteCommand(message.content)&&
            state?.enabled!==false&&state?.autoJoin!==false&&
            (!state||state.linked.includes(client.user?.id)&&state.accountAutoJoin?.[client.user?.id]!==false))this.warmup.prepare(client,data);
          if (message.author?.id === ARENA && joinButton(message)) {
            const verified=this.verifyLobby(message.channel,message);
            if(!(verified&&typeof verified.then==='function'?await verified:verified))return;
            data.rouletteVerified=true;this.lobby=message.id;
          }
          this.onMessage(data);
        }
        }catch(error){console.warn("تعذر قراءة رسالة أرينا",error.code||error.name);}
      };
      client.on('messageCreate', observe);
      client.on('messageUpdate', (_, message) => observe(message));
      client.on('messageDelete',message=>{if(message.channelId===this.source){this.removeLobby(message.id);this.onTurnDelete?.(message.id);}});
      client.on('messageDeleteBulk',messages=>{for(const message of messages.values())if(message.channelId===this.source){this.removeLobby(message.id);this.onTurnDelete?.(message.id);}});
      client.on('shardDisconnect',()=>{if(this.clients.get(client.user?.id)===client){this.cancelAccount(client.user.id);this.onDisconnect?.(client.user.id);}});
      try {
        await client.login(token);
        if(expectedUser&&client.user.id!==expectedUser){client.destroy();throw Error('يمكنك ربط حسابك الشخصي فقط.');}
        startedIds.push(client.user.id);
        this.tokens.set(client.user.id,token);
        if (this.clients.has(client.user.id)) client.destroy();
        else this.clients.set(client.user.id, client);
      } catch(error) {
        client.destroy();
        if(error.message==='يمكنك ربط حسابك الشخصي فقط.')throw error;
        throw Error('تعذر تسجيل دخول أحد الحسابات المرتبطة.');
      }
    }
    return startedIds;
  }

  rememberLobby(message){
    if(message.author?.id!==ARENA)return;
    const previous=this.lobbyMessages.get(message.id);
    if(previous?.deleted)return;
    if(previous&&(previous.editedTimestamp||previous.createdTimestamp)>(message.editedTimestamp||message.createdTimestamp))return;
    // A duplicate open snapshot must not undo an observed closure at the same
    // timestamp. Only a strictly newer edit can reopen this message.
    if(previous&&!joinButton(previous)&&joinButton(message)&&
      (previous.editedTimestamp||previous.createdTimestamp)>=(message.editedTimestamp||message.createdTimestamp))return;
    this.lobbyMessages.set(message.id,message);
    while(this.lobbyMessages.size>100)this.lobbyMessages.delete(this.lobbyMessages.keys().next().value);
    if(this.joinRun?.lobbyId===message.id&&!joinButton(message))this.cancelJoin();
  }

  removeLobby(id){
    const previous=this.lobbyMessages.get(id);
    this.lobbyMessages.set(id,{...previous,id,components:[],deleted:true});
    while(this.lobbyMessages.size>100)this.lobbyMessages.delete(this.lobbyMessages.keys().next().value);
    if(this.joinRun?.lobbyId===id)this.cancelJoin();
  }

  verifyLobby(channel,message){
    if(message.author?.id!==ARENA||!joinButton(message)||!message.createdTimestamp||Date.now()-message.createdTimestamp>120000)return false;
    if(this.verifiedLobbies.has(message.id))return true;
    if(this.verifyingLobbies.has(message.id))return this.verifyingLobbies.get(message.id);
    const previous=[...this.commandHistory.values()].filter(m=>BigInt(m.id)<BigInt(message.id)&&message.createdTimestamp-m.createdTimestamp<=30000);
    const hasCommand=previous.some(m=>!m.author?.bot&&/^\s*\+/.test(m.content||''));
    const remember=ok=>{
      if(ok){this.verifiedLobbies.add(message.id);if(this.verifiedLobbies.size>100)this.verifiedLobbies.delete(this.verifiedLobbies.values().next().value);}
      return ok;
    };
    if(hasCommand)return remember(lobbyFromHistory(new Map(previous.map(m=>[m.id,m])),message));
    const task=this.isRouletteLobby(channel,message).then(remember).finally(()=>this.verifyingLobbies.delete(message.id));
    this.verifyingLobbies.set(message.id,task);return task;
  }

  async joinAll(state, report, lobbyId=null, automatic=false, incoming=null) {
    if(this.joinRun) throw Error('دخول الحسابات جارٍ بالفعل.');
    const run={cancelled:false,cancelledIds:new Set(),controllers:new Map(),lobbyId:lobbyId||incoming?.id};this.joinRun=run;
    const results=new Map();
    try {
      const current=()=>this.getState?this.getState():state;
      const allowed=id=>current().enabled!==false&&current().linked.includes(id)&&(!automatic||(current().autoJoin!==false&&current().accountAutoJoin?.[id]!==false));
      const entries=[...this.clients].filter(([id])=>allowed(id));
      if(!entries.length)throw Error('لا توجد حسابات متصلة ومفعلة.');
      const started=incoming?.receivedAt||Date.now();
      const startMono=incoming?.receivedMono??(performance.now()-(Date.now()-started));
      let lobby=incoming;
      if(!lobby){
        const first=entries[0][1];
        const channel=first.channels.cache?.get(this.source)||await first.channels.fetch(this.source);
        const recent=lobbyId?new Map([[lobbyId,channel.messages.cache?.get(lobbyId)||await channel.messages.fetch(lobbyId)]]):await channel.messages.fetch({limit:30});
        lobby=[...recent.values()].filter(m=>m.author?.id===ARENA&&joinButton(m)).sort((a,b)=>BigInt(a.id)>BigInt(b.id)?-1:1)[0];
        if(!lobby)throw Error('لم أجد رسالة تسجيل روليت مفتوحة؛ افتح التسجيل في أرينا ثم أعد المحاولة.');
        if(!await this.verifyLobby(channel,lobby))throw Error('هذه ليست رسالة روليت مؤكدة بعد أمر +روليت أو +r أو +R.');
      }else if(!this.verifiedLobbies.has(lobby.id)||lobby.author?.id!==ARENA||!joinButton(lobby)){
        throw Error('لم يتم التحقق من رسالة الروليت.');
      }
      run.lobbyId=lobby.id;
      this.rememberLobby(lobby);
      const latest=()=>this.lobbyMessages.get(lobby.id)||lobby;
      this.joinMetrics=new Map();
      await Promise.all(entries.map(async([id,client])=>{
        const delay=state.joinDelays?.[id]||0;
        if(run.cancelled||run.cancelledIds.has(id)||!allowed(id))return;
        const controller=new AbortController();run.controllers.set(id,controller);
        const timing={start:startMono};this.joinMetrics.set(id,timing);
        const cancelled=()=>run.cancelled||run.cancelledIds.has(id)||controller.signal.aborted||!allowed(id);
        const elapsed=value=>(Math.max(0,value)).toFixed(2)+' ms';
        const times=()=>timing.dispatched==null?'':
          ' | الإرسال: '+elapsed(timing.dispatched-startMono)+
          (timing.queued==null?'':' | الطابور: '+elapsed(timing.dispatched-timing.queued))+
          (timing.response==null?'':' | رد HTTP: '+timing.http+' خلال '+elapsed(timing.response-timing.dispatched));
        const record=text=>results.set(id,'<@'+id+'>: '+text+times());
        try {
          const remaining=started+delay-Date.now();
          if(remaining>0)await wait(remaining,undefined,{signal:controller.signal});
          if(cancelled())return;
          const candidate=latest();
          if(!joinButton(candidate))throw Error('LOBBY_CLOSED');
          // Use the first verified public event with this account's own client.
          // Only incomplete legacy/manual input needs an account cache or GET.
          let message=joinMessage(client,candidate);
          if(!message){
            const ch=client.channels.cache?.get(this.source)||await client.channels.fetch(this.source);
            message=ch.messages.cache?.get(lobby.id)||await ch.messages.fetch(lobby.id);
          }
          const button=joinButton(message);
          if(!button||!joinButton(latest()))throw Error('LOBBY_CLOSED');
          if(cancelled())return;
          const customId=button.customId||(button.toJSON?button.toJSON():button).custom_id;
          const reply=await message.clickButton(customId,{
            signal:controller.signal,
            onQueued:()=>{timing.queued??=performance.now();},
            onDispatch:()=>{timing.dispatched??=performance.now();},
            onResponse:status=>{timing.response=performance.now();timing.http=status;}
          });
          const outcome=joinOutcome(reply,lobby);
          record(outcome==='confirmed'?'✅ تم تأكيد الدخول':outcome==='registered'?'الحساب مسجل بالفعل':
            outcome==='closed'?'أرينا أغلق التسجيل أو اكتمل العدد':'أُرسل الطلب؛ لم يصل تأكيد التسجيل');
        }catch(error){
          if(cancelled())record(timing.dispatched==null?'أُلغي قبل الإرسال':'أُوقفت المتابعة بعد بدء الإرسال؛ تحقق من التسجيل');
          else if(error.message==='LOBBY_CLOSED')record('زر التسجيل مغلق');
          else if(Number(error.code)===50001||Number(error.code)===50013)record('الحساب لا يملك الوصول أو الصلاحية');
          else if(Number(error.code)===10008)record('حُذفت رسالة التسجيل');
          else if(timing.http>=200&&timing.http<300)record('قَبِل ديسكورد الطلب؛ لم يصل تأكيد التسجيل');
          else record(timing.dispatched==null?'تعذر إرسال الطلب':'تعذر إتمام أو تأكيد الطلب؛ تحقق من التسجيل');
        }finally{
          controller.abort();run.controllers.delete(id);
        }
      }));
      await report(entries.map(([id])=>results.get(id)).filter(Boolean).join('\n')||'تم إلغاء الدخول.');
    } finally {
      for(const controller of run.controllers.values())controller.abort();
      if(this.joinRun===run)this.joinRun=null;
    }
  }

  autoJoin(message,state,report){
    if(!message.rouletteVerified||state.enabled===false||state.autoJoin===false||!state.channel||!joinButton(message)||this.autoSeen.has(message.id))return false;
    if(this.joinRun||![...this.clients.keys()].some(id=>state.linked.includes(id)&&state.accountAutoJoin?.[id]!==false))return false;
    this.autoSeen.add(message.id);
    if(this.autoSeen.size>100)this.autoSeen.delete(this.autoSeen.values().next().value);
    void this.joinAll(state,report,message.id,true,message).catch(()=>report('تعذر الدخول التلقائي؛ يمكنك المحاولة من زر دخول اللعبة.')).catch(()=>{});
    return true;
  }

  cancelAccount(id){this.joinRun?.cancelledIds.add(id);this.joinRun?.controllers.get(id)?.abort();}

  cancelJoin(){if(this.joinRun){this.joinRun.cancelled=true;for(const controller of this.joinRun.controllers.values())controller.abort();}}

  async executeFallback(state,options) {
    for(const value of ['random','withdraw']){
      if(!state.turn?.actions?.includes(value))continue;
      try{
        await this.execute(state,value,{...options,automatic:true});
        return {value,url:state.links?.[value]||state.turn.url};
      }catch(error){
        // Only a verified unavailable button permits withdrawal. A submitted or
        // uncertain random request must never be followed by another action.
        if(error.code!=='ARENA_CHOICE_UNAVAILABLE')throw error;
      }
    }
    throw Object.assign(Error('الطرد العشوائي والانسحاب غير متاحين.'),{code:'ARENA_CHOICE_UNAVAILABLE'});
  }

  async execute(state, value, options={}) {
    const check=()=>{
      if(options.signal?.aborted||options.guard&&!options.guard())throw Object.assign(Error('تغير الدور أو أُلغيت المحاولة.'),{code:'ARENA_JOIN_CANCELLED'});
      if(!(state.until>Date.now()))throw Error('انتهت مهلة الدور.');
    };
    check();
    const actor = state.turn?.actor;
    const client = this.clients.get(actor);
    if (!client) throw Error('الحساب صاحب الدور غير متصل.');
    const url = state.links?.[value] || state.turn?.url;
    const messageId = url?.split('/').pop();
    const channel = await client.channels.fetch(this.source);
    check();
    const message = await channel.messages.fetch(messageId,options.automatic?{force:true}:undefined);
    check();
    const context = { guildId: message.guildId, channelId: this.source, source: this.source };
    const page = parse(snapshot(message), context);
    if (page.ambiguous || (page.actor && page.actor !== actor)) throw Error('تغير صاحب الدور.');
    if(options.automatic){
      const anchor=state.parts?.find(p=>p.actor===actor)||state.turn;
      const anchorMessage=anchor.id===messageId?message:await channel.messages.fetch(anchor.id,{force:true});
      check();
      const fresh=parse(snapshot(anchorMessage),context);
      if(fresh.ambiguous||fresh.actor!==actor||!['turn','missing'].includes(fresh.kind))throw Error('تعذر تأكيد صاحب الدور الحالي.');
    }
    if (!(state.until > Date.now())) throw Error('انتهت مهلة الدور.');
    for (const row of message.components) {
      for (const component of row.components) {
        if (component.disabled) continue;
        const data = component.toJSON();
        const isolated = {
          id: message.id, author: message.author, content: message.content,
          attachments: [...(message.attachments?.values() || [])].map(a => ({url:a.url,contentType:a.contentType})),
    embeds: message.embeds, createdTimestamp: message.createdTimestamp,
          components: [{ components: [data] }]
        };
        let matches = false;
        try { matches = choices(parse(isolated, context)).some(choice => choice.value === value); }
        catch { continue; }
        if (!matches) continue;
        if (data.type === 2) {
          check();
          if(options.automatic)options.onChoice?.(value,url);
          return message.clickButton(component.customId,options.automatic?{signal:options.signal,onDispatch:options.onDispatch}:undefined);
        }
        if (data.type === 3) {
          for (const option of data.options) {
            isolated.components = [{ components: [{ ...data, options: [option] }] }];
            if (choices(parse(isolated, context)).some(choice => choice.value === value)){
              check();
              if(options.automatic)throw Object.assign(Error('الزر غير متاح.'),{code:'ARENA_CHOICE_UNAVAILABLE'});
              return message.selectMenu(component, [option.value]);
            }
          }
        }
      }
    }
    throw Object.assign(Error('خيار اللاعب لم يعد متاحًا في رسالة أرينا.'),{code:'ARENA_CHOICE_UNAVAILABLE'});
  }

  close() {
    this.cancelJoin();
    for (const client of this.clients.values()) client.destroy();
    this.clients.clear();
  }
}
module.exports = { Accounts, joinButton };
