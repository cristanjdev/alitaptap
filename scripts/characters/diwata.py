"""The Diwata. Run: python scripts/characters/diwata.py"""
from props import *

H=V(0,1.245,.02); hs=.90; sh=1.03; wa=.80; HIP=.68
R=((-.142,sh-.06,0),(-.165,sh-.17,.05),(-.085,sh-.185,.165)); Q=((.142,sh-.06,0),(.172,sh-.17,.05),(.090,sh-.195,.165)); LIGHT=(0,sh-.128,.245)
WINGS=(('U',.05,sh-.03,.46,.105,-38),('D',.05,sh-.12,.34,.085,-100))

def build(path):
    bones=person(HIP,sh,H,hs,0,{'L':Q,'R':R})+[('gown1','body',(0,HIP,0)),('gown2','gown1',(0,.45,0)),('gown3','gown2',(0,.26,0)),('hair1','head',(0,H[1]-.10,-.13)),('hair2','hair1',(.05,H[1]-.32,-.18)),('hair3','hair2',(.14,H[1]-.52,-.20)),('glow','chest',LIGHT)]+[(f'wing{k}{n}','chest',(s*x,y,-.075)) for k,x,y,_,_,_ in WINGS for s,n in ((1,'L'),(-1,'R'))]
    f=Figure(bones); f.material('diwata_gown',rough=.6); f.material('diwata_skin',rough=.55); f.material('diwata_eyes',rough=.16); f.material('diwata_gold',rough=.3,metal=.7); f.material('diwata_wings',rough=.25); f.material('firefly_glow',rough=.4,glow=(1,.78,.35)); C,K,G='diwata_gown','diwata_skin','diwata_gold'
    hd,pt,sk=face(f,K,'diwata_eyes',H,hs,'#dcae86',('#8a5a1c','#f0bd4c'),'#3a2620',lash=.0065,er=(.032,.040)); n0=[(0,sh-.03,0),(0,sh+.03,0),(0,H[1]-.10,0)]
    chest=U(.03,ell((0,sh-.035,0),(.085,.045,.052)),mir(tube([(.05,sh-.01,0),(.115,sh-.035,0)],[.034,.036],6)))
    f.add(K,mesh(U(.026,hd,tube(n0,[.046,.036,.038],10),chest),(-.2,sh-.10,-.2),(.2,H[1]+.17,.22),.0096,pt),lambda p:near(p,{'head':sk(p),'neck':cone(n0[1],n0[2],.037,.037)(p),'chest':chest(p)},.012))
    k=lambda P,r,n=22:tube([H+V(*q)*hs for q in P],[x*hs for x in r],n+8,.014); o=lambda x,y,z:H+V(x,y,z)*hs
    cap=cut(ell(o(0,.018,-.022),(.170*hs,.178*hs,.168*hs)),both(lambda p:p[...,1]-(H[1]+.082*hs),lambda p:-(p[...,2]-(H[2]+.004)),.03),.02); part=mir(k([(.006,.172,.095),(.070,.142,.128),(.128,.060,.102),(.150,-.04,.066)],[.022,.034,.034,.016],18))
    flow=U(.02,k([(.0,.05,-.13),(.03,-.20,-.17),(.10,-.48,-.22),(.24,-.68,-.24),(.38,-.74,-.18)],[.12,.125,.105,.062,.006],30),k([(.12,.0,-.08),(.155,-.20,-.09),(.175,-.42,-.12),(.27,-.60,-.12),(.36,-.60,-.05)],[.06,.056,.046,.03,.004],28),k([(-.12,.0,-.08),(-.145,-.20,-.09),(-.10,-.44,-.15),(.02,-.70,-.20),(.17,-.84,-.18)],[.06,.056,.052,.036,.004],28),mir(k([(.145,.0,.03),(.158,-.12,.035),(.142,-.26,.045),(.160,-.36,.06)],[.024,.026,.021,.006],18)))
    hair=lambda p:U(.014,cap,part,flow)(p)+.0032*np.sin(np.arctan2(p[...,0]-.12*np.clip(H[1]-p[...,1],0,1),p[...,2]+.1)*34+p[...,1]*7)
    f.add(K,mesh(hair,(-.24,H[1]-.82,-.36),(.42,H[1]+.19,.22),.0140,lambda p,n:mix(mix('#4a3026','#21150f',step(.6,-.6,n[:,1])),'#c98a3a',step(H[1]-.40,H[1]-.80,p[:,1])*.75)),chain(['head','hair1','hair2','hair3'],[H[1]-.13,H[1]-.32,H[1]-.52],.09))
    f.add(G,ring(o(0,.098,-.012),.166*hs,.0055,'#e8b84a',rot(-8),40,6),'head')
    for a in (-70,-46,-23,0,23,46,70):
        t=np.radians(a); c=o(0,.098,-.012)+rot(-8)@V(np.sin(t)*.172*hs,.004,np.cos(t)*.172*hs); d=rot(-12,a); s=1.25 if a==0 else .95
        for i in range(6): r=np.radians(60*i); f.add(C,ball(c+d@V(np.cos(r)*.0125,np.sin(r)*.0125,.004)*s,(.0098*s,.0060*s,.0040*s),'#fffaf0',d@rot(0,0,60*i),7,5),'head')
        f.add(G,ball(c+d@V(0,0,.007)*s,.0046*s,'#f4c95d',seg=7,rows=5),'head')
    w=lambda a,y:(.026*np.sin(a*7+2.2*y)+.010*np.sin(a*15-3*y))*step(wa-.02,.22,y); drift=lambda P:P*V(1,1,.85)+np.stack([.16*np.clip(.62-P[...,1],0,1)**2,0*P[...,1],-.22*np.clip(.62-P[...,1],0,1)**2],-1)
    gown=lambda v,n,A,i,j:mix(mix('#e9dfe6','#9c8fb4',np.clip(step(.45,-.7,n[:,1])*.5+.6*step(-.2,.9,-np.sin(A*7+2.2*v[:,1]))*step(wa-.05,.4,v[:,1]),0,1)),'#f0c469',step(.36,.09,v[:,1])*.9)
    gs=chain(['chest','body','gown1','gown2','gown3'],[wa+.05,HIP,.45,.26],.07); f.add(C,cloth([(.06,.080),(.110,.100),(.180,.150),(.205,.24),(.178,.42),(.138,.60),(.096,.74),(.076,wa),(.094,wa+.10),(.098,sh-.075),(.080,sh-.055)],34,92,gown,wave=w,thick=.008,shape=drift),gs)
    f.add(G,ring((0,wa,0),.080,.010,'#e8b84a',None,36,7,.85),gs)
    for s,n in ((1,'L'),(-1,'R')):
        def slv(p,s=s):
            q=(p-V(s*.128,sh-.030,0))@rot(0,0,-20*s); r=1+.05*np.sin(q[...,2]*150); return ell((0,0,0),(.050,.082,.074))(q*np.stack([r,np.ones_like(r),np.ones_like(r)],-1))
        f.add(C,mesh(slv,(s*.14-.09,sh-.14,-.1),(s*.14+.09,sh+.075,.1),.0110,lambda p,m:mix('#efe6ea','#d9b878',step(.5,-.5,m[:,1]))),'chest'); j=Q if s>0 else R; h=hand((.085,sh-.192,.172),(-.80,.12,.58),.80,-1,False) if s>0 else hand((-.080,sh-.182,.172),(.80,.12,.58),.80,1,False)
        f.add(K,mesh(U(.01,tube(j,[.028,.024,.020],14,.015),h),((.0 if s>0 else -.22),sh-.26,-.04),((.22 if s>0 else .0),sh-.02,.28),.0074,'#dcae86'),arm_skin(bones,n,.026,False))
        for kk,x,y,ln,wd,an in WINGS:
            M=rot(0,s*24,0)@rot(0,0,s*an); c=V(s*x,y,-.075); t,u=np.meshgrid(np.linspace(.0,1.04,46),np.linspace(-1,1,23),indexing='ij'); e=np.sqrt(np.clip(1-((t-.52)/.52)**2,0,1)); P=np.stack([u*wd*e,t*ln,.018*(u*u-1)*e],-1)@M.T+c; v,nn,F=grid(P,False,c+M@V(0,ln*.5,-3),None); nn=np.tile(M@V(0,0,1),(len(v),1))
            t,u=t.ravel(),np.abs(u.ravel()); vein=np.maximum.reduce([step(.10,.0,u)*.9,(np.minimum(np.abs(u-.45),np.abs(u-.73))<.04)*.6*step(.1,.35,t),step(.90,.98,u),step(.05,.0,t),step(.99,1.03,t)]); f.add('diwata_wings',(v,nn,mix(mix('#ffe9b0','#fff8e2',t),'#d9982e',vein),F),f'wing{kk}{n}')
    f.add('firefly_glow',ball(LIGHT,.036,'#ffd873',seg=18,rows=12),'glow'); finish(f,path)
if __name__=='__main__': build(out('diwata'))
