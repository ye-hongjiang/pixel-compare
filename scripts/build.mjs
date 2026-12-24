import {execFileSync} from 'node:child_process'
import webPath from './web-path.cjs'
import {readFileSync,writeFileSync,mkdirSync,readdirSync} from 'node:fs'
const read=path=>readFileSync(path,'utf8')
const revision=process.env.PIXEL_COMPARE_REVISION??execFileSync('bash',['scripts/revision.sh'],{encoding:'utf8'})
const [commit,updated,state]=revision.trim().split(' ')
const {version}=JSON.parse(read('desktop/package.json'))
const buildInfo={version,commit,updated,modified:state==='modified'}
const build=(name,...flags)=>execFileSync('esbuild',['src/'+name+'.ts','--bundle','--format=iife','--target=es2020','--minify',...flags],{encoding:'utf8'})
const glue=name=>'(()=>{'+read('.build/'+name+'.js')+'\nreturn createCore})()'
const binary=name=>readFileSync('.build/'+name+'.wasm').toString('base64')
const worker=`
const forceScalar=false;
async function bootCore(){
  const decode=data=>Uint8Array.from(atob(data),c=>c.charCodeAt(0));
  const vector=forceScalar?null:decode('${binary('simd')}');
  const useSimd=vector&&WebAssembly.validate(vector);
  const factory=useSimd?${glue('simd')}:${glue('scalar')};
  return factory({wasmBinary:useSimd?vector:decode('${binary('scalar')}')});
}
${build('worker')}`
const runtime='Emscripten · Copyright 2010–2022 The Emscripten Authors\n'+
    read('/usr/share/doc/emscripten/copyright').split('\nLicense: Expat\n').at(-1).split('\n\n')[0].replaceAll('\n .\n','\n\n')+
    '\n\n'+read('/usr/share/emscripten/system/lib/libc/musl/COPYRIGHT')
const notices=runtime+'\n\n'+readdirSync('.build/licenses').sort().map(name=>name+'\n'+read('.build/licenses/'+name)).join('\n\n')
const inline=text=>text.replace(/<\/script/gi,'<\\/script')
const fontFile='assets/fonts/CascadiaMono.woff2'
const fontUrl='data:font/woff2;base64,'+readFileSync(fontFile).toString('base64')
const fontLicense='Cascadia Mono\n'+read('assets/fonts/OFL.txt')
const favicon='data:image/svg+xml;base64,'+readFileSync('src/brand/favicon.svg').toString('base64')
const page=read('src/index.html').replace('../'+fontFile,fontUrl)
    .replaceAll('brand/favicon.svg',favicon)+
    '<script id="licenses" type="text/plain">'+inline(fontLicense+'\n\n'+notices)+'</script>\n'+
    '<script id="worker" type="text/plain">'+inline(worker)+'</script>\n'+
    '<script>'+inline(build('app','--define:BUILD_INFO='+JSON.stringify(buildInfo)))+'</script>\n</body></html>\n'
mkdirSync('dist',{recursive:true})
writeFileSync(webPath,page)
console.log(webPath,Buffer.byteLength(page),'bytes')
