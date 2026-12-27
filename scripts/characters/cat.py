"""The Alitaptap Spirit Cat. Run: python scripts/characters/cat.py"""
import os
from sculpt import *

H=V(0,.70,.27); BY=.36; X=.074
FRONT=[(X,.390,.128),(X+.004,.230,.115),(X,.085,.139)]; HIND=[(X+.018,.395,-.160),(X+.024,.235,-.130),(X+.022,.135,-.222)]
TAIL=[(0,BY+.03,-.26),(0,BY+.03,-.38),(.0,BY+.13,-.475),(0,BY+.30,-.475),(0,BY+.42,-.40),(0,BY+.42,-.315),(0,BY+.355,-.30)]
NECK=(0,.470,.165)
side=lambda pts,s:[(x*s,y,z) for x,y,z in pts]
BONES=[('body',None,(0,.36,-.03)),('hips','body',(0,.36,-.10)),('chest','body',(0,.37,.03)),('neck','chest',NECK),('head','neck',(0,.585,.215)),('scarf','neck',(0,.445,.300)),('glow','tail6',TAIL[-1])]
EYE={}

def build(path,rough=1.):
    """rough: 1 for the character itself, more for a lighter copy seen from further away."""
    head0=U(.05,ell(H,(.182,.158,.160)),mir(ell(H+V(.085,-.055,.045),(.095,.075,.09)))); muzzle=mir(ell(H+V(.032,-.066,.148),(.047,.036,.042))); chin=ell(H+V(0,-.098,.128),(.036,.024,.034)); bridge=ell(H+V(0,-.016,.128),(.036,.05,.046),rot(-18)); face=U(.022,U(.04,head0,bridge),muzzle,chin)
    R=rot(-6,14,-17); eo=H+V(.112,.150,-.005)
    ear=mir(both(cut(ell(eo,(.072,.150,.050),R),ell(eo+V(-.004,.02,.050),(.045,.104,.032),R),.014),lambda p:-(p[...,1]-(H[1]+.06)),.01)); ear=mir(both(ear,ell(eo+V(-.030,.0,0),(.092,.175,.09),rot(0,0,6)),.012))
    tuft=mir(tube([H+V(.128,-.040,.045),H+V(.160,-.070,.020),H+V(.186,-.098,-.008)],[.060,.036,.006],12))
    head=U(.045,U(.028,face,ear),tuft)
    chest=ell((0,BY+.01,.115),(.125,.142,.135)); belly=ell((0,BY-.012,-.035),(.128,.125,.17)); hips=ell((0,BY+.004,-.17),(.128,.135,.125)); neck=cone((0,BY+.06,.14),H+V(0,-.06,-.03),.098,.092); body=U(.09,chest,belly,hips,neck)
    bib=U(.02,*[tube([(x,BY+.10,.205),(x*1.1,BY+.03,.246),(x*.7,BY-.035+abs(x)*.5,.250)],[.042,.026,.004],10) for x in (-.05,0,.05)])
    x=X; fl=U(.03,tube([(x,BY-.01,.13),(x+.004,BY-.13,.115),(x,BY-.235,.135),(x,.052,.14)],[.074,.052,.041,.038],22,.02),ell((x,.036,.162),(.047,.035,.060)))
    hl=U(.035,ell((x+.022,BY-.045,-.165),(.066,.112,.098),rot(14)),tube([(x+.024,BY-.12,-.13),(x+.022,.155,-.225),(x+.018,.055,-.205)],[.062,.041,.037],22,.02),ell((x+.018,.036,-.172),(.045,.034,.060)))
    toe=lambda x,z:U(0,*[cone((x+d,.045,z+.052),(x+d*1.1,.002,z+.075),.0055,.0055) for d in (-.016,.016)])
    legs=mir(cut(U(.02,fl,hl),U(0,toe(x,.158),toe(x+.018,-.175)),.012)); tail=tube(TAIL,[.046,.046,.05,.054,.054,.048,.028],34,.02)
    fur=U(.035,U(.04,U(.055,U(.05,body,legs),tail),bib),head); tip=V(*TAIL[-1])
    inn=mir(ell(eo+V(-.004,.012,.040),(.049,.098,.036),R))
    def paint(p,n):
        ginger='#dd9a5c'; C=mix('#f3ece0','#d9cbb8',step(.35,-.75,n[:,1])); C=mix(C,'#fffaf0',.5*step(.05,.0,bib(p)))
        C=mix(C,ginger,.9*step(.012,-.022,ell(H+V(.105,.115,.0),(.115,.10,.17))(p))); C=mix(C,ginger,.85*step(.018,-.022,ell((-.09,BY+.09,-.13),(.09,.085,.13))(p))); C=mix(C,'#e7b27c',.7*step(-.06,.0,-(L(p-tip)-.19)))
        C=mix(C,'#e8a59b',.85*step(.012,-.004,inn(p))*step(-.1,.4,n[:,2])); C=mix(C,'#f0b9ab',.32*step(.055,.0,L(np.stack([np.abs(p[:,0]),p[:,1],p[:,2]],1)-(H+V(.105,-.052,.12))))); C=mix(C,'#fffaf0',.6*step(.012,-.005,muzzle(p))); return mix(C,'#ffdf8a',step(.10,.02,L(p-tip)))
    # the bones: each point follows the parts it is nearest to
    bones=[b for b in BONES if b[0]!='glow']
    for i in range(6): bones.append((f'tail{i+1}','hips' if i==0 else f'tail{i}',TAIL[i]))
    for s,n in ((1,'L'),(-1,'R')):
        f,h=side(FRONT,s),side(HIND,s)
        bones+=[(f'front{n}_1','chest',f[0]),(f'front{n}_2',f'front{n}_1',f[1]),(f'front{n}_3',f'front{n}_2',f[2]),(f'hind{n}_1','hips',h[0]),(f'hind{n}_2',f'hind{n}_1',h[1]),(f'hind{n}_3',f'hind{n}_2',h[2]),(f'ear{n}','head',tuple(H+V(s*.095,.085,-.005)))]
    def skin(p):
        d={'chest':chest(p),'body':belly(p),'hips':hips(p),'neck':cone((0,.47,.165),(0,.585,.215),.098,.095)(p),'head':U(0,head0,muzzle)(p)}
        for i in range(6): d[f'tail{i+1}']=cone(TAIL[i],TAIL[i+1],.05,.05)(p)
        for s,n in ((1,'L'),(-1,'R')):
            f,h=side(FRONT,s),side(HIND,s); far=np.maximum(0,.02-s*p[:,0])*6
            d[f'front{n}_1']=cone(f[0],f[1],.060,.050)(p)+far; d[f'front{n}_2']=cone(f[1],f[2],.050,.040)(p)+far; d[f'front{n}_3']=np.minimum(cone(f[2],(f[2][0],.05,.14),.038,.038)(p),ell((s*x,.036,.162),(.047,.035,.060))(p))+far
            d[f'hind{n}_1']=ell((s*(x+.022),BY-.045,-.165),(.066,.10,.09),rot(14))(p)+far; d[f'hind{n}_2']=cone(h[1],h[2],.060,.043)(p)+far; d[f'hind{n}_3']=np.minimum(cone(h[2],(h[2][0],.055,-.205),.041,.037)(p),ell((s*(x+.018),.036,-.172),(.045,.034,.060))(p))+far
        D=np.stack(list(d.values()),1); W=np.exp(-(D-D.min(1,keepdims=True))/.013); out={k:W[:,i] for i,k in enumerate(d)}
        # ears bend from their base; the head itself stays in one piece
        solid=step(H[1]-.115,H[1]-.075,p[:,1])*step(-.02,.06,p[:,2]); up=step(H[1]+.10,H[1]+.17,p[:,1])*solid
        for k in out: out[k]=out[k]*(1-solid)
        out['head']=out['head']+(solid-up)*W.sum(1); out['earL']=np.where(p[:,0]>0,up,0)*W.sum(1); out['earR']=np.where(p[:,0]<=0,up,0)*W.sum(1); return out
    # head and body meet out of sight, under the scarf
    cy=BY+.135; tilt=rot(26)@V(0,1,0); plane=lambda p:(p-V(0,cy+.012,.185))@tilt; low=lambda p:both(fur,lambda q:np.where(q[...,2]>-.02,plane(q)-.012,-1.),.002)(p); high=lambda p:both(fur,lambda q:np.where(q[...,2]>-.02,-plane(q)-.012,1.),.002)(p)
    f=Figure(bones+[BONES[-1],('eyeL','head',(0,0,0)),('eyeR','head',(0,0,0))])
    f.material('cat_fur',rough=.92); f.material('cat_eyes',rough=.16); f.material('cat_whiskers',rough=.7); f.material('tail_tip_glow',rough=.4,glow=(1,.78,.35))
    f.add('cat_fur',mesh(low,(-.26,-.02,-.56),(.26,.86,.36),.0112*rough,paint),skin); f.add('cat_fur',mesh(high,(-.27,.44,-.03),(.27,1.03,.50),.0090*rough,paint),skin)
    flat=lambda t,c:(t[0],t[1],np.tile(hexc(c),(len(t[0]),1)),t[2]); eyes={}
    for s,n in ((1,'L'),(-1,'R')):
        ball,lid,c=eye(face,s*.078,H[1]+.004,.046,.052,('#6f8f3e','#d3cf62'),lid=.0050); eyes[n]=c; f.add('cat_eyes',ball,'eye'+n); f.add('cat_fur',flat(lid,'#4a372d'),'eye'+n)
        P=[(s*u,H[1]+v,front(face,s*u,H[1]+v)) for u,v in ((0,-.062),(.004,-.076),(.020,-.089),(.040,-.086),(.052,-.074))]; f.add('cat_fur',flat(sweep(P,[.0032,.0032,.0034,.003,.0016]),'#5c4036'),'head')
        for dy,ex,ey in ((-.056,.20,.0),(-.066,.21,-.035),(-.077,.19,-.075)):
            a=V(s*.058,H[1]+dy,0); a[2]=front(face,a[0],a[1])-.002; f.add('cat_whiskers',flat(sweep([a,a+V(s*ex*.5,ey*.35+.012,0),a+V(s*ex,ey-.004,-.055)],[.0019,.0014,.0007],4),'#fffaf0'),'head')
    f.bones=[(n,p,tuple(eyes[n[3]])) if n.startswith('eye') else (n,p,q) for n,p,q in f.bones]
    nz=front(face,0,H[1]-.044); f.add('cat_eyes',mesh(U(.006,mir(ell((.008,H[1]-.043,nz),(.0115,.009,.009))),ell((0,H[1]-.050,nz),(.008,.009,.008))),(-.04,H[1]-.08,nz-.03),(.04,H[1],nz+.03),.0030,'#d9837c'),'head')
    col=torus((0,cy,.185),.108,.030,rot(26)); wrap=lambda p:col(p)+.004*np.sin(np.arctan2(p[...,0],p[...,2]-.185)*9+p[...,1]*60); fz=.31
    knot=ell((0,cy-.052,fz-.008),(.026,.022,.020)); ends=both(U(.012,tube([(.004,cy-.06,fz),(.034,cy-.11,fz+.012),(.05,cy-.155,fz-.005)],[.016,.030,.036],12),tube([(-.004,cy-.06,fz),(-.026,cy-.10,fz+.014),(-.034,cy-.135,fz+.002)],[.016,.028,.032],12)),lambda p:np.abs(p[...,2]-fz-.004)-.009,.010)
    def tie(p): t=step(cy-.058,cy-.082,p[:,1])*step(fz-.05,fz-.03,p[:,2]); return {'neck':1-t,'scarf':t}
    f.add('cat_fur',mesh(U(.014,wrap,knot,ends),(-.2,cy-.21,-.02),(.2,cy+.1,.38),.0086*rough**.5,lambda p,n:mix('#e0772f','#a94c1c',step(.5,-.6,n[:,1]))),tie)
    f.add('tail_tip_glow',mesh(ell(tip,.036),tip-.05,tip+.05,.0085,'#ffe08a'),'tail6'); f.save(path)

if __name__=='__main__': build(os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','..','src','assets','characters','cat.glb'))
