const { NodeSDK } = require('@opentelemetry/sdk-node')
const { HttpInstrumentation } = require('@opentelemetry/instrumentation-http')
const { trace } = require('@opentelemetry/api')
const serviceName = process.env.OTEL_SERVICE_NAME
if (!['checkout', 'inventory'].includes(serviceName)) throw Error('Invalid service')
const sdk = new NodeSDK({
  serviceName,
  instrumentations: [new HttpInstrumentation({
    ignoreIncomingRequestHook: req => req.url === '/healthz'
  })]
})
sdk.start()
const http = require('node:http')
const { setTimeout: sleep } = require('node:timers/promises')

function inventory() {
  return new Promise((resolve, reject) => {
    http.get(process.env.INVENTORY_URL, { signal: AbortSignal.timeout(3000) }, res => {
      res.on('error', reject)
      res.on('end', () => res.statusCode === 200 ? resolve() : reject(Error('inventory')))
      res.resume()
    }).on('error', reject)
  })
}

const server = http.createServer(async (req, res) => {
  if (req.method !== 'GET') return res.writeHead(405).end()
  if (req.url === '/healthz') return res.end('ok')
  if (req.url !== '/' + serviceName) return res.writeHead(404).end()
  const start = performance.now()
  const span = trace.getActiveSpan()
  const traceId = span?.spanContext().traceId
  let delay = 0
  try {
    if (serviceName === 'checkout') await inventory()
    else {
      delay = Math.min(2000, Math.max(0, parseInt(process.env.LATENCY_MS, 10) || 0))
      span?.setAttribute('lab.delay_ms', delay)
      if (delay) await sleep(delay)
    }
  } catch {
    res.statusCode = 502
  }
  const event = { serviceName, traceId, delay, status: res.statusCode,
    elapsedMs: Math.round(performance.now() - start) }
  console.log(JSON.stringify(event))
  res.setHeader('Content-Type', 'application/json')
  res.end(JSON.stringify(event))
})
server.listen(Number(process.env.PORT || 8080), process.env.HOST || '0.0.0.0')
process.on('SIGTERM', () => server.close(() => sdk.shutdown()))
