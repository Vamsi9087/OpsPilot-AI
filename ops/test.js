import assert from 'node:assert/strict'
import { operate } from './aws.js'

const id = 'i-0123456789abcdef0', account = '123456789012'
const tags = {Project:'OpsPilot', Environment:'dev', ManagedBy:'Terraform', Owner:'a/b', Name:'opspilot-dev'}
function check(action, bad = '') {
  const calls = []
  const env = {TF_VAR_account_id:account, TF_VAR_github_repository:'a/b',
    OPSPILOT_APPROVE:bad === 'approval' ? '' : action + ':' + account + ':' + id,
    OPSPILOT_DRAINED:bad === 'busy' ? '' : id}
  const node = {InstanceId:id, Placement:{AvailabilityZone:'ap-south-1a'}, RootDeviceType:'ebs',
    Tags:Object.entries(tags).map(([Key,Value]) => ({Key,Value:bad === Key ? 'wrong' : Value})),
    State:{Name:action === 'start' ? 'stopped' : 'running'}}
  function stub(args) {
    if (args[0] === 'terraform') return args[2] === 'workspace' ? 'default' : bad === 'id' ? id.replace('0','1') : id
    assert.deepEqual(args.slice(0,3), ['aws','--region','ap-south-1'])
    const ok = {Status:'ok'}
    const data = {
      'get-caller-identity':{Account:bad === 'account' ? '000000000000' : account},
      'describe-instances':{Reservations:[{OwnerId:account,Instances:[node]}]},
      'describe-instance-attribute':{DisableApiStop:{Value:bad === 'protected'}},
      'describe-instance-status':{InstanceStatuses:[{InstanceId:id,SystemStatus:ok,InstanceStatus:ok}]},
      'describe-instance-information':{InstanceInformationList:[{InstanceId:id,PingStatus:bad ? 'Offline' : 'Online'}]}
    }
    if (!data[args[7]]) calls.push(args.slice(7))
    return JSON.stringify(data[args[7]] ?? {})
  }
  const go = () => operate([action], env, stub)
  if (bad) assert.throws(go)
  else go()
  const expected = {start:['start-instances','--instance-ids',id],stop:['stop-instances','--instance-ids',id],
    dashboard:['start-session','--target',id,'--document-name','AWS-StartPortForwardingSession',
      '--parameters','portNumber=3000,localPortNumber=43178']}[action]
  const expectedCalls = !bad && expected ? [expected] : []
  if (!bad && ['start','stop'].includes(action))
    expectedCalls.push(['wait',action==='start'?'instance-status-ok':'instance-stopped','--instance-ids',id])
  assert.deepEqual(calls, expectedCalls)
}
for (const action of ['status','health','start','stop','dashboard']) check(action)
for (const action of ['start','stop','dashboard']) check(action,'approval')
for (const bad of ['account','id','Project','Owner','busy','protected']) check('stop',bad)
check('health','offline')
check('shell','invalid')
console.log('16 stub cases passed')
