const fs = require('node:fs');
const assert = require('node:assert/strict');
const ts = require('typescript');
const compiled = ts.transpileModule(fs.readFileSync('src/hooks/useVerifiedMarketLocation.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
async function scenario(mode, response = { location: { countryCode: 'IE', city: 'Dublin' }, token: 'server-signed-test-token' }, ok = true) {
  const states = [], calls = [];
  let index = 0;
  const react = {
    useRef: value => ({ current: value }), useCallback: callback => callback, useEffect: () => {},
    useState: initial => { const i = index++; states[i] = initial; return [initial, value => { states[i] = value; }]; },
  };
  const navigator = mode === 'missing' ? {} : { geolocation: { getCurrentPosition: (resolve, reject) => {
    if (mode === 'gps') resolve({ coords: { latitude: 53.35, longitude: -6.26, accuracy: 1000 } });
    else reject({ code: mode === 'denied' ? 1 : 3 });
  } } };
  const module = { exports: {} };
  new Function('exports', 'require', 'module', 'navigator', 'fetch', compiled)(module.exports, name => name === 'react' ? react : require(name), module, navigator, async (url, options) => {
    calls.push({ url, body: JSON.parse(options.body), signal: options.signal });
    return { ok, json: async () => response };
  });
  const hook = module.exports.useVerifiedMarketLocation(false);
  assert.deepEqual(hook.addressDetails, {city:'',region:'',postalCode:'',countryCode:'IE'});
  const result = await hook.requestLocation();
  return { states, calls, result };
}
(async () => {
  for (const mode of ['missing', 'denied', 'timeout']) {
    const result = await scenario(mode);
    assert.deepEqual(result.calls[0].body, {});
    assert.equal(result.result.token, 'server-signed-test-token');
    assert.equal(result.states[2], false);
  }
  const gps = await scenario('gps');
  assert.equal(gps.calls[0].body.latitude, 53.35);
  assert.ok(gps.calls[0].signal);
  const rejected = await scenario('denied', { error: 'Country could not be verified' }, false);
  assert.equal(rejected.result, null);
  assert.equal(rejected.states[0], null);
  assert.equal(rejected.states[1], '');
  assert.equal(rejected.states[3], 'Country could not be verified');
  const mismatch = await scenario('gps', { error: 'GPS/network mismatch' }, false);
  assert.equal(mismatch.calls.length, 1);
  assert.equal(mismatch.result, null);
  console.log('PASS: GPS success, unavailable/denied/timeout IP fallback, server rejection and mismatch remain fail-closed. No geolocation or network calls made.');
})().catch(error => { console.error(error); process.exitCode = 1; });
