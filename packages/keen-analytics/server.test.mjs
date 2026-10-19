import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { createKeenServer, eligiblePage } from "./dist/server.js";
import { withKeen } from "./dist/next.js";
const cjs = createRequire(import.meta.url)("./dist/server.cjs");
const key = 'keen_sk_' + 'a'.repeat(52);
const options = {host:'http://localhost:8081',site:'public-site',key};
const request = (path='/',headers={}) => new Request('https://example.com'+path,{headers:{'user-agent':'GPTBot/1.0',...headers}});

test('ESM and CJS send sanitized page requests and separate runtime checks',async () => {
  for (const factory of [createKeenServer,cjs.createKeenServer]) {
    const calls=[];
    const keen=factory({...options,fetch:async (url,init) => { calls.push({url,...init,body:JSON.parse(init.body)}); return Response.json({connected:true,recorded:true}); }});
    assert.equal((await keen.reportRequest(request('/pricing?email=secret#fragment',{'x-forwarded-for':'66.249.66.1'}))).ok,true);
    assert.equal(calls.length,2);
    assert.equal(calls[0].body.runtime,true);
    assert.equal(calls[1].body.path,'/pricing');
    assert.equal(calls[1].body.client_ip,'','untrusted forwarding headers must not grant verification');
    assert.equal(calls[1].headers.Authorization,`Bearer ${key}`);
    assert.equal(calls[1].redirect,'error');
    assert.ok(!JSON.stringify(calls).includes('email='));
    await keen.reportRequest(request('/second'));
    assert.equal(calls.length,3,'heartbeat is throttled independently of requests');
    await keen.checkConnection('example.com');
    assert.equal(calls.at(-1).body.runtime,false,'CLI checks must not claim runtime coverage');
  }
});

test('excludes assets, APIs, prefetch, RSC, non-GET and opt-outs', () => {
  for (const path of ['/api/users','/_next/data/build/page.json','/x.css','/robots.txt','/favicon.ico','/healthz','/pricing?_rsc=secret']) assert.equal(eligiblePage(request(path)),false,path);
  for (const headers of [{'sec-gpc':'1'},{'purpose':'prefetch'},{'sec-purpose':'prefetch;prerender'},{'next-router-prefetch':'1'},{rsc:'1'}]) assert.equal(eligiblePage(request('/',headers)),false);
  assert.equal(eligiblePage(new Request('https://example.com/',{method:'POST'})),false);
  assert.equal(eligiblePage(request('/blog/version-1.2')),true);
});

test('custom trusted address resolver is explicit; no state is attached to visitors',async () => {
  const bodies=[];
  const keen=createKeenServer({...options,clientIP:()=> '192.0.2.5',fetch:async (_,init) => {bodies.push(JSON.parse(init.body));return Response.json({recorded:true,connected:true});}});
  await keen.reportRequest(request());
  assert.equal(bodies.at(-1).client_ip,'192.0.2.5');
  assert.deepEqual(Object.keys(bodies.at(-1)).sort(),['client_ip','hostname','path','sdk_version','user_agent']);
});

test('uses virtual Host rather than internal Next bind address and ignores forwarded host',async()=> {
  const bodies=[];
  const keen=createKeenServer({...options,fetch:async(_,init)=> {bodies.push(JSON.parse(init.body));return Response.json({connected:true});}});
  await keen.reportRequest(new Request('http://127.0.0.1:3011/pricing',{headers:{host:'example.com:3011','x-forwarded-host':'attacker.example','user-agent':'GPTBot'}}));
  assert.equal(bodies.at(-1).hostname,'example.com');
});

test('fails open on network, HTTP, resolver, and missing config errors',async () => {
  for (const extra of [ {fetch:async()=> {throw Error('network secret');}}, {fetch:async()=> new Response('',{status:401})}, {clientIP:()=>{throw Error('resolver');},fetch:async()=>Response.json({})}, {host:'http://remote.example'}, {host:'https://user:pass@example.com'}, {key:''} ]) {
    const keen=createKeenServer({...options,...extra});
    await assert.doesNotReject(()=>keen.reportRequest(request()));
  }
});

test('withKeen preserves existing auth responses and uses waitUntil',async () => {
  const tasks=[];
  const response=new Response('auth redirect',{status:307,headers:{Location:'/login','Set-Cookie':'session=existing'}});
  const wrapped=withKeen(()=>response,{...options,fetch:async()=>{throw Error('offline');}});
  assert.equal(await wrapped(request(),{waitUntil:p=>tasks.push(p)}),response);
  await Promise.all(tasks);
  assert.equal(tasks.length,1);
  assert.equal(await withKeen(undefined,{key:''})(request(),{waitUntil:p=>tasks.push(p)}),undefined);
});

test('does not retry crawler events and therefore cannot double-count ambiguous network failures',async () => {
  let bots=0;
  const keen=createKeenServer({...options,fetch:async url=> { if(url.endsWith('bot-events')) {bots++;throw Error('response lost');} return Response.json({connected:true}); }});
  await keen.reportRequest(request());
  assert.equal(bots,1);
});
