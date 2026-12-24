#include <cstdio>
#include <cstdint>
#include <cstdlib>
#include <cstring>
#include <setjmp.h>
#include <emscripten/emscripten.h>
#include <png.h>
#include <jpeglib.h>

using Byte = uint8_t;
using U = uint32_t;
#define API extern "C" EMSCRIPTEN_KEEPALIVE

// One decoder per worker. Pointers returned by decode/encode are owned by the caller.
namespace {
struct Input {
    const Byte *bytes;
    size_t size;
    Byte *pixels;
    U w, h, bits, channels, format;
    const char *error;
};
Input in{};
bool create(U w,U h,U bits,U channels,U format) {
    if (!w || !h || w>3840 || h>3840) {
        in.error="Each dimension must be between 1 and 3840 pixels.";
        return false;
    }
    in.w=w; in.h=h; in.bits=bits; in.channels=channels; in.format=format;
    in.pixels=static_cast<Byte*>(malloc(w*h*4));
    if (!in.pixels) in.error="Not enough memory. Close another session and try again.";
    return in.pixels;
}

void pngRead(png_structp png, png_bytep out, png_size_t n) {
    if(n>in.size) png_error(png,"Truncated PNG");
    memcpy(out,in.bytes,n);
    in.bytes+=n; in.size-=n;
}
void failPng(png_structp p,png_const_charp){png_longjmp(p,1);}
void ignorePng(png_structp,png_const_charp){}
bool readPng(){
    png_structp p=png_create_read_struct(PNG_LIBPNG_VER_STRING,nullptr,failPng,ignorePng);
    if(!p)return false;
    png_infop info=png_create_info_struct(p);
    if(!info || setjmp(png_jmpbuf(p))){
        png_destroy_read_struct(&p,&info,nullptr);
        return false;
    }
    png_set_read_fn(p,nullptr,pngRead);
    png_set_chunk_malloc_max(p,8*1024*1024);
    png_set_keep_unknown_chunks(p,PNG_HANDLE_CHUNK_NEVER,nullptr,-1);
    png_read_info(p,info);
    U w=png_get_image_width(p,info), h=png_get_image_height(p,info);
    int type=png_get_color_type(p,info), bits=png_get_bit_depth(p,info);
    if(!create(w,h,bits,png_get_channels(p,info),1))png_error(p,"size");
    if (type==PNG_COLOR_TYPE_PALETTE)png_set_palette_to_rgb(p);
    if (type==PNG_COLOR_TYPE_GRAY && bits<8) png_set_expand_gray_1_2_4_to_8(p);
    if (type==PNG_COLOR_TYPE_GRAY || type==PNG_COLOR_TYPE_GRAY_ALPHA)png_set_gray_to_rgb(p);
    if(png_get_valid(p,info,PNG_INFO_tRNS)) png_set_tRNS_to_alpha(p);
    else if(!(type & PNG_COLOR_MASK_ALPHA))png_set_add_alpha(p,65535,PNG_FILLER_AFTER);
    if(bits==16)png_set_scale_16(p);
    png_set_interlace_handling(p);
    png_read_update_info(p,info);
    if (png_get_rowbytes(p,info)!=w*4)png_error(p,"row size");
    png_bytep rows[3840];
    for(U y=0;y<h;y++)rows[y]=in.pixels+4*w*y;
    png_read_image(p,rows);
    png_read_end(p,nullptr);
    png_destroy_read_struct(&p,&info,nullptr);
    return true;
}

struct JpegError {jpeg_error_mgr base; jmp_buf jump;};
void failJpeg(j_common_ptr j){longjmp(reinterpret_cast<JpegError*>(j->err)->jump,1);}
bool readJpeg(){
    static jpeg_decompress_struct j;
    JpegError err{};
    j={}; j.err=jpeg_std_error(&err.base); err.base.error_exit=failJpeg;
    if(setjmp(err.jump)){jpeg_destroy_decompress(&j);return false;}
    jpeg_create_decompress(&j);
    jpeg_mem_src(&j,in.bytes,in.size);
    jpeg_read_header(&j,TRUE);
    if(j.data_precision!=8 || !create(j.image_width,j.image_height,8,j.num_components,2)){
        jpeg_destroy_decompress(&j);return false;
    }
    const bool cmyk=j.jpeg_color_space==JCS_CMYK || j.jpeg_color_space==JCS_YCCK;
    j.out_color_space=cmyk?JCS_CMYK:JCS_EXT_RGBA;
    jpeg_start_decompress(&j);
    while(j.output_scanline<j.output_height){
        JSAMPROW row=in.pixels+j.output_scanline*in.w*4;
        if(!jpeg_read_scanlines(&j,&row,1))failJpeg(reinterpret_cast<j_common_ptr>(&j));
        if(cmyk)for(U x=0;x<4*in.w;x+=4){
            int k=j.saw_Adobe_marker?row[x+3]:255-row[x+3];
            for(int c=0;c<3;c++)row[x+c]=((j.saw_Adobe_marker?row[x+c]:255-row[x+c])*k+127)/255;
            row[x+3]=255;
        }
    }
    jpeg_finish_decompress(&j); jpeg_destroy_decompress(&j);
    return true;
}
U le16(const Byte *p){return p[0]|(p[1]<<8);}
U le32(const Byte *p){return le16(p)|(le16(p+2)<<16);}
bool readBmp(){
    auto p=in.bytes;
    U off=le32(p+10), header=le32(p+14), w=le32(p+18), rawH=le32(p+22);
    bool top=rawH>>31;
    U h=top?0u-rawH:rawH, bits=le16(p+28), comp=le32(p+30);
    if(header<40 || header>in.size-14 || off>in.size || off<14+header || le16(p+26)!=1)return false;
    if(!((comp==0 && (bits==8||bits==24||bits==32)) || (comp==3 && bits==32 && off>=66))){
        in.error="BMP supports uncompressed 8, 24, 32-bit or standard BGRA bitfields.";return false;
    }
    bool alpha=false;
    if(comp==3){
        if(le32(p+54)!=0xff0000 || le32(p+58)!=0xff00 || le32(p+62)!=255)return false;
        alpha=header>=56 && le32(p+66)==0xff000000;
    }
    if(!create(w,h,bits,1,3))return false;
    U stride=(w*bits+31)/32*4;
    if(stride*h>in.size-off)return false;
    for(U y=0;y<h;y++){
        auto row=p+off+(top?y:h-1-y)*stride;
        auto out=in.pixels+y*w*4;
        for(U x=0;x<w;x++,out+=4){
            auto src=row+x*(bits/8);
            if(bits==8){
                U pos=14+header+4*row[x];
                if(pos+4>off)return false;
                src=p+pos;
            }
            out[0]=src[2];out[1]=src[1];out[2]=src[0];out[3]=alpha?src[3]:255;
        }
    }
    return true;
}
}

API const char* last_error(){return in.error;}
API Byte* decode(const Byte *bytes,U size,U *meta){
    in={bytes,size};
    in.error="Invalid or unsupported image. Select a PNG, BMP or JPEG file.";
    bool ok=false;
    if(size>=24 && !png_sig_cmp(bytes,0,8))ok=readPng();
    else if(size>=3 && bytes[0]==255 && bytes[1]==216 && bytes[2]==255)ok=readJpeg();
    else if(size>=54 && bytes[0]=='B' && bytes[1]=='M')ok=readBmp();
    if(!ok){free(in.pixels);return nullptr;}
    meta[0]=in.w;meta[1]=in.h;meta[2]=in.bits;meta[3]=in.channels;meta[4]=in.format;
    return in.pixels;
}

// Use libpng directly so zero-alpha RGB is never lost to canvas premultiplication.
namespace {
struct Output {Byte* data; size_t used,capacity;};
void append(png_structp p,png_bytep chunk,png_size_t n){
    auto& o=*static_cast<Output*>(png_get_io_ptr(p));
    if(n>o.capacity-o.used)png_error(p,"overflow");
    memcpy(o.data+o.used,chunk,n);o.used+=n;
}
}
API U encode(const Byte* rgba,U w,U h,Byte* dst,U capacity){
    png_structp p=png_create_write_struct(PNG_LIBPNG_VER_STRING,nullptr,failPng,ignorePng);
    if(!p)return 0;
    png_infop info=png_create_info_struct(p);
    if(!info||setjmp(png_jmpbuf(p))){png_destroy_write_struct(&p,&info);return 0;}
    Output o{dst,0,capacity};
    png_set_write_fn(p,&o,append,nullptr);
    png_set_compression_level(p,2);
    png_set_IHDR(p,info,w,h,8,PNG_COLOR_TYPE_RGBA,PNG_INTERLACE_NONE,0,0);
    png_write_info(p,info);
    for(U y=0;y<h;y++)png_write_row(p,rgba+4*y*w);
    png_write_end(p,info);
    png_destroy_write_struct(&p,&info);
    return o.used;
}
