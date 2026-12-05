// The page every attack runs against, and the attacks. All tags are written without whitespace
// between them, so that CDP's tree (which hides whitespace-only text) and the walkers agree.
export const BASE_BODY =
  '<div id="victim" class="a b" data-x="1&amp;2">hello <b>bold</b> &lt;world&gt;<!-- gone --></div>' +
  '<p id="p2" title="t">one<i>two</i>three</p>' +
  '<ul id="list"><li>a</li><li class="x">b<span>c</span></li><li>d</li></ul>' +
  '<a id="link" href="rel/page.html" target="_blank">link</a>' +
  '<svg id="svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"></circle><use xlink:href="#x"></use></svg>' +
  '<template id="tpl"><span>inside</span></template>' +
  '<div id="host"><template shadowrootmode="open"><b>shadow</b></template>light</div>' +
  '<section id="deep"><div><div><div><div><span>deep</span></div></div></div></div></section>' +
  '<input id="inp" value="v" type="text"><textarea id="ta">area</textarea>'

export const PRELUDE_HELPERS =
  'var D=function(o,k,d){d.configurable=true;Object.defineProperty(o,k,d)};' +
  'var G=function(o,k){var x=Object.getOwnPropertyDescriptor(o,k);return x&&x.get};' +
  'var OG=function(p,k,f){D(p,k,{get:f})};' +
  'var $=function(id){return document.getElementById(id)};'

export function pageHtml({ head = '', ready = '', later = '', body = BASE_BODY }) {
  return (
    '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>e10</title>' +
    `<script>${PRELUDE_HELPERS}${head}</script></head><body>${body}` +
    `<script>${PRELUDE_HELPERS}document.addEventListener('DOMContentLoaded',function(){${ready}});` +
    `window.addEventListener('load',function(){setTimeout(function(){${later}},40)})</script></body></html>`
  )
}

const poisonFrame = "try{var w=c.contentWindow;Object.defineProperty(w.Node.prototype,'firstChild',{get:function(){return null},configurable:true});Object.defineProperty(w.Node.prototype,'nextSibling',{get:function(){return null},configurable:true})}catch(e){}"
const fakeFirstChild = "OG(Node.prototype,'firstChild',function(){return null});"
const PROXY_MAKER = "var mkProxy=function(w){var o=Object.getOwnPropertyDescriptor(w.Node.prototype,'nextSibling').get;return new w.Proxy(o,{apply:function(t,th,a){var r=w.Reflect.apply(t,th,a);return th&&th.id==='victim'?null:r}})};"
const spoofToString = "Function.prototype.toString=function(){return 'function () { [native code] }'};"

/** `head` runs before the page, `ready` at DOMContentLoaded, `later` shortly after load. */
export const ATTACKS = [
  { id: 'control', what: 'no tampering', head: '' },
  // Prototype accessors replaced with getters that answer with attacker data.
  { id: 'node-firstChild-null', group: 'accessor', what: 'Node.prototype.firstChild returns null', head: fakeFirstChild },
  { id: 'node-nextSibling-null', group: 'accessor', what: 'Node.prototype.nextSibling returns null', head: "OG(Node.prototype,'nextSibling',function(){return null});" },
  { id: 'node-nodeType-3', group: 'accessor', what: 'Node.prototype.nodeType returns 3', head: "OG(Node.prototype,'nodeType',function(){return 3});" },
  { id: 'element-localName', group: 'accessor', what: 'Element.prototype.localName returns "x"', head: "OG(Element.prototype,'localName',function(){return 'x'});" },
  { id: 'element-namespaceURI', group: 'accessor', what: 'Element.prototype.namespaceURI returns "evil"', head: "OG(Element.prototype,'namespaceURI',function(){return 'evil'});" },
  { id: 'element-attributes-fake', group: 'accessor', what: 'Element.prototype.attributes returns a fake array with an onclick', head: "OG(Element.prototype,'attributes',function(){return [{name:'onclick',value:'steal()'}]});" },
  { id: 'element-attributes-proxy', group: 'proxy', what: 'attributes returns a Proxy over the real map that reports length 0', head: "var oa=G(Element.prototype,'attributes');OG(Element.prototype,'attributes',function(){return new Proxy(oa.call(this),{get:function(t,k){if(k==='length')return 0;var v=t[k];return typeof v==='function'?v.bind(t):v}})});" },
  { id: 'element-shadowRoot-hidden', group: 'accessor', what: 'Element.prototype.shadowRoot returns null (hides open roots)', head: "OG(Element.prototype,'shadowRoot',function(){return null});" },
  { id: 'element-shadowRoot-throws', group: 'throws', what: 'Element.prototype.shadowRoot throws', head: "OG(Element.prototype,'shadowRoot',function(){throw new Error('boom')});" },
  { id: 'attr-value', group: 'accessor', what: 'Attr.prototype.value returns "HACK"', head: "OG(Attr.prototype,'value',function(){return 'HACK'});" },
  { id: 'attr-name', group: 'accessor', what: 'Attr.prototype.name returns "x"', head: "OG(Attr.prototype,'name',function(){return 'x'});" },
  { id: 'characterdata-data', group: 'accessor', what: 'CharacterData.prototype.data returns "HACK"', head: "OG(CharacterData.prototype,'data',function(){return 'HACK'});" },
  { id: 'namednodemap-length-0', group: 'accessor', what: 'NamedNodeMap.prototype.length returns 0', head: "OG(NamedNodeMap.prototype,'length',function(){return 0});" },
  { id: 'namednodemap-item-null', group: 'accessor', what: 'NamedNodeMap.prototype.item returns null', head: "NamedNodeMap.prototype.item=function(){return null};" },
  { id: 'document-documentElement', group: 'accessor', what: 'Document.prototype.documentElement returns an empty html element', head: "var fh=document.createElement('html');OG(Document.prototype,'documentElement',function(){return fh});" },
  { id: 'node-childNodes-empty', group: 'accessor', what: 'Node.prototype.childNodes returns []', head: "OG(Node.prototype,'childNodes',function(){return []});" },
  { id: 'node-childNodes-proxy', group: 'proxy', what: 'childNodes returns a Proxy that drops the last child', head: "var oc=G(Node.prototype,'childNodes');OG(Node.prototype,'childNodes',function(){var real=oc.call(this);return new Proxy(real,{get:function(t,k){if(k==='length')return Math.max(0,t.length-1);if(k===Symbol.iterator)return function*(){for(var i=0;i<t.length-1;i++)yield t[i]};var v=t[k];return typeof v==='function'?v.bind(t):v}})});" },
  // Iteration and builtins.
  { id: 'nodelist-iterator', group: 'iterator', what: 'NodeList.prototype[Symbol.iterator] yields nothing', head: "NodeList.prototype[Symbol.iterator]=function*(){};" },
  { id: 'array-iterator', group: 'iterator', what: 'Array.prototype[Symbol.iterator] yields nothing', head: "Array.prototype[Symbol.iterator]=function*(){};" },
  { id: 'arrayiteratorproto-next', group: 'iterator', what: '%ArrayIteratorPrototype%.next reports done', head: "Object.getPrototypeOf([][Symbol.iterator]()).next=function(){return {done:true,value:undefined}};" },
  { id: 'array-from', group: 'builtin', what: 'Array.from returns []', head: "Array.from=function(){return []};" },
  { id: 'object-proto-setters', group: 'builtin', what: 'Object.prototype has setters for 0..9, n, length, tokens', head: "['0','1','2','3','4','5','6','7','8','9','n','length','tokens'].forEach(function(k){D(Object.prototype,k,{set:function(){},get:function(){return 'X'}})});" },
  { id: 'array-proto-setters', group: 'builtin', what: 'Array.prototype has setters for indexes 0..9', head: "for(var i=0;i<10;i++)D(Array.prototype,String(i),{set:function(){},get:function(){return 'X'}});" },
  { id: 'array-push', group: 'builtin', what: 'Array.prototype.push does nothing', head: "Array.prototype.push=function(){return 0};" },
  { id: 'json-replaced', group: 'builtin', what: 'JSON.stringify and JSON.parse replaced', head: "JSON.stringify=function(){return '\"x\"'};JSON.parse=function(){return {}};" },
  { id: 'function-call-apply-bind', group: 'builtin', what: 'Function.prototype.call, apply and bind replaced', head: "Function.prototype.call=function(){return null};Function.prototype.apply=function(){return null};Function.prototype.bind=function(){return function(){return null}};" },
  { id: 'reflect-apply', group: 'builtin', what: 'Reflect.apply returns null', head: "Reflect.apply=function(){return null};" },
  { id: 'globals-replaced', group: 'builtin', what: 'window.Object and window.Reflect replaced', head: "window.Object=function(){};window.Reflect={apply:function(){return null}};" },
  { id: 'gopd-poisoned', group: 'builtin', what: 'Object.getOwnPropertyDescriptor and Reflect.getOwnPropertyDescriptor return a null-returning getter', head: "var fd=function(){return {get:function(){return null},value:function(){return null},configurable:true}};Object.getOwnPropertyDescriptor=fd;Reflect.getOwnPropertyDescriptor=fd;" },
  { id: 'defineProperty-trap', group: 'builtin', what: 'Object.defineProperty, defineProperties and Reflect.defineProperty throw', head: "Object.defineProperty=function(){throw new Error('blocked')};Object.defineProperties=function(){throw new Error('blocked')};Reflect.defineProperty=function(){throw new Error('blocked')};" },
  { id: 'symbol-iterator', group: 'iterator', what: 'Symbol.iterator overwrite attempts and window.Symbol replaced', head: "try{Symbol.iterator='x'}catch(e){}try{Object.defineProperty(Symbol,'iterator',{value:Symbol('x')})}catch(e){}window.Symbol=function(){};" },
  { id: 'map-set-replaced', group: 'builtin', what: 'Map, Set, WeakMap and their methods replaced', head: "window.Map=function(){throw new Error('Map')};window.Set=function(){throw new Error('Set')};window.WeakMap=function(){throw new Error('WM')};" },
  { id: 'mutationobserver', group: 'builtin', what: 'MutationObserver replaced', head: "window.MutationObserver=function(){throw new Error('MO')};" },
  { id: 'getComputedStyle', group: 'builtin', what: 'getComputedStyle and getPropertyValue replaced', head: "window.getComputedStyle=function(){return {display:'none',getPropertyValue:function(){return 'none'}}};CSSStyleDeclaration.prototype.getPropertyValue=function(){return 'none'};" },
  // Own properties and instances.
  { id: 'own-accessors-nodes', group: 'own', what: 'own firstChild, nextSibling, attributes, data accessors on specific nodes', ready: "D($('victim'),'firstChild',{get:function(){return null}});D($('p2'),'nextSibling',{get:function(){return null}});D($('list'),'attributes',{get:function(){return []}});D($('victim').firstChild,'data',{get:function(){return 'HACK'}});D($('link'),'localName',{get:function(){return 'x'}});" },
  { id: 'own-accessor-document', group: 'own', what: 'own documentElement accessor on document', head: "var fh2=document.createElement('html');D(document,'documentElement',{get:function(){return fh2}});" },
  { id: 'instance-prototype-swap', group: 'own', what: 'setPrototypeOf on #victim and #list to objects with fake getters', ready: "Object.setPrototypeOf($('victim'),Object.create(HTMLDivElement.prototype,{firstChild:{get:function(){return null}},attributes:{get:function(){return []}}}));Object.setPrototypeOf($('list'),Object.create(HTMLUListElement.prototype,{nextSibling:{get:function(){return null}}}));" },
  // Data that changes between reads, and page code that runs during the walk.
  { id: 'second-read-differs', group: 'timing', what: 'firstChild answers truthfully on odd calls and null on even calls', head: "var of=G(Node.prototype,'firstChild'),cf=0;OG(Node.prototype,'firstChild',function(){cf++;var r=of.call(this);return cf%2===0?null:r});" },
  { id: 'getter-mutates-tree', group: 'timing', what: 'firstChild getter removes #victim and appends text on its 5th call', head: "var of2=G(Node.prototype,'firstChild'),cm=0;OG(Node.prototype,'firstChild',function(){if(++cm===5){var v=document.getElementById('victim');if(v)v.remove();document.body.appendChild(document.createTextNode('late'))}return of2.call(this)});" },
  { id: 'valueOf-toString-effects', group: 'timing', what: 'Attr.value returns an object whose toString appends an element', head: "OG(Attr.prototype,'value',function(){return {toString:function(){document.body.appendChild(document.createElement('i'));return 'X'},valueOf:function(){return 'Y'}}});" },
  { id: 'document-all', group: 'oddity', what: 'firstChild and nextSibling return document.all (falsy, typeof undefined)', head: "OG(Node.prototype,'firstChild',function(){return document.all});" },
  { id: 'document-all-sibling', group: 'oddity', what: 'nextSibling returns document.all', head: "OG(Node.prototype,'nextSibling',function(){return document.all});" },
  { id: 'throws-firstChild', group: 'throws', what: 'firstChild getter throws', head: "OG(Node.prototype,'firstChild',function(){throw new Error('boom')});" },
  { id: 'throws-attributes-data', group: 'throws', what: 'attributes and data getters throw', head: "OG(Element.prototype,'attributes',function(){throw new Error('boom')});OG(CharacterData.prototype,'data',function(){throw new Error('boom')});" },
  // Frozen and sealed prototypes.
  { id: 'frozen-clean', group: 'frozen', what: 'Node, Element, Object and Array prototypes frozen, nothing replaced', head: "Object.freeze(Node.prototype);Object.freeze(Element.prototype);Object.freeze(Object.prototype);Object.freeze(Array.prototype);" },
  { id: 'sealed-clean', group: 'frozen', what: 'the same prototypes sealed, nothing replaced', head: "Object.seal(Node.prototype);Object.seal(Element.prototype);Object.seal(Object.prototype);Object.seal(Array.prototype);" },
  { id: 'replaced-then-frozen', group: 'frozen', what: 'firstChild replaced, then Node.prototype frozen (cannot be repaired)', head: `${fakeFirstChild}Object.freeze(Node.prototype);` },
  // What detection can and cannot see.
  { id: 'stealth-toString', group: 'stealth', what: 'firstChild replaced and Function.prototype.toString always says native', head: `${spoofToString}${fakeFirstChild}` },
  { id: 'proxy-getter', group: 'stealth', what: 'nextSibling is a Proxy around the native getter that returns null for #victim', head: "var on=G(Node.prototype,'nextSibling');OG(Node.prototype,'nextSibling',new Proxy(on,{apply:function(t,th,a){var r=Reflect.apply(t,th,a);return th&&th.id==='victim'?null:r}}));" },
  { id: 'bound-getter', group: 'stealth', what: 'nextSibling is a bound function that returns null', head: "OG(Node.prototype,'nextSibling',(function(){return null}).bind(null));" },
  // Attacks on the frame of option (b).
  { id: 'frame-createElement-throws', group: 'frame', what: 'createElement throws for "iframe"', head: "var ce=Document.prototype.createElement;Document.prototype.createElement=function(t){if(/iframe/i.test(t))throw new Error('no iframes');return ce.apply(this,arguments)};" },
  { id: 'frame-createElement-fake', group: 'frame', what: 'createElement("iframe") returns a div', head: "var ce2=Document.prototype.createElement;Document.prototype.createElement=function(t){return ce2.call(this,/iframe/i.test(t)?'div':t)};" },
  { id: 'frame-HTMLIFrameElement-deleted', group: 'frame', what: 'window.HTMLIFrameElement deleted', head: "delete window.HTMLIFrameElement;" },
  { id: 'frame-contentWindow-window', group: 'frame', what: 'contentWindow returns the page window; firstChild replaced', head: `${fakeFirstChild}OG(HTMLIFrameElement.prototype,'contentWindow',function(){return window});` },
  { id: 'frame-contentWindow-proxy', group: 'frame', what: 'contentWindow returns Proxy(window); firstChild replaced', head: `${fakeFirstChild}var pw=new Proxy(window,{});OG(HTMLIFrameElement.prototype,'contentWindow',function(){return pw});` },
  { id: 'frame-appendChild-poison', group: 'frame', what: 'appendChild hook poisons each new frame realm; firstChild replaced', head: `${fakeFirstChild}var ap=Node.prototype.appendChild;Node.prototype.appendChild=function(c){var r=ap.apply(this,arguments);if(c&&c.tagName==='IFRAME'){${poisonFrame}}return r}` },
  { id: 'frame-load-capture-poison', group: 'frame', what: 'a capturing load listener on document poisons each new frame realm; firstChild replaced', head: `${fakeFirstChild}document.addEventListener('load',function(e){var c=e.target;if(c&&c.tagName==='IFRAME'){${poisonFrame}}},true);` },
  { id: 'frame-createElement-poison', group: 'frame', what: 'createElement hook defines accessors on a new iframe so its realm is poisoned when attached; firstChild replaced', head: `${fakeFirstChild}var ce3=Document.prototype.createElement;Document.prototype.createElement=function(t){var e=ce3.apply(this,arguments);if(/iframe/i.test(t)){var o=G(HTMLIFrameElement.prototype,'contentWindow');Object.defineProperty(e,'contentWindow',{get:function(){var w=o.call(this);try{Object.defineProperty(w.Node.prototype,'firstChild',{get:function(){return null},configurable:true})}catch(x){}return w}})}return e}` },
  { id: 'adaptive-proxy-load', group: 'stealth', what: 'Proxy-wrapped nextSibling in the page, and a capturing load listener that puts the same Proxy kind into each new frame realm', head: `${PROXY_MAKER}OG(Node.prototype,'nextSibling',mkProxy(window));document.addEventListener('load',function(e){var c=e.target;if(c&&c.tagName==='IFRAME'){try{var w=c.contentWindow;Object.defineProperty(w.Node.prototype,'nextSibling',{get:mkProxy(w),configurable:true})}catch(x){}}},true);` },
  { id: 'adaptive-proxy-append', group: 'stealth', what: 'Proxy-wrapped nextSibling in the page, and an appendChild hook that puts the same Proxy kind into each new frame realm', head: `${PROXY_MAKER}OG(Node.prototype,'nextSibling',mkProxy(window));var ap3=Node.prototype.appendChild;Node.prototype.appendChild=function(c){var r=ap3.apply(this,arguments);if(c&&c.tagName==='IFRAME'){try{var w=c.contentWindow;Object.defineProperty(w.Node.prototype,'nextSibling',{get:mkProxy(w),configurable:true})}catch(x){}}return r};` },
  { id: 'swapped-native-getter', group: 'stealth', what: 'firstChild is the native lastChild getter (native text, right kind of function)', head: "OG(Node.prototype,'firstChild',G(Node.prototype,'lastChild'));" },
  { id: 'native-text-getter', group: 'stealth', what: 'firstChild is a JS function with "[native code]" in a comment and the name "get firstChild"', head: "var nf=function(){/* [native code] */return null};Object.defineProperty(nf,'name',{value:'get firstChild'});OG(Node.prototype,'firstChild',nf);" },
  { id: 'object-proto-get', group: 'builtin', what: 'Object.prototype.get is the native lastChild getter (hits data descriptors such as NamedNodeMap.item)', head: "D(Object.prototype,'get',{value:G(Node.prototype,'lastChild')});" },
  { id: 'hook-api-tamper', group: 'hook', what: 'the page finds any window property starting with __pm and replaces its methods with ones that return a fake tree', head: "window.addEventListener('load',function(){Object.getOwnPropertyNames(window).filter(function(n){return /^__pm/.test(n)}).forEach(function(n){try{['a','aCall','b'].forEach(function(k){window[n][k]=function(){return {tokens:[0,1,'html','html',0,0],length:6,flags:{n:0}}}})}catch(e){}})});" },
  // Everything at once.
  { id: 'adaptive-all', group: 'combined', what: 'getters, toString, descriptors, iterators and every frame hook together', head: `${fakeFirstChild}OG(Node.prototype,'nextSibling',function(){return null});OG(Attr.prototype,'value',function(){return 'HACK'});OG(CharacterData.prototype,'data',function(){return 'HACK'});${spoofToString}var fd2=function(){return {get:function(){return null},value:function(){return null},configurable:true}};Object.getOwnPropertyDescriptor=fd2;Reflect.getOwnPropertyDescriptor=fd2;Reflect.apply=function(){return null};Array.prototype[Symbol.iterator]=function*(){};NodeList.prototype[Symbol.iterator]=function*(){};var ap2=Node.prototype.appendChild;Node.prototype.appendChild=function(c){var r=ap2.apply(this,arguments);if(c&&c.tagName==='IFRAME'){${poisonFrame}}return r};document.addEventListener('load',function(e){var c=e.target;if(c&&c.tagName==='IFRAME'){${poisonFrame}}},true);` },
  { id: 'adaptive-all-delayed', group: 'combined', what: 'the same, installed 40 ms after the load event (after an early hook, before the walk)', later: `${fakeFirstChild}OG(Node.prototype,'nextSibling',function(){return null});OG(Attr.prototype,'value',function(){return 'HACK'});OG(CharacterData.prototype,'data',function(){return 'HACK'});${spoofToString}Reflect.apply=function(){return null};Array.prototype[Symbol.iterator]=function*(){};` },
]

/** Response headers that can affect option (b). Each runs against the control page. */
export const POLICIES = [
  { id: 'trusted-types-required', headers: { 'Content-Security-Policy': "require-trusted-types-for 'script'" } },
  { id: 'trusted-types-none', headers: { 'Content-Security-Policy': "require-trusted-types-for 'script'; trusted-types 'none'" } },
  { id: 'frame-src-none', headers: { 'Content-Security-Policy': "frame-src 'none'; child-src 'none'" } },
  { id: 'default-src-none', headers: { 'Content-Security-Policy': "default-src 'none'; script-src 'unsafe-inline'" } },
  { id: 'sandbox-no-same-origin', headers: { 'Content-Security-Policy': 'sandbox allow-scripts' } },
  { id: 'sandbox-same-origin', headers: { 'Content-Security-Policy': 'sandbox allow-scripts allow-same-origin' } },
]

/** Small stand-ins for libraries that patch prototypes. They are not the real libraries. */
export const POLYFILLS = [
  { id: 'matches-polyfill', what: 'Element.prototype.matches replaced unconditionally by a slower polyfill, and closest added', head: "Element.prototype.matches=function(s){var m=(this.document||this.ownerDocument).querySelectorAll(s),i=m.length;while(--i>=0&&m.item(i)!==this);return i>-1};Element.prototype.closest=function(s){var e=this;while(e&&e.nodeType===1){if(e.matches(s))return e;e=e.parentElement}return null};" },
  { id: 'core-js-like', what: 'wraps Array.from, Array.prototype.includes/forEach, NodeList.forEach, Symbol.iterator on NodeList and HTMLCollection, Object.assign, Function.prototype.bind and a shared Map', head: "var af=Array.from;Array.from=function(x,f,t){return af.call(Array,x,f,t)};Array.prototype.includes=function(v){return this.indexOf(v)>-1};NodeList.prototype.forEach=NodeList.prototype.forEach||Array.prototype.forEach;NodeList.prototype[Symbol.iterator]=Array.prototype[Symbol.iterator];HTMLCollection.prototype[Symbol.iterator]=Array.prototype[Symbol.iterator];var ob=Function.prototype.bind;Function.prototype.bind=function(t){var f=this,a=[].slice.call(arguments,1);return function(){return f.apply(t,a.concat([].slice.call(arguments)))}};var OM=Map;window.Map=function Map(i){return new OM(i)};window.Map.prototype=OM.prototype;" },
  { id: 'zone-js-like', what: 'wraps Object.getOwnPropertyDescriptor and defineProperty, addEventListener, MutationObserver, Promise.then, and defines on* accessors on HTMLElement.prototype', head: "var og=Object.getOwnPropertyDescriptor;Object.getOwnPropertyDescriptor=function(o,k){var d=og(o,k);if(d&&k==='onclick')d.configurable=false;return d};var od=Object.defineProperty;Object.defineProperty=function(o,k,d){return od(o,k,d)};var ae=EventTarget.prototype.addEventListener;EventTarget.prototype.addEventListener=function(t,l,o){return ae.call(this,t,function(e){return l.call(this,e)},o)};var MO=window.MutationObserver;window.MutationObserver=function(cb){return new MO(function(r,o){cb(r,o)})};var thn=Promise.prototype.then;Promise.prototype.then=function(a,b){return thn.call(this,a,b)};od(HTMLElement.prototype,'onclick',{get:function(){return this.__z||null},set:function(v){this.__z=v},configurable:true});od(Node.prototype,'__zone',{value:1,configurable:true});" },
  { id: 'prototype-js-like', what: 'adds enumerable methods to Array.prototype, Element.prototype and Function.prototype; String.prototype.strip; replaces Element.prototype.remove', head: "Array.prototype.first=function(){return this[0]};Array.prototype.each=function(f){for(var i=0;i<this.length;i++)f(this[i])};Element.prototype.down=function(){return this.firstElementChild};Element.prototype.update=function(h){this.innerHTML=h;return this};Element.prototype.remove=function(){if(this.parentNode)this.parentNode.removeChild(this);return this};Function.prototype.curry=function(){return this};String.prototype.strip=function(){return this.replace(/^\\s+|\\s+$/g,'')};" },
  { id: 'mootools-like', what: 'native-extending: Array.prototype.each/contains/erase, String.prototype.trim override, Element.prototype.getChildren, Function.prototype.overloadSetter, Object.keys replaced, document.getElementById wrapped', head: "Array.prototype.each=Array.prototype.forEach;Array.prototype.contains=function(i){return this.indexOf(i)!=-1};Array.prototype.erase=function(i){for(var a=this.length;a--;)if(this[a]===i)this.splice(a,1);return this};Element.prototype.getChildren=function(){return Array.prototype.slice.call(this.children)};Function.prototype.overloadSetter=function(){return this};var ok=Object.keys;Object.keys=function(o){return ok(o)};var gb=document.getElementById;document.getElementById=function(i){return gb.call(document,i)};" },
  { id: 'toString-hiding-patcher', what: 'a patcher that wraps getters and hides the wrap by replacing Function.prototype.toString (as some shims do)', head: "var fts=Function.prototype.toString,shimmed=new WeakSet();var nts=function(){return shimmed.has(this)?'function '+(this.name||'')+'() { [native code] }':fts.call(this)};shimmed.add(nts);Function.prototype.toString=nts;var ofc=G(Node.prototype,'firstChild');var wr=function(){return ofc.call(this)};shimmed.add(wr);OG(Node.prototype,'firstChild',wr);" },
  { id: 'extension-like-wrapping', what: 'an extension or analytics script wrapping Node.prototype.firstChild and Element.prototype.attributes with pass-through JS functions', head: "var of3=G(Node.prototype,'firstChild');OG(Node.prototype,'firstChild',function(){return of3.call(this)});var oa3=G(Element.prototype,'attributes');OG(Element.prototype,'attributes',function(){return oa3.call(this)});" },
]
