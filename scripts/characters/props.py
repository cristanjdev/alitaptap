"""Pieces the characters share: cloth, hats, lanterns, hands, faces, and how a skin follows its bones."""
from sculpt import *

def near(p, d, k=.013):
    """Each point follows the bones it is nearest to. d: {bone: distance}."""
    D=np.stack(list(d.values()),1); W=np.exp(-(D-D.min(1,keepdims=True))/k); return {b:W[:,i] for i,b in enumerate(d)}
def flat(part,c): return (part[0],part[1],np.tile(hexc(c),(len(part[0]),1)),part[-1])
def grid(P,closed,out,colour):
    """A sheet of points (rows, columns) as a mesh; out says which way is outside."""
    n,m=P.shape[:2]; di=np.gradient(P,axis=0); dj=(np.roll(P,-1,1)-np.roll(P,1,1)) if closed else np.gradient(P,axis=1); N=np.cross(di,dj); N/=np.maximum(np.linalg.norm(N,axis=2,keepdims=True),1e-9)
    if (N*(P-out)).sum()<0: N=-N
    i,j=np.meshgrid(np.arange(n-1),np.arange(m if closed else m-1),indexing='ij'); k=(j+1)%m; a,b,c,d=[x.ravel() for x in (i*m+j,(i+1)*m+j,(i+1)*m+k,i*m+k)]; F=np.concatenate([np.stack([a,b,c],1),np.stack([a,c,d],1)]); v=P.reshape(-1,3); q=N.reshape(-1,3)
    t=v[F]; fn=np.cross(t[:,1]-t[:,0],t[:,2]-t[:,0]); bad=(fn*q[F].mean(1)).sum(1)<0; F[bad]=F[bad][:,::-1]; return v,q,F
def cloth(prof,rows,cols,paint,wave=None,opening=None,thick=.011,shape=None):
    """Cloth, a hat or a skirt turned round the middle from (radius, height) points. wave(angle, height) adds
    folds, opening(height) is how far it stands open at the front. It has an inside and closed edges."""
    C=curve([(r,y,0) for r,y in prof],rows); r,y=C[:,0],C[:,1]; ang=np.arange(cols)/(cols if opening is None else cols-1)
    A=np.tile(ang*2*np.pi,(rows,1)) if opening is None else np.stack([o+ang*(2*np.pi-2*o) for o in opening(y)]); Y=np.tile(y[:,None],(1,cols)); R=r[:,None]+(wave(A,Y) if wave else 0)
    P=np.stack([R*np.sin(A),Y,R*np.cos(A)],-1); mid=np.stack([0*Y,Y-.02,0*Y],-1)
    if shape is not None: P=shape(P); mid=shape(mid)
    v,n,F=grid(P,opening is None,mid,None); row=np.repeat(np.arange(rows),cols); col=np.tile(np.arange(cols),rows); c=paint(v,n,A.ravel(),row,col) if callable(paint) else np.tile(hexc(paint),(len(v),1))
    if not thick: return v,n,c,F
    k=len(v); v2=v-n*thick; idx=lambda i,j:i*cols+j%cols; E=[]
    for i in (0,rows-1):
        for j in range(cols if opening is None else cols-1): E+=[(idx(i,j),idx(i,j+1),k+idx(i,j+1)),(idx(i,j),k+idx(i,j+1),k+idx(i,j))]
    if opening is not None:
        for j in (0,cols-1):
            for i in range(rows-1): E+=[(idx(i,j),idx(i+1,j),k+idx(i+1,j)),(idx(i,j),k+idx(i+1,j),k+idx(i,j))]
    E=np.array(E); E=np.concatenate([E,E[:,::-1]]); return np.concatenate([v,v2]),np.concatenate([n,-n]),np.concatenate([c,c*.72]),np.concatenate([F,F[:,::-1]+k,E])
def ball(c,r,colour,M=None,seg=18,rows=11):
    a=np.arange(seg)*2*np.pi/seg; b=np.linspace(-np.pi/2,np.pi/2,rows); d=np.stack([np.cos(b)[:,None]*np.sin(a),np.tile(np.sin(b)[:,None],(1,seg)),np.cos(b)[:,None]*np.cos(a)],-1); r=np.array(r if np.ndim(r) else (r,)*3,float); M=np.eye(3) if M is None else M; P=(d*r)@M.T; N=(d/r)@M.T; N/=np.linalg.norm(N,axis=2,keepdims=True); v,_,F=grid(P,True,np.zeros(3),None); n=N.reshape(-1,3); return v+np.array(c,float),n,np.tile(hexc(colour),(len(v),1)),F
def ring(c,R,r,colour,M=None,seg=22,sides=7,squash=1.):
    a=np.arange(seg+1)*2*np.pi/seg; b=np.arange(sides)*2*np.pi/sides; w=np.stack([np.cos(b)*0,np.sin(b),np.cos(b)],-1); P=np.stack([(R+r*np.cos(b)[None])*np.sin(a)[:,None],np.tile(r*np.sin(b),(seg+1,1)),(R+r*np.cos(b)[None])*np.cos(a)[:,None]*squash],-1); N=np.stack([np.cos(b)[None]*np.sin(a)[:,None],np.tile(np.sin(b),(seg+1,1)),np.cos(b)[None]*np.cos(a)[:,None]],-1); M=np.eye(3) if M is None else M
    v,_,F=grid(P,True,np.stack([R*np.sin(a),0*a,R*np.cos(a)*squash],-1)[:,None],None); n=(N@M.T).reshape(-1,3); v=v@M.T+np.array(c,float); t=v[F]; fn=np.cross(t[:,1]-t[:,0],t[:,2]-t[:,0]); bad=(fn*n[F].mean(1)).sum(1)<0; F[bad]=F[bad][:,::-1]; return v,n,np.tile(hexc(colour),(len(v),1)),F
def block(c,b,colour,M=None):
    v,n,F=[],[],[]; M=np.eye(3) if M is None else M
    for a in range(3):
        for s in (1,-1):
            e=np.zeros(3); e[a]=s; u=np.roll(np.abs(e),1); w=np.roll(np.abs(e),2); o=len(v); v+=[(e+u*p+w*q)*b for p,q in ((-1,-1),(1,-1),(1,1),(-1,1))]; n+=[e]*4; F+=[(o,o+1,o+2),(o,o+2,o+3)] if s>0 else [(o,o+2,o+1),(o,o+3,o+2)]
    return np.array(v)@M.T+np.array(c,float),np.array(n)@M.T,np.tile(hexc(colour),(24,1)),np.array(F)
def lantern(f,group,glow,c,s,bone,wood='#5b3a22'):
    """A small park lantern hanging by its ring; c is its middle, bone what it swings from."""
    c=V(*c); o=lambda x,y,z:c+V(x,y,z)*s; w=.042*s; f.add(glow,ball(c,(.030*s,.040*s,.030*s),'#ffdf8c',seg=14,rows=9),bone)
    for y,h in ((-.056,.008),(.054,.007)): f.add(group,block(o(0,y,0),V(w,h*s,w),wood),bone)
    for a in (1,-1):
        for b in (1,-1): f.add(group,block(o(a*.034,0,b*.034),V(.0052*s,.056*s,.0052*s),wood),bone)
    f.add(group,cloth([(.050*s,.058*s),(.040*s,.070*s),(.018*s,.086*s),(.004*s,.100*s)],7,16,lambda v,n,a,i,j:np.tile(hexc(wood),(len(v),1)),thick=0,shape=lambda P:P+c),bone); f.add(group,ring(o(0,.110,0),.013*s,.0036*s,'#d9a441',rot(90),12,5),bone)
def hand(w,d,s=1.,side=1,fist=True):
    """A soft hand with fingers; w is the wrist, d where the fingers point."""
    w=V(*w); d=V(*d); d/=np.linalg.norm(d); z=V(0,0,1); z=z-d*(z@d); z/=max(np.linalg.norm(z),1e-6); x=np.cross(d,z)*side; q=lambda a,b,c:w+(x*a+d*b+z*c)*s; palm=ell(q(0,.032,0),(.026*s,.036*s,.020*s),np.stack([x,d,z],1)); f=[]
    for i in range(4):
        a=-.0195+.013*i; l=(.030,.036,.034,.026)[i]; f.append(tube([q(a,.050,.004),q(a,.068,.018),q(a,.054,.036),q(a,.036,.034)],[.0092*s,.0092*s,.0088*s,.008*s],8) if fist else tube([q(a,.052,.002),q(a*1.08,.052+l*.6,.006),q(a*1.1,.052+l,.012)],[.0088*s,.0084*s,.0068*s],7))
    th=tube([q(-.020,.018,.006),q(-.036,.036,.016),q(-.030 if fist else -.040,.052,.026)],[.0098*s,.0092*s,.0075*s],7); return U(.005,U(.012,palm,th),*f)
def face(f,group,eyes,H,s,skin,iris,hair,lash=.0055,ex=.062,er=(.031,.039),smile=1.):
    """A head with soft cheeks, a nose and ears; adds eyes, brows and mouth. Returns its shape and colours."""
    H=V(*H); o=lambda x,y,z:H+V(x,y,z)*s
    sk=U(.05,ell(H+V(0,.012,-.012)*s,(.150*s,.158*s,.150*s)),ell(o(0,-.062,.030),(.108*s,.102*s,.105*s)),mir(ell(o(.062,-.052,.066),(.052*s,.046*s,.046*s)))); nose=U(.012,ell(o(0,-.034,.142),(.0135*s,.012*s,.014*s)),mir(ell(o(.0095,-.037,.135),(.0085*s,.0075*s,.009*s))))
    ears=mir(cut(ell(o(.150,-.018,-.004),(.017*s,.034*s,.025*s),rot(0,-18,-8)),ell(o(.165,-.016,.010),(.010*s,.021*s,.013*s)),.008)); hd=U(.012,U(.018,sk,nose),ears); ck=[o(a*.076,-.046,.115) for a in (1,-1)]
    def paint(p,n):
        C=mix(skin,mix(skin,'#8a4a30',np.array(.45)),step(.1,-.9,n[:,1])*.6)
        for c in ck: C=mix(C,'#e0705a',.34*step(.05*s,.004*s,L(p-c)))
        return mix(C,'#d8785e',.22*step(.022*s,.006*s,L(p-o(0,-.034,.150))))
    at_={}
    for a,n in ((1,'L'),(-1,'R')):
        b,lid,c=eye(sk,a*ex*s,H[1]-.004*s,er[0]*s,er[1]*s,iris,depth=.5,lid=lash*s,seg=30); at_['eye'+n]=tuple(c); f.add(eyes,b,'eye'+n); f.add(group,flat(lid,hair),'eye'+n)
        f.add(group,flat(sweep([(a*u*s+H[0],H[1]+v*s,front(sk,a*u*s+H[0],H[1]+v*s)+.001) for u,v in ((.036,.058),(.062,.069),(.090,.058))],[.0042*s,.0052*s,.0022*s]),hair),'head')
    m=[(u*s+H[0],H[1]+v*s,front(sk,u*s+H[0],H[1]+v*s)+.0005) for u,v in ((-.031,-.071),(-.017,-.079-.003*smile),(0,-.082-.004*smile),(.017,-.079-.003*smile),(.031,-.071))]; f.add(group,flat(sweep(m,[.0014*s,.0030*s,.0036*s,.0030*s,.0014*s]),'#9c4636'),'head'); f.eyes=at_; return hd,paint,sk
def person(hip,sh,H,hs,lx,arms):
    """The bones of someone on two legs. arms: {'L': (shoulder, elbow, wrist), 'R': ...}."""
    b=[('body',None,(0,hip,0)),('chest','body',(0,hip+.15,0)),('neck','chest',(0,sh+.005,-.003)),('head','neck',(0,H[1]-.105*hs,0)),('eyeL','head',(0,0,0)),('eyeR','head',(0,0,0))]
    for n,j in arms.items(): b+=[(f'arm{n}_1','chest',j[0]),(f'arm{n}_2',f'arm{n}_1',j[1]),(f'arm{n}_3',f'arm{n}_2',j[2])]
    if lx:
        for s,n in ((1,'L'),(-1,'R')): b+=[(f'leg{n}_1','body',(s*lx,hip-.01,0)),(f'leg{n}_2',f'leg{n}_1',(s*(lx+.004),(hip+.085)/2,.010)),(f'leg{n}_3',f'leg{n}_2',(s*(lx+.008),.085,-.005))]
    return b
def finish(f,path):
    f.bones=[(n,p,f.eyes.get(n,q)) for n,p,q in f.bones]; f.save(path)
def legs_skin(bones,r=(.075,.055)):
    at={n:np.array(q) for n,_,q in bones}
    def skin(p):
        d={'body':ell(at['body'],(.13,.07,.10))(p)}
        for s,n in ((1,'L'),(-1,'R')):
            far=np.maximum(0,.02-s*p[:,0])*6; a,b,c=at[f'leg{n}_1'],at[f'leg{n}_2'],at[f'leg{n}_3']; d[f'leg{n}_1']=cone(a-V(0,.05,0),b,r[0],r[1])(p)+far; d[f'leg{n}_2']=cone(b,c,r[1],r[1]*.85)(p)+far; d[f'leg{n}_3']=cone(c-V(0,.015,0),c+V(0,-.05,.07),r[1]*.8,r[1]*.8)(p)+far
        return near(p,d,.014)
    return skin
def arm_skin(bones,n,r=.045,chest=True):
    at={k:np.array(q) for k,_,q in bones}; a,b,c=[at[f'arm{n}_{i}'] for i in (1,2,3)]
    def skin(p):
        d={f'arm{n}_1':cone(a,b,r,r)(p),f'arm{n}_2':cone(b,c,r,r)(p)}
        if chest: d['chest']=L(p-(a+V(-.045*np.sign(a[0]),.0,0)))-.035
        return near(p,d,.012)
    return skin
def skirt(hip,top,low,hold=.8):
    """Cloth from the waist down goes along with the legs."""
    def skin(p):
        t=hold*step(hip+.05,hip-.09,p[:,1]); l=step(-.045,.045,p[:,0]); c=step(top-.07,top+.07,p[:,1]); return {'chest':c,'body':(1-c)*(1-t),'legL_1':(1-c)*t*l,'legR_1':(1-c)*t*(1-l)}
    return skin
def minicat(f,group,eyes,c,s,turn,bone,col='#f6efe2',patch='#dd9a5c'):
    """A little cat sitting down."""
    M=rot(0,turn,0); c=V(*c); w=lambda p:c+(M@V(*p))*s; H=V(0,.60,.10); body=U(.08,ell((0,.20,-.05),(.17,.20,.18)),ell((0,.34,.03),(.125,.17,.12)),cone((0,.42,.05),H,.10,.10)); sk=U(.04,ell(H,(.185,.155,.160)),mir(ell(H+V(.03,-.05,.140),(.042,.032,.036)))); R=rot(-6,12,-18); ear=mir(cut(ell(H+V(.110,.135,0),(.070,.130,.045),R),ell(H+V(.106,.14,.046),(.042,.088,.028),R),.012))
    leg=mir(U(.03,tube([(.06,.30,.08),(.065,.15,.13),(.065,.04,.15)],[.06,.042,.038],12,.02),ell((.065,.035,.18),(.045,.034,.055)),ell((.135,.10,.04),(.065,.095,.12)),ell((.14,.032,.15),(.042,.032,.06)))); tail=tube([(.05,.06,-.20),(.22,.05,-.15),(.27,.045,.02),(.20,.045,.16)],[.05,.05,.048,.03],20,.02); g=U(.03,U(.03,body,sk,leg,tail),ear)
    def paint(p,n):
        q=(p-c)/s@M; C=mix(col,'#cdbfab',step(.2,-.8,n[:,1])); C=mix(C,patch,.85*step(.03,-.03,ell(H+V(-.11,.10,0),(.11,.12,.16))(q))); return mix(C,'#e8a59b',.8*step(.012,-.004,mir(ell(H+V(.106,.128,.036),(.042,.086,.032),R))(q)))
    f.add(group,mesh(at(g,c,M,s),c+V(-.36,-.02,-.34)*s,c+V(.36,.92,.36)*s,.026*s,paint),bone)
    for a in (1,-1): z=front(sk,a*.075,H[1]); f.add(eyes,ball(w((a*.075,H[1],z-.006)),V(.032,.038,.022)*s,'#1b1512',M,12,8),bone); f.add(eyes,ball(w((a*.075-.010,H[1]+.014,z+.0135)),.0085*s,'#ffffff',M,8,5),bone)
    f.add(eyes,ball(w((0,H[1]-.036,front(sk,0,H[1]-.036))),V(.014,.010,.009)*s,'#d9837c',M,10,6),bone)
def out(name):
    import os; return os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','..','src','assets','characters',name+'.glb')
def chain(names,ys,soft=.06):
    """Bones hanging one below the other: names[i+1] takes over below the height ys[i]."""
    def skin(p):
        W={}; left=np.ones(len(p))
        for i,n in enumerate(names):
            c=step(ys[i]+soft,ys[i]-soft,p[:,1]) if i<len(ys) else np.zeros(len(p)); W[n]=left*(1-c); left=left*c
        return W
    return skin
def neck_skin(sk,a,b,r): return lambda p:near(p,{'head':sk(p),'neck':cone(a,b,r,r)(p)},.012)
