// 本機預覽固定只接受本機連線。
import {createServer} from 'node:http';import {readFile} from 'node:fs/promises';
const mime={html:'text/html; charset=utf-8',mjs:'text/javascript; charset=utf-8',js:'text/javascript; charset=utf-8',css:'text/css; charset=utf-8',svg:'image/svg+xml',png:'image/png',webmanifest:'application/manifest+json'};
createServer(async(req,res)=>{const p=new URL(req.url,'http://localhost').pathname;const f=p==='/'?'index.html':p.slice(1);
try{if(!/^[a-z0-9.-]+$/.test(f))throw Error();const b=await readFile(new URL('./public/'+f,import.meta.url));res.setHeader('Content-Type',mime[f.split('.').at(-1)]||'text/plain');res.end(b)}catch{res.writeHead(404);res.end('找不到檔案')}}).listen(8796,'127.0.0.1',()=>console.log('http://localhost:8796/'));