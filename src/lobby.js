'use strict';
const {ARENA}=require('./turn');
function isRouletteCommand(content){return /^\s*\+(?:r|روليت)\s*$/i.test(content||'');}
function joinButton(message){
  if(message.author?.id!==ARENA)return null;
  for(const row of message.components||[])for(const component of row.components||[]){
    const data=component.toJSON?component.toJSON():component;
    if(data.type===2&&data.style!==5&&!data.disabled&&
      /^(?:دخول|انضمام|إنضمام|انضم|مشاركة|اشتراك|تسجيل|join)(?:\s+(?:اللعبة|للعبة|الروليت))?$/i.test((data.label||'').trim()))return component;
  }
  return null;
}

async function isRouletteLobby(channel,lobby,now=Date.now()){
  if(lobby.author?.id!==ARENA||!joinButton(lobby)||!lobby.createdTimestamp||now-lobby.createdTimestamp>120000)return false;
  const history=await channel.messages.fetch({before:lobby.id,limit:50});
  return lobbyFromHistory(history,lobby,now);
}
function lobbyFromHistory(history,lobby,now=Date.now()){
  if(lobby.author?.id!==ARENA||!joinButton(lobby)||!lobby.createdTimestamp||now-lobby.createdTimestamp>120000)return false;
  const older=[...history.values()].filter(m=>BigInt(m.id)<BigInt(lobby.id)).sort((a,b)=>BigInt(a.id)>BigInt(b.id)?1:-1).reverse();
  for(const message of older){
    // A second registration after the same command is not assumed to be roulette.
    if(message.author?.id===ARENA&&joinButton(message))return false;
    if(!message.author?.bot&&/^\s*\+/.test(message.content||'')){
      const delta=lobby.createdTimestamp-message.createdTimestamp;
      return isRouletteCommand(message.content)&&delta>=0&&delta<=30000;
    }
  }
  return false;
}
module.exports={joinButton,isRouletteLobby,lobbyFromHistory,isRouletteCommand};
