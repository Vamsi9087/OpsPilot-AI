import {createHash, verify, type KeyObject} from 'node:crypto'

const target = '/apis/apps/v1/namespaces/opspilot-dev/deployments/inventory'
const criteria = {samples:3, intervalMs:1000, maxP95Ms:250, timeoutMs:15000}
type Deployment = {
  kind:string, apiVersion:string,
  metadata:{namespace:string,name:string,uid:string,resourceVersion:string,generation:number,deletionTimestamp?:string},
  spec:{template:{spec:{containers:{name:string,image:string,env:{name:string,value:string,valueFrom?:unknown}[]}[]}}}
}
type Sample = {at:number,value:number}
type Client = {
  // Trusted adapter pinned to the local dev cluster. Never retry PATCH.
  cluster:string
  get(path:string,signal:AbortSignal):Promise<Deployment>
  patch(path:string,jsonPatch:string,query:''|'?dryRun=All',signal:AbortSignal):Promise<Deployment>
  checkoutStatus(signal:AbortSignal):Promise<Sample>
  inventoryP95Ms(signal:AbortSignal):Promise<Sample>
}
type Query = (sql:string,args:unknown[])=>Promise<{rows:unknown[]}>
function requireSafe(ok:unknown):asserts ok {
  if (!ok) throw Error('Recovery denied')
}
function inspect(d:Deployment) {
  const m = d.metadata, cs = d.spec.template.spec.containers, c = cs[0]
  requireSafe(d.kind==='Deployment' && d.apiVersion==='apps/v1' &&
    m.namespace==='opspilot-dev' && m.name==='inventory' && !m.deletionTimestamp &&
    typeof m.uid==='string' && m.uid && typeof m.resourceVersion==='string' && m.resourceVersion &&
    Number.isSafeInteger(m.generation) && m.generation>0 &&
    cs.length===1 && c.name==='inventory' && c.image==='opspilot/inventory:dev' &&
    c.env.filter(e=>e.name==='LATENCY_MS').length===1)
  const e = c.env[0]
  requireSafe(e.name==='LATENCY_MS' && !e.valueFrom && typeof e.value==='string')
  return {uid:m.uid,rv:m.resourceVersion,generation:m.generation,value:e.value}
}
type Revision = ReturnType<typeof inspect>
function patch(r:Revision,value:string) {
  const base = '/spec/template/spec/containers/0/env/0'
  const test = (path:string,value:unknown)=>({op:'test',path,value})
  return JSON.stringify([test('/metadata/uid',r.uid),test('/metadata/resourceVersion',r.rv),
    test('/metadata/generation',r.generation),test(base+'/name','LATENCY_MS'),
    test(base+'/value',r.value),{op:'replace',path:base+'/value',value}])
}
async function bounded<T>(ms:number,read:(s:AbortSignal)=>Promise<T>) {
  const ctrl = new AbortController()
  const timer = setTimeout(()=>ctrl.abort(),ms)
  try {
    return await Promise.race([new Promise<never>((_,reject)=>
      ctrl.signal.addEventListener('abort',()=>reject(Error('Timeout')))),read(ctrl.signal)])
  } finally { clearTimeout(timer) }
}
async function healthy(client:Client,start:number) {
  return bounded(criteria.timeoutMs,async signal=>{
    let after = start
    for (let i=0;i<criteria.samples;i++) {
      await new Promise(resolve=>setTimeout(resolve,criteria.intervalMs))
      signal.throwIfAborted()
      const [p,m] = await Promise.all([client.checkoutStatus(signal),client.inventoryP95Ms(signal)])
      const now = Date.now()
      if (![p,m].every(s=>Number.isSafeInteger(s.at) && s.at>after && s.at<=now) ||
          p.value!==200 || !Number.isFinite(m.value) || m.value<0 || m.value>=criteria.maxP95Ms)
        return false
      after = now
    }
    return true
  })
}
const active = `FROM events e JOIN incidents i ON i.id=e.incident
  WHERE e.id=$1 AND e.status='firing' AND e.service_name='inventory'
    AND i.environment='dev' AND i.resolved IS NULL`
function checkResult(r:Revision,prior:Revision,value:string) {
  requireSafe(r.uid===prior.uid && r.generation===prior.generation+1 && r.value===value)
}

// Use autocommit queries. Only the closure returned by a successful preview can execute.
export async function preview(event:string,client:Client,query:Query,approver:KeyObject) {
  const dev = ()=>requireSafe(client.cluster==='opspilot-dev')
  dev()
  requireSafe(approver.type==='public' && approver.asymmetricKeyType==='ed25519' &&
    /^[1-9]\d*$/.test(event) && (await query('SELECT 1 '+active,[event])).rows.length===1)
  const read = ()=>bounded(3000,s=>{dev(); return client.get(target,s)}).then(inspect)
  const prior = await read()
  requireSafe(/^[1-9]\d{0,3}$/.test(prior.value) && Number(prior.value)<=2000)
  const forward = patch(prior,'0')
  const dry = await bounded(3000,s=>{dev(); return client.patch(target,forward,'?dryRun=All',s)})
  checkResult(inspect(dry),prior,'0')
  const expires = Date.now()+60000
  const plan = JSON.stringify({action:'reset-inventory-v1',event,cluster:'opspilot-dev',target,
    prior,forward,rollbackOnceTo:prior.value,criteria,expires})
  const digest = createHash('sha256').update(plan).digest('hex')
  async function execute(signature:Uint8Array) {
    dev()
    requireSafe(Date.now()<expires && signature.length===64 &&
      verify(null,Buffer.from(digest,'hex'),approver,signature))
    const claim = await query(`INSERT INTO recovery_attempts(event,digest,target,plan)
      SELECT e.id,$2,$3,$4::jsonb ${active} ON CONFLICT DO NOTHING RETURNING digest`,
      [event,digest,target,JSON.stringify({...JSON.parse(plan),approval:{
        method:'Ed25519',signedPlan:plan,signature:Buffer.from(signature).toString('base64'),
        keyFingerprint:createHash('sha256').update(approver.export({type:'spki',format:'der'})).digest('hex')
      }})])
    requireSafe(claim.rows.length===1)
    async function finish(result:string) {
      const saved = await query(`UPDATE recovery_attempts SET outcome=$2
        WHERE digest=$1 AND outcome='pending' RETURNING digest`,[digest,result])
      requireSafe(saved.rows.length===1)
      return result
    }
    if (Date.now()>=expires) return finish('expired')
    try {
      const write = (body:string)=>bounded(3000,s=>{
        dev()
        return client.patch(target,body,'',s)
      }).then(inspect)
      const applied = await write(forward)
      checkResult(applied,prior,'0')
      const ok = await healthy(client,Date.now()).catch(()=>false)
      const current = await read()
      checkResult(current,prior,'0')
      if (ok) return finish('verified')
      checkResult(await write(patch(current,prior.value)),current,prior.value)
      return finish('reverted')
    } catch { return finish('escalated') }
  }
  return {plan,digest,execute}
}
