#!/usr/bin/env node
const path=require('node:path');
const {audit,repair}=require('./room-archive-integrity.cjs');
const {files}=require('../config/room-archive-baseline.json');
try {
  const dir=path.join(__dirname,'..','assets','images');
  if(!process.argv.includes('--apply')){console.log('Dry run only: run verify:room-archives first; pass --apply to restore missing/small archives from matching pinned originals only.');process.exitCode=audit(dir,files).ok?0:1;}
  else {const n=repair(dir,files);const result=audit(dir,files);if(!result.ok)throw Error(result.failures.join('\n'));console.log('Restored '+n+' pinned originals. Verify before committing.');}
} catch(error){console.error(error.message);process.exitCode=1;}
