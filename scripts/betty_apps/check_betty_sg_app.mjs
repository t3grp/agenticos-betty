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
assert.deepEqual(Object.keys(manifest.bindings),['agg_sg_executive','agg_sg_landscape','agg_sg_skills_learning','agg_sg_market','agg_sg_planning']);
for(const [name,b] of Object.entries(manifest.bindings)){
 assert.equal(b.limit,1000);assert.equal(b.table,'Betty · '+name);assert.equal('filters' in b,false);
 assert.deepEqual(b.fields,['agg_sg_skills_learning','agg_sg_market','agg_sg_planning'].includes(name)?{view_id:'view_id',slice_key:'slice_key',country_code:'country_code',payload:'payload',...(['agg_sg_skills_learning','agg_sg_planning'].includes(name)?{updated_at:'updated_at'}:{})}:{view_id:'view_id',slice_key:'slice_key',payload:'payload'});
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
 assert.equal(fixture.bindings.agg_sg_planning.records.some(record=>record.view_id==='action_planning'&&record.slice_key==='learning_by_level'),false);checks++;
 await page.evaluate(data=>received(data),fixture.bindings);
 for(const tab of ['readiness','skills-gap','reskilling']){assert.match(await page.$eval('#'+tab+'-slices',x=>x.textContent),/Data as of 2026-11-15 12:00 UTC/);checks++;}
 for(const tab of ['talent-planning','growth-themes','action-planning']){const text=await page.$eval('#'+tab+'-slices',x=>x.textContent);assert.match(text,/Data as of 2026-11-15 12:00 UTC/);checks++;assert.match(text,/Unavailable for SG/);checks++;}
 for(const [tab,id] of [['automation','talent-planning'],['jobs-to-be-done','growth-themes'],['action','action-planning']]){
  const expected=tab==='automation'?['requirements','scenarios']:tab==='jobs-to-be-done'?['strategy']:['career_pyramid','role_watchlist','role_total'];
  assert.deepEqual(await page.$$eval('#'+id+'-slices [data-planning-slice]',xs=>xs.map(x=>x.dataset.planningSlice)),expected);
  const text=await page.$eval('#'+id+'-slices',x=>x.textContent);assert.doesNotMatch(text,/_/);checks++;
 }
 assert.equal(await page.$$eval('#action-planning-slices [data-planning-slice="learning_by_level"]',xs=>xs.length),0);checks++;
 assert.match(await page.$eval('#growth-themes-slices',x=>x.textContent),/Curated SG example<5/);
 for(const tab of ['scenario','into-the-future'])assert.match(await page.$eval('#tab-'+tab,x=>x.textContent),/Unavailable for SG/);checks++;
 for(const tab of ['readiness','skills-gap','reskilling']){const text=await page.$eval('#'+tab+'-slices',x=>x.textContent);assert.doesNotMatch(text, /_[a-z]|Other detail/);}checks++;
 const tabs=await page.$$eval('[data-tab]',xs=>xs.map(x=>x.dataset.tab));assert.equal(tabs.length,25);
 for(const tab of tabs){await page.evaluate(t=>{location.hash=t;route();},tab);assert.deepEqual(await page.$$eval('[data-panel]',xs=>xs.filter(x=>!x.hidden).map(x=>x.dataset.panel)),[tab]);checks++;}
 await page.evaluate(()=>{location.hash='unknown';route();});assert.equal(await page.$eval('#tab-executive',x=>x.hidden),false);checks++;
 assert.equal(await page.$eval('#summary-scope tbody tr td:nth-child(2)',x=>x.textContent),'<5');checks++;
 assert.match(await page.$eval('#country-totals',x=>x.textContent),/<5/);assert.match(await page.$eval('#country-totals',x=>x.textContent),/Hidden/);checks++;
 assert.match(await page.$eval('#demographic-groups',x=>x.textContent),/Synthetic 2-5 years<5 · Hidden/);checks++;
 assert.match(await page.$eval('#heatmap-groups',x=>x.textContent),/Synthetic Industry A<5 of 30/);assert.doesNotMatch(await page.$eval('#heatmap-groups',x=>x.textContent),/Aligned|_/);checks++;
 assert.match(await page.$eval('#role-compare-groups',x=>x.textContent),/Synthetic Family BInternal supply<5External demand11/);checks++;
 assert.doesNotMatch(await page.$eval('main',x=>x.textContent),/\bNaN\b|\bundefined\b/);checks++;
 for(const tab of ['executive','landscape'])for(const width of [1440,390]){
  await page.setViewport({width,height:900});await page.evaluate(t=>{location.hash=t;route();},tab);
  assert.deepEqual(await page.evaluate(()=>[document.documentElement.scrollWidth,document.body.scrollWidth]),[width,width]);checks++;
 }
 await page.setViewport({width:1440,height:900});await page.evaluate(()=>{location.hash='landscape';route();});
 const jobTotal=await page.$$eval('#job-groups .pg-sector',sections=>sections.find(s=>s.querySelector('h3').textContent.includes('Health & Public Service')).querySelector('.pg-card dd').textContent);
 const hps=fixture.bindings.agg_sg_landscape.records.find(r=>r.view_id==='agg_job_family_structure'&&r.payload.sector==='hps');assert.equal(hps.payload.partial,true);checks++;
 assert.equal(jobTotal,'<5 (partial)');assert.notEqual(jobTotal,'Hidden');checks++;
 assert.deepEqual(await page.$$eval('#demographic-groups article h4',xs=>xs.map(x=>x.textContent)),['Employee type','Tenure']);checks++;
 console.log('landscape card titles: Employee type, Tenure');
 for(const width of [1440,390]){
  await page.setViewport({width,height:900});await page.evaluate(()=>{location.hash='landscape';route();});
  const tenure=await page.evaluate(()=>{
   const list=[...document.querySelectorAll('#demographic-groups article')].find(a=>a.querySelector('h4').textContent==='Tenure').querySelector('ul');
   return {width:list.getBoundingClientRect().width,rows:[...list.children].map(li=>({top:li.getBoundingClientRect().top,bottom:li.getBoundingClientRect().bottom,height:li.getBoundingClientRect().height,width:li.getBoundingClientRect().width,nameRight:li.querySelector('.pg-name').getBoundingClientRect().right,countLeft:li.querySelector('.pg-count').getBoundingClientRect().left}))};
  });
  assert.equal(tenure.rows.length,2);
  tenure.rows.forEach((r,i)=>{assert.ok(r.height>0&&r.width>=tenure.width-1&&r.nameRight<=r.countLeft);if(i)assert.ok(r.top>=tenure.rows[i-1].bottom-1);});checks++;
  console.log(`landscape tenure rows ${width}: full width, stacked, label left, value right`);
 }
 await page.setViewport({width:1440,height:900});await page.evaluate(()=>{location.hash='landscape';route();});
 assert.deepEqual(await page.$$eval('#heatmap-groups article',xs=>xs.filter(a=>a.querySelector('h4').textContent==='Manager').flatMap(a=>[...a.querySelectorAll('li')]).filter(li=>li.querySelector('.pg-name').textContent==='Synthetic Industry B').map(li=>li.querySelector('.pg-count').textContent)),['<5']);checks++;
 console.log('landscape Manager / Synthetic Industry B shows <5');
 assert.doesNotMatch(await page.$eval('#tab-landscape',x=>x.textContent),/\d+\s+of\s+<5/);checks++;
 console.log('landscape has no "N of <5" text');
 const names=await page.$$eval('#heatmap-groups .pg-name',xs=>xs.map(x=>x.getBoundingClientRect().height/parseFloat(getComputedStyle(x).fontSize)));
 assert.ok(names.length>0&&names.every(ratio=>ratio<2));checks++;
 console.log('landscape heatmap names one line at 1440');
 for(const tab of ['readiness','skills-gap','reskilling'])for(const width of [1440,390]){
  await page.setViewport({width,height:900});await page.evaluate(t=>{location.hash=t;route();},tab);
  assert.deepEqual(await page.evaluate(()=>[document.documentElement.scrollWidth,document.body.scrollWidth]),[width,width]);
  console.log(`${tab} ${width}: document/body scrollWidth ${width}/${width}`);
 if(process.argv.includes('--screenshots')){const dir=new URL('app_preview/screenshots/betty_sg/planning_ui/',base);mkdirSync(dir,{recursive:true});await page.screenshot({path:fileURLToPath(new URL(`${tab}_${width}.png`,dir)),fullPage:true});}checks++;
 }
 for(const tab of ['automation','jobs-to-be-done','action','scenario','into-the-future'])for(const width of [1440,390]){
  await page.setViewport({width,height:900});await page.evaluate(t=>{location.hash=t;route();},tab);
  assert.deepEqual(await page.evaluate(()=>[document.documentElement.scrollWidth,document.body.scrollWidth]),[width,width]);
  console.log(`${tab} ${width}: document/body scrollWidth ${width}/${width}`);
  if(process.argv.includes('--screenshots')){const dir=new URL('app_preview/screenshots/betty_sg/planning_ui/',base);mkdirSync(dir,{recursive:true});await page.screenshot({path:fileURLToPath(new URL(`${tab}_${width}.png`,dir)),fullPage:true});}checks++;
 }
 const marketTabs=['pipeline','clients','market'];
 const expectedSlices={pipeline:['demand_status','supply_stage'],clients:['client_demand','company_postings'],market:['sector_pulse','source_postings','skill_demand','ranked_signals','talent_flow','competitor_watch','sentiment_signals','tension_scores','review_sentiment']};
 for(const tab of marketTabs){
  assert.deepEqual(await page.$$eval('#'+tab+'-slices [data-market-slice]',xs=>xs.map(x=>x.dataset.marketSlice)),expectedSlices[tab]);
  const text=await page.$eval('#'+tab+'-slices',x=>x.textContent);
  assert.match(text,/Synthetic/);assert.doesNotMatch(text,/Coming next|_count|_score|_name|_postings|_signals|Hidden|NaN|undefined/);checks++;
 }
 for(const [tab,gap] of [['clients','Not yet in the SG feed: internal coverage, market-source coverage.'],['market','Not yet in the SG feed: sector and role-family detail, source scope and metadata, totals, capability-scoped demand. DDSS coverage is not in the SG feed.']]){
  const notes=await page.$$eval('#'+tab+'-slices > .pg-note',xs=>xs.map(x=>x.textContent));assert.ok(notes.includes(gap));assert.doesNotMatch(notes.join(' '),/_|NaN|undefined/);checks++;
 }
 assert.equal(await page.$$eval('[data-market-slice="tension_scores"] dl',xs=>xs.length),2);
 assert.deepEqual(await page.$$eval('[data-market-slice="tension_scores"] dl:nth-of-type(2) dt',xs=>xs.map(x=>x.textContent)),['Sector','Observations','Skill category','Action horizon']);
 assert.equal(await page.$$eval('[data-market-slice="review_sentiment"] dl:nth-of-type(2) dt',xs=>xs.filter(x=>x.textContent==='Average overall rating').length),0);checks++;
 assert.match(await page.$eval('#pipeline-slices',x=>x.textContent),/<5/);
 assert.match(await page.$eval('[data-market-slice="supply_stage"] .pg-value:last-child dd',x=>x.textContent),/^0$/);
 assert.match(await page.$eval('[data-market-slice="tension_scores"]',x=>x.textContent),/Average tension score0/);checks++;
 for(const tab of marketTabs)for(const width of [1440,390]){
  await page.setViewport({width,height:900});await page.evaluate(t=>{location.hash=t;route();},tab);
  assert.deepEqual(await page.evaluate(()=>[document.documentElement.scrollWidth,document.body.scrollWidth]),[width,width]);
  console.log(`${tab} ${width}: document/body scrollWidth ${width}/${width}`);
  if(process.argv.includes('--screenshots')){const dir=new URL('app_preview/screenshots/betty_sg/',base);mkdirSync(dir,{recursive:true});await page.screenshot({path:fileURLToPath(new URL(`${tab}_${width}x900.png`,dir)),fullPage:true});}checks++;
 }
 assert.equal(await page.$$eval('button',xs=>xs.length),1);checks++;
 assert.equal(await page.$eval('#sg-menu-toggle',x=>x.getAttribute('aria-controls')),'sg-tabs');checks++;
 for(const tab of ['readiness','skills-gap','reskilling']){
  await page.evaluate(t=>{location.hash=t;route();},tab);
  const text=await page.$eval('#'+tab+'-slices',x=>x.textContent);
  assert.match(text,/Synthetic/);assert.match(text,/Hidden/);assert.match(text,/0/);checks++;
 }
 for(const tab of ['readiness','skills-gap']){
  const values=await page.$$eval('#'+tab+'-slices dd',xs=>xs.map(x=>x.textContent));
  assert.ok(values.includes('<5'));assert.ok(values.includes('5'));assert.ok(values.includes('Hidden'));assert.ok(values.includes('0'));
  assert.match(await page.$eval('#'+tab+'-slices',x=>x.textContent),/No rows yet\./);checks++;
 }
 await page.click('#sg-menu-toggle');assert.equal(await page.$eval('#sg-menu-toggle',x=>x.getAttribute('aria-expanded')),'true');checks++;
 assert.equal(await page.$eval('#sg-tabs',x=>getComputedStyle(x).flexDirection),'column');checks++;
 assert.deepEqual(await page.evaluate(()=>[document.documentElement.scrollWidth,document.body.scrollWidth]),[390,390]);
 console.log('menu_open 390: document/body scrollWidth 390/390');checks++;
 if(process.argv.includes('--screenshots'))await page.screenshot({path:fileURLToPath(new URL('app_preview/screenshots/betty_sg/menu_open_390x900.png',base))});
 await page.keyboard.press('Escape');assert.equal(await page.$eval('#sg-menu-toggle',x=>x.getAttribute('aria-expanded')),'false');checks++;
 await page.click('#sg-menu-toggle');await page.click('[data-tab="skills-gap"]');
 assert.equal(await page.evaluate(()=>location.hash),'#skills-gap');assert.equal(await page.$eval('#sg-menu-toggle',x=>x.getAttribute('aria-expanded')),'false');
 await page.waitForFunction(()=>document.querySelector('[data-tab="skills-gap"]').getAttribute('aria-current')==='page');checks++;
 const arrays=structuredClone(fixture.bindings);arrays.agg_sg_skills_learning.records.forEach(r=>r.payload=JSON.parse(r.payload));await page.evaluate(d=>received(d),arrays);
 assert.match(await page.$eval('#readiness-slices',x=>x.textContent),/Synthetic skill one/);checks++;
 assert.doesNotMatch(await page.$eval('main',x=>x.textContent),/\bNaN\b|\bundefined\b|\bnull\b/);checks++;
 const marketArrays=structuredClone(fixture.bindings);marketArrays.agg_sg_market.records.forEach(r=>r.payload=JSON.parse(r.payload));
 await page.evaluate(d=>received(d),marketArrays);
 assert.match(await page.$eval('#market-slices',x=>x.textContent),/Synthetic cloud signal/);checks++;
 const hostile=structuredClone(marketArrays);hostile.agg_sg_market.records.find(r=>r.slice_key==='ranked_signals').payload[0].label='<img src=x onerror="window.marketInjected=true">';
 hostile.agg_sg_market.records.find(r=>r.slice_key==='ranked_signals').payload[0].private_note='MUST NOT RENDER';
 await page.evaluate(d=>received(d),hostile);
 assert.match(await page.$eval('[data-market-slice="ranked_signals"]',x=>x.textContent),/<img src=x/);
 assert.doesNotMatch(await page.$eval('#market-slices',x=>x.textContent),/MUST NOT RENDER|private_note/);
 assert.equal(await page.$$eval('#market-slices img',xs=>xs.length),0);assert.equal(await page.evaluate(()=>window.marketInjected),undefined);checks++;
 const small=structuredClone(marketArrays);small.agg_sg_market.records.find(r=>r.slice_key==='supply_stage').payload[0].candidate_count=4;
 await page.evaluate(d=>received(d),small);assert.match(await page.$eval('[data-market-slice="supply_stage"]',x=>x.textContent),/Candidates<5/);checks++;
 const partial=structuredClone(fixture.bindings);partial.agg_sg_market.truncated=true;
 await page.evaluate(d=>received(d),partial);for(const tab of marketTabs)assert.match(await page.$eval('#'+tab+'-slices',x=>x.textContent),/Only part of the market data/);checks++;
 const failed=structuredClone(fixture.bindings);failed.agg_sg_market.status='error';
 await page.evaluate(d=>received(d),failed);for(const tab of marketTabs){assert.equal(await page.$$eval('#'+tab+'-slices dl',xs=>xs.length),0);assert.match(await page.$eval('#'+tab+'-slices',x=>x.textContent),/unavailable/);}checks++;
 const empty=structuredClone(fixture.bindings);Object.values(empty).forEach(b=>b.records=[]);await page.evaluate(d=>received(d),empty);
 assert.match(await page.$eval('#country-totals',x=>x.textContent),/No rows yet/);assert.match(await page.$eval('#summary-scope',x=>x.textContent),/No rows yet/);checks++;
 for(const tab of ['readiness','skills-gap','reskilling','talent-planning','growth-themes','action-planning']){assert.match(await page.$eval('#'+tab+'-slices',x=>x.textContent),/Data as of: not available/);checks++;}
 for(const tab of marketTabs){assert.equal(await page.$$eval('#'+tab+'-slices dl',xs=>xs.length),0);assert.equal(await page.$$eval('#'+tab+'-slices .pg-empty',xs=>xs.length),expectedSlices[tab].length);}checks++;
 await page.evaluate(()=>received(undefined));assert.doesNotMatch(await page.$eval('main',x=>x.textContent),/\bNaN\b|\bundefined\b/);checks++;
 for(const tab of ['readiness','skills-gap','reskilling'])assert.match(await page.$eval('#'+tab+'-slices',x=>x.textContent),/No rows yet\./);checks++;
 assert.deepEqual(errors,[]);checks++;
 console.log(`${checks} checks passed`);
}finally{await browser.close();}
