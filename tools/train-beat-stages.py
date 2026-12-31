# Trains the sleep stage model in src/stages.js, from the time between heartbeats, and tests it on people it has not seen.
# Data: Haaglanden Medisch Centrum sleep staging database 1.0.0, PhysioNet, Creative Commons Attribution 4.0.
# python3 tools/train-beat-stages.py folder     downloads about 17 GB a file at a time, keeps only the heartbeats,
# and writes folder/beats.json (the weights) in about ten minutes on four cores.
import numpy as np,subprocess,sys,os,glob,json,warnings; warnings.filterwarnings('ignore')
from concurrent.futures import ProcessPoolExecutor
from scipy.signal import butter,sosfiltfilt,find_peaks
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import cohen_kappa_score
OUT=sys.argv[1]
B='https://physionet-open.s3.amazonaws.com/hmc-sleep-staging/1.0.0/recordings/'
def beats(x,fs):
    s=butter(3,[5,20],'band',fs=fs,output='sos'); y=sosfiltfilt(s,x); e=np.convolve(np.gradient(y)**2,np.ones(int(.12*fs))/int(.12*fs),'same')
    out=[]; W=30*fs
    for a in range(0,len(x),W):
        A=max(0,a-2*fs);z=e[A:a+W+2*fs]; 
        if len(z)<5*fs or z.max()<=0: continue
        t=.25*np.percentile(z,98); p,_=find_peaks(z,height=t,distance=int(.33*fs)); p=p+A; out+=[q for q in p if a<=q<a+W]
    out=np.array(sorted(set(out)),int); r=[]
    k=int(.08*fs)
    for q in out:   # sharpen to the R wave itself, with a parabola for sub-sample time
        a=max(1,q-k);b=min(len(y)-1,q+k); s=np.abs(y[a:b]); 
        if len(s)<3: continue
        i=a+int(s.argmax()); 
        if i<1 or i>=len(y)-1: continue
        u,v,w=np.abs(y[i-1:i+2]); d=u-2*v+w; r.append((i+(0 if d==0 else .5*(u-w)/d))/fs)
    r=np.array(r); keep=np.r_[True,np.diff(r)>.3] if len(r) else r; return r[keep]
def one(i):
    out=f'{OUT}/{i}.npz'
    if os.path.exists(out): return i,'have'
    try:
        f=f'{OUT}/{i}.edf'; subprocess.run(['curl','-sf','--retry','3','-o',f,B+i+'.edf'],check=True); t=subprocess.run(['curl','-sf','--retry','3',B+i+'_sleepscoring.txt'],check=True,capture_output=True,text=True).stdout
        b=open(f,'rb').read(); os.remove(f); ns=int(b[252:256]); n=int(b[236:244]); dur=float(b[244:252]); H=b[256:256+ns*256]
        lab=[H[j*16:(j+1)*16].decode('latin1').strip() for j in range(ns)]; g=lambda o,w:[H[ns*o+j*w:ns*o+(j+1)*w].decode('latin1') for j in range(ns)]
        sp=[int(v) for v in g(216,8)]; k=[j for j,l in enumerate(lab) if 'ECG' in l.upper() or 'EKG' in l.upper()][0]
        D=np.frombuffer(b,'<i2',offset=256*(ns+1)); D=D[:n*sum(sp)].reshape(-1,sum(sp)); o=sum(sp[:k]); x=D[:,o:o+sp[k]].reshape(-1).astype(np.float32); fs=int(sp[k]/dur)
        L=[]
        for l in t.splitlines()[1:]:
            q=[v.strip() for v in l.split(',')]
            if len(q)>4 and q[4].startswith('Sleep stage '):
                s={'W':0,'N1':1,'N2':1,'N3':2,'R':3}.get(q[4][12:],-1); L.append((float(q[2]),s))
        r=beats(x,fs); np.savez(out,beats=r,lab=np.array(L)); return i,len(r)/(len(x)/fs/60)
    except Exception as e: return i,repr(e)[:80]
def gauss(x,s):
    r=int(3*s); k=np.exp(-.5*(np.arange(-r,r+1)/s)**2); n=np.convolve(np.ones(len(x)),k,'same') if len(x)>=len(k) else np.array([k[max(0,r-i):r+len(x)-i].sum() for i in range(len(x))])
    y=np.array([ (x[max(0,i-r):i+r+1]*k[max(0,r-i):r+len(x)-i]).sum() for i in range(len(x))]); d=np.array([k[max(0,r-i):r+len(x)-i].sum() for i in range(len(x))]); return y/d
z=lambda v:(v-v.mean())/(v.std()+1e-6)
def feats(h,t):
    n=len(h); med=np.median(h); u=(h-med)/6
    g={s:gauss(u,s) for s in (1,4,14,40)}
    F=[g[1],g[4],g[14],g[40],np.abs(g[4]-g[14]),np.abs(g[14]-g[40]), g[4]-g[14], g[14]-g[40]]
    d=np.abs(np.diff(u,prepend=u[0]))
    for s in (2,6,16,40): F.append(z(np.log(gauss(d,s)+.02)))
    for s in (4,12,30): F.append(z(np.log(np.sqrt(np.maximum(0,gauss(u*u,s)-gauss(u,s)**2))+.02)))
    F+= [t,t*t/8,np.exp(-t/.3),np.cos(2*np.pi*t/1.6),np.sin(2*np.pi*t/1.6)]
    # asymmetry
    F.append(np.roll(g[4],10)-g[4]); F.append(np.roll(g[4],-10)-g[4])
    return np.array(F).T
FR=np.arange(.04,.501,.01)
def night(a):
    f,jit,drop,seed=a; r=np.random.default_rng(seed)
    d=np.load(f); b=d['beats']; b=np.sort(b+r.normal(0,jit/1000,len(b))) if jit else b; L=d['lab']; L=L[L[:,1]>=0]
    if len(L)<300 or len(b)<5000: return None
    sl=np.where(L[:,1]>0)[0]
    if len(sl)<240: return None
    L=L[max(0,sl[0]-20):sl[-1]+21]
    if not np.all(np.diff(L[:,0])==30): # keep an even grid
        T=np.arange(L[0,0],L[-1,0]+1,30); y=np.full(len(T),-1); y[((L[:,0]-L[0,0])/30).round().astype(int).clip(0,len(T)-1)]=L[:,1]
    else: T=L[:,0]; y=L[:,1].astype(int)
    rr=np.diff(b)*1000; t=b[1:]; ok=(rr>330)&(rr<1900)
    m=np.array([np.median(rr[max(0,i-5):i+6]) for i in range(len(rr))]); ok&=np.abs(rr-m)<.25*m; ok&=r.random(len(rr))>=drop
    pair=np.r_[False,ok[1:]&ok[:-1]]
    return rrfeats(t,rr,ok,pair,T,y)
def rrfeats(t,rr,ok,pair,T,y):
    n=len(T); h=np.full(n,np.nan); Q=np.full((n,8),np.nan); good=0
    a0=np.searchsorted(t,T); a1=np.searchsorted(t,T+30)
    for i in range(n):
        s=slice(a0[i],a1[i]); v=rr[s][ok[s]]
        if len(v)>=8: h[i]=60000/v.mean(); good+=1
        c=T[i]+15; A,B=np.searchsorted(t,[c-75,c+75]); s=slice(A,B); q=ok[s]
        if q.sum()<70 or q.mean()<.8: continue
        v=rr[s][q]; tt=t[s][q]; dv=np.diff(rr[A-1:B])[pair[s]] if A>0 else np.diff(v)
        rm=np.sqrt((dv**2).mean()); sd=v.std()
        g=np.arange(c-75,c+75,.5); x=np.interp(g,tt,v); k=np.polyfit(g-c,x,1); x=(x-np.polyval(k,g-c))*np.hanning(len(g))
        P=np.abs(np.exp(-2j*np.pi*np.outer(FR,g-c))@x)**2; lf=P[FR<.15].sum(); hf=P[(FR>=.15)&(FR<.4)].sum(); H=P*((FR>=.13)&(FR<.45)); p=H.argmax()
        pk=P[max(0,p-1):p+2].sum()/max(1e-9,H.sum())
        # turning: how often beat changes flip direction
        Q[i]=[np.log(rm+1),np.log(sd+1),np.log(lf+1),np.log(hf+1),np.log((lf+1)/(hf+1)),pk,FR[p],np.mean(dv[1:]*dv[:-1]<0) if len(dv)>2 else .5]
    if np.isnan(h).mean()>.1 or np.isnan(Q[:,0]).mean()>.25: return None
    ix=np.arange(n); fill=lambda v:np.interp(ix,ix[~np.isnan(v)],v[~np.isnan(v)])
    h=fill(h); Q=np.array([fill(q) for q in Q.T]).T
    return h,Q,y
def rz(v): m=np.median(v); s=(np.percentile(v,75)-np.percentile(v,25))/1.35; return np.clip((v-m)/(s+1e-6),-4,4)
def full(h,Q):
    t=np.arange(len(h))/120; F=[feats(h,t)]; dr=np.abs(np.diff(Q[:,6],prepend=Q[0,6])); R=np.c_[Q,dr]
    X=[]
    for q in R.T:
        z0=rz(q) if q is not R[:,8] else q*20
        for s in (1.5,5,15): X.append(gauss(z0,s))
    F.append(np.array(X).T); F.append(np.c_[gauss(Q[:,6],3)*10-2.5,gauss(Q[:,5],3)*4-2,gauss(Q[:,7],3)*4-2]); return np.hstack(F)
def cut(h,Q,y): # as in the app: waking spells of two minutes or more are taken out first
    k=np.ones(len(y),bool); i=0
    while i<len(y):
        j=i
        while j<len(y) and y[j]==0: j+=1
        if j-i>=4: k[i:j]=False
        i=max(j,i+1)
    return h[k],Q[k],y[k]
def one_night(a):
    q=night(a)
    if q is None: return None
    h,Q,y=cut(*q); g=full(h,Q); return np.hstack([g,np.clip(g**2,0,9)]),y
def rates(Ys):
    A=np.ones((4,4))
    for y in Ys:
        a,b=y[:-1],y[1:]; k=(a>=0)&(b>=0); np.add.at(A,(a[k],b[k]),1)
    return A/A.sum(1,keepdims=True)
def hmm(P,A,pi,pw):
    P=P.copy(); P[:,0]=1e-9; E=P**pw/pi**(pw*.5); n=len(P); al=np.zeros_like(P);be=np.ones_like(P); al[0]=E[0]/E[0].sum()
    for i in range(1,n): al[i]=(al[i-1]@A)*E[i]; al[i]/=al[i].sum()
    for i in range(n-2,-1,-1): be[i]=A@(E[i+1]*be[i+1]); be[i]/=be[i].sum()
    return (al*be).argmax(1)
def fit(ids):
    L=[c[j] for j in ids for c in COPIES if c[j] is not None]; x=np.vstack([q[0] for q in L]); y=np.concatenate([q[1] for q in L]); ok=y>=0; x,y=x[ok],y[ok]; mu,sd=x.mean(0),x.std(0)+1e-9
    return LogisticRegression(C=.0015,max_iter=300).fit((x-mu)/sd,y),mu,sd,rates([COPIES[0][j][1] for j in ids]),np.bincount(y)/len(y)
def fold(k): return fit([j for j in range(N) if FO[j]!=k])
if __name__=='__main__':
    os.makedirs(OUT,exist_ok=True); R=subprocess.run(['curl','-sf',B.replace('recordings/','RECORDS')],check=True,capture_output=True,text=True).stdout.split()
    with ProcessPoolExecutor(4) as ex:
        print('not read:',[q for q in ex.map(one,[l.split('/')[-1][:-4] for l in R]) if isinstance(q[1],str) and q[1]!='have'])
        F=sorted(glob.glob(OUT+'/*.npz')); clean=list(ex.map(one_night,[(f,0,0,0) for f in F])); keep=[i for i,q in enumerate(clean) if q]; F=[F[i] for i in keep]; N=len(F); r=np.random.default_rng(9)
        COPIES=[[clean[i] for i in keep]]+[list(ex.map(one_night,[(f,float(r.uniform(3,25)),float(r.uniform(0,.1)),j) for j,f in enumerate(F)])) for _ in range(2)]
        TEST=[(0,0,COPIES[0])]+[(j,d,list(ex.map(one_night,[(f,j,d,3) for f in F]))) for j,d in ((8,.05),(20,.1))]
    FO=np.random.default_rng(0).permutation(N)%6
    with ProcessPoolExecutor(3) as ex: Ms=list(ex.map(fold,range(6)))
    for jit,drop,T in TEST:
        t=[];s=[]
        for j,q in enumerate(T):
            if q is None: continue
            m,mu,sd,A,pi=Ms[FO[j]]; k=q[1]>0; t.append(q[1][k]); s.append(hmm(m.predict_proba((q[0]-mu)/sd),A,pi,.35)[k])
        e=lambda c:np.mean([abs(100*np.mean(a==c)-100*np.mean(b==c)) for a,b in zip(t,s)]); a,b=np.concatenate(t),np.concatenate(s)
        print('beats %d ms off, %d%% lost, %d nights: asleep kappa %.3f, right %.3f, share off by deep %.1f, REM %.1f points'%(jit,100*drop,len(t),cohen_kappa_score(a,b),np.mean(a==b),e(2),e(3)),flush=True)
    m,mu,sd,A,pi=fit(range(N)); W=m.coef_/sd; c=m.intercept_-(m.coef_*mu/sd).sum(1); f4=lambda v:[float('%.4g'%q) for q in v]
    json.dump(dict(w=[f4(q) for q in W],b=f4(c),a=[f4(q) for q in A],pi=f4(pi)),open(OUT+'/beats.json','w'))
