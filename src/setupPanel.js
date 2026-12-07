'use strict';
const {step}=require('./errors');
const button = (id, label, style) => ({ type: 2, custom_id: id, label, style });
const row = buttons => ({ type: 1, components: buttons });
const LINK_CHANNEL='1577977655607693323';
const CONTROL_CHANNEL='1578022268070535269';
const color = 0x8255ee;

function panels(state, accounts) {
  const clients = [...accounts.clients.values()];
  const enabled = state.enabled !== false;
  return [
    {
      embeds: [{
        footer:{text:'Arena Control v1.9.1 • Split Channels'}, color, title: 'ربط حسابات الروليت',
        description: 'رتبة 1548149425866547230 تستطيع ربط حسابها الشخصي. الإدارة والتحكم حصريًا لرتبة 1331994349642321920. بعد الربط يتولى صاحب رتبة التحكم تشغيل الحسابات من لوحة التحكم في شات 1578022268070535269.\n\n**تنبيه مهم قبل الربط** يستخدم الحساب المرتبط ضغطات آلية على أزرار لعبة Arena لاختيار اللاعب أو الانسحاب. هذا يمنح صاحب رتبة التحكم استخدام حسابك لتنفيذ اختيارات الروليت. قد يخالف شروط Discord ويؤدي إلى تقييد الحساب أو إيقافه. اربط حسابًا تملك صلاحية استخدامه فقط.\n\nتُحفظ الحسابات وتوكناتها وإعداداتها في MongoDB وتُستعاد تلقائيًا بعد إعادة التشغيل.'
      }],
      components: [row([button('control:login', 'دخول وربط حساب', 3)])]
    },
    {
      embeds: [{
        footer:{text:'Arena Control v1.9.1 • Split Channels'}, color, title: 'لوحة التحكم المركزية — الروليت',
        description: [
          '**الدخول التلقائي: ' + (state.autoJoin!==false&&enabled?'✅ مفعّل':'متوقف') + '**',
          '**الحسابات المتصلة: ' + clients.length + '**',
          '**التحكم بالاختيارات: ' + (enabled ? '✅ مفعّل' : '⏸️ متوقف') + '**',
          '**اختيار آخر 3 ثوانٍ: ' + (state.autoChoice!==false?'✅ مفعّل':'⏸️ متوقف') + '**',
          'التأخير مستقل لكل حساب من نفس لحظة بدء الدخول (بالملي ثانية)، بدون فاصل بين الحسابات.',
          '',
          ...clients.slice(0, 20).map(client => '**' + client.user.username.replace(/[*_~`]/g, '') + '**\nالحساب: <@' + client.user.id + '> — ID: ' + client.user.id + '\nتأخير دخول اللعبة: ' + (state.joinDelays?.[client.user.id]||0) + ' ملي ثانية\nدخول تلقائي للحساب: ' + (state.accountAutoJoin?.[client.user.id]===false?'متوقف':'مفعّل') + '\nالاتصال: 🟢 متصل\nمتابعة الدور: ' + (state.linked.includes(client.user.id) ? '✅ مفعّلة' : 'متوقفة')),
          clients.length > 20 ? 'وحسابات إضافية: ' + (clients.length - 20) : '',
          '',
          'آخر حالة: ' + (state.controlStatus || 'جاهز لاستقبال أدوار الحسابات.')
        ].join('\n').slice(0, 4000)
      }],
      components: [row([
        button('control:on', 'تشغيل الكل', 3), button('control:off', 'إيقاف الكل', 4),
        button('control:join', 'دخول اللعبة', 3), button('control:delay', 'توقيت كل حساب', 1), button('control:refresh', 'تحديث', 2)
      ]),row([button('control:account_off','إيقاف حساب',4),button('control:account_on','تشغيل حساب',3),button('control:account_delete','حذف حساب',4)]),
      row([state.autoChoice!==false?button('control:choice_off','إيقاف اختيار آخر 3 ثوانٍ',4):button('control:choice_on','تشغيل اختيار آخر 3 ثوانٍ',3)])]
    }
  ];
}

const publishing=new WeakMap();
function publish(client,guildId,state,accounts,save){
  const previous=publishing.get(client)||Promise.resolve();
  const task=previous.catch(()=>{}).then(()=>publishNow(client,guildId,state,accounts,save));
  publishing.set(client,task);task.catch(()=>{});return task;
}
async function publishNow(client,guildId,state,accounts,save){
  const destinations=await Promise.all([LINK_CHANNEL,CONTROL_CHANNEL].map(id=>step('فتح الشات',id,()=>client.channels.fetch(id))));
  for(const [index,ch] of destinations.entries())if(!ch?.messages||!ch.send||ch.guildId!==guildId)
    throw Error('الشات '+[LINK_CHANNEL,CONTROL_CHANNEL][index]+' ليس شات رسائل في CONTROL_GUILD_ID المحدد.');
  const messages=panels(state,accounts);
  if(!Array.isArray(state.setupLocations))state.setupLocations=(Array.isArray(state.setupMessages)?state.setupMessages:[]).map(id=>id?{id,channel:state.setupChannel}:null);
  for(let index=0;index<messages.length;index++){
    const ch=destinations[index],old=state.setupLocations[index];
    let message;
    if(old?.id&&old.channel===ch.id){
      message=await step('قراءة رسالة اللوحة',ch.id,async()=>{
        try{return await ch.messages.fetch(old.id);}catch(e){if(Number(e.code)===10008)return null;throw e;}
      });
      if(message?.author?.id&&client.user?.id&&message.author.id!==client.user.id)message=null;
    }
    const payload={...messages[index],allowedMentions:{parse:[]}};
    const result=await step('نشر اللوحة',ch.id,async()=>{
      if(message){
        try{return await message.edit(payload);}catch(e){if(![10008,50005].includes(Number(e.code)))throw e;}
      }
      return ch.send(payload);
    });
    state.setupLocations[index]={id:result.id,channel:ch.id};
    state.setupMessages=state.setupLocations.map(x=>x?.id||null);
    state.setupChannel=CONTROL_CHANNEL;
    await step('حفظ إعدادات اللوحة في MongoDB',null,save);
    // Obsolete locations are cleanup only; unavailable old channels must not block setup.
    if(old?.id&&old.channel&&old.channel!==ch.id){
      try{const previous=await client.channels.fetch(old.channel);await previous?.messages?.delete(old.id);}
      catch{console.warn('تعذر تنظيف لوحة قديمة؛ اللوحة الجديدة منشورة.');}
    }
  }
}

function modal(kind) {
  if(kind!=='login')throw Error('اختر الحساب من القائمة في لوحة التحكم.');
  return {
    custom_id: 'control:login:submit',
    title: 'الموافقة وربط حسابك',
    components: [row([{
      type: 4, custom_id: 'value', style: 1, required: true,
      label: 'توكن حسابك — الإرسال يعني موافقتك',
      placeholder: 'توكن الحساب',
      max_length: 300
    }])]
  };
}
function parseDelay(value){
  const text=String(value).trim().replace(/[٠-٩]/g,c=>String(c.charCodeAt(0)-1632));
  if(!/^\d+$/.test(text)||Number(text)>10000)throw Error('أدخل عددًا صحيحًا من 0 إلى 10000 ملي ثانية.');
  return Number(text);
}
module.exports = { publish, modal, panels, parseDelay, LINK_CHANNEL, CONTROL_CHANNEL };
