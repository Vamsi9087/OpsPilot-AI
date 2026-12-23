import {test} from 'node:test'
import assert from 'node:assert/strict'
import {generateKeyPairSync,sign} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {PGlite} from '../engine/node_modules/@electric-sql/pglite/dist/index.js'
import {preview} from './reset.mts'

test('inventory reset',async t=>{
  const db = new PGlite()
  t.after(()=>db.close())
  for (const file of ['../engine/schema.sql','schema.sql'])
    await db.exec(readFileSync(new URL(file,import.meta.url),'utf8'))
  await db.exec(`INSERT INTO incidents(environment,fingerprint,started)
    VALUES('dev','slow',now()),('prod','slow',now());
    INSERT INTO events(incident,status,occurred,service_name) SELECT id,'firing',now(),'inventory' FROM incidents;
    INSERT INTO incidents(environment,fingerprint,started) VALUES('dev','other',now());
    INSERT INTO events(incident,status,occurred,service_name) VALUES(3,'firing',now(),'checkout')`)
  const {publicKey,privateKey} = generateKeyPairSync('ed25519')
  const metadata = {name:'inventory',namespace:'opspilot-dev',uid:'u',resourceVersion:'1',generation:1}
  const env = [{name:'LATENCY_MS',value:'900'}]
  const containers = [{name:'inventory',image:'opspilot/inventory:dev',env}]
  const d = {metadata,kind:'Deployment',apiVersion:'apps/v1',spec:{template:{spec:{containers}}}}
  let stale = false, drift = false, writes = 0
  const client = {
    cluster:'opspilot-dev',get:async()=>d,
    async patch(path:string,body:string,q:string) {
      assert.ok(path.endsWith('/namespaces/opspilot-dev/deployments/inventory'))
      const out = q ? structuredClone(d) : d
      if (q) assert.equal(q,'?dryRun=All')
      else writes++
      for (const op of JSON.parse(body)) {
        if (op.op==='test') assert.equal(op.path.split('/').slice(1)
          .reduce((a:any,k:string)=>a[k],out),op.value)
        else out.spec.template.spec.containers[0].env[0].value=op.value
      }
      out.metadata.resourceVersion=String(++out.metadata.generation)
      return out
    },
    checkoutStatus:async()=>({at:Date.now(),value:200}),
    inventoryP95Ms:async()=>{
      if (drift) metadata.generation++
      return {at:stale?0:Date.now(),value:100}
    }
  }
  const prepare = async(event='1')=>{
    const p = await preview(event,client,(s,a)=>db.query(s,a),publicKey)
    return ()=>p.execute(sign(null,Buffer.from(p.digest,'hex'),privateKey))
  }
  await assert.rejects(prepare('2'))
  await assert.rejects(prepare('3'))
  const p = await preview('1',client,(s,a)=>db.query(s,a),publicKey)
  await assert.rejects(p.execute(new Uint8Array(64)))
  const run = await prepare()
  assert.equal(writes,0)
  stale=true
  assert.equal(await run(),'reverted')
  const receipt=await db.query<{method:string}>("SELECT plan#>>'{approval,method}' method FROM recovery_attempts")
  assert.equal(receipt.rows[0].method,'Ed25519')
  assert.equal(env[0].value,'900')
  await assert.rejects(run())
  stale=false
  assert.equal(await (await prepare())(),'verified')
  assert.equal(env[0].value,'0')
  env[0].value='500'
  metadata.generation++
  stale=drift=true
  assert.equal(await (await prepare())(),'escalated')
  env[0].value='600'
  await assert.rejects((await prepare())())
  assert.equal(writes,4)
})
