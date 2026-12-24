// Synthetic, warm-cache timings. End point is publication to the UI, not scan-out.
const {chromium}=require('playwright')
const {png}=require('./fixtures.cjs')
const {pathToFileURL}=require('node:url')
async function test(){
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH,headless:true})
 try{
  const page=await browser.newPage({viewport:{width:1920,height:1080}})
  await page.goto(pathToFileURL(require('../scripts/web-path.cjs')).href)
  await page.click('#NewCompare')
  await page.setInputFiles('#pick',[png('a',3840,2160,[0,1,2,0,12,23,34,255]),png('b',3840,2160,[4,94,55,90])])
  await page.waitForSelector('#Info:enabled')
  console.log(await page.evaluate(async()=>{
    const button=id=>document.getElementById(id)
    async function test(action){
      const timings=[]
      for(let i=1;i<=23;i++){
        const start=performance.now()
        action(i)
        if(button('Info').disabled)await new Promise(resolve=>{
          const observer=new MutationObserver(()=>{
            if(!button('Info').disabled){observer.disconnect();resolve()}
          })
          observer.observe(button('Info'),{attributes:true})
        })
        if(i>3)timings.push(performance.now()-start)
      }
      timings.sort((a,b)=>a-b)
      return {medianMs:+timings[10].toFixed(2),p95Ms:+timings[18].toFixed(2)}
    }
    function adjust(i){
      button('param').value=i
      button('param').dispatchEvent(new Event('input'))
    }
    const cached=await test(i=>button(['Tol','Range','Blend'][i%3]).click())
    const blend=await test(adjust)
    button('Tol').click()
    const tol=await test(adjust)
    return {cached,blend,tol}
  }))
 }finally{await browser.close()}
}
test().catch(e=>{console.error(e);process.exitCode=1})
