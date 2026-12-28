# Fine surface relief that repeats without a seam: weave, paint, plastic, leather, brushed steel, wool.
# python3 tiles.py   -> out/*_n.webp. Only needed when you want to change them: they are already in app/textures.js
from lib import *
R=np.random.default_rng(4)
def rnd(n,s,seed=0):   # periodic soft noise, unit variance
    a=gaussw(np.random.default_rng(seed).normal(size=(n,n)),s); return (a-a.mean())/a.std()
def stretch(n,sx,sy,seed=0):
    a=np.random.default_rng(seed).normal(size=(n,n)); fy=np.fft.fftfreq(n)[:,None]; fx=np.fft.rfftfreq(n)[None]
    a=np.fft.irfft2(np.fft.rfft2(a)*np.exp(-2*math.pi**2*((fx*sx)**2+(fy*sy)**2)),s=(n,n)); return (a-a.mean())/a.std()
def weave(n=512,t=32,seed=1):
    p=n/t; y,x=np.mgrid[0:n,0:n]+.5; r=np.random.default_rng(seed)
    x=x+stretch(n,1.5,40,seed+5)*.8; y=y+stretch(n,40,1.5,seed+6)*.8
    i=np.floor(x/p); j=np.floor(y/p); wi=1+r.normal(size=t)*.10; wj=1+r.normal(size=t)*.13; I=i.astype(int)%t; J=j.astype(int)%t
    prof=lambda d,w: np.sqrt(np.clip(1-(d/(.52*w))**2,0,1))
    a=prof(x/p-i-.5,wi[I])*(.58+.42*np.cos(math.pi*(y/p-.5-i))); b=prof(y/p-j-.5,wj[J])*(.58+.42*np.cos(math.pi*(x/p-.5-j)+math.pi))
    ply=np.sin((x*.9+y*1.1)*2*math.pi/(p*.5)*1.0)*.0
    return np.maximum(a,b)+rnd(n,.8,seed+9)*.035+ply
def cells(n,k,seed,jit=.85):   # distance to nearest and second-nearest scattered point (repeats)
    r=np.random.default_rng(seed); q=(np.stack(np.meshgrid(range(k),range(k)),-1)+.5+(r.random((k,k,2))-.5)*jit); y,x=(np.mgrid[0:n,0:n]+.5)*k/n; ci=np.floor(x).astype(int); cj=np.floor(y).astype(int); f1=np.full((n,n),9.); f2=f1.copy()
    for dj in (-2,-1,0,1,2):
        for di in (-2,-1,0,1,2):
            a=(ci+di); b=(cj+dj); c=q[b%k,a%k]; d=np.hypot(c[...,0]+(a-a%k)-x,c[...,1]+(b-b%k)-y); m=d<f1; f2=np.where(m,f1,np.minimum(f2,d)); f1=np.where(m,d,f1)
    return f1,f2
def leather(n=1024):
    f1,f2=cells(n,58,3); g1,g2=cells(n,121,8); e=np.clip((f2-f1)/.34,0,1); e=e*e*(3-2*e); s=np.clip((g2-g1)/.4,0,1)
    fold=np.abs(stretch(n,46,7,21)); fold2=np.abs(stretch(n,9,38,22)); crease=np.exp(-(fold/.10)**2)*.6*(rnd(n,60,2)>.1)+np.exp(-(fold2/.09)**2)*.4*(rnd(n,60,5)>.3)
    return gaussw(e*.75+s*.22+rnd(n,24,6)*.10-gaussw(crease,1.2)*.55,.8)
T={'weave_n':(weave(),4.2),'paint_n':(rnd(512,2.4,1)*.30+rnd(512,6,2)*.75+rnd(512,20,3)*1.2,.55),'grain_n':(np.tanh(rnd(256,1.1,4)*1.2)*.6+rnd(256,3,5)*.4,1.1),'leather_n':(leather(),3.4),'brush_n':(stretch(512,70,.7,6)*.6+stretch(512,24,1.6,7)*.4,.8)}
if __name__=='__main__':
    for k,(h,s) in T.items(): save(normal(h,s),f'{OUT}{k}.webp',92 if k!='grain_n' else 88)
