import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {once} from 'node:events'
import {createServer} from 'node:http'
import {PGlite} from '@electric-sql/pglite'
import {intake} from './intake.ts'

test('auth, replay and terminal resolution',async t=>{
  const db = new PGlite()
  t.after(()=>db.close())
  await db.exec(await readFile(new URL('./schema.sql',import.meta.url),'utf8'))
  const app = intake((sql,p)=>db.query(sql,p),'dev','secret')
  app.listen(0,'127.0.0.1')
  await once(app,'listening')
  t.after(()=>{app.close()})
  const addr = app.address()
  assert(addr && typeof addr === 'object')
  const a = {fingerprint:'abc',startsAt:'2026-01-01T00:00:00Z',status:'firing',
    labels:{service_name:'checkout'}}
  const batch = [a,{...a,fingerprint:'def'}]
  const post = async (alerts:unknown[],authorization='Bearer secret') =>
    (await fetch('http://127.0.0.1:'+addr.port+'/alerts',{method:'POST',
      headers:{authorization},body:JSON.stringify({alerts})})).status
  const count = async () => (await db.query('SELECT event FROM outbox')).rows.length
  assert.equal(await post(batch,'Bearer forged'),401)
  assert.equal(await post(batch,''),401)
  assert.equal(await count(),0)
  assert.equal(await post(batch),204)
  assert.equal(await post(batch),204)
  assert.equal(await count(),2)
  const closed = [{...a,status:'resolved',endsAt:'2026-01-01T01:00:00Z'}]
  assert.equal(await post(closed),204)
  assert.equal(await post(closed),204)
  assert.equal(await post(batch),204)
  assert.equal(await count(),3)
  assert.equal((await db.query('SELECT id FROM incidents WHERE resolved IS NOT NULL')).rows.length,1)
  const requests:string[] = []
  const fixture = createServer((req,res)=>{
    requests.push(new URL(req.url!,'http://localhost').searchParams.get('query')!)
    const n = requests.length
    if (n===4) return res.end(' '.repeat(16384)+'{}')
    if (n===5) return
    const value = [Date.now()/1000-(n===2?60:0),'25']
    res.end(JSON.stringify({status:'success',data:{
      resultType:'vector',result:n===3?[]:[{value}]}}))
  }).listen(0,'127.0.0.1')
  const previous = process.env.PROMETHEUS_URL
  t.after(()=>{
    fixture.close()
    fixture.closeAllConnections()
    if (previous===undefined) delete process.env.PROMETHEUS_URL
    else process.env.PROMETHEUS_URL = previous
  })
  await once(fixture,'listening')
  const address = fixture.address()
  assert(address && typeof address==='object')
  process.env.PROMETHEUS_URL = 'http://127.0.0.1:'+address.port
  assert.equal(await post(['1','2','3'].map(fingerprint=>({...a,fingerprint}))),204)
  for (let i=1;i<=6;i++) await investigate((sql,p)=>db.query(sql,p),String(i))
  assert.equal(requests.length,5)
  assert.match(requests[0],/lab_calls_total.*service_name="checkout".*STATUS_CODE_ERROR/)
  const {rows} = await db.query<{severity:string}>("SELECT report->>'severity' AS severity FROM investigation_audit ORDER BY event")
  assert.deepEqual(rows.map(r=>r.severity),['SEV1',...Array(5).fill('unknown')])
})

import {investigate} from './investigation.ts'
test('bounded investigation, replay, resolution and immutable audit',async t=>{
  const db = new PGlite()
  t.after(()=>db.close())
  await db.exec(await readFile(new URL('./schema.sql',import.meta.url),'utf8'))
  const query = (sql:string,p?:unknown[])=>db.query(sql,p)
  await query('SELECT ingest($1,$2)',['dev',JSON.stringify(['firing','resolved'].map(status=>
    ({fingerprint:'abc',startsAt:'2026-01-01',endsAt:'2026-01-02',status})))])
  await db.exec("INSERT INTO observations(event,role,value) VALUES(1,'observability',20),(1,'kubernetes',2)")
  let active=0,peak=0,errors=0
  await investigate(async(sql,p)=>{
    if (p?.[1]==='aws') { errors++; throw Error('secret') }
    peak=Math.max(peak,++active)
    try { return await query(sql,p) } finally { active-- }
  },'1')
  assert.equal(peak,2)
  assert.equal(errors,3)
  await investigate(query,'1')
  await investigate(query,'2')
  const {rows} = await db.query<any>('SELECT report FROM investigation_audit JOIN outbox USING(event) WHERE done IS NOT NULL ORDER BY event')
  assert.equal(rows.length,2)
  assert.equal(rows[0].report.severity,'SEV1')
  assert.equal(rows[0].report.evidence.length,6)
  assert.equal(rows[1].report.evidence.length,0)
  assert.doesNotMatch(JSON.stringify(rows),/secret/)
  await assert.rejects(db.exec('DELETE FROM investigation_audit'),/append-only/)
})

test('coordination commits once and exports only controlled fields',async t=>{
  const db = new PGlite()
  t.after(()=>db.close())
  await db.exec(await readFile(new URL('./schema.sql',import.meta.url),'utf8'))
  const query = (sql:string,p?:unknown[])=>db.query(sql,p)
  const alert = {fingerprint:'secret',startsAt:'2026-01-01',labels:{service_name:'inventory'}}
  await query('SELECT ingest($1,$2)',['dev',JSON.stringify([{...alert,status:'firing'}])])
  await db.exec("INSERT INTO observations(event,role,value) VALUES(1,'security',1),(1,'deployment',2)")
  await investigate(query,'1')
  await investigate(query,'1')
  const {rows} = await db.query<any>('SELECT * FROM role_history')
  assert.equal(rows.length,10)
  const roles = Object.fromEntries(rows.map(r=>[r.role,r]))
  assert.deepEqual(roles.commander.detail.priorities,['security','deployment'])
  assert.equal(roles.remediation.state,'pending')
  assert.equal(roles.verification.state,'pending')
  await assert.rejects(db.exec('DELETE FROM role_history'),/append-only/)
  await query('SELECT ingest($1,$2)',['dev',JSON.stringify([{...alert,status:'resolved',endsAt:'2026-01-02'}])])
  await investigate(query,'2')
  const jobs = await db.query<any>('SELECT * FROM documentation_jobs ORDER BY revision')
  assert.equal(jobs.rows.length,2)
  assert.equal(jobs.rows[0].filename,'02 Incident 1 Revision 1.md')
  assert.match(jobs.rows[1].markdown,/Remediation blocked\nVerification pending/)
  assert.doesNotMatch(JSON.stringify(jobs.rows),/secret/)
})
