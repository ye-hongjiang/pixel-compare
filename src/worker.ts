// The worker owns every wasm allocation. Never retain a heap view across calls
// that may grow linear memory, and never transfer the module's own memory.
import {outputKey,Mode,RequestState,PixelGrid,gridPixels,radius} from './protocol'
type Source = {id:number, ptr:number, w:number, h:number, bits:number, channels:number, format:string, key:string}
type Input = {data:ArrayBuffer, side:number, name:string, stamp:number}
type Frame = {ptr:number, rows:number, key:string, elapsed:number}
type PendingLoad = {
    ticket:number, prepared:Source[], next:(Source|null)[],
    w:number, h:number, bytes:number, mem:number
}
interface ModuleAPI {
    HEAPU8:Uint8Array; HEAPU32:Uint32Array;
    _malloc(n:number):number; _free(p:number):void;
    _decode(p:number,n:number,meta:number):number; _last_error():number; UTF8ToString(p:number):string;
    _encode(p:number,w:number,h:number,o:number,n:number):number
    _job_bytes(pixels:number,frames:number):number
    _init_job(job:number,pixels:number):number
    _set_source(job:number,side:number,pixels:number,w:number,h:number,flip:number):void
    _count_through(job:number,tolerance:number):number
    _missing_count(job:number):number
    _channel_count(job:number,channel:number):number
    _channel_max(job:number,channel:number):number
    _analyze(job:number,start:number,end:number):void; _finish(job:number):void
    _render(job:number,p:number,start:number,end:number,mode:number,param:number,gray:number):void
    _sample(p:number,w:number,h:number,flip:number,x:number,y:number,radius:number,out:number,ok:number):void
    _orient(p:number,w:number,h:number,flip:number,out:number):void
}
declare const bootCore:()=>Promise<ModuleAPI>
let wasm:ModuleAPI
const scope=self as unknown as {postMessage:(data:unknown,b?:Transferable[])=>void}
const limit=1024**3
const modes:Mode[]=['Tol','Range','Blend']
const memoryError='Not enough memory. Close another comparison and try again.'
const sessions=new Map<number,Comparison>()
let serial=0, active=0, metadata=0, samplePixels=0, validity=0
const metadataWords=5
const buffers:ArrayBuffer[]=[]
function allocate(n:number){
    const p=wasm._malloc(n)
    if(!p)throw Error(memoryError)
    return p
}
function pixels(ptr:number,n:number){
    const index=buffers.findIndex(x=>x.byteLength===n)
    const data=index<0?new ArrayBuffer(n):buffers.splice(index,1)[0]
    new Uint8Array(data).set(wasm.HEAPU8.subarray(ptr,ptr+n))
    return data
}
function sourceBytes(im:Source|null){return im?im.w*im.h*4:0}
function decode(input:Input):Source{
    const bytes=new Uint8Array(input.data)
    const start=allocate(bytes.length)
    try{
        wasm.HEAPU8.set(bytes,start)
        const ptr=wasm._decode(start,bytes.length,metadata)
        if(!ptr)throw Error(wasm.UTF8ToString(wasm._last_error()))
        const [w,h,bits,channels,format]=wasm.HEAPU32.subarray(metadata/4,metadata/4+metadataWords)
        // Content fingerprint for local history deduplication, including same-name files.
        let a=2166136261,b=5381
        for(let i=0;i<bytes.length;i++){
            a=Math.imul(a^bytes[i],16777619)
            b=Math.imul(b,33)^bytes[i]
        }
        return {id:++serial,ptr,w,h,bits,channels,format:['','PNG','JPEG','BMP'][format],
            key:JSON.stringify([input.name,bytes.length,a>>>0,b>>>0])}
    }finally{wasm._free(start)}
}
type ImageDesc=[ptr:number,w:number,h:number,flip:number]

class Comparison {
    pending?:PendingLoad
    sources:(Source|null)[]=[null,null]
    views:Source[]=[]
    job=0; w=0; h=0; bytes=0; signature=''; measured=0; done=false; elapsed=0
    frames=new Map<Mode,Frame>()
    state?:RequestState
    constructor(readonly uid:number){}
    releaseResults(){
        if(this.job)wasm._free(this.job)
        this.job=0;this.frames.clear();this.views=[];this.signature='';this.state=undefined
    }
    destroy(){
        if(this.pending)this.settle(this.pending.ticket,false)
        this.releaseResults()
        for(const im of this.sources)if(im)wasm._free(im.ptr)
        sessions.delete(this.uid)
    }
    prepare(ticket:number,inputs:Input[],ids:number[]){
        if(this.pending)throw Error('A previous image load is still pending.')
        const next=ids.map(id=>this.sources.find(im=>im?.id===id)??null)
        const prepared:Source[]=[]
        let mem=0
        try{
            for(const input of inputs){
                const im=decode(input)
                prepared.push(im);next[input.side]=im
            }
            const w=Math.max(...next.map(x=>x?.w||0)),h=Math.max(...next.map(x=>x?.h||0))
            const n=next.every(Boolean)?w*h:0
            const jobBytes=n?wasm._job_bytes(n,modes.length):0
            const bytes=next.reduce((sum,v)=>sum+sourceBytes(v),0)+jobBytes
            let used=bytes
            for(const other of sessions.values())if(other!==this)
                used+=Math.max(other.bytes,other.pending?.bytes??0)
            if(used>limit)throw Error(memoryError)
            if(n)mem=allocate(jobBytes)
            const images=prepared.map(({ptr,...meta})=>meta)
            this.pending={ticket,prepared,next,w,h,bytes,mem}
            return images
        }catch(e){
            if(mem)wasm._free(mem)
            for(const im of prepared)wasm._free(im.ptr)
            throw e
        }
    }
    // The old images stay usable until the tab accepts this particular decode.
    settle(ticket:number,commit:boolean){
        if(!this.pending||this.pending.ticket!==ticket)return
        const {prepared,next,w,h,bytes,mem}=this.pending
        this.pending=undefined
        if(!commit){
            if(mem)wasm._free(mem)
            for(const im of prepared)wasm._free(im.ptr)
            return
        }
        this.releaseResults()
        for(const im of this.sources)if(im&&!next.includes(im))wasm._free(im.ptr)
        this.sources=next;this.w=w;this.h=h;this.bytes=bytes;this.job=mem
        if(mem){
            const n=w*h,first=wasm._init_job(mem,n)
            modes.forEach((m,i)=>this.frames.set(m,{ptr:first+i*n*4,rows:0,key:'',elapsed:0}))
        }
    }
    request(s:RequestState){
        const ordered=s.ids.map(id=>this.sources.find(im=>im?.id===id))
        if(s.ids.some((id,i)=>id&&!ordered[i]))return
        this.state=s
        if(s.originals)ordered.forEach((im,side)=>{
            if(!im)return
            const data=pixels(im.ptr,sourceBytes(im))
            scope.postMessage({kind:'original',uid:this.uid,id:im.id,side,data},[data])
        })
        if(!this.job)return
        const signature=s.ids.join(',')+'/'+s.flips.join(',')
        if(this.signature!==signature){
            this.signature=signature;this.measured=0;this.done=false;this.elapsed=0
            this.views=ordered as Source[]
            this.views.forEach((im,i)=>wasm._set_source(this.job,i,im.ptr,im.w,im.h,s.flips[i]))
        }
        for(const [mode,frame] of this.frames){
            const key=outputKey(s,mode)
            if(frame.key!==key){frame.rows=0;frame.elapsed=0;frame.key=key}
        }
        if(this.done&&s.have[s.mode])scope.postMessage({kind:'stats',uid:this.uid,epoch:s.epoch,stats:this.stats()})
    }
    stats(){
        const job=this.job,missing=wasm._missing_count(job)
        const within=wasm._count_through(job,this.state!.tol)
        const total=wasm._count_through(job,255)+missing
        return {total,minor:within-wasm._count_through(job,0),big:total-within,missing,
            cnt:[0,1,2,3].map(c=>wasm._channel_count(job,c)),
            max:[0,1,2,3].map(c=>wasm._channel_max(job,c)),
            ms:this.elapsed+this.frames.get(this.state!.mode)!.elapsed}
    }
    // One bounded step, followed by a chance to accept updated parameters.
    step(){
        const s=this.state
        if(!s||!this.job)return false
        const start=performance.now()
        const rows=Math.min(this.h,Math.max(8,Math.floor(192*1024/this.w)))
        if(!this.done){
            const end=Math.min(this.measured+rows,this.h)
            wasm._analyze(this.job,this.measured,end)
            this.measured=end
            if(end===this.h){wasm._finish(this.job);this.done=true}
            this.elapsed+=performance.now()-start
            return true
        }
        for(const mode of [s.mode,...modes]){
            const frame=this.frames.get(mode)!
            if(frame.rows<this.h){
                const end=Math.min(frame.rows+rows,this.h)
                wasm._render(this.job,frame.ptr,frame.rows,end,modes.indexOf(mode),
                    mode==='Blend'?s.blend:s.tol,+s.gray)
                frame.rows=end
                frame.elapsed+=performance.now()-start
                return true
            }
            if(active===this.uid && s.have[mode]!==frame.key){
                const data=pixels(frame.ptr,this.w*this.h*4)
                scope.postMessage({kind:'frame',uid:this.uid,epoch:s.epoch,mode,key:frame.key,
                    w:this.w,h:this.h,data,stats:this.stats()},[data])
                s.have[mode]=frame.key
                return true
            }
        }
        return false
    }
    image(side:number):ImageDesc{
        const s=this.state!
        if(side!==2){
            const im=this.sources.find(v=>v?.id===s.ids[side])!
            return [im.ptr,im.w,im.h,s.flips[side]]
        }
        const frame=this.frames.get(s.mode)
        if(!frame||frame.rows!==this.h)throw Error('Still comparing. Please try again.')
        return [frame.ptr,this.w,this.h,0]
    }
    inspect(x:number,y:number):PixelGrid[]{
        return [0,1,2].map(side=>{
            wasm._sample(...this.image(side),x,y,radius,samplePixels,validity)
            return {rgba:wasm.HEAPU8.slice(samplePixels,samplePixels+gridPixels*4),
                    valid:wasm.HEAPU8.slice(validity,validity+gridPixels)}
        })
    }
    png(side:number){
        const desc=this.image(side)
        const [ptr,w,h,flip]=desc
        const n=w*h*4,cap=(n+Math.ceil(n/8)+65536+3)&~3
        const out=allocate(cap+(flip?n:0))
        try{
            if(flip)wasm._orient(...desc,out+cap)
            const bytes=wasm._encode(flip?out+cap:ptr,w,h,out,cap)
            if(!bytes)throw Error('Unable to encode PNG.')
            return wasm.HEAPU8.slice(out,out+bytes).buffer
        }finally{wasm._free(out)}
    }
}

const ticker=new MessageChannel()
let pending=false
function schedule(){
    if(!pending){pending=true;ticker.port2.postMessage(0)}
}
ticker.port1.onmessage=()=>{
    pending=false
    const until=performance.now()+5
    try{
        do{
            let more=sessions.get(active)?.step()
            if(!more)for(const [id,s] of sessions)if(id!==active&&s.step()){more=true;break}
            if(!more)return
        }while(performance.now()<until)
        schedule()
    }catch(error){scope.postMessage({kind:'failure',error:String(error)})}
}
const ready=bootCore().then(core=>{
    wasm=core
    metadata=allocate(metadataWords*4)
    samplePixels=allocate(gridPixels*4)
    validity=allocate(gridPixels)
    scope.postMessage({kind:'ready'})
    return ({data:m}:MessageEvent)=>{
        try{
            let t=sessions.get(m.uid)
            if(m.kind==='idle')active=0
            else if(m.kind==='recycle'){
                if(buffers.length<2)buffers.push(m.data)
            }else if(m.kind==='load'){
                if(!t){t=new Comparison(m.uid);sessions.set(m.uid,t)}
                const images=t.prepare(m.rpc,m.inputs,m.ids)
                scope.postMessage({rpc:m.rpc,images})
            }else if(m.kind==='settle')t?.settle(m.ticket,m.commit)
            else if(m.kind==='close')t?.destroy()
            else if(m.kind==='request'){
                if(m.current)active=m.uid
                t?.request(m)
                schedule()
            }else if(m.kind==='sample'){
                if(t?.state?.epoch===m.epoch)scope.postMessage({kind:'sample',uid:m.uid,
                    epoch:m.epoch,token:m.token,data:t.inspect(m.x,m.y)})
            }else if(m.kind==='encode'){
                const data=t!.png(m.side)
                scope.postMessage({rpc:m.rpc,data},[data])
            }
        }catch(error){scope.postMessage({rpc:m.rpc,kind:'failure',error:(error as Error).message})}
    }
}).catch(error=>scope.postMessage({kind:'failure',error:String(error)}))

// Listen immediately. Messages arriving during WASM startup resume in FIFO order.
self.onmessage=async event=>{
    const handle=await ready
    if(handle)handle(event)
}
