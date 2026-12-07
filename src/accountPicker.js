'use strict';
const titles={delay:'توقيت كل حساب',account_off:'إيقاف حساب',account_on:'تشغيل حساب',account_delete:'حذف حساب'};
const PAGE_SIZE=25;
const actions=Object.keys(titles);
function connected(accounts,id){
  const client=accounts.clients.get(id);
  if(!client?.user||client.isReady?.()===false)throw Error('هذا الحساب لم يعد متصلًا؛ افتح القائمة مجددًا.');
  return client;
}
function validateAction(action){if(!actions.includes(action))throw Error('قائمة غير صالحة؛ افتح الخيار من لوحة التحكم.');}
function picker(action,accounts,state,owner,page=0){
  validateAction(action);
  const clients=[...accounts.clients].filter(([,client])=>client.user&&client.isReady?.()!==false);
  if(!clients.length)return {content:'لا توجد حسابات متصلة حاليًا.',components:[],allowedMentions:{parse:[]}};
  const pages=Math.ceil(clients.length/PAGE_SIZE);
  page=Math.max(0,Math.min(Number.isSafeInteger(page)?page:0,pages-1));
  const options=clients.slice(page*PAGE_SIZE,(page+1)*PAGE_SIZE).map(([id,client])=>{
    const user=client.user;
    const name=user.globalName&&user.globalName!==user.username?user.globalName+' (@'+user.username+')':'@'+user.username;
    const enabled=state.enabled!==false&&state.linked?.includes(id)&&state.accountAutoJoin?.[id]!==false;
    return {label:name.slice(0,100),value:id,description:(id+' • '+(enabled?'مفعّل':'متوقف')+' • '+(state.joinDelays?.[id]||0)+' ms').slice(0,100)};
  });
  const components=[{type:1,components:[{type:3,custom_id:'control:select:'+action+':'+owner,
    placeholder:'اختر الحساب — '+titles[action],min_values:1,max_values:1,options}]}];
  if(pages>1)components.push({type:1,components:[
    {type:2,style:2,label:'السابق',custom_id:'control:accounts:'+action+':'+owner+':'+Math.max(0,page-1),disabled:page===0},
    {type:2,style:2,label:'التالي',custom_id:'control:accounts:'+action+':'+owner+':'+Math.min(pages-1,page+1),disabled:page===pages-1}
  ]});
  return {content:'**'+titles[action]+'** — اختر من الحسابات المتصلة'+(pages>1?' (صفحة '+(page+1)+' من '+pages+')':'')+
    (action==='account_delete'?'\nاختيار الحساب يحذفه من البوت مع توكنه وإعداداته.':''),components,allowedMentions:{parse:[]}};
}
function parse(customId,userId,type){
  const parts=customId.split(':');
  if(parts[0]!=='control'||parts[1]!==type||parts.length!==(type==='accounts'?5:4))throw Error('هذه القائمة قديمة؛ افتحها مجددًا.');
  const [, ,action,owner]=parts;validateAction(action);
  if(owner!==userId)throw Error('افتح قائمة خاصة بك من لوحة التحكم.');
  return {action,parts};
}
function selection(customId,values,userId,accounts){
  const {action}=parse(customId,userId,'select');
  if(values?.length!==1)throw Error('اختر حسابًا واحدًا من القائمة.');
  const id=values[0];connected(accounts,id);return {action,id};
}
function pageRequest(customId,userId){
  const {action,parts}=parse(customId,userId,'accounts');
  if(!/^\d+$/.test(parts[4])||!Number.isSafeInteger(Number(parts[4])))throw Error('صفحة غير صالحة.');
  return {action,page:Number(parts[4])};
}
function delayModal(id,accounts,state){
  const client=connected(accounts,id);
  return {custom_id:'control:delay:submit:'+id,title:('توقيت @'+client.user.username).slice(0,45),components:[{type:1,components:[{
    type:4,custom_id:'value',style:1,required:true,label:'التأخير بالملي ثانية: من 0 إلى 10000',
    value:String(state.joinDelays?.[id]||0),max_length:5
  }]}]};
}
function delayAccount(customId,accounts){
  const parts=customId.split(':');
  if(parts.length!==4||parts[0]!=='control'||parts[1]!=='delay'||parts[2]!=='submit')throw Error('افتح توقيت الحساب من القائمة الجديدة.');
  connected(accounts,parts[3]);return parts[3];
}
module.exports={actions,picker,selection,pageRequest,delayModal,delayAccount,connected};
