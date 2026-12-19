const fs=require('node:fs'),assert=require('node:assert/strict'),ts=require('typescript'),React=require('react'),{renderToStaticMarkup}=require('react-dom/server');
const m={exports:{}};
const code=ts.transpileModule(fs.readFileSync('src/components/search/BuyerProviderMarketplace.tsx','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText;
const mocks={'@/hooks/useServiceCatalogue':{useServiceCatalogue:()=>({CATEGORIES:[{slug:'menage',name:'Cleaning'}]})},'next/link':({children,...props})=>React.createElement('a',props,children),'@/lib/categories':{CATEGORIES:[{slug:'menage',name:'Cleaning'}]},'@/lib/utils':{cn:(...args)=>args.filter(Boolean).join(' ')}};
new Function('exports','require','module',code)(m.exports,n=>n in mocks?mocks[n]:require(n),m);
const provider={id:'qa',slug:'qa',name:'QA Provider',category:'Cleaning',rate:25,image:null,tags:[],city:'Dublin',country:'Ireland',location:'Dublin',rating:4,reviewCount:1,completedJobs:1,level:'New',badges:[],availability:'Today',contactWindows:[],unavailable:false,unavailableUntil:null,unavailableNote:'',responseTime:'Today',description:'QA cleaning',services:[],searchText:'qa cleaning',categorySlug:'menage',heroImage:null};
const html=renderToStaticMarkup(React.createElement(m.exports.BuyerProviderMarketplace,{providers:[provider]}));
assert.match(html,/€25/);assert.match(html,/Up to €25\/hr/);assert.match(html,/Up to €50\/hr/);assert.match(html,/Up to €100\/hr/);assert.ok(!html.includes('$')&&!html.includes('USD'));
console.log('PASS: actual marketplace card and filter rendering use euro with no dollar/US currency labels.');
