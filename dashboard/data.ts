import {Pool} from 'pg'

type Incident = {id:string, environment:string, started:string, resolved:string|null, service:string|null}
type EventRow = {id:string,status:string,occurred:string,recorded:string|null,failures:number|null,
  severity:string|null,evidence:unknown}
type Plan = {event:string,digest:string,target:string,action:string|null,outcome:string,revision:string|null,approval:string|null}
let pool:Pool|undefined

export async function snapshot(selected?:string){
  const connectionString=process.env.DASHBOARD_DATABASE_URL
  if(!connectionString) return null
  pool ??= new Pool({connectionString,max:3,connectionTimeoutMillis:2500,statement_timeout:3000})
  const db=await pool.connect()
  try {
    await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY')
    const {rows:queue}=await db.query<Incident>(`
      SELECT i.id::text, i.environment,i.started::text,i.resolved::text,
        (SELECT service_name FROM public.events WHERE incident=i.id
         ORDER BY occurred,id LIMIT 1) service
      FROM public.incidents i ORDER BY i.started DESC,i.id DESC LIMIT 50`)
    const id=selected ?? queue[0]?.id
    const incident=queue.find(i=>i.id===id) ?? null
    const {rows:events}=await db.query<EventRow>(`
      SELECT e.id::text,e.status,e.occurred::text,a.recorded_at::text recorded,
        o.failures,a.report->>'severity' severity,a.report->'evidence' evidence
      FROM public.events e LEFT JOIN public.investigation_audit a ON a.event=e.id
      LEFT JOIN public.outbox o ON o.event=e.id
      WHERE e.incident=$1 ORDER BY e.occurred,e.id`,[incident?.id])
    const {rows:history}=await db.query<{event:string,role:string,state:string,at:string}>(`
      SELECT r.event::text,r.role,r.state,r.recorded_at::text AS at FROM public.role_history r
      JOIN public.events e ON r.event=e.id WHERE e.incident=$1
      ORDER BY r.recorded_at DESC,r.role LIMIT 100`,[incident?.id])
    await db.query('SAVEPOINT metering')
    let usage:{event:string,status:string|null,signal:string|null,input:string|null,output:string|null}[]|null=null
    try {
      usage=(await db.query(`
        SELECT r.event::text,r.result->>'status' status,r.result#>>'{hypothesis,metric}' signal,
          r.result#>>'{usage,prompt_tokens}' AS input,
          r.result#>>'{usage,completion_tokens}' AS output
        FROM public.inference_results r JOIN public.events e ON e.id=r.event
        WHERE e.incident=$1 ORDER BY e.id`,[incident?.id])).rows
    } catch(error){
      if(!['42P01','42501'].includes((error as {code:string}).code)) throw error
      await db.query('ROLLBACK TO metering')
    }
    let plans:Plan[]|null=null
    try {
      plans=(await db.query<Plan>(`
        SELECT r.event::text,r.digest,r.target,r.outcome,r.plan->>'action' action,
          r.plan#>>'{prior,rv}' revision,r.plan#>>'{approval,method}' approval
        FROM public.recovery_attempts r JOIN public.events e ON e.id=r.event
        WHERE e.incident=$1 ORDER BY r.digest LIMIT 50`,[incident?.id])).rows
    } catch(error){
      if(!['42P01','42501'].includes((error as {code:string}).code)) throw error
    }
    return {queue,incident,events,plans,usage,history}
  } finally {
    try {await db.query('ROLLBACK')} finally {db.release(true)}
  }
}
