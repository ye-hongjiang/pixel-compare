const {chromium}=require('playwright')
const fs=require('node:fs')
const path=require('node:path')
const {spawn,execFileSync}=require('node:child_process')
const {once}=require('node:events')
const {setTimeout:delay}=require('node:timers/promises')

async function launch(exe,base,flags=''){
 const data=fs.mkdtempSync(path.join(base,'runtime-'))
 const child=spawn(exe,[],{cwd:path.dirname(exe),env:{...process.env,APPDATA:base,
  WEBVIEW2_USER_DATA_FOLDER:data,WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:'--remote-debugging-port=0 '+flags}})
 const exited=once(child,'exit')
 async function close(){
  if(child.exitCode===null){
   execFileSync('pwsh',['-NoProfile','-Command','(Get-Process -Id '+child.pid+').CloseMainWindow()'],{windowsHide:true})
   await Promise.race([exited,delay(5000,null,{ref:false})])
  }
  if(child.exitCode!==0)throw Error('Unexpected process exit: '+child.exitCode)
 }
 try{
  const portFile=path.join(data,'EBWebView','DevToolsActivePort')
  for(let i=0;i<150&&!fs.existsSync(portFile)&&child.exitCode===null;i++)await delay(100)
  if(!fs.existsSync(portFile))throw Error('No WebView2 debug port, exit '+child.exitCode)
  const port=parseInt(fs.readFileSync(portFile,'utf8'))
  const browser=await chromium.connectOverCDP('http://127.0.0.1:'+port)
  const context=browser.contexts()[0]
  const p=context.pages()[0]||await context.waitForEvent('page')
  p.setDefaultTimeout(8000)
  p.on('pageerror',error=>console.error(error.message))
  p.on('console',e=>{if(e.type()==='error')console.error(e.text().slice(0,250))})
  await p.waitForSelector('#new').catch(async e=>{
   console.log(p.url(),await p.evaluate(()=>[document.body.innerText.slice(0,250),typeof pixelDesktop]))
   throw e
  })
  return {p,close,pid:child.pid}
 }catch(e){await close(); throw e}
}
module.exports={launch}
