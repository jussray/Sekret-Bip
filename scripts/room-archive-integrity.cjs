const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const MIN=1024*1024;
const NAME=/^bg-[a-z0-9-]+\.png$/;
const SIG=Buffer.from('89504e470d0a1a0a','hex');
const END=Buffer.from('0000000049454e44ae426082','hex');
function oid(b){return crypto.createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');}
function png(b){return b.length>=45&&b.subarray(0,8).equals(SIG)&&b.readUInt32BE(8)===13&&b.toString('ascii',12,16)==='IHDR'&&b.readUInt32BE(16)>0&&b.readUInt32BE(20)>0&&b.subarray(-12).equals(END);}
function read(file){try{if(!fs.lstatSync(file).isFile())throw Error('not a regular file');return fs.readFileSync(file);}catch(e){if(e.code==='ENOENT')return null;throw e;}}
function names(baseline){const keys=Object.keys(baseline);if(!keys.length||keys.some(k=>!NAME.test(k)||!(/^[a-f0-9]{40}$/).test(baseline[k])))throw Error('invalid archive baseline');return keys.sort();}
function checkDir(dir){if(!fs.lstatSync(dir).isDirectory())throw Error('not a regular directory');}
function extras(dir,expected){return fs.readdirSync(dir).filter(n=>n.startsWith('bg-')&&n.endsWith('.png')&&!expected.includes(n));}
function audit(dir,baseline,strict=false){const expected=names(baseline),archive=path.join(dir,'archive');checkDir(dir);checkDir(archive);const failures=[],composites=[];for(const d of [dir,archive])for(const n of extras(d,expected))failures.push('unexpected background: '+n);for(const n of expected){const l=read(path.join(dir,n)),a=read(path.join(archive,n));if(!l||!png(l))failures.push(n+': missing/invalid live PNG structure');if(!a||a.length<MIN||!png(a)||oid(a)!==baseline[n])failures.push(n+': missing/invalid or changed pinned archive');if(l&&a&&!l.equals(a)){composites.push(n);if(strict)failures.push(n+': strict mismatch');}}return {ok:failures.length===0,total:expected.length,failures,composites};}
function repair(dir,baseline){const expected=names(baseline),archive=path.join(dir,'archive');checkDir(dir);checkDir(archive);if(extras(dir,expected).length||extras(archive,expected).length)throw Error('unexpected background inventory');const plan=[];for(const n of expected){const dst=path.join(archive,n),a=read(dst);if(a&&a.length>=MIN&&png(a)&&oid(a)===baseline[n])continue;if(a&&a.length>=MIN)throw Error(n+': preserve existing archive; manual recovery required');const l=read(path.join(dir,n));if(!l||l.length<MIN||!png(l)||oid(l)!==baseline[n])throw Error(n+': live source is not pinned original');plan.push([dst,l]);}for(const [dst,bytes] of plan){if(read(dst)===null){fs.writeFileSync(dst,bytes,{flag:'wx'});}else{const tmp=dst+'.repair-'+crypto.randomUUID();fs.writeFileSync(tmp,bytes,{flag:'wx'});try{fs.renameSync(tmp,dst);}finally{if(fs.existsSync(tmp))fs.unlinkSync(tmp);}}}return plan.length;}
module.exports={audit,repair};
