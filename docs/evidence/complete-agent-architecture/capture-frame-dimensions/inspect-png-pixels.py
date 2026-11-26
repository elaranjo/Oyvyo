import sys,struct,zlib,json
for name in sys.argv[1:]:
 b=open(name,'rb').read();at=8;chunks=[];data=b''
 while at<len(b):
  size=struct.unpack('>I',b[at:at+4])[0];kind=b[at+4:at+8].decode();part=b[at+8:at+8+size];chunks.append((kind,size))
  if kind=='IHDR':w,h,depth,color,_,_,_=struct.unpack('>IIBBBBB',part)
  if kind=='IDAT':data+=part
  at+=size+12
 assert depth==8 and color in [2,6];channels=4 if color==6 else 3;stride=w*channels;raw=zlib.decompress(data);rows=[];at=0;prev=bytearray(stride)
 def paeth(a,b,c):
  p=a+b-c;pa,pb,pc=abs(p-a),abs(p-b),abs(p-c);return a if pa<=pb and pa<=pc else b if pb<=pc else c
 for y in range(h):
  kind=raw[at];at+=1;row=bytearray(raw[at:at+stride]);at+=stride
  for x in range(stride):
   a=row[x-channels]if x>=channels else 0;up=prev[x];c=prev[x-channels]if x>=channels else 0
   row[x]=(row[x]+(0 if kind==0 else a if kind==1 else up if kind==2 else (a+up)//2 if kind==3 else paeth(a,up,c)))&255
  rows.append(row);prev=row
 points=[(220,90),(220,125),(220,167)]if w==320 else [(440,180),(440,250),(440,334)]
 print(json.dumps({'name':name,'width':w,'height':h,'depth':depth,'color':color,'chunks':chunks,'pixels':[list(rows[y][x*channels:(x+1)*channels])for x,y in points]}))
