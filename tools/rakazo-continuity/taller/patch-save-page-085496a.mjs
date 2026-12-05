// Only the two bundles checked for the deployed 085496a Rakazo image.
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';

const [input,output]=process.argv.slice(2);
let source=readFileSync(input,'utf8');
const pageName=({
  f255a94f3c146b47bddad388082205ae0b9d78f0cfedcd3220bd9c3a433a6efc:'page2',
  bc52f9e946eac3ca3b51b5bb2bb4d42e31d4c04ee968a5d245fe4b1bb5006d7d:'page',
})[createHash('sha256').update(source).digest('hex')];
if(!pageName)throw Error('Bundle distinto al revisado');
function once(before,after){
  if(source.split(before).length!==2)throw Error('Anclaje ausente o ambiguo: '+before);
  source=source.replace(before,()=>after);
}
const help='help: { type: "boolean", description: "Return the page kit guide instead of saving." },';
once(help,help+'\n            preparedEdition: { type: "boolean", description: "Save the approved private edition, only in Elend’s scheduled publication routine." },');
const header='async function savePage(ctx, call) {\n  const { deps, run: run4, bot: bot4, thread } = ctx;\n';
once(header+'  const { args } = call;',header+`  let { args } = call;
  const editorial = args.preparedEdition === true;
  if (editorial && (typeof args.pageId !== "string" || Object.keys(args).some(k => k !== "pageId" && k !== "preparedEdition"))) return { error: "Supply only pageId and preparedEdition.", unchanged: true };`);
once('  const hasEdits = editsGiven(args);\n  const hasImages = imagesGiven(args);','  const hasEdits = editorial || editsGiven(args);\n  const hasImages = imagesGiven(args);');
const query=`  const ${pageName} = pageId ? await deps.prisma.page.findFirst({\n    where: reachablePage(ctx, pageId),\n    select: {\n      id: true,`;
once(query,query+'\n      spaceId: true, userId: true, botId: true, groupId: true,');
const current='  const current2 = currentVersion?.source ?? "";\n  const previousImages =';
once(current,`  const current2 = currentVersion?.source ?? "";
  if (editorial) {
    try {
      const { readPreparedEdits } = await import("/data/documentary-supervisor/taller/save-prepared.mjs");
      args = { ...args, edits: await readPreparedEdits(ctx, ${pageName}, current2) };
    } catch (error) {
      return { error: error.code === "ENOENT" ? "No hay una tirada preparada." : "La tirada no está disponible, aprobada o no coincide con la Page.", unchanged: true };
    }
  }
  const previousImages =`);
once('...unapproved ? { visibility: "private" } : approvedVisibility','...editorial ? { visibility: "private", botId: bot4.id, userId: run4.userId, spaceId: run4.spaceId, groupId: null } : unapproved ? { visibility: "private" } : approvedVisibility');
writeFileSync(output,source,{flag:'wx',mode:0o600});
