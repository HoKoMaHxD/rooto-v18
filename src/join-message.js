'use strict';
const {Message}=require('discord.js-selfbot-v13');
const {joinButton}=require('./lobby');

// Public lobby data can be shared; authentication and session always belong to
// the target account. Do not wait for that account's Gateway cache or REST GET.
function joinMessage(client,lobby) {
  if(!lobby.guildId||!lobby.channelId)return null;
  const component=joinButton(lobby);
  if(!component)return null;
  const data=component.toJSON?component.toJSON():component;
  const customId=component.customId||data.custom_id;
  if(!customId)return null;
  const button={type:'BUTTON',customId,disabled:!!data.disabled};
  return {
    id:lobby.id,guildId:lobby.guildId,channelId:lobby.channelId,
    author:lobby.author,applicationId:lobby.applicationId,client,
    flags:{bitfield:lobby.flags?.bitfield??lobby.flags??0},
    components:lobby.components,
    resolveComponent:id=>id===customId?button:null,
    clickButton:Message.prototype.clickButton
  };
}

function joinOutcome(reply,lobby) {
  if(!reply||reply.id===lobby.id)return 'unknown';
  const text=[reply.content,...(reply.embeds||[]).flatMap(e=>[e.title,e.description,...(e.fields||[]).map(f=>f.value)])]
    .filter(Boolean).join('\n').normalize('NFKC').replace(/[\u064B-\u065F\u0670]/g,'');
  if(/تم تسجيل دخولك بنجاح|تم تسجيلك بنجاح|تم انضمامك بنجاح/.test(text))return 'confirmed';
  if(/أنت مسجل|انت مسجل|مسجل بالفعل/.test(text))return 'registered';
  if(/انتهى التسجيل|أغلق التسجيل|التسجيل مغلق|اكتمل العدد|العدد مكتمل/.test(text))return 'closed';
  return 'unknown';
}
module.exports={joinMessage,joinOutcome};
