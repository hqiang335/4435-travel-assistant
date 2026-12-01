import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {fileURLToPath} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';

test('compatibility preview routes location conversion without swallowing page and map requests', {timeout:30000}, async t=>{
 const reserve=createServer();await new Promise(resolve=>reserve.listen(0,'127.0.0.1',resolve));const port=reserve.address().port;await new Promise(resolve=>reserve.close(resolve));
 const cwd=fileURLToPath(new URL('..',import.meta.url));
 const child=spawn(process.execPath,['scripts/preview-local.mjs','--port',String(port)],{cwd,env:{...process.env,MANXING_DB_PATH:':memory:',AMAP_WEB_SERVICE_KEY:'',AMAP_JS_KEY:'',AMAP_SECURITY_JS_CODE:''},stdio:['ignore','pipe','pipe'],windowsHide:true});
 t.after(()=>{child.kill();});let output='';child.stdout.on('data',x=>{output+=x;});child.stderr.on('data',x=>{output+=x;});
 const origin='http://127.0.0.1:'+port;
 for(let n=0;!output.includes('Local:')&&n<150;n++){if(child.exitCode!==null)throw Error('Preview exited before listening');await delay(100);}
 assert.ok(output.includes('Local:'),'Preview must start');
 const root=await fetch(origin);assert.equal(root.status,200);assert.match(await root.text(),/demo\/app.js/);
 const config=await fetch(origin+'/api/map-config');assert.equal(config.status,200);assert.equal((await config.json()).enabled,false);
 const method=await fetch(origin+'/api/location/convert');assert.equal(method.status,405);
 const invalid=await fetch(origin+'/api/location/convert',{method:'POST',body:'{}'});assert.equal(invalid.status,400);assert.match((await invalid.json()).message,/格式/);
 const missingConfig=await fetch(origin+'/api/location/convert',{method:'POST',body:JSON.stringify({longitude:104,latitude:30})});assert.equal(missingConfig.status,400);assert.match((await missingConfig.json()).message,/未配置/);
 const crossOrigin=await fetch(origin+'/api/location/convert',{method:'POST',headers:{Origin:'https://elsewhere.example'},body:'{}'});assert.equal(crossOrigin.status,403);
});
