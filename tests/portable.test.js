import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import initSqlJs from "sql.js";
import {adapter} from "../portable/database.js";
import {api} from "../server/api.js";
import {examples} from "../app/client.js";
import {extract} from "../public/extract.js";

test("the portable SQLite snapshot preserves scoped chats and deletes cited records",async (t)=>{
  const SQL=await initSqlJs();
  let db=new SQL.Database();
  t.after(()=>db.close());
  for(const name of ["schema","002"]) db.exec(readFileSync(new URL("../server/"+name+".sql",import.meta.url),"utf8"));
  const call=async(path,input,method=input?"POST":"GET")=>{
    const res=await api(new Request("https://example.invalid/api/"+path,{
      method,
      headers:{"X-Folio":"1","Content-Type":"application/json"},
      body:JSON.stringify(input)
    }),{DB:adapter(db)},"browser");
    assert.ok(res.ok,String(res.status));
    const body=await res.json();
    if(method!=="GET"){
      const bytes=db.export();
      db.close();
      db=new SQL.Database(bytes);
    }
    return body;
  };
  const scope=[];
  for(const file of examples()){
    const {document}=await call("documents",await extract(file));
    scope.push(document.id);
  }
  const {chat}=await call("chat",{scope,question:"Compare termination clauses in both contracts"});
  const saved=(await call("chats/"+chat)).turns[0];
  assert.match(saved.answer,/30 days/);
  assert.match(saved.answer,/60 days/);
  const single=await call("chat",{scope:[scope[0]],chat,question:"What is the notice period?"});
  assert.equal(single.sources.length,1);
  assert.equal(single.sources[0].doc,scope[0]);
  await call("documents/"+scope[1],undefined,"DELETE");
  const state=await call("workspace");
  assert.equal(state.documents.length,1);
  assert.equal(state.chats.length,0);
});
