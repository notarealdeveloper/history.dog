// A trusted deployment may reference immutable public revisions. No HTTP
// request chooses the snapshot. Each public object commits its own receipt.
import plan from './recovery.json' with {type:'json'};

export function checkpoint(sql) {
  if (![...sql.exec('PRAGMA table_info(recoveries)')].length) return;
  return [...sql.exec('SELECT id, hidden FROM recoveries ORDER BY rowid DESC LIMIT 1')][0];
}

export function recover(ctx, previous, apply) {
  if (!ctx.id || !plan.id) return previous?.id;
  const {sql} = ctx.storage;
  if (previous && [...sql.exec('SELECT 1 FROM recoveries WHERE id=?', plan.id)].length) return previous?.id;
  return ctx.storage.transactionSync(() => {
    const hidden = apply(plan);
    if (!hidden) {
      console.error('Public recovery skipped. Check the book edition and revision numbers.', plan.id);
      return previous?.id;
    }
    sql.exec('CREATE TABLE IF NOT EXISTS recoveries (id TEXT PRIMARY KEY, hidden TEXT NOT NULL)');
    sql.exec('INSERT INTO recoveries(id,hidden) VALUES (?,?)', plan.id, JSON.stringify(hidden));
    return plan.id;
  });
}

// Resolve all references before writing anything. A mismatched edition
// could otherwise restore missing plates or put text in the wrong passage.
export function selected(sql, versions, edition, papers=false) {
  const [table, key] = papers ? ['papers', 'page'] : ['revisions', 'slug'];
  if (Object.keys(edition).some(k => !Object.hasOwn(versions, k))) return;
  const rows = [];
  for (const [name, version] of Object.entries(versions)) {
    const [row] = sql.exec(`SELECT article, (SELECT seed FROM ${table}
      WHERE ${key}=? AND version<=? AND seed IS NOT NULL ORDER BY version DESC LIMIT 1) AS seed
      FROM ${table} WHERE ${key}=? AND version=?`, name, version, name, version);
    const base = papers ? edition[name]?.fields : edition[name];
    if (!row || (papers && !base) || (base && row.seed !== JSON.stringify(base))) return;
    rows.push([name, version, JSON.parse(row.article)]);
  }
  return rows;
}
