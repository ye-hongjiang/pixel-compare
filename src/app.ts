import {outputKey,Mode,gridPixel,radius} from './protocol'
import {Viewport} from './viewport'
import {desktop,diskHandle,DiskImage} from './desktop'
import {canPick,canWatch,pickImages,droppedHandles,watchFile,ReadHandle} from './watch'
import {icon} from './icons'
import {drawCube,colors} from './brand/cube.mjs'
import {createClient} from './client'
import {defaults,historyStore} from './history'
const $=(id:string):any=>document.getElementById(id), fmt=n=>n.toLocaleString('en-US'), clamp=(v,l,h)=>Math.max(l,Math.min(h,v));
const panes:any[]=['left','right','diff'].map($), levels=[1,2,5,10,15,20,25,33,50,67,75,100,125,150,175,200,300,400,500,600,800,1000,1200,1500,1600,2000];
const make=<K extends keyof HTMLElementTagNameMap>(tag:K,txt?:any)=>{let e=document.createElement(tag);if(txt!==undefined)e.textContent=txt;return e};
const btn=(txt,fn)=>{let b=make('button',txt);b.onclick=fn;return b};
function cubeCanvas(size:number){
 const canvas=make('canvas')
 canvas.width=canvas.height=size
 const context=canvas.getContext('2d')
 drawCube(size,(k,x,y,w,h)=>{
  context.fillStyle=colors[k]
  context.fillRect(x,y,w,h)
 })
 return canvas
}
function updateBrandIcon(){
 const size=Math.max(5,Math.round(16*devicePixelRatio))
 const mark=cubeCanvas(size).toDataURL()
 desktop?.setIcon(mark)
 const favicon=document.querySelector<HTMLLinkElement>('link[rel=icon]')
 favicon.type='image/png'
 favicon.href=mark
 const img=document.querySelector<HTMLImageElement>('#appName img')
 // Round the layout box too, or fractional zoom can drop a column from the bitmap.
 img.style.width=img.style.height=size/devicePixelRatio+'px'
 img.src=mark
}
function followDisplayScale(){
 updateBrandIcon()
 matchMedia('(resolution: '+devicePixelRatio+'dppx)').addEventListener('change',()=>{
  if(s&&!home)draw();
  followDisplayScale()
 },{once:true})
}
followDisplayScale();
const windowControls=desktop?.windowControls
if(windowControls){
 $('windowMinimize').onclick=()=>windowControls.minimize()
 $('windowClose').onclick=()=>windowControls.close()
 const maximize=$('windowMaximize')
 maximize.onclick=()=>windowControls.toggleMaximize()
 windowControls.onMaximized(maximized=>{
  maximize.classList.toggle('maximized',maximized)
  maximize.title=maximized?'Restore':'Maximize'
  maximize.setAttribute('aria-label',maximize.title)
 })
 $('titlebar').hidden=false
}
for(const id of ['actual','fit','toggle','gray'] as const){
 let button=$(id);button.innerHTML=icon(id);button.setAttribute('aria-label',button.title)
}
let messageTimer;
function note(text){$('notice').textContent=text;$('notice').hidden=false;clearTimeout(messageTimer);messageTimer=setTimeout(()=>$('notice').hidden=true,3200)}
function dialog(title,body,choices?:[string,(()=>unknown)?][],heading:HTMLElement=make('h3',title)){
 let box=$('box');if(box.open)box.close();box.setAttribute('aria-label',title)
 box.replaceChildren(heading,typeof body==='string'?make('p',body):body);
 let line=make('div');line.className='actions';
 for(let [name,fn] of choices||[['OK']]){let b=btn(name,()=>{box.close();fn?.()});if(!line.children.length)b.className='primary';line.append(b)}
 box.append(line);box.showModal()
}
async function copy(text,button?){
 try{await (desktop?.copyText?desktop.copyText(text):navigator.clipboard.writeText(text))}
 catch{dialog('Copy',text);return}
 if(!button){note('Copied to clipboard');return}
 button.classList.add('copied');
 clearTimeout(button.copyTimer);
 button.copyTimer=setTimeout(()=>button.classList.remove('copied'),1200)
}
let tabs=[],s,home=true,focusSide=0,chosen=null,nextId=1
const historyLog=historyStore(note)
const {records,persist}=historyLog
function fresh(images=[null,null],opts={}){
 return {...structuredClone(defaults),...structuredClone(opts),images,uid:nextId++,load:0,buf:null,frames:{},epoch:0}
}
function canvas(w,h){let c=make('canvas');c.width=w;c.height=h;return c}
let sample=null,sampleCounter=0
const engine=createClient(receive,message=>dialog('Image engine',message))
function imageIds(t){return t.images.map(im=>im?.id||0)}
function locate(im,x,y){return im&&x>=0&&y>=0&&x<im.w&&y<im.h?4*(y*im.w+x):-1}
function matchesSample(){
 const point=s.pin||hover
 return point&&sample?.uid===s.uid&&sample.epoch===s.epoch&&sample.x===point[0]&&sample.y===point[1]
}
function sampleReady(){return matchesSample()&&!!sample.data&&!s.busy}
function dropViews(t){
 for(const im of t.images)if(im)im.c=null
 t.buf=null;t.frames={};t.stats=null
 panes.forEach((p,i)=>{if(t===s)views[i].mount(p.firstChild,undefined,1,0)})
}
function request(t){
 const {uid,mode,tol,gray,blend,flips}=t,ids=imageIds(t),current=t===s&&!home
 const epoch=++t.epoch
 const state={ids,flips,mode,tol,gray,blend}
 const have:Partial<Record<Mode,string>>={}
 for(const m of Object.keys(t.frames) as Mode[]){
  const frame=t.frames[m]
  // Never advertise a result the worker has already started overwriting.
  if(frame.key===outputKey(state,m))have[m]=frame.key
  else frame.key=''
 }
 t.busy=t.images.every(Boolean)&&!have[mode]
 if(!t.busy)t.buf=t.frames[mode]||null
 if(current){
  $('work').setAttribute('aria-busy',String(t.busy))
  $('diff').lastChild.firstChild.textContent=t.busy?'Comparing…':'Open two images to compare'
 }
 const originals=current&&t.images.some(im=>im&&!im.c)
 engine.send({kind:'request',current,uid,epoch,ids,flips,mode,tol,gray,blend,have,originals})
}
function receive(m){
 if(home||s?.uid!==m.uid)return
 if(m.kind==='sample'){
  if(m.token===sample?.token&&matchesSample()){sample.data=m.data;detail()}
  return
 }
 const original=m.kind==='original'
 if(!original&&m.epoch!==s.epoch)return
 if(m.kind==='stats'){s.stats=m.stats;return}
 const im=original?s.images.find(im=>im?.id===m.id):s.frames[m.mode]??={w:m.w,h:m.h}
 if(!im)return
 im.c??=canvas(im.w,im.h)
 im.c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(m.data),im.w,im.h),0,0)
 if(original){if(!s.busy||!s.buf)draw();return}
 im.key=m.key
 s.stats=m.stats
 if(m.mode===s.mode){
  s.busy=false;s.buf=im
  $('work').setAttribute('aria-busy','false')
  draw()
 }
}

function info(){
 if(!s.stats)return note('Open two images first.');
 const {total,minor,big,missing,cnt,max,ms}=s.stats,different=minor+big;
 const body=make('div'),lines=[];
 body.className='report';
 function group(title,rows,headers?){
  const section=make('section'),table=make('table');
  section.append(make('h4',title),table);body.append(section);
  lines.push(title);
  if(headers){
   const header=table.createTHead().insertRow();
   header.append(...headers.map(label=>make('th',label)));
   lines.push(headers.join('\t'))
  }
  const grid=table.createTBody();
  for(const row of rows){
   const tr=grid.insertRow();tr.append(...row.map(value=>make('td',value)));
   lines.push(row.join('\t'))
  }
  lines.push('')
 }
 group('Comparison Summary',[
  ['Total pixels',fmt(total)],['Identical',fmt(total-different)],
  ['Different',fmt(different)],['Difference ratio',(different*100/total).toFixed(4)+'%'],
  ['Non-overlap (included)',fmt(missing)]]);
 group('Tolerance · '+s.tol,[['Within tolerance',fmt(minor)],['Above tolerance',fmt(big)]]);
 group('Channel Differences',cnt.map((n,k)=>['RGBA'[k],fmt(n),max[k]]),['Channel','Pixels','Max |Δ|']);
 const time='Load '+s.load.toFixed(1)+' ms   ·   Compare '+ms.toFixed(1)+' ms';
 body.append(make('div',time));lines.push(time);
 if(s.images.some(im=>im.bits===16)){const warning='16-bit channels converted to 8-bit. Small differences may be lost.';body.append(make('p',warning));lines.push(warning)}
 if(s.pin&&sampleReady()){
  const text=pointText(s.pin);
  body.append(make('h4','Locked Pixel'),make('p',text));
  lines.push('','Locked Pixel',text)
 }
 dialog('Picture Compare Info',body,[['OK'],['Copy',()=>copy(lines.join('\n'))]])
}
let hover=null,drag=null,space=false;
function change(){queueRecord();request(s);draw()}
function fitSize(){
 if(!s.images.some(Boolean))return 100;
 let z=20;
 panes.forEach((el,i)=>{let im=i===2?s.buf:s.images[i];if(!im)return;
 z=Math.min(z,(el.clientWidth-12)/im.w,(el.clientHeight-12)/im.h)});
 return clamp(Math.floor(z*100*devicePixelRatio),1,2000)
}
function controls(){
 $('zoom').value=s.zoom;
 syncNumber($('zoomVal'),s.zoom);
 for(const [id,value] of [['fit',s.fit&&s.images.some(Boolean)],['gray',s.gray]]){
  $(id).classList.toggle('on',value);$(id).setAttribute('aria-pressed',String(value))
 }
 for(let m of ['Tol','Range','Blend']){$(m).classList.toggle('on',s.mode===m);$(m).setAttribute('aria-pressed',s.mode===m)}
 let blend=s.mode==='Blend';
 $('modeControls').hidden=s.mode==='Range';$('gray').hidden=blend;$('toggle').hidden=!blend;
 $('modeControls').classList.toggle('blending',blend);
 $('sliderName').textContent=blend?'Left':'Tolerance (Max |Δ|)';
 $('modeControls').title=blend?'':'Tolerance is the largest allowed absolute difference in any RGBA channel. A pixel is red if any channel exceeds it.';
 $('unit').hidden=$('rightWeight').hidden=!blend;
 $('param').dir=blend?'rtl':'ltr';
 const toleranceLabel='Tolerance, maximum absolute difference per RGBA channel';
 $('param').setAttribute('aria-label',blend?'Blend, left image weight':toleranceLabel);
 $('val').setAttribute('aria-label',blend?'Left image weight':toleranceLabel);
 $('param').max=$('val').max=blend?100:255;
 $('param').value=blend?s.blend:s.tol;
 $('param').setAttribute('aria-valuetext',blend?'Left '+s.blend+'%, right '+(100-s.blend)+'%':String(s.tol));
 syncNumber($('val'),blend?s.blend:s.tol);
 syncNumber($('rightVal'),100-s.blend)
}
function syncNumber(input,value){
 if(document.activeElement!==input)input.value=value
}
function worldCenter(){let a=s.images[0]||s.images[1];return [s.cx*(a?.w||1),s.cy*(a?.h||1)]}
const views=panes.map(()=>new Viewport())
function centerAll(except=-1){
 let [x,y]=worldCenter(),z=s.zoom/100/devicePixelRatio;
 panes.forEach((el,i)=>{
  if(i===except)return;
  let sc=el.firstChild;
  sc.scrollLeft=x*z-sc.clientWidth/2;sc.scrollTop=y*z-sc.clientHeight/2;
  sc.expected=[sc.scrollLeft,sc.scrollTop]
 })
 views.forEach(view=>view.paint())
}
function updateCenter(x,y){let a=s.images[0]||s.images[1];if(!a)return;s.cx=clamp(x/a.w,0,1);s.cy=clamp(y/a.h,0,1)}
// Use comparison coordinates, just as Pixel Details does. Only the canvas is flipped.
const pinLayers=panes.map(()=>{
 const layer=make('div'),mark=make('div');
 layer.className='pinLayer';layer.setAttribute('aria-hidden','true');
 mark.className='pixelMark';layer.append(mark);return layer
});
function updatePinMarkers(){
 const z=s.zoom/100/devicePixelRatio;
 pinLayers.forEach((layer,i)=>{
  const im=i===2?s.buf:s.images[i];
  if(!im?.c||!s.pin||!s.buf||locate(im,s.pin[0],s.pin[1])<0){layer.remove();return}
  const sc=panes[i].firstChild,mark=layer.firstChild as HTMLElement,[x,y]=s.pin;
  layer.style.width=sc.firstChild.style.width;
  layer.style.height=sc.firstChild.style.height;
  mark.style.left=((x+.5)/im.w*100)+'%';
  mark.style.top=((y+.5)/im.h*100)+'%';
  // Leave a visible opening even when one image pixel is smaller than a screen pixel.
  mark.style.width=mark.style.height=Math.max(9,z)+'px';
  if(layer.parentNode!==sc)sc.append(layer)
 })
}
function draw(){
 if(home)return;
 if(s.fit){s.zoom=fitSize();s.cx=s.cy=.5}
 let z=s.zoom/100/devicePixelRatio;
 panes.forEach((el,i)=>{
  let im=i===2?s.buf:s.images[i],sc=el.firstChild;sc.hidden=!im;el.lastChild.hidden=!!im;
  if(i===2&&im)sc.style.setProperty("--picture-width",im.w*z+"px")
  views[i].mount(sc,im,z,s.flips[i]||0)
 });
 updatePinMarkers();controls();centerAll();toolState();detail()
}
function layout(){
 let a='minmax(0,'+s.split+'fr) 4px minmax(0,'+(1-s.split)+'fr)';
 $('pair').style.gridTemplateColumns=$('top').style.gridTemplateColumns=a;
 $('field').style.gridTemplateRows='minmax(0,'+s.row+'fr) var(--split-height) minmax(0,'+(1-s.row)+'fr)'
}
function fit(){s.fit=true;draw();queueRecord()}
function zoom(z,i?,e?){
 let sc=panes[i??0].firstChild,old=s.zoom;
 s.fit=false;s.zoom=clamp(z,1,2000);
 if(e&&sc.firstChild){
  let b=sc.firstChild.getBoundingClientRect();
  let u=(e.clientX-b.left)*100*devicePixelRatio/old,t=(e.clientY-b.top)*100*devicePixelRatio/old;
  let el=panes[i],rect=el.getBoundingClientRect(),pad=parseFloat(getComputedStyle(el).paddingLeft);
  let rw=Math.min(rect.width-pad*2,sc.firstChild.width*s.zoom/100/devicePixelRatio);
  let rail=i===2?Math.min($('inspector').offsetWidth,Math.max(0,rect.width-2*pad-rw)):0;
  let centerX=i===0?rect.right-pad-rw/2:i===1?rect.left+pad+rw/2:rect.left+(rect.width-rail)/2;
  updateCenter(u-(e.clientX-centerX)*100*devicePixelRatio/s.zoom,t-(e.clientY-rect.top-rect.height/2)*100*devicePixelRatio/s.zoom)
 }
 draw();queueRecord()
}
function step(up,i?,e?){zoom((up?levels.find(v=>v>s.zoom):levels.slice().reverse().find(v=>v<s.zoom))??s.zoom,i,e)}
function hit(e,i){
 let c=panes[i].firstChild.firstChild;if(!c)return null;
 let b=c.getBoundingClientRect();
 if(e.clientX<b.left||e.clientX>=b.right||e.clientY<b.top||e.clientY>=b.bottom)return null;
 return [Math.floor((e.clientX-b.left)*c.width/b.width),Math.floor((e.clientY-b.top)*c.height/b.height)]
}
function pixel(i,x,y):Uint8Array|null{
 if(!sampleReady())return null
 return gridPixel(sample.data[i],x-sample.x,y-sample.y)
}
function hex(p:Uint8Array|null){return p?'#'+Array.from(p,v=>v.toString(16).padStart(2,'0')).join('').toUpperCase():'—'}
function detail(){
 const point=s.pin||hover;
 $('details').hidden=!point||!s.buf;
 $('lock').hidden=!s.pin||!s.buf;
 if($('details').hidden){$('inspector').scrollTop=0;return}
 // Keep the last sample visible until the worker has finished the new diff.
 if(s.busy)return;
 if(!sampleReady()){
  const [x,y]=point
  if(!matchesSample()){sample={x,y,uid:s.uid,epoch:s.epoch,token:++sampleCounter};engine.send({...sample,kind:'sample'})}
  return
 }
 let [x,y]=point,a=pixel(0,x,y),b=pixel(1,x,y),g=$('grid').getContext('2d');
 $('coords').textContent='('+x+', '+y+')';
 g.clearRect(0,0,220,64);
 for(let i=0;i<3;i++){
  for(let j=-radius;j<=radius;j++)for(let k=-radius;k<=radius;k++){
   let p=pixel(i,x+k,y+j),l=i*78+(radius+k)*9,t=(radius+j)*9;
   g.fillStyle=(k+j)&1?'#bbb':'#eee';g.fillRect(l,t,9,9);
   if(p){g.fillStyle=hex(p);g.fillRect(l,t,9,9)}
  }
  g.strokeStyle='white';g.strokeRect(i*78+26.5,26.5,10,10);g.strokeStyle='#111';g.strokeRect(i*78+27.5,27.5,8,8)
 }
 for(let k=0;k<4;k++){
  const delta=channelCells[2][k],d=a&&b?Math.abs(a[k]-b[k]):null;
  channelCells[0][k].textContent=a?.[k]??'—';
  channelCells[1][k].textContent=b?.[k]??'—';
  delta.textContent=d??'—';
  delta.classList.toggle('changed',d>0)
 }
 for(const [i,value] of [a,b].entries()){
  const {row,rgba,code,label}=pixelActions[i],enabled=!!s.pin&&!!value;
  const color=hex(value);
  if(!enabled||color!==label.textContent){
   rgba.classList.remove('copied');code.classList.remove('copied')
  }
  label.textContent=color;
  if(rgba.disabled===enabled)rgba.disabled=code.disabled=!enabled;
  row.classList.toggle('copyable',enabled)
 }
}
function copyColor(i,asHex){
 if(!s.pin||!s.buf)return;
 const value=pixel(i,s.pin[0],s.pin[1]);
 if(!value)return;
 const text=asHex?hex(value):'('+value.join(', ')+')';
 copy(text,asHex?pixelActions[i].code:pixelActions[i].rgba)
}
const pixelActions=[];
const channelCells=['Left','Right','|Δ|'].map((side,i)=>{
 const row=$('values').tBodies[0].insertRow();
 const heading=make('th');heading.scope='row';row.append(heading);
 if(i<2){
  const rgba=make('button',side),code=btn(side,()=>copyColor(i,true)),label=make('span');
  row.title='Copy '+side+' RGBA (R, G, B, A)';
  rgba.setAttribute('aria-label',row.title);
  row.onclick=()=>{if(!rgba.disabled)copyColor(i,false)};
  heading.append(rgba);
  label.id=i?'rightHex':'leftHex';
  code.title='Copy '+side+' Hex #RRGGBBAA';
  code.setAttribute('aria-label',code.title);
  code.append(label);$('hexValues').append(code);
  pixelActions.push({row,rgba,code,label})
 }else heading.textContent=side;
 return Array.from({length:4},()=>row.insertCell())
});
function copyPoint(){
 let p=s.pin;if(!p)return note('Click an image to lock a pixel first.');
 if(sampleReady())copy(pointText(p));else note('Waiting for pixel data.')
}
function pointText(p:[number,number]){
 let a=pixel(0,...p),b=pixel(1,...p);return 'Position: ('+p.join(', ')+')\nLeft: '+(a?'RGBA('+a.join(', ')+')':'—')+'\nRight: '+(b?'RGBA('+b.join(', ')+')':'—')+'\nDelta: '+(a&&b?Array.from(a,(n,i)=>Math.abs(n-b[i])).join(', '):'—')
}
// A pin is in comparison space. Moving it never changes the image alignment.
function lockPixel(point,reveal=false){
 if(!s.buf||!point)return;
 s.pin=point;
 if(reveal&&!s.fit){
  const z=s.zoom/100/devicePixelRatio;
  const [x,y]=point;
  const outside=panes.some((pane,i)=>{
   const sc=pane.firstChild,im=i===2?s.buf:s.images[i];
   if(locate(im,x,y)<0)return false;
   const px=(x+.5)*z-sc.scrollLeft,py=(y+.5)*z-sc.scrollTop;
   return px<0||py<0||px>=sc.clientWidth||py>=sc.clientHeight
  });
  if(outside){
   const a=s.images[0];
   s.cx=(x+.5)/a.w;s.cy=(y+.5)/a.h;centerAll()
  }
 }
 updatePinMarkers();detail();queueRecord()
}
function movePixel(key,step){
 const [x,y]=s.pin;
 // Use the union of the two rectangles, skipping empty space outside both images.
 const w=Math.max(...s.images.map(im=>y<im.h?im.w:0));
 const h=Math.max(...s.images.map(im=>x<im.w?im.h:0));
 const dx=key==='arrowleft'?-step:key==='arrowright'?step:0;
 const dy=key==='arrowup'?-step:key==='arrowdown'?step:0;
 lockPixel([clamp(x+dx,0,w-1),clamp(y+dy,0,h-1)],true)
}
function lockVisibleCenter(i){
 const sc=panes[i].firstChild,c=sc.firstChild;
 if(!c||!s.buf)return;
 const z=s.zoom/100/devicePixelRatio;
 const x=clamp(Math.floor((sc.scrollLeft+sc.clientWidth/2)/z),0,c.width-1);
 const y=clamp(Math.floor((sc.scrollTop+sc.clientHeight/2)/z),0,c.height-1);
 lockPixel([x,y])
}
function activate(i){
 focusSide=i;
 if(i<2)s.sourceSide=i;
 panes.forEach((p,j)=>{
  p.classList.toggle('active',j===s.sourceSide);
  if(j<2)$('path'+j).parentElement.parentElement.classList.toggle('source',j===s.sourceSide);
  p.classList.toggle('inspecting',j===2&&i===2)
 });
 toolState()
}
panes.forEach((el,i)=>{
 let sc:HTMLDivElement & {expected?:number[]}=make('div'),empty=make('div');sc.className='scroller';empty.className='empty';el.append(sc,empty);
 if(i<2){
  const side=i?'Right':'Left',hint=make('span');
  el.setAttribute('aria-label',side+' image pane. Press Ctrl+V to paste an image.');
  el.setAttribute('aria-keyshortcuts','Control+V');
  hint.append('Drop an image here, or click this pane',make('br'),'and press ',make('kbd','Ctrl+V'),' to paste an image.');
  empty.append(btn('Open '+side+' Image…',()=>browse(i)),hint)
 }
 else empty.append(make('span','Open two images to compare'));
 sc.onscroll=()=>{
  if(home||drag||!sc.firstChild||!sc.expected||Math.abs(sc.scrollLeft-sc.expected[0])<.8&&Math.abs(sc.scrollTop-sc.expected[1])<.8)return;
  let z=s.zoom/100/devicePixelRatio,[cx,cy]=worldCenter();
  updateCenter(sc.scrollWidth>sc.clientWidth?(sc.scrollLeft+sc.clientWidth/2)/z:cx,sc.scrollHeight>sc.clientHeight?(sc.scrollTop+sc.clientHeight/2)/z:cy);
  centerAll(i);queueRecord()
 };
 el.onfocus=()=>activate(i);
 el.onwheel=e=>{e.preventDefault();if(e.deltaY)step(e.deltaY<0,i,e)};
 el.onpointerdown=e=>{
  activate(i);if(e.button>1||e.target.tagName==='BUTTON'||e.target===sc)return;
  el.focus();e.preventDefault();el.setPointerCapture(e.pointerId);
  drag={i,x:e.clientX,y:e.clientY,center:worldCenter(),p:hit(e,i),pan:e.button===1||space}
 };
 el.onpointermove=e=>{
  if(!drag){hover=hit(e,i);if(!s.pin)detail();return}
  if(drag.i!==i)return;
  let dx=e.clientX-drag.x,dy=e.clientY-drag.y,z=s.zoom/100/devicePixelRatio;
  if(Math.abs(dx)+Math.abs(dy)>3)drag.moved=true;
  if(drag.moved&&!s.fit){
   let [x,y]=drag.center;
   updateCenter(x-dx/z,y-dy/z);centerAll();queueRecord()
  }
 };
 el.onpointerup=e=>{
  if(drag&&drag.i===i&&!drag.moved&&!drag.pan&&drag.p)lockPixel(drag.p)
  drag=null
 };
 el.onpointercancel=()=>drag=null;
 el.onpointerleave=()=>{hover=null;if(s&&!home&&!s.pin){detail()}};
 el.ondragover=e=>{e.preventDefault();el.classList.add('over')};el.ondragleave=()=>el.classList.remove('over');
 el.ondrop=e=>{e.preventDefault();el.classList.remove('over');dropFiles(e,i===2?0:i)}
});
for(let id of ['vert','horiz']){
 let v=id==='vert',node=$(id),grab;
 node.onpointerdown=e=>{
  if(e.button!==0)return;
  const r=node.getBoundingClientRect();
  grab=v?e.clientX-r.left:e.clientY-r.top;
  node.setPointerCapture(e.pointerId);e.preventDefault()
 };
 node.onpointermove=e=>{
  if(!node.hasPointerCapture(e.pointerId))return;
  const b=$('field').getBoundingClientRect();
  const available=v?b.width-node.offsetWidth:b.height-node.offsetHeight;
  if(available<=0)return;
  s[v?'split':'row']=clamp(((v?e.clientX-b.left:e.clientY-b.top)-grab)/available,.22,.78);
  layout();draw();queueRecord()
 };
 node.ondblclick=()=>{s[v?'split':'row']=.5;layout();draw();queueRecord()}
}
new ResizeObserver(()=>{if(s&&!home)draw()}).observe($('field'));
$('zoom').oninput=e=>zoom(+e.target.value);
function adjustParameter(value){
 const key=s.mode==='Blend'?'blend':'tol';
 if(s[key]===value)return;
 s[key]=value;controls();change()
}
$('param').oninput=e=>adjustParameter(+e.target.value);
for(const id of ['zoomVal','val','rightVal']){
 const input=$(id);
 const current=()=>id==='zoomVal'?s.zoom:id==='rightVal'?100-s.blend:s.mode==='Blend'?s.blend:s.tol;
 function apply(value){
  if(value===current())return;
  if(id==='zoomVal')zoom(value);
  else adjustParameter(id==='rightVal'?100-value:value)
 }
 function commit(){
  const n=input.valueAsNumber;
  if(Number.isFinite(n))apply(clamp(Math.round(n),+input.min,+input.max));
  input.value=current()
 }
 input.onfocus=()=>input.select();
 input.oninput=()=>{if(input.validity.valid&&Number.isInteger(input.valueAsNumber))apply(input.valueAsNumber)};
 input.onblur=commit;
 input.onkeydown=e=>{
  if(e.key==='Enter'){e.preventDefault();commit();panes[focusSide].focus({preventScroll:true})}
 };
 input.addEventListener('wheel',e=>{
  if(!e.deltaY)return;
  e.preventDefault();
  const value=clamp(current()-Math.sign(e.deltaY),+input.min,+input.max);
  input.value=value;apply(value)
 },{passive:false})
}
$('fit').onclick=fit;$('actual').onclick=()=>zoom(100);
$('gray').onclick=()=>{s.gray=!s.gray;change()};
$('toggle').onclick=()=>{s.blend=s.blend===100?0:100;change()};
function title(t){return t.name||t.images.map((im,i)=>im?.name||t.refs?.[i]?.name||'').filter(Boolean).join(' ↔ ')||'Picture Compare'}
function queueRecord(t=s){historyLog.queue(t)}
function flushRecord(t=s){historyLog.flush(t)}
function nameBox(title,initial,fn){
 let wrap=make('div'),input=make('input');input.type='text';input.value=initial;
 wrap.append(make('label','Session name'),input,make('p','Use / to group sessions, for example Vulkan/MSAA.'));
 dialog(title,wrap,[['OK',()=>input.value.trim()?fn(input.value.trim()):note('Enter a session name.')],['Cancel']]);
 input.select();input.onkeydown=e=>{if(e.key==='Enter')$('box').querySelector('button').click()}
}
function tabBar(){
 let bar=$('tabs');bar.replaceChildren();bar.hidden=home?!tabs.length:tabs.length<2;
 tabs.forEach((t,i)=>{
  let b=btn('',()=>show(t));b.classList.toggle('on',t===s&&!home);b.title=title(t);b.draggable=true;
  b.ondragstart=e=>e.dataTransfer.setData('text/tab',t.uid);
  b.ondragover=e=>e.preventDefault();b.ondrop=e=>{let old=tabs.findIndex(r=>r.uid===+e.dataTransfer.getData('text/tab'));if(old>=0){tabs.splice(i,0,tabs.splice(old,1)[0]);tabBar()}};
  let close=make('b','×');close.onclick=e=>{e.stopPropagation();closeTab(t)};
  b.onauxclick=e=>{if(e.button===1)closeTab(t)};b.append(make('span',title(t)),close);bar.append(b)
 });
 bar.append(btn('+',()=>show(fresh())));
 const caption=home?'Home':title(s)
 document.title=caption+' - Pixel Compare'
 if(windowControls)$('windowTitle').textContent=home?'':caption
}
function closeTab(t){
 if(t===s)stopWatching()
 flushRecord(t);engine.send({kind:'close',uid:t.uid});dropViews(t);
 let i=tabs.indexOf(t);tabs.splice(i,1);
 if(t!==s||home){if(t===s)s=null;tabBar();if(home)sessions();return}
 s=null;if(tabs.length)show(tabs[Math.max(0,i-1)]);else goHome()
}
function show(t,side=t.sourceSide??0){
 if(t!==s){flushRecord();if(s)dropViews(s);$('inspector').scrollTop=0}
 s=t;if(!tabs.includes(s))tabs.push(s);
 home=false;$('home').hidden=true;$('work').hidden=false;hover=null;
 tabBar();tools();layout();updateFiles();activate(side);request(t);draw()
 syncWatching()
}
function goHome(){
 stopWatching()
 flushRecord();home=true;engine.send({kind:'idle'});if(s)dropViews(s);$('work').hidden=true;$('home').hidden=false;tabBar();tools();sessions()
}
function restore(rec){
 const t=historyLog.reopen(rec,tabs)||fresh([null,null],rec)
 t.entry=rec;
 show(t);
 if(desktop){void reopenPaths(t,rec);return}
 if(t.images.some((im,i)=>!im&&rec.refs[i]?.key?.startsWith('clipboard:')))note('Click the missing image pane and press Ctrl+V to paste the image again.');
 else if(t.images.some((im,i)=>!im&&rec.refs[i]))note('Reselect local files using the folder buttons. The browser cannot reopen private paths.')
}
async function reopenPaths(t,rec){
 const originalQueue=t.queue
 const missing:string[]=[]
 const results=await Promise.all(rec.refs.map(async(ref,side)=>{
  if(!ref?.path){
   if(!t.images[side])missing.push((side?'Right':'Left')+': paste the clipboard image again.')
   return null
  }
  const handle=diskHandle(ref.path)
  try{return {side,handle,file:await handle.getFile()}}
  catch{missing.push('Cannot open '+ref.path);return null}
 }))
 if(home||s!==t||t.queue!==originalQueue)return
 const found=results.filter(Boolean)
 if(found.length){
  await openFiles(found.map(item=>item.file),found[0].side,false,found.map(item=>item.handle),undefined,true)
 }
 if(missing.length&&s===t&&!home)note(missing.join('\n'))
}
function sessionName(r){return r.name||r.refs.map(t=>t?.name).filter(Boolean).join(' ↔ ')}
function sessions(){
 $('namedGroup').hidden=!records.saved.length;
 let q=$('search').value.toLowerCase();
 for(let kind of ['saved','recent']){
  let list=$(kind);list.replaceChildren();
  let items=records[kind].filter(rec=>sessionName(rec).toLowerCase().includes(q));
  if(!items.length)list.append(make('p',q?'No matches':'No sessions yet'));
  let folders=new Map();
  function receive(node,path){
   node.ondragover=e=>{if(e.dataTransfer.types.includes('text/session'))e.preventDefault()};
   node.ondrop=e=>{
    let r=records.saved.find(t=>t.name===e.dataTransfer.getData('text/session'));
    if(!r||r.locked)return;
    e.preventDefault();e.stopPropagation();
    let dest=(path?path+'/':'')+r.name.split('/').pop();
    if(records.saved.some(t=>t.name===dest&&t!==r))return note('Name already in use.');
    r.name=dest;persist();sessions()
   }
  }
  if(kind==='saved')receive(list,'');
  for(let rec of items){
   let name=sessionName(rec),parent=list;
   if(kind==='saved'&&name.includes('/')){
    let path=name.slice(0,name.lastIndexOf('/'));name=name.slice(name.lastIndexOf('/')+1);
    if(!folders.has(path)){
     let dir=make('details');dir.open=true;dir.append(make('summary',path));list.append(dir);receive(dir,path);folders.set(path,dir)
    }
    parent=folders.get(path)
   }
   let entry=make('div');entry.className='entry';
   let b=btn('',()=>restore(rec));b.innerHTML=icon(rec.locked?'locked':'session');b.append(make('span',name));
   b.title=desktop?rec.refs.map(ref=>ref?.path||ref?.name).join('\n'):sessionName(rec);b.classList.toggle('on',chosen===rec);
   let more=btn('⋯',()=>sessionMenu(rec,more));more.className='more';more.title='Session actions';more.setAttribute('aria-label','Actions for '+sessionName(rec));more.setAttribute('aria-haspopup','menu');
   entry.oncontextmenu=e=>{e.preventDefault();sessionMenu(rec,more)};
   if(kind==='saved'&&!rec.locked){b.draggable=true;b.ondragstart=e=>e.dataTransfer.setData('text/session',rec.name)}
   entry.append(b,more);parent.append(entry)
  }
 }
 $('clear').disabled=!records.recent.length
}
function sessionMenu(r,anchor){
 let actions=$('menu');actions.className='';actions.replaceChildren();chosen=r;
 document.querySelectorAll('#treeBody .entry button.on').forEach(b=>b.classList.remove('on'));
 anchor.previousElementSibling.classList.add('on');
 actions.append(btn('Open',()=>restore(r)));
 function update(){persist();sessions()}
 function rename(name,dup){
  if(records.saved.some(t=>t.name===name))return note('A session with that name already exists.');
  if(dup){chosen={...structuredClone(r),name,locked:false};records.saved.push(chosen)}else{r.name=name;for(let t of tabs)if(t.entry===r)t.name=name;tabBar()}
  update()
 }
 let saved=records.saved.includes(r);
 if(saved&&!r.locked)actions.append(btn('Rename…',()=>nameBox('Rename Session',r.name,n=>rename(n,false))));
 if(saved)actions.append(btn('Duplicate…',()=>nameBox('Duplicate Session',r.name+' copy',n=>rename(n,true))));
 if(saved)actions.append(btn(r.locked?'Unlock':'Lock',()=>{r.locked=!r.locked;update()}));
 if(!r.locked)actions.append(btn('Delete',()=>dialog('Delete Session','Remove “'+sessionName(r)+'” from this list? Image files will be kept.',[['Delete',()=>{historyLog.remove(r);chosen=null;sessions()}],['Cancel']])));
 for(let item of actions.children){
  let run=item.onclick;item.onclick=()=>{actions.hidden=true;run()}
 }
 placeMenu(anchor)
}
$('search').oninput=sessions;
$('new').onclick=()=>show(fresh());
$('clear').onclick=()=>dialog('Clear History','Clear recent comparisons? This keeps your files and open tabs.',[['Clear',()=>{historyLog.remove();sessions()}],['Cancel']]);
$('home').ondragover=e=>e.preventDefault();$('home').ondrop=e=>{e.preventDefault();if(e.dataTransfer.files.length){show(fresh());dropFiles(e,0)}};
function download(blob,name){
 if(desktop)return desktop.exportPng(blob).catch(error=>note(error.message))
 let a=make('a');a.download=name;a.href=URL.createObjectURL(blob);a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1500)
}
desktop?.onDrop((paths,x,y)=>{
 const pane=document.elementFromPoint(x,y)?.closest('#left,#right,#diff,#home')
 if(pane&&!$('box').open)void openPaths(paths,pane.id==='right'?1:0)
})
async function openPaths(paths:string[],i:number){
 if(!paths.length)return
 if(paths.length>2)return note('Select one or two image files.')
 const tab=s,fromHome=home,handles=paths.map(diskHandle)
 try{
  const files=await Promise.all(handles.map(handle=>handle.getFile()))
  if(tab===s&&fromHome===home)openFiles(files,i,false,handles)
 }catch(error){note(error.message)}
}
let target=0;
async function browse(i){
 target=i
 if(desktop){
  try{await openPaths(await desktop.pick(),i)}catch(error){note(error.message)}
  return
 }
 if(!canPick)return $('pick').click()
 const tab=s,fromHome=home
 try{
  const handles=await pickImages()
  if(handles.length>2)return note('Select one or two image files.')
  const files=await Promise.all(handles.map(handle=>handle.getFile()))
  if(tab===s&&fromHome===home)openFiles(files,i,false,handles)
 }catch(error){
  if(error.name==='AbortError')return
  if(error.name==='SecurityError'||error.name==='NotSupportedError')return $('pick').click()
  note('Cannot read the selected file. Try selecting it again.')
 }
}
function dropFiles(e,i){
 const files=Array.from<File>(e.dataTransfer.files)
 if(!files.length||files.length>2)return openFiles(files,i)
 return openFiles(files,i,false,droppedHandles(e.dataTransfer))
}
$('pick').onchange=e=>{
 const files=[...e.target.files]
 openFiles(files,target)
 e.target.value=''
};
let clipboardNumber=0;
let watchers:(()=>void)[]=[]
function stopWatching(){
 for(const stop of watchers)stop()
 watchers=[]
}
function syncWatching(){
 stopWatching()
 if(!canWatch||!records.autoReload||home||document.hidden||s?.manualLoads)return
 const tab=s
 tab.images.forEach((im,side)=>{
  if(!im?.handle)return
  const handle=im.handle
  watchers.push(watchFile(im,async(file,active)=>{
   if(active()&&tab===s)await openFiles([file],side,false,[handle],active)
  },message=>note((side?'Right':'Left')+' · '+message)))
 })
}
function toggleAutoReload(){
 records.autoReload=!records.autoReload
 persist()
 syncWatching()
 toolState()
}
type Handles=(ReadHandle|null)[]
function openFiles(files:DiskImage[],i:number,fromClipboard=false,handles:Handles|Promise<Handles>=[],reload?:()=>boolean,restoring=false){
 if(!files.length)return
 if(files.length>2)return note('Select one or two image files.')
 if(home)show(fresh())
 const t=s
 if(!reload){
  stopWatching()
  t.manualLoads=(t.manualLoads||0)+1
 }
 const valid=()=>tabs.includes(t)&&(!reload||reload())
 const publish=historyLog.beginLoad(t,reload?'reload':restoring?'restore':'open')
 // Serialize commits per tab so a second file always sees the newly decoded opposite side.
 t.loading=(t.loading||0)+1
 toolState()
 t.queue=(t.queue||Promise.resolve()).then(async()=>{
  if(!valid())return
  const now=performance.now()
  const sources=await handles
  if(files.some(f=>f.size>256*1024*1024))throw Error('Not enough memory to open this file safely.')
  const inputs=await Promise.all(files.map(async(f,k)=>({
   data:await f.arrayBuffer(),side:files.length===2?k:i,stamp:f.lastModified,
   name:fromClipboard?'Clipboard Image '+(++clipboardNumber):f.name
  })))
  const images=await engine.load(t.uid,imageIds(t),inputs,valid)
  if(!images)return
  const center=reload&&t===s&&!home&&!t.fit?worldCenter():null
  if(reload)t.frames={}
  else dropViews(t)
  publish(()=>{
   inputs.forEach(({side,name,stamp},k)=>{
    const im=images[k]
    if(fromClipboard)im.key='clipboard:'+im.key
    const handle=sources.length===files.length?sources[k]:null
    t.images[side]={...im,name,handle,stamp,size:files[k].size,date:stamp?new Date(stamp).toLocaleString():'—'}
   })
   t.load=performance.now()-now
   if(center)updateCenter(center[0],center[1])
   if(!reload&&!restoring&&(fromClipboard||!t.refs)){t.fit=true;t.pin=null}
   if(t.images.every(Boolean)){
    delete t.refs
    if(t.pin&&!t.images.some(im=>locate(im,t.pin[0],t.pin[1])>=0))t.pin=null
   }
  })
  if(reload){
   if(s===t&&!home)updateFiles()
   request(t)
  }else if(s===t&&!home)show(t,files.length===1?i:t.sourceSide??0)
  else {request(t);tabBar()}
  if(home)sessions()
 }).catch(error=>{
  if(reload)throw error
  if(tabs.includes(t))dialog('Cannot open image',error.message+'\nThe previous images have been kept.')
 }).finally(()=>{
  t.loading--
  if(!reload){
   t.manualLoads--
   if(!t.manualLoads&&s===t)syncWatching()
  }
  if(s===t&&!home)toolState()
 })
 const result=t.queue
 // A failed automatic decode is retried by the watcher, not by the next queued input.
 if(reload)t.queue=result.catch(()=>{})
 return result
}

document.addEventListener('paste',async e=>{
 if(!(e.target instanceof HTMLElement))return
 if($('box').open||e.target.isContentEditable||e.target.closest?.('input,textarea'))return;
 const data=e.clipboardData;
 if(!data)return;
 if(!home&&focusSide===2)return note('Click the left or right image pane, then press Ctrl+V.');
 let image=[...data.items].find(item=>item.kind==='file'&&item.type.startsWith('image/'))?.getAsFile()
  ||[...data.files].find(file=>file.type.startsWith('image/'));
 if(!image&&e.isTrusted&&desktop?.pasteImage){
  e.preventDefault()
  const tab=s,side=focusSide,fromHome=home
  try{image=await desktop.pasteImage()||undefined}
  catch(error){return note(error.message)}
  if(tab!==s||side!==focusSide||home!==fromHome||$('box').open)return
 }
 if(!image){if(!home&&focusSide<2)note('No image on the clipboard.');return}
 $('notice').hidden=true;
 e.preventDefault();
 openFiles([image],home?0:focusSide,true)
});
function swap(){
 if(s.loading)return note('Please wait for loading to finish.');flushRecord();
 s.images.reverse();s.refs?.reverse();s.flips.reverse();
 let [b,a]=s.images;
 if(a&&b){s.cx=a.w*s.cx/b.w;s.cy=a.h*s.cy/b.h}
 s.blend=100-s.blend;show(s,1-s.sourceSide);historyLog.remember(s)
}
// The read-only field shows the complete filename on focus.
const pathMeasure=canvas(1,1).getContext('2d');
function compactPath(text,width){
 const fits=value=>pathMeasure.measureText(value).width<=width;
 if(fits(text))return text;
 const slash=text.includes('\\')?'\\':'/',parts=text.split(slash),name=parts.pop();
 if(parts.length){
  const root=parts[0]+slash;
  let tail=name;
  if(fits(root+'…'+slash+name)){
   let prefix=root;
   if(parts.length>2&&fits(root+parts[1]+slash+'…'+slash+name))prefix+=parts[1]+slash;
   for(let j=parts.length-1;j>1;j--){
    const next=parts[j]+slash+tail;
    if(!fits(prefix+'…'+slash+next))break;
    tail=next
   }
   return prefix+'…'+slash+tail
  }
  if(fits('…'+slash+name))return '…'+slash+name;
  if(fits(name))return name
 }
 // Even a filename alone may be too wide. Keep its extension and as much of both ends as fits.
 const chars=Array.from(name);
 let low=0,high=chars.length;
 const shorten=n=>{const end=Math.min(n,Math.max(5,Math.ceil(n/2)));return chars.slice(0,n-end).join('')+'…'+chars.slice(chars.length-end).join('')};
 while(low<high){
  const mid=Math.ceil((low+high)/2);
  if(fits(shorten(mid)))low=mid;else high=mid-1
 }
 return shorten(low)
}
function displayPath(p){
 if(document.activeElement===p||!p.clientWidth)return;
 const style=getComputedStyle(p);
 pathMeasure.font=style.fontSize+' '+style.fontFamily;
 p.value=compactPath(p.title,p.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight)-1)
}
const pathResize=new ResizeObserver(entries=>entries.forEach(e=>displayPath(e.target)));
function updateFiles(){
 s.images.forEach((im,i)=>{
  let ref=s.refs?.[i],p=$('path'+i);
  const full=im?.handle?.path||im?.name||ref?.path||ref?.name||'';
  if(document.activeElement!==p||p.title!==full){
   p.title=full;
   if(document.activeElement===p)p.value=full;else displayPath(p)
  }
  const info=$('info'+i);
  info.replaceChildren();
  if(im){
   const fields=[im.format,im.w+' × '+im.h+' × '+im.bits*im.channels+(im.bits===16?' → 8-bit/channel':''),fmt(im.size)+' bytes',im.date];
   for(const value of fields)info.append(make('span',value));
   info.title=fields.join('  ·  ')+'\nWidth × height × source bits per pixel'
  }else{
   info.title=info.textContent=ref?.key?.startsWith('clipboard:')?'Clipboard image unavailable — paste again with Ctrl+V':ref?'File unavailable — select it again':'No file selected'
  }
 })
}
for(let i=0;i<2;i++){
 let outer=make('div'),line=make('div'),p=make('input'),info=make('div'),pick=btn('',()=>browse(i));
 pick.innerHTML=icon('folder');pick.title='Open '+(i?'Right':'Left')+' Image';pick.setAttribute('aria-label',pick.title);
 outer.className='fileSide';line.className='path';info.className='info';info.id='info'+i;p.id='path'+i;p.placeholder=i?'Right image':'Left image';p.setAttribute('aria-label',p.placeholder);
 p.readOnly=true;
 p.onfocus=()=>{p.value=p.title;p.select();activate(i)};
 p.onblur=()=>displayPath(p);
 pathResize.observe(p);
 line.append(p,pick);outer.append(line,info);$('pair').append(outer);if(!i)$('pair').append(make('div'))
}
function setMode(m){if(!home&&s.mode!==m){s.mode=m;controls();change()}}
function flip(f){let i=s.sourceSide;if(s.images[i]){s.flips[i]^=f;change()}}
async function copyImage(side,save=false){
 const name=['left.png','right.png','difference.png'][side]
 try{
  const {data}=await engine.call({kind:'encode',side,uid:s.uid})
  const blob=new Blob([data],{type:'image/png'})
  if(save)return download(blob,name)
  try{
   if(desktop?.copyPng)await desktop.copyPng(blob)
   else await navigator.clipboard.write([new ClipboardItem({'image/png':blob})])
   note('Image copied.')
  }catch{
   dialog('Clipboard unavailable','Download a PNG instead?',[['Download',()=>download(blob,name)],['Cancel']])
  }
 }catch(error){note(error.message)}
}

declare const BUILD_INFO:{version:string,updated?:string,commit?:string,modified:boolean}
function about(){
 const {version,updated,commit,modified}=BUILD_INFO
 const platform=document.querySelector<HTMLMetaElement>('meta[name="pixel-compare-platform"]')?.content||'Web'
 const heading=make('div'),brand=make('div')
 const mark=cubeCanvas(Math.round((matchMedia('(max-width:460px)').matches?56:72)*devicePixelRatio))
 mark.setAttribute('aria-hidden','true')
 heading.className='aboutHeading'
 brand.append(make('h3','Pixel Compare'),make('p','Version '+version+'  ·  '+platform))
 heading.append(mark,brand)
 const rows=[
  ['Updated',updated||'Unavailable'],
  ['Commit',commit||'Unavailable']
 ]
 if(modified)rows.push(['Source','Local changes'])
 const details=make('dl')
 details.className='about'
 for(const [label,value] of rows)details.append(make('dt',label),make('dd',value))
 if(modified)details.lastElementChild.className='modified'
 const text=['Pixel Compare','Version: '+version,'Platform: '+platform,...rows.map(row=>row.join(': '))].join('\n')
 dialog('About Pixel Compare',details,[['OK'],['Copy info',()=>copy(text)]],heading)
}
function keyboardHelp(){
 const rows=[
  ['Ctrl+N / Ctrl+T','New Session'],
  ['Ctrl+O','Open images'],
  ['Ctrl+V','Paste an image into the selected pane'],
  ['Ctrl+W','Close Session'],
  ['Ctrl+Tab','Switch to the next tab'],
  ['Ctrl+1 / 2 / 3','Tolerance / Mismatch Range / Blend'],
  ['Ctrl+U','Swap sides'],
  ['Ctrl++ / Ctrl+−','Zoom in / out'],
  ['Ctrl+0','Actual size (1:1)'],
  ['Ctrl+9','Fit to window'],
  ['Mouse wheel','Zoom at the pointer'],
  ['Number fields','Type a value, use ↑ / ↓ or scroll to adjust'],
  ['Drag','Pan all three images'],
  ['Click','Lock and highlight the pixel in all panes'],
  ['Enter in a pane','Lock its center pixel'],
  ['Arrow keys','Move the locked pixel by 1 pixel'],
  ['Shift + arrows','Move the locked pixel by 10 pixels'],
  ['Click Left / Right row','Copy locked RGBA as (R, G, B, A)'],
  ['Click Hex value','Copy locked color as #RRGGBBAA'],
  ['Ctrl+C','Copy locked pixel details'],
  ['Esc','Release the locked pixel'],
  ['F1','Show keyboard and mouse controls']
 ];
 const body=make('div'),list=make('div'),table=make('table');
 list.className='shortcutList';table.className='shortcuts';
 const heading=table.createTHead().insertRow();
 for(const label of ['Shortcut / Mouse','Action']){
  const cell=make('th',label);cell.scope='col';heading.append(cell)
 }
 const content=table.createTBody();
 for(const [keys,action] of rows){
  const key=make('th',keys);key.scope='row';
  content.insertRow().append(key,make('td',action))
 }
 list.append(table);body.append(list,make('p',desktop?'Home reopens the current files at their saved paths.':'Some shortcuts are reserved by the browser.'),
  make('p','Auto Reload watches local files in the visible comparison. Clipboard images do not update.'));
 dialog('Keyboard & Mouse',body,[['OK'],['Licenses',()=>dialog('Licenses',make('pre',$('licenses').textContent))]])
}
function placeMenu(anchor){
 let el=$('menu'),r=anchor.getBoundingClientRect();el.hidden=false;
 el.style.left=Math.max(0,Math.min(r.left,innerWidth-el.offsetWidth))+'px';
 el.style.top=Math.max(0,Math.min(r.bottom,innerHeight-el.offsetHeight))+'px'
}
document.addEventListener('pointerdown',e=>{if(!$('menu').contains(e.target))$('menu').hidden=true});
function addTools(container,items){
 const bar=$(container);bar.replaceChildren();
 for(const item of items){
  if(!item){bar.append(make('i'));continue}
  const [id,label,action,title,asset=id]=item;
  const button=btn('',action);
  button.id=id;button.title=title||label;button.setAttribute('aria-label',button.title);
  button.innerHTML=icon(asset)
  button.append(make('span',label));bar.append(button)
 }
}
function toolState(){
 if(home)return;
 const comparing=!home&&!!s;
 const left=comparing&&!!s.images[0],right=comparing&&!!s.images[1],pair=comparing&&!!s.buf&&!s.busy&&!s.loading;
 const side=s?.sourceSide??0;
 const auto=$('AutoReload'),on=canWatch&&records.autoReload
 auto.disabled=!canWatch
 auto.classList.toggle('on',on)
 auto.setAttribute('aria-pressed',String(on))
 auto.setAttribute('aria-label','Auto Reload')
 const watched=s.images.map((im,i)=>im?.handle?(i?'Right':'Left'):null).filter(Boolean)
 auto.title=!canWatch?'Auto Reload unavailable in this browser or connection. Try Chrome with a local HTML file or HTTPS.'
  :!on?'Auto Reload is off. Click to watch authorized files.'
  :watched.length?'Auto Reload is on · '+watched.join(' and ')+'. Click to turn off.'
  :'Auto Reload is on. Open or drop a local file to watch it.'
 const enabled={CloseTab:comparing,CopyLeft:left,CopyRight:right,SaveDiff:pair,CopyDiff:pair,Info:pair,Swap:(left||right)&&!s.loading};
 for(const key of ['ZoomIn','ZoomOut','ActualSize','FitWindow'])enabled[key]=left||right;
 for(const [key,flag,dir] of [['FlipH',1,'Horizontally'],['FlipV',2,'Vertically']] as const){
  const button=$(key);
  enabled[key]=side?right:left;
  const active=!!(enabled[key]&&(s.flips[side]&flag));
  button.classList.toggle('on',active);button.setAttribute('aria-pressed',String(active));
  button.title='Flip '+(side?'Right':'Left')+' Image '+dir;button.setAttribute('aria-label',button.title)
 }
 for(const id of ['Tol','Range','Blend'])enabled[id]=comparing;
 for(const [id,on] of Object.entries(enabled))$(id).disabled=!on;
 $('FitWindow').classList.toggle('on',!!((left||right)&&s.fit));
 $('FitWindow').setAttribute('aria-pressed',String(!!((left||right)&&s.fit)));
 $('Home').classList.toggle('on',home)
}
function tools(){
 $('bar').hidden=home;
 const helpTools=[
  ['Help','Help',keyboardHelp,'Keyboard & Mouse (F1)'],
  ['About','About',about,'About Pixel Compare']
 ]
 if(home){
  addTools('nav',[
   ['Home','Home',goHome],null,
   ['NewCompare','New Session',()=>show(fresh()),'New Session (Ctrl+N)'],
   null,...helpTools
  ]);
  $('Home').classList.add('on');$('Home').setAttribute('aria-current','page');
  $('bar').replaceChildren();return
 }
 addTools('nav',[
  ['Home','Home',goHome],null,
  ['NewCompare','New Session',()=>show(fresh()),'New Session (Ctrl+N)'],
  ['CloseTab','Close Session',()=>closeTab(s),'Close Session (Ctrl+W)'],null,
  ['CopyLeft','Copy Left',()=>copyImage(0),'Copy Left Image'],
  ['CopyRight','Copy Right',()=>copyImage(1),'Copy Right Image'],
  ['CopyDiff','Copy Diff',()=>copyImage(2),'Copy Difference Image'],
  ['SaveDiff','Save Diff',()=>copyImage(2,true),'Save Difference As PNG'],null,
  ...helpTools
 ]);
 addTools('bar',[
  ['Tol','Tol',()=>setMode('Tol'),'Tolerance Mode (Ctrl+1)'],
  ['Range','Range',()=>setMode('Range'),'Mismatch Range Mode (Ctrl+2)'],
  ['Blend','Blend',()=>setMode('Blend'),'Blend Mode (Ctrl+3)'],null,
  ['Info','Compare Info',info,'Picture Compare Info'],null,
  ['Swap','Swap',swap,'Swap Sides (Ctrl+U)'],
  ['AutoReload','Auto Reload',toggleAutoReload],null,
  ['ZoomIn','Zoom In',()=>step(true),'Zoom In (Ctrl++)'],
  ['ZoomOut','Zoom Out',()=>step(false),'Zoom Out (Ctrl+−)'],
  ['ActualSize','1:1',()=>zoom(100),'Actual Size (Ctrl+0)','actual'],
  ['FitWindow','Fit',fit,'Fit to Window (Ctrl+9)','fit'],
  ['FlipH','Flip H',()=>flip(1)],['FlipV','Flip V',()=>flip(2)]
 ]);
 const modes=make('div');modes.id='modes';modes.setAttribute('role','group');modes.setAttribute('aria-label','Comparison mode');
 $('bar').prepend(modes);modes.append($('Tol'),$('Range'),$('Blend'));
 toolState()
}
window.onkeydown=e=>{
 if($('box').open)return;
 let key=e.key.toLowerCase(),ctrl=e.ctrlKey||e.metaKey;
 if(key==='f1'){e.preventDefault();keyboardHelp();return}
 if(key==='escape'){if(!$('menu').hidden){$('menu').hidden=true;return}if(s&&!home&&s.pin){s.pin=null;updatePinMarkers();toolState();detail();queueRecord()}return}
 if(e.target.tagName==='INPUT'&&e.target.type!=='range')return;
 if(ctrl&&key==='o'){e.preventDefault();browse(!home&&focusSide===1?1:0);return}
 if(ctrl&&['n','t'].includes(key)){e.preventDefault();show(fresh());return}
 if(home)return;
 if(!ctrl&&!e.altKey&&e.target.tagName!=='INPUT'){
  if(s.pin&&s.buf&&['arrowup','arrowdown','arrowleft','arrowright'].includes(key)){
   e.preventDefault();movePixel(key,e.shiftKey?10:1);return
  }
  if(key==='enter'&&panes.includes(e.target)){
   e.preventDefault();lockVisibleCenter(focusSide);return
  }
 }
 let actions={u:swap,w:()=>closeTab(s),c:copyPoint,'1':()=>setMode('Tol'),'2':()=>setMode('Range'),'3':()=>setMode('Blend'),'0':()=>zoom(100),'9':fit,'+':()=>step(true),'=':()=>step(true),'-':()=>step(false),tab:()=>show(tabs[(tabs.indexOf(s)+1)%tabs.length])};
 if(ctrl&&Object.hasOwn(actions,key)){e.preventDefault();actions[key]();return}
 if(key===' ')space=true;
};
window.onkeyup=e=>{if(e.key===' ')space=false};window.onblur=()=>{drag=null;space=false};
function flushTabs(){for(let t of tabs)flushRecord(t)}
if(desktop)window.addEventListener('beforeunload',flushTabs)
window.addEventListener('pagehide',()=>{stopWatching();flushTabs()});
window.addEventListener('pageshow',syncWatching);
document.addEventListener('visibilitychange',()=>{if(document.hidden)flushTabs();syncWatching()});
goHome()
