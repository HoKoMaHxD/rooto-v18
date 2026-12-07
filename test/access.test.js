'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {access,allowedControl,LINK_ROLE}=require('../src/access');
const {ROLE}=require('../src/turn');
test('link role can only use login, control role retains all controls',()=>{
 const linker=access({roles:[LINK_ROLE]});assert.equal(allowedControl(linker,'login'),true);
 for(const action of ['on','off','join','auto','delay','refresh'])assert.equal(allowedControl(linker,action),false);
 const admin=access({roles:{cache:new Map([[ROLE,{}]])}});assert.equal(admin.canLink,true);assert.equal(admin.admin,true);
 assert.equal(allowedControl(access({roles:[]}),'login'),false);
 assert.equal(access(null).canLink,false);
});
