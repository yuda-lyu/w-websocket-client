import assert from 'assert'
import vm from 'vm'
import WSC from '../src/WWebsocketClient.mjs'
import { makeFakeAttr, makeFakeOn, withBrowserEnv } from './tools/fakeWs.mjs'
import { recorder } from './tools/wsHelper.mjs'


//事件接線與事件參數(以假建構子, 不連網)
//  D5 message(data, isBinary)、D6 close(code, reason)、D7 error不強制close()、D9 事件之接法


//foreignBuffer, 他realm之ArrayBuffer(內容為abc); 先確認其確非本realm者
function foreignBuffer() {
    let ab = vm.runInNewContext('new Uint8Array([97, 98, 99]).buffer')
    assert.ok(!(ab instanceof ArrayBuffer))
    return ab
}


//sharedBuffer, SharedArrayBuffer(內容為abc)
function sharedBuffer() {
    let sab = new SharedArrayBuffer(3)
    new Uint8Array(sab).set([97, 98, 99])
    return sab
}


describe('unit-events', function() {

    describe('屬性接線(瀏覽器環境, 或實例無on函數)', function() {

        function setup(extra = {}) {
            let F = makeFakeAttr()
            let rec = recorder()
            let wsc = new WSC({ WebSocket: F.Ctor, ...rec.opt, ...extra })
            let inst = F.instances[0]
            return { F, rec, wsc, inst }
        }

        it('回傳實例, 且以onopen、onmessage、onclose、onerror接線', function() {
            let { wsc, inst } = setup()
            assert.ok(wsc === inst)
            for (let k of ['onopen', 'onmessage', 'onclose', 'onerror']) {
                assert.strictEqual(typeof inst[k], 'function', k)
            }
        })

        it('open: 呼叫open回呼(無參數)', function() {
            let { rec, inst } = setup()
            inst.onopen({ type: 'open' })
            assert.deepStrictEqual(rec.events, [{ type: 'open', args: [] }])
        })

        it('message: 文字(字串)之isBinary為false, 非字串(ArrayBuffer、TypedArray、Blob)為true, data原樣傳出', function() {
            let { rec, inst } = setup()
            let ab = new ArrayBuffer(3)
            let u8 = new Uint8Array([1, 2, 3])
            let blob = new Blob(['x'])
            inst.onmessage({ data: 'abc' })
            inst.onmessage({ data: ab })
            inst.onmessage({ data: u8 })
            inst.onmessage({ data: blob })
            inst.onmessage({ data: '' })
            let m = rec.of('message').map((e) => e.args)
            assert.strictEqual(m.length, 5)
            assert.deepStrictEqual(m[0], ['abc', false])
            assert.ok(m[1][0] === ab && m[1][1] === true)
            assert.ok(m[2][0] === u8 && m[2][1] === true)
            assert.ok(m[3][0] === blob && m[3][1] === true)
            assert.deepStrictEqual(m[4], ['', false])
        })

        it('close: 帶出ev.code與ev.reason', function() {
            let { rec, inst } = setup()
            inst.onclose({ code: 4001, reason: 'bye 關閉', wasClean: true })
            assert.deepStrictEqual(rec.events, [{ type: 'close', args: [4001, 'bye 關閉'] }])
            inst.onclose({ code: 1006, reason: '' })
            assert.deepStrictEqual(rec.of('close')[1].args, [1006, ''])
        })

        it('close: reason非字串時之處置(ArrayBuffer與TypedArray以UTF-8轉字串; 其餘為空字串), 事件物件缺漏時不拋錯', function() {
            let { rec, inst } = setup()
            inst.onclose({ code: 4002, reason: new Uint8Array(Buffer.from('ab 中')).buffer })
            inst.onclose({ code: 4003, reason: new Uint8Array(Buffer.from('cd')) })
            inst.onclose({ code: 4004, reason: 123 })
            inst.onclose({ code: 4005, reason: null })
            inst.onclose({ code: 4006 })
            inst.onclose(undefined)
            assert.deepStrictEqual(rec.of('close').map((e) => e.args), [
                [4002, 'ab 中'],
                [4003, 'cd'],
                [4004, ''],
                [4005, ''],
                [4006, ''],
                [undefined, ''],
            ])
        })

        it('close: reason為他realm之ArrayBuffer時同樣以UTF-8轉字串; SharedArrayBuffer為空字串', function() {
            let { rec, inst } = setup()
            inst.onclose({ code: 4000, reason: foreignBuffer() })
            inst.onclose({ code: 4001, reason: sharedBuffer() })
            assert.deepStrictEqual(rec.of('close').map((e) => e.args), [[4000, 'abc'], [4001, '']])
        })

        it('error: 由事件之message另建Error, 不交出事件物件, 且不強制呼叫close()', function() {
            let { rec, inst } = setup()
            let ev = { type: 'error', message: 'connect ECONNREFUSED 127.0.0.1:1', target: { url: 'x' }, error: new Error('inner') }
            inst.onerror(ev)
            assert.strictEqual(rec.count('error'), 1)
            assert.strictEqual(rec.of('error')[0].args.length, 1)
            let err = rec.of('error')[0].args[0]
            assert.ok(err instanceof Error)
            assert.strictEqual(err.message, 'connect ECONNREFUSED 127.0.0.1:1')
            assert.deepStrictEqual(Object.getOwnPropertyNames(err).sort(), ['message', 'stack'])
            assert.deepStrictEqual(inst.closes, [])
        })

        it('error: 事件沒有非空字串之message者為固定文字(不經遮罩, 權杖恰為其字樣時亦不變)', function() {
            let { rec, inst } = setup({ url: 'ws://h.example:1/', token: 'WebSocket' })
            let evs = [{ type: 'error' }, { message: '' }, { message: undefined }, { message: 123 }, { message: { a: 1 } }, {}, null, undefined, 'WebSocket']
            for (let ev of evs) {
                inst.onerror(ev)
            }
            assert.deepStrictEqual(rec.of('error').map((e) => [e.args[0] instanceof Error, e.args[0].message]), evs.map(() => [true, 'WebSocket error']))
        })

        it('error: 訊息內之權杖與網址之其他查詢值、帳密皆遮罩, 主機與路徑保留', function() {
            let tok = 'fake token+1/中'
            for (let [url, msg, expected] of [
                ['ws://h.example:1/api?sig=Zx81qLm', (u) => `can not connect ${u} (h.example:1)`, 'can not connect ws://h.example:1/api*** (h.example:1)'],
                ['ws://h.example:1/api?sig=Zx81qLm', () => `sig Zx81qLm token ${tok} ${encodeURIComponent(tok)} end`, 'sig *** token *** *** end'],
                ['ws://user1:pw-secret-1@h.example:1/api', () => 'pw-secret-1 at h.example:1', '*** at h.example:1'],
            ]) {
                let { rec, inst } = setup({ url, token: tok })
                inst.onerror({ message: msg(inst.args[0]) })
                assert.strictEqual(rec.of('error')[0].args[0].message, expected)
            }

            //未給token者, 網址原有之查詢值亦遮; 網址原樣交給建構子, 故含以查詢起首之相對網址(瀏覽器可接受)
            for (let url of ['ws://h.example:1/?k=own-query-token', '?k=own-query-token']) {
                let { rec, inst } = setup({ url })
                inst.onerror({ message: 'x own-query-token y' })
                assert.strictEqual(rec.of('error')[0].args[0].message, 'x *** y')
            }
        })

        it('瀏覽器環境之實例即使有on函數仍以屬性接線(以worker_threads模擬Web Worker者, 文字框須維持字串)', function() {
            let F = makeFakeOn()
            let rec = recorder()
            let wsc = withBrowserEnv(F.Ctor, () => new WSC({ ...rec.opt }))
            let inst = F.instances[0]
            assert.ok(wsc === inst)
            for (let k of ['open', 'message', 'close', 'error']) {
                assert.strictEqual(inst.listenerCount(k), 0, k)
            }
            assert.strictEqual(typeof inst.onmessage, 'function')
            inst.onmessage({ data: 'abc' })
            assert.deepStrictEqual(rec.of('message')[0].args, ['abc', false])
        })

        it('binaryType: 於接線時設定(給blob或arraybuffer), 未給或無效不設', function() {
            let a = setup({ binaryType: 'arraybuffer' })
            assert.deepStrictEqual(a.inst.sets, ['arraybuffer'])
            assert.strictEqual(a.inst.binaryType, 'arraybuffer')
            let b = setup()
            assert.deepStrictEqual(b.inst.sets, [])
            assert.strictEqual(b.inst.binaryType, 'blob')
            let c = setup({ binaryType: 'nodebuffer' })
            assert.deepStrictEqual(c.inst.sets, [])
        })

    })

    describe('.on接線(非瀏覽器環境且實例有on函數)', function() {

        function setup(extra = {}) {
            let F = makeFakeOn()
            let rec = recorder()
            let wsc = new WSC({ WebSocket: F.Ctor, ...rec.opt, ...extra })
            let inst = F.instances[0]
            return { F, rec, wsc, inst }
        }

        it('以.on接線, 不設onopen等屬性', function() {
            let { inst, wsc } = setup()
            assert.ok(wsc === inst)
            for (let k of ['open', 'message', 'close', 'error']) {
                assert.strictEqual(inst.listenerCount(k), 1, k)
            }
            assert.strictEqual(inst.onopen, undefined)
        })

        it('open', function() {
            let { rec, inst } = setup()
            inst.emit('open')
            assert.deepStrictEqual(rec.events, [{ type: 'open', args: [] }])
        })

        it('message: 取ws之(data, isBinary), data原樣(Buffer, 文字框亦然)', function() {
            let { rec, inst } = setup()
            let t = Buffer.from('abc')
            let b = Buffer.from([0, 1, 2])
            inst.emit('message', t, false)
            inst.emit('message', b, true)
            let m = rec.of('message').map((e) => e.args)
            assert.ok(m[0][0] === t && m[0][1] === false)
            assert.ok(m[1][0] === b && m[1][1] === true)
        })

        it('message: 實例未給isBinary時以資料型別判(字串為false, 其餘為true)', function() {
            let { rec, inst } = setup()
            inst.emit('message', 'abc')
            inst.emit('message', Buffer.from('x'))
            assert.deepStrictEqual(rec.of('message').map((e) => e.args[1]), [false, true])
        })

        it('message: 實例給了布林isBinary時以其為準(不依資料型別推得)', function() {
            let { rec, inst } = setup()
            inst.emit('message', 'abc', true)
            inst.emit('message', Buffer.from('x'), false)
            inst.emit('message', 'abc', 'yes') //非布林視為未給: 依資料型別(字串為false)
            assert.deepStrictEqual(rec.of('message').map((e) => e.args[1]), [true, false, false])
        })

        it('close: reason為ArrayBuffer時以UTF-8轉字串(直接之ArrayBuffer與其視圖皆處理)', function() {
            let { rec, inst } = setup()
            inst.emit('close', 4003, new Uint8Array(Buffer.from('ab 中')).buffer)
            inst.emit('close', 4004, new DataView(new Uint8Array(Buffer.from('cd')).buffer))
            assert.deepStrictEqual(rec.of('close').map((e) => e.args), [[4003, 'ab 中'], [4004, 'cd']])
        })

        it('close: reason為他realm之ArrayBuffer時同樣以UTF-8轉字串; SharedArrayBuffer為空字串', function() {
            let { rec, inst } = setup()
            inst.emit('close', 4000, foreignBuffer())
            inst.emit('close', 4001, sharedBuffer())
            assert.deepStrictEqual(rec.of('close').map((e) => e.args), [[4000, 'abc'], [4001, '']])
        })

        it('close: reason(Buffer)以UTF-8轉字串; 空、未給為空字串; 字串原樣', function() {
            let { rec, inst } = setup()
            inst.emit('close', 1000, Buffer.from('正常結束 ok'))
            inst.emit('close', 1006, Buffer.alloc(0))
            inst.emit('close', 1005, undefined)
            inst.emit('close', 4000, '字串')
            inst.emit('close', 4001, new Uint8Array(Buffer.from('u8')))
            inst.emit('close', 4002, Buffer.from('﻿bom'))
            assert.deepStrictEqual(rec.of('close').map((e) => e.args), [
                [1000, '正常結束 ok'],
                [1006, ''],
                [1005, ''],
                [4000, '字串'],
                [4001, 'u8'],
                [4002, '﻿bom'],
            ])
        })

        it('error: 交出ws之Error, 且不強制呼叫close()', function() {
            let { rec, inst } = setup()
            let err = new Error('x')
            inst.emit('error', err)
            assert.strictEqual(rec.count('error'), 1)
            assert.ok(rec.of('error')[0].args[0] === err)
            assert.deepStrictEqual(inst.closes, [])
        })

        it('binaryType: Node型實例忽略', function() {
            let { inst } = setup({ binaryType: 'arraybuffer' })
            assert.deepStrictEqual(inst.sets, [])
        })

        it('未給回呼時事件不拋錯(含error)', function() {
            let F = makeFakeOn()
            new WSC({ WebSocket: F.Ctor })
            let inst = F.instances[0]
            inst.emit('open')
            inst.emit('message', Buffer.from('x'), false)
            inst.emit('error', new Error('x'))
            inst.emit('close', 1000, Buffer.alloc(0))
        })

    })

})
