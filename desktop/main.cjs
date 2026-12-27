'use strict'
const {app,BrowserWindow,ipcMain,session,dialog,clipboard,ClipboardItem,nativeImage}=require('electron')
const path=require('node:path')
const {fileURLToPath}=require('node:url')
const fs=require('node:fs')
const io=fs.promises

const entry=path.join(__dirname,'PixelCompare.html')
const linux=process.platform==='linux'
const historyFile=path.join(app.getPath('userData'),'sessions.json')
const known=new Set()
const watchers=new Map()
let win
function trusted(event){
  if(!win||win.isDestroyed()||event.sender!==win.webContents)return false
  const frame=event.senderFrame
  if(!frame||frame!==win.webContents.mainFrame)return false
  // Chromium and Node can serialize the same Windows short path as ~ or %7E.
  try{
    const url=new URL(frame.url)
    return url.protocol==='file:'&&!url.host&&!url.search&&!url.hash&&fileURLToPath(url)===entry
  }catch{return false}
}
function local(file){
  return typeof file==='string'&&path.isAbsolute(file)&&!file.includes('\0')
}
function allowed(event,file){
  if(!trusted(event)||!known.has(file))throw Error('Please select this image again.')
}
function validateHistory(value,loading){
  if(!Array.isArray(value.recent)||!Array.isArray(value.saved))throw Error('Invalid sessions')
  const found=new Set()
  for(const record of [...value.saved,...value.recent]){
    if(!Array.isArray(record.refs)||record.refs.length!==2)throw Error('Invalid pair')
    for(const ref of record.refs){
      if(!ref?.path)continue
      if(!local(ref.path)||(!loading&&!known.has(ref.path)))throw Error('Unknown image path')
      found.add(ref.path)
    }
  }
  if(loading)for(const file of found)known.add(file)
}
ipcMain.on('sessions-read',event=>{
  if(!trusted(event)){event.returnValue=null;return}
  try{
    const data=fs.readFileSync(historyFile,'utf8')
    validateHistory(JSON.parse(data),true)
    event.returnValue=data
  }catch(error){
    event.returnValue=error.code==='ENOENT'?null:'invalid'
  }
})
ipcMain.on('sessions-write',(event,data)=>{
  let success=false
  if(trusted(event))try{
    validateHistory(JSON.parse(data),false)
    fs.mkdirSync(path.dirname(historyFile),{recursive:true})
    fs.writeFileSync(historyFile+'.tmp',data,{mode:0o600})
    fs.renameSync(historyFile+'.tmp',historyFile)
    success=true
  }catch{/* The UI reports storage failures and keeps the in-memory history. */}
  event.returnValue=success
})
function handle(channel,fn){
  ipcMain.handle(channel,(event,...args)=>{
    if(!trusted(event))throw Error('Unexpected caller.')
    return fn(...args)
  })
}
function selected(paths){
  if(!Array.isArray(paths)||paths.length>2||!paths.every(local))
    throw Error('Select one or two local images.')
  for(const file of paths)known.add(file)
  return paths
}
handle('pick',async()=>{
  const {filePaths}=await dialog.showOpenDialog(win,{
    properties:['openFile','multiSelections'],
    filters:[{name:'Images',extensions:['jpg','jpeg','png','bmp']},{name:'All files',extensions:['*']}]
  })
  return selected(filePaths)
})
handle('drop',selected)
handle('control',op=>{
  if(!linux)return
  if(op==='close')win.close()
  if(op==='minimize')win.minimize()
  if(op==='maximize')win.isMaximized()?win.unmaximize():win.maximize()
})
handle('icon',data=>{
  if(!linux&&data.startsWith('data:image/png;base64,'))win.setIcon(nativeImage.createFromDataURL(data))
})
handle('text',text=>clipboard.writeText(text))
handle('png',async(action,data)=>{
  const bytes=Buffer.from(data)
  if(bytes.length<8||bytes.readBigUInt64BE()!==0x89504e470d0a1a0an)throw Error('Invalid PNG.')
  if(action==='copy'){
    const png=new Blob([bytes],{type:'image/png'})
    return clipboard.write([new ClipboardItem({'image/png':png})])
  }
  const {filePath,canceled}=await dialog.showSaveDialog(win,{
    defaultPath:'diff.png',filters:[{name:'PNG',extensions:['png']}]
  })
  if(canceled)return
  // Check the open file before truncating, including aliases and hard links.
  let fd
  try{
    fd=await io.open(filePath,'wx')
  }catch(error){
    if(error.code!=='EEXIST')throw error
    fd=await io.open(filePath,'r+')
  }
  try{
    const dest=await fd.stat({bigint:true})
    if(!dest.isFile())throw Error('Choose a regular file.')
    for(const name of [historyFile,...known]){
      const src=fs.statSync(name,{bigint:true,throwIfNoEntry:false})
      if(src&&src.dev===dest.dev&&src.ino===dest.ino)throw Error('Choose another file.')
    }
    await fd.truncate(0)
    await fd.writeFile(bytes)
  }finally{await fd.close()}
})
function metadata(stat){
  if(!stat.isFile()||stat.size>256*1024*1024)throw Error('Expected an image file up to 256 MiB.')
  return {size:stat.size,lastModified:stat.mtimeMs}
}
ipcMain.handle('image-stat',async(event,file)=>{
  allowed(event,file)
  return {...metadata(await io.stat(file)),name:path.basename(file)}
})
ipcMain.handle('image-read',async(event,file,stamp,size)=>{
  allowed(event,file)
  const fd=await io.open(file,'r')
  try{
    async function verify(){
      const stat=metadata(await fd.stat())
      if(stat.size!==size||stat.lastModified!==stamp)throw Error('Image is still being written.')
    }
    await verify()
    const bytes=await fd.readFile()
    await verify()
    return bytes
  }finally{await fd.close()}
})
function unwatch(id){
  watchers.get(id)?.close()
  watchers.delete(id)
}
function unwatchAll(){
  for(const id of watchers.keys())unwatch(id)
}
ipcMain.on('watch-image',(event,id,file)=>{
  if(!trusted(event)||!known.has(file)||watchers.size>=2)return
  const name=path.basename(file)
  try{
    // Monitor the directory to survive saves that replace the original inode.
    const watcher=fs.watch(path.dirname(file),(_event,changed)=>{
      if((!changed||changed===name)&&watchers.has(id)&&!event.sender.isDestroyed())
        event.sender.send('image-updated',id)
    })
    watcher.on('error',()=>unwatch(id))
    watchers.set(id,watcher)
  }catch{/* The UI also checks file metadata on filesystems without notifications. */}
})
ipcMain.on('unwatch-image',(event,id)=>{if(trusted(event))unwatch(id)})

function launch(){
  session.defaultSession.setPermissionCheckHandler(()=>false)
  session.defaultSession.setPermissionRequestHandler((_contents,_permission,answer)=>answer(false))
  session.defaultSession.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*','ws://*/*','wss://*/*']},
    (_details,answer)=>answer({cancel:true}))
  win=new BrowserWindow({
    frame:!linux,icon:path.join(__dirname,'pixel-compare.png'),title:'Pixel Compare',
    width:1440,height:980,minWidth:600,minHeight:480,show:false,backgroundColor:'#efefef',
    webPreferences:{preload:path.join(__dirname,'preload.cjs'),sandbox:true,contextIsolation:true,
      nodeIntegration:false,webSecurity:true,webviewTag:false}
  })
  win.removeMenu()
  for(const name of ['maximize','unmaximize'])
    win.on(name,()=>win.webContents.send('maximized',win.isMaximized()))
  win.webContents.setWindowOpenHandler(()=>({action:'deny'}))
  win.webContents.on('will-navigate',e=>e.preventDefault())
  win.webContents.on('render-process-gone',unwatchAll)
  win.webContents.on('did-start-navigation',unwatchAll)
  win.once('ready-to-show',()=>win.show())
  win.loadFile(entry).catch(error=>{dialog.showErrorBox('Pixel Compare',error.message);app.quit()})
}
if(!app.requestSingleInstanceLock())app.quit()
else{
  app.on('second-instance',()=>{if(win){if(win.isMinimized())win.restore();win.focus()}})
  app.on('window-all-closed',()=>{unwatchAll();app.quit()})
  app.whenReady().then(launch)
}
