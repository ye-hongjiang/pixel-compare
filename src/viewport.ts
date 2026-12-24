// The spacer gives native scrollbars the logical size of the image. Only the
// visible rectangle needs a display canvas, even at 2000% on a 3840px image.
interface Picture {
    w:number
    h:number
    c:HTMLCanvasElement
    key:string
}
export class Viewport {
    private layer=Object.assign(document.createElement('div'),{width:0,height:0})
    private screen=document.createElement('canvas')
    private image?:Picture
    private last=''
    private scale=1
    private flip=0
    constructor(){
        this.layer.style.cssText='position:relative;overflow:hidden'
        this.screen.style.position='absolute'
        this.layer.append(this.screen)
    }
    mount(scroller:HTMLElement,image:Picture|undefined,scale:number,flip:number){
        if(!image?.c){
            this.image=undefined
            this.last=''
            if(scroller.firstChild)scroller.replaceChildren()
            this.screen.width=this.screen.height=0
            return
        }
        if(this.image!==image)this.last=''
        this.image=image
        this.scale=scale
        this.flip=flip
        this.layer.width=image.w
        this.layer.height=image.h
        this.layer.style.width=image.w*scale+'px'
        this.layer.style.height=image.h*scale+'px'
        if(scroller.firstChild!==this.layer)scroller.replaceChildren(this.layer)
    }
    paint(){
        const sc=this.layer.parentElement,im=this.image
        if(!sc||!im)return
        const x=sc.scrollLeft,y=sc.scrollTop,z=this.scale,dpr=devicePixelRatio
        const width=Math.min(sc.clientWidth,im.w*z-x),height=Math.min(sc.clientHeight,im.h*z-y)
        if(width<=0||height<=0)return
        const signature=[im.key,x,y,z,dpr,width,height,this.flip].join('/')
        if(this.last===signature)return
        this.last=signature
        const c=this.screen
        const w=Math.max(1,Math.round(width*dpr)),h=Math.max(1,Math.round(height*dpr))
        if(c.width!==w)c.width=w
        if(c.height!==h)c.height=h
        c.style.left=x+'px'
        c.style.top=y+'px'
        c.style.width=width+'px'
        c.style.height=height+'px'
        const g=c.getContext('2d')!
        const fx=this.flip&1,fy=this.flip&2
        g.setTransform(1,0,0,1,0,0)
        g.clearRect(0,0,w,h)
        g.imageSmoothingEnabled=z*dpr<1
        g.imageSmoothingQuality='high'
        g.setTransform(fx?-1:1,0,0,fy?-1:1,fx?w:0,fy?h:0)
        const u=width/z,v=height/z
        g.drawImage(im.c,fx?im.w-x/z-u:x/z,fy?im.h-y/z-v:y/z,u,v,0,0,w,h)
    }
}
