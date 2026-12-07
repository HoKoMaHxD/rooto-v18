'use strict';
const {importTurn}=require('./turn');
const LIMIT=20000;
const active=turn=>['turn','missing'].includes(turn?.kind);
function clearTurn(s){
  s.turn=null;s.parts=[];s.links={};s.removed={};s.pick=null;s.pickUrl=null;s.until=null;s.turnToken=null;s.turnFallback=null;s.rev++;
}
function expire(s,now){
  if(active(s.turn)&&(!s.linked?.includes(s.turn.actor)||!(s.until>now))){
    s.closedThrough=s.last?.id||s.closedThrough;clearTurn(s);return true;
  }
  return false;
}
function receive(s,page,append,now){
  const parts=s.parts||[];
  const same=parts.find(p=>p.id===page.id);
  const related=parts.some(p=>p.id===page.ref||p.ref===page.id||(p.ref&&p.ref===page.ref));
  if(!active(page)){
    if(!s.gameSeen)return false;
    importTurn(s,page,false);s.until=null;s.turnToken=null;s.turnFallback=null;
    if(page.kind==='winner'){clearTurn(s);s.gameSeen=false;}
    return true;
  }
  // Arena sometimes sends independent consecutive pages without reply references.
  // Unreferenced continuation pages may arrive anywhere in the original turn window.
  // A new explicit owner starts a new turn; never infer across that boundary.
  const burst=active(s.turn)&&s.until>now&&!same&&!page.ambiguous&&
    !page.actor&&parts.length>0&&
    BigInt(page.id)>BigInt(parts[0].id)&&
    page.created>=parts[0].created&&page.created<parts[0].created+LIMIT;
  if(burst)append=true;
  const inherited=!page.actor&&!page.ambiguous&&(same||related||burst)&&s.until>now;
  const actor=page.actor||(inherited?s.turn?.actor:null);
  if(!actor)return false;
  if(!s.linked?.includes(actor)){
    // A subsequent known owner ends the displayed turn without broadcasting
    // that owner's name or any of their choices.
    const newer=s.last&&(BigInt(page.id)>BigInt(s.last.id)||
      (page.id===s.last.id&&page.stamp>s.last.stamp));
    if(active(s.turn)&&!append&&newer&&page.created<=now+1000&&page.created>now-LIMIT){
      s.closedThrough=s.last.id;s.last={id:page.id,stamp:page.stamp};
      clearTurn(s);return true;
    }
    return false;
  }
  const continuation=active(s.turn)&&s.turn.actor===actor&&(same||related||append);
  const origin=page.created;
  if(!Number.isFinite(origin)||origin<=0||origin>now+1000)throw Error('تعذر تأكيد وقت رسالة الدور.');
  // Edits to an old message and later pages cannot grant a fresh 20 seconds.
  const until=continuation?Math.min(s.until,origin+LIMIT):origin+LIMIT;
  if(!(until>now))throw Error('انتهت مهلة العشرين ثانية لهذا الدور.');
  const rev=s.rev,pick=s.pick,pickUrl=s.pickUrl;
  importTurn(s,{...page,actor},append);
  if(continuation&&pick){s.pick=pick;s.pickUrl=pickUrl;}
  if(s.rev!==rev&&!continuation){s.turnToken=actor+':'+page.id+':'+until;s.turnFallback=null;}
  s.until=until;s.gameSeen=true;
  return s.rev!==rev;
}
module.exports={receive,expire,clearTurn,active};
