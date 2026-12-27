// Run against the extracted application using a temporary userData directory.
const webview=require('./webview.cjs')
const fs=require('node:fs')
const path=require('node:path')
const assert=require('node:assert/strict')
const {png}=require('./fixtures.cjs')
const exe=path.resolve(process.argv[2])
const standalone=fs.existsSync(path.join(path.dirname(exe),'resources/app/main.cjs'))
fs.mkdirSync('.build',{recursive:true})
const base=fs.mkdtempSync(path.resolve('.build','desktop-test-'))
const profile=path.join(base,'Pixel Compare')
const left=path.join(base,'图像 1.png'),right=path.join(base,'right.png')
const save=(file,n)=>fs.writeFileSync(file,png('sample',640,640,[n,20,30,255]).buffer)
const errors=[]
let app,p
async function launch(){
 if(standalone){
  app=await require('playwright')._electron.launch({
   executablePath:exe,args:['--user-data-dir='+profile],timeout:20000,
   chromiumSandbox:true
  })
  p=await app.firstWindow({timeout:15000})
  p.setDefaultTimeout(8000)
  await p.waitForSelector('#new')
  assert.equal(await app.evaluate(({app})=>app.getPath('userData')),profile)
 }else{
  app=await webview.launch(exe,base)
  p=app.p
 }
 p.on('pageerror',e=>errors.push(e.message))
 assert.equal(await p.evaluate(()=>typeof window.pixelDesktop),'object')
 assert.equal(await p.evaluate(()=>typeof require),'undefined')
 assert.equal(await p.isVisible('#titlebar'),process.platform==='linux')
 const rejected=await p.evaluate(async path=>{
  const api=window.pixelDesktop
  // A page-supplied path without a native file object must not grant access.
  window.chrome?.webview?.postMessage('drop:'+JSON.stringify([1,1,path]))
  const attempts=[api.stat(path),api.read(path,1,1),
    api.save(JSON.stringify({recent:[{refs:[{path},null]}],saved:[]}))]
  return (await Promise.allSettled(attempts)).map(r=>r.status)
 },exe)
 assert.deepEqual(rejected,['rejected','rejected','rejected'])
}
async function openPair(separate=false){
 if(standalone){
  if(separate){
   for(const [side,file] of [['left',left],['right',right]]){
    await app.evaluate(({dialog},file)=>{
     dialog.showOpenDialog=async()=>({canceled:false,filePaths:[file]})
    },file)
    await p.click('#'+side+' .empty button')
    await p.waitForSelector('#'+side+' canvas, #notice:not([hidden])')
    assert.ok(await p.isVisible('#'+side+' canvas'),side+': '+await p.textContent('#notice'))
   }
   await p.waitForSelector('#Info:enabled')
   assert.equal(await p.getAttribute('#path1','title'),right)
   console.log('Open Left Image and Open Right Image loaded both files')
   return
  }
  await app.evaluate(({dialog},filePaths)=>{
   dialog.showOpenDialog=async()=>({canceled:false,filePaths})
  },[left,right])
  await p.keyboard.press('Control+o')
  await p.waitForSelector('#Info:enabled')
  return
 }
 const {x,y}=await p.locator('#left').boundingBox()
 const cdp=await p.context().newCDPSession(p)
 try{
  const data={items:[],files:[left,right],dragOperationsMask:1}
  for(const type of ['dragEnter','dragOver','drop'])
   await cdp.send('Input.dispatchDragEvent',{type,x:x+10,y:y+10,data})
 }finally{await cdp.detach()}
 await p.waitForSelector('#Info:enabled')
}
async function point(n){
 const hex='#'+n.toString(16).padStart(2,'0').toUpperCase()+'141EFF'
 await p.waitForFunction(v=>document.querySelector('#leftHex').textContent===v,hex)
}
async function close(){await app.close();app=null}
async function run(){
 save(left,10);save(right,20)
 fs.mkdirSync(profile)
 try{
  await launch()
  await p.click('#Help + #About')
  assert.equal(await p.innerText('#box h3'),'Pixel Compare')
  assert.ok(await p.isVisible('#box canvas'))
  const platform=process.platform==='win32'?'Windows x64':'Linux '+process.arch
  assert.equal(await p.textContent('#box p'),'Version '+require('../desktop/package.json').version+'  ·  '+platform)
  await p.click('#box button.primary')

  await p.click('#new')
  await openPair(true)
  await p.waitForSelector('#Info:enabled')
  if(process.platform==='linux')assert.equal(await p.innerText('#windowTitle'),'图像 1.png ↔ right.png')
  assert.equal(await p.getAttribute('#path0','title'),left)
  if(standalone){
   const dest=path.join(base,'difference.png')
   await app.evaluate(({dialog},filePath)=>{
    dialog.showSaveDialog=async()=>({canceled:false,filePath})
   },dest)
   await p.click('#SaveDiff')
   for(let n=0;n<80&&!fs.statSync(dest,{throwIfNoEntry:false})?.size;n++)await p.waitForTimeout(100)
   const data=fs.readFileSync(dest)
   assert.equal(data.toString('ascii',1,4),'PNG')
   assert.equal(data.readUInt32BE(16),640)
   const before=fs.readFileSync(left)
   await app.evaluate(({dialog},filePath)=>{
    dialog.showSaveDialog=async()=>({canceled:false,filePath})
   },left)
   await p.click('#SaveDiff')
   await p.waitForFunction(()=>document.querySelector('#notice').textContent.includes('Choose another file'))
   assert.deepEqual(fs.readFileSync(left),before)
   console.log('Standalone PNG export and source protection OK')
  }
  await p.click('#Blend')
  await p.fill('#val','32');await p.press('#val','Enter')
  await p.focus('#left');await p.keyboard.press('Enter');await point(10)
  save(left,30);await point(30)
  await p.click('#AutoReload')
  await p.click('#CloseTab')
  await close()
  const json=fs.readFileSync(path.join(profile,'sessions.json'),'utf8')
  const data=JSON.parse(json)
  assert.equal(data.recent.length,1)
  assert.deepEqual(data.recent[0].refs.map(r=>r.path),[left,right])
  assert.equal(data.recent[0].blend,32)
  assert.ok(json.length<2000)
  console.log('Local paths, live update, session JSON OK')
  save(left,99)
  await launch()
  await p.click('#recent .entry button:first-child')
  await p.waitForSelector('#Info:enabled')
  await point(99)
  assert.equal(await p.getAttribute('#Blend','aria-pressed'),'true')
  assert.equal(await p.inputValue('#val'),'32')
  assert.equal(await p.getAttribute('#AutoReload','aria-pressed'),'false')
  assert.equal(await p.locator('.pixelMark:visible').count(),3)
  await p.click('#CloseTab')
  fs.renameSync(right,path.join(base,'moved.png'))
  await p.click('#recent .entry button:first-child')
  await p.waitForSelector('#left canvas')
  assert.equal(await p.locator('#right canvas').count(),0)
  assert.equal(await p.getAttribute('#path1','title'),right)
  console.log('Restart, changed source, locked coordinates, missing side OK')
  await p.click('#CloseTab')
  fs.renameSync(path.join(base,'moved.png'),right)
  for(let i=0;i<2;i++){
   await p.click('#NewCompare')
   await openPair()
   await p.waitForSelector('#Info:enabled')
  }
  await p.click('#Swap')
  await p.waitForSelector('#Info:enabled')
  await p.click('#Home')
  assert.equal(await p.locator('#recent .entry').count(),1)
  await p.click('#recent .entry button:first-child')
  await p.waitForSelector('#Info:enabled')
  assert.equal(await p.locator('#tabs button span').count(),2)
  assert.equal(await p.locator('#tabs button').nth(1).getAttribute('class'),'on')
  assert.equal(await p.getAttribute('#path0','title'),right)
  assert.equal(await p.getAttribute('#path1','title'),left)
  const tabs=p.locator('#tabs button[draggable]')
  const active=await tabs.last().getAttribute('title')
  assert.notEqual(await tabs.first().getAttribute('title'),active)
  await tabs.first().dragTo(tabs.last())
  assert.equal(await tabs.first().getAttribute('title'),active)
  assert.equal(await tabs.first().getAttribute('class'),'on')
  console.log('Internal tab drag preserved the active comparison OK')
  assert.deepEqual(errors,[])
  console.log('Swapped duplicate tabs reopen in the recorded order OK')
 }catch(e){
  if(p&&!p.isClosed())console.log('Page',p.url(),await p.locator('#notice, #box').allTextContents())
  throw e
 }finally{if(app)await close()}
}
run().catch(error=>{console.error(error);process.exitCode=1})
