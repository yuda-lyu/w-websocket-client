/* eslint-disable no-new-wrappers */ //包裝物件(new String等)為刻意給之無效輸入
import assert from 'assert'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import WSC from '../src/WWebsocketClient.mjs'
import { makeFakeAttr, makeFakeOn, makeBoom, withBrowserEnv } from './tools/fakeWs.mjs'


//規格(裁示)編號: D1 opt於建立時讀一次且不寫回、D2 url、D3 token、D4 wsOptions、D8 binaryType、D9 注入建構子、D10 回傳值、D11 無console輸出與回顯輸入值


let TAG = '[w-websocket-client WWebsocketClient]'
let MSG_TOKEN = 'invalid opt.token: must be a non-empty well-formed string'
let MSG_URL = 'invalid opt.url: must be a non-empty string'
let MSG_WSOPT = 'invalid opt.wsOptions: must be a plain object'
let MSG_OPT = 'invalid opt: must be a readable object'
let MSG_EXTRA = 'invalid opt.wsOptions: must be an object with only the keys maxPayload, perMessageDeflate and handshakeTimeout, other keys are not passed on, ignored'
let DEF_URL = 'ws://localhost:8080'


function mk(extra = {}) {
    let F = makeFakeAttr()
    let opt = { WebSocket: F.Ctor, ...extra }
    return { F, opt }
}


//tracked, 以存取器給出各鍵之opt, order依序紀錄被讀取之鍵名
function tracked(kv) {
    let order = []
    let opt = {}
    for (let k of Object.keys(kv)) {
        Object.defineProperty(opt, k, {
            enumerable: true,
            get() {
                order.push(k)
                return kv[k]
            },
        })
    }
    return { opt, order }
}


describe('unit-opt', function() {

    beforeEach(function() {
        getOptReader.resetWarned()
    })

    describe('D2/D3 網址與token之組裝', function() {

        it('未給token(undefined、null): 網址原樣交給建構子, 不加斜線與查詢', function() {
            let urls = [
                'ws://h:8080',
                'ws://h:8080/',
                'ws://h:8080/api',
                'ws://h:8080/api/',
                'ws://h:8080/api?a=1&b=%20c',
                'ws://h:8080/?token=mine',
                'ws://[::1]:8080/x',
            ]
            for (let u of urls) {
                for (let t of [undefined, null]) {
                    let { F, opt } = mk({ url: u, token: t })
                    let wsc = new WSC(opt)
                    assert.ok(wsc === F.instances[0], `instance ${u}`)
                    assert.strictEqual(F.instances[0].args.length, 1, `args ${u}`)
                    assert.strictEqual(F.instances[0].args[0], u, `raw ${u}`)
                }
            }
        })

        it('未給url與token: 以預設網址原樣交給建構子', function() {
            let { F, opt } = mk()
            new WSC(opt)
            assert.deepStrictEqual(F.instances[0].args, [DEF_URL])
        })

        it('url為undefined、null: 視為未給, 以預設網址建立, debug時不警告', function() {
            for (let u of [undefined, null]) {
                let msgs = []
                getOptReader.resetWarned()
                let { F, opt } = mk({ url: u, debug: true, funLog: (m) => msgs.push(m) })
                new WSC(opt)
                assert.deepStrictEqual(F.instances[0].args, [DEF_URL])
                assert.deepStrictEqual(msgs, [])
            }
        })

        it('url給了而無效(非字串、空字串、包裝物件、讀取拋錯)同步拋固定詞彙之錯誤, 訊息不含傳入之值, 不改用預設網址, 不建構連線, 不輸出警告', function() {
            let boom = {
                get url() {
                    throw new Error('secret-boom')
                },
            }
            let bads = [123, 0, true, false, '', {}, [], ['ws://x:1'], new String('ws://x:1'), new URL('ws://x:1'), () => 'ws://x:1', Symbol('ws://x:1'), 10n]
            let opts = [...bads.map((u) => ({ url: u })), Object.defineProperties({}, Object.getOwnPropertyDescriptors(boom))]
            for (let o of opts) {
                for (let extra of [{}, { token: 'tk' }]) {
                    let msgs = []
                    getOptReader.resetWarned()
                    let F = makeFakeAttr()
                    let opt = Object.defineProperties({ WebSocket: F.Ctor, debug: true, funLog: (m) => msgs.push(m), ...extra }, Object.getOwnPropertyDescriptors(o))
                    assert.throws(() => new WSC(opt), (err) => {
                        return err instanceof Error && err.message === MSG_URL
                    })
                    assert.strictEqual(F.instances.length, 0)
                    assert.deepStrictEqual(msgs, [])
                }
            }
        })

        it('url無效於瀏覽器環境同樣拋錯, 不建構連線', function() {
            let F = makeFakeAttr()
            assert.throws(() => withBrowserEnv(F.Ctor, () => new WSC({ url: 123 })), (err) => err.message === MSG_URL)
            assert.strictEqual(F.instances.length, 0)
        })

        it('url為非空字串而無法解析或協定不符: 不拋錯, 由建構子決定, 失敗時回傳{ error }', function() {
            for (let u of [' ', 'not a url', 'ftp://h:1']) {
                let B = makeBoom()
                assert.deepStrictEqual(new WSC({ WebSocket: B.Ctor, url: u }), { error: 'can not new MixWS' })
                assert.deepStrictEqual(B.calls, [[u]])
            }
        })

        it('多個嚴格鍵同時無效: 依token、wsOptions、url之順序報第一個', function() {
            let bad = { token: '', wsOptions: 'x', url: '' }
            let cases = [
                [bad, MSG_TOKEN],
                [{ ...bad, token: 'tk' }, MSG_WSOPT],
                [{ ...bad, token: 'tk', wsOptions: {} }, MSG_URL],
            ]
            for (let [o, msg] of cases) {
                let { opt } = mk(o)
                assert.throws(() => new WSC(opt), (err) => err.message === msg, msg)
            }
        })

        it('給token: 網址以URL解析, 保留路徑與既有查詢, 移除既有token參數後附加token', function() {
            //[url, token, 期望之交給建構子之網址]
            let cases = [
                ['ws://h:8080', 'tk', 'ws://h:8080/?token=tk'], //與舊版無路徑時逐字相同
                ['ws://h:8080/', 'tk', 'ws://h:8080/?token=tk'],
                ['ws://h:8080/api', 'tk', 'ws://h:8080/api?token=tk'],
                ['ws://h:8080/api/', 'tk', 'ws://h:8080/api/?token=tk'],
                ['ws://h:8080/api?a=1', 'tk', 'ws://h:8080/api?a=1&token=tk'],
                ['ws://h:8080/api?a=1&token=old&b=2', 'tk', 'ws://h:8080/api?a=1&b=2&token=tk'],
                ['ws://h:8080/?token=old', 'tk', 'ws://h:8080/?token=tk'],
                ['ws://h:8080/?token=a&token=b', 'tk', 'ws://h:8080/?token=tk'],
                ['ws://h:8080/api?t%6Fken=old&a=%20b+c', 'tk', 'ws://h:8080/api?a=%20b+c&token=tk'], //編碼寫法之token鍵亦移除; 其他參數原樣(含字面+)
                ['ws://h:8080/api?TOKEN=up', 'tk', 'ws://h:8080/api?TOKEN=up&token=tk'], //鍵區分大小寫
                ['ws://h:8080/api?a=1&&', 'tk', 'ws://h:8080/api?a=1&token=tk'],
                ['ws://h:8080/api?token', 'tk', 'ws://h:8080/api?token=tk'], //無=之token鍵(伺服端以searchParams見到值為空字串之token)亦移除
                ['ws://h:8080/api?a&token&b', 'tk', 'ws://h:8080/api?a&b&token=tk'], //無=之其他鍵原樣保留
                ['ws://h:8080/api?a', 'tk', 'ws://h:8080/api?a&token=tk'], //僅一個單字元之查詢片段不被丟棄
                ['ws://h:8080/api?=x&a=1', 'tk', 'ws://h:8080/api?=x&a=1&token=tk'], //空鍵(以=起首)不是token, 原樣保留
                ['ws://h:8080/api?token%3Dold&a=1', 'tk', 'ws://h:8080/api?token%3Dold&a=1&token=tk'], //鍵為解碼後之token=old, 不是token, 原樣保留
                ['ws://h:8080/api?to+ken=1&token=old', 'tk', 'ws://h:8080/api?to+ken=1&token=tk'], //鍵解碼為to ken(+為空白), 不是token, 原樣保留
                ['ws://h:8080/?', 'tk', 'ws://h:8080/?token=tk'],
                ['ws://[::1]:8080', 'tk', 'ws://[::1]:8080/?token=tk'],
                ['ws://[::1]:8080/p?x=1', 'tk', 'ws://[::1]:8080/p?x=1&token=tk'],
                ['wss://h', 'tk', 'wss://h/?token=tk'],
                ['ws://u:p@h:8080/x', 'tk', 'ws://u:p@h:8080/x?token=tk'],
                ['ws://localhost:8080', '*', 'ws://localhost:8080/?token=*'], //舊版預設token之寫法
            ]
            for (let [u, t, exp] of cases) {
                let { F, opt } = mk({ url: u, token: t })
                new WSC(opt)
                assert.strictEqual(F.instances[0].args.length, 1)
                assert.strictEqual(F.instances[0].args[0], exp, `${u} + ${t}`)
            }
        })

        it('給token而未給url: 以預設網址組裝', function() {
            let { F, opt } = mk({ token: 'tk' })
            new WSC(opt)
            assert.deepStrictEqual(F.instances[0].args, ['ws://localhost:8080/?token=tk'])
        })

        it('token之編碼為encodeURIComponent(空白為%20而非+, +為%2B)', function() {
            let toks = ['a b', 'a+b', 'a&b=c', 'a#b', '100%', '%41', 'a=b', 'a/b', 'a?b', '中文', '😀', ' ', 'a\nb', '\u0000']
            for (let t of toks) {
                let { F, opt } = mk({ url: 'ws://h:8080', token: t })
                new WSC(opt)
                let got = F.instances[0].args[0]
                assert.strictEqual(got, 'ws://h:8080/?token=' + encodeURIComponent(t), JSON.stringify(t))
                assert.ok(!/\+/.test(got), `no literal plus: ${JSON.stringify(t)}`)
            }
        })

        it('token無效(非字串、空字串、孤立代理碼元、包裝物件)同步拋固定詞彙之錯誤, 訊息不含傳入之值, 不建構連線', function() {
            let bads = [123, 0, true, false, {}, [], '', '\ud800secret', 'secret\udc00', new String('secret'), () => 'secret', Symbol('secret'), 10n]
            for (let b of bads) {
                let { F, opt } = mk({ token: b })
                assert.throws(() => new WSC(opt), (err) => {
                    return err instanceof Error && err.message === MSG_TOKEN
                }, `bad ${typeof b}`)
                assert.strictEqual(F.instances.length, 0)
            }
        })

        it('網址無法解析而給token: 回傳{ error }, 不拋錯, 不含token', function() {
            let { F, opt } = mk({ url: 'not a url', token: 'secret-token-1' })
            let r = new WSC(opt)
            assert.deepStrictEqual(r, { error: 'can not new MixWS' })
            assert.strictEqual(F.instances.length, 0)

            //相對網址(無協定)無法以URL解析: 給token時回傳{ error }(未給token則原樣交給建構子)
            for (let u of ['/ws', '//h:8080/ws', 'ws']) {
                let m = mk({ url: u, token: 'secret-token-1' })
                assert.deepStrictEqual(new WSC(m.opt), { error: 'can not new MixWS' }, u)
                assert.strictEqual(m.F.instances.length, 0)
            }
            let m2 = mk({ url: '/ws' })
            new WSC(m2.opt)
            assert.deepStrictEqual(m2.F.instances[0].args, ['/ws'])
        })

        it('網址含片段而給token: 建構子拒絕, 回傳{ error }', function() {
            //以接近ws之行為: 含#片段者建構子拋錯
            class Strict {
                constructor(u) {
                    if (new URL(u).hash) {
                        throw new SyntaxError('The URL contains a fragment identifier')
                    }
                }
            }
            let r = new WSC({ WebSocket: Strict, url: 'ws://h:8080/x#f', token: 'secret-token-2' })
            assert.deepStrictEqual(r, { error: 'can not new MixWS' })
        })

    })

    describe('D1 opt之讀取', function() {

        it('opt非一般物件(類別實例、陣列、函數、字串、數字、已撤銷之Proxy)而讀token(嚴格)即拋錯, 不建構連線', function() {
            class K {
                constructor() {
                    this.url = 'ws://x:1'
                }
            }
            let p = Proxy.revocable({}, {})
            p.revoke()
            for (let o of [new K(), [], () => {}, 'abc', 5, true, p.proxy]) {
                assert.throws(() => new WSC(o), (err) => err instanceof Error && err.message === MSG_OPT)
            }
        })

        it('opt為undefined、null: 視為未給, 以預設網址建立(瀏覽器環境之注入點為window.WebSocket)', function() {
            for (let o of [undefined, null]) {
                let F = makeFakeAttr()
                let r = withBrowserEnv(F.Ctor, () => new WSC(o))
                assert.ok(r === F.instances[0])
                assert.deepStrictEqual(F.instances[0].args, [DEF_URL])
            }
        })

        it('不改寫呼叫端之opt: 建立與事件觸發前後逐屬性描述子相同; 凍結之opt不拋錯', function() {
            let { F, opt } = mk({ url: 'ws://h:8080', token: 'a b', open() {}, message() {}, close() {}, error() {} })
            let before = Object.getOwnPropertyDescriptors(opt)
            let keysBefore = Reflect.ownKeys(opt)
            new WSC(opt)
            let inst = F.instances[0]
            inst.onopen({})
            inst.onmessage({ data: 'x' })
            inst.onerror({})
            inst.onclose({ code: 1000, reason: '' })
            assert.deepStrictEqual(Reflect.ownKeys(opt), keysBefore)
            assert.deepStrictEqual(Object.getOwnPropertyDescriptors(opt), before)

            //凍結
            let { F: F2, opt: o2 } = mk({ url: 'ws://h:8080' })
            Object.freeze(o2)
            let r = new WSC(o2)
            assert.ok(r === F2.instances[0])
            assert.ok(!('token' in o2))
            assert.strictEqual(o2.url, 'ws://h:8080')

            //未給url與token者, 不被補上預設值
            let { opt: o3 } = mk()
            new WSC(o3)
            assert.ok(!('url' in o3))
            assert.ok(!('token' in o3))
        })

        it('每個鍵只讀一次, 建立後改寫opt之回呼不影響已建立之連線', function() {
            let n = { url: 0, token: 0, open: 0, wsOptions: 0, binaryType: 0 }
            let opened = []
            let opt = { WebSocket: makeFakeAttr().Ctor }
            let F = makeFakeAttr()
            opt.WebSocket = F.Ctor
            let def = (k, v) => {
                Object.defineProperty(opt, k, {
                    enumerable: true,
                    configurable: true,
                    get() {
                        n[k]++
                        return v
                    },
                })
            }
            def('url', 'ws://h:8080')
            def('token', 'tk')
            def('open', () => opened.push('first'))
            def('wsOptions', { maxPayload: 5 })
            def('binaryType', 'arraybuffer')
            new WSC(opt)
            let inst = F.instances[0]
            assert.deepStrictEqual(n, { url: 1, token: 1, open: 1, wsOptions: 1, binaryType: 1 })
            Object.defineProperty(opt, 'open', { value: () => opened.push('second'), configurable: true })
            inst.onopen({})
            inst.onopen({})
            assert.deepStrictEqual(opened, ['first', 'first'])
        })

        it('讀取順序: debug與funLog晚於全部業務鍵, 每鍵恰讀一次; 未宣告之鍵只列鍵名不讀值', function() {
            let F = makeFakeAttr()
            let msgs = []
            let { opt, order } = tracked({
                debug: true,
                funLog: (m) => msgs.push(m),
                nmae: 'x',
                binaryType: 'blob',
                WebSocket: F.Ctor,
                error() {},
                close() {},
                message() {},
                open() {},
                wsOptions: { maxPayload: 5 },
                token: 'tk',
                url: 'ws://h:8080',
            })
            new WSC(opt)
            assert.strictEqual(F.instances.length, 1)
            assert.deepStrictEqual(order.slice(-2), ['debug', 'funLog'])
            assert.deepStrictEqual([...order].sort(), ['WebSocket', 'binaryType', 'close', 'debug', 'error', 'funLog', 'message', 'open', 'token', 'url', 'wsOptions'])
            assert.deepStrictEqual(msgs, [`${TAG} invalid opt.nmae: unknown option, ignored`])
        })

        it('嚴格鍵(token、wsOptions、url)無效而拋錯: 不輸出任何警告, 不讀debug與funLog', function() {
            //其餘各鍵給了會引起警告者: 未宣告之鍵、非函數之回呼、非預期之binaryType、wsOptions白名單外之鍵(WebSocket一律給替身, 不建立真連線)
            let F = makeFakeAttr()
            let noisy = { WebSocket: F.Ctor, nmae: 'x', open: 'x', close: 'x', message: 'x', error: 'x', binaryType: 'x', wsOptions: { headers: {} } }
            let cases = [
                [{ token: '' }, MSG_TOKEN],
                [{ url: '' }, MSG_URL],
                [{ wsOptions: 'x' }, MSG_WSOPT],
                [{ wsOptions: { headers: {}, maxPayload: 0 } }, 'invalid opt.wsOptions.maxPayload: must be an integer from 1 to 2147483647'],
                [{ wsOptions: { headers: {}, perMessageDeflate: 1 } }, 'invalid opt.wsOptions.perMessageDeflate: must be a boolean'],
                [{ wsOptions: { headers: {}, handshakeTimeout: 0 } }, 'invalid opt.wsOptions.handshakeTimeout: must be an integer from 1 to 2147483647'],
            ]
            for (let [bad, msg] of cases) {
                let msgs = []
                getOptReader.resetWarned()
                let { opt, order } = tracked({ debug: true, funLog: (m) => msgs.push(m), ...noisy, ...bad })
                assert.throws(() => new WSC(opt), (err) => err.message === msg, msg)
                assert.deepStrictEqual(msgs, [], msg)
                assert.ok(!order.includes('debug') && !order.includes('funLog'), msg)
            }
            assert.strictEqual(F.instances.length, 0)
        })

        it('嚴格鍵皆有效時之警告依序為: 未宣告之鍵、wsOptions白名單外之鍵、其餘各鍵', function() {
            let msgs = []
            let F = makeFakeAttr()
            new WSC({
                WebSocket: F.Ctor,
                debug: true,
                funLog: (m, info) => msgs.push([m, info.reason, info.key]),
                binaryType: 'x',
                open: 'x',
                wsOptions: { headers: {}, maxPayload: 5 },
                nmae: 'x',
            })
            assert.deepStrictEqual(msgs, [
                [`${TAG} invalid opt.nmae: unknown option, ignored`, 'unknown', 'nmae'],
                [`${TAG} ${MSG_EXTRA}`, 'invalid', 'wsOptions'],
                [`${TAG} invalid opt.open: must be a function, using default none`, 'invalid', 'open'],
                [`${TAG} invalid opt.binaryType: must be one of 'blob', 'arraybuffer', using default null`, 'invalid', 'binaryType'],
            ])
            assert.deepStrictEqual(F.instances[0].args, [DEF_URL, { maxPayload: 5 }])
        })

        it('回呼為非函數: 事件觸發時不拋錯', function() {
            for (let v of ['x', 1, {}, null, true]) {
                let { F, opt } = mk({ open: v, close: v, message: v, error: v })
                new WSC(opt)
                let inst = F.instances[0]
                inst.onopen({})
                inst.onmessage({ data: 'a' })
                inst.onerror({})
                inst.onclose({ code: 1000, reason: '' })
            }
        })

        it('debug: 未宣告之鍵以funLog提示(只含鍵名); 未給debug不輸出', function() {
            let msgs = []
            let { opt } = mk({ debug: true, funLog: (m) => msgs.push(m), nmae: 'x', url: 'ws://h:1' })
            new WSC(opt)
            assert.deepStrictEqual(msgs, [`${TAG} invalid opt.nmae: unknown option, ignored`])

            getOptReader.resetWarned()
            let msgs2 = []
            let { opt: o2 } = mk({ funLog: (m) => msgs2.push(m), nmae: 'x' })
            new WSC(o2)
            assert.deepStrictEqual(msgs2, [])
        })

        it('debug: 回呼與WebSocket給了而非函數以funLog警告(固定詞彙, 不含傳入之值); 有效或未給不警告', function() {
            //各鍵之警告: 說明為'a function', 預設為none(不設回呼; WebSocket依環境取)
            for (let k of ['open', 'close', 'message', 'error', 'WebSocket']) {
                let msgs = []
                getOptReader.resetWarned()
                let F = makeFakeAttr()
                //於瀏覽器環境執行: WebSocket無效時取window.WebSocket(替身), 不建立真連線
                withBrowserEnv(F.Ctor, () => new WSC({ debug: true, funLog: (m) => msgs.push(m), [k]: 'secret-value' }))
                assert.deepStrictEqual(msgs, [`${TAG} invalid opt.${k}: must be a function, using default none`], k)
            }

            //有效(函數)與未給: 不警告
            let msgs2 = []
            getOptReader.resetWarned()
            let { opt } = mk({ debug: true, funLog: (m) => msgs2.push(m), open() {}, close() {}, message() {}, error() {} })
            new WSC(opt)
            new WSC({ ...opt, open: undefined, close: null })
            assert.deepStrictEqual(msgs2, [])
        })

    })

    describe('D4 opt.wsOptions(只在Node端有作用之白名單)', function() {

        it('只轉交給了之鍵; 未給之鍵不傳(用ws之預設); 白名單外之鍵不傳', function() {
            let { F, opt } = mk({ wsOptions: { maxPayload: 1000, perMessageDeflate: false, handshakeTimeout: 500 } })
            new WSC(opt)
            assert.strictEqual(F.instances[0].args.length, 2)
            assert.deepStrictEqual(F.instances[0].args[1], { maxPayload: 1000, perMessageDeflate: false, handshakeTimeout: 500 })

            for (let k of ['maxPayload', 'perMessageDeflate', 'handshakeTimeout']) {
                let v = k === 'perMessageDeflate' ? true : 7
                let { F: F2, opt: o2 } = mk({ wsOptions: { [k]: v } })
                new WSC(o2)
                assert.deepStrictEqual(Object.keys(F2.instances[0].args[1]), [k])
                assert.strictEqual(F2.instances[0].args[1][k], v)
            }

            let { F: F3, opt: o3 } = mk({
                wsOptions: { closeTimeout: 1, headers: { a: 'b' }, origin: 'http://x', agent: {}, createConnection() {}, skipUTF8Validation: true, maxPayload: 9 },
            })
            new WSC(o3)
            assert.deepStrictEqual(F3.instances[0].args[1], { maxPayload: 9 })
        })

        it('未給wsOptions、空物件、null: 建構子只收到網址一個引數', function() {
            for (let w of [undefined, null, {}, { maxPayload: undefined, perMessageDeflate: null }]) {
                let { F, opt } = mk({ wsOptions: w })
                new WSC(opt)
                assert.strictEqual(F.instances[0].args.length, 1)
            }
        })

        it('轉交之物件為新建之一般物件, 不含繼承鍵與__proto__之污染, 不是呼叫端之物件', function() {
            let w = JSON.parse('{"__proto__":{"maxPayload":5},"maxPayload":9}')
            let { F, opt } = mk({ wsOptions: w })
            new WSC(opt)
            let sent = F.instances[0].args[1]
            assert.ok(sent !== w)
            assert.strictEqual(Object.getPrototypeOf(sent), Object.prototype)
            assert.deepStrictEqual(Object.keys(sent), ['maxPayload'])
            assert.strictEqual(sent.maxPayload, 9)
            assert.strictEqual(({}).maxPayload, undefined)
            //無原型之物件亦為一般物件
            let w2 = Object.create(null)
            w2.handshakeTimeout = 3
            let { F: F2, opt: o2 } = mk({ wsOptions: w2 })
            new WSC(o2)
            assert.deepStrictEqual(F2.instances[0].args[1], { handshakeTimeout: 3 })
        })

        it('有效整數: 邊界1與2147483647, 字串型數字依rd.strictInt轉為數值', function() {
            for (let k of ['maxPayload', 'handshakeTimeout']) {
                for (let [v, exp] of [[1, 1], [2147483647, 2147483647], ['1000', 1000], [' 25 ', 25]]) {
                    let { F, opt } = mk({ wsOptions: { [k]: v } })
                    new WSC(opt)
                    assert.strictEqual(F.instances[0].args[1][k], exp, `${k}=${JSON.stringify(v)}`)
                    assert.strictEqual(typeof F.instances[0].args[1][k], 'number')
                }
            }
        })

        it('maxPayload、handshakeTimeout無效(0、負數、小數、超出32位元、非數字、布林)同步拋固定詞彙之錯誤, 不含傳入之值, 不建構連線', function() {
            let bads = [2147483648, 0, -1, 1.5, true, false, '1.5', 'abc', '', '0', '-1', NaN, Infinity, 2 ** 53, {}, [], 5n, new Number(5)]
            for (let k of ['maxPayload', 'handshakeTimeout']) {
                for (let b of bads) {
                    let { F, opt } = mk({ wsOptions: { [k]: b } })
                    assert.throws(() => new WSC(opt), (err) => {
                        return err instanceof Error && err.message === `invalid opt.wsOptions.${k}: must be an integer from 1 to 2147483647`
                    }, `${k}=${typeof b}`)
                    assert.strictEqual(F.instances.length, 0)
                }
            }
        })

        it('perMessageDeflate只收布林(物件形式、數字、字串無效即拋錯)', function() {
            for (let v of [true, false]) {
                let { F, opt } = mk({ wsOptions: { perMessageDeflate: v } })
                new WSC(opt)
                assert.strictEqual(F.instances[0].args[1].perMessageDeflate, v)
            }
            for (let b of [0, 1, 'true', 'false', '', {}, { threshold: 1 }, [], new Boolean(true)]) {
                let { F, opt } = mk({ wsOptions: { perMessageDeflate: b } })
                assert.throws(() => new WSC(opt), (err) => {
                    return err instanceof Error && err.message === 'invalid opt.wsOptions.perMessageDeflate: must be a boolean'
                })
                assert.strictEqual(F.instances.length, 0)
            }
        })

        it('wsOptions本身給了而非一般物件(字串、數字、布林、陣列、函數、類別實例、已撤銷之Proxy)即拋錯', function() {
            class K {
                constructor() {
                    this.maxPayload = 5
                }
            }
            let p = Proxy.revocable({}, {})
            p.revoke()
            for (let b of ['abc', 1, true, [], () => {}, new K(), p.proxy, Object.create({ maxPayload: 5 })]) {
                let { F, opt } = mk({ wsOptions: b })
                assert.throws(() => new WSC(opt), (err) => {
                    return err instanceof Error && err.message === 'invalid opt.wsOptions: must be a plain object'
                })
                assert.strictEqual(F.instances.length, 0)
            }
        })

        it('wsOptions之鍵讀取拋錯(存取器拋錯)視為給了而無效, 拋固定詞彙之錯誤', function() {
            let w = {}
            Object.defineProperty(w, 'maxPayload', {
                enumerable: true,
                get() {
                    throw new Error('secret-boom')
                },
            })
            let { opt } = mk({ wsOptions: w })
            assert.throws(() => new WSC(opt), (err) => {
                return err.message === 'invalid opt.wsOptions.maxPayload: must be an integer from 1 to 2147483647'
            })
        })

        it('注入瀏覽器規範之建構子(原型有addEventListener而無on)者不轉交, debug時警告一次; 有on者照常轉交; 無效仍拋錯', function() {
            let args = []
            class Attr extends EventTarget {
                constructor(...a) {
                    super()
                    args.push(a)
                }
            }
            class Both extends Attr {
                on() {}
            }
            let msgs = []
            let o = { url: 'ws://h:8080', wsOptions: { maxPayload: 9 }, debug: true, funLog: (m) => msgs.push(m) }
            new WSC({ ...o, WebSocket: Attr })
            assert.deepStrictEqual(args.pop(), ['ws://h:8080'])
            assert.deepStrictEqual(msgs, [`${TAG} invalid opt.wsOptions: must be given only with ws or a constructor that takes its options, ignored`])
            new WSC({ ...o, WebSocket: Both })
            assert.deepStrictEqual(args.pop(), ['ws://h:8080', { maxPayload: 9 }])
            new WSC({ ...o, WebSocket: Attr, wsOptions: {} })
            assert.deepStrictEqual(args.pop(), ['ws://h:8080'])
            assert.strictEqual(msgs.length, 1)
            getOptReader.resetWarned() //每鍵每行程只警告一次, 須清除其紀錄才驗得出空物件不警告
            new WSC({ ...o, WebSocket: Attr, wsOptions: {} })
            assert.deepStrictEqual(args.pop(), ['ws://h:8080'])
            assert.strictEqual(msgs.length, 1)
            assert.throws(() => new WSC({ ...o, WebSocket: Attr, wsOptions: { maxPayload: 0 } }), /^Error: invalid opt\.wsOptions\.maxPayload: /)
            //綁定函數: 沒有自有之prototype, 讀到的是父類別者(此處為EventTarget之prototype), 故同樣判得出
            new WSC({ ...o, WebSocket: Attr.bind(null) })
            assert.deepStrictEqual(args.pop(), ['ws://h:8080'])
            //綁定函數而父類別沒有addEventListener者: 判不出, 照常轉交
            let Plain = function(...a) {
                args.push(a)
            }
            Plain.prototype.addEventListener = () => {}
            new WSC({ ...o, WebSocket: Plain.bind(null) })
            assert.deepStrictEqual(args.pop(), ['ws://h:8080', { maxPayload: 9 }])
            //判不出者(工廠函數、原型讀取即拋錯): 照常轉交
            let factory = function(...a) {
                return new Both(...a)
            }
            let sealed = new Proxy(Both, {
                get: (t, k, r) => {
                    if (k === 'prototype' && r === sealed) {
                        throw new Error('no prototype')
                    }
                    return Reflect.get(t, k)
                },
                construct: (t, a) => new Both(...a),
            })
            for (let C of [factory, sealed]) {
                let r = new WSC({ ...o, WebSocket: C })
                assert.ok(r instanceof Both)
                assert.deepStrictEqual(args.pop(), ['ws://h:8080', { maxPayload: 9 }])
            }
        })

        it('白名單外之鍵: debug時以funLog警告一次(不含鍵名與值), 未給debug不警告', function() {
            let msgs = []
            let { opt } = mk({ debug: true, funLog: (m) => msgs.push(m), wsOptions: { closeTimeout: 1, headers: { secret: 'x' }, maxPayload: 9 } })
            new WSC(opt)
            new WSC(opt)
            assert.strictEqual(msgs.length, 1)
            assert.strictEqual(msgs[0], `${TAG} ${MSG_EXTRA}`)
            assert.ok(!/closeTimeout|headers|secret/.test(msgs[0]))

            getOptReader.resetWarned()
            let msgs2 = []
            let { opt: o2 } = mk({ funLog: (m) => msgs2.push(m), wsOptions: { closeTimeout: 1 } })
            new WSC(o2)
            assert.deepStrictEqual(msgs2, [])

            //白名單內之鍵(全部給了且有效)即使debug亦不警告
            getOptReader.resetWarned()
            let msgs3 = []
            let { opt: o3 } = mk({ debug: true, funLog: (m) => msgs3.push(m), wsOptions: { maxPayload: 9, perMessageDeflate: true, handshakeTimeout: 5 } })
            new WSC(o3)
            assert.deepStrictEqual(msgs3, [])
        })

        it('wsOptions內之debug與funLog不讀取、不生效, 警告只依外層之debug與funLog', function() {
            for (let debug of [undefined, true]) {
                getOptReader.resetWarned()
                let outer = []
                let inner = []
                let w = tracked({ debug: true, funLog: (m) => inner.push(m), maxPayload: 9 })
                let { F, opt } = mk({ debug, funLog: (m) => outer.push(m), wsOptions: w.opt })
                new WSC(opt)
                assert.deepStrictEqual(w.order, ['maxPayload'])
                assert.deepStrictEqual(F.instances[0].args[1], { maxPayload: 9 })
                assert.deepStrictEqual(inner, [])
                assert.deepStrictEqual(outer, debug === true ? [`${TAG} ${MSG_EXTRA}`] : [])
            }
        })

        it('瀏覽器環境: 不讀取opt.wsOptions, 白名單外之鍵於debug時亦不警告', function() {
            let msgs = []
            let F = makeFakeAttr()
            let { opt, order } = tracked({ wsOptions: { headers: {} }, debug: true, funLog: (m) => msgs.push(m) })
            withBrowserEnv(F.Ctor, () => new WSC(opt))
            assert.strictEqual(F.instances.length, 1)
            assert.deepStrictEqual(order, ['debug', 'funLog'])
            assert.deepStrictEqual(msgs, [])
        })

        it('瀏覽器環境: wsOptions給了即忽略(不驗證、不拋錯、不轉交)', function() {
            let F = makeFakeAttr()
            let r = withBrowserEnv(F.Ctor, () => new WSC({ wsOptions: { maxPayload: 0, perMessageDeflate: 'x', handshakeTimeout: -1 } }))
            assert.ok(r === F.instances[0])
            assert.strictEqual(F.instances[0].args.length, 1)
            let F2 = makeFakeAttr()
            withBrowserEnv(F2.Ctor, () => new WSC({ wsOptions: 'abc' }))
            assert.strictEqual(F2.instances[0].args.length, 1)
        })

    })

    describe('D8 binaryType、D9 注入建構子、D10 回傳值', function() {

        it('binaryType: 給blob、arraybuffer於屬性接線者設定; 未給或無效不設', function() {
            for (let v of ['blob', 'arraybuffer']) {
                let { F, opt } = mk({ binaryType: v })
                new WSC(opt)
                assert.deepStrictEqual(F.instances[0].sets, [v])
            }
            for (let v of [undefined, null, 'ARRAYBUFFER', 'nodebuffer', 'fragments', 1, true, {}, '']) {
                let { F, opt } = mk({ binaryType: v })
                new WSC(opt)
                assert.deepStrictEqual(F.instances[0].sets, [], `binaryType=${String(v)}`)
            }
        })

        it('binaryType無效且debug時以funLog警告(不含傳入之值)', function() {
            let msgs = []
            let { opt } = mk({ binaryType: 'zzz-secret', debug: true, funLog: (m) => msgs.push(m) })
            new WSC(opt)
            assert.deepStrictEqual(msgs, [`${TAG} invalid opt.binaryType: must be one of 'blob', 'arraybuffer', using default null`])
        })

        it('binaryType於.on接線者(Node型實例)忽略', function() {
            let F = makeFakeOn()
            new WSC({ WebSocket: F.Ctor, binaryType: 'arraybuffer' })
            assert.deepStrictEqual(F.instances[0].sets, [])
        })

        it('注入之建構子優先於環境之預設(含瀏覽器環境之window.WebSocket)', function() {
            let Fw = makeFakeAttr()
            let Fi = makeFakeAttr()
            let r = withBrowserEnv(Fw.Ctor, () => new WSC({ WebSocket: Fi.Ctor }))
            assert.ok(r === Fi.instances[0])
            assert.strictEqual(Fw.instances.length, 0)
        })

        it('WebSocket給了而非函數: 視為未給, 依環境取(瀏覽器環境為window.WebSocket)', function() {
            for (let v of ['x', 1, {}, null, true]) {
                let Fw = makeFakeAttr()
                let r = withBrowserEnv(Fw.Ctor, () => new WSC({ WebSocket: v }))
                assert.ok(r === Fw.instances[0])
            }
        })

        it('建構子拋錯: 回傳{ error: \'can not new MixWS\' }, 不拋錯, 不帶原生錯誤', function() {
            let B = makeBoom()
            let r = new WSC({ WebSocket: B.Ctor, url: 'ws://h:1', token: 'secret-token-3' })
            assert.deepStrictEqual(r, { error: 'can not new MixWS' })
            assert.strictEqual(B.calls.length, 1)
            assert.ok(!JSON.stringify(r).includes('secret'))
            //瀏覽器環境無WebSocket時亦同
            let r2 = withBrowserEnv(undefined, () => new WSC({ url: 'ws://h:1' }))
            assert.deepStrictEqual(r2, { error: 'can not new MixWS' })
        })

        it('同步回傳建構子之實例(非Promise)', function() {
            let { F, opt } = mk({ url: 'ws://h:1' })
            let r = new WSC(opt)
            assert.ok(r === F.instances[0])
            assert.ok(!(r instanceof Promise))
            assert.strictEqual(typeof r.then, 'undefined')
        })

    })

    describe('D11 不輸出console', function() {

        it('建立、事件、失敗路徑皆不呼叫console(debug未開時)', function() {
            let names = ['log', 'info', 'warn', 'error', 'debug', 'trace', 'dir', 'table']
            let saved = {}
            let calls = []
            for (let n of names) {
                saved[n] = console[n]
                console[n] = (...a) => calls.push([n, a])
            }
            try {
                let { F, opt } = mk({ url: 'ws://h:1', token: 'secret-token-4', wsOptions: { closeTimeout: 1, maxPayload: 5 }, binaryType: 'zzz', nmae: 1 })
                new WSC(opt)
                let inst = F.instances[0]
                inst.onopen({})
                inst.onmessage({ data: 'secret-token-4' })
                inst.onerror({ message: 'secret-token-4' })
                inst.onclose({ code: 1006, reason: 'secret-token-4' })
                new WSC({ WebSocket: makeBoom().Ctor, token: 'secret-token-4' })
                let F2 = makeFakeOn()
                new WSC({ WebSocket: F2.Ctor })
                F2.instances[0].emit('error', new Error('secret-token-4'))
                F2.instances[0].emit('close', 1006, Buffer.alloc(0))
            }
            finally {
                for (let n of names) {
                    console[n] = saved[n]
                }
            }
            assert.deepStrictEqual(calls, [])
        })

    })

})
