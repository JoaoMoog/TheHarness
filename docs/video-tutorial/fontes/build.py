import json,subprocess,os,shutil
OUT=os.environ.get('OUT','..')  # a página fica em docs/video-tutorial
from PIL import Image
st=json.load(open('build/steps.json'));ch=json.load(open('build/chapters.json'))
os.makedirs(OUT+'/img',exist_ok=True);os.makedirs(OUT+'/audio',exist_ok=True)
def dur(f): return float(subprocess.check_output(['ffprobe','-v','error','-show_entries','format=duration','-of','csv=p=0',f]))
chaps=[];used_i=set();used_a=set()
for c in ch:
  steps=[]
  for s in st.get(c['id'],[]):
    w=f"{OUT}/img/{s['img']}.webp"
    if not os.path.exists(w) or os.path.getmtime(w)<os.path.getmtime(f"build/shots/{s['img']}.jpg"):
      Image.open(f"build/shots/{s['img']}.jpg").save(w,'WEBP',quality=80,method=4)
    a=f"{OUT}/audio/{s['audio']}.mp3"
    if not os.path.exists(a): shutil.copy(f"build/cache/{s['audio']}.mp3",a)
    used_i.add(os.path.basename(w));used_a.add(os.path.basename(a))
    steps.append({'img':s['img'],'ring':s['ring'],'cam':s['cam'],'say':s['say'],'lab':s['lab'],'a':s['audio'],'d':round(dur(a),2)})
  if steps: chaps.append({'id':c['id'],'t':c['chap'],'s':steps})
for f in os.listdir(OUT+'/img'):
  if f not in used_i: os.remove(OUT+'/img/'+f)
for f in os.listdir(OUT+'/audio'):
  if f not in used_a: os.remove(OUT+'/audio/'+f)
h=open('template.html').read().replace('__DATA__',json.dumps(chaps,ensure_ascii=False))
open(OUT+'/index.html','w').write(h)
T=sum(x['d']+0.8 for c in chaps for x in c['s'])+1.6*len(chaps)
print(len(chaps),'capítulos',sum(len(c['s']) for c in chaps),'passos',round(T/60,1),'min')
