'use strict';
const {createHash}=require('node:crypto');
const {clearTurn}=require('./window');
const tokenHash=token=>createHash('sha256').update(token).digest('hex');
function deleteAccount(state,accounts,id){
 const token=accounts.tokens.get(id);
 if(!token&&!accounts.clients.has(id))throw Error('هذا الحساب غير مربوط.');
 accounts.cancelAccount(id);
 const client=accounts.clients.get(id);
 if(client){client.removeAllListeners?.();client.destroy();accounts.clients.delete(id);}
 accounts.tokens.delete(id);
 state.linked=(state.linked||[]).filter(x=>x!==id);
 if(state.joinDelays)delete state.joinDelays[id];
 if(state.accountAutoJoin)delete state.accountAutoJoin[id];
 // Prevent a legacy ACCOUNT_TOKENS entry from silently restoring the deleted credential.
 // Only a one-way fingerprint is retained, never the deleted token or account ID.
 if(token)state.deletedTokenHashes=[...new Set([...(state.deletedTokenHashes||[]),tokenHash(token)])];
 if(state.turn?.actor===id){state.closedThrough=state.last?.id||state.closedThrough;clearTurn(state);}
}
module.exports={deleteAccount,tokenHash};
