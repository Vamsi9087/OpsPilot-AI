import { investigate } from './investigation.ts'
import { Queue, Worker } from 'bullmq'
import { setTimeout as sleep } from 'node:timers/promises'
import type {Query} from './intake.ts'

export function delivery(query:Query,url:string) {
  const queue = new Queue('investigation',{connection:{url:url,
    enableOfflineQueue:false,maxRetriesPerRequest:1,commandTimeout:5000}})
  queue.on('error',()=>console.error('Queue connection error'))
  const worker = new Worker('investigation',job=>investigate(query,job.data.event),{
    connection:{url:url,maxRetriesPerRequest:null},concurrency:1})
  worker.on('error',()=>console.error('Worker connection error'))
  worker.on('failed',()=>console.error('Investigation failed'))
  return {queue,worker,relay:()=>relay(query,queue)}
}

// Consumers mark done in SQL with their durable result. Recheck until then.
async function relay(query:Query,queue:Queue) {
  const {rows:[row]} = await query(`
    UPDATE outbox SET due=now()+interval '30 seconds', lease=lease+1
    WHERE event=(SELECT event FROM outbox
      WHERE done IS NULL AND failures<3 AND due<=now()
      ORDER BY due,event LIMIT 1 FOR UPDATE SKIP LOCKED)
    RETURNING event::text AS event,lease,failures`)
  if (!row) return sleep(500)
  let failed = false
  try {
    await queue.add('read',{event:row.event},{jobId:'event-'+row.event,
      removeOnComplete:true,removeOnFail:true,attempts:3,backoff:{type:'exponential',delay:1000,jitter:0.5}})
  } catch {
    failed = true
    console.error('Delivery failed',row.event)
  }
  const delay = failed ? (1+Math.random()) * 2**row.failures : 60
  await query(`UPDATE outbox SET failures=$3,due=now()+$4*interval '1 second'
    WHERE event=$1 AND lease=$2 AND done IS NULL`,
    [row.event,row.lease,failed ? row.failures+1 : 0,delay])
}
