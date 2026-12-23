# OpsPilot dev in Mumbai

## Monthly estimate in USD

23 December refresh for Mumbai. Add $0.00304 for a 0.1 GB S3 Standard state
footprint, 100 PUT and 100 GET requests per month. The resulting t3a.large
totals are $14.45104 for 160 hours and $45.40204 for 730 hours. The hourly
compute and storage assumptions below match the regional AWS price list.
Assume no paid data transfer, optional services or model calls. Additional
state versions, detailed monitoring, KMS, transfer and taxes are extra.
The node size is provisional until the full stack can be measured.

Public AWS rates checked 22 December 2026 for ap-south-1. Linux shared On-Demand, no discounts or free tier.

| Item | Rate | 160 hours | 730 hours |
|---|---:|---:|---:|
| [EC2 t3a.large](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonEC2/current/ap-south-1/index.csv) | 0.0493/h | 7.89 | 35.99 |
| [Auto-assigned public IPv4](https://aws.amazon.com/vpc/pricing/) | 0.005/h | 0.80 | 3.65 |
| [50 GB gp3](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonEC2/current/ap-south-1/index.csv) | 0.0912/GB-month | 4.56 | 4.56 |
| [5 GB private ECR](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonECR/current/ap-south-1/index.csv) | 0.10/GB-month | 0.50 | 0.50 |
| [CloudWatch Standard logs](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonCloudWatch/current/ap-south-1/index.csv) | 1 GB ingest at 0.67 plus 1 GB-month retained at 0.03 | 0.70 | 0.70 |
| Total | | **14.45** | **45.40** |

### Same disk, images, logs and public IP across sizes

| host_size | vCPU / GiB | USD/h compute | 160 h total | 730 h total |
|---|---:|---:|---:|---:|
| t3a.medium | 2 / 4 | 0.0246 | 10.50 | 27.37 |
| t3a.large (default) | 2 / 8 | 0.0493 | 14.45 | 45.40 |
| t3a.xlarge | 4 / 16 | 0.0986 | 22.34 | 81.39 |

Use medium for smoke tests, large for K3s development and xlarge for concurrent workloads after measuring memory and CPU credits. Standard credits can throttle all three. The 160 h estimate assumes 20 manual starts at noon and daily stops at 20:00 IST. Check actual stops after deployment. A missed stop or late start can run overnight. Stopping releases IPv4 but retains disk, images and logs.

Add these variable costs to the table.

- [Internet egress](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AWSDataTransfer/current/ap-south-1/index.csv) costs $0.1093/GB for the first paid 10 TB after the [shared 100 GB monthly allowance](https://aws.amazon.com/ec2/pricing/on-demand/). Ten billable GB adds $1.09. Assume same-region ECR pulls and no cross-AZ traffic.
- [S3 Standard](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonS3/current/ap-south-1/index.csv) costs $0.025/GB-month including old versions, $0.005/1,000 PUT/LIST and $0.004/10,000 GET. Budget separately for customer KMS keys if required.
- [Budget alerts](https://aws.amazon.com/aws-cost-management/aws-budgets/pricing/) are free. About 31 [Scheduler](https://aws.amazon.com/eventbridge/pricing/) calls fit within 14 million free monthly invocations if available. No NAT gateway or load balancer. Excludes tax, snapshots, enhanced scanning, external APIs, extra monitoring and storage growth.

## State and cost controls

Use Terraform >=1.10 and the default workspace. Supply an existing private, versioned Mumbai bucket with public access blocked, TLS enforced and encryption enabled. Restrict ListBucket by prefix, GetObject/PutObject to opspilot/dev/terraform.tfstate and its .tflock, and DeleteObject to the lock alone. Keep the bucket outside this stack. Verify bucket ownership and empty destination before migrating any backed-up local state with init -migrate-state. Never commit state or saved plans.

Set TF_VAR_monthly_usd and TF_VAR_budget_email. The account-wide budget emails above 80% actual or 100% forecast. Billing can lag and forecasts need history. Alerts cannot cap spending. Activate Project, Environment, Owner and ManagedBy cost allocation tags for reporting. Grant the deployer PassRole only for the required service roles.

## Scoped cleanup

Only untagged images pushed over 14 days ago in opspilot-dev qualify for expiry, including newly untagged old images. Preserve deployed and rollback digests with tags. Before teardown verify account, region, default workspace and terraform state list against the dedicated dev inventory. Back up the root disk and logs. Explicitly review and remove only approved image digests in that repository. Keep force deletion disabled. Review terraform plan -destroy -out=cleanup.tfplan for shared resources including GitHub OIDC. Only after approval apply that exact plan. Verify instance, disk, repository, log group, schedule and budget removal. Retain state history separately.

## Plan review

1. Use a dedicated dev account and isolated, access-controlled state. Use the S3 backend above. Keep plans private.
2. Set TF_VAR_account_id to the expected account ID, TF_VAR_github_repository to the exact owner/repo and TF_VAR_k3s_version to a reviewed release tag. Before applying, restrict dev-publish to main only, require independent reviewers and forbid bypass. The environment subject alone does not restrict branches. Verify the emitted subject matches Terraform. If GitHub OIDC already exists, reference it as a data source before planning to avoid conflicting ownership.
3. In this directory run terraform init -backend=false, terraform fmt -check, terraform validate and terraform test -filter=offline.tftest.hcl. With separately authorized AWS read access, initialize the selected backend with terraform init -backend-config="bucket=$STATE_BUCKET", then run terraform plan -out=dev.tfplan and terraform show dev.tfplan. Review account, CIDR overlap, subnet capacity, replacements, IAM trust, prices and Checkov findings before any deployment.
4. After separate deployment approval and provisioning, use Session Manager with the instance_id output. Verify cloud-init status --wait, sudo k3s kubectl get nodes and the bootstrap log stream. Test unique image tags with the publisher_role and repository_url outputs. Require GitHub id-token write and contents read. Verify a different branch cannot assume the role.

## Limits

- One AZ and one host. Standard credits throttle sustained load. Reserve headroom and isolate fault workloads. AMI updates or bootstrap changes can replace the node and erase local data. Back up first.
- No inbound rules. HTTPS egress permits public downloads. Set TF_VAR_k3s_sha256 as a JSON object with installer and binary keys. Independently verify lowercase SHA-256 values for the release tag’s install.sh and Linux amd64 k3s asset. Test fixtures are placeholders. Limit operator SSM access and review managed policy parameter reads. Block privileged and host-network fault pods to protect node credentials.
- CloudWatch retains bootstrap output for 365 days. Budget for storage beyond the assumed 1 GB-month. Keep secrets out of user data. ECR pull IAM still needs a kubelet credential provider or refreshed namespace pull secrets for private workloads. Tagged image cleanup is manual and nonempty repositories block deletion.
