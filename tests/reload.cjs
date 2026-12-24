const {chromium}=require('playwright')
const fs=require('node:fs')
const assert=require('node:assert/strict')
const path=require('node:path')
const {pathToFileURL}=require('node:url')
const {png}=require('./fixtures.cjs')
const url=pathToFileURL(require('../scripts/web-path.cjs')).href
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))
const colors=n=>png('test.png',640,640,[n,10,20,255]).buffer
const errors=[]

async function drop(page,selector,files){
 const cdp=await page.context().newCDPSession(page)
 const box=await page.locator(selector).boundingBox()
 const data={items:[],files,dragOperationsMask:1}
 for(const type of ['dragEnter','dragOver','drop'])
  await cdp.send('Input.dispatchDragEvent',{type,x:box.x+box.width/2,y:box.y+box.height/2,data})
 await cdp.detach()
}

async function pixel(p,side,n){
 const value='#'+n.toString(16).padStart(2,'0').toUpperCase()+'0A14FF'
 await p.waitForFunction(([side,value])=>document.querySelector('#'+side+'Hex').textContent===value,[side,value])
}
async function session(browser,mode){
 const p=await browser.newPage({viewport:{width:1440,height:980}})
 p.setDefaultTimeout(7000)
 p.on('pageerror',error=>errors.push(error.message))
 await p.context().setOffline(true)
 await p.addInitScript(mode=>{
  if(mode==='unsupported'){
   delete window.showOpenFilePicker
   delete DataTransferItem.prototype.getAsFileSystemHandle
  }
  if(mode==='poll')delete window.FileSystemObserver
  // Capture the real file handles from the browser, so we can also exercise
  // the picker branch without interacting with an OS dialog.
  if(mode==='native'){
   const getHandle=DataTransferItem.prototype.getAsFileSystemHandle
   const handles=[]
   DataTransferItem.prototype.getAsFileSystemHandle=function(){
    const result=getHandle.call(this)
    handles.push(result)
    return result
   }
   window.showOpenFilePicker=async()=>Promise.all(handles)
   window.notifications=0
   if(window.FileSystemObserver){
    const Base=window.FileSystemObserver
    window.FileSystemObserver=class extends Base{
     constructor(fn){super(records=>{window.notifications++;fn(records)})}
     async observe(handle){await super.observe(handle);window.registered=true}
    }
   }
  }
 },mode)
 await p.goto(url)
 await p.click('#NewCompare')
 return p
}
async function run(){
 fs.mkdirSync('.build',{recursive:true})
 const dir=fs.mkdtempSync(path.resolve('.build','reload-'))
 const left=path.join(dir,'a.png'),right=path.join(dir,'b.png')
 fs.writeFileSync(left,colors(10));fs.writeFileSync(right,colors(20))
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH,headless:true})
 try{
  const p=await session(browser,'native')
  const toggle=p.locator('#AutoReload')
  assert.equal(await toggle.getAttribute('aria-pressed'),'true')
  assert.ok(await p.locator('#Swap + #AutoReload').count())
  await drop(p,'#left',[left,right])
  await p.waitForSelector('#Info:enabled')
  await p.waitForFunction(()=>document.querySelector('#AutoReload').title.includes('Left and Right'))
  await p.fill('#zoomVal','364');await p.press('#zoomVal','Enter')
  await p.fill('#val','12');await p.press('#val','Enter')
  await p.focus('#right');await p.keyboard.press('Enter')
  await pixel(p,'left',10)
  const coords=await p.innerText('#coords')
  const position=()=>p.locator('.scroller').evaluateAll(els=>els.map(e=>[e.scrollLeft,e.scrollTop]))
  const scroll=await position()
  fs.writeFileSync(left,colors(50))
  await pixel(p,'left',50)
  assert.equal(await p.inputValue('#zoomVal'),'364')
  assert.equal(await p.inputValue('#val'),'12')
  assert.equal(await p.innerText('#coords'),coords)
  assert.deepEqual(await position(),scroll)
  assert.match(await p.getAttribute('#FlipH','title'),/Right/)
  assert.equal(await p.locator('.pixelMark:visible').count(),3)
  await p.click('#Info')
  assert.match(await p.innerText('#box'),/Above tolerance\s+409,600/)
  await p.click('#box button.primary')
  if(await p.evaluate(()=>!!window.FileSystemObserver))await p.waitForFunction(()=>window.registered)
  fs.writeFileSync(left,colors(55).subarray(0,60))
  await wait(1100)
  assert.equal(await p.locator('#box[open]').count(),0)
  await pixel(p,'left',50)
  fs.writeFileSync(left,colors(55))
  await pixel(p,'left',55)
  if(await p.evaluate(()=>!!window.FileSystemObserver))assert.ok(await p.evaluate(()=>window.notifications>0))
  // Many renderers save to a temporary file and replace the output atomically.
  const replacement=path.join(dir,'new.png')
  fs.writeFileSync(replacement,colors(56))
  fs.renameSync(replacement,left)
  await pixel(p,'left',56)
  await toggle.click()
  fs.writeFileSync(right,colors(80))
  await wait(1150)
  await pixel(p,'right',20)
  await toggle.click()
  await pixel(p,'right',80)
  await p.click('#Swap')
  await pixel(p,'right',56)
  fs.writeFileSync(left,colors(100))
  await pixel(p,'right',100)
  await p.click('#Home')
  assert.equal(await p.locator('#recent .entry').count(),1)
  fs.writeFileSync(right,colors(120))
  await p.click('#tabs button:first-child')
  await pixel(p,'left',120)
  await p.click('#NewCompare')
  await p.click('#left .empty button')
  await p.waitForSelector('#Info:enabled')
  await p.focus('#left');await p.keyboard.press('Enter')
  await pixel(p,'left',100)
  fs.writeFileSync(left,colors(101))
  await pixel(p,'left',101)
  await toggle.click()
  await p.reload()
  await p.click('#NewCompare')
  assert.equal(await toggle.getAttribute('aria-pressed'),'false')
  await p.close()
  console.log('Real disk overwrite, observer, partial write, toggle, state, Swap, Home and picker branch OK')

  const q=await session(browser,'poll')
  await drop(q,'#left',[left,right])
  await q.waitForSelector('#Info:enabled')
  await q.focus('#right');await q.keyboard.press('Enter')
  await pixel(q,'right',120)
  fs.writeFileSync(right,colors(122))
  await pixel(q,'right',122)
  await q.focus('#right')
  await q.evaluate(bytes=>{
   const data=new DataTransfer()
   data.items.add(new File([new Uint8Array(bytes)],'clipboard.png',{type:'image/png'}))
   document.body.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true}))
  },Array.from(colors(133)))
  await q.waitForFunction(()=>document.getElementById('path1').title.startsWith('Clipboard'))
  await q.waitForSelector('#Info:enabled')
  await q.focus('#left');await q.keyboard.press('Enter')
  await pixel(q,'right',133)
  fs.writeFileSync(right,colors(144))
  fs.writeFileSync(left,colors(155))
  await pixel(q,'left',155)
  await wait(400)
  await pixel(q,'right',133)
  await q.close()
  const r=await session(browser,'unsupported')
  assert.ok(await r.isDisabled('#AutoReload'))
  assert.equal(await r.getAttribute('#AutoReload','aria-pressed'),'false')
  for(const [side,file] of [['left',left],['right',right]]){
   const selection=r.waitForEvent('filechooser')
   await r.click('#'+side+' .empty button')
   await (await selection).setFiles(file)
   await r.waitForSelector('#'+side+' canvas')
  }
  await r.waitForSelector('#Info:enabled')
  await r.focus('#left');await r.keyboard.press('Enter')
  await pixel(r,'left',155)
  await pixel(r,'right',144)
  await r.click('#NewCompare')
  const chooser=r.waitForEvent('filechooser')
  await r.click('#left .empty button')
  await (await chooser).setFiles([left,right])
  await r.waitForSelector('#Info:enabled')
  assert.deepEqual(errors,[])
  console.log('Metadata fallback, disabled unsupported button, ordinary file selection OK')
 }finally{
  await browser.close()
  fs.unlinkSync(left);fs.unlinkSync(right);fs.rmdirSync(dir)
 }
}
run().catch(error=>{console.error(error);process.exitCode=1})
