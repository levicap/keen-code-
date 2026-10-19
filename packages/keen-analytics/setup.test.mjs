import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp,writeFile,mkdir,readFile,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { planSetup,applySetup } from './bin/setup.mjs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createServer } from 'node:http';
const config={host:'http://localhost:8081',site:'test',key:'keen_sk_'+'a'.repeat(52),hostname:'example.com'};
async function app(t,version='16.3.6') {
  const root=await mkdtemp(path.join(tmpdir(),'keen-sdk-test-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  await writeFile(path.join(root,'package.json'),JSON.stringify({dependencies:{next:version}}));
  return root;
}
test('Next 16 proxy and Next 15 src middleware planning; secrets only in env',async t=> {
  const root=await app(t);
  const plan=await planSetup(root,config);
  assert.equal(path.basename(plan.target),'proxy.js');
  assert.ok(!plan.source.includes(config.key));
  assert.match(plan.envText,/KEEN_CRAWLER_KEY=/);
  assert.ok(!plan.envText.includes('NEXT_PUBLIC_'));
  const old=await app(t,'^15.5.0');
  await mkdir(path.join(old,'src','app'),{recursive:true});
  await writeFile(path.join(old,'tsconfig.json'),'{}');
  assert.equal((await planSetup(old,config)).target,path.join(old,'src','middleware.ts'));
});
test('refuses existing middleware and static exports without touching files',async t=> {
  const root=await app(t);
  await writeFile(path.join(root,'middleware.ts'),'existing auth');
  await assert.rejects(planSetup(root,config),/Existing middleware/);
  assert.equal(await readFile(path.join(root,'middleware.ts'),'utf8'),'existing auth');
  const staticApp=await app(t);
  await writeFile(path.join(staticApp,'next.config.mjs'),"export default {output:'export'}");
  await assert.rejects(planSetup(staticApp,config),/Static export/);
});
test('keeps env values and refuses differing existing credentials',async t=> {
  const root=await app(t);
  await writeFile(path.join(root,'.env.local'),'OTHER=keep\nKEEN_SITE_ID="existing"\n');
  await assert.rejects(planSetup(root,config),/KEEN_SITE_ID already differs/);
  assert.match(await readFile(path.join(root,'.env.local'),'utf8'),/OTHER=keep/);
});
test('failed collector check makes no file edits',async t=> {
  const root=await app(t);
  const plan=await planSetup(root,{...config,host:'http://127.0.0.1:1'});
  await assert.rejects(applySetup(plan),/Nothing changed/);
  await assert.rejects(readFile(plan.target));
  await assert.rejects(readFile(plan.envPath));
});

test('refuses a Git-tracked environment file before accepting a secret',async t=> {
  const root=await app(t);
  const exec=promisify(execFile);
  await exec('git',['init'],{cwd:root});
  await writeFile(path.join(root,'.env.local'),'OTHER=keep\n');
  await exec('git',['add','.env.local'],{cwd:root});
  await assert.rejects(planSetup(root,config),/already tracked/);
  assert.equal(await readFile(path.join(root,'.env.local'),'utf8'),'OTHER=keep\n');
});

test('guided setup authenticates before safely adding middleware and server env',async t=> {
  const root=await app(t);
  await writeFile(path.join(root,'.env.local'),'OTHER=keep\n');
  const server=createServer(async(req,res)=> {
    assert.equal(req.url,'/api/v1/bot-connection');
    assert.equal(req.headers.authorization,`Bearer ${config.key}`);
    let body='';for await(const chunk of req) body+=chunk;
    assert.equal(JSON.parse(body).runtime,false);
    res.setHeader('Content-Type','application/json');res.end(JSON.stringify({connected:true}));
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>server.close());
  const plan=await planSetup(root,{...config,host:`http://127.0.0.1:${server.address().port}`});
  await applySetup(plan);
  assert.match(await readFile(plan.target,'utf8'),/withKeen/);
  assert.ok(!(await readFile(plan.target,'utf8')).includes(config.key));
  assert.match(await readFile(plan.envPath,'utf8'),/OTHER=keep/);
  assert.match(await readFile(plan.gitignorePath,'utf8'),/\.env\.local/);
  await assert.rejects(planSetup(root,config),/Existing proxy/);
});
