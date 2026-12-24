const z=require('node:zlib')
function int(n){const b=Buffer.alloc(4);b.writeUInt32BE(n);return b}
function chunk(tag,bytes){
 const data=Buffer.concat([Buffer.from(tag),bytes])
 return Buffer.concat([int(bytes.length),data,int(z.crc32(data))])
}
function png(name,w,h,values,depth=8){
 const head=Buffer.concat([int(w),int(h),Buffer.from([depth,6,0,0,0])])
 const stride=1+w*depth/2,raw=Buffer.alloc(stride*h)
 for(let i=0;i<h;i++)raw.fill(Buffer.from(values),i*stride+1,(i+1)*stride)
 return {name,mimeType:'image/png',buffer:Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),
   chunk('IHDR',head),chunk('IDAT',z.deflateSync(raw,{level:1})),chunk('IEND',Buffer.alloc(0))])}
}
function bmp(){
 const b=Buffer.alloc(58)
 b.write('BM');b.writeUInt32LE(58,2);b.writeUInt32LE(54,10);b.writeUInt32LE(40,14)
 b.writeUInt32LE(1,18);b.writeUInt32LE(1,22);b.writeUInt16LE(1,26);b.writeUInt16LE(24,28)
 b.set([3,2,1],54)
 return {name:'really-bmp.png',mimeType:'image/png',buffer:b}
}
module.exports={png,bmp}
