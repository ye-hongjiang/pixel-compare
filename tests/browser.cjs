const {chromium}=require('playwright')
const {pathToFileURL}=require('node:url')
const {once}=require('node:events')
const {createServer}=require('node:http')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const {png,bmp}=require('./fixtures.cjs')
const file=path.resolve(require('../scripts/web-path.cjs'))
const assets=['msaa-none.png','msaa.png'].map(name=>path.resolve('assets/test',name))
const errors=[]
async function page(browser,url,offline=false){
 const p=await browser.newPage({viewport:{width:1440,height:980}})
 p.on('pageerror',e=>{errors.push(e.message);console.error(e.stack?.slice(0,360))})
 p.on('request',r=>{if(/^https?:/.test(r.url())&&r.url()!==url)errors.push(r.url())})
 p.on('console',e=>{if(e.type()==='error')console.error(e.text().slice(0,240))})
 p.setDefaultTimeout(8000)
 if(offline)await p.context().setOffline(true)
 await p.addInitScript(()=>{
  Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{window.clip=text}}})
 })
 await p.goto(url)
 assert.equal(await p.isVisible('#titlebar'),false)
 assert.match(await p.getAttribute('link[rel=icon]','href'),/^data:image\/png;base64,/)
 assert.equal(await p.innerText('#launch'),'Start new session')
 assert.ok(await p.getByRole('button',{name:'Start new session',exact:true}).locator('svg[aria-hidden="true"]').isVisible())
 assert.equal(await p.locator('#launch img').count(),0)
 assert.deepEqual(await p.locator('#nav button').allTextContents(),['Home','New Session','Help','About'])
 await p.getByRole('button',{name:'About Pixel Compare'}).click()
 const about=p.getByRole('dialog',{name:'About Pixel Compare'})
 const {version}=require('../desktop/package.json')
 assert.equal(await about.locator('h3').innerText(),'Pixel Compare')
 assert.equal(await about.locator('p').textContent(),'Version '+version+'  ·  Web')
 assert.ok(await about.locator('canvas').isVisible())
 const [updated,commit,source]=await about.locator('dd').allTextContents()
 if(commit==='Unavailable')assert.equal(updated,'Unavailable')
 else{
  assert.match(commit,/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/)
  assert.match(updated,/^\d{4}-\d{2}-\d{2}$/)
 }
 const summary=['Pixel Compare','Version: '+version,'Platform: Web','Updated: '+updated,'Commit: '+commit]
 if(source){
  assert.equal(source,'Local changes')
  summary.push('Source: '+source)
 }
 await about.getByRole('button',{name:'Copy info'}).click()
 assert.equal(await p.evaluate(()=>window.clip),summary.join('\n'))
 await p.click('#Help')
 await p.getByRole('button',{name:'Licenses',exact:true}).click()
 const pre=p.getByRole('dialog',{name:'Licenses'}).locator('pre')
 assert.ok(await pre.evaluate(el=>el.scrollTop===0&&el.getBoundingClientRect().top>=0))
 const licenses=await pre.textContent()
 assert.ok(licenses.startsWith('Pixel Compare (GPL-3.0-only)'))
 assert.ok(licenses.includes(fs.readFileSync('LICENSE','utf8').replaceAll('\r\n','\n')))
 assert.match(licenses,/Third-party licenses[\s\S]+Cascadia Mono[\s\S]+Emscripten/)
 assert.doesNotMatch(await p.innerText('#box'),/BC4 icons|Scooter Software|TBCIMAGES/i)
 await p.click('#box button.primary')
 return p
}
async function checkGlyphs(p,selector){
 const icons=await p.locator(selector).evaluateAll(buttons=>buttons.map(button=>{
  const svg=button.querySelector('svg.glyph[aria-hidden="true"]')
  if(!svg||svg.querySelector('image,use')||!svg.getBBox().width)return null
  const box=svg.getBoundingClientRect()
  if(box.width!==16||box.height!==16||getComputedStyle(svg).pointerEvents!=='none')return null
  return svg.innerHTML
 }))
 assert.ok(icons.length>0&&icons.every(Boolean),'Missing or invalid icon in '+selector)
 return icons
}
async function brandIcons(browser){
 for(const [size,stroke] of [[16,1],[20,1],[24,1],[28,2],[32,2]]){
  const p=await browser.newPage({deviceScaleFactor:size/16})
  await p.addInitScript(()=>{
   const refs=[{name:'left.png'},{name:'right.png'}]
   localStorage.setItem('pixel-compare.sessions.v1',JSON.stringify({
    recent:[{refs}],saved:[{name:'Locked',locked:true,refs}]
   }))
  })
  await p.goto(pathToFileURL(file).href)
  // Exercise the Linux title bar in Chromium at each device scale.
  await p.locator('#titlebar').evaluate(el=>el.hidden=false)
  const mark=p.locator('#appName img')
  await mark.evaluate(img=>img.decode())
  assert.equal(await mark.evaluate(img=>img.naturalWidth),size)
  assert.equal(await mark.getAttribute('src'),await p.getAttribute('link[rel=icon]','href'))
  // Sample the painted title bar, including the browser's final scaling step.
  const header=await p.screenshot({clip:{x:0,y:0,width:512,height:40}})
  const edges=await mark.evaluate(async (img,data)=>{
   const bitmap=await createImageBitmap(new Blob([data],{type:'image/png'}))
   const ctx=new OffscreenCanvas(bitmap.width,bitmap.height).getContext('2d')
   ctx.drawImage(bitmap,0,0)
   const {x,y,width}=img.getBoundingClientRect()
   const row=ctx.getImageData(Math.round(x*devicePixelRatio),Math.round((y+10)*devicePixelRatio),width*devicePixelRatio,1)
   const pixels=[]
   for(let i=0;i<row.data.length;i+=4){
    const [r,g,b]=row.data.subarray(i,i+3)
    pixels.push(r===221&&g===36&&b===66?'#':' ')
   }
   return pixels.join('').match(/#+/g)?.map(run=>run.length)
  },new Uint8Array(header))
  assert.deepEqual(edges,[stroke,stroke,stroke],size+'px title bar icon')
  const sessions=await checkGlyphs(p,'.entry button:first-child')
  await p.click('#About')
  const logo=await p.locator('#box canvas').evaluate(c=>{
   const data=c.getContext('2d').getImageData(0,0,c.width,c.height).data
   return [c.width,c.height,data.some((v,i)=>i%4===3&&v===255)]
  })
  assert.deepEqual(logo,[72*size/16,72*size/16,true])
  await p.click('#box button.primary')
  await p.click('#NewCompare')
  const tools=await checkGlyphs(p,'#nav button,#bar button,.fileSide button,#controls button:visible')
  await p.click('#Blend')
  const toggle=await checkGlyphs(p,'#toggle')
  assert.equal(new Set([...sessions,...tools,...toggle]).size,26,size+'px distinct action icons')
  await p.close()
 }
}
async function ready(p){
 await p.waitForSelector('#Info:enabled')
}
async function pair(p,files){
 await p.setInputFiles('#pick',files)
 await ready(p)
}
async function info(p){
 await p.click('#Info')
 const report=await p.innerText('#box')
 await p.click('#box button.primary')
 return report
}
async function number(p,id,v){
 await p.fill(id,String(v))
 await p.press(id,'Enter')
 await ready(p)
}
async function save(p){
 const [d]=await Promise.all([p.waitForEvent('download'),p.click('#SaveDiff')])
 return fs.readFileSync(await d.path())
}
async function point(p,side,expected){
 await p.waitForFunction(([side,expected])=>document.querySelector('#'+side+'Hex').textContent===expected,[side,expected])
}
async function lock(p){
 await p.focus('#left')
 await p.keyboard.press('Enter')
 await p.waitForSelector('#lock:visible')
}
async function checkPixelFont(p){
 await p.evaluate(async()=>{await document.fonts.ready})
 // Verify actual glyphs, including on machines where Cascadia Mono is installed.
 const session=await p.context().newCDPSession(p)
 try{
  await session.send('DOM.enable')
  await session.send('CSS.enable')
  const {root}=await session.send('DOM.getDocument')
  for(const selector of ['#coords','#values tbody tr:first-child td','#values tbody tr:last-child td','#leftHex','#rightHex']){
   const {nodeId}=await session.send('DOM.querySelector',{nodeId:root.nodeId,selector})
   const {fonts}=await session.send('CSS.getPlatformFontsForNode',{nodeId})
   assert.ok(fonts.length&&fonts.every(font=>font.isCustomFont&&font.familyName==='Cascadia Mono'),
    selector+' did not render with embedded Cascadia Mono: '+JSON.stringify(fonts))
  }
 }finally{await session.detach()}
}
async function dragTolerance(p){
 const size=p.viewportSize()
 await p.setViewportSize({...size,height:520})
 await p.waitForFunction(()=>innerHeight===520)
 const initial=await p.evaluate(()=>{
  const details=document.querySelector('#details'),rail=document.querySelector('#inspector')
  rail.scrollTop=10
  window.detailToggles=0
  window.detailObserver=new MutationObserver(records=>window.detailToggles+=records.length)
  window.detailObserver.observe(details,{attributes:true,attributeFilter:['hidden']})
  return [rail.scrollTop,details.innerText]
 })
 assert.ok(initial[0]>0)
 assert.equal(await p.textContent('#sliderName'),'Tolerance (Max |Δ|)')
 for(const id of ['#val','#param']){
  assert.equal(await p.getAttribute(id,'min'),'0')
  assert.equal(await p.getAttribute(id,'max'),'255')
 }
 const slider=await p.locator('#param').boundingBox()
 await p.mouse.move(slider.x+6,slider.y+slider.height/2)
 await p.mouse.down()
 await p.mouse.move(slider.x+slider.width*.6,slider.y+slider.height/2,{steps:24})
 await p.mouse.up()
 await ready(p)
 assert.ok(Number(await p.inputValue('#val'))>5)
 // The diff sample must change from red to blue, even though source colors stay fixed.
 await p.waitForFunction(()=>document.querySelector('#grid').getContext('2d').getImageData(187,31,1,1).data[2]===96)
 const final=await p.evaluate(()=>{
  window.detailObserver.disconnect()
  return [window.detailToggles,document.querySelector('#inspector').scrollTop,document.querySelector('#details').innerText]
 })
 assert.equal(final[0],0,'Pixel Details visibility changed during drag')
 assert.deepEqual(final.slice(1),initial)
 await p.setViewportSize(size)
 await number(p,'#val',0)
}
async function modes(p){
 await p.click('#NewCompare')
 assert.deepEqual(await p.locator('#nav button').allTextContents(),
  ['Home','New Session','Close Session','Copy Left','Copy Right','Copy Diff','Save Diff','Help','About'])
 await pair(p,assets)
 const report=await info(p)
 assert.match(report,/409,600[\s\S]+402,663[\s\S]+6,937[\s\S]+1\.6936%/)
 assert.match(report,/R\s+6,814[\s\S]+G\s+6,937[\s\S]+B\s+6,937[\s\S]+A\s+0/)
 await p.locator('#left canvas').click()
 await point(p,'left','#12C4D4FF')
 await checkPixelFont(p)
 await p.click('#Help + #About')
 await p.keyboard.press('Escape')
 assert.equal(await p.isVisible('#box'),false)
 assert.equal(await p.locator('.pixelMark:visible').count(),3)
 const [x,y]=JSON.parse((await p.innerText('#coords')).replace('(','[').replace(')',']'))
 await p.keyboard.press('Shift+ArrowRight')
 await p.waitForFunction(expected=>document.querySelector('#coords').textContent===expected,'('+(x+10)+', '+y+')')

 await number(p,'#zoomVal',2000)
 const scroll=()=>p.locator('.scroller').evaluateAll(els=>els.map(el=>el.scrollTop))
 const before=await scroll()
 const rect=await p.locator('#left canvas').boundingBox()
 assert.ok(rect.width<750&&rect.height<420)
 await p.mouse.move(rect.x+110,rect.y+160)
 await p.mouse.down()
 await p.mouse.move(rect.x+105,rect.y+110,{steps:4})
 await p.mouse.up()
 const after=await scroll()
 after.forEach((y,i)=>assert.ok(Math.abs(y-before[i]-50)<2))
 assert.equal(await p.locator('.pixelMark:visible').count(),3)
 await p.click('#FitWindow')
 await p.click('#ZoomIn')
 await p.click('#FlipH')
 await ready(p)
 await p.locator('#diff canvas').click()
 assert.match(await p.getAttribute('#FlipV','title'),/Left/)
 await p.click('#FlipH')
 await ready(p)
 await p.keyboard.press('Escape')
 assert.equal(await p.locator('.pixelMark:visible').count(),0)
 const result=[await save(p)]
 await number(p,'#val',180)
 result.push(await save(p))
 for(const mode of ['Range','Blend']){
  await p.click('#'+mode);await ready(p)
  result.push(await save(p))
 }
 await number(p,'#val',30)
 assert.equal(await p.inputValue('#rightVal'),'70')
 result.push(await save(p))
 await p.click('#Swap');await ready(p)
 assert.equal(await p.inputValue('#val'),'70')
 assert.ok((await save(p)).equals(result.at(-1)))
 await p.click('#Home')
 assert.equal(await p.locator('#recent .entry').count(),1)
 await p.reload()
 await p.click('#recent .entry button:first-child')
 assert.equal(await p.inputValue('#path0'),'msaa.png')
 assert.equal(await p.locator('#left canvas').count(),0)
 await pair(p,[...assets].reverse())
 assert.equal(await p.inputValue('#val'),'70')
 await p.click('#Home');await p.click('#clear');await p.click('#box button.primary')
 await p.reload()
 assert.equal(await p.locator('#recent .entry').count(),0)
 console.log('Sample, markers, selection, modes, swap, restore, clear OK')
 return result
}
async function codecs(p){
 await p.click('#NewCompare')
 const a=png('a.png',5,1,[2,4,5,0]),b=png('b.png',5,1,[7,4,5,0])
 await pair(p,[a,b])
 await lock(p);await point(p,'left','#02040500')
 await p.click('#values tbody tr:first-child')
 assert.equal(await p.evaluate(()=>window.clip),'(2, 4, 5, 0)')
 await p.click('#rightHex')
 assert.equal(await p.evaluate(()=>window.clip),'#07040500')
 assert.match(await info(p),/Different\s+5/)
 const out=[await save(p)]
 const diff=()=>p.locator('#diff canvas').evaluate(c=>[...c.getContext('2d').getImageData(0,0,1,1).data])
 assert.deepEqual(await diff(),[96,0,0,255])
 await dragTolerance(p)
 await p.click('#Range');await ready(p)
 assert.deepEqual(await diff(),[5,5,0,255])
 await p.click('#Tol');await ready(p)
 await number(p,'#val',5)
 assert.deepEqual(await diff(),[0,0,96,255])
 await number(p,'#val',0)
 await p.click('#Blend')
 await number(p,'#val',30)
 const blend=await save(p)
 out.push(blend)
 await pair(p,[{...a,buffer:blend},b])
 await lock(p);await point(p,'left','#06040500')
 await p.click('#Tol')
 await pair(p,[png('a.png',5,1,[255,0,0,255]),png('b.png',5,1,[255,0,0,254])])
 assert.match(await info(p),/A\s+5\s+1/)
 await number(p,'#val',1)
 assert.match(await info(p),/Within tolerance\s+5\s+Above tolerance\s+0/)
 out.push(await save(p))
 // The maximum channel difference is 47, while the sum is 96.
 await pair(p,[png('a.png',5,1,[9,58,72,255]),png('b.png',5,1,[6,12,25,255])])
 await number(p,'#val',46)
 assert.deepEqual(await diff(),[96,0,0,255])
 await number(p,'#val',47)
 assert.deepEqual(await diff(),[0,0,96,255])
 assert.match(await info(p),/Within tolerance\s+5\s+Above tolerance\s+0/)
 await number(p,'#val',1)
 await pair(p,[png('deep.png',1,1,[0,0,128,0,255,255,255,255],16),bmp()])
 await lock(p);await point(p,'left','#0080FFFF');await point(p,'right','#010203FF')
 // A single valid center surrounded by missing pixels in the 7x7 sample.
 const grid=()=>p.locator('#grid').evaluate(c=>{
  const ctx=c.getContext('2d')
  return [22,31,40,109,187].map(x=>[...ctx.getImageData(x,31,1,1).data])
 })
 const cells=await grid()
 assert.deepEqual(cells[0],cells[2])
 assert.notDeepEqual(cells[0],cells[1])
 assert.deepEqual(cells[1],[0,128,255,255])
 assert.deepEqual(cells[3],[1,2,3,255])
 assert.deepEqual(cells[4],await diff())
 assert.match(await p.innerText('#info1'),/BMP/)
 assert.match(await info(p),/16-bit/)
 const jpeg=await p.evaluate(()=>{
  const c=document.createElement('canvas')
  c.width=2;c.height=1
  return c.toDataURL('image/jpeg').split(',')[1]
 })
 await pair(p,[{...a,buffer:Buffer.from(jpeg,'base64')},bmp()])
 assert.match(await p.innerText('#info0'),/JPEG/)
 out.push(await save(p))
 await number(p,'#val',255)
 await pair(p,[png('wide.png',1920,1080,[1,2,3,4]),png('high.png',1280,1440,[1,2,3,4])])
 assert.match(await info(p),/2,534,400[\s\S]+1,382,400[\s\S]+1,152,000[\s\S]+Above tolerance\s+1,152,000/)
 for(const input of [png('bad.png',3841,1,[1]),png('too-high.png',1,3841,[0]),{...a,buffer:a.buffer.subarray(0,40)}]){
  await p.setInputFiles('#pick',[bmp(),input])
  await p.waitForSelector('#box[open]')
  assert.match(await p.innerText('#box'),/previous images/)
  await p.click('#box button.primary')
  assert.equal(await p.inputValue('#path0'),'wide.png')
  assert.match(await info(p),/2,534,400/)
 }
 await p.click('#right',{position:{x:8,y:8}})
 await p.evaluate(bytes=>{
  const data=new DataTransfer()
  data.items.add(new File([new Uint8Array(bytes)],'paste.png',{type:'image/png'}))
  document.body.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true}))
 },Array.from(a.buffer))
 await p.waitForFunction(()=>document.getElementById('path1').title.startsWith('Clipboard'))
 assert.equal(await p.inputValue('#path0'),'wide.png')
 console.log('Transparency, 16-bit, PNG roundtrip, BMP, JPEG, union, invalid input, paste OK')
 return out
}
async function large(p){
 await p.click('#NewCompare')
 const left=png('4k.png',3840,2160,[10,20,30,255]),right=png('4kb.png',3840,2160,[10,21,30,255])
 const start=Date.now()
 await pair(p,[left,right])
 console.log('4K pair to enabled Info',Date.now()-start,'ms',(await info(p)).match(/Load .*ms/)[0])
 await p.evaluate(()=>{
  const slider=document.getElementById('param')
  for(let i=0;i<50;i++){slider.value=i;slider.dispatchEvent(new Event('input'))}
 })
 await ready(p)
 assert.match(await info(p),/Within tolerance\s+8,294,400/)
 await pair(p,[png('square.png',3840,3840,[255]),png('portrait.png',2160,3840,[255])])
 assert.match(await info(p),/14,745,600/)
 await p.click('#CloseTab')
 await ready(p)
 console.log('Large pair, rapid updates, maximum square, background tab OK')
}
async function run(){
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH,headless:true})
 const requests=[]
 const html=fs.readFileSync(file,'utf8')
 // Hold initialization until the first load message has reached the real worker.
 const slowBoot=html.replace('async function bootCore(){',`async function bootCore(){
  await new Promise(resolve=>{
   const waitForLoad=event=>{
    if(event.data.kind!=='load')return
    self.removeEventListener('message',waitForLoad)
    resolve()
   }
   self.addEventListener('message',waitForLoad)
  })
 `)
 assert.notEqual(slowBoot,html)
 const server=createServer((req,res)=>{
  requests.push(req.method+' '+req.url)
  res.writeHead(200,{'Content-Type':'text/html;charset=utf-8'})
  if(req.url==='/startup')return res.end(slowBoot)
  res.end(req.url==='/scalar'?html.replace('const forceScalar=false','const forceScalar=true'):html)
 })
 server.listen(0,'127.0.0.1')
 await once(server,'listening')
 const url='http://127.0.0.1:'+server.address().port+'/'
 console.log('Browser',await browser.version())
 let p
 try{
  p=await browser.newPage()
  p.setDefaultTimeout(8000)
  await p.goto(url+'startup')
  await p.click('#new')
  await pair(p,assets)
  assert.match(await info(p),/Different\s+6,937/)
  await p.close()
  console.log('Image selection during engine startup OK')
  await brandIcons(browser)
  fs.mkdirSync('.build/offline',{recursive:true})
  fs.copyFileSync(file,'.build/offline/app.html')
  p=await page(browser,pathToFileURL(path.resolve('.build/offline/app.html')).href,true)
  const first=[...await modes(p),...await codecs(p)]
  await large(p)
  await p.close()
  p=await page(browser,url+'scalar')
  const second=[...await modes(p),...await codecs(p)]
  assert.ok(first.every((data,i)=>data.equals(second[i])))
  await p.close()
  p=await page(browser,url)
  await p.click('#new');await pair(p,assets)
  await p.click('#Home')
  assert.equal(await p.locator('#recent .entry').count(),1)
  const other=await page(browser,url)
  assert.equal(await other.locator('#recent .entry').count(),0)
  assert.ok(requests.every(v=>['GET /startup','GET /scalar','GET /'].includes(v)),requests.join(','))
  await other.evaluate(()=>localStorage.setItem('pixel-compare.review.v1',JSON.stringify({saved:[],recent:[{refs:[{name:'old-left.png'},{name:'old-right.png'}],dx:100,dy:50,mode:'Range'}]})))
  await other.reload()
  await other.click('#recent .entry button:first-child')
  await pair(other,assets)
  assert.match(await info(other),/Different\s+6,937/)
  assert.equal(await other.getAttribute('#Range','aria-pressed'),'true')
  assert.deepEqual(errors,[])
  console.log('Identical outputs, offline, HTTP, browser isolation OK')
 }catch(error){
  if(p&&!p.isClosed())console.log('State:',(await p.innerText('#box')).slice(0,240),await p.innerText('#info0'),await p.innerText('#info1'))
  throw error
 }finally{server.close();await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
