import initSqlJs from "sql.js";
import {createStore,get,set} from "idb-keyval";
import schema from "../server/schema.sql";
import migration from "../server/002.sql";
import {api} from "../server/api.js";
import {adapter} from "./database.js";

const key="folio-"+new URL(".", self.location.href).pathname;
const store=createStore(key,"workspace");
let sql;
async function run({id,path,init}){
  const emit=data=>self.postMessage({id,...data});
  sql ||= initSqlJs({locateFile:()=>new URL("./vendor/sql-wasm-browser.wasm",self.location.href).href});
  const SQL=await sql;
  const snapshot=await get("sqlite",store);
  const db=new SQL.Database(snapshot);
  try{
    if(!snapshot)db.exec(schema+"\n"+migration);
    // This Request is only used to call the shared handler in the worker.
    // No file content, prompts, or embeddings go to the hosting service.
    const response=await api(new Request(new URL(path,self.location.origin),init),{DB:adapter(db)},"browser");
    emit({status:response.status,headers:Object.fromEntries(response.headers)});
    const reader=response.body.getReader();
    while(true){
      const {value,done}=await reader.read();
      if(done)break;
      emit({chunk:value});
    }
    if (init.method!=="GET" && response.ok)await set("sqlite",db.export(),store);
    emit({done:true});
  }finally{db.close()}
}
self.onmessage=({data})=>{
  if(!self.navigator.locks){
    self.postMessage({id:data.id,error:"Please use a modern browser with HTTPS and site storage enabled."});
    return;
  }
  self.navigator.locks.request(key,()=>run(data)).catch(error=>{
    console.error("Browser storage error",error.name);
    self.postMessage({id:data.id,error:error.name==="QuotaExceededError"?"Browser storage is full. Free up space and retry.":"Could not open the local workspace. Allow site storage and reload."});
  });
};
