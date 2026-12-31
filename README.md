# w-websocket-client
A wrapper for websocket in nodejs and browser.

![language](https://img.shields.io/badge/language-JavaScript-orange.svg) 
[![npm version](http://img.shields.io/npm/v/w-websocket-client.svg?style=flat)](https://npmjs.org/package/w-websocket-client) 
[![license](https://img.shields.io/npm/l/w-websocket-client.svg?style=flat)](https://npmjs.org/package/w-websocket-client) 
[![npm download](https://img.shields.io/npm/dt/w-websocket-client.svg)](https://npmjs.org/package/w-websocket-client) 
[![npm download](https://img.shields.io/npm/dm/w-websocket-client.svg)](https://npmjs.org/package/w-websocket-client) 
[![jsdelivr download](https://img.shields.io/jsdelivr/npm/hm/w-websocket-client.svg)](https://www.jsdelivr.com/package/npm/w-websocket-client)

## 定位
在Node.js與瀏覽器建立WebSocket用戶端連線之封裝套件

## 何時用 / 不適用
- 適用:同一份程式要在 Node.js(經 `ws`)與瀏覽器(原生 `WebSocket`)建立用戶端連線
- 適用:只需以 `open`、`message`、`close`、`error` 回呼收發原始訊息,使用者權杖以查詢字串帶入(給了 `token` 時,由本套件以 `URL` 解析 `url`,保留其路徑與既有查詢、移除既有之 `token` 參數,再附加 `token=` 與 `encodeURIComponent(token)`;**`token` 以原值傳入,不必也不得自行編碼**;未給 `token` 則 `url` 原樣交給底層,不附加任何查詢)
- 不適用:不含伺服器端,也不做自動重連、遠端函數執行、廣播與分塊傳輸;需要這些請用 w-conver-ws(含用戶端與伺服器端)

## API 一覽
<!-- wpt:api:start -->

| 名稱 | 參數 | 說明 |
| --- | --- | --- |
| WWebsocketClient | [opt], [opt.url], [opt.token], [opt.open], [opt.close], [opt.message], [opt.error], [opt.wsOptions], [opt.wsOptions.maxPayload], [opt.wsOptions.perMessageDeflate], [opt.wsOptions.handshakeTimeout], [opt.binaryType], [opt.WebSocket], [opt.debug], [opt.funLog] | 建立WebSocket使用者(Node.js與Browser)端物件 |

<!-- wpt:api:end -->

## Installation

### Using npm(ES6 module):
```alias
npm i w-websocket-client
```

#### Example for `w-websocket-client`:
> **Link:** [[dev source code](https://github.com/yuda-lyu/w-websocket-client/blob/master/scla.mjs)]
```alias
import WSC from 'w-websocket-client/dist/w-websocket-client.umd.js'

let opt = {
    url: 'ws://localhost:8080',
    token: '*',
    open: function() {
        console.log('client nodejs: open')

        //send
        wsc.send('abc')

    },
    close: function(code, reason) {
        console.log('client nodejs: close', code, reason)
    },
    message: function(data, isBinary) {
        console.log('client nodejs: message', data, isBinary)
    },
    error: function(err) {
        console.log('client nodejs: error:', err)
    },
}

//WSC
let wsc = new WSC(opt)
```

### In a browser(UMD module):

Add script for w-websocket-client.
```alias
<script src="https://yuda-lyu.github.io/w-websocket-client/dist/w-websocket-client.umd.js"></script>
```

#### Example for `w-websocket-client`:
> **Link:** [[dev source code](https://github.com/yuda-lyu/w-websocket-client/blob/master/web.html)]
```alias
//opt
let opt = {
    url: 'ws://localhost:8080',
    token: '*',
    open: function() {
        console.log('client web: open')

        //send
        wsc.send('abc')

    },
    close: function(code, reason) {
        console.log('client web: close', code, reason)
    },
    message: function(data, isBinary) {
        console.log('client web: message', data, isBinary)
    },
    error: function(err) {
        console.log('client web: error:', err)
    },
}

//WSC
let WSC = window['w-websocket-client']
let wsc = new WSC(opt)
```

## 用法
最小範例(Node.js,存成 `.mjs` 執行):先在本機起一個回聲伺服器(用本套件相依之 `ws`),再以本套件連線、送出、收回後關閉。Node.js 端 `message` 收到的是 `Buffer`(文字框亦然,以第二參數 `isBinary` 區分);瀏覽器端文字框為字串、二進位框依 `opt.binaryType` 為 `Blob` 或 `ArrayBuffer`。

```js
import { WebSocketServer } from 'ws'
import WSC from 'w-websocket-client/dist/w-websocket-client.umd.js'

//僅供範例之回聲伺服器
let wss = new WebSocketServer({ port: 8080 })
wss.on('connection', (ws) => {
    ws.on('message', (data) => ws.send(`echo:${data}`))
})

let wsc = new WSC({
    url: 'ws://localhost:8080',
    token: '*',
    open: () => {
        console.log('open')
        wsc.send('abc')
    },
    message: (data, isBinary) => {
        console.log('message', String(data), isBinary)
        wsc.close()
    },
    close: (code, reason) => {
        console.log('close', code, reason)
        wss.close()
    },
    error: (err) => {
        console.log('error', err.message)
    },
})
//=> open
//=> message echo:abc false
//=> close 1005
```

回傳值為同步之底層 WebSocket 物件(不是 Promise),以其 `send`、`close` 收發與關閉;網址無法解析或建構子拋錯時不拋錯,回傳 `{ error: 'can not new MixWS' }`(不附原生錯誤訊息,因其可能含網址與 `token`)。

### 選項要點
- `url`:非空字串(`ws:` 或 `wss:` 之絕對網址)。未給(`undefined`、`null`)用預設 `'ws://localhost:8080'`;給了而非非空字串則**同步拋錯**(`invalid opt.url: must be a non-empty string`),不改用預設。為非空字串而無法解析或協定不符者不拋錯,由底層決定,失敗時回傳 `{ error }`;給了 `token` 時相對網址無法解析,同樣回傳 `{ error }`。
- `token`:未給(`undefined`、`null`)則不附加;給了必須為可經 `encodeURIComponent` 編碼之非空字串,否則**同步拋錯**(`Error`,訊息為固定詞彙、不含傳入之值)。伺服端以 `new URL(req.url, 'http://x').searchParams.get('token')` 即可取得原值;空白編為 `%20`、`+` 編為 `%2B`、`'` 編為 `%27`。
- `wsOptions`(僅 Node.js 端,瀏覽器端忽略):只轉交白名單 `maxPayload`(1~2147483647 之整數)、`perMessageDeflate`(布林)、`handshakeTimeout`(1~2147483647 之整數毫秒)中**給了**之鍵;兩個整數鍵亦收字串型數字(如 `'500'`),轉為數值後轉交;給了而無效即同步拋錯;白名單外之鍵不轉交(`opt.debug` 為 `true` 時警告)。以 `opt.WebSocket` 注入瀏覽器規範之建構子(如 Node.js 內建之 `WebSocket`)者,這些選項無從使用,整份不轉交(含可轉交之鍵時,於 `opt.debug` 為 `true` 時警告)。
- `binaryType`:`'blob'` 或 `'arraybuffer'`,未給或無效不設。瀏覽器端之原生 `WebSocket` 會設定;Node.js 端預設之 `ws` 忽略;以 `opt.WebSocket` 注入而實例沒有 `on` 函數者(如 Node.js 內建之 `WebSocket`),在 Node.js 端同樣會設定。
- `WebSocket`:可注入之建構子(函數),供測試或特殊環境;未給用 `ws`(Node.js)或原生 `WebSocket`(瀏覽器)。
- 回呼 `open`、`close`、`message`、`error`:建立時讀一次,非函數視為未給;`message(data, isBinary)`、`close(code, reason)`(`reason` 一律為字串)。`error(err)` 之 `err` 一律為 `Error`:Node.js 端為 `ws` 之錯誤;瀏覽器端與以 `opt.WebSocket` 注入而實例沒有 `on` 函數者,為由 `error` 事件之 `message` 另建之 `Error`,訊息內之 `token` 與網址之其他查詢值、帳密以 `***` 取代(主機保留),事件沒有 `message` 者(瀏覽器不提供原因)訊息為 `WebSocket error`。
- `debug`、`funLog`:`debug` 恰為 `true` 時,無效而改用預設之鍵與未宣告之鍵以 `funLog` 警告(未給則 `console.warn`),不含傳入之值;同一則警告每個行程只輸出一次,不同實例合計。`token`、`wsOptions`、`url` 無效而拋錯時不輸出任何警告。
- `opt` 只讀、不被改寫(凍結物件亦可);建立後再改 `opt` 不影響已建立之連線。

### 連線失敗時之事件
`error` 之後本套件**不再自行呼叫 `close()`**。連線被拒、HTTP 401、非預期之 HTTP 回應、伺服器送出遮罩框、超過 `maxPayload`、無效 UTF-8、`handshakeTimeout` 逾時等路徑,皆為 `error` 一次、之後 `close` 恰一次(關閉碼多為 `1006`);需要重連者請於 `close` 回呼處理。

## Breaking changes
### 晚於 1.0.125 之版本
1. **瀏覽器端與以 `opt.WebSocket` 注入而實例沒有 `on` 函數者,`error` 回呼收到 `Error`**
   - 改前:收到 `error` 事件物件。
   - 改後:收到由事件之 `message` 另建之 `Error`(訊息內之 `token` 與網址之其他查詢值、帳密以 `***` 取代;事件沒有 `message` 者為 `WebSocket error`),與 Node.js 端同為 `Error`。
   - 使用端:改讀 `err.message`;不能再由 `err` 取得 `type`、`target` 等事件屬性,需要 WebSocket 實例者用本套件之回傳值。

### 晚於 1.0.124 之版本
1. **以 `opt.WebSocket` 注入瀏覽器規範之建構子並給 `wsOptions` 者,照常建立連線**
   - 改前:`wsOptions` 被當成該建構子之第 2 參數(`protocols`),回傳 `{ error }`。
   - 改後:不轉交 `wsOptions`,`opt.debug` 為 `true` 時警告;`wsOptions` 無效者仍同步拋錯。
   - 使用端:不必改;需要 `maxPayload` 等限制者改用預設之 `ws`。

### 晚於 1.0.123 之版本
1. **`url` 給了而無效(非字串、空字串)即同步拋錯**
   - 改前:改用預設網址 `ws://localhost:8080` 建立連線,只在 `opt.debug` 為 `true` 時警告。
   - 改後:拋出 `Error('invalid opt.url: must be a non-empty string')`,不建立連線;訊息不含傳入之值。未給(`undefined`、`null`)仍用預設網址。
   - 使用端:要用預設網址時不給 `url`,或給 `undefined`、`null`,不要給空字串;`url` 取自設定檔或環境變數者,先確認取得非空字串;`URL` 物件改傳其 `href`。
2. **`opt.debug` 為 `true` 時,警告改於 `token`、`wsOptions`、`url` 皆有效之後才輸出**
   - 改前:先輸出未宣告之鍵等警告,才因上述鍵無效而拋錯。
   - 改後:拋錯時不輸出任何警告。
   - 使用端:以拋出之錯誤判斷上述鍵是否無效,不要依賴拋錯前之警告。

### 1.0.123 以前之改版
相對於更早之舊版(`url + '/?token=' + token` 之行為):
1. **`token` 由本套件編碼**:舊版要求呼叫端自行 `encodeURIComponent`;現在傳原值,自行編碼會變成雙重編碼。
2. **未給 `token` 時不再預設 `'*'`**:舊版 `token` 未給(或為假值)即改為 `'*'` 並**寫回呼叫端之 `opt`**,連線網址為 `url + '/?token=*'`;現在網址原樣交給底層,不附加任何查詢,也不寫回 `opt`。給了 `token` 時保留 `url` 之路徑與既有查詢(舊版為字串相接,`ws://h:8080` 與舊版 `ws://h:8080/?token=x` 之結果相同),既有之 `token` 參數會被取代;網址有路徑時不再強加尾斜線(舊版 `ws://h:8080/api` 組為 `…/api/?token=x`、`ws://h/` 組為 `ws://h//?token=x`,現在為 `…/api?token=x`、`ws://h/?token=x`,依賴舊式路徑之伺服端須留意)。
3. **`token` 給了而非「可編碼之非空字串」即同步拋錯**(舊版以字串相接而靜默接受);`opt.wsOptions` 給了而無效亦拋錯。
4. **`opt` 不再被改寫**(舊版把預設之 `url`、`token` 寫回 `opt`),且只讀自有屬性、每鍵只讀一次;`opt` 未給(`undefined`)現在可用(舊版拋 `TypeError`);`opt` 給了而非一般物件(陣列、函數、類別實例)時,讀 `token` 即拋錯。
5. **`message` 多傳第二參數 `isBinary`;`close` 多傳 `(code, reason)`**(舊版皆無參數)。
6. **`error` 之後不再強制 `close()`**:舊版於 `error` 後自行關閉連線;現在由底層於失敗路徑自行觸發 `close`,本套件不介入。
7. 新增 `wsOptions`(僅 Node.js)、`binaryType`、`WebSocket`(注入)三個選項;Node.js 端之 `ws` 預設值(`maxPayload` 100 MiB、`perMessageDeflate` 預設啟用)不變。
8. 本套件之 JSDoc 舊稱回傳 Promise 為誤,回傳值始終為同步之 WebSocket 物件或 `{ error }`,現已更正。
9. **回呼不再以 `opt` 為 `this`**:舊版以 `opt.open()` 之形式呼叫,`this` 為 `opt`;現在回呼於建立時讀取一次並以一般函式呼叫(嚴格模式下 `this` 為 `undefined`),需要 `this` 者請改用閉包。建立後才指派給 `opt.open` 等之回呼不再被呼叫。
10. **`url` 給了而非非空字串**(數字、物件等真值)時,舊版經字串轉型後照樣連線;1.0.123 改用預設網址 `ws://localhost:8080`,其後之版本改為同步拋錯(見上)。
11. `opt` 為 `null` 與 `undefined` 同樣可用(舊版皆拋 `TypeError`);`token` 為 `Symbol` 等不可編碼之值時改為同步拋錯(舊版於字串相接時失敗而回傳 `{ error }`)。
12. 給了 `token` 時,`url` 須為含協定之絕對網址:相對網址(僅瀏覽器之原生 `WebSocket` 能解析)改為回傳 `{ error }`(舊版交由瀏覽器解析);缺少 `URL` 之環境(如 IE11)給了 `token` 同樣回傳 `{ error }`。`ws+unix:` 網址不在支援範圍(`ws` 以 `:` 切分 socket 路徑與請求路徑,附加之查詢可能併入 socket 路徑;舊版之字串相接同樣不可靠)。
13. 給了 `token` 時,既有查詢中之空片段(連續之 `&`)不保留;其餘既有之查詢參數(含字面 `+`、`%20`、大小寫不同之鍵)原樣保留。

下游以字串相接組網址、或自行對 `token` 做 `encodeURIComponent` 者(如 w-comor-websocket 之用戶端)須同步調整,詳見其升版說明。

## Documentation
To view documentation or get support, visit [docs](https://yuda-lyu.github.io/w-websocket-client/global.html).