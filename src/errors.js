'use strict';
function explain(error,stage='تنفيذ الأمر',channel){
 const code=Number(error?.code),where=channel?' في الشات '+channel:'';
 if(/^[\u0600-\u06ff]/.test(error?.message||''))return error.message;
 let detail;
 if(code===50001)detail='البوت لا يستطيع الوصول للشات. فعّل عرض القناة.';
 else if(code===50013)detail='صلاحيات البوت ناقصة. تحقق من عرض القناة وقراءة السجل وإرسال الرسائل وتضمين الروابط.';
 else if(code===10003)detail='الشات غير موجود أو غير متاح للبوت.';
 else if(code===50005)detail='الرسالة القديمة ليست مملوكة لهذا البوت.';
 else if(code===50035)detail='Discord رفض بيانات الرسالة (50035).';
 else if(/^Mongo/.test(error?.name||''))detail='تعذر حفظ MongoDB. تحقق من الاتصال وصلاحية الكتابة.';
 else detail='خطأ داخلي'+(Number.isFinite(code)?'؛ رمز '+code:'')+'.';
 return 'تعذر '+stage+where+': '+detail;
}
async function step(stage,channel,fn){try{return await fn();}catch(e){throw Error(explain(e,stage,channel));}}
module.exports={explain,step};
