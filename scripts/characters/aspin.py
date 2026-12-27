"""Bantay the Aspin. Run: python scripts/characters/aspin.py"""
from props import *

H=V(0,.80,.27); BY=.44; X=.072
FRONT=[(X,.480,.126),(X+.005,.290,.113),(X+.002,.088,.140)]; HIND=[(X+.018,.485,-.180),(X+.022,.305,-.143),(X+.020,.162,-.250)]
T=[(0,BY+.05,-.27),(0,BY+.14,-.37),(0,BY+.27,-.37),(0,BY+.32,-.26),(.015,BY+.27,-.19)]; TR=[.044,.050,.052,.044,.018]
TAIL=[tuple(q) for q in curve(T,7)]
side=lambda pts,s:[(x*s,y,z) for x,y,z in pts]
CY=BY+.185; LAMP=(0,CY-.165,.318)

def build(path):
    R=rot(18,-8,-38)
    skull=ell(H,(.150,.142,.150)); cheeks=mir(ell(H+V(.066,-.05,.04),(.080,.070,.085))); snout=tube([H+V(0,-.03,.08),H+V(0,-.052,.185),H+V(0,-.058,.250)],[.080,.062,.047],14,.02); lips=mir(ell(H+V(.026,-.078,.218),(.036,.034,.050))); jaw=tube([H+V(0,-.09,.07),H+V(0,-.108,.195)],[.045,.030],8); brow=mir(ell(H+V(.052,.052,.100),(.038,.024,.034)))
    face_=U(.035,U(.02,U(.045,skull,cheeks,snout),lips,jaw),brow); e0=H+V(.100,.085,-.02); ER=rot(-10,18,-24); tipE=at(ell((0,-.040,.004),(.052,.066,.022)),e0+ER@V(0,.128,.014),rot(-42,24,-24)); ear=mir(U(.02,at(ell((0,.055,0),(.062,.095,.030)),e0,ER),tipE)); head=U(.03,face_,ear)
    chest=ell((0,BY+.02,.12),(.120,.155,.140)); belly=ell((0,BY,-.05),(.108,.115,.17)); hips=ell((0,BY+.012,-.19),(.112,.128,.115)); neck=cone((0,BY+.08,.15),H+V(0,-.05,-.02),.096,.088); body=U(.09,chest,belly,hips,neck); x=X
    fl=U(.025,tube([(x,BY,.13),(x+.005,BY-.15,.115),(x+.002,.17,.14),(x,.055,.14)],[.070,.048,.036,.033],22,.02),ell((x,.036,.165),(.043,.035,.060))); hl=U(.03,ell((x+.020,BY-.05,-.185),(.058,.120,.090),rot(16)),tube([(x+.022,BY-.14,-.145),(x+.02,.185,-.255),(x+.015,.055,-.225)],[.054,.036,.032],22,.02),ell((x+.015,.035,-.19),(.041,.033,.058)))
    toe=lambda x,z:U(0,*[cone((x+d,.044,z+.052),(x+d*1.1,.002,z+.075),.0055,.0055) for d in (-.015,.015)]); legs=mir(cut(U(.015,fl,hl),U(0,toe(x,.160),toe(x+.015,-.192)),.012)); tail=tube(T,TR,30,.02); fur=U(.035,U(.05,U(.045,body,legs),tail),head)
    tan,wht,dk='#c98a4b','#fbf1e0','#7a4a28'
    def paint(p,n):
        C=mix(tan,'#a86c36',step(.2,-.8,n[:,1])*.8); C=mix(C,'#a5672f',.55*step(.25,.9,n[:,1])*step(.1,-.05,p[:,2]))
        w=np.maximum.reduce([step(.03,-.02,ell((0,BY-.02,.22),(.085,.20,.10))(p)),step(.02,-.01,U(.01,lips,jaw)(p)),step(.02,-.012,ell(H+V(0,-.06,.225),(.055,.045,.090))(p)),step(.016,-.01,tube([H+V(0,-.01,.17),H+V(0,.06,.14),H+V(0,.125,.09)],[.024,.017,.008],10)(p)),step(.10,.06,p[:,1]),step(.0,-.03,ell((0,BY-.10,-.03),(.07,.05,.2))(p)),step(.07,.03,L(p-V(*T[-1])))]); C=mix(C,wht,w)
        C=mix(C,dk,step(.012,-.004,mir(tipE)(p))*.85); return mix(C,dk,.35*step(.075,.03,L(np.stack([np.abs(p[:,0]),p[:,1],p[:,2]],1)-(H+V(.062,.01,.125)))))
    bones=[('body',None,(0,BY,-.03)),('hips','body',(0,BY,-.10)),('chest','body',(0,BY+.01,.03)),('neck','chest',(0,BY+.12,.165)),('head','neck',(0,H[1]-.11,.215)),('lantern','neck',(0,CY-.082,.305)),('glow','lantern',LAMP),('eyeL','head',(0,0,0)),('eyeR','head',(0,0,0))]
    for i in range(6): bones.append((f'tail{i+1}','hips' if i==0 else f'tail{i}',TAIL[i]))
    for s,n in ((1,'L'),(-1,'R')):
        a,h=side(FRONT,s),side(HIND,s); bones+=[(f'front{n}_1','chest',a[0]),(f'front{n}_2',f'front{n}_1',a[1]),(f'front{n}_3',f'front{n}_2',a[2]),(f'hind{n}_1','hips',h[0]),(f'hind{n}_2',f'hind{n}_1',h[1]),(f'hind{n}_3',f'hind{n}_2',h[2]),(f'ear{n}','head',tuple(H+V(s*.095,.085,-.015)))]
    def skin(p):
        d={'chest':chest(p),'body':belly(p),'hips':hips(p),'neck':cone((0,BY+.12,.165),(0,H[1]-.11,.215),.096,.090)(p),'head':U(0,skull,cheeks,snout)(p)}
        for i in range(6): d[f'tail{i+1}']=cone(TAIL[i],TAIL[i+1],.05,.05)(p)
        for s,n in ((1,'L'),(-1,'R')):
            a,h=side(FRONT,s),side(HIND,s); far=np.maximum(0,.02-s*p[:,0])*6
            d[f'front{n}_1']=cone(a[0],a[1],.058,.046)(p)+far; d[f'front{n}_2']=cone(a[1],a[2],.046,.036)(p)+far; d[f'front{n}_3']=np.minimum(cone(a[2],(a[2][0],.05,.14),.034,.034)(p),ell((s*x,.036,.165),(.043,.035,.060))(p))+far
            d[f'hind{n}_1']=ell((s*(x+.02),BY-.04,-.185),(.058,.11,.085),rot(16))(p)+far; d[f'hind{n}_2']=cone(h[1],h[2],.054,.038)(p)+far; d[f'hind{n}_3']=np.minimum(cone(h[2],(h[2][0],.055,-.225),.036,.032)(p),ell((s*(x+.015),.035,-.19),(.041,.033,.058))(p))+far
        W=near(p,d); tot=sum(W.values()); solid=step(H[1]-.12,H[1]-.075,p[:,1])*step(-.02,.06,p[:,2]); up=step(H[1]+.09,H[1]+.16,p[:,1])*solid
        for k in W: W[k]=W[k]*(1-solid)
        W['head']=W['head']+(solid-up)*tot; W['earL']=np.where(p[:,0]>0,up,0)*tot; W['earR']=np.where(p[:,0]<=0,up,0)*tot; return W
    f=Figure(bones); f.material('aspin_fur',rough=.92); f.material('aspin_eyes',rough=.16); f.material('lantern_glow',rough=.4,glow=(1,.78,.35)); f.eyes={}
    tilt=rot(28)@V(0,1,0); plane=lambda p:(p-V(0,CY,.185))@tilt; low=lambda p:both(fur,lambda q:np.where(q[...,2]>.0,plane(q)-.008,-1.),.002)(p); high=lambda p:both(fur,lambda q:np.where(q[...,2]>.0,-plane(q)-.008,1.),.002)(p)
    f.add('aspin_fur',mesh(low,(-.24,-.02,-.46),(.24,.84,.36),.0112,paint),skin); f.add('aspin_fur',mesh(high,(-.30,.55,-.01),(.30,1.10,.62),.0092,paint),skin)
    for s,n in ((1,'L'),(-1,'R')):
        b,lid,c=eye(face_,s*.064,H[1]+.012,.034,.038,('#6b3d1e','#b87436'),depth=.6,turn=.55,lid=.0046,seg=30); f.eyes['eye'+n]=tuple(c); f.add('aspin_eyes',b,'eye'+n); f.add('aspin_fur',flat(lid,'#3a2517'),'eye'+n)
        f.add('aspin_fur',flat(sweep([(s*u,H[1]+v,front(face_,s*u,H[1]+v)) for u,v in ((0,-.062),(.004,-.084),(.022,-.100),(.046,-.094),(.062,-.076))],[.003,.003,.0034,.003,.0016]),'#4a2c1e'),'head')
    nz=front(face_,0,H[1]-.030); f.add('aspin_eyes',mesh(U(.012,ell((0,H[1]-.030,nz-.002),(.030,.019,.020)),ell((0,H[1]-.044,nz-.002),(.014,.013,.014))),(-.05,H[1]-.09,nz-.05),(.05,H[1]+.02,nz+.04),.0042,'#241a18'),'head')
    f.add('aspin_fur',ring((0,CY,.185),.112,.023,'#1f6a70',rot(28),36,10),'neck'); f.add('aspin_fur',ring((0,CY-.075,.306),.016,.005,'#d9a441',rot(90),14,6),'neck'); lantern(f,'aspin_fur','lantern_glow',LAMP,.62,'lantern'); finish(f,path)
if __name__=='__main__': build(out('aspin'))
