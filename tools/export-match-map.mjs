// Run after npm run build. The match server uses the campaign's high-resolution map data.
import {createServer} from 'node:http';
import {once} from 'node:events';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {gzipSync} from 'node:zlib';
import {chromium} from 'playwright';
import {BATTLE_MAPS} from '../src/lib/battle-rules.js';

const html=await readFile(new URL('../dist-single/index.html',import.meta.url));
const server=createServer((req,res)=>{
  res.setHeader('Content-Type','text/html; charset=utf-8');
  res.end(req.url==='/'?'<body></body>':html);
});
server.listen(0,'127.0.0.1');
await once(server,'listening');
const root=new URL('../server/maps/',import.meta.url);
await mkdir(root,{recursive:true});
let browser;
try {
  browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']});
  for(const district of BATTLE_MAPS){
    const page=await browser.newPage();
    try{
      await page.route('https://fonts.googleapis.com/**',route=>route.abort());
      await page.goto('http://127.0.0.1:'+server.address().port);
      await page.evaluate(id=>{const frame=document.createElement('iframe'); frame.src='/game#match-'+id; document.body.appendChild(frame);},district);
      const frame=page.frameLocator('iframe');
      await frame.locator('body').waitFor();
      const {voxels,heights,metadata}=await frame.locator('body').evaluate(()=>{
        const {cells,terrain,...metadata}=window.openMatchWorld('high').collisionGrid();
        function encode(bytes){
          const parts=[];
          for(let i=0;i<bytes.length;i+=8192) parts.push(String.fromCharCode(...bytes.subarray(i,i+8192)));
          return btoa(parts.join(''));
        }
        return {voxels:encode(cells),heights:encode(new Uint8Array(terrain.buffer)),metadata};
      },{timeout:120000});
      const binary=gzipSync(Buffer.concat([Buffer.from(voxels,'base64'),Buffer.from(heights,'base64')]));
      const files=[[district+'.json',Buffer.from(JSON.stringify(metadata)+'\n')],[district+'.gz',binary]];
      for(const [name,data] of files){
        const file=new URL(name,root);
        if(process.argv.includes('--check')){
          if(!(await readFile(file)).equals(data)) throw Error(name+' differs');
        }else await writeFile(file,data);
      }
      console.log(district,binary.length,'compressed bytes');
    }finally{await page.close();}
  }
}finally{await browser?.close();server.close();}
