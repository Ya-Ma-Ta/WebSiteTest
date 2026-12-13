/* 試験用：Claude の外で開いたとき、メモをこの端末の中（ブラウザの IndexedDB）にだけ保存する。
   どこにも送らない。要約・エージェント（Claude が必要な機能）は使えない。 */
(function(){
  if (window.claude && window.claude.use) { return; }
  var DB_NAME = 'tegaki-calendar-memo-test', ready = null, blobUrls = {};
  function open(){
    if (ready) { return ready; }
    ready = new Promise(function(res, rej){
      var rq = indexedDB.open(DB_NAME, 1);
      rq.onupgradeneeded = function(){ var d = rq.result; d.createObjectStore('docs'); d.createObjectStore('blobs'); };
      rq.onsuccess = function(){ res(rq.result); };
      rq.onerror = function(){ rej(rq.error); };
    });
    return ready;
  }
  function tx(store, mode, fn){
    return open().then(function(d){ return new Promise(function(res, rej){
      var t = d.transaction(store, mode), s = t.objectStore(store), out;
      out = fn(s);
      t.oncomplete = function(){ res(out && 'result' in out ? out.result : undefined); };
      t.onerror = function(){ rej(t.error); };
    }); });
  }
  function clone(v){ return v == null ? v : JSON.parse(JSON.stringify(v)); }
  function snapOf(v){ return { exists: v !== undefined, metadata: { fromCache: false }, data: function(){ return clone(v); } }; }
  function doc(path){
    return {
      get: function(){ return tx('docs', 'readonly', function(s){ return s.get(path); }).then(snapOf); },
      set: function(v){ return tx('docs', 'readwrite', function(s){ s.put(clone(v), path); }); },
      delete: function(){ return tx('docs', 'readwrite', function(s){ s.delete(path); }); }
    };
  }
  function collection(name){
    var conds = [], lim = Infinity;
    var q = {
      where: function(f, op, v){ conds.push([f, op, v]); return q; },
      limit: function(n){ lim = n; return q; },
      get: function(){
        return open().then(function(d){ return new Promise(function(res, rej){
          var out = [], t = d.transaction('docs', 'readonly'), rq = t.objectStore('docs').openCursor();
          rq.onsuccess = function(){
            var c = rq.result;
            if (!c || out.length >= lim) { res({ docs: out }); return; }
            var k = String(c.key);
            if (k.indexOf(name + '/') === 0 && k.slice(name.length + 1).indexOf('/') < 0) {
              var v = c.value, ok = conds.every(function(w){
                var x = v ? v[w[0]] : undefined;
                return w[1] === '>=' ? x >= w[2] : w[1] === '<=' ? x <= w[2] : w[1] === '==' ? x === w[2] : w[1] === '>' ? x > w[2] : w[1] === '<' ? x < w[2] : false;
              });
              if (ok) { out.push({ id: k.slice(name.length + 1), data: (function(vv){ return function(){ return clone(vv); }; })(v) }); }
            }
            c.continue();
          };
          rq.onerror = function(){ rej(rq.error); };
        }); });
      }
    };
    return q;
  }
  function loadBlobs(){
    return open().then(function(d){ return new Promise(function(res){
      var t = d.transaction('blobs', 'readonly'), rq = t.objectStore('blobs').openCursor();
      rq.onsuccess = function(){ var c = rq.result; if (!c) { res(); return; } blobUrls[String(c.key)] = URL.createObjectURL(c.value); c.continue(); };
      rq.onerror = function(){ res(); };
    }); });
  }
  var assets = {
    upload: function(blob){
      var id = 'local' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
      return tx('blobs', 'readwrite', function(s){ s.put(blob, id); }).then(function(){
        var url = URL.createObjectURL(blob); blobUrls[id] = url; return { id: id, url: url };
      });
    }
  };
  /* 画像の場所 /_blob/<id> を、この端末に保存した画像に置き換える */
  window.__localBlobUrl = function(id){ return blobUrls[String(id)] || ''; };
  function fixImg(el){
    var src = el.getAttribute('src') || '', m = src.match(/\/_blob\/([^/?#]+)/);
    if (m && blobUrls[m[1]] && el.src !== blobUrls[m[1]]) { el.src = blobUrls[m[1]]; }
  }
  new MutationObserver(function(list){
    list.forEach(function(r){
      if (r.type === 'attributes') { if (r.target.tagName === 'IMG') { fixImg(r.target); } return; }
      r.addedNodes.forEach(function(n){ if (n.nodeType !== 1) { return; } if (n.tagName === 'IMG') { fixImg(n); } n.querySelectorAll && n.querySelectorAll('img').forEach(fixImg); });
    });
  }).observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['src'] });
  var dbReady = null;
  window.claude = {
    use: function(name){
      if (name === 'db') { return dbReady || (dbReady = loadBlobs().then(function(){ return { doc: doc, collection: collection }; })); }
      if (name === 'assets') { return (dbReady || (dbReady = loadBlobs().then(function(){ return { doc: doc, collection: collection }; }))).then(function(){ return assets; }); }
      return Promise.reject(new Error('この試験版では使えません'));
    }
  };
})();
