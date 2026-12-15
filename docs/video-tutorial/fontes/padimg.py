import sys,json
from PIL import Image
src,dst,ring=sys.argv[1],sys.argv[2],json.loads(sys.argv[3])
im=Image.open(src).convert('RGB');W,H=1440,900
s=min(W/im.width,H/im.height,1.0) if im.width>W or im.height>H else 1.0
im=im.resize((round(im.width*s),round(im.height*s)))
c=Image.new('RGB',(W,H),(11,15,23));ox=(W-im.width)//2;oy=(H-im.height)//2;c.paste(im,(ox,oy))
c=c.resize((int(W*1.5),int(H*1.5)),Image.LANCZOS);c.save(dst,quality=86)
print(json.dumps([round(ring[0]*s+ox),round(ring[1]*s+oy),round(ring[2]*s),round(ring[3]*s)] if ring else None))
