export type Mode='Tol'|'Range'|'Blend'
export const radius=3
const gridWidth=2*radius+1
export const gridPixels=gridWidth*gridWidth
export type PixelGrid={rgba:Uint8Array,valid:Uint8Array}
export function gridPixel(grid:PixelGrid,dx:number,dy:number){
    if(Math.abs(dx)>radius||Math.abs(dy)>radius)return null
    const index=(dy+radius)*gridWidth+dx+radius
    return grid.valid[index]?grid.rgba.subarray(index*4,index*4+4):null
}
export type RequestState = {uid:number, epoch:number, mode:Mode, tol:number, gray:boolean, blend:number,
    ids:number[], flips:number[], have:Partial<Record<Mode,string>>, originals:boolean}

export function outputKey(state:Pick<RequestState,'ids'|'flips'|'blend'|'tol'|'gray'>,mode:Mode){
    return [state.ids.join(','),state.flips.join(','),mode,
        mode==='Blend'?state.blend:mode==='Tol'?state.tol+':'+state.gray:''].join('/')
}
