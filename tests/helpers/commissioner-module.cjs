const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const { transformSync } = require('next/dist/build/swc');

// Compile the real server module, replacing only its external boundaries. Unknown
// imports fail rather than accidentally opening a database or contacting ESPN.
exports.loadModule = function loadModule(relativePath, stubs = {}, env = {}, expose = []) {
  const filename = path.resolve(__dirname, '../..', relativePath);
  const source = fs.readFileSync(filename, 'utf8') + (expose.length ? `\nexport { ${expose.join(', ')} };\n` : '');
  const { code } = transformSync(source, {
    filename,
    jsc: { parser: { syntax: 'ecmascript', jsx: filename.endsWith('.jsx') }, target: 'es2022' },
    module: { type: 'commonjs' }
  });
  const localRequire = createRequire(filename);
  const requireStub = (specifier) => {
    if (Object.hasOwn(stubs, specifier)) return stubs[specifier];
    if (specifier.startsWith('.') && specifier.endsWith('.mjs')) return localRequire(specifier);
    throw new Error(`Unstubbed import in ${relativePath}: ${specifier}`);
  };
  const module = { exports: {} };
  new Function('require', 'module', 'exports', 'process', code)(
    requireStub, module, module.exports, { env, cwd: () => path.resolve(__dirname, '../..') }
  );
  return module.exports;
};

// A small REST-query boundary that actually filters the fixture rows. This makes
// missing season/date/team filters visible instead of returning prefiltered data.
exports.memoryDatabase = function memoryDatabase(tables, rpc = async () => ({ data: null, error: null })) {
  const calls = [];
  return {
    calls,
    rpc: async (name, args) => { calls.push({ rpc: name, args }); return rpc(name, args); },
    from(table) {
      calls.push({ table });
      let rows = [...(tables[table] || [])];
      const query = {
        select() { return query; },
        eq(key, value) { rows = rows.filter((r) => r[key] === value); return query; },
        in(key, values) { rows = rows.filter((r) => values.includes(r[key])); return query; },
        match(values) { for (const [key, value] of Object.entries(values)) query.eq(key, value); return query; },
        gte(key, value) { rows = rows.filter((r) => r[key] >= value); return query; },
        lte(key, value) { rows = rows.filter((r) => r[key] <= value); return query; },
        order(key) { rows.sort((a, b) => a[key] < b[key] ? -1 : a[key] > b[key] ? 1 : 0); return query; },
        range(start, end) { return Promise.resolve({ data: rows.slice(start, end + 1), error: null }); },
        then(resolve, reject) { return Promise.resolve({ data: rows, error: null }).then(resolve, reject); }
      };
      return query;
    }
  };
};
