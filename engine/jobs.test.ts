import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {investigate} from './investigation.ts'
import {runOne} from './jobs.ts'
import type {Query} from './intake.ts'

test('one attempt per completed firing event, including lost writes',async t=>{
  const db=new PGlite()
  t.after(()=>db.close())
  const q:Query=(sql,args)=>db.query(sql,args)
  await db.exec(await readFile(new URL('./schema.sql',import.meta.url),'utf8'))
  delete process.env.PROMETHEUS_URL
  delete process.env.RCA_OPENAI
  process.env.OPENAI_API_KEY='fixture'
  let calls=0
  t.mock.method(globalThis,'fetch',async()=>{
    if (++calls===2) throw Error('timeout')
    return Response.json({usage:{prompt_tokens:20,completion_tokens:4},
      choices:[{finish_reason:'stop',message:{role:'assistant',content:'{"evidence":"2-aws"}'}}]})
  })
  for (const id of ['1','2','3','4']) {
    await q('SELECT ingest($1,$2)',['dev',JSON.stringify([
      {fingerprint:id,startsAt:'2026-01-01',status:'firing'}])])
    await q("INSERT INTO observations(event,role,value) VALUES($1,'aws',1)",[id])
    await investigate(q,id)
    process.env.RCA_OPENAI='1'
    await investigate(q,id)
  }
  assert.equal((await q('SELECT * FROM inference_jobs')).rows.length,3)
  await Promise.all([runOne(q),runOne(q)])
  await assert.rejects(runOne((sql,args)=>sql.includes('WITH finished')
    ? Promise.reject(Error('lost write')) : q(sql,args)))
  assert.equal(await runOne(q),false)
  await q("UPDATE inference_jobs SET claimed_at=now()-interval '2 minutes'")
  assert.equal(await runOne(q),false)
  assert.equal(calls,3)
  const {rows}=await q('SELECT result FROM inference_results ORDER BY event')
  assert.deepEqual(rows.map(r=>r.result.status),['ok','unavailable','unknown'])
  assert.deepEqual(rows[0].result.usage,{prompt_tokens:20,completion_tokens:4})
  await assert.rejects(q('DELETE FROM inference_results'),/append-only/)
})
