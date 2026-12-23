const assert=require('node:assert/strict')
const {chromium}=require(process.env.KIROCREW_SCRATCH+'/pw/node_modules/playwright-core')
const url='http://127.0.0.1:43178/'
async function run(){
  assert.equal((await fetch(url)).status,401)
  const headers={authorization:'Basic '+Buffer.from('viewer:'+process.env.DASHBOARD_VIEWER_PASSWORD).toString('base64')}
  assert.equal((await fetch(url,{headers})).status,200)
  assert.equal((await fetch(url+'?view=Approvals',{headers})).status,403)
  const b=await chromium.launch({executablePath:process.env.HOME+'/.cache/ms-playwright/chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell'})
  try {
    const page=await b.newPage({viewport:{width:1100,height:740},httpCredentials:{username:'operator',password:process.env.DASHBOARD_PASSWORD}})
    await page.goto(url)
    console.log((await page.innerText('body')).slice(0,160))
    const post=async(body,token=process.env.ALERT_TOKEN)=>(await fetch('http://127.0.0.1:43179/alerts',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body})).status
    assert.equal(await post('{}','wrong'),401)
    assert.equal(await post('{}'),400)
    const body=JSON.stringify({alerts:[{fingerprint:'abc',startsAt:new Date().toISOString(),status:'firing',labels:{service_name:'checkout'}}]})
    for(let i=0;i<2;i++) assert.equal(await post(body),204)
    await page.evaluate(()=>window.keepDocument=true)
    await page.getByText(/Audit recorded/).first().waitFor({timeout:30000})
    assert.equal(await page.evaluate(()=>window.keepDocument),true)
    console.log('Audit appeared without reload')
    const text=await page.innerText('body')
    console.log(text.slice(0,420))
    await page.screenshot({path:'dashboard.png'})
    assert.match(text,/checkout/i)
    assert.match(text,/Audit recorded/)
    assert.equal(text.match(/Audit recorded/g).length,1)
    await page.getByLabel('Incident status').selectOption('Resolved')
    await page.getByText('No matches.').waitFor()
    await page.getByLabel('Incident status').selectOption('')
    const tabs=page.getByRole('navigation',{name:'Workspace'}).getByRole('link')
    assert.equal(await tabs.count(),18)
    await page.getByRole('button',{name:'Dark theme'}).click()
    await page.getByRole('button',{name:'Light theme'}).waitFor()
    await page.getByRole('searchbox').fill('absent-service')
    await page.getByText('No matches.').waitFor()
    await page.getByRole('searchbox').fill('')
    for(const width of [1100,375]){
      await page.setViewportSize({width,height:740})
      for(const name of await tabs.allTextContents()){
        await page.getByRole('link',{name,exact:true}).click()
        await page.getByRole('heading',{level:1,name,exact:true}).waitFor()
        assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),name)
        if(name==='Approvals') await page.getByText(/Signed receipts only/).waitFor()
        if(name==='Docs'){
          const link=page.getByRole('link',{name:/Open private OpsPilot reports/})
          assert.match(await link.getAttribute('href'),/^https:\/\/drive\.google\.com\/drive\/folders\//)
          if(width===375) await page.screenshot({path:'docs.png',fullPage:true})
        }
      }
      console.log('18 views passed at',width)
    }
  } finally {await b.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
