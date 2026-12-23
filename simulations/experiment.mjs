import {isDeepStrictEqual as equal} from 'node:util'

export const incidents = Object.freeze([
  'Kubernetes pod failure','application response latency','bounded CPU pressure',
  'bounded memory pressure','PostgreSQL connectivity failure','Redis connectivity failure',
  'failed application deployment','HTTP 500 increase','invalid application configuration',
  'service unavailability','background queue failure','unhealthy application release'
])
export function target(fault) {
  if (fault==='background queue failure') return 'queue-worker'
  if (['PostgreSQL connectivity failure','Redis connectivity failure'].includes(fault)) return 'data-probe'
  return 'inventory'
}

// Trusted approval supplied separately from the proposed JSON plan.
export function preflight(plan, approval, enabled=false) {
  if (enabled !== true || !plan || !equal(plan, approval)) return false
  const {instance,run,fault,seconds} = plan
  return typeof instance === 'string' &&
    /^arn:aws:ec2:ap-south-1:\d{12}:instance\/i-[a-f0-9]{17}$/.test(instance) &&
    typeof run === 'string' && /^[a-z0-9]{8,32}$/.test(run) &&
    incidents.includes(fault) && Number.isInteger(seconds) && seconds>0 && seconds<=300 &&
    equal(plan,{instance,run,fault,seconds,environment:'dev',isolated:true,
      namespace:'opspilot-sim-dev',service:target(fault)})
}

// UTC epoch milliseconds. Missing observations never count as recovery.
export function validate(plan, approval, evidence, enabled=false) {
  if (!preflight(plan,approval,enabled)) return {status:'blocked'}
  const unknown = {status:'unverified',actor:null,detectionMs:null,recoveryMs:null}
  const {scope,start,detected,action,probes,cleanup,baseline,incidentId,alertId} = evidence ?? {}
  if (baseline?.healthy!==true || !Number.isSafeInteger(baseline.at) ||
      baseline.at<=0 || !Number.isSafeInteger(start) || baseline.at>=start ||
      start-baseline.at>60000 || ![incidentId,alertId].every(v=>typeof v==='string' && v.trim())) return unknown
  if (!equal(plan,scope) || !Array.isArray(probes) || probes.length!==3 ||
      !['agent','operator','harness','platform','ai-recommended-human'].includes(action?.actor) ||
      (['agent','ai-recommended-human'].includes(action.actor) &&
        ![action.approvalId,action.inferenceId].every(v=>typeof v==='string' && v.trim())) ||
      action.success!==true || typeof action.auditId!=='string' || !action.auditId.trim() ||
      cleanup?.confirmed!==true) return unknown
  const times = [start,detected,action.at,...Array.from(probes,p=>p?.at),cleanup.at]
  if (times.some((t,i)=>!Number.isSafeInteger(t) || t<=0 || (i && t<=times[i-1])) ||
      probes.some((p,i)=>p.healthy!==true || p.faultPresent!==false ||
        (i>0 && p.at-probes[i-1].at<1000))) return unknown
  if (cleanup.at-start>plan.seconds*1000) return {...unknown,status:'timeout'}
  return {status:'verified',actor:action.actor,detectionMs:detected-start,
    recoveryMs:probes[2].at-start}
}
