import {test} from 'node:test'
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {readFile, mkdtemp, rmdir} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createServer} from 'node:net'
import {createInterface} from 'node:readline'
import {PGlite} from '@electric-sql/pglite'
import {delivery} from './delivery.ts'

test('relay delivers a firing alert to the worker and commits one audit',async t=>{
  const host = '127.0.0.1'
  const probe = createServer().listen(0,host)
  await once(probe,'listening')
  const address = probe.address()
  assert(address && typeof address==='object')
  const {port} = address
  const dir = await mkdtemp(join(process.env.KIROCREW_SCRATCH || tmpdir(),'relay-'))
  await new Promise<void>(resolve=>probe.close(()=>resolve()))
  const redis = spawn(process.env.REDIS_SERVER || 'redis-server',[
    '--bind',host,'--port',String(port),'--save','','--appendonly','no'
  ],{cwd:dir})
  const db = new PGlite()
  let services:ReturnType<typeof delivery> | undefined
  t.after(async()=>{
    try {
      await services?.worker.close(true)
      await services?.queue.close()
    } finally {
      if (redis.kill()) await once(redis,'exit')
      await db.close()
      await rmdir(dir)
    }
  })
  await new Promise<void>((resolve,reject)=>{
    const timer = setTimeout(()=>reject(Error('Redis startup timeout')),5000)
    redis.once('error',reject)
    redis.once('exit',code=>{clearTimeout(timer); reject(Error('Redis exited '+code))})
    createInterface({input:redis.stdout}).on('line',line=>{
      if (line.includes('Ready to accept connections')) {clearTimeout(timer); resolve()}
    })
  })
  await db.exec(await readFile(new URL('./schema.sql',import.meta.url),'utf8'))
  await db.query('SELECT ingest($1,$2)',['dev',JSON.stringify([
    {fingerprint:'abc',startsAt:'2026-01-01',status:'firing'}
  ])])
  await db.exec("INSERT INTO observations(event,role,value) VALUES(1,'observability',20)")
  services = delivery((sql,p)=>db.query(sql,p),'redis://'+host+':'+port)
  const {queue,worker,relay} = services
  await Promise.all([queue.waitUntilReady(),worker.waitUntilReady()])
  const completed = once(worker,'completed',{signal:AbortSignal.timeout(10000)})
  await relay()
  const [job] = await completed
  assert.equal(job.id,'event-1')
  assert.equal(job.attemptsMade,1)
  const {rows} = await db.query(`
    SELECT done IS NOT NULL AS done, failures, report->>'severity' AS severity
    FROM outbox JOIN investigation_audit USING(event)`)
  assert.deepEqual(rows,[{done:true,failures:0,severity:'SEV1'}])
})
