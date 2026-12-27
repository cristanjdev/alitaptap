"""Sculpting kit for the park characters: smooth shapes blended into one skin, turned into a light
mesh with a skeleton, and written as a .glb. Needs numpy and scipy. See public/models/characters/README.md."""
import numpy as np
from scipy.ndimage import map_coordinates
V=lambda *a: np.array(a,float)
def rot(rx=0,ry=0,rz=0):
    a,b,c=np.radians([rx,ry,rz]); X=np.array([[1,0,0],[0,np.cos(a),-np.sin(a)],[0,np.sin(a),np.cos(a)]]); Y=np.array([[np.cos(b),0,np.sin(b)],[0,1,0],[-np.sin(b),0,np.cos(b)]]); Z=np.array([[np.cos(c),-np.sin(c),0],[np.sin(c),np.cos(c),0],[0,0,1]]); return Y@X@Z
L=lambda p: np.sqrt((p*p).sum(-1))
def ell(c,r,R=None):
    c=np.array(c,float); r=np.array(r if np.ndim(r) else (r,)*3,float)
    def f(p):
        q=p-c
        if R is not None: q=q@R
        k0=L(q/r); k1=L(q/(r*r)); return np.where(k1>1e-9,k0*(k0-1)/np.maximum(k1,1e-9),-r.min())
    return f
def cone(a,b,ra,rb):
    a,b=np.array(a,float),np.array(b,float); d=b-a; dd=max(d@d,1e-12)
    def f(p):
        t=np.clip(((p-a)@d)/dd,0,1); return L(p-a-t[...,None]*d)-(ra+(rb-ra)*t)
    return f
def smin(a,b,k):
    if k<=0: return np.minimum(a,b)
    h=np.maximum(k-np.abs(a-b),0)/k; return np.minimum(a,b)-h*h*h*k/6
def U(k,*fs):
    def f(p):
        o=fs[0](p)
        for g in fs[1:]: o=smin(o,g(p),k)
        return o
    return f
def cut(f,g,k=.01): return lambda p:-smin(-f(p),g(p),k)
def both(f,g,k=.01): return lambda p:-smin(-f(p),-g(p),k)
def grow(f,d): return lambda p:f(p)-d
def shell(f,t): return lambda p:np.abs(f(p))-t
def curve(pts,n=24):
    P=np.array(pts,float); P=np.vstack([2*P[0]-P[1],P,2*P[-1]-P[-2]]); o=[]
    m=len(P)-3
    for s in np.linspace(0,m-1e-6,n):
        i=int(s); t=s-i; a,b,c,d=P[i:i+4]; o.append(.5*((2*b)+(-a+c)*t+(2*a-5*b+4*c-d)*t*t+(-a+3*b-3*c+d)*t**3))
    return np.array(o)
def tube(pts,rs,n=18,k=0.):
    """A tapering tube through the points; pts may be (x,y,z), rs one radius for each."""
    C=curve(np.hstack([np.array(pts,float),np.array(rs,float)[:,None]]),n)
    def f(p):
        o=None
        for a,b in zip(C[:-1],C[1:]):
            d=cone(a[:3],b[:3],a[3],b[3])(p); o=d if o is None else smin(o,d,k)
        return o+k*.12
    return f
def torus(c,R,r,M=None):
    c=np.array(c,float)
    def f(p):
        q=p-c
        if M is not None: q=q@M
        return np.sqrt((np.sqrt(q[...,0]**2+q[...,2]**2)-R)**2+q[...,1]**2)-r
    return f
def box(c,b,r=.0,R=None):
    c,b=np.array(c,float),np.array(b,float)
    def f(p):
        q=p-c
        if R is not None: q=q@R
        q=np.abs(q)-(b-r); return L(np.maximum(q,0))+np.minimum(q.max(-1),0)-r
    return f
def mir(f): return lambda p:f(np.concatenate([np.abs(p[...,:1]),p[...,1:]],-1))
def flip(f): return lambda p:f(p*np.array([-1,1,1]))
def lathe(prof,c=(0,0,0),wave=None):
    """Turned shape from (radius,height) points going up; solid. wave(angle,height) adds folds to the radius."""
    P=curve([(r,y,0) for r,y in prof],48); ys=P[:,1]; rs=P[:,0]; c=np.array(c,float)
    def f(p):
        q=p-c; y=q[...,1]; r=np.hypot(q[...,0],q[...,2]); R=np.interp(y,ys,rs); s=np.interp(y,ys,np.abs(np.gradient(rs,ys)))
        if wave: R=R+wave(np.arctan2(q[...,0],q[...,2]),y)
        d=(r-R)/np.sqrt(1+s*s); return np.maximum(d,np.maximum(ys[0]-y,y-ys[-1]))
    return f
def at(f,o=(0,0,0),M=None,s=1.):
    o=np.array(o,float)
    def g(p):
        q=(p-o)/s
        if M is not None: q=q@M
        return f(q)*s
    return g
def front(f,x,y,z0=1.5,sgn=1):
    """Where the surface is, looking from the front."""
    z=z0
    for _ in range(90):
        d=float(f(np.array([[x,y,z]]))[0])
        if d<2e-4: break
        z-=sgn*d*.8
    return z
def noise(p,s,seed=0):
    r=np.random.default_rng(seed); o=0
    for _ in range(5):
        k=r.normal(size=3); k*=s*(.6+r.random()*.8)/np.linalg.norm(k); o=o+np.sin(p@k+r.random()*6.28)
    return o/5
def mesh(f,lo,hi,h,paint):
    lo=np.array(lo,float); n=np.ceil((np.array(hi)-lo)/h).astype(int)+1
    k=6; m=(n+k-2)//k+1; H=h*k   # a coarse look first, then only the blocks near the surface
    g=np.stack(np.meshgrid(*[lo[i]+H*np.arange(m[i]) for i in range(3)],indexing='ij'),-1); E=np.asarray(f(g.reshape(-1,3))).reshape(m); D=np.empty(tuple((m-1)*k+1),np.float32)
    mid=np.stack([E[tuple(slice(a,m[i]-1+a) for i,a in enumerate(o))] for o in np.ndindex(2,2,2)]); near=(np.abs(mid).min(0)<H*1.5)|((mid<0).any(0)&(mid>0).any(0)); far=np.where(mid[0]<0,-1.,1.)
    D[:-1,:-1,:-1]=np.repeat(np.repeat(np.repeat(far,k,0),k,1),k,2); D[-1]=D[:,-1]=1; D[:,:,-1]=1
    B=np.argwhere(near); off=np.stack(np.meshgrid(*[np.arange(k)]*3,indexing='ij'),-1).reshape(-1,3); n=(m-1)*k+1
    for i in range(0,len(B),1500):
        q=(B[i:i+1500,None]*k+off).reshape(-1,3); D[q[:,0],q[:,1],q[:,2]]=f(lo+q*h)
    S=D<0; O=np.zeros(tuple(n-1)+(3,),np.float32); N=np.zeros(tuple(n-1),np.int16)
    sl=lambda i,m:slice(i,m-1+i); base=np.indices(n-1)
    for a in range(3):
        b,c=[i for i in range(3) if i!=a]
        for u in (0,1):
            for v in (0,1):
                o0=[0,0,0]; o0[b]=u; o0[c]=v; o1=list(o0); o1[a]=1
                d0=D[tuple(sl(o0[i],n[i]) for i in range(3))]; d1=D[tuple(sl(o1[i],n[i]) for i in range(3))]; m=(d0<0)!=(d1<0)
                t=np.where(m,d0/np.where(d0==d1,1,d0-d1),0)
                for i in range(3): O[...,i]+=np.where(m,o0[i]+(t if i==a else 0),0)
                N+=m
    A=N>0; I=-np.ones(tuple(n-1),np.int64); I[A]=np.arange(A.sum()); vox=(O[A]/N[A][:,None])+np.argwhere(A); vs=lo+vox*h; F=[]
    for a in range(3):
        b,c=[(1,2),(2,0),(0,1)][a]
        s0=[slice(1,n[i]-1) for i in range(3)]; s0[a]=slice(0,n[a]-1); s1=list(s0); s1[a]=slice(1,n[a]); A0,A1=S[tuple(s0)],S[tuple(s1)]; m=A0!=A1; idx=np.argwhere(m)+np.array([x.start for x in s0])
        if not len(idx): continue
        e=np.eye(3,dtype=int); q=[I[tuple((idx-du*e[b]-dv*e[c]).T)] for du,dv in ((0,0),(1,0),(1,1),(0,1))]; w=A0[m]
        q=np.stack(q,1); q=np.where(w[:,None],q,q[:,::-1]); F+=[q[:,[0,1,2]],q[:,[0,2,3]]]
    F=np.concatenate(F); e=h*.7; G=np.stack([f(vs+e*np.eye(3)[i])-f(vs-e*np.eye(3)[i]) for i in range(3)],1); G/=np.maximum(np.linalg.norm(G,axis=1,keepdims=True),1e-9)
    vs=vs-G*np.clip(f(vs),-h,h)[:,None]
    # keep the winding facing out
    t=vs[F]; fn=np.cross(t[:,1]-t[:,0],t[:,2]-t[:,0]); bad=(fn*G[F].mean(1)).sum(1)<0; F[bad]=F[bad][:,::-1]
    C=paint(vs,G) if callable(paint) else np.tile(hexc(paint),(len(vs),1)); return vs,G,np.clip(C,0,1),F
hexc=lambda s:np.array([int(s[i:i+2],16)/255 for i in (1,3,5)])
def mix(a,b,t): a=hexc(a) if isinstance(a,str) else a; b=hexc(b) if isinstance(b,str) else b; t=np.asarray(t)[...,None]; return a*(1-t)+b*t
def step(a,b,x): t=np.clip((x-a)/(b-a),0,1); return t*t*(3-2*t)
def sweep(P,rs,sides=7):
    """A thin tube drawn point by point: a whisker, a mouth, an eyelid."""
    C=curve(np.hstack([np.array(P,float),np.array(rs,float)[:,None]]),max(6,len(P)*3)); c,r=C[:,:3],C[:,3]; T=np.gradient(c,axis=0); T/=np.linalg.norm(T,axis=1,keepdims=True)
    up=np.array([.31,.77,.55]); X=np.cross(T,up); X/=np.linalg.norm(X,axis=1,keepdims=True); Y=np.cross(T,X); a=np.arange(sides)*2*np.pi/sides; n=len(c)
    N=X[:,None]*np.cos(a)[None,:,None]+Y[:,None]*np.sin(a)[None,:,None]; v=c[:,None]+N*r[:,None,None]; i=np.arange(n-1)[:,None]*sides; j=np.arange(sides)[None]; k=(j+1)%sides
    F=np.concatenate([np.stack([i+j,i+sides+j,i+sides+k],-1).reshape(-1,3),np.stack([i+j,i+sides+k,i+k],-1).reshape(-1,3)]); v=v.reshape(-1,3); N=N.reshape(-1,3)
    t=v[F]; fn=np.cross(t[:,1]-t[:,0],t[:,2]-t[:,0]); bad=(fn*N[F].mean(1)).sum(1)<0; F[bad]=F[bad][:,::-1]; return v,N,F
def eye(head,x,y,rx,ry,iris,depth=.55,turn=1.,lid=.0046,white='#fbf8f2',dark='#150f12',seg=36):
    """An eye set in the head, drawn as rings so its colours have clean edges, and the line of its upper lid."""
    z=front(head,x,y); e=.01; nx=(front(head,x+e,y)-front(head,x-e,y))/(2*e); ny=(front(head,x,y+e)-front(head,x,y-e))/(2*e); Z=V(-nx*turn,-ny*turn,1); Z/=np.linalg.norm(Z); X=np.cross(V(0,1,0),Z); X/=np.linalg.norm(X); Y=np.cross(Z,X); c=V(x,y,z)-Z*rx*depth*.55; rz=rx*depth*1.15
    vs,ns,cs,fs=[],[],[],[]; o=0
    def disc(cx,cy,rings,lift):
        nonlocal o
        for d0,d1,col in rings:
            for d in (d0,d1):
                a=np.arange(seg)*2*np.pi/seg; u=cx+d*np.cos(a); v=cy+d*np.sin(a); w=np.sqrt(np.clip(1-u*u-v*v,0,1)); vs.append(c+(X*u[:,None]*rx+Y*v[:,None]*ry+Z*w[:,None]*rz)*lift); n=X*(u/rx)[:,None]+Y*(v/ry)[:,None]+Z*(w/rz)[:,None]; ns.append(n/np.linalg.norm(n,axis=1,keepdims=True)); cs.append(col(u,v) if callable(col) else np.tile(hexc(col),(seg,1)))
            j=np.arange(seg); k=(j+1)%seg; fs.append(np.concatenate([np.stack([o+j,o+seg+j,o+seg+k],1),np.stack([o+j,o+seg+k,o+k],1)])); o+=2*seg
    ir=lambda u,v:mix(iris[0],iris[1],step(.35,-.55,v)*.9)
    disc(0,0,[(0,.44,dark),(.44,.62,ir),(.62,.78,ir),(.78,.88,dark),(.88,.95,white),(.95,1.,white)],1.); disc(-.27,.34,[(0,.19,'#ffffff')],1.012); disc(.28,-.32,[(0,.09,'#fff6e0')],1.012)
    pts=[]; rs=[]
    for t in np.linspace(-1,1,9): pts.append(c+X*rx*1.03*t+Y*ry*np.sqrt(max(0,1-.93*t*t))*1.02+Z*rx*depth*.42); rs.append(lid*(.35+.65*(1-abs(t)**3)))
    return (np.concatenate(vs),np.concatenate(ns),np.concatenate(cs),np.concatenate(fs)),sweep(pts,rs),c
def seg_d(p,a,b):
    a,b=np.array(a,float),np.array(b,float); d=b-a; t=np.clip(((p-a)@d)/max(d@d,1e-12),0,1); return L(p-a-t[:,None]*d)
class Figure:
    """Parts gathered by material, each point tied to up to four bones, saved as one .glb."""
    def __init__(s,bones): s.bones=bones; s.names=[b[0] for b in bones]; s.groups={}
    def material(s,name,**m): s.groups[name]=(m,[])
    def add(s,group,part,bind):
        """bind: a bone's name, or a function giving {bone: weight} for the points."""
        v,n,c,F=part; W=np.zeros((len(v),len(s.names)))
        if isinstance(bind,str): W[:,s.names.index(bind)]=1
        else:
            for k,w in bind(v).items(): W[:,s.names.index(k)]+=w
        s.groups[group][1].append((v,n,np.clip(c,0,1),F,W)); return s
    def save(s,path):
        import json,struct
        J=dict(asset=dict(version='2.0',generator='alitaptap sculpt.py'),extensionsUsed=['KHR_mesh_quantization'],extensionsRequired=['KHR_mesh_quantization'],scene=0,scenes=[dict(nodes=[])],nodes=[],meshes=[],materials=[],skins=[],accessors=[],bufferViews=[],buffers=[]); buf=bytearray()
        def put(a,kind,ct,target=None,norm=False,mm=False,stride=0):
            while len(buf)%4: buf.append(0)
            v=dict(buffer=0,byteOffset=len(buf),byteLength=a.nbytes)
            if target: v['target']=target
            if stride: v['byteStride']=stride
            buf.extend(a.tobytes()); J['bufferViews'].append(v); x=dict(bufferView=len(J['bufferViews'])-1,componentType=ct,count=len(a),type=kind)
            if norm: x['normalized']=True
            if mm: x['min']=a.min(0).tolist(); x['max']=a.max(0).tolist()
            J['accessors'].append(x); return len(J['accessors'])-1
        at={n:np.array(p,float) for n,_,p in s.bones}
        for n,par,p in s.bones: J['nodes'].append(dict(name=n,translation=(at[n]-(at[par] if par else 0)).round(5).tolist()))
        for i,(n,par,p) in enumerate(s.bones):
            if par: J['nodes'][s.names.index(par)].setdefault('children',[]).append(i)
            else: J['scenes'][0]['nodes'].append(i)
        inv=np.tile(np.eye(4,dtype='<f4'),(len(s.bones),1,1)); inv[:,3,:3]=[-at[n] for n in s.names]; J['skins'].append(dict(joints=list(range(len(s.bones))),inverseBindMatrices=put(inv.reshape(len(inv),16),'MAT4',5126)))
        total=0
        for g,(m,parts) in s.groups.items():
            o=0; vv,nn,cc,ff,ww=[],[],[],[],[]
            for v,n,c,F,W in parts: vv.append(v); nn.append(n); cc.append(c); ff.append(F+o); ww.append(W); o+=len(v)
            v,n,c,F,W=map(np.concatenate,(vv,nn,cc,ff,ww)); total+=len(v); lin=np.where(c<=.04045,c/12.92,((c+.055)/1.055)**2.4); top=np.argsort(-W,1)[:,:4]; w=np.take_along_axis(W,top,1); w/=w.sum(1,keepdims=True); q=np.floor(w*255).astype(int); q[:,0]+=255-q.sum(1)
            pad=lambda a,x,t:np.hstack([a,np.full((len(a),1),x)]).astype(t); top=np.where(q>0,top,0)
            prim=dict(attributes=dict(POSITION=put(v.astype('<f4'),'VEC3',5126,34962,mm=True),NORMAL=put(np.hstack([np.round(n*127),np.zeros((len(n),1))]).astype('i1'),'VEC3',5120,34962,True,stride=4),COLOR_0=put(pad(np.round(lin*255),255,'u1'),'VEC4',5121,34962,True),JOINTS_0=put(top.astype('u1'),'VEC4',5121,34962),WEIGHTS_0=put(q.astype('u1'),'VEC4',5121,34962,True)),indices=put(F.reshape(-1).astype('<u2' if len(v)<65536 else '<u4'),'SCALAR',5123 if len(v)<65536 else 5125,34963),material=len(J['materials']))
            J['materials'].append(dict(name=g,pbrMetallicRoughness=dict(roughnessFactor=m.get('rough',.9),metallicFactor=m.get('metal',0)),**(dict(emissiveFactor=list(m['glow'])) if 'glow' in m else {}))); J['meshes'].append(dict(name=g,primitives=[prim])); J['nodes'].append(dict(name=g,mesh=len(J['meshes'])-1,skin=0)); J['scenes'][0]['nodes'].append(len(J['nodes'])-1); print(' ',g,len(v),'points',len(F),'faces')
        while len(buf)%4: buf.append(0)
        J['buffers'].append(dict(byteLength=len(buf))); j=json.dumps(J,separators=(',',':')).encode(); j+=b' '*(-len(j)%4)
        with open(path,'wb') as f: f.write(struct.pack('<III',0x46546C67,2,28+len(j)+len(buf))+struct.pack('<II',len(j),0x4E4F534A)+j+struct.pack('<II',len(buf),0x004E4942)+bytes(buf))
        print(path,total,'points',round((28+len(j)+len(buf))/1024),'KB')
