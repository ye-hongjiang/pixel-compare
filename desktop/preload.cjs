'use strict'
const {contextBridge,ipcRenderer,webUtils}=require('electron')
let counter=0
const notifications=new Map()
ipcRenderer.on('image-updated',(_event,id)=>notifications.get(id)?.())
let drop,maximized
ipcRenderer.on('maximized',(_event,value)=>maximized?.(value))
window.addEventListener('dragover',event=>event.preventDefault(),true)
window.addEventListener('drop',async event=>{
  event.preventDefault()
  // Internal tab drags carry text/tab and must reach the tab strip.
  if(!event.dataTransfer?.files.length)return
  event.stopImmediatePropagation()
  if(!event.isTrusted||!drop)return
  const paths=Array.from(event.dataTransfer.files,file=>webUtils.getPathForFile(file))
  if(!paths.length||paths.some(file=>!file))return
  if(paths.length<=2)await ipcRenderer.invoke('drop',paths)
  drop(paths,event.clientX,event.clientY)
},true)
async function png(action,blob){
  await ipcRenderer.invoke('png',action,await blob.arrayBuffer())
}
contextBridge.exposeInMainWorld('pixelDesktop',{
  windowControls:process.platform==='linux'?{
    minimize:()=>ipcRenderer.invoke('control','minimize'),
    toggleMaximize:()=>ipcRenderer.invoke('control','maximize'),
    close:()=>ipcRenderer.invoke('control','close'),
    onMaximized:fn=>{maximized=fn}
  }:null,
  pick:()=>ipcRenderer.invoke('pick'),
  onDrop:fn=>{drop=fn},
  setIcon:data=>ipcRenderer.invoke('icon',data),
  exportPng:blob=>png('export',blob),
  copyPng:blob=>png('copy',blob),
  copyText:text=>ipcRenderer.invoke('text',text),
  stat:path=>ipcRenderer.invoke('image-stat',path),
  read:(path,stamp,size)=>ipcRenderer.invoke('image-read',path,stamp,size),
  watch(path,notify){
    const id=++counter
    notifications.set(id,notify)
    ipcRenderer.send('watch-image',id,path)
    return ()=>{
      notifications.delete(id)
      ipcRenderer.send('unwatch-image',id)
    }
  },
  history:()=>ipcRenderer.sendSync('sessions-read'),
  async save(data){
    if(!ipcRenderer.sendSync('sessions-write',data))throw Error('Could not save sessions.')
  }
})
