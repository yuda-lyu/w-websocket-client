import WS from 'ws'
import getGlobal from 'wsemi/src/getGlobal.mjs'
import getEnv from 'wsemi/src/getEnv.mjs'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import isfun from 'wsemi/src/isfun.mjs'
import isestr from 'wsemi/src/isestr.mjs'
import isbol from 'wsemi/src/isbol.mjs'
import isPlainObj from 'wsemi/src/isPlainObj.mjs'


//DEF_URL, 預設網址
let DEF_URL = 'ws://localhost:8080'


//WS_KEYS, opt.wsOptions之白名單(只在Node端有作用, 轉交給ws; 其餘之鍵不轉交)
let WS_KEYS = ['maxPayload', 'perMessageDeflate', 'handshakeTimeout']


//INT_MAX, maxPayload與handshakeTimeout之上限: ws以| 0轉為32位元整數(maxPayload超過即溢位為負數而變成不限), 計時值亦不得超過計時器之上限
let INT_MAX = 2147483647


//isEncodable, 須為可經encodeURIComponent編碼之非空字串(含孤立之代理碼元者無法編碼, 會拋URIError)
function isEncodable(v) {
    if (!isestr(v)) {
        return false
    }
    try {
        encodeURIComponent(v)
        return true
    }
    catch (err) {
        return false
    }
}


//joinToken, 於網址附加token參數: 以URL解析, 保留路徑與既有之其他查詢(片段原樣保留, 不改寫), 移除既有之token參數, 再附加token=與encodeURIComponent(token)
//  既有之token參數以URLSearchParams判定(依其解碼規則: %XX解碼、+為空白; 與伺服端以searchParams取值時所見之鍵一致), 不以字面比對; 空片段(連續之&)不保留
//  不用URLSearchParams序列化: 它把空白編成+, 伺服端若把字面之+視為+則解碼結果不同; encodeURIComponent之空白為%20、+為%2B, 兩種解碼寫法皆還原
//  網址無法解析時拋錯(由呼叫端轉為{ error })
function joinToken(url, token) {
    let u = new URL(url)
    let keep = u.search.slice(1).split('&').filter((s) => s !== '' && !new URLSearchParams('?' + s).has('token'))
    keep.push('token=' + encodeURIComponent(token))
    u.search = '?' + keep.join('&')
    return u.href
}


//reasonStr, close之reason轉字串: ws給Buffer(以UTF-8轉字串, 不剝除BOM), 字串原樣, 其餘為空字串
function reasonStr(r) {
    if (typeof r === 'string') {
        return r
    }
    try {
        if (r instanceof ArrayBuffer || ArrayBuffer.isView(r)) {
            return new TextDecoder('utf-8', { ignoreBOM: true }).decode(r)
        }
    }
    catch (err) {
        //略過
    }
    return ''
}


//pick, 自事件物件取值(事件物件非物件時回undefined)
function pick(ev, key) {
    if (ev !== null && typeof ev === 'object') {
        return ev[key]
    }
    return undefined
}


//readWsOptions, 讀opt.wsOptions之白名單(給了才轉交; 給了而無效即拋錯, 訊息為固定詞彙不含傳入之值): 回傳新建之一般物件, 未給任何鍵回傳null
function readWsOptions(rd) {
    let w = rd.strict('wsOptions', undefined, isPlainObj, 'a plain object')
    if (w === undefined) {
        return null
    }

    //白名單外之鍵: debug時警告(不含鍵名與值)
    let extra = false
    try {
        extra = Object.keys(w).some((k) => !WS_KEYS.includes(k))
    }
    catch (err) {
        //讀取拋錯視為無白名單外之鍵(extra維持false)
    }
    if (extra) {
        rd.warn('wsOptions', 'an object with only the keys ' + WS_KEYS.slice(0, -1).join(', ') + ' and ' + WS_KEYS[WS_KEYS.length - 1])
    }

    //以wsOptions自身為opt再讀一次(嚴格), 錯誤訊息補上wsOptions前綴
    let rw = getOptReader('w-websocket-client WWebsocketClient wsOptions', w)
    let withPrefix = (fn) => {
        try {
            return fn()
        }
        catch (err) {
            throw new Error(err.message.replace(/^invalid opt\./, 'invalid opt.wsOptions.'))
        }
    }
    let o = {}
    let maxPayload = withPrefix(() => rw.strictInt('maxPayload', undefined, { min: 1, max: INT_MAX }, 'an integer from 1 to ' + INT_MAX))
    if (maxPayload !== undefined) {
        o.maxPayload = maxPayload
    }
    let perMessageDeflate = withPrefix(() => rw.strict('perMessageDeflate', undefined, isbol, 'a boolean'))
    if (perMessageDeflate !== undefined) {
        o.perMessageDeflate = perMessageDeflate
    }
    let handshakeTimeout = withPrefix(() => rw.strictInt('handshakeTimeout', undefined, { min: 1, max: INT_MAX }, 'an integer from 1 to ' + INT_MAX))
    if (handshakeTimeout !== undefined) {
        o.handshakeTimeout = handshakeTimeout
    }
    return Object.keys(o).length > 0 ? o : null
}


/**
 * 建立WebSocket使用者(Node.js與Browser)端物件
 *
 * opt於建立時以wsemi getOptReader讀一次(只讀其自有屬性, 每鍵只取一次, 不寫回呼叫端之opt; 凍結之opt亦可); 其後改寫opt不影響已建立之連線
 *
 * 一般之鍵給了而無效視為未給, 改用預設(opt.debug為true時以opt.funLog或console.warn提示, 不含傳入之值); 安全與資源相關之鍵(token、wsOptions)給了而無效即同步拋錯(Error, 訊息為固定詞彙不含傳入之值)
 *
 * 網址與token: 未給token時網址原樣交給建構子(不加'/'、不加查詢); 給了token則以URL解析網址(須為含協定之絕對網址, 如ws:、wss:; 相對網址無法解析而回傳{ error }), 保留路徑與既有查詢(查詢中之空片段如'a=1&&b=2'之連續&不保留), 移除既有之token參數後附加token參數(值以encodeURIComponent編碼, 空白為%20、+為%2B); ws+unix:網址不在支援範圍(ws以':'切分socket路徑與請求路徑, 附加之查詢可能併入socket路徑)
 *
 * 事件: error之後不由本函數強制close(), ws與瀏覽器於連線失敗或中斷之各路徑(連線被拒、握手被拒或驗證失敗、框錯誤、超過maxPayload、握手逾時等)皆於error之後接著觸發close且只一次(本套件之測試逐路徑驗證); error與close之回呼皆需自行處理(例如重連); 回呼若拋錯, Node端之事件發射會中斷而可能使其後之事件(如close)未被發射, 回呼內須自行捕捉例外
 *
 * 兩端之資料型別差異: Node端為ws, message之data為Buffer(文字框亦然, 以isBinary區分); 瀏覽器端為原生WebSocket, message之data為字串(文字框)或依opt.binaryType之Blob或ArrayBuffer(二進位框)
 *
 * @param {Object} [opt] 輸入設定參數物件，須為一般物件，給了而非一般物件(陣列、函數、類別實例等)時拋錯(讀token時), 預設{}
 * @param {String} [opt.url='ws://localhost:8080'] 輸入WebSocket伺服器ws網址(ws:或wss:之絕對網址)，須為非空字串，無效(含非字串)改用預設'ws://localhost:8080'
 * @param {String} [opt.token] 輸入使用者認證用token，須為可經encodeURIComponent編碼之非空字串(含孤立代理碼元者無法編碼); 未給(undefined、null)則不附加token參數; 給了而無效拋Error('invalid opt.token: must be a non-empty well-formed string')
 * @param {Function} [opt.open] 輸入監聽open函數，格式為()=>{}，建立時讀一次，非函數視為未給
 * @param {Function} [opt.close] 輸入監聽close函數，格式為(code, reason)=>{}，code為數字之關閉碼(未帶關閉碼為1005，異常結束為1006)，reason為字串(Node端之Buffer以UTF-8轉字串)，建立時讀一次，非函數視為未給
 * @param {Function} [opt.message] 輸入監聽message函數，格式為(data, isBinary)=>{}，isBinary為是否為二進位框(Node端取ws之isBinary，瀏覽器端為資料型別非字串)，data原樣傳出，建立時讀一次，非函數視為未給
 * @param {Function} [opt.error] 輸入監聽error函數，格式為(err)=>{}，Node端為ws之Error，瀏覽器端為error事件物件，建立時讀一次，非函數視為未給; 之後不由本函數強制close()
 * @param {Object} [opt.wsOptions] 輸入轉交給ws之選項(只在Node端有作用，瀏覽器端之WebSocket無此類選項，給了即忽略)，須為一般物件；只轉交白名單maxPayload、perMessageDeflate、handshakeTimeout中給了之鍵(未給之鍵用ws之預設)，白名單外之鍵不轉交(opt.debug為true時警告); 給了而無效拋Error(訊息如'invalid opt.wsOptions.maxPayload: must be an integer from 1 to 2147483647')
 * @param {Number} [opt.wsOptions.maxPayload] 輸入單一訊息大小上限(位元組)，須為1至2147483647之整數(字串型數字依wsemi iseint轉為數值)；ws預設為104857600(100 MiB)，超過即由ws送出1009關閉連線(伺服端所見為1009; 用戶端先error、其後close事件之code為1006); 不收0(ws視為不限)與超過2147483647者(ws以32位元整數處理而溢位變成不限)
 * @param {Boolean} [opt.wsOptions.perMessageDeflate] 輸入是否啟用壓縮擴充，只收布林(物件形式不收)；ws預設為true
 * @param {Number} [opt.wsOptions.handshakeTimeout] 輸入握手逾時毫秒，須為1至2147483647之整數；ws預設不逾時，逾時以Error('Opening handshake has timed out')觸發error並close
 * @param {String} [opt.binaryType] 輸入瀏覽器端WebSocket之binaryType，只收'blob'、'arraybuffer'，未給或無效不設(平台預設為'blob')；只對以屬性接線之實例設定(瀏覽器之原生WebSocket，或注入之無on函數實例)，Node端之ws(以.on接線)忽略
 * @param {Function} [opt.WebSocket] 輸入WebSocket建構子(供注入，例如測試)，須為函數，未給或非函數視為未給，依環境取(瀏覽器端為getGlobal().WebSocket，其餘為ws)
 * @param {Boolean} [opt.debug=false] 輸入是否輸出警告布林值，須恰為true才生效，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數，格式為(msg, { fn, reason, key })=>{}，未給則用console.warn，預設null
 * @returns {Object} 同步回傳WebSocket實例(Node端為ws之WebSocket，瀏覽器端為原生WebSocket，以send、close等收發與關閉)；無法建立(網址無法解析或建構子拋錯，可能因ie11安全性考量而被封鎖)時不拋錯，回傳{ error: 'can not new MixWS' }(不附原生錯誤，因其訊息可能含網址與token)
 * @example
 *
 * import WSC from 'w-websocket-client/dist/w-websocket-client.umd.js'
 *
 * //opt
 * let opt = {
 *     url: 'ws://localhost:8080',
 *     token: '*',
 *     open: function() {
 *         console.log('client: open')
 *
 *         //send(須於open之後, 連線建立前呼叫send會拋錯)
 *         wsc.send('abc')
 *
 *     },
 *     close: function(code, reason) {
 *         console.log('client: close', code, reason)
 *     },
 *     message: function(data, isBinary) {
 *         console.log('client: message', data, isBinary)
 *     },
 *     error: function(err) {
 *         console.log('client: error:', err)
 *     },
 * }
 *
 * //wsc, 同步回傳WebSocket實例, 或{ error }
 * let wsc = new WSC(opt)
 * if (wsc.error) {
 *     console.log('can not create', wsc.error)
 * }
 *
 * //Node端限制訊息大小與握手逾時, 並關閉壓縮
 * let wsc2 = new WSC({
 *     url: 'ws://localhost:8080/api',
 *     token: 'a b+c',
 *     wsOptions: { maxPayload: 1048576, handshakeTimeout: 10000, perMessageDeflate: false },
 * })
 *
 */
function WWebsocketClient(opt) {
    let wsc = null //WebSocket


    //rd, opt於建立時讀取一次, 不寫回呼叫端之opt
    let rd = getOptReader('w-websocket-client WWebsocketClient', opt, {
        known: ['url', 'token', 'open', 'close', 'message', 'error', 'wsOptions', 'binaryType', 'WebSocket'],
    })


    //url, 未給或無效用預設
    let url = rd('url', DEF_URL, isestr, 'a non-empty string', `'${DEF_URL}'`)


    //token, 安全相關(影響網址傳給伺服器之識別): 未給為undefined, 給了而無效即拋錯
    let token = rd.strict('token', undefined, isEncodable, 'a non-empty well-formed string')


    //isBrowser
    let isBrowser = getEnv().isBrowser


    //wsOptions, 只在Node端有作用(瀏覽器端忽略, 不驗證)
    let wsOptions = isBrowser ? null : readWsOptions(rd)


    //回呼, 建立時讀一次
    let cbOpen = rd('open', null, isfun, 'a function', 'none')
    let cbClose = rd('close', null, isfun, 'a function', 'none')
    let cbMessage = rd('message', null, isfun, 'a function', 'none')
    let cbError = rd('error', null, isfun, 'a function', 'none')


    //binaryType, 只收blob與arraybuffer, 未給或無效為null(不設)
    let binaryType = rd.enum('binaryType', null, ['blob', 'arraybuffer'])


    //MixWS, 優先用注入之建構子
    let MixWS = rd('WebSocket', null, isfun, 'a function', 'none')
    if (MixWS === null) {
        if (isBrowser) {
            //於browser時, 不能直接使用window, 因可能會於worker內會沒有window可用, 故得通過getGlobal取得當前頂層物件
            MixWS = getGlobal().WebSocket //use browser websocket
        }
        else {
            //若不是browser則假設為在nodejs, 故改使用ws連線
            MixWS = WS //use nodejs ws
        }
    }


    //WebSocket, 網址傳token參數作為識別使用者; 未給token時網址原樣交給建構子
    try {
        let u = token === undefined ? url : joinToken(url, token)
        wsc = wsOptions === null ? new MixWS(u) : new MixWS(u, wsOptions)
    }
    catch (err) {
        //throw (new Error('can not new MixWS'))
        wsc = null
    }


    //check, 可能因ie11安全性考量而被封鎖
    if (wsc === null) {
        return {
            error: 'can not new MixWS'
        }
    }


    //fOpen
    function fOpen() {
        if (isfun(cbOpen)) {
            cbOpen()
        }
    }


    //fClose
    function fClose(code, reason) {
        if (isfun(cbClose)) {
            cbClose(code, reason)
        }
    }


    //fMessage
    function fMessage(data, isBinary) {
        if (isfun(cbMessage)) {
            cbMessage(data, isBinary)
        }
    }


    //fError, 不強制close(): 連線失敗或中斷時ws與瀏覽器於error之後皆會觸發close
    function fError(err) {
        if (isfun(cbError)) {
            cbError(err)
        }
    }


    //bind, 瀏覽器環境一律以屬性接(含以worker_threads模擬Web Worker並以ws充當WebSocket者); 非瀏覽器環境實例有on函數者以.on接, 否則以屬性接(供以Node測瀏覽器路徑)
    if (isBrowser || !isfun(wsc.on)) {
        if (binaryType !== null) {
            wsc.binaryType = binaryType
        }
        wsc.onopen = function() {
            fOpen()
        }
        wsc.onmessage = function(ev) {
            let data = pick(ev, 'data') //瀏覽器端會被包至data
            fMessage(data, typeof data !== 'string')
        }
        wsc.onclose = function(ev) {
            fClose(pick(ev, 'code'), reasonStr(pick(ev, 'reason')))
        }
        wsc.onerror = function(ev) {
            fError(ev)
        }
    }
    else {
        wsc.on('open', function() {
            fOpen()
        })
        wsc.on('message', function(data, isBinary) {
            fMessage(data, typeof isBinary === 'boolean' ? isBinary : typeof data !== 'string')
        })
        wsc.on('close', function(code, reason) {
            fClose(code, reasonStr(reason))
        })
        wsc.on('error', function(err) {
            fError(err)
        })
    }


    return wsc
}


export default WWebsocketClient
