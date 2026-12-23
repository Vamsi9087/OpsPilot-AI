// node simulations/dry.mjs --dev  |  node simulations/dry.mjs --test
// In-memory only. Virtual milliseconds and simulated approvals have no live authority.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {pathToFileURL} from 'node:url'

const cases = [
  // fault, observed detail, failed %, unready, failed rollouts, expected role
  ['CrashLoopBackOff','exit=1 restarts=5',100,1,0,'kubernetes'],
  ['OOMKilled','exit=137 memoryMiB=129 limitMiB=128',100,1,0,'kubernetes'],
  ['failed deployment','ProgressDeadlineExceeded',0,1,1,'deployment'],
  ['database outage','postgres ECONNREFUSED',100,0,0,'observability'],
  ['high CPU','cpuPercent=99 throttled=true',10,0,0,'observability'],
  ['DNS','inventory ENOTFOUND',100,0,0,'observability'],
  ['invalid image','ImagePullBackOff manifest unknown',100,1,1,'kubernetes'],
  ['latency','inventory LATENCY_MS=900',5,0,0,'observability']
]
const identity = {environment:'dev',cluster:'memory://opspilot-dev',namespace:'opspilot-sim-dev'}
const hash = x => createHash('sha256').update(JSON.stringify(x)).digest('hex')
const iso = ms => new Date(Date.UTC(2026,0,1)+ms).toISOString()

export function replay(context,index,approve,record=null) {
  assert.deepEqual(context,identity)
  assert(Number.isInteger(index) && index>=0 && index<cases.length)
  const [fault,detail,rate,pods,rollouts,expected] = cases[index]
  const event = String(index+1)
  const target = {uid:'fixture-'+event,revision:1,service:'inventory',fault:null}
  const plan = hash({identity,target,fault,inverse:'reset',expiresMs:5000})
  const audit = []
  const consent = (action,at) => {
    const request = {action,plan,at}
    assert.deepEqual(approve({...request}),{...request,approved:true})
    audit.push(request)
  }
  const result = {mode:'synthetic',event,fault,plan,audit,ai:null,cleaned:false}
  try {
    consent('inject',0)
    target.fault = fault
    const evidence = [
      ['observability','failedRequestPercent',rate],
      ['kubernetes','unreadyPods',pods],
      ['deployment','failedRollouts',rollouts]
    ].map(([role,metric,value])=>({id:event+'-'+role,role,metric,value,
      state:'ok',attempt:1,sampledAt:iso(1000)}))
    const report = {status:'firing',evidence}
    const digest = hash(report)
    const score = id => ({id,correctRole:id===event+'-'+expected})
    const selected = evidence.findLast(e=>e.value>0)
    if (record) {
      const {reportHash,status,model,usage,hypothesis} = record
      assert(reportHash===digest && record.event===event && status==='ok' && model?.trim())
      const [id] = hypothesis.evidenceIds
      assert(hypothesis.evidenceIds.length===1 && evidence.some(e=>e.id===id &&
        e.value>0 && e.metric===hypothesis.metric && e.value===hypothesis.value))
      for (const n of [usage.prompt_tokens,usage.completion_tokens])
        assert(Number.isSafeInteger(n) && n>0)
      result.ai = {...score(id),model,usage}
    }
    const alerts = ['firing','resolved'].map(status=>({status,startsAt:iso(1000),
      fingerprint:plan.slice(0,16),labels:{service_name:'checkout'}}))
    consent('reset',2000)
    target.fault = null
    const probes = [3000,4000,5000].map(at=>({at,status:target.fault?503:200,
      p95Ms:target.fault?900:40}))
    assert(probes.every(p=>p.status===200 && p.p95Ms<=250))
    alerts[1].endsAt = iso(probes.at(-1).at)
    return Object.assign(result,{detail,report,reportHash:digest,baseline:score(selected.id),
      notifications:alerts.map(alert=>({alerts:[alert]})),probes,
      virtualMs:{fault:0,detection:1000,verifiedRecovery:probes.at(-1).at}})
  } finally {
    target.fault = null
    result.cleaned = true
  }
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const mode = process.argv[2]
  assert(process.argv.length===3 && ['--dev','--test'].includes(mode))
  const allow = request=>({...request,approved:true})
  const run = ()=>cases.map((_,i)=>replay(identity,i,allow))
  const rows = run()
  if (mode==='--dev') console.log(JSON.stringify(rows,null,2))
  else {
    assert.deepEqual(rows,run())
    assert.equal(new Set(rows.map(r=>r.plan)).size,8)
    assert(rows.every(r=>r.cleaned && r.ai===null && r.audit.length===2))
    for (const key of Object.keys(identity))
      assert.throws(()=>replay({...identity,[key]:'prod'},0,allow))
    assert.throws(()=>replay(identity,0,()=>null))
    assert.throws(()=>replay(identity,0,r=>r.action==='inject'?allow(r):null))
    assert.throws(()=>replay(identity,0,allow,{reportHash:'wrong'}))
    console.log('8 deterministic dry runs and denial checks passed')
  }
}
