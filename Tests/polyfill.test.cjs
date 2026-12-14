const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync('Resources/GitHubPolyfill.js', 'utf8');

const context = vm.createContext({
  location: { hostname: 'github.com' },
  setTimeout,
  clearTimeout,
  URL,
  Request,
  AbortSignal,
  AbortController,
  console
});
vm.runInContext(`
  AbortSignal.any = undefined;
  URL.canParse = undefined;
  URL.parse = undefined;
  Request.prototype.bytes = undefined;
  Promise.try = undefined;
  Promise.withResolvers = undefined;
  Object.groupBy = undefined;
  Map.groupBy = undefined;
`, context);
context.window = context;
vm.runInContext(source, context);

assert.equal(vm.runInContext(`URL.canParse('/issues', 'https://github.com')`, context), true);
assert.equal(vm.runInContext(`URL.canParse('http://[', 'https://github.com')`, context), false);
assert.equal(vm.runInContext(`URL.parse('http://[')`, context), null);
assert.equal(vm.runInContext(`Object.getPrototypeOf(Object.groupBy([1, 2, 3], x => x % 2))`, context), null);
assert.equal(vm.runInContext(`Object.groupBy(['a', 'b'], x => x)["__proto__"]`, context), undefined);
assert.deepEqual(Array.from(vm.runInContext(`(() => {
  let conversions = 0;
  const key = { [Symbol.toPrimitive]() { conversions++; return Symbol.for('group'); } };
  const groups = Object.groupBy([7], () => key);
  return [conversions, groups[Symbol.for('group')][0]];
})()`, context)), [1, 7]);
assert.equal(vm.runInContext(`Map.groupBy([1, 2, 3], x => x % 2).get(1).length`, context), 2);
assert.equal(vm.runInContext(`Promise.withResolvers().promise instanceof Promise`, context), true);
assert.equal(vm.runInContext(`Promise.try((a, b) => a + b, 2, 3) instanceof Promise`, context), true);

const abortResult = vm.runInContext(`(() => {
  const a = new AbortController();
  const b = new AbortController();
  const combined = AbortSignal.any([a.signal, b.signal]);
  b.abort('expected');
  return [combined.aborted, combined.reason];
})()`, context);
assert.deepEqual(Array.from(abortResult), [true, 'expected']);

(async () => {
  const bytes = await vm.runInContext(`new Request('https://github.com/', { method: 'POST', body: 'ok' }).bytes()`, context);
  assert.equal(new TextDecoder().decode(bytes), 'ok');
  const idle = await new Promise(resolve => vm.runInContext('requestIdleCallback', context)(resolve));
  assert.equal(idle.didTimeout, false);
  assert.equal(idle.timeRemaining(), 0);
  console.log('polyfill smoke tests passed');
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
