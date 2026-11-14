import { readFileSync, writeFileSync, mkdirSync, copyFileSync } from "node:fs";
// Builds a fixture preview of betty_dashboard_app.html (same fixture as check_betty_dashboard_app.mjs).
// Usage (repo root): node scripts/betty_apps/app_preview/make_dashboard_preview.mjs <out-dir>, then open <out-dir>/index.html#m1
import { dirname, resolve } from "node:path"; import { fileURLToPath } from "node:url";
const here=dirname(fileURLToPath(import.meta.url)); const B=resolve(here,"..")+"/", out=resolve(process.argv[2]??"preview"); const root=resolve(here,"../../..");
const j=f=>JSON.parse(readFileSync(B+f,"utf8"));
const manifest=j("betty_dashboard_bindings.json");
const ok=r=>({status:"ok",records:r,count:r.length,truncated:false,limit:1000});
const bf=j("fixtures/batch2.json").bindings, sf=j("fixtures/skills_composition.json").rows;
const fx=Object.fromEntries(Object.keys(manifest.bindings).map(n=>[n,ok(bf[n]||[])]));
fx.scope_rollup=ok([{country_code:"SG",country:"Singapore",default_scope_mode:"scoped",scope_basis:"fixture",source_headcount:3186,scoped_headcount:2608,excluded_headcount:578,refreshed_at:null}]);
fx.skills_readiness=ok(sf);
fx.metrics=ok(["people","skills","person_skills","learning_enrolments","job_postings","market_trends"].map(t=>({country_code:"SG",sector:"all",table_name:t,count:t==="people"?3186:0})));
fx.job_family=ok([{country_code:"SG",sector:"all",group_to_family:[{source:"Fixture group",target:"Fixture family",count:3186}],family_to_profile:[{source:"Fixture family",target:"Fixture profile",count:3186}],total:3186,other_group_count:0,other_family_count:0,other_profile_count:0,partial:false}]);
fx.composition=ok([{country_code:"SG",sector:"all",country_rows:[],service_rows:[],worker_type_rows:[],industry_cluster_rows:[],role_family_rows:[],job_family_group_rows:[]}]);
let html=readFileSync(B+"betty_dashboard_app.html","utf8");
const stub=`<script>window.agenticos={onData:function(r){setTimeout(function(){r(${JSON.stringify(fx)})},0)},setAssistantContext:function(){}};</script>\n`;
html=html.replace('<script id="dashboard-logic">',stub+'<script id="dashboard-logic">');
mkdirSync(out+"/lib",{recursive:true}); writeFileSync(out+"/index.html",html);
for(const n of ["agenticos-3.css","agenticos-3.js","lucide-1.46.0.min.js"]) copyFileSync(root+"/backend/app/core/catalog/artifact_lib/"+n,out+"/lib/"+n);
