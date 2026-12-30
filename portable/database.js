// Each interaction opens a snapshot under a Web Lock. Only successful writes
// replace it. Never share a live SQLite instance between tabs.
export function adapter(database) {
  function prepare(sql, args=[]) {
    function read(){
      const statement=database.prepare(sql);
      try {
        statement.bind(args);
        const rows=[];
        while(statement.step()) rows.push(statement.getAsObject());
        return rows;
      } finally { statement.free() }
    }
    return {
      bind: (...values)=>prepare(sql,values),
      first: ()=>read()[0] ?? null,
      all: ()=>({results:read()}),
      run: ()=>{database.run(sql,args)},
    };
  }
  return {
    prepare,
    batch(statements){
      database.run("BEGIN");
      try{
        statements.forEach(s=>s.run());
        database.run("COMMIT");
      }catch(e){
        database.run("ROLLBACK");
        throw e;
      }
    },
  };
}
