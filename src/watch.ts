// Optional browser capabilities. A normal file input never grants ongoing disk access.
import {desktop,DiskImage} from './desktop'
export type ReadHandle={kind:'file',path?:string,listen?:(notify:()=>void)=>()=>void,getFile():Promise<DiskImage>}
type DropItem=DataTransferItem & {getAsFileSystemHandle?():Promise<ReadHandle|null>}
type Observer={observe(handle:ReadHandle):Promise<void>,disconnect():void}
type Notification={type:string}
const platform=window as Window & {
    showOpenFilePicker?(options:object):Promise<ReadHandle[]>
    FileSystemObserver?:new(callback:(records:Notification[])=>void)=>Observer
}
export const canPick=!desktop&&window.isSecureContext&&typeof platform.showOpenFilePicker==='function'
export const canWatch=!!desktop||canPick||(window.isSecureContext&&typeof DataTransferItem!=='undefined'&&
    typeof (DataTransferItem.prototype as DropItem).getAsFileSystemHandle==='function')

export function pickImages(){
    return platform.showOpenFilePicker!({multiple:true,types:[{
        description:'Pictures',accept:{'image/png':['.png'],'image/jpeg':['.jpg','.jpeg'],'image/bmp':['.bmp']}
    }]})
}

// All calls must start synchronously during the drop event.
export function droppedHandles(transfer:DataTransfer){
    return Promise.all(Array.from(transfer.items).filter(item=>item.kind==='file').map(async(item:DropItem)=>{
        try{
            const handle=await item.getAsFileSystemHandle?.()
            if(handle?.kind==='file')return handle
        }catch{/* Keep the ordinary dropped file when handles are unavailable. */}
        return null
    }))
}

type Source={handle:ReadHandle,stamp:number,size:number}
const version=(file:DiskImage)=>file.lastModified+'/'+file.size
const settleMs=200

// Each side has its own retry state: an unavailable image must not block the other side.
export function watchFile(source:Source,apply:(file:DiskImage,active:()=>boolean)=>Promise<void>,
                          warn:(message:string)=>void){
    const handle=source.handle
    let loaded=source.stamp+'/'+source.size
    let stopped=false,running=false,dirty=false,observing=false,revision=0,failures=0
    let timer:number,observer:Observer|undefined
    let unsubscribe:(()=>void)|undefined
    function schedule(delay:number){
        if(stopped||running)return
        clearTimeout(timer)
        timer=window.setTimeout(check,delay)
    }
    function detach(){
        observing=false
        observer?.disconnect()
        observer=undefined
    }
    async function check(){
        if(stopped||running)return
        running=true
        const start=revision
        const active=()=>!stopped&&start===revision
        let next=-1
        try{
            const file=await handle.getFile()
            if(!active())return
            if(!dirty&&version(file)===loaded){failures=0;return}
            await new Promise(resolve=>setTimeout(resolve,settleMs))
            if(!active())return
            const stable=await handle.getFile()
            if(!active())return
            if(version(stable)!==version(file)){next=settleMs;return}
            if(!stable.size)throw Error('The file is empty.')
            await apply(stable,active)
            if(!active())return
            loaded=version(stable)
            failures=0
            dirty=false
        }catch(error){
            if(!active())return
            failures++
            if(error instanceof DOMException&&error.name==='NotAllowedError'){
                warn('Read permission lost. Select the file again.')
                stop()
                return
            }
            // Atomic saves may briefly remove the original file and end observation.
            if(error instanceof DOMException&&error.name==='NotFoundError')detach()
            if(failures===4)warn('Cannot read the updated image. Keeping the previous image. Retrying…')
            next=Math.min(5000,250*2**Math.min(5,failures-1))
        }finally{
            running=false
            if(start!==revision)schedule(settleMs)
            else if(next>=0)schedule(next)
            else if(!observing)schedule(800)
        }
    }
    function stop(){
        stopped=true
        clearTimeout(timer)
        detach()
        unsubscribe?.()
    }
    async function start(){
        // Some browsers take seconds to register a native observer.
        // Check metadata until it is ready, then rely on change notifications.
        schedule(0)
        if(handle.listen){
            // Keep a metadata fallback for network shares and directory replacement.
            unsubscribe=handle.listen(()=>{dirty=true;revision++;schedule(settleMs)})
            return
        }
        if(platform.FileSystemObserver){
            try{
                const pending=new platform.FileSystemObserver(records=>{
                    if(stopped)return
                    if(records.some(r=>['disappeared','errored','moved'].includes(r.type)))detach()
                    dirty=true
                    revision++
                    schedule(settleMs)
                })
                observer=pending
                await pending.observe(handle)
                if(stopped||observer!==pending){pending.disconnect();return}
                observing=true
            }catch{detach()}
        }
        if(observing)schedule(0)
    }
    void start()
    return stop
}
