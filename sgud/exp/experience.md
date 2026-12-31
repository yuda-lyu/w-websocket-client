# 累積經驗

本檔為執行工作時特有之累積經驗,留給後續之嘗試、執行與判斷,由agent自行編列、擴充與維護.過長時抽出舊者為`experience_<年月日>.md`,並於本檔註明何時抽出.

## 2026-12修正輪(依審計W5/W12/W16~W21)

### ws(8.23.1)之行為,改動前以實測為準
- 建構子簽章為`(address, protocols | options, options)`,選項以展開合併至預設:傳入值為`undefined`之鍵會**覆蓋**ws之預設,所以只轉交使用者「給了」之鍵.
- `maxPayload`以`| 0`處理,超過2147483647溢位為負數而變成不限,故上限定為2147483647;`0`被ws視為不限,不收.`handshakeTimeout`映射到內部之`timeout`.
- 失敗路徑一律「error 一次 → close 一次」(`emitErrorAndClose`);框錯誤(超過maxPayload 1009、無效UTF-8 1007、伺服器送遮罩框 1002)由接收器對自身呼叫`close(碼)`,**伺服端**看到該碼,**客戶端**`close`事件之碼為1006.
- 伺服器靜默(不回覆關閉框、不關連線)時,客戶端要等ws之closeTimeout(30秒)才觸發`close`,且仍只一次.
- 文字框於Node端以Buffer交出(`isBinary=false`),不是字串;要字串者由使用端`String(data)`.

### 網址與token
- token以`encodeURIComponent`編碼後附加;**不用`URLSearchParams`序列化**(空白變`+`,伺服端若把字面`+`當`+`會還原錯誤).下游曾有自寫解碼(`+`先換`%2B`再解碼),標準寫法與其皆須還原,測試兩種都驗(`test/tools/decodeToken.mjs`).
- 以`URL`之`search`設定器寫回查詢時,`'`會被編成`%27`(其他字元大致原樣);既有查詢之鍵比對要用URLSearchParams之解碼規則(`t%6Fken`亦是token).
- `ws://h:8080`加token要等於舊版`ws://h:8080/?token=x`(`URL`會把空路徑正規化為`/`);片段(`#...`)之網址交給瀏覽器端會被拒,回`{ error }`.

### opt讀取
- 以`getOptReader`讀:一般之鍵(url、回呼、binaryType、WebSocket)給了無效即用預設(debug時警告);安全/資源之鍵(token、wsOptions)用`rd.strict*`給了無效即拋.opt非一般物件時,嚴格讀取即拋`invalid opt: must be a readable object`.
- 原始碼中`opt`只能作`getOptReader`之引數,以AST掃描守住(`test/tools/scanSrc.mjs`,別名、解構、括號內取用皆抓);測試先以掃描器自測驗它抓得到盲點寫法.

### 測試寫法
- 真`ws`伺服器綁`127.0.0.1`埠0,每案以`useGuard()`於`afterEach`驗無殘留之`TCPSocketWrap`/`TCPServerWrap`/`Timeout`(`process.getActiveResourcesInfo()`).**mocha對非同步hook會在hook回傳後才建立自己之`Timeout`**,基準須在`beforeEach`內`await null`之後再取,否則每案都誤報殘留一個計時器.
- `afterEach`失敗會中止整個套件,故漏檢類斷言放在案內,守門之`afterEach`只做清理與殘留檢查.
- 模擬瀏覽器環境:`globalThis.window = { document: {}, WebSocket: Fake }`(`getEnv().isBrowser`依`window && window.document`),測完還原.
- 舊版之紅燈驗證:把舊`src`連同新測試複製到暫存鏡像根跑(98案對舊版為15通過/83失敗,其中4案因舊版行為不同而等不到事件逾時;15案為「舊版亦通過」之回歸護欄:Node忽略binaryType、預設回傳ws實例、非函數之`WebSocket`退回預設、含片段或無法解析之網址回`{ error }`等).鏡像根只複製檔案、不建目錄連結,`--timeout`縮短(6秒)使舊版懸置之案快速現形.
- 傳入選項之測試不要用整合大物件取巧,逐鍵給無效值各一案;訊息一律斷言為固定詞彙且不含傳入之值.

### 真瀏覽器驗證(無視窗)
- 以Playwright自帶之headless shell(不開安裝版Chrome/Edge)、本機伺服器、rollup把`src`打成iife後載入頁面;一次啟動、每案新頁面.35項檢查全過,含:五條失敗路徑各error一次、close一次、碼1006;`binaryType`之blob/arraybuffer;token往返;`wsOptions`被忽略;無效token同步拋錯;含片段之網址回`{ error }`.
- 瀏覽器端失敗路徑之`error`事件為無細節之`Event`(本套件交給使用端者為固定文字之`Error`,見帳本R12),`close`之`code`在握手失敗時為1006.

### 機械變異(主控之mutcheck)與等價之處置
- 測試經`mocha --parallel`時,首輪未加`--bail`:被變異拖成懸置之案(等`open`事件)逐項逾時(各約33秒),整輪不收斂;加`--bail --test-timeout 12000`後240餘項於約4分鐘跑完.自訂變異(`--custom`)亦同.
- 首輪暴露之缺口與處置: ①`debug`警告之說明字樣(回呼之`'a function'`、預設`'none'`)無案釘住 → 補「回呼與WebSocket無效且debug」一案(固定詞彙、不含傳入之值);②白名單內之鍵於debug不得警告無案(`includes(undefined)`之變異存活)→ 補一斷言;③查詢片段之邊界(無`=`之鍵、`=`起首、編碼寫法之鍵、僅一個單字元之片段)無案 → 補表列.
- **冗餘之寫法會產生一批只能記為等價之變異**:原`keyOf`以`indexOf('=')`切鍵再交`URLSearchParams`,而後者本就依`=`切鍵;`search.length > 1`之三元式亦與其後之空片段過濾重複(`URL.search`不會有長度1之值).改為`new URLSearchParams('?' + s).has('token')`與`search.slice(1).split('&')`後,該類等價存活由13項降為0;簡化前先以新舊對拍(20萬隨機網址逐位相同,並以兩個錯誤寫法驗對拍有鑑別力)證明行為不變.
- 剩餘之等價存活(`isEncodable`之catch不回傳、`TextDecoder`之label、`slice(0,-1)`之起點、wsOptions讀取器之標籤、回呼預設`null`改`undefined`)以`mutcheck --custom`加`expect: survived`與哨兵證明:哨兵以`process.stderr.write`輸出(不用`console`,否則會被「src不含console」之守門測試與D11之console偵測先殺),並排除原始碼掃描測試檔;哨兵出現次數大於0即證明該處被測試走過而仍存活.

### 下游預跑(不改下游)
- 以`NODE_OPTIONS=--import=<掛鉤>`加`module.registerHooks`之`resolve`掛鉤,把解析結果結尾為`/node_modules/w-websocket-client/src/WWebsocketClient.mjs`者導向本庫新檔;命中以附加寫入之紀錄檔計數(平行worker各自寫,不能只印行程內計數).先以「下游node_modules之舊檔URL → isNew」之正例與「不掛掛鉤 → 舊版」之對照驗掛鉤真的生效.
- 下游以其自身之根為工作目錄、經測試閘(`quiet-run --lock`)跑其全套.

## 2026-12-28 修正輪(wc1742,依兩件外審與連線目標之裁定)

- **`getOptReader`給了`known`者,只加`keys`做不到「嚴格鍵先判、警告後出」**:未宣告鍵之提示於建立讀取器當下即輸出,而嚴格鍵要等其後呼叫`rd.strict`才拋錯(實測: `{ debug: true, token: '', extra: 1 }`仍先輸出`unknown option`).改為兩個讀取器:先以`{ nested: true }`(不讀`debug`、`funLog`,不警告)讀嚴格鍵,通過後才建讀一般鍵者.各鍵分屬其一,故仍只讀一次;瀏覽器端忽略之`wsOptions`也不必為了預讀而被讀到.
- 不採另兩種作法: 以`rd.rest`取快照再建第二個讀取器,會讀到未宣告鍵之值(原本只列鍵名);同一opt建兩個一般讀取器,`debug`、`funLog`會各讀兩次.
- 判定`ArrayBuffer`用wsemi `isab`(以內部槽判定).`SharedArrayBuffer`對`instanceof ArrayBuffer`與`isab`皆為否,改判定方式不影響它;Node之`TextDecoder`其實解得開,仍維持空字串,因兩種底層都不會給.
- 修前紅若會走到預設網址,會真的連本機之8080埠:凡「應拋錯」之案一律注入替身建構子.
- 新舊對拍之分組:①有效輸入,全部紀錄(建構引數、事件、警告、回傳)須相同;②舊版即拋錯者,訊息須相同且新版無警告;③只有`url`無效者,須拋新訊息.嚴格鍵把`url`排在最後,②才成立.另植入四種差異確認三組各自驗得出來.

## 待後續嘗試
- 若要改善「回呼拋錯使後續事件未發射」,須另案討論:是否包覆回呼並以`error`回報,屬行為變更.
