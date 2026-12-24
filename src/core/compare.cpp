#include <cstdint>
#include <algorithm>
#include <emscripten/emscripten.h>
#ifdef __wasm_simd128__
#include <wasm_simd128.h>
#endif
using U = uint32_t;
using Byte = uint8_t;
#define API extern "C" EMSCRIPTEN_KEEPALIVE

// Image, Job and Stats are private to the engine. Only pixel buffers cross to JS.
// Output coordinates always refer to the unshifted, top-left aligned comparison.
struct Image {
    const U *pixels;
    U w,h,flip;
    const U* at(U x,U y) const {
        if(x>=w||y>=h)return nullptr;
        return pixels+(flip&2?h-1-y:y)*w+(flip&1?w-1-x:x);
    }
};
struct Stats {
    U bins[256],counts[4],maximum[4],missing;
};
struct Job {
    Image a,b;
    Byte *diff,*gray;
    Stats stats;
};
// One allocation contains the job, two byte maps and the cached RGBA frames.
// Source dimensions have already been checked by the decoder.
constexpr U alignment=16;
API U job_bytes(U pixels,U frames){
    return sizeof(Job)+2*pixels+alignment-1+frames*pixels*sizeof(U);
}
API U* init_job(Job* j,U pixels){
    j->diff=reinterpret_cast<Byte*>(j+1);
    j->gray=j->diff+pixels;
    auto end=reinterpret_cast<uintptr_t>(j->gray+pixels);
    return reinterpret_cast<U*>((end+alignment-1)&~uintptr_t(alignment-1));
}
API void set_source(Job* j,U side,const U* pixels,U w,U h,U flip){
    (side?j->b:j->a)={pixels,w,h,flip};
}
// The histogram contains cumulative counts after finish().
API U count_through(const Job* j,U tolerance){return j->stats.bins[tolerance];}
API U missing_count(const Job* j){return j->stats.missing;}
API U channel_count(const Job* j,U channel){return j->stats.counts[channel];}
API U channel_max(const Job* j,U channel){return j->stats.maximum[channel];}
constexpr U red=0xff0000ff,green=0xff00ff00,yellow=0xff00ffff,white=0xffffffff;
static inline U mix(U a,U b,U weight){
    U color=0;
    for(U k=0;k<32;k+=8)
        color|=((((a>>k)&255)*weight+((b>>k)&255)*(100-weight)+50)/100)<<k;
    return color;
}
#ifdef __wasm_simd128__
// For 0 <= n <= 25550 the reciprocal error is under 0.006, less than
// the 0.01 gap between consecutive n/100 values. This division is exact.
static inline v128_t blend8(v128_t a,v128_t b,v128_t weight){
    auto n=wasm_i16x8_add(wasm_i16x8_mul(wasm_i16x8_sub(a,b),weight),
                          wasm_i16x8_mul(b,wasm_i16x8_splat(100)));
    n=wasm_i16x8_add(n,wasm_i16x8_splat(50));
    const auto multiplier=wasm_i16x8_splat(5243);
    auto lo=wasm_u32x4_shr(wasm_u32x4_extmul_low_u16x8(n,multiplier),19);
    auto hi=wasm_u32x4_shr(wasm_u32x4_extmul_high_u16x8(n,multiplier),19);
    return wasm_i16x8_narrow_i32x4(lo,hi);
}
#endif
static inline U light(U p){
    return ((p&255)+((p>>8)&255)+((p>>16)&255))>>2;
}
static inline void measure(Job& j,U i,U a,U b,U d){
    U largest=0;
    for(int k=0;k<4;k++){
        U value=(d>>(k*8))&255;
        j.stats.counts[k]+=value!=0;
        j.stats.maximum[k]=std::max(value,j.stats.maximum[k]);
        largest=std::max(largest,value);
    }
    j.stats.bins[largest]++;
    j.diff[i]=largest;
    // Approximation calibrated against the review fixture. Display only.
    j.gray[i]=std::max(96u,64+((light(a)+light(b))>>1));
}
API void analyze(Job* job,U first,U end){
    Job& j=*job;
    if(first==0)j.stats={};
    const U w=std::max(j.a.w,j.b.w);
    for(U y=first;y<end;y++){
        U overlap=y<std::min(j.a.h,j.b.h)?std::min(j.a.w,j.b.w):0;
        U present=std::max(y<j.a.h?j.a.w:0,y<j.b.h?j.b.w:0);
        j.stats.missing+=present-overlap;
        U x=0;
#ifdef __wasm_simd128__
        if(!((j.a.flip|j.b.flip)&1)){
            for(;x+4<=overlap;x+=4){
                const auto *a=j.a.at(x,y),*b=j.b.at(x,y);
                v128_t l=wasm_v128_load(a),r=wasm_v128_load(b);
                v128_t d=wasm_i8x16_sub(wasm_u8x16_max(l,r),wasm_u8x16_min(l,r));
                U i=y*w+x;
                measure(j,i,a[0],b[0],wasm_i32x4_extract_lane(d,0));
                measure(j,i+1,a[1],b[1],wasm_i32x4_extract_lane(d,1));
                measure(j,i+2,a[2],b[2],wasm_i32x4_extract_lane(d,2));
                measure(j,i+3,a[3],b[3],wasm_i32x4_extract_lane(d,3));
            }
        }
#endif
        for(;x<overlap;x++){
            U a=*j.a.at(x,y),b=*j.b.at(x,y),d=0;
            for(int k=0;k<32;k+=8)
                d|=U(std::abs(int((a>>k)&255)-int((b>>k)&255)))<<k;
            measure(j,y*w+x,a,b,d);
        }
        // Gray values 0 and 1 are reserved for outside and one-sided regions.
        for(;x<w;x++){j.gray[y*w+x]=x<present;j.diff[y*w+x]=0;}
    }
}
API void finish(Job* j){
    for(int k=1;k<256;k++)j->stats.bins[k]+=j->stats.bins[k-1];
}
API void render(Job* j,U *out,U first,U end,U mode,U param,U useGray){
    const U w=std::max(j->a.w,j->b.w);
    for(U y=first;y<end;y++){
        const U n=y<std::min(j->a.h,j->b.h)?std::min(j->a.w,j->b.w):0;
        U i=y*w,x=0;
        if(mode==2){
#ifdef __wasm_simd128__
            if(!((j->a.flip|j->b.flip)&1)){
                const auto weight=wasm_i16x8_splat(param);
                for(;x+4<=n;x+=4,i+=4){
                    auto a=wasm_v128_load(j->a.at(x,y)),b=wasm_v128_load(j->b.at(x,y));
                    auto lo=blend8(wasm_u16x8_extend_low_u8x16(a),wasm_u16x8_extend_low_u8x16(b),weight);
                    auto hi=blend8(wasm_u16x8_extend_high_u8x16(a),wasm_u16x8_extend_high_u8x16(b),weight);
                    wasm_v128_store(out+i,wasm_u8x16_narrow_i16x8(lo,hi));
                }
            }
#endif
            for(;x<n;x++,i++)out[i]=mix(*j->a.at(x,y),*j->b.at(x,y),param);
        }else{
#ifdef __wasm_simd128__
            for(;x+4<=n;x+=4,i+=4){
                auto expand=[](const Byte* p){
                    auto b=wasm_v128_load32_zero(p);
                    return wasm_i8x16_shuffle(b,b,0,0,0,0,1,1,1,1,2,2,2,2,3,3,3,3);
                };
                v128_t d=expand(j->diff+i),color;
                if(mode==1)color=wasm_v128_and(d,wasm_i32x4_splat(yellow));
                else {
                    auto mask=wasm_v128_bitselect(wasm_i32x4_splat(red),wasm_i32x4_splat(0xffff0000),
                                                 wasm_u8x16_gt(d,wasm_i8x16_splat(param)));
                    mask=wasm_v128_or(mask,wasm_i8x16_eq(d,wasm_i8x16_splat(0)));
                    color=useGray?wasm_v128_and(mask,expand(j->gray+i)):mask;
                }
                wasm_v128_store(out+i,wasm_v128_or(color,wasm_i32x4_splat(0xff000000)));
            }
#endif
            for(;x<n;x++,i++){
                U d=j->diff[i],g=useGray?j->gray[i]:255;
                out[i]=0xff000000|(mode==1?d*257:!d?g*0x10101:d>param?g:g<<16);
            }
        }
        for(;x<w;x++,i++)out[i]=j->gray[i]?(mode==1?yellow:0xff3232ff):0;
    }
}
API void sample(const U* src,U w,U h,U flip,int x,int y,int radius,U* pixels,Byte* valid){
    Image im{src,w,h,flip};
    for(int v=-radius,k=0;v<=radius;v++)for(int u=-radius;u<=radius;u++,k++){
        auto ptr=im.at(x+u,y+v);valid[k]=ptr!=nullptr;pixels[k]=ptr?*ptr:0;
    }
}
API void orient(const U* src,U w,U h,U flip,U* dst){
    Image im{src,w,h,flip};
    for(U y=0;y<h;y++)for(U x=0;x<w;x++)*dst++=*im.at(x,y);
}
