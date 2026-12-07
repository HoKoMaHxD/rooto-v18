'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {ARENA,parse,choices,importTurn,change}=require('../src/turn');
const actor='123456789012345678', ctx={guildId:'guild',channelId:'room',source:'room'};
const message=(buttons,content='<@'+actor+'>')=>({id:'120',content,author:{id:ARENA},edited_timestamp:'2026-12-03T10:00:00Z',components:[{type:1,components:buttons}]});
const btn=(label,other={})=>({type:2,style:2,label,...other});
const sample=()=>parse(message([btn('Maroo',{emoji:{name:'1️⃣'}}),btn('٢ · IMAD'),btn('3 · kaneki',{disabled:true}),btn('٥ · Maysaa'),btn('طرد عشوائي'),btn('إنسحاب')]),ctx);
const initial=()=>({last:null,rev:0,turn:null});
test('يحفظ أرقام أرينا ذات الفراغات ويقرأ الرقم من الإيموجي أو نص الزر',()=>{
 const t=sample();assert.equal(t.actor,actor);assert.deepEqual(t.players.map(p=>p.number),['1','2','5']);assert.match(t.url,/room\/120$/);assert.deepEqual(t.actions,['random','withdraw']);
});
test('أزرار الدور المعطّلة تعطي قائمة فارغة',()=>{
 const t=parse(message([btn('5 Maysaa',{disabled:true}),btn('انسحاب',{disabled:true})]),ctx);
 assert.deepEqual(choices(t),[]);
});
test('يفصل تنبيه الجولة الأخيرة عن إعلان الفائز',()=>{
 assert.equal(parse(message([],'الجولة القادمة هي الأخيره من تختاره العجلة يفوز باللعبة'),ctx).kind,'final');
 const s=initial();importTurn(s,sample());importTurn(s,{...parse(message([],'فوز مستحق <@'+actor+'>'),ctx),id:'121'});
 assert.equal(s.turn,null);assert.equal(s.closedThrough,'121');assert.throws(()=>importTurn(s,sample()));
});
test('تحديث نفس الرسالة يزيل المطرود ويرفض اختيارًا قديمًا',()=>{
 const s=initial();importTurn(s,sample());const r=s.rev;change(s,r,'p5');assert.match(s.pick,/Maysaa/);
 const t=sample();t.players.pop();t.stamp++;importTurn(s,t);assert.equal(s.pick,null);assert.throws(()=>change(s,r,'p5'));assert.throws(()=>change(s,s.rev,'p5'));
});
test('تكرار المشاركة يحفظ الاختيار، والرسالة القديمة لا تلغي الأحدث',()=>{
 const s=initial();importTurn(s,sample());change(s,s.rev,'random');importTurn(s,sample());assert.equal(s.pick,'طرد عشوائي');assert.throws(()=>importTurn(s,{...sample(),id:'119'}));
});
test('يتحقق من البوت والروم والأرقام المتكررة',()=>{
 assert.throws(()=>parse({...message([]),author:{id:'other'}},ctx));assert.throws(()=>parse(message([]),{...ctx,source:'else'}));assert.throws(()=>parse(message([btn('5 Sana'),btn('5 Ali')]),ctx));
});
test('عند مشاركة رسالة الإجراءات وحدها يطلب صفحة الأسماء، ويقبل صفحة اللاعبين السابقة من الدور',()=>{
 const s=initial(),actions=parse({...message([btn('انسحاب'),btn('طرد عشوائي')]),id:'121'},ctx);
 importTurn(s,actions);assert.equal(s.turn.kind,'missing');
 const page=parse(message([btn('Maysaa',{emoji:{name:'number_5'}}),btn('1 · Maroo')]),ctx);
 importTurn(s,page);assert.deepEqual(choices(s.turn).map(x=>x.label),['1 Maroo','5 Maysaa']);
});
test('رسالتان بينهما مرجع صريح تعطيان قائمة الأسماء مع الإجراء',()=>{
 const s=initial();importTurn(s,parse(message([btn('5 Maysaa')]),ctx));
 importTurn(s,parse({...message([btn('انسحاب')]),id:'121',message_reference:{message_id:'120'}},ctx));
 assert.equal(s.turn.kind,'turn');assert.deepEqual(choices(s.turn).map(x=>x.value),['p5','withdraw']);
});
test('يقرأ خيارات اللاعبين من قائمة أرينا أيضًا',()=>{
 const t=parse(message([{type:3,options:[{label:'5 · Maysaa',value:'x'},{label:'8 · Ali',value:'y'}]}]),ctx);
 assert.deepEqual(t.players,[{number:'5',name:'Maysaa'},{number:'8',name:'Ali'}]);
});
