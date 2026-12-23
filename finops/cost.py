"""Mumbai dev monthly USD, Linux shared On-Demand. Offline Python 3.
Rates verified 2026-12-23 from public AWS regional CSVs. Replace SERVICE in
https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/SERVICE/current/ap-south-1/index.csv
with AmazonEC2 (BoxUsage, gp3, standard snapshots), AmazonVPC (in-use IPv4),
AmazonECR (storage), AmazonCloudWatch (Standard ingest and retained logs),
AmazonS3 (Standard first tier and requests), AWSDataTransfer (first paid tier).

Stopping releases IPv4 but keeps gp3. Storage inputs are GB-months.
Assume 5 GB images, 1 GB retained logs (365-day policy, may grow),
0.1 GB state including versions and 100 PUT plus 100 GET per month.
Set ingest=0 for idle. Enter incremental snapshot storage and billable
egress after allowances. Tax is an optional uniform percentage estimate.
Excludes discounts, extra metrics, KMS, scanning, cross-AZ, restores and AI.
Assume scheduler within free allowance. Budget alerts do not cap spend.

>>> total = lambda **kw: sum(costs(**kw).values())
>>> total() == D('14.45104') and total(hours=730) == D('45.40204')
True
>>> total(hours=0, ingest=0) == D('5.09304')
True
>>> total(size='medium') == D('10.49904') and total(size='xlarge') == D('22.33904')
True
>>> total(egress=10, snapshots=10, tax=10) == (total()+D('1.093')+D('.50'))*D('1.1')
True
>>> total(hours=-1)
Traceback (most recent call last):
...
ValueError: invalid monthly usage
"""
import argparse
from decimal import Decimal as D

HOURLY = dict(medium='0.0246', large='0.0493', xlarge='0.0986')


def costs(size='large', hours=160, ingest=1, snapshots=0, egress=0, tax=0):
    usage = [D(str(x)) for x in (hours, ingest, snapshots, egress, tax)]
    hours, ingest, snapshots, egress, tax = usage
    if any(not x.is_finite() or x < 0 for x in usage) or hours > 744 or egress > 10240:
        raise ValueError('invalid monthly usage')
    items = dict(ec2=hours*D(HOURLY[size]), ipv4=hours*D('.005'),
                 gp3=50*D('.0912'), ecr=5*D('.10'),
                 logs=ingest*D('.67')+D('.03'),
                 state=D('.1')*D('.025')+100*(D('.000005')+D('.0000004')),
                 backups=snapshots*D('.05'), transfer=egress*D('.1093'))
    items['tax'] = sum(items.values())*tax/100
    return items


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__.split('>>>')[0])
    parser.add_argument('--size', choices=HOURLY, default='large')
    for name, default in dict(hours=160, ingest=1, snapshots=0, egress=0, tax=0).items():
        parser.add_argument('--'+name, type=D, default=default)
    try:
        bill = costs(**vars(parser.parse_args()))
    except ValueError as error:
        parser.error(str(error))
    for label, amount in bill.items():
        print(label, amount)
    print(f'Total USD {sum(bill.values()):.2f}')
