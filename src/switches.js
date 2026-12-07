'use strict';
function setAll(state,accounts,on){
 const ids=[...new Set([...accounts.tokens.keys(),...(state.linked||[])])];
 state.enabled=on;state.autoJoin=on;state.linked=on?ids:[];
 state.accountAutoJoin??={};for(const id of ids)state.accountAutoJoin[id]=on;
 if(!on)accounts.cancelJoin();
}
function setAccount(state,accounts,id,on){
 if(!accounts.tokens.has(id))throw Error('هذا الحساب غير مربوط.');
 // Starting one account after stopping all must not restart its neighbours.
 if(on&&state.enabled===false)setAll(state,accounts,false);
 state.accountAutoJoin??={};state.accountAutoJoin[id]=on;
 state.linked=on?[...new Set([...state.linked,id])]:state.linked.filter(x=>x!==id);
 if(on){state.enabled=true;state.autoJoin=true;}else accounts.cancelAccount(id);
}
module.exports={setAll,setAccount};
