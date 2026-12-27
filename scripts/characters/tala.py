"""Little Tala. Her kitten is a lighter copy of the cat. Run: python scripts/characters/tala.py"""
from props import *
import cat

H=V(0,.93,.02); hs=1.06; sh=.715; hip=.40; LX=.060
R=((-.150,sh-.075,0),(-.178,sh-.19,.012),(-.172,sh-.285,.075)); Q=((.150,sh-.075,0),(.182,sh-.185,-.004),(.196,sh-.290,.036)); SX=.176

def build(path):
    LAMP=V(-.172,sh-.505,.122); bones=person(hip,sh,H,hs,LX,{'L':Q,'R':R})+[('bag','body',(.165,hip+.10,.06)),('lantern','armR_3',(-.172,sh-.505+.099+.05,.122)),('glow','lantern',tuple(LAMP))]
    f=Figure(bones); f.material('tala_cloth',rough=.85); f.material('tala_skin',rough=.6); f.material('tala_eyes',rough=.16); f.material('lantern_glow',rough=.4,glow=(1,.78,.35)); C,K='tala_cloth','tala_skin'
    hd,pt,sk=face(f,K,'tala_eyes',H,hs,'#c98a5e',('#5a3418','#a9672f'),'#2a1a14',lash=.006,ex=.064,er=(.034,.043),smile=2.6); a,b=(0,sh-.02,0),(0,H[1]-.1,0)
    f.add(K,mesh(U(.028,hd,cone(a,b,.042,.045)),(-.22,sh-.05,-.2),(.22,H[1]+.21,.24),.0096,pt),neck_skin(sk,a,b,.043))
    k=lambda P,r:tube([H+V(*q)*hs for q in P],[x*hs for x in r],24,.016); o=lambda x,y,z:H+V(x,y,z)*hs; M=rot(-7,0,5); hy=H[1]+.105*hs
    cap=cut(ell(o(0,.018,-.022),(.176*hs,.176*hs,.170*hs)),both(lambda p:p[...,1]-(H[1]+.066*hs),lambda p:-(p[...,2]-H[2]),.03),.02); bob=U(.03,mir(k([(.150,.07,.0),(.172,-.02,.012),(.160,-.115,.036)],[.042,.044,.026])),mir(k([(.10,.02,-.10),(.128,-.06,-.095),(.118,-.128,-.066)],[.07,.066,.036])),k([(0,.02,-.12),(0,-.07,-.125),(0,-.135,-.10)],[.08,.074,.04]))
    fr=U(.007,*[k([(x,.155,.085),(x*1.35,.115,.138),(x*1.62,.062-.10*abs(x),.146-abs(x)*.42)],[.032,.029,.006]) for x in (-.085,-.045,-.004,.037,.077)]); inn=at(lathe([(.284,-.085),(.280,-.034),(.248,-.008),(.190,.028),(.114,.066),(.040,.084),(.004,.087)]),(0,hy,-.008),M)
    hair=both(U(.012,cap,bob,fr),lambda q:np.minimum(inn(q),q[...,1]-(H[1]+.050*hs)),.002); f.add(K,mesh(hair,(-.25,H[1]-.20,-.24),(.25,H[1]+.22,.25),.0110,lambda p,n:mix('#33241f','#15100f',step(.6,-.6,n[:,1]))),'head')
    def green(v,n,A,row,col): q=(v-V(0,hy,-.008))@M; r=np.hypot(q[:,0],q[:,2]); c=mix('#4f9142','#2f6a34',step(.05,.27,r)); return mix(c,'#a9cf7a',(col%12==0)*step(.29,.05,r)*.9)
    f.add(C,cloth([(.285,-.012),(.262,.012),(.205,.050),(.130,.088),(.055,.108),(.004,.112)],16,72,green,wave=lambda a,y:.014*np.sin(a*7)*step(.09,.0,y),thick=.010,shape=lambda P:P@M.T+V(0,hy,-.008)),'head'); f.add(C,flat(sweep([(0,hy+.09,-.02),(.004,hy+.135,-.03),(.028,hy+.175,-.03),(.062,hy+.180,-.024)],[.015,.011,.009,.007]),'#6f8f3e'),'head')
    sq=lambda P:P*V(1,1,.91); sk2=skirt(hip,hip+.16,hip-.13,.85)
    def orange(v,n,A,row,col): return mix(mix('#e8792e','#b4531b',step(.3,-.8,n[:,1])*.6+.35*step(-.3,.8,-np.sin(A*9+.4))*step(hip+.13,hip-.05,v[:,1])),'#fbf1e0',(row<=2).astype(float))
    prof=[(.196,hip-.135),(.188,hip-.115),(.155,hip+.02),(.108,hip+.155),(.108,sh-.06),(.094,sh-.01),(.046,sh+.014)]; wv=lambda a,y:.013*np.sin(a*9+.4)*step(hip+.13,hip-.12,y); dr=lathe(prof,(0,0,0),wv); drs=lambda p:dr(p*V(1,1,1.1))
    f.add(C,cloth(prof,24,80,orange,wave=wv,shape=sq),sk2)
    for s,n in ((1,'L'),(-1,'R')): f.add(C,mesh(ell((s*.122,sh-.052,0),(.056,.052,.054),rot(0,0,-24*s)),(s*.122-.075,sh-.12,-.07),(s*.122+.075,sh+.02,.07),.0092,lambda p,m:mix('#e8792e','#b4531b',step(.3,-.8,m[:,1]))),lambda p,s=s,n=n:(lambda t:{'chest':1-t,f'arm{n}_1':t})(step(.09,.15,p[:,0]*s)))
    f.add(C,mesh(U(.010,mir(ell((.034,sh-.004,.076),(.040,.013,.030),rot(28,20,-14))),mir(ell((.05,sh+.006,.0),(.036,.013,.066)))),(-.12,sh-.05,-.09),(.12,sh+.04,.13),.0070,'#fbf1e0'),'chest')
    for y in (sh-.055,sh-.105,sh-.155): f.add(C,ball((0,y,front(drs,0,y)),(.0085,.0085,.006),'#fbf1e0',seg=10,rows=6),'chest')
    lx=LX; leg=mir(U(.022,tube([(lx,hip,0),(lx+.002,.20,.005),(lx+.003,.055,-.004)],[.052,.038,.029],16,.02),ell((lx+.006,.032,.032),(.034,.026,.062)))); ls=legs_skin(bones,(.052,.038)); f.add(K,mesh(leg,(-.13,.0,-.07),(.13,hip+.06,.11),.0105,'#c98a5e'),ls)
    for s,n,j,h in ((1,'L',Q,hand((.197,sh-.305,.042),(.05,-.95,.22),.86,1,False)),(-1,'R',R,hand((-.172,sh-.300,.090),(0,-.75,.62),.86,-1))):
        f.add(K,mesh(U(.012,tube(j,[.034,.029,.025],14,.02),h),(s*.19-.075,sh-.42,-.06),(s*.19+.075,sh-.03,.18),.0072,'#c98a5e'),arm_skin(bones,n,.03,False))
    sole=mir(both(ell((lx+.006,.012,.030),(.044,.05,.074)),lambda p:np.abs(p[...,1]-.010)-.010,.004)); f.add(C,mesh(sole,(-.13,-.006,-.06),(.13,.028,.12),.0068,'#6b4226'),ls)
    for s,n in ((1,'L'),(-1,'R')): f.add(C,ring((s*(lx+.006),.036,.048),.036,.0085,'#6b4226',rot(72),16,6),f'leg{n}_3'); f.add(C,ring((s*(lx+.003),.062,-.004),.031,.008,'#6b4226',None,16,6),f'leg{n}_3')
    bag=U(.004,box((SX,hip+.03,.070),(.030,.056,.070),.018,rot(0,-20)),box((SX+.012,hip+.056,.074),(.028,.034,.074),.014,rot(0,-20))); f.add(C,mesh(bag,(.10,hip-.05,-.03),(.27,hip+.12,.18),.0110,'#8a5630'),'bag'); f.add(C,flat(sweep([(-.085,sh+.004,.052),(-.05,sh-.07,.105),(-.01,sh-.13,.118),(.085,hip+.13,.128),(.165,hip+.085,.095)],[.0115]*5),'#6b4226'),chain(['chest','body'],[hip+.16])); f.add(C,ball((SX+.014,hip+.028,.150),(.010,.010,.006),'#d9a441',seg=10,rows=6),'bag')
    lantern(f,C,'lantern_glow',LAMP,.90,'lantern'); finish(f,path)
if __name__=='__main__': build(out('tala')); cat.build(out('kitten'),1.9)
