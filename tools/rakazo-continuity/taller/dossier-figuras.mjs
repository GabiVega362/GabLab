import fs from 'node:fs/promises';
import {constants} from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {crc32} from 'node:zlib';

const limit=10*1024*1024;

// Stored ZIP: the image bytes are already compressed, and the API image has no zip or Python.
function storedZip(entries){
  const local=[], central=[];
  let offset=0, directorySize=0;
  for(const [name,bytes] of entries){
    const filename=Buffer.from(name), hdr=Buffer.alloc(30), dir=Buffer.alloc(46), crc=crc32(bytes);
    hdr.writeUInt32LE(0x04034b50,0);hdr.writeUInt16LE(20,4);hdr.writeUInt16LE(33,12);
    hdr.writeUInt32LE(crc,14);hdr.writeUInt32LE(bytes.length,18);hdr.writeUInt32LE(bytes.length,22);hdr.writeUInt16LE(filename.length,26);
    dir.writeUInt32LE(0x02014b50,0);dir.writeUInt16LE(20,4);hdr.copy(dir,6,4,30);dir.writeUInt32LE(offset,42);
    local.push(hdr,filename,bytes);central.push(dir,filename);
    offset+=hdr.length+filename.length+bytes.length;directorySize+=dir.length+filename.length;
  }
  const end=Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50,0);end.writeUInt16LE(entries.length,8);end.writeUInt16LE(entries.length,10);
  end.writeUInt32LE(directorySize,12);end.writeUInt32LE(offset,16);
  if(offset+directorySize+end.length>limit)throw Error('Archive exceeds native limit');
  return Buffer.concat([...local,...central,end]);
}

export async function approvedFiguresZip(knowledge,id,approved){
  if(!/^\d{10,25}$/.test(id)||!Array.isArray(approved)||!approved.length||approved.length>=65535)throw Error('Invalid approved archive');
  const root=await fs.realpath(knowledge), dir=path.join(root,'fuentes',id), entries=new Map(), checksums=[];
  if(await fs.realpath(dir)!==dir)throw Error('Unsafe archive directory');
  let total=0;
  for(const {ruta,sha256} of approved){
    const name=typeof ruta==='string'?path.basename(ruta):'';
    if(ruta!==`fuentes/${id}/${name}`||!/^[-\w.]{1,245}\.(?:png|jpe?g|gif|webp|pdf)$/i.test(name)||!/^[a-f0-9]{64}$/.test(sha256)||entries.has(name))throw Error('Invalid approved archive entry');
    const file=await fs.open(path.join(dir,name),constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
    try{
      const st=await file.stat();
      if(!st.isFile()||st.size<8||(total+=st.size)>limit)throw Error('Invalid source file or archive size');
      const bytes=Buffer.alloc(st.size), {bytesRead}=await file.read(bytes,0,bytes.length,0);
      if(bytesRead!==bytes.length||createHash('sha256').update(bytes).digest('hex')!==sha256)throw Error('Approved source changed');
      entries.set(name,bytes);checksums.push(sha256+'  '+name+'\n');
    }finally{await file.close();}
  }
  return storedZip([...entries,['SHA256SUMS',Buffer.from(checksums.join(''))]]);
}
