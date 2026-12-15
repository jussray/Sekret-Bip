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
  assert.deepEqual(result.map(x => x.testId), ['step:SonarQube:2:Analyze with SonarQube','step:SonarQube:3:Analyze with SonarQube']);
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
  assert.equal(entries[0].testId,'step:gate:2:relay');
  assert.equal(entries[0].classification,'step_skipped');
});
