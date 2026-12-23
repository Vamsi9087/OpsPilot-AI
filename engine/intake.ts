import { timingSafeEqual } from 'node:crypto'
import { createServer } from 'node:http'
import { z } from 'zod'

const time = z.iso.datetime({offset:true}).transform(t =>
  t.replace(/(\.\d{6})\d+/, '$1'))
const group = z.object({
  truncatedAlerts: z.literal(0).optional(),
  alerts: z.array(z.object({
    fingerprint: z.string().regex(/^[a-fA-F0-9]{1,64}$/).toLowerCase(),
    labels: z.object({service_name:z.string().optional()}).optional(),
    startsAt: time,
    status: z.enum(['firing','resolved']),
    endsAt: time.optional()
  }).refine(a => a.status === 'firing' ||
    (a.endsAt && Date.parse(a.endsAt) >= Date.parse(a.startsAt)))).min(1).max(500)
})

export type Query = (sql:string, params?:unknown[]) => Promise<{rows:any[]}>
export function intake(query:Query, env:string, token:string) {
  if (!env?.trim() || !token || /\s/.test(token)) throw Error('Invalid route configuration')
  const key = Buffer.from('Bearer ' + token)
  return createServer({requestTimeout:10000}, async (req,res) => {
    const end = (code:number) => { res.writeHead(code).end() }
    if (req.method !== 'POST' || req.url !== '/alerts') return end(404)
    const auth = Buffer.from(req.headers.authorization ?? '')
    if (auth.length !== key.length || !timingSafeEqual(auth,key)) return end(401)
    const chunks:Buffer[] = []
    let size = 0
    try {
      for await (const chunk of req.iterator({destroyOnReturn:false})) {
        if ((size += chunk.length) > 1048576) return end(413)
        chunks.push(chunk)
      }
      const parsed = group.safeParse(JSON.parse(Buffer.concat(chunks).toString()))
      if (!parsed.success) return end(400)
      try {
        await query('SELECT ingest($1,$2)',[env,JSON.stringify(parsed.data.alerts)])
        end(204)
      } catch { end(503) }
    } catch { end(400) }
  })
}
