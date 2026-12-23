const {chromium}=require(process.env.KIROCREW_SCRATCH+'/pw/node_modules/playwright-core')
const models=[
  ['Architecture','Service and evidence paths',[
    ['Application','Checkout','Inventory','Service logs'],
    ['Telemetry','OTLP collector','Span metrics','Prometheus'],
    ['Detection','Alertmanager','Intake API','PostgreSQL'],
    ['Investigation','Outbox','BullMQ worker','Audit history'],
    ['Reporting','Audit history','Host worker','Private Drive']]],
  ['Workflow','Incident decision path',[
    ['01   Receive','Authenticate','Deduplicate','Commit event'],
    ['02   Inspect','Assign roles','Check freshness','Record evidence'],
    ['03   Diagnose','Rank signals','Optional model','Validate IDs'],
    ['04   Control','Dry run','Signed approval','Target lock'],
    ['05   Verify','Check revision','Sample health','Close or escalate']]]]
async function render(){
  const browser=await chromium.launch({executablePath:process.env.HOME+'/.cache/ms-playwright/chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell'})
  try{
    const page=await browser.newPage({viewport:{width:1260,height:790}})
    for(const [name,title,rows] of models){
      await page.setContent(`<style>body{background:#f2f6fa;color:#162c45;margin:60px;font:22px Arial}
        h1{margin:14px 0 36px}b{color:#056f65;font-size:19px;letter-spacing:2px}
        section{display:grid;grid-template-columns:245px 1fr 42px 1fr 42px 1fr;align-items:center;margin:16px 0}
        strong,span{border-radius:12px;padding:26px 12px;text-align:center}
        strong{background:#162c45;color:white;margin-right:15px}span{border:1px solid #bfcedd;background:white}
        i{text-align:center;font:30px Arial;color:#067364}footer{margin-top:38px;font-size:18px;color:#47617a}</style>
        <b>OPSPILOT AI  /  ${name.toUpperCase()}</b><h1>${title}</h1>
        ${rows.map(([role,...steps])=>'<section><strong>'+role+'</strong>'+steps.map(v=>'<span>'+v+'</span>').join('<i>→</i>')+'</section>').join('')}
        <footer>Vamsi Kandula    ·    Development design    /    Cloud deployment pending</footer>`)
      await page.screenshot({path:process.env.KIROCREW_SCRATCH+'/'+name+'.png'})
    }
  } finally{await browser.close()}
}
render().catch(e=>{console.error(e);process.exitCode=1})
