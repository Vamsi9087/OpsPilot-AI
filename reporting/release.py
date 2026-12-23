"""Private release library. Serialise writers and verify ownership on every run."""
import base64, fcntl, hashlib, json, os, sqlite3, sys, threading
from concurrent.futures import ThreadPoolExecutor
from host import cli, ROOT, MIME

os.umask(0o077)
lock = open(ROOT/'.release.lock','a')
fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
db = sqlite3.connect(ROOT/'.release.db',check_same_thread=False)
db.execute('create table if not exists files(title primary key,id unique,stamp,digest)')
mutex = threading.Lock()
def save(title,fid,stamp=None,digest=None):
    with mutex,db:
        db.execute('insert or replace into files values(?,?,?,?)',(title,fid,stamp,digest))

def ensure(title,kind,parent,path=None):
    with mutex:
        prior=db.execute('select id,stamp,digest from files where title=?',(title,)).fetchone()
    mime=MIME+kind if not path else 'image/png'
    if prior:
        fid,stamp,digest=prior
        if fid and kind=='folder' and '--resume' in sys.argv and parent!='root':
            return prior
        if not fid: raise ValueError('Review interrupted creation: '+title)
        item=cli('drive','get_file_metadata',fileId=fid)
        if (item.get('title')!=title or item.get('trashed') or item.get('readOnly')
            or (parent!='root' and item.get('parentId')!=parent)): raise ValueError(title)
    else:
        result=cli('drive','search_files',query=f"parentId = '{parent}' and title = '{title}' and trashed = false")
        if result.get('files') or result.get('nextPageToken'): raise ValueError('Unmanaged: '+title)
        opts={'inheritedPermissionsDisabled':'true'} if kind=='folder' else {}
        if path: opts.update(base64Content=base64.b64encode(path.read_bytes()).decode(),disableConversionToGoogleType='true')
        save(title,None)
        item=cli('drive','create_file',title=title,parentId=parent,contentMimeType=mime,**opts)
        fid=item['id']
        stamp=digest=None
        save(title,fid)
    if item['mimeType']!=mime or item.get('sharedDriveId'): raise ValueError(title)
    acl=cli('drive','get_file_permissions',fileId=fid)['permissions']
    if len(acl)!=1 or acl[0]['role'].lower()!='owner': raise ValueError('Private access required')
    print(title,fid,flush=True)
    return fid,stamp,digest

folders='Project Overview|System Architecture|AWS Infrastructure|AI Agents|CI-CD and GitOps|Monitoring|Security|Testing and Validation|Incident Reports|FinOps and Cost Management|Screenshots and Evidence|Final Documentation|Interview Preparation'.split('|')
pool=ThreadPoolExecutor(2)
master='OpsPilot AI - Vamsi Kandula'
root=ensure(master,'folder','root')[0]
def folder(pair):
    i,title=pair
    return ensure(f'{i:02} - {title}','folder',root)[0]
parents=[root]+list(pool.map(folder,enumerate(folders,1)))

def batch(service,fid,requests,revision=None):
    options={'documentId' if service=='docs' else 'spreadsheetId':fid,
             'requests':[json.dumps(r) for r in requests]}
    if revision: options['writeControl']=json.dumps(dict(requiredRevisionId=revision))
    cli(service,'update_doc' if service=='docs' else 'update_spreadsheet',**options)

def read_doc(fid):
    d=cli('docs','read_doc',documentId=fid)['content']
    body=d['tabs'][0]['documentTab']['body']['content']
    value=''.join(e.get('textRun',{}).get('content','') for p in body for e in p.get('paragraph',{}).get('elements',[]))
    return value.strip(),d['revisionId'],body[-1]['endIndex']-1

def write_doc(fid,title,sections):
    old,revision,end=read_doc(fid)
    lines=[title,'OpsPilot AI   /   Vamsi Kandula','23 December 2026   ·   v1.0   ·   Development review']
    headings={0:'TITLE',1:'SUBTITLE'}
    for name,paragraph in sections:
        headings[len(lines)]='HEADING_1'
        lines.extend([name,paragraph])
    value='\n'.join(lines).strip()
    if value==old:return
    edits=[]
    if end>1: edits.append(dict(deleteContentRange=dict(range=dict(startIndex=1,endIndex=end))))
    edits.append(dict(insertText=dict(location=dict(index=1),text=value)))
    pos=1
    import re
    for i,line in enumerate(lines):
        if i in headings:
            edits.append(dict(updateParagraphStyle=dict(range=dict(startIndex=pos,endIndex=pos+1),
                paragraphStyle=dict(namedStyleType=headings[i]),fields='namedStyleType')))
        for match in re.finditer(r'https://[^\s]+',line):
            edits.append(dict(updateTextStyle=dict(range=dict(startIndex=pos+match.start(),endIndex=pos+match.end()),
                textStyle=dict(link=dict(url=match.group())),fields='link')))
        pos+=len(line.encode('utf-16-le'))//2+1
    batch('docs',fid,edits,revision)
    if read_doc(fid)[0]!=value: raise ValueError('Text mismatch '+title)

def publish(job):
    n,title,body,kind=job
    fid,stamp,old=ensure(title,kind,parents[n])
    digest=hashlib.sha256(json.dumps(body).encode()).hexdigest()
    url='https://docs.google.com/'+('document' if kind=='document' else 'spreadsheets')+'/d/'+fid+'/edit'
    if old==digest:return title,url
    if kind=='document' and old:
        current,revision,end=read_doc(fid)
        addition='\n\n'.join(name+'\n'+paragraph for name,paragraph in body if paragraph not in current)
        if addition:
            batch('docs',fid,[dict(insertText=dict(location=dict(index=end),text='\n\n'+addition))],revision)
            if read_doc(fid)[0]!=current+'\n\n'+addition:raise ValueError(title)
    elif stamp and cli('drive','get_file_metadata',fileId=fid)['modifiedTime']!=stamp:
        raise ValueError('Manual edits protected: '+title)
    elif kind=='document':write_doc(fid,title,body)
    else:write_sheet(fid,body,old)
    save(title,fid,cli('drive','get_file_metadata',fileId=fid)['modifiedTime'],digest)
    print('Verified',title,flush=True)
    return title,url

def write_sheet(fid,rows,old):
    width=len(rows[0])
    def read():
        values=cli('sheets','get_values',spreadsheetId=fid,range='A1:Z1000').get('values',[])
        return [r+['']*(width-len(r)) for r in values]
    if read()!=rows:
        cli('sheets','update_values',spreadsheetId=fid,range='A1',values=list(map(json.dumps,rows)))
    if [[str(c) for c in r] for r in read()]!=[[str(c) for c in r] for r in rows]:
        raise ValueError('Sheet mismatch '+fid)
    if old:return
    area=dict(sheetId=0,startRowIndex=0,endRowIndex=max(2,len(rows)),startColumnIndex=0,endColumnIndex=width)
    header=dict(backgroundColor=dict(red=.06,green=.18,blue=.30),textFormat=dict(bold=True,foregroundColor=dict(red=1,green=1,blue=1)))
    req=[dict(updateSheetProperties=dict(properties=dict(sheetId=0,gridProperties=dict(frozenRowCount=1)),fields='gridProperties.frozenRowCount')),
         dict(repeatCell=dict(range={**area,'endRowIndex':1},cell=dict(userEnteredFormat=header),fields='userEnteredFormat')),
         dict(setBasicFilter=dict(filter=dict(range=area))),
         dict(updateDimensionProperties=dict(range=dict(sheetId=0,dimension='COLUMNS',startIndex=0,endIndex=width),properties=dict(pixelSize=205),fields='pixelSize'))]
    for value,color in [('Passed',dict(red=.72,green=.94,blue=.85)),('Open',dict(red=1,green=.86,blue=.67)),('Blocked',dict(red=1,green=.78,blue=.76))]:
        req.append(dict(addConditionalFormatRule=dict(index=0,rule=dict(ranges=[{**area,'startRowIndex':1}],
            booleanRule=dict(condition=dict(type='TEXT_EQ',values=[dict(userEnteredValue=value)]),format=dict(backgroundColor=color))))))
    if rows[0][0]=='AWS Service':
        req.append(dict(updateCells=dict(start=dict(sheetId=0,rowIndex=len(rows)+1,columnIndex=3),
            rows=[dict(values=[dict(userEnteredValue=dict(stringValue='Total USD')),dict(userEnteredValue=dict(formulaValue='=SUM(E2:E9)'))])],fields='userEnteredValue')))
        def source(col):
            return dict(sourceRange=dict(sources=[{**area,'startColumnIndex':col,'endColumnIndex':col+1}]))
        req.append(dict(addChart=dict(chart=dict(spec=dict(title='Monthly estimate · USD',basicChart=dict(chartType='COLUMN',headerCount=1,
            domains=[dict(domain=source(0))],series=[dict(series=source(4))])),position=dict(overlayPosition=dict(anchorCell=dict(sheetId=0,rowIndex=12,columnIndex=0)))))))
    batch('sheets',fid,req)

if __name__=='__main__':
    from worker import open_queue,collect,drain
    pending=open_queue(ROOT/'.worker.db')
    collect(pending)
    from library import docs
    from trackers import trackers
    def known(job):
        _,title,body,kind=job
        with mutex:
            match=db.execute('select id from files where title=? and digest=?',(title,hashlib.sha256(json.dumps(body).encode()).hexdigest())).fetchone()
        if match and '--resume' in sys.argv:
            return title,'https://docs.google.com/'+('document' if kind=='document' else 'spreadsheets')+'/d/'+match[0]+'/edit'
        return publish(job)
    links=list(pool.map(known,docs))
    drain(pending,publish)
    links.extend(pool.map(known,trackers(links[15][1])))
    from pathlib import Path
    approved={'Architecture.png':'52427084cd87d6f2567918873235ac5f9aa95c1109f028e52a7794d0d68fe27f',
              'Workflow.png':'6b238b7ff8375c96fc44f72771a8eb7cd802fecc2c9d1d47f8b03471d041465f',
              'dashboard.png':'f5d10b2e2d10b8053aa5a6a60320f94438cce2e4c09265d0e99cbb36a535e439',
              'docs.png':'b4bfac2c931f8fd2b61bdb2646305ca1b40632248e7c90757278301b1253215a'}
    def evidence(pair):
        name,sha=pair
        prior=db.execute('select id from files where title=?',(name,)).fetchone()
        source=Path(os.environ.get('REPORT_EVIDENCE','/nonexistent'))/name
        if name in ('docs.png','dashboard.png'):
            source=Path(os.environ.get('REPORT_SCREENSHOTS','/nonexistent'))/name
        if not prior and not source.exists():return None
        if not prior and hashlib.sha256(source.read_bytes()).hexdigest()!=sha:raise ValueError(name)
        fid=ensure(name,'png',parents[11],source)[0]
        item=cli('drive','get_file_metadata',fileId=fid)
        if int(item['fileSize'])<=0:raise ValueError(name)
        return name,item['viewUrl']
    links.extend(filter(None,pool.map(evidence,approved.items())))
    sections=[('Project library','https://drive.google.com/drive/folders/'+root)]
    for label,group in [('Technical documents',links[:25]),('Trackers',links[25:33]),('Diagrams and screenshots',links[33:])]:
        if group:sections.append((label,'\n\n'.join(t+'\n'+u for t,u in group)))
    links.append(publish((0,'OpsPilot AI - Complete Project Documentation Index',sections,'document')))
    print(json.dumps(dict(links),indent=2))
