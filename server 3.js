// Arm climb VR: serves the game and passes each player's position to the others. No packages needed.
const http=require('http'),fs=require('fs'),path=require('path'),zlib=require('zlib'),crypto=require('crypto');
const MAX=10,page=fs.readFileSync(path.join(__dirname,'index.html')),small=zlib.gzipSync(page);
const players=new Map(); // secret id -> {peer,presence,stream,seen}
const idOk=id=>/^[a-f0-9]{32}$/.test(id||'');
let dirty=false,beat=0;
http.createServer((req,res)=>{
  const url=new URL(req.url,'http://x'),id=url.searchParams.get('id');
  if(req.method==='GET'&&url.pathname==='/room'){
    if(!idOk(id)){res.writeHead(400);return res.end()}
    let p=players.get(id);
    if(!p){
      if(players.size>=MAX){res.writeHead(503);return res.end()}
      p={peer:crypto.createHash('sha1').update(id).digest('hex').slice(0,12),presence:{},seen:Date.now()};players.set(id,p);
    }
    res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-cache, no-transform','X-Accel-Buffering':'no'});
    res.write('retry: 1500\n\n');
    if(p.stream)p.stream.end();
    p.stream=res;p.seen=Date.now();dirty=true;
    req.on('close',()=>{if(p.stream===res){p.stream=null;p.seen=Date.now()}});
    return;
  }
  if(req.method==='POST'&&url.pathname==='/p'){
    const p=players.get(id);let body='';
    req.on('data',d=>{body+=d;if(body.length>4000)req.destroy()});
    req.on('end',()=>{
      try{const v=JSON.parse(body);if(p&&v&&typeof v==='object'&&!Array.isArray(v)){p.presence=v;p.seen=Date.now();dirty=true}}catch(e){}
      res.writeHead(p?204:409);res.end();
    });
    return;
  }
  if(req.method==='GET'&&(url.pathname==='/'||url.pathname==='/index.html')){
    const gz=/gzip/.test(req.headers['accept-encoding']||'');
    res.writeHead(200,Object.assign({'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-cache'},gz?{'Content-Encoding':'gzip'}:{}));
    return res.end(gz?small:page);
  }
  res.writeHead(404);res.end('Not found');
}).listen(process.env.PORT||3000,()=>console.log('Game running'));
setInterval(()=>{
  const now=Date.now();
  for(const[id,p]of players)if(now-p.seen>(p.stream?30000:8000)){ /* a busy headset can go quiet for a while */if(p.stream)p.stream.end();players.delete(id);dirty=true}
  if(!dirty&&now-beat<2000)return;
  dirty=false;beat=now;
  const msg=`data: ${JSON.stringify([...players.values()].filter(p=>p.stream).map(p=>[p.peer,p.presence]))}\n\n`;
  for(const p of players.values())if(p.stream&&p.stream.writableLength<65536)p.stream.write(msg);
},66);
