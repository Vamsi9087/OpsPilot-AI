import {useEffect,useState} from 'react'
import {useRouter} from 'next/router'
import Link from 'next/link'
const views=['Overview','Topology','AWS resources','Kubernetes','Live incidents','Investigation','Agents','RCA','Remediation','Approvals','Monitoring','Deployments','Security','AWS costs','AI usage','Knowledge base','Docs','Settings']
const restricted=['Approvals','Remediation','Security','Docs']
import type {GetServerSidePropsContext, InferGetServerSidePropsType} from 'next'
import Head from 'next/head'
import {createHash,timingSafeEqual} from 'node:crypto'
import {snapshot} from '../data'

const hash=(s:string)=>createHash('sha256').update(s).digest()
const missing='Unavailable'
const roles=[
  ['observability','Health · failed requests (%)'],['kubernetes','Unready pods'],
  ['aws','Unhealthy instances'],['deployment','Deployment · failed rollouts'],
  ['security','Policy violations'],['finops','Cost · USD per hour']
]
function stamp(s:unknown){
  return typeof s==='string' && Number.isFinite(Date.parse(s))
    ? new Date(s).toISOString().slice(0,19).replace('T',' ')+' UTC' : missing
}

export async function getServerSideProps({req,res,query}:GetServerSidePropsContext){
  res.setHeader('Cache-Control','private, no-store')
  res.setHeader('X-Frame-Options','DENY')
  const password=process.env.DASHBOARD_PASSWORD
  if(!password || password.length<16){
    res.statusCode=503
    return {props:{message:'Access is not configured.',data:null}}
  }
  const expected='Basic '+Buffer.from('operator:'+password).toString('base64')
  const viewer=process.env.DASHBOARD_VIEWER_PASSWORD
  const operator=timingSafeEqual(hash(req.headers.authorization??''),hash(expected))
  if(!operator && (!viewer || viewer.length<16 || !timingSafeEqual(hash(req.headers.authorization??''),hash('Basic '+Buffer.from('viewer:'+viewer).toString('base64'))))){
    res.statusCode=401
    res.setHeader('WWW-Authenticate','Basic realm="OpsPilot"')
    return {props:{message:'Sign in to view incidents.',data:null}}
  }
  const result=await snapshot(typeof query.id==='string'?query.id:undefined).catch(()=>null)
  if(!result){
    res.statusCode=503
    return {props:{message:'Incident data unavailable. Check database access.',data:null}}
  }
  const events=result.events.map(({evidence,...event})=>{
    const samples=roles.map(([role,label])=>{
      const item=Array.isArray(evidence)?evidence.find(x=>x?.role===role):null
      const value=item?.state==='ok' && Number.isFinite(item.value)?String(item.value):
        ['invalid','missing'].includes(item?.state)?String(item.state):missing
      return {role,label,value,at:stamp(item?.sampledAt),
        id:typeof item?.id==='string'?item.id:null}
    })
    return {...event,samples}
  })
  if(!operator && restricted.includes(String(query.view))){
    res.statusCode=403
    return {props:{message:'Operator access required.',data:null}}
  }
  return {props:{message:'',data:{...result,operator,plans:operator?result.plans:null,events:operator?events:events.map(e=>({...e,samples:e.samples.filter(s=>s.role!=='security')}))}}}
}

export default function Home({data,message}:InferGetServerSidePropsType<typeof getServerSideProps>){
  const item=data?.incident
  const firing=data?.events.find(e=>e.status==='firing')

  const router=useRouter()
  const view=views.find(v=>v===router.query.view)??views[0]
  const [search,setSearch]=useState('')
  const [dark,setDark]=useState(false)
  useEffect(()=>{setDark(localStorage.getItem('appearance')==='dark')},[])
  useEffect(()=>{document.documentElement.classList.toggle('dark',dark)},[dark])
  const [status,setStatus]=useState('')
  const [busy,setBusy]=useState(false)
  const [failed,setFailed]=useState(false)
  useEffect(()=>{
    let pending=false
    const start=()=>{pending=true;setBusy(true)}
    const finish=()=>{pending=false;setBusy(false);setFailed(false)}
    const error=(e:{cancelled?:boolean})=>{finish();setFailed(!e.cancelled)}
    const events=router.events
    events.on('routeChangeStart',start)
    events.on('routeChangeComplete',finish)
    events.on('routeChangeError',error)
    const timer=setInterval(()=>{
      if(!pending && !document.hidden)
        void router.replace(router.asPath,undefined,{scroll:false}).catch(error)
    },5000)
    return ()=>{
      clearInterval(timer)
      events.off('routeChangeStart',start)
      events.off('routeChangeComplete',finish)
      events.off('routeChangeError',error)
    }
  },[router])
  const rows=data?.queue.filter(i=>
    (!status || status===(i.resolved?'Resolved':'Firing')) &&
    [i.service,i.environment,i.id].join(' ').toLowerCase().includes(search.trim().toLowerCase()))??[]
  const samples=firing?.samples??[]
  const queue=['Overview','Topology','Live incidents','Knowledge base'].includes(view)
  const globalView=['Docs','Settings','Topology'].includes(view)
  return <>
    <Head><title>OpsPilot · {view}</title></Head>
    <header><b>◈ OpsPilot</b> Operations <span>{data?.operator?'Operator':'Viewer'} · Read only</span>
      <button aria-pressed={dark} onClick={()=>{localStorage.setItem('appearance',dark?'light':'dark');setDark(!dark)}}>{dark?'Light':'Dark'} theme</button></header>
    <main>
      {message && <article role="alert">{message}</article>}
      {failed && <article role="alert">Refresh failed. Displayed data may be stale.</article>}
      {data && <>
        <nav className="tabs" aria-label="Workspace">
          {views.filter(v=>data.operator||!restricted.includes(v)).map(v=><Link key={v} prefetch={false} href={{pathname:'/',query:{...router.query,view:v}}}
            aria-current={view===v?'page':undefined}>{v}</Link>)}
        </nav>
        <h1>{view}</h1>
        {view==='Overview' && <article><h2>Incident status · latest {rows.length}</h2>
          {['Firing','Resolved'].map((label,i)=>{
            const count=rows.filter(r=>Boolean(r.resolved)===Boolean(i)).length
            return <label key={label}>{label} · {count}<progress value={count} max={rows.length||1}/></label>
          })}</article>}
        <p role="status">{busy?'Loading…':'Refresh every 5 seconds while visible'} · UTC</p>
        {queue && <div className="filters">
          <input type="search" aria-label="Search incidents" placeholder="Service, environment or ID" value={search} onChange={e=>setSearch(e.target.value)}/>
          <select aria-label="Incident status" value={status} onChange={e=>setStatus(e.target.value)}>
            <option value="">All statuses</option><option>Firing</option><option>Resolved</option>
          </select>
          {rows.length} of {data.queue.length} recent · {rows.filter(i=>!i.resolved).length} firing
        </div>}
        {view==='Docs' && <article><h2>Investigate an alert</h2>
          <p><a href="https://drive.google.com/drive/folders/1o-mIlI1x8ju0Xuv9Z6L1OsOJEw4ujRGq" target="_blank" rel="noopener noreferrer">Open private OpsPilot reports ↗</a></p>
          Select an incident in Live incidents. Match RCA evidence IDs to agent samples.
          Missing values are unknown. Alert resolution alone cannot verify recovery.
          <p>Filters narrow the latest 50 incidents and keep the selected detail open.
          Recovery history shows up to 50 attempts per incident.</p></article>}
        {view==='Settings' && <article><h2>Connection</h2>PostgreSQL · Read only
          <p>Operator access · HTTP Basic · Server-managed credentials</p>
          Inference results access · {data.usage===null?missing:'Available'}<br/>
          Recovery history access · {data.plans===null?missing:'Available'}</article>}
        <div className={queue && !globalView?'desk':''}>
          {queue && <nav aria-label="Recent incidents">
            <h2>{view==='Topology'?'Observed environments → services':'Latest incidents'}</h2>
            {view==='Topology' && <p>Lab configuration · checkout → inventory<br/>Collector → Prometheus → Alertmanager → engine<br/>Engine → PostgreSQL → BullMQ</p>}
            {!rows.length && <p>{data.queue.length?'No matches.':'No incidents recorded.'}</p>}
            {rows.map(i=><Link key={i.id} prefetch={false} href={{pathname:'/',query:{id:i.id,view:view==='Topology'?'Live incidents':view}}}
              aria-current={item?.id===i.id?'page':undefined}>
              <strong>{i.environment} → {i.service??'Unknown service'}</strong>
              <small>#{i.id} · {stamp(i.started)}</small>
              <em className={i.resolved?'closed':''}>{i.resolved?'Resolved':'Firing'}</em>
            </Link>)}
          </nav>}
          {!globalView && <div>
            {!item && <article>No incident selected. <Link href="/?view=Live+incidents">Open live incidents</Link></article>}
            {item && <>
              <p>#{item.id} · {item.service??'Unknown service'} · {item.environment}
                {item.environment.toLowerCase()==='demo' && <em>Demo data</em>}</p>
              {['Overview','Live incidents','Investigation','Knowledge base'].includes(view) &&
            <article>
              <small>{item.environment} / INCIDENT #{item.id}</small>
              <h2>{item.service??'Unknown service'} · {firing?.severity??'Severity unknown'}</h2>
              <p>Started {stamp(item.started)} · {item.resolved?'Resolved '+stamp(item.resolved):'Still firing'}</p>
              <h3>Timeline</h3>
              {!data.events.length && 'No events recorded.'}
              {data.events.map(e=><section key={e.id}>
                <b>Event #{e.id} · {e.status}</b><small>{stamp(e.occurred)}</small>
                {e.recorded?'Audit recorded '+stamp(e.recorded):'Audit unavailable · Delivery failures '+(e.failures??'unknown')}
              </section>)}
            </article>
              }
              {['Agents','Knowledge base'].includes(view) && <article><h2>Recorded handoffs</h2>
                {!data.history.length && 'No role history yet.'}
                {data.history.map(r=><section key={r.event+r.role}><b>{r.role}</b> · {r.state}<small>Event #{r.event} · {stamp(r.at)}</small></section>)}
              </article>}
              {['AWS resources','Kubernetes','Security'].includes(view) && <article><h2>Incident evidence</h2>
                {!samples.length && 'No samples available.'}
                {samples.filter(s=>s.role===({'AWS resources':'aws',Kubernetes:'kubernetes',Security:'security'} as Record<string,string>)[view]).map(s=>
                  <section key={s.role}><b>{s.label}</b> · {s.value}<small>{s.at}</small></section>)}
                <p>Evidence at investigation time. Live inventory is unavailable.</p></article>}
              {view==='Remediation' && <article><h2>Inventory latency reset</h2>
                Development only. Verify inventory latency and deployment revision before requesting a signed dry run. No automatic action.
              </article>}
              {['Agents','Monitoring','Deployments','AWS costs','Overview','Investigation'].includes(view) &&
                <article><h2>Firing event samples</h2>
                  {view==='Agents' && <p>Recorded role evidence. Agent heartbeats unavailable.</p>}
                  {view==='Monitoring' && <p>Historical observations. Continuous metrics unavailable.</p>}
                  {view==='AWS costs' && <p>FinOps estimate. AWS billing totals and attribution unavailable.</p>}
                  {view==='Deployments' && <p>Rollout failures and recovery targets. Release history unavailable.</p>}
                  {!samples.length && 'No firing event recorded.'}
                  <div className="metrics">{samples.filter(s=>view==='Deployments'?s.role==='deployment':
                    view==='AWS costs'?s.role==='finops':true).map(s=><section key={s.role}>
                    <b>{s.role}</b><small>{s.label}</small><strong>{s.value}</strong>
                    <small>{s.id??'No evidence ID'}<br/>{s.at}</small>
                  </section>)}</div>
                </article>}
              {view==='RCA' && <article><h2>Potential contributors · uncertain</h2>
                {samples.filter(s=>s.role!=='finops' && Number(s.value)>0).map(s=>
                  <section key={s.role}>{s.label} · {s.value}<small>{s.id}</small></section>)}
                {!samples.some(s=>s.role!=='finops' && Number(s.value)>0) && 'No positive diagnostic signals recorded.'}
                <h3>AI hypothesis</h3>
                {data.usage?.length?data.usage.map(u=><section key={u.event}>Event #{u.event} · {u.status??missing} · {u.signal??missing}</section>):missing}
              </article>}
              {['Approvals','Deployments','Remediation'].includes(view) && <article>
                {view==='Approvals' && <p>Signed receipts only. Signatures are checked by the recovery worker. This console cannot authorize changes.</p>}
                <h2>Recovery attempts</h2>
              {data.plans===null?missing:!data.plans.length?'No attempts recorded.':
                data.plans.map(p=><details key={p.digest}>
                  <summary>{p.action??'Unknown action'} · {p.outcome}</summary>
                  Event #{p.event} · Revision {p.revision??missing}
                  <p>{p.approval==='Ed25519'?'Ed25519 receipt recorded':'Approval status unavailable'}</p>
                  <small>{p.target}</small><code>{p.digest}</code>
                </details>)}
              </article>}
              {view==='AI usage' && <article><h2>Inference usage</h2>
              {data.usage===null?missing:!data.usage.length?'No inference results recorded.':
                data.usage.map(u=><section key={u.event}>Event #{u.event} · Prompt tokens {u.input??missing} · Completion tokens {u.output??missing}</section>)}
              </article>}
            </>}
          </div>}
        </div>
      </>}
    </main>
  </>
}
