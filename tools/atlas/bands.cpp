// Orthographic offline raster of successive horizontal bands. Pack visible
// walls and the upper face of each layer so that a 2D canvas can stack them.
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <vector>
struct Vertex {
    float x, y, z, r, g, b;
};
extern "C" void bands(int width, int height, int count, int nf, uint32_t* indices,
                      Vertex* pts, float step, float sine, uint8_t* pixels) {
    const int wh=width*height;
    std::vector<float> depth(wh*count, -1e6);
    std::vector<uint8_t> fill(wh*count);
    float c=std::sqrt(1.f-sine*sine);
    for (int face=0; face<nf; face++) {
        Vertex a=pts[indices[3*face]], b=pts[indices[3*face+1]], d=pts[indices[3*face+2]];
        for(int walls=0;walls<=1;walls++){
            auto screen=[&](Vertex p){ return p.y*sine-(walls?p.z*c:0.f); };
            float ya=screen(a),yb=screen(b),yd=screen(d);
            float bx=b.x-a.x, dx=d.x-a.x, by=yb-ya, dy=yd-ya;
            float area=bx*dy-by*dx;
            if(std::abs(area)<1.e-6) continue;
            int xmin=std::ceil(std::min({a.x,b.x,d.x})), xmax=std::max({a.x,b.x,d.x});
            int ymin=std::ceil(std::min({ya,yb,yd})), ymax=std::max({ya,yb,yd});
            float inv=1/area;
            for (int y=ymin; y<=ymax; y++) for (int x=xmin; x<=xmax; x++) {
                float v=((x-a.x)*dy-(y-ya)*dx)*inv;
                float w=((y-ya)*bx-(x-a.x)*by)*inv;
                float u=1.f-v-w;
                if(u<0||v<0||w<0||x<0||x>=width) continue;
                float z=(u*a.z+v*b.z+w*d.z)/step;
                int j=std::clamp((int)z,0,count-1);
                int row=height/2+y+(walls?(int)std::round((j+1)*step*c):0);
                if(row<0||row>=height)continue;
                int k=j*wh+row*width+x;
                if(!walls){ fill[k]^=1;continue; }
                if (depth[k]>z)continue;
                depth[k]=z;
                float light=.95f+.075f*std::sin((z-j-.24f)*6.283f);
                auto color=[&](float x){return (uint8_t)std::clamp(light*x,0.f,255.f);};
                pixels[4*k]=color(a.r*u+b.r*v+d.r*w);
                pixels[4*k+1]=color(a.g*u+b.g*v+d.g*w);
                pixels[4*k+2]=color(a.b*u+b.b*v+d.b*w);
                pixels[4*k+3]=255;
            }
        }
    }
    // Carry the inside/outside parity to each next section.
    for (int k=0;k<count*wh;k++) {
        if(k>=wh)fill[k]^=fill[k-wh];
        if(!fill[k]||k>=(count-1)*wh)continue;
        uint8_t* p=pixels+4*k;
        p[0]=254; p[1]=173; p[2]=184; p[3]=255;
    }
}
