import assert from 'node:assert/strict';

export function sqlStructureForReadOnlyAudit(sql) {
  return String(sql)
    .replace(/--[^\n\r]*/g, ' ')
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/'(?:''|[^'])*'/g, "''");
}

export function assertReadOnlySql(sql) {
  const structuralSql = sqlStructureForReadOnlyAudit(sql);
  assert.match(structuralSql, /\bselect\b/i, 'read-only witness must contain a SELECT');
  assert.doesNotMatch(
    structuralSql,
    /\b(insert|update|delete|alter|drop|create|grant|revoke|truncate|call|copy|do)\b/i,
    'read-only witness must not contain a structural SQL mutation statement',
  );
}
