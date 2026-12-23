import {provider} from '../inference/rca.ts'
import {runOne} from './jobs.ts'
import pg from 'pg'
import { delivery } from './delivery.ts'
import { setTimeout as sleep } from 'node:timers/promises'
import { intake, type Query } from './intake.ts'

const e = process.env
if (!e.DATABASE_URL || !e.REDIS_URL) throw Error('Missing database or queue URL')
const db = new pg.Pool({connectionString:e.DATABASE_URL, connectionTimeoutMillis:3000,
  statement_timeout:5000,query_timeout:6000})
db.on('error',()=>console.error('Database connection error'))
const query:Query = (sql,p)=>db.query(sql,p)
const server = intake(query,e.ALERT_ENV!,e.ALERT_TOKEN!)
const {relay} = delivery(query,e.REDIS_URL)
server.listen(Number(e.PORT ?? 8080),'127.0.0.1')

async function inferenceLoop() {
  while (true) {
    try { if (await runOne(query)) continue }
    catch { console.error("Inference database error") }
    await sleep(2000)
  }
}
if (provider()) void inferenceLoop()

while (true) {
  try { await relay() }
  catch { console.error('Relay database error'); await sleep(2000) }
}
