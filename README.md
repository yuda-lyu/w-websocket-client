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
- 適用:只需以 `open`、`message`、`close`、`error` 回呼收發原始訊息,使用者權杖以查詢字串帶入(實際連線網址為 `url + '/?token=' + token`,故 `url` 勿帶查詢字串,`token` 含特殊字元時須自行編碼)
- 不適用:不含伺服器端,也不做自動重連、遠端函數執行、廣播與分塊傳輸;需要這些請用 w-converws(含用戶端與伺服器端)

## API 一覽
<!-- wpt:api:start -->

| 名稱 | 參數 | 說明 |
| --- | --- | --- |
| WWebsocketClient | opt, [opt.url], [opt.token], opt.open, opt.close, opt.message, opt.error | 建立WebSocket使用者(Node.js與Browser)端物件 |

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
    close: function() {
        console.log('client nodejs: close')
    },
    message: function(data) {
        console.log('client nodejs: message', data)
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
    close: function() {
        console.log('client web: close')
    },
    message: function(data) {
        console.log('client web: message', data)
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
最小範例(Node.js,存成 `.mjs` 執行):先在本機起一個回聲伺服器(用本套件相依之 `ws`),再以本套件連線、送出、收回後關閉。Node.js 端 `message` 收到的是 `Buffer`。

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
    message: (data) => {
        console.log('message', String(data))
        wsc.close()
    },
    close: () => {
        console.log('close')
        wss.close()
    },
    error: (err) => {
        console.log('error', err.message)
    },
})
//=> open
//=> message echo:abc
//=> close
```

回傳值即底層之 WebSocket 物件,以其 `send`、`close` 收發與關閉;無法建立連線物件(例如網址格式錯誤)時不拋錯,回傳 `{ error: 'can not new MixWS' }`。

## Documentation
To view documentation or get support, visit [docs](https://yuda-lyu.github.io/w-websocket-client/global.html).