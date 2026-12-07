'use strict';
const {tokenHash}=require('./deleteAccount');
async function restoreAccounts(accounts,state,saved,configured){
  let failed=0;
  for(const record of saved){
    accounts.tokens.set(record.id,record.token);
    try{await accounts.start([record.token],0,record.id);}catch{failed++;}
  }
  const known=new Set(accounts.tokens.keys());
  for(const token of configured){
    if(state.deletedTokenHashes?.includes(tokenHash(token)))continue;
    try{await accounts.start([token]);}catch{failed++;}
  }
  const additions=[...accounts.clients.keys()].filter(id=>!known.has(id));
  state.linked=[...new Set([...state.linked,...additions])];
  return failed;
}
module.exports={restoreAccounts};
