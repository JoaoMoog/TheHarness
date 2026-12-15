# Narração: uma faixa por passo (Kokoro pf_dora, pt-br). Só refaz o que mudou (cache pelo texto).
import json,re,os,hashlib,subprocess,sys
import soundfile as sf
from kokoro_onnx import Kokoro
KD=os.environ.get('KOKORO_DIR','kokoro'); k=Kokoro(os.path.join(KD,'kokoro-v1.0.onnx'),os.path.join(KD,'voices-v1.0.bin'))
REP=[('Azure DevOps','Ázur Dev Óps'),('Azure Boards','Ázur Bórds'),('Azure CLI','Ázur C L I'),('Azure','Ázur'),('GitHub Copilot','Guít Rãb Copáilot'),('GitHub','Guít Rãb'),('Copilot','Copáilot'),('Teams','Tíms'),
('CloudFormation','Cláud Formêichon'),('CloudWatch','Cláud Uótch'),('Cost Explorer','Cóst Explórer'),('Datadog','Dêita Dóg'),('DBeaver','Di Bíver'),('PostgreSQL','Póstgres'),('MySQL','Mai ésse quê éle'),('MariaDB','Maria D B'),('Aurora','Auróra'),
('hotfix','rót fíx'),('branch','brêntch'),('commits','comítis'),('commit','comíti'),('pipelines','páip láins'),('pipeline','páip láin'),('daily','dêili'),('Completed Work','Complíted Uôrk'),('AWS','A dáblio És'),('Amazon Polly','Ámazon Póli'),('Polly','Póli'),
('pull requests','púl requésts'),('pull request','púl requést'),('SQL','ésse quê éle'),('Excel','Écsel'),('cards','cárds'),('card','cárd'),('bugs','bãguis'),('bug','bãgui'),('feature','fítcher'),('Maestro','Maéstro'),
('VS Code','V S Cóud'),('Control','Contról'),('Ctrl','Contról'),('Enter','Ênter'),('Esc','Ésqui'),('Dev','Dév'),('QA','Q A'),('PO','P O'),('SRE','S R E'),('GMUD','gê múdi'),('DORA','Dóra'),('AGENTS.md','Êidjents ponto M D'),('release','rilíss'),
('backlog','béclóg'),('log','lóg'),('logs','lógs'),('login','lóguin'),('Leo','Léo'),('Thiago','Tiágo'),('online','onláin'),('Windows','Uíndous'),('download','dáunlôud'),('Sair','Saír'),('Ok','ôquei'),('ok','ôquei'),('dev','dév'),('IA','I A')]
def fix(s):
  for a,b in REP: s=re.sub(r'(?<![\wÀ-ú])'+re.escape(a)+r'(?![\wÀ-ú])',b,s)
  return s
st=json.load(open('build/steps.json'));ch=json.load(open('build/chapters.json'))
os.makedirs('build/audio',exist_ok=True);os.makedirs('build/cache',exist_ok=True)
for c in ch:
  for s in st.get(c['id'],[]):
    t=fix(s['say']);h=hashlib.md5(t.encode()).hexdigest()[:12];f=f'build/cache/{h}.mp3'
    if not os.path.exists(f):
      a,sr=k.create(t,voice='pf_dora',speed=1.0,lang='pt-br');sf.write('/tmp/x.wav',a,sr)
      subprocess.run(['ffmpeg','-y','-v','error','-i','/tmp/x.wav','-ac','1','-b:a','56k',f],check=True)
    s['audio']=h
json.dump(st,open('build/steps.json','w'),ensure_ascii=False,indent=1)
print('ok')
