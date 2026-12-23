import {provider} from '../inference/rca.ts'
import {setTimeout as sleep} from 'node:timers/promises'
import type {Query} from './intake.ts'

const metrics = {
  observability:'failedRequestPercent', kubernetes:'unreadyPods',
  aws:'unhealthyInstances', deployment:'failedRollouts',
  security:'policyViolations', finops:'hourlyCostUSD'
} as const
type Role = keyof typeof metrics

async function read(query:Query,event:string,role:Role) {
  const base = {id:event+'-'+role,role,metric:metrics[role]}
  for (let attempt=1; attempt<=3; attempt++) {
    try {
      const {rows:[row]} = await query(`
        SELECT value,sampled_at FROM observations
        WHERE event=$1 AND role=$2 AND sampled_at BETWEEN now()-interval '5 minutes' AND now()`,
        [event,role])
      if (!row) return {...base,attempt,state:'missing'}
      const value = row.value
      if (!Number.isFinite(value) || value<0 || value>1e9 ||
          (role==='observability' && value>100))
        return {...base,attempt,state:'invalid'}
      return {...base,attempt,state:'ok',value:Number(value),
        sampledAt:new Date(row.sampled_at).toISOString()}
    } catch {
      if (attempt===3) return {...base,attempt,state:'unavailable'}
      await sleep(50*attempt+Math.random()*100)
    }
  }
  throw Error('Read exhausted')
}

export async function investigate(query:Query,event:string) {
  if (typeof event!=='string' || !/^[1-9]\d{0,18}$/.test(event)) throw Error('Invalid event')
  const {rows:[job]} = await query(`
    SELECT status,service_name FROM events JOIN outbox ON event=id WHERE event=$1 AND done IS NULL`,[event])
  if (!job) return
  const evidence:Awaited<ReturnType<typeof read>>[] = []
  if (job.status==='firing') {
    const roles = Object.keys(metrics) as Role[]
    while (roles.length)
      evidence.push(...await Promise.all(roles.splice(0,2).map(role=>
        role==='observability' && process.env.PROMETHEUS_URL
          ? sample(process.env.PROMETHEUS_URL,event,job.service_name) : read(query,event,role))))
  }
  const impact = evidence.find(e=>e.role==='observability')
  const rate = impact && 'value' in impact ? impact.value : undefined
  const severity = rate===undefined ? 'unknown' : rate>=20 ? 'SEV1' : rate>=5 ? 'SEV2' : 'SEV3'
  const report = {commander:'Incident Commander',status:job.status,severity,
    basis:rate===undefined ? [] : [impact!.id],evidence,
    hypotheses:evidence.filter(e=>'value' in e && e.value>0 && e.role!=='finops')
      .map(e=>({signal:e.metric,confidence:'uncertain',evidenceIds:[e.id]}))}
  await query(`
    WITH claimed AS (
      UPDATE outbox SET done=now() WHERE event=$1 AND done IS NULL RETURNING event
    ), audited AS (
      INSERT INTO investigation_audit(event,report) SELECT event,$2::jsonb FROM claimed RETURNING event
    ) INSERT INTO inference_jobs(event) SELECT event FROM audited WHERE $3::boolean`,
    [event,JSON.stringify(report),!!provider() && job.status==="firing"])
}

async function sample(endpoint:string,event:string,service:string|null) {
  const meta = {id:event+'-observability',role:'observability' as const,
    metric:'failedRequestPercent' as const,source:'prometheus',service,attempt:1}
  const missing = {...meta,state:'missing'}
  if (service!=='checkout' && service!=='inventory') return missing
  try {
    const labels = `job="lab",service_name="${service}",span_kind="SPAN_KIND_SERVER"`
    const all = `lab_calls_total{${labels}}`
    const errors = `lab_calls_total{${labels},status_code="STATUS_CODE_ERROR"}`
    const url = new URL('/api/v1/query',endpoint)
    // Instant results carry evaluation time, so check actual scrape age too.
    url.searchParams.set('query',`sum(increase(${errors}[2m])) / sum(increase(${all}[2m])) * 100
      and on() (min(timestamp(${all})) >= time() - 45)
      and on() (min(timestamp(${errors})) >= time() - 45)`)
    const res = await fetch(url,{redirect:'error',signal:AbortSignal.timeout(2000)})
    if (!res.ok || !res.body) {
      await res.body?.cancel()
      return {...meta,state:'unavailable'}
    }
    const bytes = Buffer.alloc(16384)
    let size = 0
    for await (const chunk of res.body) {
      if (size+chunk.length>bytes.length) return missing
      bytes.set(chunk,size)
      size += chunk.length
    }
    const {status,data,warnings} = JSON.parse(bytes.toString('utf8',0,size))
    if (status!=='success' || warnings?.length || data?.resultType!=='vector' ||
        !Array.isArray(data.result) || data.result.length!==1) return missing
    const pair = data.result[0]?.value
    if (!Array.isArray(pair) || pair.length!==2) return missing
    const [seconds,raw] = pair
    const age = Date.now()-seconds*1000
    if (!Number.isFinite(seconds) || age<0 || age>45000 ||
        typeof raw!=='string' || !/^\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(raw) ||
        Number(raw)>100) return missing
    return {...meta,state:'ok',value:Number(raw),sampledAt:new Date(seconds*1000).toISOString()}
  } catch {
    return {...meta,state:'unavailable'}
  }
}
