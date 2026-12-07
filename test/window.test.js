'use strict';
const {test}=require('node:test'),a=require('node:assert/strict');
const {receive,expire}=require('../src/window');
const {parse,ARENA}=require('../src/turn');
const actor='111111111111111111',other='222222222222222222',start=100000;
const s=()=>({linked:[actor],rev:0});
const page=(id='101',extra={})=>({id,actor,created:start,stamp:start,kind:'turn',actions:[],players:[{number:'8',name:'Ali'}],url:id,...extra});
test('يعرض فقط دور حساب مرتبط ويحسب الوقت من المصدر',()=>{
 const state=s();a.equal(receive(state,page('99',{actor:other}),false,start),false);a.equal(state.turn,undefined);
 receive(state,page(),false,start+12000);a.equal(state.until-(start+12000),8000);
 a.equal(receive(state,page(),false,start+19000),false);
 a.equal(expire(state,start+19999),false);a.equal(expire(state,start+20000),true);
 a.equal(state.turn,null);a.throws(()=>receive(state,page('101',{stamp:start+30000}),false,start+30000));
});
test('تعديل وصفحة إضافية لا يجددان مهلة الدور، الدور التالي يحصل على مهلته',()=>{
 const state=s();receive(state,page(),false,start+5000);
 receive(state,page('102',{ref:'101',actor:null,created:start+10000,stamp:start+10000,players:[{number:'7',name:'S'}]}),true,start+11000);
 a.equal(state.until,start+20000);
 a.equal(receive(state,page('103',{actor:null}),true,start+11500),true);
 a.equal(state.turn.players.filter(p=>p.number==='8').length,1);a.equal(state.until,start+20000);
 const otherPage=page('104',{actor:other,created:start+12000});a.equal(receive(state,otherPage,false,start+13000),true);a.equal(state.turn,null);
 receive(state,page('105',{created:start+21000,stamp:start+21000}),false,start+21500);a.equal(state.until,start+41000);
});
test('يفصل بين منشن المطرود وصاحب الدور ويرفض المنشن الملتبس',()=>{
 const ctx={guildId:'g',source:'c',channelId:'c'},m={author:{id:ARENA},id:'101',createdTimestamp:start,components:[{type:2,label:'8 Ali'}]};
 a.equal(parse({...m,content:'تم طرد <@'+other+'> بالطرد العشوائي\nالدور على <@'+actor+'>'},ctx).actor,actor);
 a.equal(parse({...m,content:'<@'+other+'> <@'+actor+'>'},ctx).actor,null);
});
test('الرقم يختفي عند الطرد ويعود بعد الإنعاش حتى مع وجود نسخة قديمة في صفحة ثانية',()=>{
 const state=s();receive(state,page(),false,start);
 receive(state,page('102',{ref:'101',created:start+1,stamp:start+1}),true,start+1);
 receive(state,page('102',{ref:'101',stamp:start+2,players:[],disabledNumbers:['8']}),true,start+2);
 a.deepEqual(state.turn.players,[]);
 receive(state,page('102',{ref:'101',stamp:start+3}),true,start+3);
 a.deepEqual(state.turn.players,[{number:'8',name:'Ali'}]);
});
test('الترقية وفصل صاحب الدور والاستعادة بعد انقضاء الوقت تغلق الأزرار',()=>{
 const state=s();state.turn=page();a.ok(expire(state,start));receive(state,page('102'),false,start);
 const restart=JSON.parse(JSON.stringify(state));a.ok(expire(restart,start+21000));
 state.linked=[];a.ok(expire(state,start+2000));a.equal(state.turn,null);
});
test('يجمع ثلاث صفحات متتابعة دون مراجع ولا يمدد الوقت',()=>{
 const state=s();receive(state,page(),false,start);
 receive(state,page('102',{actor:null,created:start+100,stamp:start+100,players:[{number:'9',name:'B'}]}),false,start+100);
 receive(state,page('103',{actor:null,created:start+200,stamp:start+200,players:[{number:'10',name:'C'}]}),false,start+200);
 a.deepEqual(state.turn.players.map(x=>x.number),['8','9','10']);
 a.equal(state.until,start+20000);
 receive(state,page('104',{created:start+1000,stamp:start+1000}),false,start+1000);
 a.deepEqual(state.turn.players.map(x=>x.number),['8']);
});
test('إعلان الجولة الأخيرة لا ينهي اللعبة وبطاقة الفائز تنظفها حتى لو الفائز غير مرتبط',()=>{
 const state=s();receive(state,page(),false,start);
 const context={guildId:'g',channelId:'c',source:'c'};
 const final=parse({id:'102',author:{id:ARENA},content:'تم طرد <@'+actor+'>، سوف تبدأ الجولة القادمة قريباً!\nالجولة القادمة هي الأخيرة من تختاره العجلة يفوز باللعبة!',createdTimestamp:start+1,components:[]},context);
 a.equal(final.kind,'final');receive(state,final,false,start+1);a.equal(state.gameSeen,true);
 const winner={id:'103',author:{id:ARENA},content:'<@'+other+'>',createdTimestamp:start+2,attachments:[{url:'https://example.com/winner.png'}],components:[{type:1,components:[{type:2,style:2,disabled:true,label:'الحظ: 15 الفوزات: 15'}]}]};
 const parsed=parse(winner,context);a.equal(parsed.kind,'winner');receive(state,parsed,false,start+2);
 a.equal(state.gameSeen,false);a.equal(state.turn,null);a.deepEqual(state.parts,[]);
 a.throws(()=>parse({...winner,attachments:[]},context));
 a.throws(()=>parse({...winner,author:{id:'another'}},context));
 receive(state,page('104',{created:start+30000,stamp:start+30000}),false,start+30000);a.equal(state.turn.actor,actor);
});
