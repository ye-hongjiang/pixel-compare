// Compare the actual window icon with the WebView2 page, including fractional DPI.
const {launch}=require('./webview.cjs')
const {execFileSync}=require('node:child_process')
const fs=require('node:fs')
const path=require('node:path')
const assert=require('node:assert/strict')

async function check(scale){
 const profile=fs.mkdtempSync(path.resolve('.build','windows-icon-'))
 const app=await launch(path.resolve(process.argv[2]),profile,scale?'--force-device-scale-factor='+scale:'')
 try{
  const page=app.p
  const actual=await page.evaluate(()=>devicePixelRatio)
  if(scale)assert.ok(Math.abs(actual-scale)<0.001)
  const hwnd=execFileSync('pwsh',['-NoProfile','-Command','(Get-Process -Id '+app.pid+').MainWindowHandle.ToInt64()'],
    {encoding:'utf8',windowsHide:true}).trim()
  const png=execFileSync('pwsh',['-NoProfile','-File',path.join(__dirname,'window-icon.ps1'),hwnd],
    {encoding:'utf8',windowsHide:true}).trim()
  const equal=await page.evaluate(async png=>{
   async function pixels(src){
    const image=new Image()
    image.src=src
    await image.decode()
    const canvas=document.createElement('canvas')
    canvas.width=image.width
    canvas.height=image.height
    const ctx=canvas.getContext('2d')
    ctx.drawImage(image,0,0)
    return ctx.getImageData(0,0,image.width,image.height).data
   }
   const a=await pixels(document.querySelector('link[rel=icon]').href)
   const b=await pixels('data:image/png;base64,'+png)
   return a.length===b.length&&a.every((v,i)=>v===b[i])
  },png)
  assert.ok(equal,'Window icon differs from page at '+actual)
  console.log('Window icon matches the favicon at '+actual)
 }finally{await app.close()}
}
;(async()=>{
 for(const scale of [null,1,1.25,1.5,1.75,2])await check(scale)
})().catch(error=>{console.error(error);process.exitCode=1})
