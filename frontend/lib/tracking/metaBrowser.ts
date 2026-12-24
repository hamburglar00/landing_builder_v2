/**
 * Shared by the three public renderers. Keep this fragment self-contained:
 * the classic page and gateway have no dependency on the dashboard bundle.
 */
export function buildMetaBrowserHelpers() {
  return String.raw`
var metaBrowser = (function () {
  function field(value, max) {
    return typeof value === 'string' ? value.trim().slice(0, max) : '';
  }
  function identity(params, key, current) {
    // Only an opaque visitor key may survive navigation. Discard old contact
    // data even on a direct visit. Never combine two partial identities.
    if (key) {
      try {
        localStorage.removeItem(key);
        ['em','ph','fn','ln','ct','st','zip','country'].forEach(function (suffix) {
          localStorage.removeItem(key + ':' + suffix);
        });
      } catch (_) {}
    }
    var keys = ['email','em','phone','ph','fn','ln','ct','st','zip','country'];
    var fresh = keys.some(function (k) { return params.has(k); });
    var source = !fresh && current || {};
    function read(name, max, alias) {
      var value = fresh ? params.get(name) || (alias && params.get(alias)) : source[name];
      return field(value, max);
    }
    return {
      email: read('email',254,'em').toLowerCase(),
      phone: read('phone',32,'ph').replace(/\D/g,''),
      fn: read('fn',100), ln: read('ln',100),
      ct: read('ct',100), st: read('st',100), zip: read('zip',20), country: read('country',100)
    };
  }
  var CONTACT_DEDUP_TTL_MS = 5 * 60 * 1000;
  function recent(at, now) {
    return Number.isSafeInteger(at) && at > 0 && at <= now && now - at < CONTACT_DEDUP_TTL_MS;
  }
  function testCode(params) {
    if (!params || typeof params.getAll !== 'function') return '';
    var codes = params.getAll('test_event_code');
    var value = codes.length === 1 ? codes[0] : '';
    return typeof value === 'string' && /^[A-Za-z0-9]{4,32}$/.test(value) ? value : '';
  }
  function track(pixel, name, data, id) {
    try {
      if (!pixel || typeof window.fbq !== 'function') return false;
      if (id) window.fbq('trackSingle',pixel,name,data||{},{eventID:id});
      else if (data) window.fbq('trackSingle',pixel,name,data);
      else window.fbq('trackSingle',pixel,name);
      return true;
    } catch (_) { return false; }
  }
  return {identity:identity, testCode:testCode, recent:recent, track:track};
})();
`;
}
