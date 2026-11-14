import assert from 'node:assert/strict';
import {readFileSync,mkdirSync} from 'node:fs';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
const require=createRequire(import.meta.url);
const puppeteer=require('puppeteer-core');
const base=new URL('./',import.meta.url);
const html=readFileSync(new URL('betty_sg_app.html',base),'utf8');
const fixture=JSON.parse(readFileSync(new URL('fixtures/betty_sg.json',base)));
const manifest=JSON.parse(readFileSync(new URL('betty_sg_bindings.json',base)));
assert.deepEqual(Object.keys(manifest.bindings),['agg_sg_executive','agg_sg_landscape']);
for(const [name,b] of Object.entries(manifest.bindings)){
 assert.equal(b.limit,1000);assert.equal(b.table,'Betty · '+name);assert.equal('filters' in b,false);
 assert.deepEqual(b.fields,{view_id:'view_id',slice_key:'slice_key',payload:'payload'});
 const keys=new Set();for(const r of fixture.bindings[name].records){assert.ok(Buffer.byteLength(JSON.stringify(r))<1000000);const k=JSON.stringify([r.view_id,r.slice_key]);assert.ok(!keys.has(k));keys.add(k);}
}
assert.equal(/innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\s*\(|new Function/.test(html),false);
assert.equal(/\bfetch\s*\(|XMLHttpRequest|WebSocket|sendBeacon|https?:\/\/|<script[^>]+src=/i.test(html),false);
assert.equal(/<(input|select|textarea)\b/i.test(html),false);
const browser=await puppeteer.launch({executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
let checks=0;
try{
 const page=await browser.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.setViewport({width:1440,height:900});
 await page.setContent(html.replace('<script id="sg-app">','<script>var received;window.agenticos={onData:function(fn){received=fn;}};</script><script id="sg-app">'));
 assert.deepEqual(await page.evaluate(()=>BINDINGS),Object.fromEntries(Object.keys(manifest.bindings).map(n=>[n,Object.keys(manifest.bindings[n].fields)])));checks++;
 await page.evaluate(data=>received(data),fixture.bindings);
 const tabs=await page.$$eval('[data-tab]',xs=>xs.map(x=>x.dataset.tab));assert.equal(tabs.length,25);
 for(const tab of tabs){await page.evaluate(t=>{location.hash=t;route();},tab);assert.deepEqual(await page.$$eval('[data-panel]',xs=>xs.filter(x=>!x.hidden).map(x=>x.dataset.panel)),[tab]);checks++;}
 await page.evaluate(()=>{location.hash='unknown';route();});assert.equal(await page.$eval('#tab-executive',x=>x.hidden),false);checks++;
 assert.match(await page.$eval('#country-totals',x=>x.textContent),/<5/);assert.match(await page.$eval('#country-totals',x=>x.textContent),/Hidden/);checks++;
 assert.doesNotMatch(await page.$eval('main',x=>x.textContent),/\bNaN\b|\bundefined\b/);checks++;
 for(const tab of ['executive','landscape'])for(const width of [1440,390]){
  await page.setViewport({width,height:900});await page.evaluate(t=>{location.hash=t;route();},tab);
  assert.deepEqual(await page.evaluate(()=>[document.documentElement.scrollWidth,document.body.scrollWidth]),[width,width]);
  if(process.argv.includes('--screenshots')){const dir=new URL('app_preview/screenshots/betty_sg/',base);mkdirSync(dir,{recursive:true});await page.screenshot({path:fileURLToPath(new URL(`${tab}_${width}x900.png`,dir))});}checks++;
 }
 const empty=structuredClone(fixture.bindings);Object.values(empty).forEach(b=>b.records=[]);await page.evaluate(d=>received(d),empty);
 assert.match(await page.$eval('#country-totals',x=>x.textContent),/No rows yet/);assert.match(await page.$eval('#summary-scope',x=>x.textContent),/No rows yet/);checks++;
 await page.evaluate(()=>received(undefined));assert.doesNotMatch(await page.$eval('main',x=>x.textContent),/\bNaN\b|\bundefined\b/);checks++;
 assert.deepEqual(errors,[]);checks++;
 console.log(`${checks} checks passed`);
}finally{await browser.close();}
