import assert from 'node:assert/strict'
import {incidents,preflight,validate,target} from './experiment.mjs'

assert.equal(new Set(incidents).size,12)
for (const fault of incidents) {
  const p = {fault,instance:'arn:aws:ec2:ap-south-1:123456789012:instance/i-0123456789abcdef0',
    run:'fixture1',seconds:10,environment:'dev',isolated:true,
    namespace:'opspilot-sim-dev',service:target(fault)}
  assert(!preflight(p,p))
  assert(!preflight(p,{...p,run:'fixture2'},true))
  for (const change of [{seconds:0},{seconds:301},{seconds:1.2},{instance:'local'},
    {namespace:'default'},{environment:'prod'},{isolated:false},{fault:'other'},{selector:'*'}]) {
    const bad = {...p,...change}
    assert(!preflight(bad,bad,true))
  }
  const action = {actor:'harness',auditId:'reset',success:true,at:3000}
  const probes = [4000,5000,6000].map(at=>({at,healthy:true,faultPresent:false}))
  const check = change=>validate(p,p,{scope:p,start:1000,detected:2000,action,
    baseline:{at:500,healthy:true},incidentId:'fixture',alertId:'alert',
    probes,cleanup:{confirmed:true,at:7000},...change},true)
  assert.deepEqual(check({}),{status:'verified',actor:'harness',detectionMs:1000,recoveryMs:5000})
  assert.equal(check({cleanup:{confirmed:true,at:11001}}).status,'timeout')
  for (const change of [{baseline:null},{alertId:''},{incidentId:null},{action:{...action,actor:'agent'}},
    {scope:null},{detected:null},{detected:4000},{action:null},
    {action:{...action,success:false}},{cleanup:null},{probes:[]},{probes:Array(3)}])
    assert.equal(check(change).status,'unverified')
}
console.log('12 offline scenarios passed')
