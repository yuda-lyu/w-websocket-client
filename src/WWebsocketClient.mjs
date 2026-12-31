import WS from 'ws'
import getGlobal from 'wsemi/src/getGlobal.mjs'
import getEnv from 'wsemi/src/getEnv.mjs'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import isfun from 'wsemi/src/isfun.mjs'
import isestr from 'wsemi/src/isestr.mjs'
import chkOrmStr from 'wsemi/src/chkOrmStr.mjs'
import isab from 'wsemi/src/isab.mjs'
import isbol from 'wsemi/src/isbol.mjs'
import isPlainObj from 'wsemi/src/isPlainObj.mjs'
import getDiagSecrets from 'wsemi/src/getDiagSecrets.mjs'
import maskDiagErr from 'wsemi/src/maskDiagErr.mjs'


//DEF_URL, 預設網址
let DEF_URL = 'ws://localhost:8080'


//KEYS_STRICT, opt之嚴格鍵: 給了而無效即同步拋錯
let KEYS_STRICT = ['token', 'wsOptions', 'url']


//KEYS_LOOSE, opt之一般鍵: 給了而無效視為未給; 於opt.debug與opt.funLog之前讀取, 新增opt之鍵須列入本清單或KEYS_STRICT
let KEYS_LOOSE = ['open', 'close', 'message', 'error', 'binaryType', 'WebSocket']


//WS_KEYS, opt.wsOptions之白名單(只在Node端有作用, 轉交給ws; 其餘之鍵不轉交)
let WS_KEYS = ['maxPayload', 'perMessageDeflate', 'handshakeTimeout']


//INT_MAX, maxPayload與handshakeTimeout之上限: ws以| 0轉為32位元整數(maxPayload超過即溢位為負數而變成不限), 計時值亦不得超過計時器之上限
let INT_MAX = 2147483647


//MSG_ERROR, error事件沒有訊息時(瀏覽器不提供原因)之固定文字
let MSG_ERROR = 'WebSocket error'


//isEncodable, 須為可經encodeURIComponent編碼之非空字串(含孤立之代理碼元者無法編碼, 會拋URIError)
function isEncodable(v) {
    return isestr(v) && chkOrmStr(v, { nul: false }) === null
}


//isAttrCtor, 建構子是否為瀏覽器規範之WebSocket(如Node內建者): 原型有addEventListener而無on; 其第2參數為protocols, 不收ws之選項
function isAttrCtor(C) {
    try {
        return isfun(C.prototype.addEventListener) && !isfun(C.prototype.on)
    }
    catch (err) {
        return false
    }
}


//joinToken, 於網址附加token參數: 以URL解析, 保留路徑與既有之其他查詢(片段原樣保留, 不改寫), 移除既有之token參數, 再附加token=與encodeURIComponent(token), 其後依URL規範另把'轉為%27(解碼後相同)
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


//reasonStr, close之reason轉字串: ws給Buffer(以UTF-8轉字串, 不剝除BOM), 字串原樣, ArrayBuffer與其視圖同Buffer(不限本realm者), 其餘(含SharedArrayBuffer)為空字串
function reasonStr(r) {
    if (typeof r === 'string') {
        return r
    }
    try {
        if (isab(r) || ArrayBuffer.isView(r)) {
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


//getUrlSecrets, 由連線網址導出遮罩清單, 每個查詢值(含token)皆視為秘密; 沒有帳密者只給查詢部分: 給整串時wsemi把主機亦列為秘密, 訊息內之主機會一併遮去
function getUrlSecrets(url) {
    let i = url.indexOf('?')
    let query = i >= 0 ? url.slice(i) : ''
    return getDiagSecrets({ urls: url.includes('@') ? url : query }, { queryValues: 'all' })
}


//genErrFromEvent, 由error事件之message另建遮罩後之Error: 事件物件之target可取得含token之網址, 不可交給使用端; 沒有訊息者為固定文字(套件自身之詞彙, 不經遮罩)
function genErrFromEvent(ev, url) {
    let msg = pick(ev, 'message')
    if (!isestr(msg)) {
        return new Error(MSG_ERROR)
    }
    return maskDiagErr(new Error(msg), getUrlSecrets(url))
}


//readWsOptions, 讀opt.wsOptions之白名單(給了才轉交; 給了而無效即拋錯, 訊息為固定詞彙不含傳入之值): 回傳{ wsOptions, extra }, wsOptions為新建之一般物件(未給任何鍵為null), extra為是否有白名單外之鍵(由呼叫端於嚴格鍵皆有效後才警告)
function readWsOptions(rds) {
    let w = rds.strict('wsOptions', undefined, isPlainObj, 'a plain object')
    if (w === undefined) {
        return { wsOptions: null, extra: false }
    }

    //extra, 是否有白名單外之鍵
    let extra = false
    try {
        extra = Object.keys(w).some((k) => !WS_KEYS.includes(k))
    }
    catch (err) {
        //讀取拋錯視為無白名單外之鍵(extra維持false)
    }

    //以wsOptions自身為opt再讀一次(嚴格), 錯誤訊息補上wsOptions前綴; nested使wsOptions內之debug與funLog不被讀取
    let rw = getOptReader('w-websocket-client WWebsocketClient wsOptions', w, { nested: true })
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
    return { wsOptions: Object.keys(o).length > 0 ? o : null, extra }
}


/**
 * 建立WebSocket使用者(Node.js與Browser)端物件
 *
 * opt於建立時以wsemi getOptReader讀一次(只讀其自有屬性, 每鍵只取一次, 不寫回呼叫端之opt; 凍結之opt亦可); 其後改寫opt不影響已建立之連線
 *
 * token、wsOptions、url給了而無效即同步拋錯(Error, 訊息為固定詞彙不含傳入之值), 依此順序檢查而報第一個, 先於建立連線與任何警告; 其餘各鍵給了而無效視為未給, 改用預設(opt.debug為true時以opt.funLog或console.warn提示, 不含傳入之值). opt.debug與opt.funLog於其餘各鍵之後才讀取
 *
 * 網址與token: 未給token時網址原樣交給建構子(不加'/'、不加查詢); 給了token則以URL解析網址(須為含協定之絕對網址, 如ws:、wss:; 相對網址無法解析而回傳{ error }), 保留路徑與既有查詢(查詢中之空片段如'a=1&&b=2'之連續&不保留), 移除既有之token參數後附加token參數(值以encodeURIComponent編碼, 空白為%20、+為%2B, 另依URL規範把'轉為%27); ws+unix:網址不在支援範圍(ws以':'切分socket路徑與請求路徑, 附加之查詢可能併入socket路徑)
 *
 * 事件: error之後不由本函數強制close(), ws與瀏覽器於連線失敗或中斷之各路徑(連線被拒、握手被拒或驗證失敗、框錯誤、超過maxPayload、握手逾時等)皆於error之後接著觸發close且只一次(本套件之測試逐路徑驗證); error與close之回呼皆需自行處理(例如重連); 回呼若拋錯, Node端之事件發射會中斷而可能使其後之事件(如close)未被發射, 回呼內須自行捕捉例外
 *
 * 兩端之資料型別差異: Node端為ws, message之data為Buffer(文字框亦然, 以isBinary區分); 瀏覽器端為原生WebSocket, message之data為字串(文字框)或依opt.binaryType之Blob或ArrayBuffer(二進位框)
 *
 * @param {Object} [opt] 輸入設定參數物件，須為一般物件，給了而非一般物件(陣列、函數、類別實例等)時拋Error('invalid opt: must be a readable object'), 預設{}
 * @param {String} [opt.url='ws://localhost:8080'] 輸入WebSocket伺服器ws網址(ws:或wss:之絕對網址)，須為非空字串；未給(undefined、null)用預設'ws://localhost:8080'；給了而無效(非字串、空字串)拋Error('invalid opt.url: must be a non-empty string')，不改用預設；為非空字串而無法解析或協定不符者不拋錯，由建構子決定，失敗時回傳{ error }(見回傳值)
 * @param {String} [opt.token] 輸入使用者認證用token，須為可經encodeURIComponent編碼之非空字串(含孤立代理碼元者無法編碼); 未給(undefined、null)則不附加token參數; 給了而無效拋Error('invalid opt.token: must be a non-empty well-formed string')
 * @param {Function} [opt.open] 輸入監聽open函數，格式為()=>{}，建立時讀一次，非函數視為未給
 * @param {Function} [opt.close] 輸入監聽close函數，格式為(code, reason)=>{}，code為數字之關閉碼(未帶關閉碼為1005，異常結束為1006)，reason為字串(Node端之Buffer以UTF-8轉字串)，建立時讀一次，非函數視為未給
 * @param {Function} [opt.message] 輸入監聽message函數，格式為(data, isBinary)=>{}，isBinary為是否為二進位框(Node端取ws之isBinary，瀏覽器端為資料型別非字串)，data原樣傳出，建立時讀一次，非函數視為未給
 * @param {Function} [opt.error] 輸入監聽error函數，格式為(err)=>{}，err一律為Error：Node端為ws之Error；瀏覽器端與以opt.WebSocket注入而實例無on函數者，為由error事件之message另建之Error，訊息內之token與網址之其他查詢值、帳密以'***'取代，事件沒有message者(瀏覽器不提供原因)訊息為'WebSocket error'。建立時讀一次，非函數視為未給; 之後不由本函數強制close()
 * @param {Object} [opt.wsOptions] 輸入轉交給ws之選項(只在Node端有作用，瀏覽器端之WebSocket無此類選項，給了即忽略；以opt.WebSocket注入瀏覽器規範之建構子者，如Node內建之WebSocket，亦不轉交，含可轉交之鍵時於opt.debug為true時警告)，須為一般物件；只轉交白名單maxPayload、perMessageDeflate、handshakeTimeout中給了之鍵(未給之鍵用ws之預設)，白名單外之鍵不轉交(opt.debug為true時警告); 給了而無效拋Error(訊息如'invalid opt.wsOptions.maxPayload: must be an integer from 1 to 2147483647')
 * @param {Number} [opt.wsOptions.maxPayload] 輸入單一訊息大小上限(位元組)，須為1至2147483647之整數(字串型數字依wsemi iseint轉為數值)；ws預設為104857600(100 MiB)，超過即由ws送出1009關閉連線(伺服端所見為1009; 用戶端先error、其後close事件之code為1006); 不收0(ws視為不限)與超過2147483647者(ws以32位元整數處理而溢位變成不限)
 * @param {Boolean} [opt.wsOptions.perMessageDeflate] 輸入是否啟用壓縮擴充，只收布林(物件形式不收)；ws預設為true
 * @param {Number} [opt.wsOptions.handshakeTimeout] 輸入握手逾時毫秒，須為1至2147483647之整數(字串型數字依wsemi iseint轉為數值)；ws預設不逾時，逾時以Error('Opening handshake has timed out')觸發error並close
 * @param {String} [opt.binaryType] 輸入瀏覽器端WebSocket之binaryType，只收'blob'、'arraybuffer'，未給或無效不設(平台預設為'blob')；只對以屬性接線之實例設定(瀏覽器之原生WebSocket，或注入之無on函數實例)，Node端之ws(以.on接線)忽略
 * @param {Function} [opt.WebSocket] 輸入WebSocket建構子(供注入，例如測試)，須為函數，未給或非函數視為未給，依環境取(瀏覽器端為getGlobal().WebSocket，其餘為ws)
 * @param {Boolean} [opt.debug=false] 輸入是否輸出警告布林值，須恰為true才生效，同一則警告每個行程只輸出一次(不同實例合計)，預設false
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


    //rds, 讀嚴格鍵之讀取器, 不寫回呼叫端之opt: nested使其不讀opt.debug與opt.funLog且不輸出警告, 故嚴格鍵無效而拋錯時沒有任何警告先輸出(未宣告鍵之提示於rd建立時才輸出)
    let rds = getOptReader('w-websocket-client WWebsocketClient', opt, { nested: true })


    //token, 安全相關(影響網址傳給伺服器之識別): 未給為undefined, 給了而無效即拋錯
    let token = rds.strict('token', undefined, isEncodable, 'a non-empty well-formed string')


    //isBrowser
    let isBrowser = getEnv().isBrowser


    //wsOptions, 只在Node端有作用(瀏覽器端忽略, 不讀取亦不驗證)
    let { wsOptions, extra } = isBrowser ? { wsOptions: null, extra: false } : readWsOptions(rds)


    //url, 連線目標: 未給用預設, 給了而無效即拋錯(不改連預設網址)
    let url = rds.strict('url', DEF_URL, isestr, 'a non-empty string')


    //rd, 讀一般鍵之讀取器, 不寫回呼叫端之opt: 依序讀KEYS_LOOSE各鍵、opt.debug、opt.funLog, 嚴格鍵已由rds讀過而不再讀, 每鍵只讀一次
    let rd = getOptReader('w-websocket-client WWebsocketClient', opt, { keys: KEYS_LOOSE, known: [...KEYS_STRICT, ...KEYS_LOOSE] })


    //wsOptions白名單外之鍵: debug時警告(不含鍵名與值)
    if (extra) {
        rd.warn('wsOptions', 'an object with only the keys ' + WS_KEYS.slice(0, -1).join(', ') + ' and ' + WS_KEYS[WS_KEYS.length - 1] + ', other keys are not passed on')
    }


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


    //wsOptions只交給ws(或注入之同類建構子); 沒有可轉交之鍵者(wsOptions為null)無事可警告
    if (wsOptions !== null && isAttrCtor(MixWS)) {
        wsOptions = null
        rd.warn('wsOptions', 'given only with ws or a constructor that takes its options')
    }


    //WebSocket, 網址傳token參數作為識別使用者; 未給token時網址原樣交給建構子
    let u = url
    try {
        if (token !== undefined) {
            u = joinToken(url, token)
        }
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
            fError(genErrFromEvent(ev, u))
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
