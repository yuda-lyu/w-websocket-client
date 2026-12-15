//伺服端自握手網址取token之兩種常見寫法(皆須還原為用戶端給定之原token)


//getTokenFromUrlStd, 標準寫法: 以URL之searchParams取值(+視為空白, %XX解碼)
function getTokenFromUrlStd(reqUrl) {
    return new URL(reqUrl, 'http://x').searchParams.get('token')
}


//getTokenFromUrlComor, 複製自w-comor-websocket伺服端之getTokenFromUrl(其src/WComorWebsocketServer.mjs第236-246行, 版本1.1.68): 字面之+視為+(不當成空白), 其餘依URLSearchParams解碼; 取不到回''
function getTokenFromUrlComor(reqUrl) {
    try {
        let q = new URL(reqUrl, 'http://localhost').search.replace(/\+/g, '%2B')
        let t = new URLSearchParams(q).get('token')
        return t === null ? '' : t
    }
    catch (err) {
        return ''
    }
}


export { getTokenFromUrlStd, getTokenFromUrlComor }
