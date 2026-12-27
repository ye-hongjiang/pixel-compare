// Only the embedded desktop document supplies this bridge.
export type DiskImage=Pick<File,'name'|'size'|'lastModified'|'arrayBuffer'>
interface Desktop {
    windowControls:{
        minimize():void
        toggleMaximize():void
        close():void
        onMaximized(notify:(maximized:boolean)=>void):void
    }|null
    pick():Promise<string[]>
    pasteImage?:(()=>Promise<File|null>)|null
    onDrop(fn:(paths:string[],x:number,y:number)=>void):void
    setIcon(png:string):void
    exportPng(blob:Blob):Promise<void>
    copyPng:((blob:Blob)=>Promise<void>)|null
    copyText:((text:string)=>Promise<void>)|null
    stat(path:string):Promise<Omit<DiskImage,'arrayBuffer'>>
    read(path:string,stamp:number,size:number):Promise<Uint8Array>
    watch(path:string,notify:()=>void):()=>void
    history():string|null
    save(data:string):Promise<void>
}
export const desktop=(window as Window & {pixelDesktop?:Desktop}).pixelDesktop

export function diskHandle(path:string){
    return {
        kind:'file' as const,path,
        listen:(notify:()=>void)=>desktop!.watch(path,notify),
        async getFile():Promise<DiskImage>{
            const stat=await desktop!.stat(path)
            return {...stat,async arrayBuffer(){
                const bytes=await desktop!.read(path,stat.lastModified,stat.size)
                return bytes.buffer as ArrayBuffer
            }}
        }
    }
}
