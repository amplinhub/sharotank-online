// Run after npm run build. The match server uses the exact voxel grid from the client generator.
import { createServer } from 'node:http';
import { once } from 'node:events';
import { readFile, writeFile } from 'node:fs/promises';
import { gzipSync, gunzipSync } from 'node:zlib';
import { chromium } from 'playwright';

const html=await readFile(new URL('../dist-single/index.html',import.meta.url));
const server=createServer((req,res)=>{
  res.setHeader('Content-Type','text/html; charset=utf-8');
  res.end(req.url==='/'?'<iframe src="/game#match-west"></iframe>':html);
});
server.listen(0,'127.0.0.1');
await once(server,'listening');
let browser;
try {
  browser=await chromium.launch({args:['--enable-unsafe-swiftshader']});
  const page=await browser.newPage();
  page.on('pageerror',e=>console.error(e.message));
  await page.goto('http://127.0.0.1:'+server.address().port);
  const frame=page.frames().find(f=>f.url().endsWith('#match-west'));
  const encoded=await frame.evaluate(()=>{
    const world=window.openMatchWorld();
    const {cells,...metadata}=world.collisionGrid(); let bytes='';
    for(let offset=0;offset<cells.length;offset+=8192) bytes+=String.fromCharCode(...cells.subarray(offset,offset+8192));
    return {bytes:btoa(bytes),metadata};
  });
  const data=Buffer.from(encoded.bytes,'base64');
  const file=new URL('../server/west.vox.gz',import.meta.url);
  const metaFile=new URL('../server/west-map.json',import.meta.url);
  const meta=JSON.stringify(encoded.metadata)+'\n';
  if(process.argv.includes('--check')){
    if(await readFile(metaFile,'utf8')!==meta) throw Error('Map metadata differs');
    if(!gunzipSync(await readFile(file)).equals(data)) throw Error('Client and server maps differ');
  } else { await writeFile(file,gzipSync(data)); await writeFile(metaFile,meta); }
  console.log('west:',data.length,'voxels');
} finally { await browser?.close(); server.close(); }
