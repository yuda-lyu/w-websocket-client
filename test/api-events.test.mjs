import assert from 'assert'
import { inspect } from 'util'
import WebSocket from 'ws'
import WSC from '../src/WWebsocketClient.mjs'
import { useGuard, track, startServer, startHttpServer, startRawServer, freePort, recorder, quiet } from './tools/wsHelper.mjs'
import { withBrowserEnv } from './tools/fakeWs.mjs'


//真ws伺服器(127.0.0.1、port為0): 事件參數與error後必有close(D5、D6、D7、D9、D10)


let TOKEN = 'secret-token-xyz'


//types, 事件類型之順序
function types(rec) {
    return rec.events.map((e) => e.type)
}


//noLeak, 錯誤與其屬性不含token(連線被拒、握手失敗等路徑之錯誤訊息不得帶出網址)
function noLeak(err) {
    let s = String(err.message) + String(err.stack)
    for (let k of Object.getOwnPropertyNames(err)) {
        try {
            s += String(err[k])
        }
        catch (e) {
            //略過
        }
    }
    assert.ok(!s.includes(TOKEN), 'error carries token')
}


describe('api-events', function() {

    useGuard()

    describe('D5 message(data, isBinary)', function() {

        it('文字框: isBinary為false(Node端data為Buffer); 二進位框: isBinary為true', async function() {
            let srv = await startServer({
                onConnection: (ws) => {
                    ws.send('abc 文字')
                    ws.send(Buffer.from([1, 2, 3]), { binary: true })
                },
            })
            let rec = recorder()
            track(new WSC({ url: srv.url, ...rec.opt }))
            await rec.wait('message', 2)
            let m = rec.of('message').map((e) => e.args)
            assert.ok(Buffer.isBuffer(m[0][0]) && m[0][0].toString() === 'abc 文字' && m[0][1] === false)
            assert.ok(Buffer.isBuffer(m[1][0]) && m[1][0].equals(Buffer.from([1, 2, 3])) && m[1][1] === true)
        })

        it('Node端忽略binaryType(data仍為Buffer)', async function() {
            let srv = await startServer({ onConnection: (ws) => ws.send(Buffer.from([9]), { binary: true }) })
            let rec = recorder()
            let wsc = track(new WSC({ url: srv.url, binaryType: 'arraybuffer', ...rec.opt }))
            await rec.wait('message')
            assert.ok(Buffer.isBuffer(rec.of('message')[0].args[0]))
            assert.notStrictEqual(wsc.binaryType, 'arraybuffer')
        })

    })

    describe('D6 close(code, reason)', function() {

        it('伺服端關閉: 帶出code與reason(UTF-8字串)', async function() {
            let srv = await startServer({ onConnection: (ws) => ws.close(4001, 'bye 關閉') })
            let rec = recorder()
            track(new WSC({ url: srv.url, ...rec.opt }))
            await rec.wait('close')
            await quiet()
            assert.deepStrictEqual(types(rec), ['open', 'close'])
            assert.deepStrictEqual(rec.of('close')[0].args, [4001, 'bye 關閉'])
        })

        it('用戶端關閉: code與reason經伺服端回應後帶出; 不給參數為1005與空字串', async function() {
            let srv = await startServer()
            let rec = recorder()
            let wsc = track(new WSC({ url: srv.url, ...rec.opt }))
            await rec.wait('open')
            wsc.close(1000, '結束')
            await rec.wait('close')
            assert.deepStrictEqual(rec.of('close')[0].args, [1000, '結束'])

            let rec2 = recorder()
            let wsc2 = track(new WSC({ url: srv.url, ...rec2.opt }))
            await rec2.wait('open')
            wsc2.close()
            await rec2.wait('close')
            assert.deepStrictEqual(rec2.of('close')[0].args, [1005, ''])
        })

    })

    describe('D7 error之後必有close且只一次(不強制close())', function() {

        //各路徑: prep(ctx)回傳連線網址; isErr檢查error; close為用戶端close事件之code(ws於連線失敗與框錯誤時皆為1006, 框錯誤時用戶端自行送出之關閉碼由伺服端收到, 記於srvCode); open為是否先觸發open
        let PATHS = [
            {
                name: '連線被拒',
                prep: async () => `ws://127.0.0.1:${await freePort()}`,
                isErr: (e) => e.code === 'ECONNREFUSED',
                close: 1006,
                open: false,
                srvCode: null,
            },
            {
                name: '握手被伺服端verifyClient拒絕(401)',
                //eslint-disable-next-line n/no-callback-literal
                prep: async () => (await startServer({ verifyClient: (info, cb) => cb(false, 401, 'Unauthorized') })).url,
                isErr: (e) => e.message === 'Unexpected server response: 401',
                close: 1006,
                open: false,
                srvCode: null,
            },
            {
                name: '非預期之HTTP回應(200)',
                prep: async () => (await startHttpServer(200)).url,
                isErr: (e) => e.message === 'Unexpected server response: 200',
                close: 1006,
                open: false,
                srvCode: null,
            },
            {
                name: '伺服端送出帶遮罩之框(1002)',
                prep: async (ctx) => (await startServer({
                    onConnection: (ws) => {
                        ws.on('close', (c) => ctx.srvCodes.push(c))
                        ws._socket.write(Buffer.from([0x81, 0x83, 1, 2, 3, 4, 0x61 ^ 1, 0x62 ^ 2, 0x63 ^ 3]))
                    },
                })).url,
                isErr: (e) => e.code === 'WS_ERR_UNEXPECTED_MASK',
                close: 1006,
                open: true,
                srvCode: 1002,
            },
            {
                name: '超過maxPayload(1009)',
                prep: async (ctx) => (await startServer({
                    onConnection: (ws) => {
                        ws.on('close', (c) => ctx.srvCodes.push(c))
                        ws.send(Buffer.alloc(2000, 1), { binary: true })
                    },
                })).url,
                isErr: (e) => e.code === 'WS_ERR_UNSUPPORTED_MESSAGE_LENGTH',
                close: 1006,
                open: true,
                srvCode: 1009,
                wsOptions: { maxPayload: 1000 },
            },
            {
                name: '無效UTF-8文字框(1007)',
                prep: async (ctx) => (await startServer({
                    onConnection: (ws) => {
                        ws.on('close', (c) => ctx.srvCodes.push(c))
                        ws._socket.write(Buffer.from([0x81, 0x02, 0xc3, 0x28]))
                    },
                })).url,
                isErr: (e) => e.code === 'WS_ERR_INVALID_UTF8',
                close: 1006,
                open: true,
                srvCode: 1007,
            },
            {
                name: 'handshakeTimeout逾時',
                prep: async () => (await startRawServer(() => {})).url,
                isErr: (e) => e.message === 'Opening handshake has timed out',
                close: 1006,
                open: false,
                srvCode: null,
                wsOptions: { handshakeTimeout: 300 },
            },

            //以下為外審補充之其餘ws錯誤出口(同一斷言: error恰1次、close恰1次、error在前、錯誤不含token)
            {
                name: '非預期之HTTP回應(302, 未跟隨重導向)',
                prep: async () => (await startHttpServer(302)).url,
                isErr: (e) => e.message === 'Unexpected server response: 302',
                close: 1006,
                open: false,
                srvCode: null,
            },
            {
                name: '握手驗證失敗(Sec-WebSocket-Accept無效)',
                prep: async () => (await startRawServer((s) => {
                    s.once('data', () => s.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: AAAAAAAAAAAAAAAAAAAAAAAAAAA=\r\n\r\n'))
                })).url,
                isErr: (e) => e.message === 'Invalid Sec-WebSocket-Accept header',
                close: 1006,
                open: false,
                srvCode: null,
            },
            {
                name: '伺服端送出保留之opcode(1002)',
                prep: async (ctx) => (await startServer({
                    onConnection: (ws) => {
                        ws.on('close', (c) => ctx.srvCodes.push(c))
                        ws._socket.write(Buffer.from([0x83, 0x00]))
                    },
                })).url,
                isErr: (e) => e.code === 'WS_ERR_INVALID_OPCODE',
                close: 1006,
                open: true,
                srvCode: 1002,
            },
            {
                name: '伺服端送出未協商之RSV1(1002)',
                prep: async (ctx) => (await startServer({
                    onConnection: (ws) => {
                        ws.on('close', (c) => ctx.srvCodes.push(c))
                        ws._socket.write(Buffer.from([0xc1, 0x00]))
                    },
                })).url,
                isErr: (e) => e.code === 'WS_ERR_UNEXPECTED_RSV_1',
                close: 1006,
                open: true,
                srvCode: 1002,
            },
            {
                name: '伺服端送出無效之關閉碼(1002)',
                prep: async (ctx) => (await startServer({
                    onConnection: (ws) => {
                        ws.on('close', (c) => ctx.srvCodes.push(c))
                        ws._socket.write(Buffer.from([0x88, 0x02, 0x03, 0xed]))
                    },
                })).url,
                isErr: (e) => e.code === 'WS_ERR_INVALID_CLOSE_CODE',
                close: 1006,
                open: true,
                srvCode: 1002,
            },
            {
                name: '伺服端送出過長之控制框(1002)',
                prep: async (ctx) => (await startServer({
                    onConnection: (ws) => {
                        ws.on('close', (c) => ctx.srvCodes.push(c))
                        ws._socket.write(Buffer.from([0x89, 0x7e, 0x00, 0x7e]))
                    },
                })).url,
                isErr: (e) => e.code === 'WS_ERR_INVALID_CONTROL_PAYLOAD_LENGTH',
                close: 1006,
                open: true,
                srvCode: 1002,
            },
        ]

        for (let p of PATHS) {
            it(`${p.name}: error恰1次、close恰1次(error在前), close帶code與reason, 錯誤不含token`, async function() {
                let ctx = { srvCodes: [] }
                let url = await p.prep(ctx)
                let rec = recorder()
                let opt = { url, token: TOKEN, ...rec.opt }
                if (p.wsOptions) {
                    opt.wsOptions = p.wsOptions
                }
                let wsc = track(new WSC(opt))
                assert.ok(typeof wsc.close === 'function')
                await rec.wait('close')
                await quiet(200) //否定斷言之觀察窗: close之後不再有任何事件
                assert.deepStrictEqual(types(rec), p.open ? ['open', 'error', 'close'] : ['error', 'close'])
                let err = rec.of('error')[0].args[0]
                assert.ok(err instanceof Error)
                assert.ok(p.isErr(err), `error: ${err.code} ${err.message}`)
                noLeak(err)
                let cargs = rec.of('close')[0].args
                assert.strictEqual(cargs.length, 2)
                assert.strictEqual(cargs[0], p.close)
                assert.strictEqual(typeof cargs[1], 'string')
                //框錯誤: 關閉碼由ws自行送出(非本套件呼叫close()), 伺服端收到
                assert.deepStrictEqual(ctx.srvCodes, p.srvCode === null ? [] : [p.srvCode])
            })
        }

        it('連線建立後伺服端直接中斷socket: 不發error, close恰1次(1006)', async function() {
            let sws = null
            let srv = await startServer({
                onConnection: (ws) => {
                    sws = ws
                },
            })
            let rec = recorder()
            track(new WSC({ url: srv.url, token: TOKEN, ...rec.opt }))
            await rec.wait('open')
            sws._socket.destroy()
            await rec.wait('close')
            await quiet(200)
            assert.deepStrictEqual(types(rec), ['open', 'close'])
            assert.strictEqual(rec.of('close')[0].args[0], 1006)
        })

        it('error回呼之後本套件不自行呼叫close(): 未升級完成之連線於error時readyState已為CLOSING', async function() {
            let port = await freePort()
            let calls = []
            let rec = recorder()
            let wsc = track(new WSC({ url: `ws://127.0.0.1:${port}`, ...rec.opt }))
            let origClose = wsc.close.bind(wsc)
            wsc.close = (...a) => {
                calls.push(a)
                return origClose(...a)
            }
            await rec.wait('close')
            await quiet()
            assert.deepStrictEqual(calls, [])
            assert.deepStrictEqual(types(rec), ['error', 'close'])
        })

    })

    describe('R12 opt.error收到之錯誤', function() {

        //CLIENTS, 三種建立方式: Node端之ws以.on接; 以屬性接者為瀏覽器環境(以ws充當WebSocket, 其事件物件之target帶網址)與Node內建之WebSocket
        let CLIENTS = [
            ['以.on接(ws)', (opt) => new WSC(opt)],
            ['以屬性接(瀏覽器環境)', (opt) => withBrowserEnv(WebSocket, () => new WSC(opt))],
            ['以屬性接(Node內建之WebSocket)', (opt) => new WSC({ ...opt, WebSocket: globalThis.WebSocket })],
        ]

        //SITUATIONS, 連線失敗之情境: 建立該情境而回傳網址; msg為ws之訊息
        let SITUATIONS = [
            {
                name: '連線被拒',
                url: async () => `ws://127.0.0.1:${await freePort()}`,
                msg: (url) => `connect ECONNREFUSED ${url.slice('ws://'.length)}`,
            },
            {
                name: '握手401',
                url: async () => (await startServer({ verifyClient: () => false })).url,
                msg: () => 'Unexpected server response: 401',
            },
        ]

        for (let s of SITUATIONS) {
            for (let [name, make] of CLIENTS) {
                it(`${s.name}, ${name}: 恰一個Error, 印出、序列化、訊息與堆疊皆不含權杖`, async function() {
                    let url = await s.url()
                    let rec = recorder()
                    let wsc = track(make({ url, token: TOKEN, ...rec.opt }))
                    await rec.wait('close')
                    assert.ok(wsc.url.includes(TOKEN)) //對照: 連線網址確含權杖
                    assert.strictEqual(rec.count('error'), 1)
                    let err = rec.of('error')[0].args[0]
                    assert.ok(err instanceof Error)
                    for (let [k, v] of Object.entries({
                        inspect: inspect(err, { depth: 8, showHidden: true }),
                        json: JSON.stringify(err),
                        message: err.message,
                        stack: err.stack,
                    })) {
                        assert.strictEqual(typeof v, 'string', k)
                        assert.ok(!v.includes(TOKEN), `${k} carries token`)
                    }
                    if (wsc instanceof WebSocket) {
                        assert.strictEqual(err.message, s.msg(url)) //主機與埠保留
                    }
                    else {
                        assert.ok(err.message !== '')
                    }
                })
            }
        }

    })

    describe('D9/D10 建構子與回傳值', function() {

        it('預設(非瀏覽器環境)回傳ws之WebSocket實例', async function() {
            let srv = await startServer()
            let rec = recorder()
            let wsc = track(new WSC({ url: srv.url, ...rec.opt }))
            assert.ok(wsc instanceof WebSocket)
            await rec.wait('open')
        })

        it('opt.WebSocket給了而非函數: 視為未給, 仍用ws', async function() {
            let srv = await startServer()
            for (let v of ['x', 1, {}, null]) {
                let rec = recorder()
                let wsc = track(new WSC({ url: srv.url, WebSocket: v, ...rec.opt }))
                assert.ok(wsc instanceof WebSocket)
                await rec.wait('open')
            }
        })

        it('url無法解析: 回傳{ error }且不拋錯', function() {
            assert.deepStrictEqual(new WSC({ url: 'not a url' }), { error: 'can not new MixWS' })
        })

        it('不改寫呼叫端之opt(真連線)', async function() {
            let srv = await startServer()
            let rec = recorder()
            let opt = Object.freeze({ url: srv.url, token: 'a b', wsOptions: Object.freeze({ maxPayload: 1000 }), ...rec.opt })
            let before = Object.getOwnPropertyDescriptors(opt)
            track(new WSC(opt))
            await rec.wait('open')
            assert.deepStrictEqual(Object.getOwnPropertyDescriptors(opt), before)
        })

    })

})
