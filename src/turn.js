'use strict';
const {createHash}=require('node:crypto');
const ARENA='995439183650889888';
const ROLE='1331994349642321920';
const normalize=(s='')=>String(s).normalize('NFKC').replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFE0F\u20E3\u064B-\u065F]/g,'').trim();
const digits=s=>s.replace(/[٠-٩]/g,c=>String(c.charCodeAt(0)-1632)).replace(/[۰-۹]/g,c=>String(c.charCodeAt(0)-1776));
function parse(m,context){
  if(m.author?.id!==ARENA)throw Error('اختر رسالة من بوت Arena Games.');
  const guild=context.guildId,channel=context.channelId;
  if(!guild||channel!==context.source)throw Error('اختر رسالة من روم أرينا المحدد.');
  const text=normalize([m.content,...(m.embeds||[]).flatMap(e=>[e.title,e.description,e.footer?.text,...(e.fields||[]).map(f=>f.name+' '+f.value)])].filter(Boolean).join('\n'));
  // A result can mention the eliminated player immediately before the turn owner.
  const ownerText=text.replace(/(?:تم\s+(?:طرد|[إاأ]نعاش)|(?:طُ?رد|أُنعش)\s+اللاعب)[\s\p{P}\p{S}]*?(?:(?:اللاعب|العضو|الحساب)\s+)?<@!?\d{17,20}>/gu,'');
  const mentions=[...new Set([...ownerText.matchAll(/<@!?(\d{17,20})>/g)].map(x=>x[1]))];
  const actor=mentions.length===1?mentions[0]:null;
  const created=m.createdTimestamp||Date.parse(m.timestamp)||(/^\d{17,20}$/.test(m.id)?Number(BigInt(m.id)>>22n)+1420070400000:0);
  const base={id:m.id,created,ambiguous:mentions.length>1,stamp:m.editedTimestamp||Date.parse(m.edited_timestamp)||m.createdTimestamp||Date.parse(m.timestamp)||0,
    actor,ref:m.reference?.messageId||m.message_reference?.message_id||null,url:'https://discord.com/channels/'+guild+'/'+channel+'/'+m.id,players:[],actions:[],actionLabels:{},actionEmojis:{},disabledNumbers:[],disabledChoices:[]};
  const seen=new Set();
  let hasTurnControls=false;
  const labels=[];
  function walk(items) {
    for(const c of items||[]){
      if(c.components)walk(c.components);
      if(c.type===3 && Array.isArray(c.options)){
        walk(c.options.map(o=>({type:2,label:o.label,emoji:o.emoji,disabled:c.disabled})));continue;
      }
      if(c.type!==2 || c.style===5)continue;
      labels.push(normalize(c.label));
      const label=normalize(c.label),emoji=digits(normalize(c.emoji?.name));
      if(/طرد\s+عشوائي/.test(label)){hasTurnControls=true;if(c.disabled)base.disabledChoices.push({value:'random',label:'طرد عشوائي',disabled:true});if(!c.disabled&&!base.actions.includes('random'))base.actions.push('random');continue;}
      if(/[اإ]نسحاب/.test(label)){hasTurnControls=true;if(c.disabled)base.disabledChoices.push({value:'withdraw',label:'انسحاب',disabled:true});if(!c.disabled&&!base.actions.includes('withdraw'))base.actions.push('withdraw');continue;}
      const match=digits(label).match(/^(\d{1,4})(?:\s*[·|:.：\-–—]\s*|\s+)(.+)$/u);
      const emojiNumber=emoji.match(/^(?:(?:number|num|digit|seat)[_-]?)?(\d{1,4})$/i)?.[1];
      const number=emojiNumber||match?.[1];
      const name=emojiNumber?label:match?.[2];
      if(!number||!name){
        // Keep real buttons even when Arena's number emoji or name format changes.
        if(c.custom_id&&!c.disabled&&label&&!/الحظ.*(?:الفوز|فوزات)/.test(label)){
          const extra=/^(?:[\p{S}\s]*)(?:(?:ال)?كشف|(?:ال)?قنبل[ةيه]+(?:\s+(?:ال)?يدوي[ةه])?)/u.test(label);
          const key=(extra?'e':'b')+createHash('sha256').update(c.custom_id).digest('hex').slice(0,24);
          base.actions.push(key);base.actionLabels[key]=label;if(c.emoji)base.actionEmojis[key]=c.emoji;hasTurnControls=true;
        }
        continue;
      }
      hasTurnControls=true;if(c.disabled){base.disabledNumbers.push(number);base.disabledChoices.push({value:'p'+number,label:number+' '+name,disabled:true});continue;}
      if(seen.has(number))throw Error('في الرسالة رقم مكرر؛ شارك تحديثًا أوضح من أرينا.');
      seen.add(number);base.players.push({number,name:name.slice(0,90)});
    }
  }
  walk(m.components);
  if(/الجول[ةه] القادم[ةه].{0,22}(?:[اأ]ل[أا]خير[ةه]|[أا]خير[ةه])/.test(text))return {...base,kind:'final'};
  // Winner artwork is an image; use its accompanying stats button, not OCR.
  const stats=digits(labels.join(' '));
  const hasImage=(m.attachments||[]).some(a=>/^image\//.test(a.contentType||a.content_type||'')||/\.(png|jpe?g|webp|gif)(?:[?]|$)/i.test(a.url||''))||
    (m.embeds||[]).some(e=>e.image?.url);
  if(!hasTurnControls&&actor&&hasImage&&/الحظ\s*[:：]?\s*\d+/.test(stats)&&/(?:الفوز(?:ات)?|فوزات|الانتصارات)\s*[:：]?\s*\d+/.test(stats))
    return {...base,kind:'winner'};
  if(hasTurnControls)return {...base,kind:base.players.length||base.actions.some(x=>/^[be]/.test(x))||!base.actions.length?'turn':'missing'};
  if(!/الجول[ةه] القادم[ةه]/.test(text) && actor && /(?:فوز مستحق|الفائز(?:\s+هو|\s+باللعب[ةه])|فاز\s+(?:باللعب[ةه]|<@))/.test(text))return {...base,kind:'winner'};
  throw Error('ما وجدت خيارات روليت متاحة أو إعلانًا نصيًا واضحًا. لبطاقة فوز مصوّرة استخدم إنهاء من /حالة.');
}
const names={random:'طرد عشوائي',withdraw:'انسحاب'};
function choices(turn,includeDisabled=false){
  const result=[
    ...turn.players.map(p=>({value:'p'+p.number,label:p.number+' '+p.name})),
    ...turn.actions.map(value=>({value,label:turn.actionLabels?.[value]||names[value],...(turn.actionEmojis?.[value]?{emoji:turn.actionEmojis[value]}:{})}))
  ];
  if(!includeDisabled)return result;
  const disabled=(turn.disabledChoices||[]).filter(x=>!result.some(y=>y.value===x.value));
  return [...result.filter(x=>/^p\d+$/.test(x.value)),...disabled.filter(x=>/^p\d+$/.test(x.value))].sort((a,b)=>Number(a.value.slice(1))-Number(b.value.slice(1))).concat(result.filter(x=>!/^p\d+$/.test(x.value)),disabled.filter(x=>!/^p\d+$/.test(x.value)));
}
function importTurn(s,t,append=false){
  if(s.closedThrough && BigInt(t.id)<=BigInt(s.closedThrough))throw Error('هذه الرسالة تخص دورًا منتهيًا.');
  const last=s.turn;
  const oldParts=s.parts?.length?s.parts:(last?[last]:[]);
  const previous=oldParts.find(p=>p.id===t.id);
  if(previous && t.stamp<previous.stamp)throw Error('هذه الرسالة أقدم من آخر مشاركة.');
  const isPage=p=>p?.kind==='turn'||p?.kind==='missing';
  const related=oldParts.some(p=>p.ref===t.id||t.ref===p.id||(p.ref && p.ref===t.ref));
  const actorsMatch=oldParts.every(p=>!p.actor||!t.actor||p.actor===t.actor);
  const age=Math.abs((oldParts[0]?.stamp||0)-t.stamp);
  const near=!!oldParts[0]?.stamp && !!t.stamp && age<=60000;
  if(append && !(isPage(last)&&isPage(t)&&actorsMatch&&(related||previous||near)))
    throw Error('تعذر ضم الصفحة لهذا الدور. شارك رسالة الدور الأساسية أولًا.');
  const combine=isPage(last)&&isPage(t)&&actorsMatch&&(append||related||previous);
  const recovering=last?.kind==='missing' && t.players.length && near && actorsMatch;
  if(s.last && BigInt(t.id)<BigInt(s.last.id) && !combine && !recovering)
    throw Error('هذه الرسالة أقدم من آخر مشاركة.');
  const parts=combine?oldParts.filter(p=>p.id!==t.id).concat(t):[t];
  parts.sort((a,b)=>BigInt(a.id)<BigInt(b.id)?-1:1);
  if(parts.length>30)throw Error('تجاوزت صفحات الدور الحد المدعوم.');
  // A removed number may still be present on an older shared page. Only a
  // newer live Arena option may bring it back, always with Arena's own number.
  const removed=combine?{...s.removed}:{};
  const live=new Set(t.players.map(p=>p.number));
  for(const number of [...(t.disabledNumbers||[]),...(combine&&previous?previous.players.filter(p=>!live.has(p.number)).map(p=>p.number):[])])
    removed[number]=Math.max(removed[number]??0,t.stamp);
  const players=new Map(),actions=new Set(),links={},actionLabels={},actionEmojis={};
  for(const p of parts){
    for(const player of p.players){
      if(removed[player.number]!=null && p.stamp<=removed[player.number] && p.id!==t.id)continue;
      const old=players.get(player.number);
      if(old && old.name!==player.name)throw Error('تعارض رقم بين صفحتين. تحقق من أن الرسالتين لنفس الدور.');
      players.set(player.number,player);links['p'+player.number]=p.url;
    }
    for(const key of p.actions){actions.add(key);links[key]=p.url;if(p.actionLabels?.[key])actionLabels[key]=p.actionLabels[key];if(p.actionEmojis?.[key])actionEmojis[key]=p.actionEmojis[key];}
  }
  const combined={...parts[0],actor:parts.find(p=>p.actor)?.actor||null,
    players:[...players.values()].sort((a,b)=>Number(a.number)-Number(b.number)),actions:[...actions],actionLabels,actionEmojis,disabledChoices:parts.flatMap(p=>p.disabledChoices||[])};
  if(players.size)combined.kind='turn';
  if(JSON.stringify(s.parts)===JSON.stringify(parts))return;
  if(!s.last || BigInt(t.id)>=BigInt(s.last.id))s.last={id:t.id,stamp:t.stamp};
  s.removed=removed;s.parts=parts;s.turn=combined;s.links=links;s.pick=null;s.pickUrl=null;s.rev++;
  if(t.kind==='winner'){s.turn=null;s.parts=[];s.closedThrough=s.last.id;}
}
function change(s,rev,value){
  if(s.rev!==Number(rev)||s.turn?.kind!=='turn')throw Error('تغيّر الدور. استخدم الأزرار الحالية.');
  const item=choices(s.turn).find(o=>o.value===value);
  if(!item)throw Error('هذا الخيار غير متاح الآن.');
  s.pick=item.label;s.pickUrl=s.links?.[value]||s.turn.url;s.rev++;
}
module.exports={ARENA,ROLE,parse,choices,importTurn,change};
