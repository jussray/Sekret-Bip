import assert from 'node:assert/strict';
import test from 'node:test';

import {
  assertReadOnlySql,
  sqlStructureForReadOnlyAudit,
} from './helpers/assert-read-only-sql.mjs';

test('read-only SQL audit ignores mutation words inside literals and comments', () => {
  const sql = `
    -- policy name may say insert without making this a write
    select count(*)
    from pg_policies
    where policyname in ('circles insert own', 'posts insert by author');
  `;
  assert.doesNotThrow(() => assertReadOnlySql(sql));
  const structural = sqlStructureForReadOnlyAudit(sql);
  assert.doesNotMatch(structural, /circles insert own|posts insert by author/i);
});

test('read-only SQL audit still rejects structural mutation statements', () => {
  assert.throws(
    () => assertReadOnlySql("select 1; insert into audit_log(id) values (1);"),
    /must not contain a structural SQL mutation statement/,
  );
  assert.throws(
    () => assertReadOnlySql("with target as (select 1) delete from audit_log where id = 1;"),
    /must not contain a structural SQL mutation statement/,
  );
});
