"""The Lantern Keeper. Run: python scripts/characters/keeper.py"""
from props import *

H=V(0,1.20,.02); hs=1.; sh=.965; hip=.56; W=.150; LX=.068
S,E,R=(-W,sh-.045,0),(-W-.085,sh-.20,.055),(-W-.095,sh-.115,.185); S2,E2,R2=(W,sh-.045,0),(W+.055,sh-.215,-.005),(W+.060,sh-.365,.065)

def build(path):
    HX=V(R[0]-.004,R[1]+.012,R[2]+.030); st=V(HX[0]+.004,0,HX[2]+.060); top=H[1]+.10; LAMP=V(st[0]-.100,top-.092,st[2])
    bones=person(hip,sh,H,hs,LX,{'L':(S2,E2,R2),'R':(S,E,R)})+[('cape','chest',(0,sh-.03,-.02)),('scarf','chest',(.05,sh+.01,.12)),('staff','armR_3',(st[0],HX[1],st[2])),('lantern','staff',tuple(LAMP+V(0,.128,0))),('glow','lantern',tuple(LAMP)),('buddy','chest',(W+.018,sh+.012,-.012))]
    f=Figure(bones); f.material('keeper_cloth',rough=.88); f.material('keeper_skin',rough=.6); f.material('keeper_eyes',rough=.16); f.material('keeper_brass',rough=.35,metal=.7); f.material('lantern_glow',rough=.4,glow=(1,.78,.35)); C,K,G='keeper_cloth','keeper_skin','keeper_brass'
    hd,pt,sk=face(f,K,'keeper_eyes',H,hs,'#b97b50',('#5a3418','#a9672f'),'#2a1a14'); a,b=(0,sh-.02,-.005),(0,H[1]-.10,-.005)
    f.add(K,mesh(U(.03,hd,cone(a,b,.050,.052)),(-.21,sh-.06,-.2),(.21,H[1]+.20,.22),.0096,pt),neck_skin(sk,a,b,.05))
    cap=cut(ell(H+V(0,.018,-.020),(.166,.172,.166)),both(lambda p:p[...,1]-(H[1]+.075),lambda p:-(p[...,2]-(H[2]+.005)),.03),.015)
    k=lambda P,Q:tube([H+V(*q) for q in P],Q,20,.014)
    lock=U(.008,k([(-.05,.16,.10),(-.095,.10,.135),(-.125,.045,.115)],[.030,.026,.004]),k([(.0,.17,.10),(-.035,.115,.150),(-.062,.082,.152)],[.032,.026,.004]),k([(.05,.16,.10),(.095,.11,.130),(.128,.05,.108)],[.030,.026,.004]),mir(k([(.140,.09,.04),(.156,.01,.045),(.146,-.07,.06)],[.028,.024,.004])),mir(k([(.12,.0,-.09),(.13,-.10,-.08),(.12,-.17,-.05)],[.05,.045,.012])),k([(0,.0,-.13),(0,-.10,-.13),(0,-.18,-.10)],[.07,.062,.02]))
    hy=H[1]+.075; inn=lathe([(.331,-.07),(.327,-.02),(.284,.004),(.199,.050),(.114,.096),(.039,.134),(.004,.144)],(0,hy,-.005)); hair=both(U(.012,cap,lock),lambda p:np.minimum(inn(p),p[...,1]-(H[1]+.045)),.002)
    f.add(K,mesh(hair,(-.23,sh-.02,-.23),(.23,H[1]+.21,.24),.0110,lambda p,n:mix('#3a2620','#1d1412',step(.6,-.6,n[:,1]))),'head')
    def straw(v,n,A,row,col):
        c=mix('#c79250','#99662f',((row+col)%2)*.75); q=np.hypot(v[:,0],v[:,2]); return mix(c,'#6e431c',np.maximum(step(.012,.004,np.abs(q-.20)),step(.306,.330,q))*.9)
    f.add(C,cloth([(.335,hy),(.300,hy+.022),(.215,hy+.070),(.130,hy+.118),(.055,hy+.158),(.004,hy+.176)],18,60,straw,thick=.012,shape=lambda P:P+V(0,0,-.005)),'head'); f.add(G,ball((0,hy+.180,-.005),(.034,.012,.034),'#d9a441',seg=14,rows=7),'head'); f.add(G,ball((0,hy+.202,-.005),(.021,.024,.021),'#d9a441',seg=14,rows=8),'head')
    lx=LX; tr=mir(U(.03,tube([(lx,hip,0),(lx+.006,hip*.55,.006),(lx+.008,.155,-.004)],[.080,.066,.056],16,.02),ell((lx+.008,.175,-.004),(.066,.034,.066)))); trf=lambda p:tr(p)+.004*np.sin(p[...,1]*70+p[...,0]*22+p[...,2]*20)*step(.45,.15,p[...,1]); ls=legs_skin(bones,(.08,.064))
    f.add(C,mesh(trf,(-.18,.10,-.12),(.18,hip+.08,.12),.0140,'#4a3a30'),ls)
    bt=both(mir(U(.022,tube([(lx+.008,.165,-.006),(lx+.010,.06,-.006)],[.052,.046],8),ell((lx+.012,.042,.050),(.046,.040,.082)))),lambda p:-(p[...,1]-.002),.008)
    f.add(K,mesh(U(.006,bt,mir(torus((lx+.008,.168,-.006),.050,.011))),(-.17,-.005,-.09),(.17,.20,.16),.0115,lambda p,n:mix('#7a4a2a','#3c2416',step(.030,.012,p[:,1]))),ls)
    sq=lambda P:P*V(1,1,.87); lin=lambda v,n,A,i,j:mix('#e9dcc0','#c9b48c',step(.4,-.6,n[:,1]))
    f.add(C,cloth([(.172,hip-.10),(.150,hip+.0),(.112,hip+.14),(.122,sh-.10),(.110,sh-.02),(.050,sh+.02)],18,54,lin,wave=lambda a,y:.007*np.sin(a*9)*step(hip+.12,hip-.08,y),shape=sq),skirt(hip,hip+.16,hip-.1,.97))
    f.add(C,ring((0,hip+.135,0),.120,.013,'#6b4226',None,40,8,.89),chain(['chest','body'],[hip+.13])); f.add(G,block((0,hip+.135,.117),V(.022,.018,.007),'#d9a441'),chain(['chest','body'],[hip+.13]))
    # the cloak: open in front, with deep folds
    prof=[(.255,hip-.20),(.250,hip-.17),(.235,hip-.05),(.205,hip+.14),(.186,sh-.10),(.165,sh-.02),(.110,sh+.035),(.060,sh+.052)]; ry=np.array([y for _,y in prof]); rr=np.array([r for r,_ in prof])
    fold=lambda a,y:(.020*np.sin(a*8+.6)+.008*np.sin(a*17+1))*step(sh-.02,hip-.12,y); opening=lambda y:np.arcsin(np.clip((.050+.42*np.maximum(sh-.02-y,0))/np.interp(y,ry,rr),.02,.93))
    def teal(v,n,A,row,col): c=mix('#1f7378','#124a50',step(.2,-.8,n[:,1])*.6+.35*step(-.3,.7,np.sin(A*8+.6+np.pi))*step(sh-.1,hip,v[:,1])); return mix(c,'#d9a441',((row==1)|(row==2)).astype(float))
    f.add(C,cloth(prof,26,112,teal,wave=fold,opening=opening,thick=.012,shape=lambda P:P+V(0,0,-.012)),lambda p:(lambda c:{'chest':1-c,'cape':c})(step(sh-.06,sh-.30,p[:,1])))
    sc=U(.02,torus((0,sh+.055,.004),.082,.036,rot(8)),torus((0,sh+.022,.010),.098,.032,rot(-6))); scf=lambda p:sc(p)+.004*np.sin(np.arctan2(p[...,0],p[...,2])*11+p[...,1]*70); tail=both(tube([(.050,sh+.02,.118),(.066,sh-.07,.186),(.062,sh-.17,.205)],[.026,.034,.038],14),lambda p:np.abs(p[...,2]-.118-.50*np.clip(sh+.02-p[...,1],0,.2))-.011,.012)
    def tie(p): t=step(sh+.02,sh-.04,p[:,1])*step(.09,.13,p[:,2]); return {'chest':1-t,'scarf':t}
    f.add(C,mesh(U(.015,scf,tail),(-.17,sh-.22,-.15),(.17,sh+.12,.26),.0125,lambda p,n:mix('#e0772f','#a94c1c',step(.5,-.7,n[:,1]))),tie)
    for a,b,c,n,box_ in ((S,E,R,'R',((-.32,sh-.30,-.08),(-.06,sh+.03,.26))),(S2,E2,R2,'L',((.06,sh-.44,-.08),(.30,sh+.03,.16)))): f.add(C,mesh(U(.01,tube([a,b,c],[.052,.047,.046],14,.02),ell(c,.048)),*box_,.0130,lambda p,m:mix('#e9dcc0','#c9b48c',step(.4,-.6,m[:,1]))),arm_skin(bones,n,.05))
    f.add(K,mesh(hand(HX,(.12,.28,.95),1.02,-1),(-.33,sh-.16,.15),(-.15,sh+.02,.34),.0068,'#b97b50'),'armR_3'); f.add(K,mesh(hand((R2[0]+.002,R2[1]-.028,R2[2]+.012),(.02,-.95,.25),1.02,1,False),(.13,sh-.55,.0),(.30,sh-.34,.16),.0068,'#b97b50'),'armL_3')
    x,z=st[0],st[2]; pole=sweep([(x-.004,.005,z),(x+.004,.25,z),(x+.003,.5,z),(x-.001,.75,z),(x-.003,1.0,z),(x,top,z),(x-.02,top+.075,z),(x-.075,top+.088,z),(x-.100,top+.045,z)],[.0145,.014,.0135,.0135,.0135,.0135,.012,.010,.006],9); f.add(C,(pole[0],pole[1],mix('#7a4e2a','#4f3018',.5+.5*np.sin(pole[0][:,1]*60)),pole[2]),'staff')
    lantern(f,C,'lantern_glow',LAMP,1.12,'lantern'); minicat(f,C,'keeper_eyes',(W+.018,sh+.012,-.012),.235,14,'buddy'); finish(f,path)
if __name__=='__main__': build(out('keeper'))
