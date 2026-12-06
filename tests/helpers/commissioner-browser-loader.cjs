const { transformSync } = require('next/dist/build/swc');

module.exports = function(source) {
  if (this.resourcePath.endsWith('.css')) {
    const classes = Object.fromEntries([...source.matchAll(/\.([a-z][a-zA-Z0-9_-]*)/g)].map((m) => [m[1], m[1]]));
    return `const style=document.createElement('style');style.textContent=${JSON.stringify(source)};document.head.append(style);export default ${JSON.stringify(classes)};`;
  }
  return transformSync(source, {
    filename: this.resourcePath,
    jsc: { parser: { syntax: 'ecmascript', jsx: true }, target: 'es2022', transform: { react: { runtime: 'automatic' } } },
    module: { type: 'es6' }
  }).code;
};
