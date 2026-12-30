export const browserOnly = true;
let worker;
const requests = new Map();
let sequence = 0;
function start() {
  const thread = new Worker("./folio-worker.js");
  thread.onerror = () => {
    thread.terminate();
    worker = null;
    for (const {fail} of requests.values()) fail("The document engine could not start. Please reload.");
    requests.clear();
  };
  thread.onmessage = ({data}) => {
    const active = requests.get(data.id);
    if (!active) return;
    if(data.error) active.fail(data.error);
    else if(data.status) active.start(data);
    else if(data.chunk) active.write(data.chunk);
    else active.end();
    if(data.error || data.done) requests.delete(data.id);
  };
  return thread;
}

export function request(path, init) {
  return new Promise((resolve,reject)=>{
    worker ||= start();
    const id=++sequence;
    let controller;
    requests.set(id,{
      start({status,headers}){
        const stream=new ReadableStream({start(c){controller=c},cancel(){requests.delete(id)}});
        resolve(new Response(stream,{status,headers}));
      },
      write(chunk){controller.enqueue(chunk)},
      end(){controller.close()},
      fail(message){
        const error=new Error(message);
        if(controller)controller.error(error);
        else reject(error);
      },
    });
    worker.postMessage({id,path,init});
  });
}
