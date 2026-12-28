# Shared helpers for the surface pictures.
import math, os
import numpy as np
from PIL import Image, ImageOps
Image.MAX_IMAGE_PIXELS=None
try:
    import pillow_heif; pillow_heif.register_heif_opener()   # iPhone photos (.HEIC)
except ImportError: pass
HERE=os.path.dirname(os.path.abspath(__file__)); OUT=HERE+'/out/'; os.makedirs(OUT,exist_ok=True)
def load(p): return ImageOps.exif_transpose(Image.open(p)).convert('RGB')
def coeffs(src,dst):
    # maps dst(out) -> src(in): PIL perspective coefficients
    A=[];B=[]
    for (X,Y),(x,y) in zip(dst,src):
        A.append([X,Y,1,0,0,0,-x*X,-x*Y]);B.append(x)
        A.append([0,0,0,X,Y,1,-y*X,-y*Y]);B.append(y)
    return np.linalg.solve(np.array(A,float),np.array(B,float))
def warp(im,quad,w,h,ss=2):
    # quad: TL TR BR BL in image pixels -> w x h rectangle (supersampled)
    W,H=w*ss,h*ss
    c=coeffs(quad,[(0,0),(W,0),(W,H),(0,H)])
    out=im.transform((W,H),Image.PERSPECTIVE,tuple(c),Image.BICUBIC)
    return out.resize((w,h),Image.LANCZOS) if ss>1 else out
def srgb2lin(a): a=np.asarray(a,float)/255.; return np.where(a<=.04045,a/12.92,((a+.055)/1.055)**2.4)
def lin2srgb(a): a=np.clip(a,0,1); return (np.where(a<=.0031308,a*12.92,1.055*a**(1/2.4)-.055)*255+.5).astype(np.uint8)
def gauss(a,s):
    # wrap-free gaussian blur of a float array (reflect edges)
    r=int(max(1,round(3*s))); k=np.exp(-.5*(np.arange(-r,r+1)/s)**2); k/=k.sum()
    def ax(x,axis):
        x=np.moveaxis(x,axis,0); n=x.shape[0]; pad=np.pad(x,[(r,r)]+[(0,0)]*(x.ndim-1),mode='reflect' if n>r else 'edge')
        out=np.zeros_like(x,dtype=float)
        c=np.cumsum(np.zeros(1))
        for i,w in enumerate(k): out+=w*pad[i:i+n]
        return np.moveaxis(out,0,axis)
    return ax(ax(np.asarray(a,float),0),1)
def gaussw(a,s):
    # periodic gaussian blur via FFT (for tiles)
    a=np.asarray(a,float); h,w=a.shape[:2]; fy=np.fft.fftfreq(h)[:,None]; fx=np.fft.rfftfreq(w)[None]
    g=np.exp(-2*(math.pi*s)**2*(fx**2+fy**2))
    if a.ndim==2: return np.fft.irfft2(np.fft.rfft2(a)*g,s=(h,w))
    return np.stack([np.fft.irfft2(np.fft.rfft2(a[...,i])*g,s=(h,w)) for i in range(a.shape[2])],-1)
def normal(h,strength,wrap=True):
    # height (pixels units * strength) -> OpenGL normal map (green up)
    if wrap: dx=(np.roll(h,-1,1)-np.roll(h,1,1))/2; dy=(np.roll(h,-1,0)-np.roll(h,1,0))/2
    else: dy,dx=np.gradient(h)
    nx=-dx*strength; ny=dy*strength; nz=np.ones_like(h); l=np.sqrt(nx*nx+ny*ny+1)
    return ((np.stack([nx/l,ny/l,nz/l],-1)*.5+.5)*255+.5).clip(0,255).astype(np.uint8)
def save(a,p,q=90):
    im=a if isinstance(a,Image.Image) else Image.fromarray(np.asarray(a).astype(np.uint8))
    im.save(p,quality=q,**({'method':6} if p.endswith('webp') else {})); return p
def level(im,s,keep=0.0):   # even out light and shadow: divide by a heavy blur, in real (linear) light
    a=srgb2lin(im); L=a.mean(-1); k=max(1,int(s/6)); h,w=L.shape
    small=np.asarray(Image.fromarray(L.astype(np.float32)).resize((max(8,w//k),max(8,h//k)),Image.BOX)); b=gauss(small,s/k); b=np.asarray(Image.fromarray(b.astype(np.float32)).resize((w,h),Image.BICUBIC))
    return a/(b[...,None]*(1-keep)+L.mean()*keep+1e-6)*L.mean()
def seam(a,b):   # cheapest vertical cut through two overlapping strips (h, o, c): mask of where to show b
    e=((a-b)**2).sum(-1); h,o=e.shape; c=e.copy()
    for y in range(1,h):
        p=np.pad(c[y-1],1,constant_values=1e9); c[y]+=np.minimum(np.minimum(p[:-2],p[1:-1]),p[2:])
    x=int(c[-1].argmin()); m=np.zeros((h,o))
    for y in range(h-1,-1,-1):
        m[y,x:]=1
        if y: lo=max(0,x-1); x=lo+int(c[y-1][lo:x+2].argmin())
    return m
def tile(a,s,o,soft=2.0):   # (s+o)^2 patch -> s^2 tile whose edges meet, cut along the least visible line
    a=a[:s+o,:s+o]; m=seam(a[:,s:s+o],a[:,:o]); m=gauss(m,soft)[...,None]; t=a[:,:s].copy(); t[:,:o]=a[:,s:s+o]*(1-m)+a[:,:o]*m
    m=seam(t[s:s+o].transpose(1,0,2),t[:o].transpose(1,0,2)).T; m=gauss(m,soft)[...,None]; r=t[:s].copy(); r[:o]=t[s:s+o]*(1-m)+t[:o]*m; return r
def paint(a,hexcol,contrast=1.0,chroma=1.0):   # shift a levelled cloth to its true daylight colour, keeping its own small variations
    t=srgb2lin(np.array([[[int(hexcol[i:i+2],16) for i in (1,3,5)]]]))[0,0]; m=a.reshape(-1,3).mean(0); q=a/m; L=q.mean(-1,keepdims=True); q=(q/L)**chroma; return lin2srgb(np.clip(L**contrast*q*t,0,1))
