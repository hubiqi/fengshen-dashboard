import{o as Ft,l as v,ah as ot,d as i,e as d,f as a,n as O,t as o,w as ut,D as _t,F as z,i as L,h as w,E as K,ai as rt,j as c,aj as $t,ak as xt,R as g,v as At}from"./index-DpvE-AlK.js";import{e as Bt}from"./domToImage-BIutX9jb.js";import{g as q,a as V}from"./common-D_4j3F24.js";import{S as H}from"./StateView-Bib7ibkx.js";import{_ as Tt}from"./_plugin-vue_export-helper-DlAUqK2U.js";import"./dom-to-image-more.min-jgUHahVi.js";import"./index-BuVc35GY.js";import"./index-B8FUE-Ju.js";const Mt={class:"finance-page"},Ot={class:"nav-bar"},wt=["aria-busy"],Vt={class:"date-bar"},Dt={class:"date-label"},jt={class:"team-select-bar"},zt={key:0,class:"team-select-panel"},Lt=["value"],Rt={class:"mode-bar"},Gt={class:"page"},Jt={class:"sv-action-row"},Et={key:3},Pt={key:0,class:"summary-cards"},Qt={class:"summary-card"},Ut={class:"card-value"},Yt={class:"summary-card"},Kt={class:"card-value"},qt={class:"summary-card"},Ht={class:"card-value"},Wt={class:"summary-card"},Xt={class:"card-value"},Zt={class:"summary-card"},te={class:"card-value"},ee={class:"summary-card"},ae={class:"card-value"},se={key:1,class:"table-wrap"},le={class:"data-table"},ne={class:"team-col"},oe={class:"num-col"},ue={class:"num-col"},re={class:"num-col"},ie={class:"num-col"},ce={class:"num-col"},de={key:2,class:"table-wrap rd-wrap"},me={class:"data-table"},ve={class:"team-col"},pe={class:"text-col"},be={class:"num-col"},ge={class:"num-col"},ye={class:"num-col"},he={class:"num-col"},fe={key:3,class:"table-wrap bt-wrap"},ke={class:"data-table"},Se={class:"team-col"},Ie={class:"text-col"},Ce={class:"num-col"},Ne={class:"num-col"},Fe={class:"num-col"},_e={class:"num-col"},$e={class:"num-col"},p="finance",xe={__name:"FinanceQuery",setup(Ae){const W=c(null),u=c(""),m=c("summary"),_=c(!1),D=c(""),j=c(""),R=c(!1),G=c(!1),y=c([]),h=c([]),I=c([]),C=c(null),B=c("amount"),A=c("desc"),N=c("amount"),k=c("desc"),$=c("amount"),F=c("desc"),_btSel=c([]),_sbSel=c([]),_rdSel=c([]);function _bn(t){const e=t.subBillTypeName&&String(t.subBillTypeName).trim();return String(t.billTypeName||"未知")+(e&&e!=="-"?(" / "+e):"")}function f(s,t){t==="station"?B.value===s?A.value=A.value==="desc"?"asc":"desc":(B.value=s,A.value="desc"):t==="rider"?N.value===s?k.value=k.value==="desc"?"asc":"desc":(N.value=s,k.value="desc"):t==="billtype"&&($.value===s?F.value=F.value==="desc"?"asc":"desc":($.value=s,F.value="desc"))}async function X(s){try{const{teamList:l}=await $t(s||u.value);Array.isArray(l)&&l.length>0&&(h.value=l.map(n=>({id:n.teamId,name:q()[n.teamId]||V(n.teamName)||`站点${n.teamId}`})),v.debug(p,`salaryBill获取到${l.length}个站点`))}catch(l){v.warn(p,"获取站点列表失败, 回退到siteList",{error:l==null?void 0:l.message})}if(h.value.length===0){const l=localStorage.getItem("fengshen_siteList");if(l)try{const n=JSON.parse(l);h.value=n.map(r=>({id:r.id,name:q()[r.id]||V(r.name)||r.name})).filter(function(_x){var _s=(localStorage.getItem("fengshen_teamIds")||"").split(",").map(Number).filter(Boolean);return _s.length===0||_s.indexOf(Number(_x.id))>=0})}catch{}}const e=(localStorage.getItem("fengshen_teamIds")||"").split(",").map(l=>Number(l.trim())).filter(Boolean);if(e.length>0){const l=new Set(h.value.map(n=>n.id)),_msF=(localStorage.getItem("fss_fin")||"").split(",").map(n=>Number(n.trim())).filter(n=>n&&l.has(n)&&e.includes(n));y.value=_msF.length>0?_msF:e.filter(n=>l.has(n)),y.value.length===0&&(y.value=h.value.map(n=>n.id))}else y.value=h.value.map(l=>l.id)}function J(s){if(h.value.length>0)return;const t={};for(const e of s)e.stationId!=null&&!t[e.stationId]&&(t[e.stationId]={id:e.stationId,name:q()[e.stationId]||V(e.stationName||e.teamName)||`站点${e.stationId}`});h.value=Object.values(t),y.value=h.value.map(e=>e.id)}function it(){y.value=h.value.map(s=>s.id).filter(s=>{const _sB=(localStorage.getItem("fengshen_teamIds")||"").split(",").map(Number).filter(Boolean);return _sB.length===0||_sB.includes(s)}),E()}function ct(){y.value=[],E()}function dt(){E()}function E(){localStorage.setItem("fss_fin",y.value.join(","))}const Z=g(()=>{if(!u.value)return"";const[s,t]=u.value.split("-");return`${s}年${t}月`});function tt(s){return`finance_freyja_${s}`}function et(s){const t=tt(s),e=localStorage.getItem(t);if(e)try{return JSON.parse(e)}catch{}return null}function mt(s,t){if(!t||!t.bills||t.bills.length===0){v.debug(p,"空结果不缓存");return}const e=tt(s);try{localStorage.setItem(e,JSON.stringify(t))}catch(l){v.warn(p,"缓存写入失败(可能超限)",{error:l==null?void 0:l.message})}}const S=g(()=>{if(y.value.length===0)return I.value;const s=new Set(y.value);return I.value.filter(t=>s.has(t.stationId))}),vt=g(()=>S.value.length),at=g(()=>S.value.reduce((t,e)=>t+(parseFloat(e.income)||0),0).toFixed(2)),pt=g(()=>S.value.reduce((t,e)=>t+(parseFloat(e.prepaymentBonus)||0),0)),st=g(()=>(parseFloat(at.value)+Math.abs(pt.value)).toFixed(2)),P=g(()=>S.value.reduce((t,e)=>t+(parseInt(e.totalOrderCount)||0),0)),bt=g(()=>P.value===0?"0.00":(parseFloat(st.value)/P.value).toFixed(2)),gt=g(()=>new Set(S.value.map(t=>t.knightId).filter(Boolean)).size),yt=g(()=>{const s={};for(const t of S.value){const e=t.stationId;e!=null&&(s[e]||(s[e]={stationId:e,stationName:V(t.stationName||t.teamName)||`站点${e}`,count:0,income:0,prepayment:0,orders:0,riders:new Set}),s[e].count++,s[e].income+=parseFloat(t.income)||0,s[e].prepayment+=parseFloat(t.prepaymentBonus)||0,s[e].orders+=parseInt(t.totalOrderCount)||0,t.knightId&&s[e].riders.add(t.knightId))}return Object.values(s).map(t=>{const e=t.income+Math.abs(t.prepayment);return{stationId:t.stationId,stationName:t.stationName,count:t.count,income:t.income.toFixed(2),amount:e.toFixed(2),orders:t.orders,avgAmount:t.orders>0?(e/t.orders).toFixed(2):"0.00",riderCount:t.riders.size}})}),ht=g(()=>{const s=[...yt.value],t=B.value,e=A.value;return s.sort((l,n)=>{let r=l[t],b=n[t];return t==="stationName"?(e==="desc"?String(b||"").localeCompare(String(r||""),"zh-CN"):String(r||"").localeCompare(String(b||""),"zh-CN")):(r=parseFloat(r)||0,b=parseFloat(b)||0,e==="desc"?b-r:r-b)}),s}),ft=g(()=>S.value.filter(t=>t.knightId!=null&&(_rdSel.value.length===0||_rdSel.value.indexOf(_bn(t))>=0)).map((t,l)=>{const i=parseFloat(t.income)||0,r=Math.abs(parseFloat(t.prepaymentBonus)||0),b=parseInt(t.totalOrderCount)||0,a=i+r;return{_k:l+"#"+t.knightId+"#"+_bn(t),knightId:t.knightId,knightName:t.knightName||`骑手${t.knightId}`,stationName:V(t.stationName||t.teamName)||"-",billName:_bn(t),count:1,income:i.toFixed(2),amount:a.toFixed(2),orders:b,avgAmount:b>0?(a/b).toFixed(2):"0.00"}})),kt=g(()=>{const s=[...ft.value],t=N.value,e=k.value;return s.sort((l,n)=>{let r=l[t],b=n[t];return t==="knightName"||t==="stationName"||t==="billName"?e==="desc"?String(b||"").localeCompare(String(r||""),"zh-CN"):String(r||"").localeCompare(String(b||""),"zh-CN"):(r=parseFloat(r)||0,b=parseFloat(b)||0,e==="desc"?b-r:r-b)}),s}),St=g(()=>{const s={},t=S.value.reduce((e,l)=>{const n=parseFloat(l.income)||0,r=Math.abs(parseFloat(l.prepaymentBonus)||0);return e+n+r},0);for(const e of S.value){const l=`${e.billTypeName||"未知"}|${e.subBillTypeName||""}`;s[l]||(s[l]={billTypeName:e.billTypeName||"未知",subBillTypeName:e.subBillTypeName||"",count:0,income:0,prepayment:0,orders:0}),s[l].count++,s[l].income+=parseFloat(e.income)||0,s[l].prepayment+=parseFloat(e.prepaymentBonus)||0,s[l].orders+=parseInt(e.totalOrderCount)||0}return Object.values(s).map(e=>{const l=e.income+Math.abs(e.prepayment);return{billTypeName:e.billTypeName,subBillTypeName:e.subBillTypeName,count:e.count,income:e.income.toFixed(2),amount:l.toFixed(2),orders:e.orders,avgAmount:e.orders>0?(l/e.orders).toFixed(2):"0.00",percent:t>0?(l/t*100).toFixed(1):"0.0"}})}),It=g(()=>{const s=St.value.filter(l=>(_btSel.value.length===0||_btSel.value.indexOf(l.billTypeName)>=0)&&(_sbSel.value.length===0||_sbSel.value.indexOf(l.subBillTypeName)>=0)),t=$.value,e=F.value;return s.sort((l,n)=>{let r=l[t],b=n[t];return t==="billTypeName"||t==="subBillTypeName"?(e==="desc"?String(b||"").localeCompare(String(r||""),"zh-CN"):String(r||"").localeCompare(String(b||""),"zh-CN")):(r=parseFloat(r)||0,b=parseFloat(b)||0,e==="desc"?b-r:r-b)}),s});window.__fsBillFilter={bt:_btSel,sb:_sbSel,rd:_rdSel,rows:St,billNames:g(()=>{const m={};S.value.forEach(t=>{m[_bn(t)]=1});return Object.keys(m).sort((a,b)=>a.localeCompare(b,"zh-CN"))})};function lt(){const[s,t]=u.value.split("-").map(Number),e=new Date(s,t-2,1);u.value=Q(e),U()}function Ct(){const[s,t]=u.value.split("-").map(Number),e=new Date(s,t,1);u.value=Q(e),U()}function Q(s){const t=s.getFullYear(),e=String(s.getMonth()+1).padStart(2,"0");return`${t}-${e}`}function U(){T(!1)}async function T(s=!1){var e,l;if(D.value="",!u.value)return;if(v.info(p,`刷新财务数据: 月份=${u.value}`),!s){const n=et(u.value);if(n&&n.bills){v.debug(p,"使用缓存数据",{month:u.value,count:n.bills.length}),I.value=n.bills,C.value=n.statistics||null,J(n.bills);return}}let t;try{t=await ot()}catch(n){v.error(p,"获取agentId失败",{error:n==null?void 0:n.message})}R.value=!t,h.value.length===0&&await X(u.value),_.value=!0,j.value="加载中...",I.value=[],C.value=null;try{const n=await xt([],u.value,x=>{j.value=x});I.value=n||[];const r=n.reduce((x,M)=>x+(parseFloat(M.income)||0),0),b=n.reduce((x,M)=>x+Math.abs(parseFloat(M.prepaymentBonus)||0),0),Y=n.reduce((x,M)=>x+(parseInt(M.totalOrderCount)||0),0),nt=r+b;C.value={total:n.length,amount:nt.toFixed(2),billTotal:r.toFixed(2),prepayment:b.toFixed(2),orders:Y,avgAmount:Y>0?(nt/Y).toFixed(2):"0.00"},J(I.value),n.length>0?mt(u.value,{bills:n,statistics:C.value}):v.debug(p,"空结果不缓存"),v.debug(p,"财务数据加载完成",{month:u.value,count:I.value.length,statsTotal:(e=C.value)==null?void 0:e.total,statsAmount:(l=C.value)==null?void 0:l.amount})}catch(n){D.value=(n==null?void 0:n.message)||"加载失败",v.error(p,"加载财务数据失败",{month:u.value,error:n==null?void 0:n.message}),j.value=`加载失败: ${(n==null?void 0:n.message)||""}`}finally{_.value=!1}}async function Nt(){v.debug(p,"开始导出图片");const s=`finance_${u.value}_${m.value}`,t=`${Z.value} · 财务查询 · ${m==="summary"?"总汇总":m==="team"?"站点维度":m==="rider"?"骑手维度":"账单类型"}`;await Bt(W.value,{filename:s,title:t,hideSelectors:[".date-bar",".team-select-bar",".team-select-panel",".mode-bar",".action-bar"]})}return Ft(async()=>{const s=new Date,t=new Date(s.getFullYear(),s.getMonth()-1,1);u.value=Q(t);let e=null;try{e=localStorage.getItem("fengshen_agencyId"),v.debug(p,`从localStorage获取agentId=${e}`),e||(e=await ot(),v.debug(p,`从getAgencyId获取agentId=${e}`))}catch(n){v.warn(p,"获取agentId失败",{error:n==null?void 0:n.message})}R.value=!e,await X(u.value);const l=et(u.value);l&&l.bills&&l.bills.length>0?(I.value=l.bills,C.value=l.statistics||null,J(l.bills),v.debug(p,"已加载缓存数据",{month:u.value,count:l.bills.length})):(v.debug(p,"无缓存，自动拉取数据"),T(!0))}),(s,t)=>(i(),d("div",Mt,[a("div",Ot,[a("button",{type:"button",class:"nav-action","aria-label":"返回骑手明细",onClick:t[0]||(t[0]=e=>s.$router.push("/riders"))},"← 返回"),t[24]||(t[24]=a("span",{class:"nav-title"},"财务",-1)),a("button",{type:"button",class:O(["nav-action",{rotating:_.value}]),"aria-label":"刷新账单数据","aria-busy":_.value,onClick:t[1]||(t[1]=e=>T(!0))},o(_.value?"⟳":"刷新"),11,wt)]),a("div",Vt,[a("button",{type:"button",class:"date-arrow","aria-label":"上个月",onClick:lt},"◀"),ut(a("input",{type:"month","onUpdate:modelValue":t[2]||(t[2]=e=>u.value=e),class:"date-input",onChange:U},null,544),[[_t,u.value]]),a("button",{type:"button",class:"date-arrow","aria-label":"下个月",onClick:Ct},"▶"),a("span",Dt,o(Z.value),1)]),a("div",jt,[a("span",{class:"team-select-btn",onClick:t[3]||(t[3]=e=>G.value=!G.value)}," 站点选择 ("+o(y.value.length)+"/"+o(h.value.length)+") ▼ ",1),y.value.length<h.value.length?(i(),d("span",{key:0,class:"team-select-all",onClick:it},"全选")):(i(),d("span",{key:1,class:"team-select-all",onClick:ct},"取消全选"))]),G.value?(i(),d("div",zt,[(i(!0),d(z,null,L(h.value,e=>(i(),d("label",{key:e.id,class:"team-checkbox"},[ut(a("input",{type:"checkbox",value:e.id,"onUpdate:modelValue":t[4]||(t[4]=l=>y.value=l),onChange:dt},null,40,Lt),[[At,y.value]]),a("span",null,o(e.name),1)]))),128))])):w("",!0),a("div",Rt,[a("span",{class:O(["mode-chip",{active:m.value==="summary"}]),onClick:t[5]||(t[5]=e=>m.value="summary")},"总汇总",2),a("span",{class:O(["mode-chip",{active:m.value==="team"}]),onClick:t[6]||(t[6]=e=>m.value="team")},"站点维度",2),a("span",{class:O(["mode-chip",{active:m.value==="rider"}]),onClick:t[7]||(t[7]=e=>m.value="rider")},"骑手维度",2),a("span",{class:O(["mode-chip",{active:m.value==="billtype"}]),onClick:t[8]||(t[8]=e=>m.value="billtype")},"账单类型",2)]),a("div",Gt,[_.value||D.value?(i(),K(H,{key:0,state:_.value?"loading":"error","loading-text":j.value,desc:D.value,"action-text":"重试",onAction:t[9]||(t[9]=e=>T(!0))},null,8,["state","loading-text","desc"])):R.value?(i(),K(H,{key:1,state:"empty",title:"未获取到代理商信息",desc:"登录态失效后会读不到账单数据。",hint:"先重新登录，登录成功再回到本页查询。"},{actions:rt(()=>[a("button",{type:"button",class:"btn sv-action",onClick:t[10]||(t[10]=e=>s.$router.push("/login"))},"去登录")]),_:1})):S.value.length===0?(i(),K(H,{key:2,state:"empty",title:"当前月份暂无账单",desc:I.value.length===0&&C.value&&C.value.total===0?"当前月份无账单数据，可能是月初还未生成账单。":"当前筛选条件下没有匹配的账单。",hint:"可以切换到上个月查看，或重新拉取一次。"},{actions:rt(()=>[a("div",Jt,[a("button",{type:"button",class:"btn sv-action",onClick:lt},"◀ 上个月"),a("button",{type:"button",class:"btn sv-action",onClick:t[11]||(t[11]=e=>T(!0))},"重新拉取")])]),_:1},8,["desc"])):(i(),d("div",Et,[a("div",{ref_key:"chartRef",ref:W},[m.value==="summary"?(i(),d("div",Pt,[a("div",Qt,[t[25]||(t[25]=a("div",{class:"card-label"},"总账单数",-1)),a("div",Ut,o(vt.value),1)]),a("div",Yt,[t[26]||(t[26]=a("div",{class:"card-label"},"账单总金额",-1)),a("div",Kt,"¥"+o(at.value),1)]),a("div",qt,[t[27]||(t[27]=a("div",{class:"card-label"},"发薪总金额",-1)),a("div",Ht,"¥"+o(st.value),1)]),a("div",Wt,[t[28]||(t[28]=a("div",{class:"card-label"},"总单量",-1)),a("div",Xt,o(P.value),1)]),a("div",Zt,[t[29]||(t[29]=a("div",{class:"card-label"},"单均",-1)),a("div",te,"¥"+o(bt.value),1)]),a("div",ee,[t[30]||(t[30]=a("div",{class:"card-label"},"骑手数",-1)),a("div",ae,o(gt.value),1)])])):w("",!0),m.value==="team"?(i(),d("div",se,[a("table",le,[a("thead",null,[a("tr",null,[a("th",{class:"team-col sortable",onClick:t[31]||(t[31]=e=>f("stationName","station"))}," 站点名称 "+o(B.value==="stationName"?A.value==="desc"?"▼":"▲":""),1),a("th",{class:"num-col sortable",onClick:t[12]||(t[12]=e=>f("count","station"))}," 账单数 "+o(B.value==="count"?A.value==="desc"?"▼":"▲":""),1),a("th",{class:"num-col sortable",onClick:t[13]||(t[13]=e=>f("amount","station"))}," 发薪总金额 "+o(B.value==="amount"?A.value==="desc"?"▼":"▲":""),1),t[32]||(t[32]=a("th",{class:"num-col"},"总单量",-1)),t[33]||(t[33]=a("th",{class:"num-col"},"单均",-1)),t[34]||(t[34]=a("th",{class:"num-col"},"骑手数",-1))])]),a("tbody",null,[(i(!0),d(z,null,L(ht.value,e=>(i(),d("tr",{key:e.stationId},[a("td",ne,o(e.stationName),1),a("td",oe,o(e.count),1),a("td",ue,"¥"+o(e.amount),1),a("td",re,o(e.orders),1),a("td",ie,"¥"+o(e.avgAmount),1),a("td",ce,o(e.riderCount),1)]))),128))])])])):w("",!0),m.value==="rider"?(i(),d("div",de,[a("table",me,[a("thead",null,[a("tr",null,[a("th",{class:"team-col sortable",onClick:t[14]||(t[14]=e=>f("knightName","rider"))}," 骑手姓名 "+o(N.value==="knightName"?k.value==="desc"?"▼":"▲":""),1),a("th",{class:"text-col sortable",onClick:t[15]||(t[15]=e=>f("stationName","rider"))}," 站点 "+o(N.value==="stationName"?k.value==="desc"?"▼":"▲":""),1),a("th",{class:"text-col sortable",onClick:t[16]||(t[16]=e=>f("billName","rider"))}," 账单名称 "+o(N.value==="billName"?k.value==="desc"?"▼":"▲":""),1),a("th",{class:"num-col sortable",onClick:t[17]||(t[17]=e=>f("amount","rider"))}," 发薪总金额 "+o(N.value==="amount"?k.value==="desc"?"▼":"▲":""),1),a("th",{class:"num-col sortable",onClick:t[18]||(t[18]=e=>f("orders","rider"))}," 总单量 "+o(N.value==="orders"?k.value==="desc"?"▼":"▲":""),1),a("th",{class:"num-col sortable",onClick:t[19]||(t[19]=e=>f("avgAmount","rider"))}," 单均 "+o(N.value==="avgAmount"?k.value==="desc"?"▼":"▲":""),1)])]),a("tbody",null,[(i(!0),d(z,null,L(kt.value,e=>(i(),d("tr",{key:e._k},[a("td",ve,o(e.knightName),1),a("td",pe,o(e.stationName),1),a("td",{class:"text-col bill-col"},o(e.billName),1),a("td",ge,"¥"+o(e.amount),1),a("td",ye,o(e.orders),1),a("td",he,"¥"+o(e.avgAmount),1)]))),128))])])])):w("",!0),m.value==="billtype"?(i(),d("div",fe,[a("table",ke,[a("thead",null,[a("tr",null,[a("th",{class:"team-col sortable",onClick:t[35]||(t[35]=e=>f("billTypeName","billtype"))}," 账单类型 "+o($.value==="billTypeName"?F.value==="desc"?"▼":"▲":""),1),a("th",{class:"text-col sortable",onClick:t[36]||(t[36]=e=>f("subBillTypeName","billtype"))}," 子类型 "+o($.value==="subBillTypeName"?F.value==="desc"?"▼":"▲":""),1),a("th",{class:"num-col sortable",onClick:t[20]||(t[20]=e=>f("count","billtype"))}," 账单数 "+o($.value==="count"?F.value==="desc"?"▼":"▲":""),1),a("th",{class:"num-col sortable",onClick:t[21]||(t[21]=e=>f("amount","billtype"))}," 总金额 "+o($.value==="amount"?F.value==="desc"?"▼":"▲":""),1),a("th",{class:"num-col sortable",onClick:t[22]||(t[22]=e=>f("orders","billtype"))}," 总单量 "+o($.value==="orders"?F.value==="desc"?"▼":"▲":""),1),a("th",{class:"num-col sortable",onClick:t[23]||(t[23]=e=>f("avgAmount","billtype"))}," 单均 "+o($.value==="avgAmount"?F.value==="desc"?"▼":"▲":""),1),t[37]||(t[37]=a("th",{class:"num-col"},"占比",-1))])]),a("tbody",null,[(i(!0),d(z,null,L(It.value,(e,l)=>(i(),d("tr",{key:l},[a("td",Se,o(e.billTypeName),1),a("td",Ie,o(e.subBillTypeName||"-"),1),a("td",Ce,o(e.count),1),a("td",Ne,"¥"+o(e.amount),1),a("td",Fe,o(e.orders),1),a("td",_e,"¥"+o(e.avgAmount),1),a("td",$e,o(e.percent)+"%",1)]))),128))])])])):w("",!0)],512),a("div",{class:"action-bar"},[a("button",{class:"btn btn-export",onClick:Nt},"导出图片")])]))])]))}},ze=Tt(xe,[["__scopeId","data-v-b2589c97"]]);export{ze as default};

;(function(){
  var chip=null, sheet=null, open=false;
  var NONE="\u0000none";

  function FS(){ return window.__fsBillFilter; }
  function mode(){
    if(document.querySelector(".bt-wrap .data-table")) return "bt";
    if(document.querySelector(".rd-wrap .data-table")) return "rd";
    return "";
  }
  function dims(){
    var m=mode();
    if(m==="bt") return [{f:"billTypeName",r:"bt",t:"账单类型"},{f:"subBillTypeName",r:"sb",t:"子类型"}];
    if(m==="rd") return [{f:"billName",r:"rd",t:"账单名称"}];
    return [];
  }
  function refOf(r){ var f=FS(); if(!f) return null; return r==="bt"?f.bt:(r==="sb"?f.sb:f.rd); }
  function rows(){ var f=FS(); return (f&&f.rows&&f.rows.value)||[]; }
  function hasTable(){ return mode()!==""; }
  function selOf(r){ var x=refOf(r); return (x&&x.value)||[]; }
  function isFiltered(r){ return selOf(r).length>0; }
  function eff(r){ return selOf(r).filter(function(x){ return x!==NONE; }); }

  function uniq(field,r){
    var out=[], seen={};
    if(r==="rd"){
      var f=FS();
      return (f&&f.billNames&&f.billNames.value)||[];
    }
    rows().forEach(function(x){ var v=(x[field]&&String(x[field]).trim())||"-"; if(!seen[v]){ seen[v]=1; out.push(v); } });
    out.sort(function(a,b){ return String(a).localeCompare(String(b),"zh-CN"); });
    return out;
  }
  function setSel(r,arr){
    var x=refOf(r); if(!x) return;
    x.value=arr.slice();
    renderChip(); if(open) renderSheet();
  }

  function ensureChip(){
    if(chip && document.body.contains(chip)) return chip;
    chip=document.createElement("div");
    chip.id="fs-bt-filter-chip";
    chip.style.cssText="position:fixed;right:14px;bottom:86px;z-index:900;display:none;align-items:center;gap:6px;padding:9px 14px;border-radius:22px;background:#1677ff;color:#fff;font-size:13px;font-weight:500;box-shadow:0 6px 18px rgba(22,119,255,.35);cursor:pointer;user-select:none";
    chip.onclick=function(){ open=!open; if(open) renderSheet(); else closeSheet(); };
    document.body.appendChild(chip);
    return chip;
  }

  function renderChip(){
    var c=ensureChip();
    var show=hasTable() && !!FS();
    c.style.display=show?"flex":"none";
    if(!show) return;
    var n=0;
    dims().forEach(function(d){ if(isFiltered(d.r)) n++; });
    c.textContent = n? "筛选 · 已筛选 "+n+" 项" : "筛选";
    c.style.background = n? "#fa8c16" : "#1677ff";
    c.style.boxShadow = n? "0 6px 18px rgba(250,140,22,.35)" : "0 6px 18px rgba(22,119,255,.35)";
  }

  function closeSheet(){ open=false; if(sheet&&sheet.parentNode) sheet.parentNode.removeChild(sheet); sheet=null; }

  function mkLink(txt,fn){
    var a=document.createElement("a");
    a.textContent=txt;
    a.style.cssText="color:#1677ff;font-size:13px;cursor:pointer;padding:2px 6px;white-space:nowrap";
    a.onclick=function(e){ e.stopPropagation(); fn(); };
    return a;
  }

  function renderSheet(){
    closeSheet();
    if(!FS()) return;
    var wrap=document.createElement("div");
    wrap.style.cssText="position:fixed;inset:0;z-index:1000;background:rgba(0,0,0,.35);display:flex;align-items:flex-end";
    wrap.onclick=function(e){ if(e.target===wrap) closeSheet(); };

    var box=document.createElement("div");
    box.style.cssText="width:100%;max-height:76vh;background:#fff;border-radius:16px 16px 0 0;display:flex;flex-direction:column;overflow:hidden";

    var head=document.createElement("div");
    head.style.cssText="display:flex;align-items:center;justify-content:space-between;padding:14px 16px;border-bottom:1px solid #eee;font-size:15px;font-weight:600;color:#222";
    var h1=document.createElement("span"); h1.textContent="筛选维度"; head.appendChild(h1);
    var closeBtn=document.createElement("span");
    closeBtn.textContent="关闭";
    closeBtn.style.cssText="font-size:13px;font-weight:400;color:#1677ff;padding:4px 6px;cursor:pointer";
    closeBtn.onclick=closeSheet;
    head.appendChild(closeBtn);
    box.appendChild(head);

    var body=document.createElement("div");
    body.style.cssText="overflow-y:auto;-webkit-overflow-scrolling:touch;padding:4px 0 12px";

    var list=dims();
    if(list.length===0){ closeSheet(); return; }

    list.forEach(function(d){
      var all=uniq(d.f,d.r);
      if(all.length===0) return;
      var filtered=isFiltered(d.r);
      var cur=eff(d.r);

      var sec=document.createElement("div");
      sec.style.cssText="padding:10px 16px 4px";

      var t=document.createElement("div");
      t.style.cssText="display:flex;align-items:center;gap:6px;font-size:13px;color:#666;padding:4px 0 8px";
      var b=document.createElement("b");
      b.textContent=d.t;
      b.style.cssText="color:#222;font-size:14px";
      var c=document.createElement("span");
      c.style.cssText="color:#999;flex:1";
      c.textContent="已选 "+(filtered? cur.length : all.length)+"/"+all.length;
      t.appendChild(b); t.appendChild(c);
      t.appendChild(mkLink("全选", function(){ setSel(d.r, []); }));
      t.appendChild(mkLink("反选", function(){
        var base = filtered ? cur : all;
        var inv = all.filter(function(v){ return base.indexOf(v)<0; });
        setSel(d.r, inv.length===all.length? [] : (inv.length===0? [NONE] : inv));
      }));
      t.appendChild(mkLink("清空", function(){ setSel(d.r, [NONE]); }));
      sec.appendChild(t);

      all.forEach(function(v){
        var checked = filtered ? cur.indexOf(v)>=0 : true;
        var row=document.createElement("div");
        row.style.cssText="display:flex;align-items:center;gap:10px;padding:9px 0;border-bottom:1px solid #f5f5f5;font-size:13px;color:#222";
        var cb=document.createElement("input");
        cb.type="checkbox"; cb.checked=checked;
        cb.style.cssText="width:18px;height:18px;flex:none;margin:0";
        cb.onchange=function(){
          var base2 = filtered ? cur.slice() : all.slice();
          var next;
          if(cb.checked){ if(base2.indexOf(v)<0) base2.push(v); next=base2; }
          else { next = base2.filter(function(x){ return x!==v; }); }
          if(next.length===all.length) setSel(d.r, []);
          else if(next.length===0) setSel(d.r, [NONE]);
          else setSel(d.r, next);
        };
        var name=document.createElement("span");
        name.textContent=v;
        name.style.cssText="flex:1;min-width:0;word-break:break-all;line-height:1.35";
        name.onclick=function(){ cb.checked=!cb.checked; cb.onchange(); };
        var only=document.createElement("a");
        only.textContent="仅此";
        only.style.cssText="flex:none;font-size:12px;color:#1677ff;padding:2px 8px;border:1px solid #d6e4ff;border-radius:10px;cursor:pointer";
        only.onclick=function(e){ e.stopPropagation(); setSel(d.r,[v]); };
        row.appendChild(cb); row.appendChild(name); row.appendChild(only);
        sec.appendChild(row);
      });
      body.appendChild(sec);
    });

    var foot=document.createElement("div");
    foot.style.cssText="padding:10px 16px 16px;border-top:1px solid #f0f0f0;font-size:12px;color:#999;display:flex;align-items:center;justify-content:space-between";
    var shown=document.createElement("span");
    shown.textContent="当前显示 "+document.querySelectorAll(".table-wrap .data-table tbody tr").length+" 行";
    var reset=document.createElement("span");
    reset.textContent="重置全部筛选";
    reset.style.cssText="color:#1677ff;cursor:pointer;padding:4px 6px";
    reset.onclick=function(){ setSel("bt",[]); setSel("sb",[]); setSel("rd",[]); };
    foot.appendChild(shown); foot.appendChild(reset);
    box.appendChild(foot);

    box.appendChild(body);
    wrap.appendChild(box);
    document.body.appendChild(wrap);
    sheet=wrap;
  }

  // 单元格内联样式兜底（scoped CSS 优先级不稳，直接写行内样式最保险）
  var _fixT=null;
  function paint(el,minW){
    el.style.maxWidth="none";
    if(minW) el.style.minWidth=minW;
    el.style.whiteSpace="normal";
    el.style.overflow="visible";
    el.style.textOverflow="clip";
    el.style.wordBreak="break-all";
    el.style.lineHeight="1.32";
    el.style.verticalAlign="top";
  }
  function fixCells(){
    var a=document.querySelectorAll(".finance-page .data-table td.team-col,.finance-page .data-table th.team-col");
    for(var i=0;i<a.length;i++) paint(a[i],"128px");
    var b=document.querySelectorAll(".finance-page .data-table td.text-col,.finance-page .data-table th.text-col");
    for(var j=0;j<b.length;j++) paint(b[j],"86px");
    var c=document.querySelectorAll(".finance-page .data-table td.bill-col,.finance-page .data-table th.bill-col");
    for(var k=0;k<c.length;k++) c[k].style.minWidth="120px";
  }
  function scheduleFix(){ if(_fixT) return; _fixT=setTimeout(function(){ _fixT=null; try{ fixCells(); }catch(e){} }, 40); }
  try{
    new MutationObserver(scheduleFix).observe(document.documentElement,{childList:true,subtree:true});
  }catch(e){}

  setInterval(function(){
    try{ renderChip(); fixCells(); if(open && !sheet) renderSheet(); }catch(e){}
  }, 800);

  window.__fsBillOpenFilter=function(){ open=true; renderSheet(); };
})();
