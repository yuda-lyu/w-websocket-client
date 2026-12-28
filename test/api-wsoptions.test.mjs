import assert from 'assert'
import WSC from '../src/WWebsocketClient.mjs'
import { useGuard, track, startServer, startRawServer, recorder, quiet, sleep } from './tools/wsHelper.mjs'


//真ws伺服器(127.0.0.1、port為0): opt.wsOptions確實傳到ws(D4)


describe('api-wsoptions', function() {

    useGuard()

    it('maxPayload: 超量之框使用者端以1009結束(error後close; 1009為用戶端送出、伺服端收到之關閉碼), 未超量或未給(ws預設)時照常收到', async function() {
        let srvCodes = []
        let srv = await startServer({
            onConnection: (ws) => {
                ws.on('close', (c) => srvCodes.push(c))
                ws.on('message', (data) => {
                    ws.send(Buffer.alloc(Number(data.toString()), 7), { binary: true })
                })
            },
        })

        //限制1000位元組: 送2000位元組之框
        let rec = recorder()
        let wsc = track(new WSC({ url: srv.url, wsOptions: { maxPayload: 1000 }, ...rec.opt }))
        await rec.wait('open')
        wsc.send('2000')
        await rec.wait('close')
        await quiet()
        assert.strictEqual(rec.count('message'), 0)
        assert.strictEqual(rec.count('error'), 1)
        assert.strictEqual(rec.count('close'), 1)
        assert.strictEqual(rec.of('error')[0].args[0].code, 'WS_ERR_UNSUPPORTED_MESSAGE_LENGTH')
        assert.strictEqual(rec.of('close')[0].args[0], 1006) //ws於框錯誤後不再解析伺服端回覆, close事件為1006
        assert.deepStrictEqual(srvCodes, [1009])

        //限制1000位元組: 送900位元組之框, 照常收到
        let rec2 = recorder()
        let wsc2 = track(new WSC({ url: srv.url, wsOptions: { maxPayload: 1000 }, ...rec2.opt }))
        await rec2.wait('open')
        wsc2.send('900')
        await rec2.wait('message')
        assert.strictEqual(rec2.of('message')[0].args[0].length, 900)
        wsc2.close()
        await rec2.wait('close')

        //未給wsOptions: 2000位元組之框照常收到(ws預設上限遠大於此)
        let rec3 = recorder()
        let wsc3 = track(new WSC({ url: srv.url, ...rec3.opt }))
        await rec3.wait('open')
        wsc3.send('2000')
        await rec3.wait('message')
        assert.strictEqual(rec3.of('message')[0].args[0].length, 2000)
        assert.strictEqual(rec3.count('error'), 0)
        wsc3.close()
        await rec3.wait('close')
    })

    it('注入Node內建之WebSocket並給wsOptions: 照常連線收發, 不回傳{ error }', async function() {
        let srv = await startServer({
            onConnection: (ws) => {
                ws.on('message', (data) => ws.send(data.toString()))
            },
        })
        let rec = recorder()
        let wsc = new WSC({ url: srv.url, WebSocket: globalThis.WebSocket, wsOptions: { maxPayload: 1000, handshakeTimeout: 5000 }, ...rec.opt })
        assert.ok(wsc instanceof globalThis.WebSocket, JSON.stringify(wsc))
        await rec.wait('open')
        wsc.send('abc')
        await rec.wait('message')
        assert.strictEqual(rec.of('message')[0].args[0], 'abc')
        wsc.close()
        await rec.wait('close')
    })

    it('perMessageDeflate: false時握手不提出壓縮擴充, true與未給時提出(ws預設)', async function() {
        let srv = await startServer()
        let offered = async (wsOptions) => {
            let rec = recorder()
            let opt = { url: srv.url, ...rec.opt }
            if (wsOptions !== undefined) {
                opt.wsOptions = wsOptions
            }
            let wsc = track(new WSC(opt))
            await rec.wait('open')
            let h = srv.reqs[srv.reqs.length - 1].headers['sec-websocket-extensions']
            wsc.close()
            await rec.wait('close')
            return h
        }
        assert.strictEqual(await offered({ perMessageDeflate: false }), undefined)
        assert.ok(/permessage-deflate/.test(await offered({ perMessageDeflate: true })))
        assert.ok(/permessage-deflate/.test(await offered(undefined)))
        assert.ok(/permessage-deflate/.test(await offered({ maxPayload: 1000 })), '只給其他鍵時不影響壓縮預設')
    })

    it('handshakeTimeout: 伺服器不回應升級時逾時(error後close), 逾時前不發任何事件', async function() {
        let srv = await startRawServer(() => {}) //接受連線但從不回應
        let rec = recorder()
        let t0 = Date.now()
        track(new WSC({ url: srv.url, wsOptions: { handshakeTimeout: 300 }, ...rec.opt }))
        await rec.wait('close')
        let dt = Date.now() - t0
        await quiet()
        assert.ok(dt >= 250 && dt < 5000, `elapsed ${dt}`)
        assert.deepStrictEqual(rec.events.map((e) => e.type), ['error', 'close'])
        assert.strictEqual(rec.of('error')[0].args[0].message, 'Opening handshake has timed out')
        assert.strictEqual(rec.of('close')[0].args[0], 1006)
    })

    it('未給handshakeTimeout: 伺服器不回應升級時持續等待(ws預設不逾時), 於觀察窗內無任何事件', async function() {
        let srv = await startRawServer(() => {})
        let rec = recorder()
        let wsc = track(new WSC({ url: srv.url, ...rec.opt }))
        await sleep(1200) //否定斷言之觀察窗, 遠長於上一案之300毫秒
        assert.strictEqual(wsc.readyState, 0)
        assert.deepStrictEqual(rec.events, [])
    })

    it('無效之wsOptions於連線前同步拋錯, 伺服端不會收到任何連線', async function() {
        let srv = await startServer()
        for (let w of [{ maxPayload: 2147483648 }, { maxPayload: 0 }, { handshakeTimeout: -1 }, { perMessageDeflate: {} }, 'x']) {
            assert.throws(() => new WSC({ url: srv.url, wsOptions: w }), /^Error: invalid opt\.wsOptions/)
        }
        assert.strictEqual(srv.reqs.length, 0)
    })

    it('maxPayload為2147483647(32位元整數之上限)時可連線並收發', async function() {
        let srv = await startServer({ onConnection: (ws) => ws.send('hi') })
        let rec = recorder()
        let wsc = track(new WSC({ url: srv.url, wsOptions: { maxPayload: 2147483647 }, ...rec.opt }))
        await rec.wait('message')
        assert.strictEqual(String(rec.of('message')[0].args[0]), 'hi')
        wsc.close()
        await rec.wait('close')
    })

})
