'use strict';
const {MongoClient}=require('mongodb');
class MongoStore {
  constructor({uri,dbName='arena_control',key,client}={}){
    if(!uri&&!client)throw Error('اضبط MONGODB_URI في متغيرات البيئة.');
    this.client=client||new MongoClient(uri,{serverSelectionTimeoutMS:10000,connectTimeoutMS:10000,socketTimeoutMS:15000,maxPoolSize:5});
    this.dbName=dbName;this.key=key;this.tail=Promise.resolve();this.collection=null;
  }
  async connect(){
    await this.client.connect();
    this.collection=this.client.db(this.dbName).collection('bot_state');
    return this.collection.findOne({_id:this.key});
  }
  save(state,tokens){
    // One atomic document keeps linked IDs, credentials and settings consistent.
    // Snapshot now, not when I/O runs, and serialize writes to preserve their order.
    const document={_id:this.key,schemaVersion:1,state:structuredClone(state),
      accounts:[...tokens].map(([id,token])=>({id,token})),updatedAt:new Date()};
    const job=this.tail.catch(()=>{}).then(async()=>{
      if(!this.collection)throw Error('قاعدة البيانات غير متصلة.');
      const result=await this.collection.replaceOne({_id:this.key},document,{upsert:true,writeConcern:{w:'majority'}});
      if(!result.acknowledged)throw Error('لم تؤكد قاعدة البيانات الحفظ.');
    });
    this.tail=job;
    job.catch(()=>{}); // Callers may await; background writes must not be unhandled.
    return job;
  }
  async flush(){await this.tail;}
  async close(){try{await this.flush();}finally{await this.client.close();}}
}
module.exports={MongoStore};
