import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import integrity from '../scripts/room-archive-integrity.cjs';
const {audit,repair}=integrity;
const name='bg-cloud-room-day.png';
function png(tag=0){const b=Buffer.alloc(1048576,tag);Buffer.from('89504e470d0a1a0a0000000d494844520000000100000001','hex').copy(b);Buffer.from('0000000049454e44ae426082','hex').copy(b,b.length-12);return b;}
function oid(b){return crypto.createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');}
function fixture(t){const dir=fs.mkdtempSync(path.join(os.tmpdir(),'bip-archive-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));const archive=path.join(dir,'archive');fs.mkdirSync(archive);const original=png();const live=path.join(dir,name),backup=path.join(archive,name);fs.writeFileSync(live,original);fs.writeFileSync(backup,original);return {dir,live,backup,original,baseline:{[name]:oid(original)}};}
test('pristine archive passes strict verification',t=>{const f=fixture(t);assert.equal(audit(f.dir,f.baseline,true).ok,true);});
test('default permits a live composite, strict does not',t=>{const f=fixture(t);fs.writeFileSync(f.live,png(1));assert.equal(audit(f.dir,f.baseline,false).ok,true);assert.equal(audit(f.dir,f.baseline,true).ok,false);});
test('changing both copies cannot rewrite the original',t=>{const f=fixture(t);fs.writeFileSync(f.live,png(1));fs.writeFileSync(f.backup,png(1));assert.equal(audit(f.dir,f.baseline,false).ok,false);assert.throws(()=>repair(f.dir,f.baseline));});
test('missing live and archive pair cannot shrink inventory',t=>{const f=fixture(t);fs.unlinkSync(f.live);fs.unlinkSync(f.backup);assert.equal(audit(f.dir,f.baseline,false).ok,false);});
test('large non-PNG live file fails',t=>{const f=fixture(t);fs.writeFileSync(f.live,Buffer.alloc(1048576));assert.equal(audit(f.dir,f.baseline,false).ok,false);});
test('repair restores only a pinned original, never a composite',t=>{const f=fixture(t);fs.writeFileSync(f.backup,'stub');fs.writeFileSync(f.live,png(1));assert.throws(()=>repair(f.dir,f.baseline));assert.equal(fs.readFileSync(f.backup,'utf8'),'stub');fs.writeFileSync(f.live,f.original);assert.equal(repair(f.dir,f.baseline),1);assert.equal(audit(f.dir,f.baseline,true).ok,true);});
test('unexpected background is not silently ignored',t=>{const f=fixture(t);fs.writeFileSync(path.join(f.dir,'bg-extra.png'),png());assert.equal(audit(f.dir,f.baseline,false).ok,false);});
