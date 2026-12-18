// ---------- Who is logged in right now? (used to stamp every ledger entry) ----------
  // Returns the three created_by_* columns added in sql/step1_created_by.sql.
  // currentAdmin / currentEmployee / appIsBoss are set in auth/login.js; they are read at call time,
  // so this file can safely load before login.js.
  // Same person, written as updated_by_* (inventory keeps who updated an item last).
  function acctUpdater(){
    const a = acctActor();
    return a.created_by_id ? { updated_by_type: a.created_by_type, updated_by_id: a.created_by_id, updated_by_name: a.created_by_name } : {};
  }

  function acctActor(){
    const u = currentAdmin || currentEmployee;
    if (!u) return {};
    return {
      created_by_type: currentAdmin ? (appIsBoss ? 'boss' : 'admin') : 'employee',
      created_by_id: String(u.id),
      created_by_name: u.name || u.username || null
    };
  }
