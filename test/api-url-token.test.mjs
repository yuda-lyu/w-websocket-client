import assert from 'assert'
import WSC from '../src/WWebsocketClient.mjs'
import { useGuard, track, startServer, recorder } from './tools/wsHelper.mjs'
import { getTokenFromUrlStd, getTokenFromUrlComor } from './tools/decodeToken.mjs'


//真ws伺服器(127.0.0.1、port為0): 網址與token之組裝, 伺服端以兩種寫法解碼皆須還原為原token
//  D2 url、D3 token(W5、W18)


let TOKENS = [
    'abc',
    '*',
    'a b',
    ' ',
    '  lead and trail  ',
    'a+b',
    'a+ b',
    'a&b=c',
    'a#b',
    '100%',
    '%41',
    '%',
    'a=b',
    'a/b',
    'a?b',
    '中文token',
    '😀',
    'it\'s',
    'a"b<c>d',
    'a\\b',
    'a\nb',
    '\u0000',
    'token=x&token=y',
    'x'.repeat(2000),
]


//connect, 連線並等到伺服端收到升級要求與用戶端open, 回傳最後一筆升級要求之url
async function connect(srv, opt) {
    let rec = recorder()
    let wsc = track(new WSC({ ...opt, ...rec.opt }))
    assert.ok(!('error' in wsc && typeof wsc.close !== 'function'), 'created')
    await rec.wait('open')
    let reqUrl = srv.reqs[srv.reqs.length - 1].url
    wsc.close()
    await rec.wait('close')
    return reqUrl
}


describe('api-url-token', function() {

    useGuard()

    it('每一種token於兩種解碼寫法皆還原為原token(單一查詢參數, 無路徑之網址)', async function() {
        let srv = await startServer()
        for (let t of TOKENS) {
            let reqUrl = await connect(srv, { url: srv.url, token: t })
            let u = new URL(reqUrl, 'http://x')
            assert.strictEqual(u.pathname, '/', `path ${JSON.stringify(t)}`)
            assert.strictEqual(getTokenFromUrlStd(reqUrl), t, `std ${JSON.stringify(t.slice(0, 20))}`)
            assert.strictEqual(getTokenFromUrlComor(reqUrl), t, `comor ${JSON.stringify(t.slice(0, 20))}`)
            assert.strictEqual(u.searchParams.getAll('token').length, 1)
            assert.ok(!reqUrl.includes('+'), 'no literal plus')
        }
    })

    //[說明, 網址尾段, 期望路徑, 期望其餘查詢(鍵值陣列)]
    let SHAPES = [
        ['含路徑', '/api/v1', '/api/v1', []],
        ['路徑尾端斜線', '/api/', '/api/', []],
        ['根路徑與尾端斜線', '/', '/', []],
        ['既有查詢', '/api?a=1&b=%20x&c=y+z', '/api', [['a', '1'], ['b', ' x'], ['c', 'y z']]],
        ['既有token參數', '/api?a=1&token=old&b=2', '/api', [['a', '1'], ['b', '2']]],
        ['多個既有token參數(含編碼寫法之鍵)', '/?token=o1&t%6Fken=o2&x=1&token=o3', '/', [['x', '1']]],
        ['既有查詢為空', '/p?', '/p', []],
    ]

    for (let [name, tail, path, rest] of SHAPES) {
        it(`網址${name}: 路徑與其他查詢原樣保留, token於兩種解碼寫法皆還原`, async function() {
            let srv = await startServer()
            for (let t of TOKENS) {
                let reqUrl = await connect(srv, { url: srv.url + tail, token: t })
                let u = new URL(reqUrl, 'http://x')
                assert.strictEqual(u.pathname, path, `path ${JSON.stringify(t.slice(0, 20))}`)
                let others = [...u.searchParams.entries()].filter(([k]) => k !== 'token')
                assert.deepStrictEqual(others, rest)
                assert.deepStrictEqual(u.searchParams.getAll('token'), [t])
                assert.strictEqual(getTokenFromUrlStd(reqUrl), t)
                assert.strictEqual(getTokenFromUrlComor(reqUrl), t)
            }
        })
    }

    it('IPv6主機: token於兩種解碼寫法皆還原', async function() {
        let srv
        try {
            srv = await startServer({ host: '::1' })
        }
        catch (err) {
            this.skip() //本機無IPv6回送位址
        }
        for (let t of ['abc', 'a b+c&d', '中文😀']) {
            let reqUrl = await connect(srv, { url: srv.url + '/p?x=1', token: t })
            assert.strictEqual(new URL(reqUrl, 'http://x').pathname, '/p')
            assert.strictEqual(getTokenFromUrlStd(reqUrl), t)
            assert.strictEqual(getTokenFromUrlComor(reqUrl), t)
        }
    })

    it('未給token: 伺服端收到之路徑與查詢與輸入網址相同(不加斜線、不加查詢)', async function() {
        let srv = await startServer()
        let tails = ['', '/', '/api', '/api/', '/api?x=1&y=%20z', '/?token=mine', '/a/b/?x=1']
        for (let tail of tails) {
            for (let t of [undefined, null]) {
                let reqUrl = await connect(srv, { url: srv.url + tail, token: t })
                let expect = new URL(srv.url + tail).pathname + new URL(srv.url + tail).search
                assert.strictEqual(reqUrl, expect, `tail ${tail}`)
            }
        }
        //未給token之網址不被加上預設token
        let r = await connect(srv, { url: srv.url })
        assert.strictEqual(r, '/')
        assert.strictEqual(getTokenFromUrlStd(r), null)
    })

    it('無效token於連線前同步拋錯, 伺服端不會收到任何連線', async function() {
        let srv = await startServer()
        for (let b of [123, '', '\ud800', {}, []]) {
            assert.throws(() => new WSC({ url: srv.url, token: b }), /^Error: invalid opt\.token: must be a non-empty well-formed string$/)
        }
        assert.strictEqual(srv.reqs.length, 0)
    })

    it('網址無法解析或含片段: 回傳{ error }(不拋錯、不含token)', async function() {
        let srv = await startServer()
        for (let u of ['not a url', srv.url + '/x#frag', 'http2://h']) {
            for (let t of [undefined, 'secret-token-5']) {
                let r = new WSC({ url: u, token: t })
                assert.deepStrictEqual(r, { error: 'can not new MixWS' }, `${u} ${t}`)
            }
        }
        assert.strictEqual(srv.reqs.length, 0)
    })

})
