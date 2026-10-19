// Run with the fixture on :3011 and local Keen services. Secrets never printed.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { lookup } from 'node:dns/promises';
import { parseEnv } from '../../bin/setup.mjs';
const settings=parseEnv(await readFile(new URL('./.env.local',import.meta.url),'utf8'));
const api='http://127.0.0.1:8080';
// Node fetch does not honor a custom Host override; use an actual loopback DNS
// name and verify its resolution before sending anything.
assert.equal((await lookup('lvh.me')).address,'127.0.0.1');
const website='http://lvh.me:3011';
assert.equal(settings.KEEN_COLLECTOR_URL,'http://localhost:8081','local fixture only');
assert.ok(process.env.KEEN_TEST_EMAIL && process.env.KEEN_TEST_PASSWORD,'Provide local demo credentials in environment variables');
const response=await fetch(api+'/api/v1/auth/login',{method:'POST',headers:{Origin:'http://localhost:3005','Content-Type':'application/json'},body:JSON.stringify({email:process.env.KEEN_TEST_EMAIL,password:process.env.KEEN_TEST_PASSWORD})});
assert.equal(response.status,200);
const login=await response.json();
const headers={Origin:'http://localhost:3005','Content-Type':'application/json','X-CSRF-Token':login.csrf_token,Cookie:response.headers.getSetCookie().map(c=>c.split(';')[0]).join('; ')};
async function dashboard(path,method='GET',body) {
  const res=await fetch(api+path,{method,headers,body:body && JSON.stringify(body)});
  assert.ok(res.ok,`${method} ${path}: ${res.status}`);
  return res.status===204 ? null : res.json();
}
const orgs=await dashboard('/api/v1/orgs');
let site;
for(const org of orgs.orgs ?? orgs.organizations ?? orgs) {
  const result=await dashboard(`/api/v1/orgs/${org.id}/sites`);
  site=result.sites.find(s=>s.public_id===settings.KEEN_SITE_ID);
  if(site) break;
}
assert.ok(site && site.name==='Next.js SDK local E2E' && site.domains.includes('sdk-e2e.local'),'refusing non-fixture site');
const base=`/api/v1/sites/${site.id}`;
const status=await dashboard(base+'/crawler-status');
assert.equal(status.status,'connected');
const overview=()=>dashboard(base+'/stats/overview?period=today');
const bots=()=>dashboard(base+'/stats/bots?period=today');
const beforeBots=await bots();
const beforeHuman=(await overview()).current.pageviews;
for(const agent of ['GPTBot/1.0','ClaudeBot/1.0']) for(let i=0;i<6;i++) {
  const res=await fetch(website+'/pricing?secret=must-not-be-stored',{headers:{Host:'sdk-e2e.local','User-Agent':agent}});
  assert.equal(res.status,200); assert.match(await res.text(),/SDK test pricing/);
}
for(const [path,extra] of [['/robots.txt',{}],['/api/not-a-page',{}],['/_next/static/not-an-asset.js',{}],['/healthz',{}],['/pricing',{purpose:'prefetch'}],['/pricing',{'sec-gpc':'1'}]]) {
  await fetch(website+path,{headers:{Host:'sdk-e2e.local','User-Agent':'GPTBot/1.0',...extra}});
}
let after;
for(let i=0;i<30;i++) {
  after=await bots();
  if(after.requests===beforeBots.requests+12) break;
  await new Promise(resolve=>setTimeout(resolve,300));
}
assert.equal(after.requests,beforeBots.requests+12,'exactly 12 SDK crawler requests, no assets/prefetch/GPC');
assert.equal(after.verified_requests,0,'synthetic user agents must stay unverified');
assert.equal((await overview()).current.pageviews,beforeHuman,'server bot reporting must not add human visits');
const created=await dashboard(base+'/api-keys','POST',{name:'Temporary SDK MCP E2E reader'});
try {
  async function mcp(key,method,params={}) {
    const res=await fetch(api+'/api/v1/mcp',{method:'POST',headers:{Authorization:`Bearer ${key}`,'Content-Type':'application/json',Accept:'application/json, text/event-stream'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})});
    return {status:res.status,data:await res.json()};
  }
  assert.equal((await mcp(settings.KEEN_CRAWLER_KEY,'tools/list')).status,401,'ingestion key cannot read MCP');
  const report=await mcp(created.secret,'tools/call',{name:'get_bot_traffic',arguments:{period:'today'}});
  assert.equal(report.status,200);
  assert.equal(report.data.result.structuredContent.requests,after.requests);
  assert.equal(report.data.result.structuredContent.ai_requests,after.ai_requests);
} finally { await dashboard(base+'/api-keys/'+created.key.id,'DELETE'); }
console.log(JSON.stringify({pass:true,site_id:site.id,synthetic_sdk_requests_added:12,bot_requests:after.requests,ai_requests:after.ai_requests,verified:after.verified_requests,human_pageviews_unchanged:beforeHuman,connection:status.status,mcp_matches:true,temporary_mcp_key_revoked:true}));
