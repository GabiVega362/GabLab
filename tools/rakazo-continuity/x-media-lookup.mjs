import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';

const origin='https://backend.composio.dev';
const tool='X_MCP_GET_POSTS_BY_ID';
const validId=id=>typeof id==='string'&&/^\d{10,25}$/.test(id);
const bindingHash=(...parts)=>createHash('sha256').update(JSON.stringify(parts)).digest('hex');

async function json(response){
  if(!response.ok||!response.body)throw Error('Composio lookup unavailable');
  const reader=response.body.getReader(), chunks=[];
  let size=0;
  try{
    for(;;){
      const {value,done}=await reader.read();if(done)break;
      if((size+=value.byteLength)>1024*1024)throw Error('Composio lookup response too large');
      chunks.push(value);
    }
  }finally{await reader.cancel().catch(()=>{});}
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

export async function connectArticleMedia(db,owner,botId,config){
  const {serverId,binding}=config;
  if(!/^[a-z0-9]+$/.test(serverId??'')||!(/^[a-f0-9]{64}$/).test(binding??''))throw Error('Composio binding not configured');
  const server=await db.mcpServer.findFirstOrThrow({where:{...owner,id:serverId,enabled:true}});
  await db.botMcpServer.findFirstOrThrow({where:{...owner,botId,serverId},select:{serverId:true}});
  const endpoint=new URL(server.endpoint), session=/^\/tool_router\/([\w-]+)\/mcp$/.exec(endpoint.pathname)?.[1];
  if(endpoint.origin!==origin||!session||endpoint.username||endpoint.password||endpoint.search||endpoint.hash)throw Error('Unexpected Composio endpoint');
  const {serverSecretIn}=await import('/app/packages/db/src/spaces/organization-items.ts');
  const {createSecretStore}=await import('@rakazo/adapters');
  const {resolveEncryptionKey}=await import('@rakazo/core/node/secrets-guard');
  const secret=await db.secret.findFirstOrThrow({where:{...serverSecretIn(owner),id:server.secretId},select:{id:true,ciphertext:true}});
  const material=JSON.parse(await createSecretStore(resolveEncryptionKey(process.env)).load(secret.ciphertext,{recordId:secret.id}));
  const key=material.headers?.['x-api-key'];if(typeof key!=='string'||!key)throw Error('Composio credential unavailable');
  const request=(route,body)=>fetch(origin+route,{headers:{'x-api-key':key,...(body&&{'content-type':'application/json'})},redirect:'error',signal:AbortSignal.timeout(15000),...(body&&{method:'POST',body:JSON.stringify(body)})}).then(json);
  const info=(await request('/api/v3.1/tool_router/session/'+session)).config;
  const user=info?.user_id, accounts=info?.connected_accounts?.x_mcp;
  if(typeof user!=='string'||!user||!Array.isArray(accounts)||accounts.length!==1||typeof accounts[0]!=='string'||!accounts[0]||bindingHash(serverId,session,user,accounts[0])!==binding)throw Error('Composio OAuth binding changed');
  return id=>request('/api/v3.1/tools/execute/'+tool,{
    user_id:user,entity_id:user,connected_account_id:accounts[0],arguments:{id,
      expansions:'article.cover_media,article.media_entities,attachments.media_keys',
      'post.fields':'id,text,article,article_title,note_tweet,entities,attachments',
      'media.fields':'media_key,type,url,preview_image_url,width,height,alt_text,variants'},
  });
}

export async function lookupArticleMediaOnce(root,id,keys,connect){
  if(!validId(id)||!keys.size)return [];
  const dir=path.join(root,'backups');
  await fs.mkdir(dir,{mode:0o700,recursive:true});
  if(await fs.realpath(dir)!==dir)throw Error('Unexpected lookup archive directory');
  // Reuse the same guard name as the one-off recovery, including uncertain or interrupted attempts.
  const guard=path.join(dir,`elend-x-${id}-attempt.json`), reply=path.join(dir,`x-media-${id}-reply.json`);
  const selected=result=>result?.successful===true&&result.data?.data?.id===id&&Array.isArray(result.data?.includes?.media)
    ?result.data.includes.media.filter(m=>keys.has(m?.media_key)):[];
  const saved=await fs.readFile(reply,'utf8').catch(e=>{if(e.code!=='ENOENT')throw e;return null;});
  if(saved)return selected(JSON.parse(saved));
  if(await fs.lstat(guard).catch(e=>{if(e.code!=='ENOENT')throw e;return null;}))return [];
  const execute=await connect();
  let handle;
  try{handle=await fs.open(guard,'wx',0o600);}catch(e){if(e.code==='EEXIST')return [];throw e;}
  try{await handle.writeFile(JSON.stringify({target:id,at:new Date()}));await handle.sync();}finally{await handle.close();}
  const directory=await fs.open(dir,'r');try{await directory.sync();}finally{await directory.close();}
  const result=await execute(id);
  const temp=reply+'.tmp';
  const cache=await fs.open(temp,'wx',0o600);
  try{await cache.writeFile(JSON.stringify(result));await cache.sync();}finally{await cache.close();}
  await fs.rename(temp,reply);
  return selected(result);
}
