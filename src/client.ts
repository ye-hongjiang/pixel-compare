export function createClient(onMessage:(message:any)=>void,failure:(reason:string)=>void){
    const url=URL.createObjectURL(new Blob([document.getElementById('worker')!.textContent!],{type:'text/javascript'}))
    const worker=new Worker(url)
    const calls=new Map<number,{resolve:(result:any)=>void,reject:(error:Error)=>void}>()
    let serial=0, fatal=''
    function fail(message:string){
        fatal=message
        for(const call of calls.values())call.reject(Error(message))
        calls.clear()
        failure(message)
    }
    worker.onerror=e=>fail(e.message||'The image engine stopped. Reload the page to try again.')
    worker.onmessage=({data:m})=>{
        if(m.kind==='ready'){URL.revokeObjectURL(url);return}
        if(m.rpc){
            const call=calls.get(m.rpc)
            calls.delete(m.rpc)
            if(m.error)call?.reject(Error(m.error))
            else call?.resolve(m)
        }else if(m.kind==='failure')fail(m.error)
        else if(m.data instanceof ArrayBuffer){
            try{onMessage(m)}
            finally{worker.postMessage({kind:'recycle',data:m.data},[m.data])}
        }else onMessage(m)
    }
    function call(message:object,transfer:ArrayBuffer[]=[]){
        if(fatal)return Promise.reject(Error(fatal))
        const rpc=++serial
        return new Promise<any>((resolve,reject)=>{
            calls.set(rpc,{resolve,reject})
            worker.postMessage({...message,rpc},transfer)
        })
    }
    async function load(uid:number,ids:number[],inputs:{data:ArrayBuffer}[],valid:()=>boolean){
        if(!valid())return null
        const {rpc,images}=await call({kind:'load',uid,inputs,ids},inputs.map(f=>f.data))
        const commit=valid()
        // FIFO puts the decision before the next request, sample, or export.
        worker.postMessage({kind:'settle',uid,ticket:rpc,commit})
        return commit?images:null
    }
    return {call,load,send:(message:object)=>worker.postMessage(message)}
}
