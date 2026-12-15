import http from 'http'
import net from 'net'
import assert from 'assert'
import { WebSocketServer } from 'ws'


//測試輔助(不帶.test.中綴, 不被runner當測試檔): 本機夾具伺服器(127.0.0.1、port為0由作業系統配發)、事件記錄器、資源殘留守門


let HOST = '127.0.0.1'
let clients = []
let closers = []


//sleep, 僅用於否定斷言之短暫觀察窗與資源回收輪詢, 不作為事件同步點
function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms))
}


//snapRes, 取得目前仍占用事件迴圈之資源計數
function snapRes() {
    let m = {}
    for (let t of process.getActiveResourcesInfo()) {
        m[t] = (m[t] || 0) + 1
    }
    return m
}


//KEYS, 守門之資源類別: 連線、伺服器與計時器
let KEYS = ['TCPSocketWrap', 'TCPServerWrap', 'Timeout']


function overBase(cur, base) {
    return KEYS.filter((k) => (cur[k] || 0) > (base[k] || 0))
}


//track, 登記待收拾之用戶端(WebSocket實例), 回傳原物件
function track(c) {
    if (c !== null && typeof c === 'object' && !('error' in c && typeof c.close !== 'function')) {
        clients.push(c)
    }
    return c
}


//onCleanup, 登記待收拾之項目
function onCleanup(fn) {
    closers.push(fn)
}


//cleanAll
async function cleanAll() {
    for (let c of clients) {
        try {
            if (typeof c.terminate === 'function') {
                c.terminate()
            }
            else if (typeof c.close === 'function') {
                c.close()
            }
        }
        catch (err) {
            //略過
        }
    }
    clients = []
    let fs = closers
    closers = []
    for (let f of fs) {
        try {
            await f()
        }
        catch (err) {
            //略過
        }
    }
}


//useGuard, 於呼叫處之describe內登記: 每案前記基準, 每案後收拾並斷言連線、伺服器與計時器皆回到基準(無殘留)
function useGuard() {
    let base = null
    //beforeEach與afterEach皆為async函數: mocha於hook回傳Promise後才設其逾時計時器(1個Timeout), 故基準先讓出一次微任務再取, 兩處同為1個才能相減
    beforeEach(async function() {
        await null
        base = snapRes()
    })
    afterEach(async function() {
        await cleanAll()
        let t0 = Date.now()
        let over = overBase(snapRes(), base)
        while (over.length > 0 && Date.now() - t0 < 5000) {
            await sleep(20)
            over = overBase(snapRes(), base)
        }
        assert.ok(over.length === 0, `leaked resources: ${over.join(',')} (base ${JSON.stringify(base)}, now ${JSON.stringify(snapRes())})`)
    })
}


//freePort, 取得目前未占用之本機埠(取得後即釋放, 供測試連線被拒用)
async function freePort() {
    let s = net.createServer()
    await new Promise((resolve) => s.listen(0, HOST, resolve))
    let port = s.address().port
    await new Promise((resolve) => s.close(resolve))
    return port
}


function fmtHost(host) {
    return host.includes(':') ? `[${host}]` : host
}


//startServer, 起ws伺服器(含升級要求紀錄); opt.verifyClient、opt.onConnection、opt.wss(WebSocketServer之選項)
async function startServer(opt = {}) {
    let host = opt.host || HOST
    let reqs = []
    let conns = []
    let httpServer = http.createServer((req, res) => {
        res.writeHead(426, { 'content-type': 'text/plain' })
        res.end('upgrade required')
    })
    let wssOpt = { server: httpServer, ...(opt.wss || {}) }
    if (opt.verifyClient) {
        wssOpt.verifyClient = opt.verifyClient
    }
    let wss = new WebSocketServer(wssOpt)
    wss.on('error', () => {})
    httpServer.prependListener('upgrade', (req) => {
        reqs.push({ url: req.url, headers: req.headers })
    })
    wss.on('connection', (ws, req) => {
        ws.on('error', () => {})
        conns.push(ws)
        if (opt.onConnection) {
            opt.onConnection(ws, req)
        }
    })
    await new Promise((resolve) => httpServer.listen(0, host, resolve))
    let port = httpServer.address().port
    let close = async () => {
        for (let c of wss.clients) {
            c.terminate()
        }
        wss.close()
        httpServer.closeAllConnections()
        await new Promise((resolve) => httpServer.close(() => resolve()))
    }
    onCleanup(close)
    return { host, port, url: `ws://${fmtHost(host)}:${port}`, reqs, conns, wss, httpServer, close }
}


//startHttpServer, 起一般http伺服器(不處理升級, 以固定狀態碼回應), 供非預期之HTTP回應
async function startHttpServer(status) {
    let httpServer = http.createServer((req, res) => {
        res.writeHead(status, { 'content-type': 'text/plain' })
        res.end('plain')
    })
    await new Promise((resolve) => httpServer.listen(0, HOST, resolve))
    let port = httpServer.address().port
    let close = async () => {
        httpServer.closeAllConnections()
        await new Promise((resolve) => httpServer.close(() => resolve()))
    }
    onCleanup(close)
    return { port, url: `ws://${HOST}:${port}`, close }
}


//startRawServer, 起TCP伺服器(onSocket(socket)自行處理位元組), 供不回應升級之情境
async function startRawServer(onSocket) {
    let sockets = new Set()
    let server = net.createServer((s) => {
        sockets.add(s)
        s.on('close', () => sockets.delete(s))
        s.on('error', () => {})
        onSocket(s)
    })
    await new Promise((resolve) => server.listen(0, HOST, resolve))
    let port = server.address().port
    let close = async () => {
        for (let s of sockets) {
            s.destroy()
        }
        await new Promise((resolve) => server.close(() => resolve()))
    }
    onCleanup(close)
    return { port, url: `ws://${HOST}:${port}`, sockets, close }
}


//recorder, 事件記錄器: opt為可併入WWebsocketClient之opt之四個回呼; wait(type, n)等第n個該事件(事件同步, 逾時才失敗)
function recorder() {
    let events = []
    let waiters = []
    let check = () => {
        for (let w of waiters.slice()) {
            if (events.filter((e) => e.type === w.type).length >= w.n) {
                waiters.splice(waiters.indexOf(w), 1)
                clearTimeout(w.timer)
                w.resolve()
            }
        }
    }
    let push = (type, ...args) => {
        events.push({ type, args })
        check()
    }
    let r = {
        events,
        opt: {
            open: (...a) => push('open', ...a),
            message: (...a) => push('message', ...a),
            close: (...a) => push('close', ...a),
            error: (...a) => push('error', ...a),
        },
        count: (type) => events.filter((e) => e.type === type).length,
        of: (type) => events.filter((e) => e.type === type),
        wait: (type, n = 1, ms = 8000) => {
            return new Promise((resolve, reject) => {
                let w = { type, n, resolve }
                w.timer = setTimeout(() => {
                    waiters.splice(waiters.indexOf(w), 1)
                    reject(new Error(`timeout waiting for ${type} x${n}; got ${events.map((e) => e.type).join(',')}`))
                }, ms)
                waiters.push(w)
                check()
            })
        },
    }
    return r
}


//quiet, 否定斷言之觀察窗: 於close之後再觀察一小段時間, 供斷言不再有任何事件
async function quiet(ms = 150) {
    await sleep(ms)
}


export { HOST, sleep, snapRes, track, onCleanup, useGuard, freePort, fmtHost, startServer, startHttpServer, startRawServer, recorder, quiet }
