/*!
 * w-websocket-client v1.0.109
 * (c) 2018-2021 yuda-lyu(semisphere)
 * Released under the MIT License.
 */
!function(e,n){"object"==typeof exports&&"undefined"!=typeof module?module.exports=n(require("ws")):"function"==typeof define&&define.amd?define(["ws"],n):(e="undefined"!=typeof globalThis?globalThis:e||self)["w-websocket-client"]=n(e.ws)}(this,function(e){"use strict";function n(){return"undefined"!=typeof window&&void 0!==window.document}function o(e){return"function"==typeof e}return function(t){let r=null;t.url||(t.url="ws://localhost:8080"),t.token||(t.token="*");let s,l=function(){let e=n(),o="undefined"!=typeof WorkerGlobalScope&&self instanceof WorkerGlobalScope;return e=e||o,{isBrowser:e,isWebWorker:o,isNode:"undefined"!=typeof process&&null!=process.versions&&null!=process.versions.node}}().isBrowser;s=l?("undefined"!=typeof self?self:n()?window:"undefined"!=typeof global?global:null).WebSocket:e;try{r=new s(t.url+"/?token="+t.token)}catch(e){r=null}if(null===r)return{error:"can not new MixWS"};function i(){o(t.open)&&t.open()}function u(){o(t.close)&&t.close()}function f(e){o(t.message)&&t.message(e)}function c(e){o(t.error)&&t.error(e),r.close()}return l?(r.onopen=i,r.onmessage=function(e){f(e.data)},r.onclose=u,r.onerror=c):(r.on("open",i),r.on("message",f),r.on("close",u),r.on("error",c)),r}});
//# sourceMappingURL=w-websocket-client.umd.js.map
