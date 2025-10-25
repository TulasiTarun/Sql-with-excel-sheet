// load datasets and perform grouped search across related tables
const results = document.getElementById('results');
const q = document.getElementById('q');
const tableSelect = document.getElementById('tableSelect');
let datasets = {};

// Keep track of any extra tables imported from Excel
const importedTables = new Set();

function renderTable(title, headers, rows){
  if(!rows || rows.length===0) return '';
  const th = headers.map(h=>`<th>${h}</th>`).join('');
  const trs = rows.map(r=>`<tr>${r.map(cell=>`<td>${cell}</td>`).join('')}</tr>`).join('');
  return `
    <section style="margin-bottom:18px">
      <h3 style="margin:8px 0;color:#fff">${title} (${rows.length})</h3>
      <div class="table-wrap">
        <table class="results-table">
          <thead><tr>${th}</tr></thead>
          <tbody>${trs}</tbody>
        </table>
      </div>
    </section>
  `;
}

function renderAll(matches){
  if(!matches || (Object.values(matches).every(a=>a.length===0))) {
    results.innerHTML = '<p style="color:var(--muted)">No results</p>';
    return;
  }
  const html = [];
  // Render each table dynamically
  Object.keys(matches).forEach(key=>{
    const rows = matches[key] || [];
    if(!rows || rows.length===0) return;
    // derive headers from first row keys
    const headers = Object.keys(rows[0]);
    const outRows = rows.map(r=> headers.map(h=> r[h] !== undefined ? r[h] : ''));
    html.push(renderTable(key, headers, outRows));
  });

  results.innerHTML = html.join('');
}

function addTableOption(name){
  // if option already exists, skip
  const exists = Array.from(tableSelect.options).some(o=>o.value===name);
  if(!exists){
    const opt = document.createElement('option');
    opt.value = name; opt.textContent = name;
    tableSelect.appendChild(opt);
    importedTables.add(name);
  }
}

function parseWhere(where){
  // Very small parser: supports AND combined conditions, operators: =, !=, >, <, >=, <=, LIKE
  // Returns array of condition objects {field, op, value}
  if(!where) return [];
  // split on AND (case-insensitive)
  const parts = where.split(/\s+AND\s+/i).map(p=>p.trim()).filter(Boolean);
  const conditions = parts.map(p=>{
    // LIKE
    let m = p.match(/^(\w+)\s+LIKE\s+'(.+)'$/i);
    if(m) return {field:m[1], op:'LIKE', value:m[2]};
    m = p.match(/^(\w+)\s*(=|!=|>=|<=|>|<)\s*'?(.*?)'?$/i);
    if(m) return {field:m[1], op:m[2], value:m[3]};
    return null;
  }).filter(Boolean);
  return conditions;
}

function checkRowAgainst(conditions, row){
  if(!conditions || conditions.length===0) return true;
  return conditions.every(cond=>{
    const field = cond.field;
    const op = cond.op;
    const val = cond.value;
    const left = (row[field]!==undefined && row[field]!==null) ? String(row[field]) : '';
    if(op==='LIKE') return left.toLowerCase().includes(val.toLowerCase());
    switch(op){
      case '=': return left.toLowerCase()===val.toLowerCase();
      case '!=': return left.toLowerCase()!==val.toLowerCase();
      case '>': return parseFloat(left) > parseFloat(val);
      case '<': return parseFloat(left) < parseFloat(val);
      case '>=': return parseFloat(left) >= parseFloat(val);
      case '<=': return parseFloat(left) <= parseFloat(val);
    }
    return false;
  });
}

function search(term){
  const sel = tableSelect.value; // all or specific
  // detect simple WHERE syntax if the input contains = or LIKE
  const isWhere = /\b(LIKE|=|!=|>=|<=|>|<)\b/i.test(term);
  const whereText = isWhere ? term : null;
  const plainTerm = isWhere ? '' : term;

  const t = plainTerm.toLowerCase();
  const conds = isWhere ? parseWhere(whereText) : [];

  const doFilter = (arr) => {
    if(!Array.isArray(arr)) return [];
    if(isWhere) return arr.filter(r => checkRowAgainst(conds, r));
    if(!t) return arr;
    // search across all string fields
    return arr.filter(it => Object.keys(it).some(k=> String(it[k]||'').toLowerCase().includes(t)));
  }

  const matches = {};
  Object.keys(datasets).forEach(k=>{
    matches[k] = doFilter(datasets[k]);
  });

  // if a specific table selected, clear others (support newly imported table keys too)
  if(sel !== 'all'){
    Object.keys(matches).forEach(k=>{ if(k!==sel) matches[k]=[] });
  }

  renderAll(matches);
}

// SQL practice extensions added
const sqlArea = document.getElementById('sql');
const runBtn = document.getElementById('runSql');
const examples = document.getElementById('examples');
const clearBtn = document.getElementById('clearSql');
let lastQueryResult = null; // store last SQL run output

function executeSQL(query){
  // support: SELECT <cols> FROM table [JOIN table2] [WHERE <conditions>]
  const m = query.match(/^\s*SELECT\s+(.+)\s+FROM\s+(\w+)(?:\s+JOIN\s+(\w+))?(?:\s+WHERE\s+(.+))?$/i);
  if(!m) return {error:'Query not understood. Use SELECT ... FROM <table> [JOIN <table2>] [WHERE ...]'};
  const cols = m[1].trim();
  const table1 = m[2].trim();
  const table2 = m[3] ? m[3].trim() : null;
  const where = m[4] ? m[4].trim() : null;

  if(!datasets[table1]) return {error:`Unknown table: ${table1}`};
  if(table2 && !datasets[table2]) return {error:`Unknown table: ${table2}`};

  // If JOIN present, we build joined rows first, then apply WHERE conditions (which may refer to fields from either table)
  let rows = [];
  if(table2){
    const left = datasets[table1];
    const right = datasets[table2];
    // naive cross-join then filter by equality conditions in WHERE later
    for(const L of left){
      for(const R of right){
        // produce merged object with qualified keys: table_field
        const merged = {};
        Object.keys(L).forEach(k=> merged[`${table1}.${k}`] = L[k]);
        Object.keys(R).forEach(k=> merged[`${table2}.${k}`] = R[k]);
        rows.push(merged);
      }
    }
  } else {
    // single table: rows are simple objects with their keys
    rows = datasets[table1].map(r=> ({...r}));
  }

  // Parse WHERE conditions; allow join-equality syntax like 'hospitals.Name == employees.Hospital' or standard field ops
  const conds = where ? parseWhereForExec(where) : [];

  // apply conditions
  const filtered = rows.filter(r=> checkExecRowAgainst(conds, r));

  // produce output columns
  if(cols === '*'){
    if(table2){
      // headers are all keys from merged objects
      const headers = filtered.length ? Object.keys(filtered[0]) : [];
      const outRows = filtered.map(r=> headers.map(h=> r[h] !== undefined ? r[h] : ''));
      return {headers, rows: outRows};
    } else {
      const headers = filtered.length ? Object.keys(filtered[0]) : [];
      const outRows = filtered.map(r=> headers.map(h=> r[h] !== undefined ? r[h] : ''));
      return {headers, rows: outRows};
    }
  }

  // columns specified: support qualified names like table.field or unqualified (then resolve)
  const colList = cols.split(',').map(s=>s.trim());
  const headers = colList;
  const outRows = filtered.map(r=> colList.map(c=>{
    // if qualified
    if(c.includes('.')) return r[c] !== undefined ? r[c] : '';
    // try direct key
    if(r[c] !== undefined) return r[c];
    // if joined, try table1.c or table2.c
    if(table2){
      const a = `${table1}.${c}`;
      const b = `${table2}.${c}`;
      if(r[a] !== undefined) return r[a];
      if(r[b] !== undefined) return r[b];
    }
    return '';
  }));

  return {headers, rows: outRows};
}

// Helper: parse WHERE for executeSQL - supports field==field or field = 'value' etc.
function parseWhereForExec(where){
  if(!where) return [];
  // split on AND
  const parts = where.split(/\s+AND\s+/i).map(p=>p.trim()).filter(Boolean);
  const conditions = parts.map(p=>{
    // join-equality using == or = between qualified fields: table.field == table2.field
    let m = p.match(/^(\w+\.\w+)\s*(==|=)\s*(\w+\.\w+)$/i);
    if(m) return {left:m[1], op:'==', right:m[3]};
    // qualified field compared to string or number
    m = p.match(/^(\w+\.\w+)\s*(=|!=|>=|<=|>|<)\s*'?(.+?)'?$/i);
    if(m) return {left:m[1], op:m[2], right:m[3]};
    // unqualified field comparisons (fall back to parseWhere)
    m = p.match(/^(\w+)\s*(=|!=|>=|<=|>|<|LIKE)\s*'?(.+?)'?$/i);
    if(m) return {left:m[1], op:m[2], right:m[3]};
    return null;
  }).filter(Boolean);
  return conditions;
}

function checkExecRowAgainst(conds, row){
  if(!conds || conds.length===0) return true;
  return conds.every(cond=>{
    if(cond.op === '=='){
      const left = String(row[cond.left] !== undefined ? row[cond.left] : '');
      const right = String(row[cond.right] !== undefined ? row[cond.right] : '');
      return left.toLowerCase() === right.toLowerCase();
    }
    // other ops: left may be qualified like table.field or unqualified field
    const leftVal = String(row[cond.left] !== undefined ? row[cond.left] : '');
    const rightVal = cond.right !== undefined ? cond.right : '';
    switch(cond.op){
      case 'LIKE': return leftVal.toLowerCase().includes(String(rightVal).toLowerCase());
      case '=': return leftVal.toLowerCase() === String(rightVal).toLowerCase();
      case '!=': return leftVal.toLowerCase() !== String(rightVal).toLowerCase();
      case '>': return parseFloat(leftVal) > parseFloat(rightVal);
      case '<': return parseFloat(leftVal) < parseFloat(rightVal);
      case '>=': return parseFloat(leftVal) >= parseFloat(rightVal);
      case '<=': return parseFloat(leftVal) <= parseFloat(rightVal);
    }
    return false;
  });
}

runBtn.addEventListener('click', ()=>{
  const qtext = sqlArea.value.trim();
  if(!qtext) return;
  const res = executeSQL(qtext);
  if(res.error) results.innerHTML = `<p style="color:salmon">${res.error}</p>`;
  else {
    lastQueryResult = res; // store
    // render table from res
    const th = res.headers.map(h=>`<th>${h}</th>`).join('');
    const trs = res.rows.map(r=>`<tr>${r.map(c=>`<td>${c}</td>`).join('')}</tr>`).join('');
    results.innerHTML = `<div class="table-wrap"><table class="results-table"><thead><tr>${th}</tr></thead><tbody>${trs}</tbody></table></div>`;
  }
});

examples.addEventListener('change', ()=>{
  if(!examples.value) return;
  sqlArea.value = examples.value;
});
clearBtn.addEventListener('click', ()=> location.reload());

const downloadBtn = document.getElementById('downloadCsv');
downloadBtn.addEventListener('click', ()=>{
  // prefer SQL result, fallback to full rendered tables (not ideal)
  if(lastQueryResult){
    const csv = toCSV(lastQueryResult.headers, lastQueryResult.rows);
    const blob = new Blob([csv],{type:'text/csv'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = 'query-results.csv'; document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
    return;
  }
  alert('No SQL results to download. Run a SQL query first.');
});

// load data files
Promise.all([
  fetch('data/hospitals.json').then(r=>r.json()),
  fetch('data/employees.json').then(r=>r.json()),
  fetch('data/patients.json').then(r=>r.json()),
  fetch('data/medical_records.json').then(r=>r.json()),
  fetch('data/assignments.json').then(r=>r.json())
]).then(([hospitals, employees, patients, medical_records, assignments])=>{
  datasets = { hospitals, employees, patients, medical_records, assignments };
  // initial render
  search('');
}).catch(err=>{
  results.innerHTML = '<p style="color:salmon">Failed to load data files. Make sure the `data/` folder exists and files are accessible.</p>';
  console.error(err);
});

q.addEventListener('input', ()=> search(q.value));
tableSelect.addEventListener('change', ()=> search(q.value));

// --- Excel / CSV import handling ---
const fileInput = document.getElementById('fileInput');
const importBtn = document.getElementById('importBtn');

function sheetToObjects(sheet){
  // use SheetJS to convert a worksheet to JSON array of objects
  try{
    const aoa = XLSX.utils.sheet_to_json(sheet, {header:1, defval:''});
    if(!aoa || aoa.length===0) return [];
    const headers = aoa[0].map(h=> String(h).trim());
    const rows = aoa.slice(1).map(r=>{
      const obj = {};
      for(let i=0;i<headers.length;i++){
        obj[headers[i]] = r[i] !== undefined ? r[i] : '';
      }
      return obj;
    });
    return rows;
  }catch(e){
    console.error('sheetToObjects error',e);
    return [];
  }
}

function importFile(file){
  const reader = new FileReader();
  reader.onload = (ev)=>{
    const data = ev.target.result;
    let workbook;
    try{
      // try reading as binary string or arraybuffer
      workbook = XLSX.read(data, {type: 'array'});
    }catch(e){
      try{ workbook = XLSX.read(data, {type:'binary'}); }catch(err){
        results.innerHTML = `<p style="color:salmon">Failed to parse file: ${file.name}</p>`;
        console.error(err);
        return;
      }
    }

    // for each sheet, convert to JSON and add to datasets
    workbook.SheetNames.forEach(sheetName=>{
      const ws = workbook.Sheets[sheetName];
      const objs = sheetToObjects(ws);
      if(objs && objs.length>0){
        // normalise key: lowercase, replace spaces with underscore
        const key = sheetName.trim().toLowerCase().replace(/\s+/g,'_');
        datasets[key] = objs;
        addTableOption(key);
      }
    });

    // render imported tables (show all)
    search('');
    results.insertAdjacentHTML('afterbegin', `<p style="color:var(--muted);margin-bottom:6px">Imported ${workbook.SheetNames.length} sheet(s) from ${file.name}</p>`);
  };

  // read file as array buffer
  reader.readAsArrayBuffer(file);
}

importBtn.addEventListener('click', ()=>{
  const f = fileInput.files && fileInput.files[0];
  if(!f) { alert('Choose a .xlsx or .csv file first'); return; }
  importFile(f);
});

