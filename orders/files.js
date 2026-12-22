// The same immutable four objects are used for the reader and for fulfillment.
// With no R2 subscription the family preview uses a bounded SQLite store.
import {fileKey} from './editions.js';
import {requireThat} from './config.js';
export const files = ['reading','interior','cover','pages'];
const block=1024*1024;
export class Files {
  constructor(sql,bucket) {
    this.sql=sql;
    this.bucket=bucket;
    sql.exec('CREATE TABLE IF NOT EXISTS parts (name TEXT, part INTEGER, data BLOB, PRIMARY KEY(name,part))');
  }
  async put(key, body, size, r2) {
    requireThat(body && size>0 && size<=96*block,413,'File outside upload limits.');
    if (r2) {
      // The container proxy loses the known-length flag required by R2.
      const {readable,writable}=new FixedLengthStream(size);
      const [file]=await Promise.all([this.bucket.put(key,readable),body.pipeTo(writable)]);
      requireThat(file?.size===size,502,'Incomplete PDF upload.');
      return;
    }
    let page=0, count=0, used=0, buffer=new Uint8Array(block);
    const write = () => {
      this.sql.exec('INSERT OR REPLACE INTO parts VALUES (?,?,?)',key,page++,buffer.slice(0,used).buffer);
      used=0;
    };
    for await (const bytes of body) {
      count+=bytes.length;
      requireThat(count<=size,413,'Oversized file.');
      for (let pos=0;pos<bytes.length;) {
        const n=Math.min(bytes.length-pos,block-used);
        buffer.set(bytes.subarray(pos,pos+n),used);
        used+=n; pos+=n;
        if(used===block) write();
      }
    }
    if(used) write();
    requireThat(count===size,502,'Incomplete upload.');
  }
  async get(order,name,request,page) {
    const edition=order.editionFiles?.[name];
    const key=edition ? fileKey(edition) : order.id+'/'+order.lease+'/'+name;
    const total=edition ? edition.size : order.sizes[name];
    let start=0,end=total-1,status=200;
    const headers={'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer',
      'X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex','Content-Type':page?'image/jpeg':'application/pdf'};
    if(page) {
      const part=order.images[page];
      requireThat(Array.isArray(part),404,'Page unavailable.');
      start=part[0];end=start+part[1]-1;
    } else {
      headers['Content-Disposition']='inline; filename="history-dog-'+name+'.pdf"';
      headers['Accept-Ranges']='bytes';
      const range=request.headers.get('range');
      if(range) {
        const m=range.match(/^bytes=(\d*)-(\d*)$/);
        if(!m || (!m[1]&&!m[2])) return new Response(null,{status:416});
        start=m[1]?Number(m[1]):Math.max(0,total-Number(m[2]));
        if(m[1]&&m[2])end=Math.min(end,Number(m[2]));
        if(start>end) return new Response(null,{status:416,headers:{'Content-Range':'bytes */'+total}});
        status=206;
        headers['Content-Range']='bytes '+start+'-'+end+'/'+total;
      }
    }
    const length=end-start+1;
    headers['Content-Length']=String(length);
    if(request.method==='HEAD')return new Response(null,{headers,status});
    let body;
    if(order.r2) {
      body=(await this.bucket.get(key,{range:{offset:start,length}}))?.body;
      requireThat(body,404,'The preview expired.');
    } else {
      let i=Math.floor(start/block);
      const sql=this.sql;
      body=new ReadableStream({pull(controller) {
        const row=[...sql.exec('SELECT data FROM parts WHERE name=? AND part=?',key,i)][0];
        if(!row) return controller.error(new Error('File unavailable'));
        controller.enqueue(new Uint8Array(row.data).subarray(Math.max(0,start-i*block),end+1-i*block));
        if(++i*block>end)controller.close();
      }});
    }
    return new Response(body,{headers,status});
  }
  async remove(order) {
    if(order.editionFiles)return; // Many receipts refer to the same edition.
    if(order.r2) {
      if(!this.bucket) throw Error('R2 is unavailable');
      const list=await this.bucket.list({prefix:order.id+'/'});
      if(list.objects.length) await this.bucket.delete(list.objects.map(x=>x.key));
    }
    this.sql.exec("DELETE FROM parts WHERE name >= ? AND name < ?",order.id+'/',order.id+'0');
  }
}
