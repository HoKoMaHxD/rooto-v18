"use strict";
const {receive,active}=require('./window');
// Different connected accounts can deliver the same Discord events in different order.
class PageInbox {
  constructor(){this.pending=new Map();this.boundary=null;}
  receive(state,page,now){
    for(const [id,p] of this.pending)if(p.created+20000<=now)this.pending.delete(id);
    if(!page.actor&&active(page)&&!page.ambiguous){
      if(this.boundary&&BigInt(page.id)<=BigInt(this.boundary))return false;
      const previous=this.pending.get(page.id);
      if(!previous||page.stamp>=previous.stamp)this.pending.set(page.id,page);
      while(this.pending.size>100)this.pending.delete(this.pending.keys().next().value);
    }else if(page.actor||!active(page)){
      if(!this.boundary||BigInt(page.id)>BigInt(this.boundary))this.boundary=page.id;
      for(const id of this.pending.keys())if(BigInt(id)<=BigInt(this.boundary))this.pending.delete(id);
    }
    let changed=receive(state,page,false,now);
    if(!active(state.turn)||!(state.until>now))return changed;
    const anchor=state.parts?.[0];
    if(!anchor)return changed;
    const candidates=[...this.pending.values()].filter(p=>BigInt(p.id)>BigInt(anchor.id)&&p.created>=anchor.created&&p.created<anchor.created+20000)
      .sort((a,b)=>BigInt(a.id)<BigInt(b.id)?-1:1);
    for(const candidate of candidates){
      changed=receive(state,candidate,false,now)||changed;
    }
    return changed;
  }
}
module.exports={PageInbox};
