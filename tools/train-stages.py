# Trains the sleep stage model in src/scores.js and tests it on people it has not seen.
# Data: Walch O. Motion and heart rate from a wrist-worn wearable and labeled sleep from
# polysomnography (sleep-accel 1.0.0), PhysioNet, 2019. Open Data Commons Attribution.
# Get heart_rate/*, labels/* and save them as hr_<id>.txt and lab_<id>.txt in one folder, and
# motion/* averaged to one line a second as mot_<id>.txt: second, any number, x, y, z in g.
# Then run this there: python3 train-stages.py. It writes model.json: hr (heart rate alone) and move (with movement).
import numpy as np,glob,warnings; warnings.filterwarnings('ignore')
from sklearn.linear_model import LogisticRegression
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.metrics import cohen_kappa_score,accuracy_score,confusion_matrix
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
def quad(X):
    b=X[:,:24]; q=[X,X**2]; idx=[(1,9),(2,10),(2,13),(3,11),(1,15),(2,15),(3,15),(9,15),(10,15),(13,15),(9,13),(5,10),(4,9)]
    return np.hstack([X,np.clip(X**2,0,9)]+[ (X[:,a]*X[:,c])[:,None] for a,c in idx])
def move(i,T):
    M=np.loadtxt(f'mot_{i}.txt'); M=M[np.argsort(M[:,0])]; v=M[:,2:5]; dt=np.diff(M[:,0],prepend=M[0,0]-1)
    j=np.r_[0,np.sqrt((np.diff(v,axis=0)**2).sum(1))]; j[dt>2]=0
    k=np.searchsorted(M[:,0],T); e=np.searchsorted(M[:,0],T+30)
    big=np.array([[(j[a:b]>q).mean() if b-a>=15 else np.nan for q in (.02,.1)] for a,b in zip(k,e)])
    P=np.array([np.median(v[a:b],0) if b-a>=15 else [np.nan]*3 for a,b in zip(k,e)]); turn=np.r_[0,np.sqrt((np.diff(P,axis=0)**2).sum(1))]
    if np.isnan(big).mean()>.2: return None
    return np.nan_to_num(np.c_[big,np.minimum(turn,1)])
def mf(m):
    F=[]
    for c in range(3):
        for s in (1,4,14): F.append(np.sqrt(gauss(m[:,c],s)))
    a=m[:,0]>.1; n=len(a)
    since=np.zeros(n); q=0
    for i in range(n): q=0 if a[i] else q+1; since[i]=q
    until=np.zeros(n); q=0
    for i in range(n-1,-1,-1): q=0 if a[i] else q+1; until[i]=q
    F+=[np.log1p(since),np.log1p(until),np.log1p(np.minimum(since,until))]
    return np.array(F).T
D=[]
for f in sorted(glob.glob('lab_*.txt')):
    i=f[4:-4]; L=np.loadtxt(f); H=np.loadtxt(f'hr_{i}.txt',delimiter=','); M=None
    H=H[np.argsort(H[:,0])]; L=L[L[:,1]>=0]
    # trim to first/last sleep -/+ 15 min : the app has a sleep window
    sl=np.where(L[:,1]>0)[0]
    if len(sl)<200: continue
    a=max(0,sl[0]-20); b=min(len(L),sl[-1]+20); L=L[a:b]; T=L[:,0]
    h=np.array([ (lambda v: v.mean() if len(v) else np.nan)(H[(H[:,0]>=t)&(H[:,0]<t+30),1]) for t in T]); ok=~np.isnan(h)
    if ok.mean()<.8: print('skip',i,ok.mean()); continue
    h=np.interp(T,T[ok],h[ok])
    m=move(i,T)
    y=np.array([{0:0,1:1,2:1,3:2,4:2,5:3}[int(x)] for x in L[:,1]]); t=(T-T[0])/3600
    D.append((i,h,t,m,y))
print(len(D),'nights', 'motion ok',sum(d[3] is not None for d in D), 'class share',np.bincount(np.concatenate([d[4] for d in D]))/sum(len(d[4]) for d in D))
def trans(ys):
    A=np.ones((4,4)); 
    for y in ys:
        for a,b in zip(y[:-1],y[1:]):A[a,b]+=1
    return A/A.sum(1,keepdims=True)
def fb(P,A,pi,power):
    E=(P/pi)**power; n=len(P); al=np.zeros_like(P);be=np.ones_like(P); al[0]=pi*E[0];al[0]/=al[0].sum()
    for i in range(1,n): al[i]=(al[i-1]@A)*E[i]; al[i]/=al[i].sum()
    for i in range(n-2,-1,-1): be[i]=A@(E[i+1]*be[i+1]); be[i]/=be[i].sum()
    g=al*be; return g/g.sum(1,keepdims=True)

import json
from concurrent.futures import ProcessPoolExecutor
D=[d for d in D if d[3] is not None]; Y=[d[4] for d in D]
pi=np.bincount(np.concatenate(Y))/sum(map(len,Y)); A=trans(Y)
def fb2(P,pw,q):
    E=P**pw/pi**(pw*q); n=len(P); al=np.zeros_like(P);be=np.ones_like(P); al[0]=E[0]/E[0].sum()
    for i in range(1,n): al[i]=(al[i-1]@A)*E[i]; al[i]/=al[i].sum()
    for i in range(n-2,-1,-1): be[i]=A@(E[i+1]*be[i+1]); be[i]/=be[i].sum()
    g=al*be; return g/g.sum(1,keepdims=True)
def fit(X,y): mu,sd=X.mean(0),X.std(0)+1e-9; return LogisticRegression(C=.01,max_iter=500).fit((X-mu)/sd,y),mu,sd
def one(a):
    X,k=a; tr=[j for j in range(len(D)) if j!=k]; m,mu,sd=fit(np.vstack([X[j] for j in tr]),np.concatenate([Y[j] for j in tr])); return m.predict_proba((X[k]-mu)/sd)
if __name__=='__main__':
    H=[quad(feats(d[1],d[2])) for d in D]; out=dict(a=[[float('%.4g'%v) for v in r] for r in A],pi=[round(float(v),4) for v in pi])
    for name,X,pw in (('hr',H,.2),('move',[np.hstack([h,mf(d[3])]) for h,d in zip(H,D)],.3)):
        with ProcessPoolExecutor(4) as ex: O=list(ex.map(one,[(X,k) for k in range(len(D))]))
        pr=[fb2(P,pw,.5).argmax(1) for P in O]; a,b=np.concatenate(Y),np.concatenate(pr)
        print(name,'acc %.3f k %.3f asleep/awake %.3f'%(accuracy_score(a,b),cohen_kappa_score(a,b),accuracy_score(a>0,b>0)),'recall w,l,d,r',np.round(confusion_matrix(a,b,normalize='true').diagonal(),2))
        m,mu,sd=fit(np.vstack(X),np.concatenate(Y)); W=m.coef_/sd; c=m.intercept_-(m.coef_*mu/sd).sum(1)
        out[name]=dict(w=[[float('%.4g'%v) for v in r] for r in W],b=[round(float(v),4) for v in c])
    json.dump(out,open('model.json','w'))
    # one night, to check the app's own code against this file
    i=D[3][0]; f=mf(D[3][3]); json.dump(dict(id=i,h=D[3][1].tolist(),m=D[3][3].tolist(),f=f.tolist(),st=fb2(np.exp((lambda e:e-e.max(1,keepdims=True))(np.hstack([H[3],f])@np.array(out['move']['w']).T+out['move']['b'])),.3,.5).argmax(1).tolist()),open('case.json','w'))
