import assert from 'node:assert/strict';
import test from 'node:test';
import { githubStepSkipInputs } from '../scripts/control-room-github-step-skips.mjs';

const trusted = {repository:'jussray/Sekret-Bip', headSha:'a'.repeat(40), workflow:'SonarQube analysis', runId:123, surface:'github_actions'};

test('successful jobs still report each skipped proof step', () => {
  const result = githubStepSkipInputs({name:'SonarQube', conclusion:'success', steps:[
    {number:1,name:'Verify local configuration',conclusion:'success'},
    {number:2,name:'Analyze with SonarQube',conclusion:'skipped'},
    {number:3,name:'Analyze with SonarQube',conclusion:'skipped'},
  ]}, trusted, '.github/workflows/sonarqube.yml');
  assert.equal(result.length, 2);
  assert.deepEqual(result.map(x => x.testId), ['step:run:123:attempt:unknown:job:unknown:SonarQube:2:Analyze with SonarQube','step:run:123:attempt:unknown:job:unknown:SonarQube:3:Analyze with SonarQube']);
  for (const entry of result) {
    assert.equal(entry.classification, 'step_skipped');
    assert.equal(entry.headSha, trusted.headSha);
    assert.equal(entry.runId, 123);
    assert.equal(entry.job, 'SonarQube');
    assert.match(entry.reason, /reason not established/);
  }
});

test('success, failure, cancellation and pending steps are not classified as skipped', () => {
  assert.deepEqual(githubStepSkipInputs({name:'test',steps:['success','failure','cancelled',null].map(conclusion=>({conclusion}))},trusted,'CI'),[]);
  assert.deepEqual(githubStepSkipInputs({name:'test'},trusted,'CI'),[]);
});

test('failed jobs retain skipped dependent steps without confusing them with failures', () => {
  const entries=githubStepSkipInputs({name:'gate',conclusion:'failure',steps:[{name:'proof',number:1,conclusion:'failure'},{name:'relay',number:2,conclusion:'skipped'}]},trusted,'CI');
  assert.equal(entries.length,1);
  assert.equal(entries[0].testId,'step:run:123:attempt:unknown:job:unknown:gate:2:relay');
  assert.equal(entries[0].classification,'step_skipped');
});

const subject = {repository:'jussray/Sekret-Bip', headSha:'a'.repeat(40), workflow:'CI',runId:123,runAttempt:1,surface:'github_actions'};
const job = {id:456,name:'matrix',steps:[{number:2,name:'Scan',conclusion:'skipped'}]};
const receipt = (j=job,t=subject) => githubStepSkipInputs(j,t,'CI')[0];
test('same-name matrix jobs retain distinct identities',()=>{assert.notEqual(receipt().testId,receipt({...job,id:457}).testId);});
test('reruns retain distinct identities even with identical names and job IDs',()=>{assert.notEqual(receipt().testId,receipt(job,{...subject,runAttempt:2}).testId);});
test('re-observation of the same step is stable',()=>{assert.equal(receipt().testId,receipt().testId);assert.equal(receipt().classification,'step_skipped');});
test('missing provider identities are explicitly marked unknown',()=>{assert.match(receipt({...job,id:undefined},{...subject,runAttempt:undefined}).testId,/attempt:unknown:job:unknown:/);});
