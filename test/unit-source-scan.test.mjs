import assert from 'assert'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import { scanConsole, scanOptUse } from './tools/scanSrc.mjs'


//原始碼守門(D1、D11): src內不輸出console, 且opt只經getOptReader讀取(不直接讀屬性、不寫回、不當引數轉傳)


let dirSrc = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src')


function srcFiles() {
    return fs.readdirSync(dirSrc).filter((n) => /\.(mjs|js|cjs)$/.test(n)).map((n) => path.join(dirSrc, n))
}


describe('unit-source-scan', function() {

    describe('掃描器自測(盲點寫法皆抓得到)', function() {

        it('scanConsole: 直接呼叫、別名、括號存取、解構、簡寫屬性、CRLF皆抓到; 註解與字串內之字樣不算', function() {
            assert.deepStrictEqual(scanConsole('console.log(1)'), [1])
            assert.deepStrictEqual(scanConsole('const c = console\nc.log(1)'), [1])
            assert.deepStrictEqual(scanConsole('console[\'log\'](1)'), [1])
            assert.deepStrictEqual(scanConsole('let { log } = console'), [1])
            assert.deepStrictEqual(scanConsole('let o = { console }'), [1])
            assert.deepStrictEqual(scanConsole('let a = 1\r\nconsole.warn(2)\r\n'), [2])
            assert.deepStrictEqual(scanConsole('// console.log(1)\n/* console.log(2) */\nlet s = "console.log"'), [])
            assert.deepStrictEqual(scanConsole('let o = { console: 1 }\no.console'), [])
        })

        it('scanOptUse: 讀屬性、寫屬性、括號存取、delete、遞增、當引數轉傳皆抓到; getOptReader之引數、參數宣告不算', function() {
            assert.deepStrictEqual(scanOptUse('function f(opt) { return getOptReader("t", opt) }'), [])
            assert.deepStrictEqual(scanOptUse('function f(opt) { return opt.url }'), [1])
            assert.deepStrictEqual(scanOptUse('function f(opt) {\n opt.url = 1 }'), [2])
            assert.deepStrictEqual(scanOptUse('function f(opt) {\n opt[\'url\'] = 1 }'), [2])
            assert.deepStrictEqual(scanOptUse('function f(opt) {\n delete opt.url }'), [2])
            assert.deepStrictEqual(scanOptUse('function f(opt) {\n opt.n++ }'), [2])
            assert.deepStrictEqual(scanOptUse('function f(opt) {\n Object.assign(opt, {}) }'), [2])
            assert.deepStrictEqual(scanOptUse('function f(opt) {\n let { url } = opt }'), [2])
            assert.deepStrictEqual(scanOptUse('function f(opt) {\r\n let o = { opt }\r\n}'), [2])
            assert.deepStrictEqual(scanOptUse('function f(opt) { return o.opt }'), [])
            assert.deepStrictEqual(scanOptUse('function f(opt) { return "opt.url" /* opt.url */ }'), [])
        })

    })

    describe('src掃描', function() {

        it('掃描範圍非空(src內有.mjs檔)', function() {
            let fns = srcFiles()
            assert.ok(fns.length >= 1, `src files: ${fns.length}`)
            assert.ok(fns.some((f) => f.endsWith('WWebsocketClient.mjs')))
        })

        it('src不含對console之任何引用', function() {
            for (let f of srcFiles()) {
                let lines = scanConsole(fs.readFileSync(f, 'utf8'))
                assert.deepStrictEqual(lines, [], `${path.basename(f)} console at lines ${lines.join(',')}`)
            }
        })

        it('src內opt只作為getOptReader之引數(不直接讀屬性、不寫回、不轉傳)', function() {
            for (let f of srcFiles()) {
                let lines = scanOptUse(fs.readFileSync(f, 'utf8'), 'opt')
                assert.deepStrictEqual(lines, [], `${path.basename(f)} direct opt use at lines ${lines.join(',')}`)
            }
        })

    })

})
