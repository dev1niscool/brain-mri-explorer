// Area weighted hemispherical visibility at each mesh vertex, for display lighting.
// Build with c++ -O3 -fPIC -shared -std=c++17 visibility.cpp -o visibility.so
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <vector>
struct Vec {
    float x, y, z;
    float dot(Vec b) const {return x*b.x+y*b.y+z*b.z;}
    Vec operator+(Vec b) const {return {x+b.x,y+b.y,z+b.z};}
    Vec operator-(Vec b) const {return {x-b.x,y-b.y,z-b.z};}
    Vec operator*(float f) const {return {x*f,y*f,z*f};}
    Vec cross(Vec b) const {return {y*b.z-z*b.y,z*b.x-x*b.z,x*b.y-y*b.x};}
};
extern "C" void visibility(int n, Vec* pos, Vec* norm, int nf, uint32_t* ix, float* result, int count) {
    Vec center={0,0,0};
    for(int i=0;i<n;i++) center=center+pos[i]*(1.f/n);
    float maxd=0;
    for(int i=0;i<n;i++){ Vec v=pos[i]-center; maxd=std::max(v.dot(v),maxd); }
    float radius=std::sqrt(maxd)+1.f;
    int N=std::min(480,std::max(130,(int)ceil(4*radius)));
    float scale=(N*.5f-3)/radius;
    std::vector<float> depth(N*N), tot(n);
    std::vector<Vec> pts(n);
    for(int s=0;s<count;s++){
        float z=(2.f*s+1)/count-1;
        float az=s*2.39996323;
        float r=std::sqrt(1-z*z);
        Vec forward={r*std::cos(az),r*std::sin(az),z};
        Vec right={-std::sin(az),std::cos(az),0};
        Vec up=forward.cross(right);
        std::fill(depth.begin(),depth.end(),-1000);
        for(int i=0;i<n;i++){
            Vec a=pos[i]-center;
            pts[i]={a.dot(right)*scale+N*.5f,a.dot(up)*scale+N*.5f,a.dot(forward)};
        }
        for(int i=0;i<nf;i++){
            Vec a=pts[ix[3*i]], b=pts[ix[3*i+1]], c=pts[ix[3*i+2]];
            Vec u=b-a,v=c-a;
            float area=u.x*v.y-u.y*v.x;
            if(area<.00001f)continue;
            int x1=std::ceil(std::min({a.x,b.x,c.x})),x2=std::max({a.x,b.x,c.x});
            int y1=std::ceil(std::min({a.y,b.y,c.y})),y2=std::max({a.y,b.y,c.y});
            float iz=1/area;
            for(int y=y1;y<=y2;y++) {
                float iB=(x1-a.x)*v.y-(y-a.y)*v.x;
                float iC=(y-a.y)*u.x-(x1-a.x)*u.y;
                for(int x=x1;x<=x2;x++,iB+=v.y,iC-=u.y) {
                    if(iB<0||iC<0||iB+iC>area)continue;
                    auto &d=depth[y*N+x];
                    d=std::max(d,a.z+(u.z*iB+v.z*iC)*iz);
                }
            }
        }
        for(int i=0;i<n;i++) {
            float cs=forward.dot(norm[i]);
            if(cs<0.001f)continue;
            const auto p=pts[i];
            int x=std::round(p.x),y=std::round(p.y);
            float delta=depth[y*N+x]-p.z;
            // Small bias for finite-pixel depth error at grazing angles.
            float bias=.7f/(scale * cs);
            float ambient=std::exp(-std::max(0.f,delta-bias)*1.75f);
            result[i]+=cs*ambient;
            tot[i]+=cs;
        }
    }
    for(int i=0;i<n;i++) result[i]/=std::max(tot[i],.00001f);
}
