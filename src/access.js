'use strict';
const {ROLE}=require('./turn');
const LINK_ROLE='1548149425866547230';
function access(member){
 const roles=member?.roles;
 const has=id=>Array.isArray(roles)?roles.includes(id):!!roles?.cache?.has(id);
 const admin=has(ROLE);
 return {member:!!member,admin,canLink:admin||has(LINK_ROLE)};
}
function allowedControl(auth,action){return action==='login'?auth.canLink:auth.admin;}
module.exports={access,allowedControl,LINK_ROLE};
