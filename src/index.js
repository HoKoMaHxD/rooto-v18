'use strict';
const {Client,GatewayIntentBits,MessageFlags}=require('discord.js');
const fs=require('node:fs'),path=require('node:path');
const {ROLE,parse,change}=require('./turn');
const {receive,expire,clearTurn}=require('./window');
const {sync,remove}=require('./buttons');
const {Accounts,joinButton}=require('./accounts');
const setupPanel=require('./setupPanel');
const accountPicker=require('./accountPicker');
const {access,allowedControl}=require('./access');
const {PageInbox}=require('./pageInbox');
const inbox=new PageInbox();
const {MongoStore}=require('./storage');
const {restoreAccounts}=require('./restore');
const {explain}=require('./errors');
const {setAll,setAccount}=require('./switches');
const {deleteAccount,tokenHash}=require('./deleteAccount');
const {TurnFallback}=require('./turnFallback');
const guildId=process.env.CONTROL_GUILD_ID,source=process.env.ROULETTE_CHANNEL_ID;
if(![guildId,source].every(x=>/^\d{17,20}$/.test(x||''))||!process.env.BOT_TOKEN)throw Error('اضبط متغيرات التشغيل المذكورة في README.');
const file=path.join(process.env.DATA_DIR||'./data','shared-turn.json');
const store=new MongoStore({uri:process.env.MONGODB_URI,dbName:process.env.MONGODB_DB||'arena_control',key:guildId+':'+source});
let state={rev:0,linked:[],autoJoin:true};
let initialized=false,stopping=false,persistenceRetry;
const bot=new Client({intents:[GatewayIntentBits.Guilds]});
const share='مشاركة دور أرينا',append='ضم صفحة لنفس الدور';
function save(){
  state.autoJoinSeen=[...accounts.autoSeen];
  const job=store.save(state,accounts.tokens);
  job.then(()=>{clearTimeout(persistenceRetry);persistenceRetry=null;},()=>{
    console.error('تعذر حفظ MongoDB؛ ستتم إعادة المحاولة.');
    if(!stopping&&!persistenceRetry)persistenceRetry=setTimeout(()=>{persistenceRetry=null;void save();},3000);
  });
  return job;
}

let timer,dirty=false,worker=null,retry,fallback;
function schedule(){
  clearTimeout(timer);
  if(state.until)timer=setTimeout(()=>{if(expire(state,Date.now()))commit();else schedule();},Math.max(0,state.until-Date.now()));
  fallback?.sync();
}
async function renderCurrent(){
  const s=structuredClone(state);
  if(!s.channel)return;
  const ch=await bot.channels.fetch(s.channel);
  if(!ch?.messages||ch.guildId!==guildId)throw Error('تعذر الوصول لشات /setup.');
  await sync(ch,s,()=>{
    // Persist message receipts without overwriting newer turns received during I/O.
    if(state.channel!==s.channel)return;
    if(state.panel===s.panel&&JSON.stringify(state.slots)===JSON.stringify(s.slots))return;
    state.panel=s.panel;state.slots=structuredClone(s.slots);return save();
  });
}
function refresh(){
  dirty=true;clearTimeout(retry);
  if(!worker){
    worker=(async()=>{while(dirty){dirty=false;await renderCurrent();}})()
      .catch(e=>{console.warn('تعذر تحديث اللوحة',e.code||e.name);retry=setTimeout(refresh,1500);})
      .finally(()=>{worker=null;if(dirty)refresh();});
  }
  return worker;
}
function commit(){save();schedule();void refresh();}
async function membership(i){
  if(i.guildId===guildId)return access(i.member);
  const guild=await bot.guilds.fetch(guildId);
  try{const m=await guild.members.fetch({user:i.user.id,force:true});return access(m);}
  catch(e){if(Number(e.code)===10007)return {member:false,admin:false};throw e;}
}
async function handle(i,auth){
  if(expire(state,Date.now()))commit();
  const {admin,member}=auth;
  if(i.isMessageContextMenuCommand()){
    if(!state.channel)throw Error('نفّذ /setup في شات التحكم أولًا.');
    const page=parse(i.targetMessage,{guildId:i.guildId,channelId:i.channelId,source});
    if(!admin)throw Error('التحكم مخصص لصاحب رتبة التحكم.');
    if(i.commandName===append&&!admin)throw Error('ضم الصفحات متاح لصاحب رتبة التحكم.');
    const s=structuredClone(state);
    if(receive(s,page,i.commandName===append,Date.now())){state=s;commit();return 'تمت مشاركة التحديث.';}
    return 'لم يُنشر تحديث جديد.';
  }
  if(i.guildId!==guildId||!admin)throw Error('التحكم مخصص للرتبة المحددة في سيرفر التحكم.');
  if(i.isChatInputCommand()&&['setup','حالة'].includes(i.commandName)){
    if(state.channel!==setupPanel.CONTROL_CHANNEL){
      const oldId=state.channel;
      if(worker)await worker;
      if(oldId){
        const old=await bot.channels.fetch(oldId).catch(()=>null);
        if(old)for(const slot of state.slots||[{id:state.panel}])await remove(old,slot?.id).catch(()=>{});
      }
      state.panel=null;state.slots=[];state.channel=setupPanel.CONTROL_CHANNEL;
    }
    if(i.commandName==='حالة'&&i.options.getBoolean('إنهاء')){state.closedThrough=state.last?.id||state.closedThrough;clearTurn(state);state.gameSeen=false;}
    commit();await setupPanel.publish(bot,guildId,state,accounts,save);return 'v1.9.1 — تم نشر الربط في <#'+setupPanel.LINK_CHANNEL+'> والتحكم في <#'+setupPanel.CONTROL_CHANNEL+'>.';
  }
  if(i.channelId!==state.channel)throw Error('استخدم شات /setup.');
  if(i.isChatInputCommand()){
    if(['ربط','فصل'].includes(i.commandName)){
      const user=i.options.getUser('حساب',true);
      if(user.bot)throw Error('اختر حساب لاعب.');
      const ids=new Set(state.linked);
      if(i.commandName==='ربط')ids.add(user.id);else ids.delete(user.id);
      state.linked=[...ids];
      if(expire(state,Date.now()))commit();else save();
      return (i.commandName==='ربط'?'تم تفعيل متابعة أدوار ':'تم إيقاف متابعة أدوار ')+user.username+'.';
    }
    if(i.options.getBoolean('إنهاء')){
      state.closedThrough=state.last?.id||state.closedThrough;clearTurn(state);state.gameSeen=false;commit();
    }else void refresh();
    return 'عدد الحسابات المرتبطة: '+state.linked.length+(state.panel?'\nhttps://discord.com/channels/'+guildId+'/'+state.channel+'/'+state.panel:'');
  }
  if(!i.isButton()||!state.slots?.some(slot=>slot.id===i.message.id))throw Error('استخدم أزرار الدور الحالي.');
  const [act,rev,value]=i.customId.split(':');
  if(act!=='select'||!(state.until>Date.now())||!state.linked.includes(state.turn?.actor))throw Error('انتهت مهلة الاختيار أو تغير الدور.');
  const candidate=structuredClone(state);
  if(state.enabled===false)throw Error('التحكم متوقف. اضغط تشغيل الكل.');
  change(candidate,rev,value);
  if(state.pick)throw Error('تم تنفيذ اختيار هذا الدور بالفعل.');
  if(!fallback.manual())throw Error('بدأ تنفيذ الاختيار التلقائي لهذا الدور.');
  candidate.turnFallback=structuredClone(state.turnFallback);
  await save();
  await accounts.execute(state,value);
  if(value.startsWith('e')){candidate.pick=null;candidate.pickUrl=null;}
  state=candidate;commit();
  return 'تم إرسال اختيارك إلى أرينا: '+state.pick;
}
let queue=Promise.resolve();
const accounts=new Accounts(source,message=>{
  if(!initialized||stopping)return;
  if(joinButton(message)){
    const started=accounts.autoJoin(message,state,async result=>{
      state.controlStatus=result;save();
      if(state.channel){const ch=await bot.channels.fetch(state.channel);await setupPanel.publish(bot,guildId,state,accounts,save);}
    });
    if(started)void save();
    return;
  }
  let page;
  try{page=parse(message,{guildId:message.guildId,channelId:message.channelId,source});}
  catch{return;}
  fallback?.observe(page);
  const job=queue.then(()=>{
    const next=structuredClone(state);
    const linked=next.linked;
    next.linked=linked.filter(id=>accounts.clients.has(id));
    try{if(inbox.receive(next,page,Date.now())){next.linked=linked;state=next;commit();}}
    catch{}
  });
  queue=job.catch(()=>{});
});

accounts.getState=()=>state;
fallback=new TurnFallback({getState:()=>state,
  connected:id=>accounts.clients.has(id)&&accounts.clients.get(id).isReady?.()!==false,
  execute:(snapshot,options)=>accounts.executeFallback(snapshot,options),save,
  changed:()=>commit(),enqueue:task=>{const job=queue.then(task);queue=job.catch(()=>{});return job;}
});
accounts.onTurnDelete=id=>{if(initialized&&!stopping&&state.parts?.some(p=>p.id===id)){fallback.suspend();void save();}};
accounts.onDisconnect=id=>{if(initialized&&!stopping&&state.turn?.actor===id){fallback.suspend();void save();}};

bot.on('interactionCreate',async i=>{
  if(!i.customId?.startsWith('control:'))return;
  try{
    const auth=await membership(i);
    let action=i.customId.split(':')[1],selectedAccount=null,fromPicker=false;
    const expectedChannel=action==='login'?setupPanel.LINK_CHANNEL:setupPanel.CONTROL_CHANNEL;
    if(i.guildId!==guildId||i.channelId!==expectedChannel||!auth.member)
      throw Error('استخدم اللوحة في الشات المخصص لها.');
    if(!allowedControl(auth,action))throw Error(action==='login'?'تحتاج رتبة ربط الحسابات أو رتبة التحكم.':'هذا الزر لصاحب رتبة التحكم.');
    if(i.isButton()&&action==='accounts'){
      const request=accountPicker.pageRequest(i.customId,i.user.id);
      await i.update(accountPicker.picker(request.action,accounts,state,i.user.id,request.page));return;
    }
    if(i.isStringSelectMenu()&&action==='select'){
      const choice=accountPicker.selection(i.customId,i.values,i.user.id,accounts);
      action=choice.action;selectedAccount=choice.id;fromPicker=true;
      if(action==='delay'){await i.showModal(accountPicker.delayModal(selectedAccount,accounts,state));return;}
      if(['account_off','account_delete'].includes(action)&&selectedAccount===state.turn?.actor)fallback.suspend();
    }
    if(i.isButton()){
      if(!state.setupLocations?.some(slot=>slot.id===i.message.id&&slot.channel===i.channelId))throw Error('استخدم اللوحة الحالية.');
      if(action==='off')fallback.suspend();
      if(action==='choice_off'){state.autoChoice=false;fallback.sync();}
      if(action==='login'){await i.showModal(setupPanel.modal(action));return;}
      if(accountPicker.actions.includes(action)){
        await i.reply({...accountPicker.picker(action,accounts,state,i.user.id),flags:MessageFlags.Ephemeral});return;
      }
    }
    if(fromPicker)await i.deferUpdate();else await i.deferReply({flags:MessageFlags.Ephemeral});
    const job=queue.then(async()=>{
      if(i.isModalSubmit()&&action==='login'){
        const token=i.fields.getTextInputValue('value').trim();
        const added=await accounts.start([token],0,auth.admin?null:i.user.id);
        state.linked=[...new Set([...state.linked,...added])];
        state.deletedTokenHashes=(state.deletedTokenHashes||[]).filter(hash=>hash!==tokenHash(token));
        state.controlStatus='تم ربط الحساب.';
      }else if(i.isModalSubmit()&&action==='delay'){
        const milliseconds=setupPanel.parseDelay(i.fields.getTextInputValue('value'));
        const id=accountPicker.delayAccount(i.customId,accounts);
        state.joinDelays??={};state.joinDelays[id]=milliseconds;
        state.controlStatus='تم ضبط توقيت <@'+id+'> على '+milliseconds+' ملي ثانية.';
      }else if(fromPicker&&action==='account_delete'){
        const id=selectedAccount;accountPicker.connected(accounts,id);
        deleteAccount(state,accounts,id);
        state.controlStatus='تم حذف الحساب '+id+' وتوكنه وإعداداته.';
        commit();
      }else if(fromPicker&&['account_off','account_on'].includes(action)){
        const id=selectedAccount;accountPicker.connected(accounts,id);
        if(!accounts.tokens.has(id))throw Error('هذا الحساب غير مربوط.');
        setAccount(state,accounts,id,action==='account_on');
        if(expire(state,Date.now()))commit();
        state.controlStatus='تم تحديث إعدادات الحساب '+id+'.';
      }else if(action==='join'){
        if(state.enabled===false)throw Error('شغّل التحكم أولًا.');
        if(accounts.joinRun)throw Error('دخول الحسابات جارٍ بالفعل.');
        state.controlStatus='جارٍ دخول الحسابات حسب التأخير المحدد.';
        void accounts.joinAll(state,async result=>{
          state.controlStatus=result;save();
          await setupPanel.publish(bot,guildId,state,accounts,save);
        }).catch(async error=>{
          state.controlStatus=/^[\u0600-\u06ff]/.test(error.message)?error.message:'تعذر دخول الحسابات.';
          save();await setupPanel.publish(bot,guildId,state,accounts,save).catch(()=>{});
        });
      }else if(i.isButton()&&['choice_on','choice_off'].includes(action)){
        state.autoChoice=action==='choice_on';
        fallback.sync();void refresh();
        state.controlStatus=state.autoChoice?'تم تشغيل الاختيار التلقائي بآخر 3 ثوانٍ.':'تم إيقاف الاختيار التلقائي بآخر 3 ثوانٍ.';
      }else if(action==='on'||action==='off'){
        setAll(state,accounts,action==='on');
        if(expire(state,Date.now()))commit();else void refresh();
        state.controlStatus=state.enabled?'تم تشغيل كل الحسابات والدخول التلقائي.':'تم إيقاف كل الحسابات والدخول التلقائي.';
      }else if(action!=='refresh')throw Error('هذا الزر قديم؛ نفّذ /setup لتحديث اللوحة.');
      await save();
      fallback.sync();
      await setupPanel.publish(bot,guildId,state,accounts,save);
    });
    queue=job.catch(()=>{});
    await job;
    await i.editReply({content:'تم تحديث اللوحة وحفظ الإعدادات في MongoDB.',components:[]});
  }catch(error){
    const text=explain(error);
    if(i.deferred)await i.editReply({content:text,components:[]}).catch(()=>{});
    else await i.reply({content:text,flags:MessageFlags.Ephemeral}).catch(()=>{});
  }
});
bot.on('interactionCreate',async i=>{
  if(i.customId?.startsWith('control:'))return;
  if(!(i.isButton()||i.isMessageContextMenuCommand()&&[share,append].includes(i.commandName)||i.isChatInputCommand()&&['setup','حالة','ربط','فصل'].includes(i.commandName)))return;
  // Reserve a valid manual click before asynchronous acknowledgement or queued
  // network work, so the deadline cannot overtake a controller's choice.
  if(i.isButton()&&i.guildId===guildId&&i.channelId===state.channel&&access(i.member).admin&&
    state.enabled!==false&&state.linked.includes(state.turn?.actor)&&state.until>Date.now()&&!state.pick&&
    state.slots?.some(slot=>slot.id===i.message.id)){
    const [action,rev,value]=i.customId.split(':');
    if(action==='select')try{change(structuredClone(state),rev,value);if(fallback.manual())void save();}catch{}
  }
  // Start verification alongside acknowledgement, keeping incoming turns in order.
  const ready=Promise.all([i.deferReply({flags:MessageFlags.Ephemeral}),membership(i)]);
  ready.catch(()=>{});
  const job=queue.then(async()=>{const [,auth]=await ready;const result=await handle(i,auth);await save();return result;});
  queue=job.catch(()=>{});
  try{await i.editReply(await job);}
  catch(e){
    const text=explain(e);
    if(i.deferred)await i.editReply(text).catch(()=>{});
  }
});
bot.once('ready',async()=>{
  try{
    if(expire(state,Date.now()))save();
    schedule();if(state.channel)void refresh();
    const guild=await bot.guilds.fetch(guildId);
    for(const name of [share,append])await bot.application.commands.create({name,type:3,integrationTypes:[1],contexts:[0]});
    await guild.commands.create({name:'setup',description:'تحديد شات أزرار الروليت'});
    for(const name of ['ربط','فصل'])await guild.commands.create({name,description:name==='ربط'?'متابعة دور حساب':'إيقاف متابعة حساب',options:[{type:6,name:'حساب',description:'حساب اللاعب',required:true}]});
    await guild.commands.create({name:'حالة',description:'حالة الروليت',options:[{type:5,name:'إنهاء',description:'تنظيف اللوحة بعد إعلان الفائز'}]});
    if(state.channel)await setupPanel.publish(bot,guildId,state,accounts,save);
    console.log('Arena Control v1.9.1 | Link: '+setupPanel.LINK_CHANNEL+' | Control: '+setupPanel.CONTROL_CHANNEL);
  }catch(e){console.error('تعذر تسجيل أوامر الروليت.',e.code||e.name);bot.destroy();process.exitCode=1;}
});
Promise.resolve().then(async()=>{
  const document=await store.connect();
  if(document&&document.schemaVersion!==1)throw Error('إصدار بيانات MongoDB غير مدعوم.');
  state=document?.state||(fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):{rev:0});
  state.linked??=[];state.autoJoin??=true;state.autoChoice??=true;state.rev??=0;
  const saved=document?.accounts||[];
  const configured=JSON.parse(process.env.ACCOUNT_TOKENS||'[]');
  if(!Array.isArray(configured)||configured.some(t=>typeof t!=='string'||!t.trim()))throw Error('ACCOUNT_TOKENS must be a JSON array.');
  const failed=await restoreAccounts(accounts,state,saved,configured);
  accounts.autoSeen=new Set(state.autoJoinSeen||[]);
  if(expire(state,Date.now()))state.gameSeen=false;
  state.controlStatus='تمت استعادة '+accounts.clients.size+' حساب من MongoDB والإعدادات.'+(failed?' تعذر اتصال '+failed+' حساب؛ بياناتها المحفوظة لم تُحذف.':'');
  await save();
  await bot.login(process.env.BOT_TOKEN);
  initialized=true;
  schedule();
}).catch(async()=>{
  console.error('تعذر التشغيل: تحقق من MONGODB_URI وصلاحيات قاعدة البيانات ومتغيرات البوت.');
  stopping=true;fallback.close();clearTimeout(persistenceRetry);clearTimeout(timer);clearTimeout(retry);
  accounts.close();bot.destroy();await store.client.close().catch(()=>{});process.exitCode=1;
});

for(const signal of ['SIGINT','SIGTERM'])process.once(signal,async()=>{
  stopping=true;fallback.close();clearTimeout(timer);clearTimeout(retry);clearTimeout(persistenceRetry);
  accounts.cancelJoin();
  const deadline=setTimeout(()=>process.exit(1),15000);deadline.unref();
  try{await queue;if(worker)await worker;await save();await store.close();}
  catch{console.error('تعذر إكمال الحفظ عند الإيقاف.');process.exitCode=1;}
  finally{accounts.close();bot.destroy();clearTimeout(persistenceRetry);clearTimeout(retry);clearTimeout(deadline);process.exit(process.exitCode||0);}
});
