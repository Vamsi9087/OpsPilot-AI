import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

function requireSafe(ok, reason) {
  if (!ok) throw Error(reason)
}

export function operate([action, ...extra], env, run) {
  requireSafe(!extra.length && ['status','start','stop','health','dashboard'].includes(action), 'Invalid arguments')
  const account = env.TF_VAR_account_id
  const owner = env.TF_VAR_github_repository
  requireSafe(/^\d{12}$/.test(account ?? '') && owner?.trim(), 'Set TF_VAR_account_id and TF_VAR_github_repository')
  const aws = (...args) => ['aws','--region','ap-south-1','--no-cli-pager','--output','json',...args]
  const read = (...args) => JSON.parse(run(aws(...args)))
  requireSafe(read('sts','get-caller-identity').Account === account, 'Wrong AWS account')
  const tf = (...args) => run(['terraform','-chdir=infra',...args]).trim()
  requireSafe(tf('workspace','show') === 'default', 'Wrong workspace')
  const id = tf('output','-raw','instance_id')
  requireSafe(/^i-[a-f0-9]{17}$/.test(id), 'Invalid Terraform node')
  const ec2 = (op, ...args) => read('ec2',op,'--instance-ids',id,...args)
  const reservations = ec2('describe-instances').Reservations
  const [{OwnerId, Instances}] = reservations
  const [node] = Instances
  requireSafe(reservations.length === 1 && OwnerId === account && Instances.length === 1 &&
    node.InstanceId === id && node.Placement.AvailabilityZone.match(/^ap-south-1[a-z]$/), 'Wrong node')
  const tags = {Project:'OpsPilot', Environment:'dev', ManagedBy:'Terraform', Owner:owner, Name:'opspilot-dev'}
  for (const [key,value] of Object.entries(tags)) {
    requireSafe(node.Tags.some(t => t.Key === key && t.Value === value), 'Wrong tag ' + key)
  }
  const state = node.State.Name
  console.log('ap-south-1', state)
  if (action === 'status') return
  requireSafe(state === (action === 'start' ? 'stopped' : 'running'), 'Unexpected state')
  if (action === 'health') {
    const checks = ec2('describe-instance-status').InstanceStatuses
    const [s] = checks
    const agents = read('ssm','describe-instance-information','--filters','Key=InstanceIds,Values=' + id).InstanceInformationList
    requireSafe(checks.length === 1 && s.InstanceId === id && s.SystemStatus.Status === 'ok' &&
      s.InstanceStatus.Status === 'ok' && agents.length === 1 && agents[0].InstanceId === id &&
      agents[0].PingStatus === 'Online', 'EC2 or SSM unhealthy')
    return console.log('EC2 checks passed and SSM online')
  }
  requireSafe(env.OPSPILOT_APPROVE === [action,account,id].join(':'), 'Approval required for action:account:instance')
  if (action === 'dashboard') {
    return run(aws('ssm','start-session','--target',id,'--document-name','AWS-StartPortForwardingSession',
      '--parameters','portNumber=3000,localPortNumber=43178'), true)
  }
  if (action === 'stop') {
    requireSafe(node.RootDeviceType === 'ebs' && !node.InstanceLifecycle &&
      !node.Tags.some(t => t.Key === 'DoNotStop') && env.OPSPILOT_DRAINED === id &&
      ec2Attribute(id).DisableApiStop.Value === false, 'Stop requires drained, unprotected on-demand EBS node')
  }
  function ec2Attribute(instance) {
    return read('ec2','describe-instance-attribute','--instance-id',instance,'--attribute','disableApiStop')
  }
  ec2(action + '-instances')
  run(aws('ec2','wait',action==='start'?'instance-status-ok':'instance-stopped','--instance-ids',id))
  console.log(action==='start'?'EC2 status passed':'EC2 stopped. Storage charges remain.')
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  operate(process.argv.slice(2), process.env, ([bin,...args], interactive) =>
    execFileSync(bin,args,{encoding:'utf8', stdio:interactive ? 'inherit' : ['ignore','pipe','inherit']}))
}
