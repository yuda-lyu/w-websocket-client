import { EventEmitter } from 'events'


//假之WebSocket建構子(供opt.WebSocket注入, 不連網): 紀錄建構引數、close呼叫與binaryType之設定


//makeFakeAttr, 無on函數之瀏覽器型實例(以onopen等屬性接線)
function makeFakeAttr() {
    let instances = []
    class FakeAttr {

        constructor(...args) {
            this.args = args
            this.closes = []
            this.sets = []
            this._bt = 'blob'
            instances.push(this)
        }

        get binaryType() {
            return this._bt
        }

        set binaryType(v) {
            this.sets.push(v)
            this._bt = v
        }

        close(...a) {
            this.closes.push(a)
        }

    }
    return { Ctor: FakeAttr, instances }
}


//makeFakeOn, 有on函數之Node型實例(EventEmitter, 以.on接線)
function makeFakeOn() {
    let instances = []
    class FakeOn extends EventEmitter {

        constructor(...args) {
            super()
            this.args = args
            this.closes = []
            this.sets = []
            this._bt = 'nodebuffer'
            instances.push(this)
        }

        get binaryType() {
            return this._bt
        }

        set binaryType(v) {
            this.sets.push(v)
            this._bt = v
        }

        close(...a) {
            this.closes.push(a)
        }

    }
    return { Ctor: FakeOn, instances }
}


//makeBoom, 建構時拋錯之建構子
function makeBoom() {
    let calls = []
    class Boom {

        constructor(...args) {
            calls.push(args)
            throw new Error('boom')
        }

    }
    return { Ctor: Boom, calls }
}


//withBrowserEnv, 於同步函數執行期間模擬瀏覽器環境(window.document存在、window.WebSocket為Fake), 結束即還原
function withBrowserEnv(Fake, fn) {
    let had = Object.prototype.hasOwnProperty.call(globalThis, 'window')
    let old = globalThis.window
    globalThis.window = { document: {}, WebSocket: Fake }
    try {
        return fn()
    }
    finally {
        if (had) {
            globalThis.window = old
        }
        else {
            delete globalThis.window
        }
    }
}


export { makeFakeAttr, makeFakeOn, makeBoom, withBrowserEnv }
