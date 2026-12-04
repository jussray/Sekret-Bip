#!/usr/bin/env node
const path=require('node:path');
const {audit}=require('./room-archive-integrity.cjs');
const {files}=require('../config/room-archive-baseline.json');
const strict=process.argv.includes('--strict-match');
try {
  const result=audit(path.join(__dirname,'..','assets','images'),files,strict);
  for(const failure of result.failures) console.error(failure);
  if(!result.ok) throw Error('DO NOT START PHASE 2: archive integrity failed');
  console.log('Archive integrity PASS: '+result.total+'/'+result.total+' pinned archive blobs; '+result.composites.length+' differing live backgrounds; strict='+strict);
  console.log('Archive gate passed; other Phase 2 approval gates remain separate.');
} catch(error){console.error(error.message);process.exitCode=1;}
