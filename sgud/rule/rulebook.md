# 規則帳本

本檔為套件設計與開發階段之規則帳本(藍圖),為要求程式碼須長成什麼樣,或由規格產出之測試(項目/說明/流程)有哪些,包含軸、單一擁有者、已知限制、破壞性變更紀錄,以及對應是哪些測試檔案或指令等,由agent自行編列、擴充與維護.當前已做到哪些記於`sgud/state/state.md`.過長時依類型拆為`rulebook_<類型>.md`,本檔只留索引.

## 範疇
本套件為在Node.js(經`ws`)與瀏覽器(原生`WebSocket`)建立WebSocket用戶端連線之薄封裝:單一入口`src/WWebsocketClient.mjs`,同步回傳底層WebSocket實例(或`{ error }`),以`open`/`close`/`message`/`error`回呼轉出事件.
**刻意不做**(出處:2026-12修正輪裁示): Promise回傳、自動重連、心跳、`terminate()`包裝、Node端將文字框轉為字串(`message`之data於Node端一律為ws給之Buffer,以`isBinary`區分).

## 規則一覽
| 條號 | 規則 | 主要測試 |
|---|---|---|
| R1 | opt只在建立時以wsemi `getOptReader`讀取,每鍵只讀一次,不寫回呼叫端之opt(凍結之opt亦可),原始碼中opt只作`getOptReader`之引數;嚴格鍵先判、警告後出,見下 | `unit-opt.test.mjs`(D1), `unit-source-scan.test.mjs` |
| R2 | `url`用`rds.strict`(連線目標): 未給(undefined/null)用預設`ws://localhost:8080`;給了須為非空字串,否則同步拋`invalid opt.url: must be a non-empty string`(不含傳入之值,不改連預設網址);為非空字串而無法解析或協定不符者依R10回傳`{ error }` | `unit-opt.test.mjs`(D2/D3), `api-url-token.test.mjs` |
| R3 | `token`用`rds.strict`:未給(undefined/null)則網址原樣交給建構子;給了須為可經`encodeURIComponent`編碼之非空字串,否則同步拋固定詞彙之錯(不含傳入之值);網址組裝見下 | `unit-opt.test.mjs`(D2/D3), `api-url-token.test.mjs` |
| R4 | `opt.wsOptions`(只Node端): 白名單`maxPayload`/`perMessageDeflate`/`handshakeTimeout`,給了才轉交,無效即同步拋錯;瀏覽器端忽略(不讀取) | `unit-opt.test.mjs`(D4), `api-wsoptions.test.mjs` |
| R5 | `message(data, isBinary)`: data原樣,isBinary取ws之第二參數(無則以資料型別非字串推得) | `unit-events.test.mjs`, `api-events.test.mjs`(D5) |
| R6 | `close(code, reason)`: reason一律為字串(Node之Buffer以UTF-8轉字串;瀏覽器取`ev.code`/`ev.reason`);`ArrayBuffer`以wsemi `isab`判定(不用`instanceof`,他realm者亦轉字串),`SharedArrayBuffer`不轉換而為空字串(`ws`與原生`WebSocket`皆不會給) | `unit-events.test.mjs`, `api-events.test.mjs`(D6) |
| R7 | `error`之後不由本套件強制`close()`;失敗路徑(連線被拒、401、非預期HTTP回應、伺服器送遮罩框、超過maxPayload、無效UTF-8、握手逾時,及外審補充之6條)皆為error一次、close恰一次 | `api-events.test.mjs`(D7之13條路徑表、連線建立後伺服端中斷socket之案,及攔截`wsc.close`證明error後本套件未呼叫close) |
| R8 | `opt.binaryType`用`rd.enum`: `blob`/`arraybuffer`,未給或無效不設;只對以屬性接線之實例設定(R9),以`.on`接線者(Node端之`ws`)忽略 | `unit-opt.test.mjs`(D8), `unit-events.test.mjs` |
| R9 | `opt.WebSocket`為可注入之建構子(函數);瀏覽器環境一律以屬性接線(`onopen`等),非瀏覽器環境實例有`on`函數則用`.on`否則屬性 | `unit-opt.test.mjs`(D9), `unit-events.test.mjs` |
| R10 | 回傳值不變: 同步之WebSocket實例,或建構失敗時`{ error: 'can not new MixWS' }`(不附原生錯誤) | `unit-opt.test.mjs`(D10), `api-events.test.mjs`(D9/D10) |
| R12 | `opt.error`收到者一律為`Error`:以`.on`接者為`ws`之錯誤原樣;以屬性接者(瀏覽器,或`opt.WebSocket`沒有`on`者)由事件之`message`另建並遮罩,不交出事件物件,見下 | `unit-events.test.mjs`(error三案), `api-events.test.mjs`(R12) |
| R11 | 原始碼不輸出console(診斷只經`getOptReader`之`funLog`/`console.warn`且不含傳入之值);拋出之錯誤訊息不回顯傳入之值(token、wsOptions、url) | `unit-source-scan.test.mjs`, `unit-opt.test.mjs`(D11), `api-url-token.test.mjs`(noLeak) |

### R1 讀取順序(出處: 跨套件規格〈輸入參數之檢測機制〉V11、V17與§11〈連線目標之 opt 比照〉)
- 分兩段讀,各用一個讀取器,同一鍵只由其中一個讀:
  1. `rds`(`{ nested: true }`,不讀`opt.debug`與`opt.funLog`,不警告): 依序讀嚴格鍵`token`、`wsOptions`、`url`,無效即拋錯,報第一個.
  2. `rd`(`keys`為全部一般鍵,`known`為全部鍵): 依序讀一般鍵、`opt.debug`、`opt.funLog`,其後才輸出警告(未宣告之鍵、`wsOptions`白名單外之鍵、一般鍵).
- 不可併為一個讀取器: `getOptReader`給了`known`者,未宣告鍵之提示於建立當下即輸出,只加`keys`時仍早於嚴格鍵之拋錯.
- 嚴格鍵之順序`token`先於`url`,同w-comor-websocket;`url`置於最後,使另兩鍵無效時之訊息不因`url`而變.
- 瀏覽器端不讀`opt.wsOptions`(連存取器亦不呼叫),故不放進任何`keys`.
- 新增opt之鍵須列入`KEYS_STRICT`或`KEYS_LOOSE`,否則會被當成未宣告之鍵提示.

### R3 網址組裝
- 給了token才組裝: 以`new URL(url)`解析,保留路徑與既有查詢(不重排、不改既有鍵之編碼),移除既有之`token`參數(鍵比對依URLSearchParams之解碼規則,`to%6Ben`亦視為token),附加`token=`+`encodeURIComponent(token)`.
- **不用`URLSearchParams`序列化**(它把空白編成`+`,伺服端若把字面之`+`視為`+`則解碼結果不同);`encodeURIComponent`之空白為`%20`、`+`為`%2B`,標準解碼(`new URL(req.url, base).searchParams.get('token')`)與下游自寫之`+`→`%2B`解碼皆還原.
- `ws://h:8080`加token之結果須等於舊版`ws://h:8080/?token=x`(URL之路徑正規化為`/`).
- 網址無法解析或建構子拋錯 → 回傳`{ error: 'can not new MixWS' }`,不回傳原生錯誤.給了token時網址須為含協定之絕對網址(相對網址如`/ws`無法以`URL`解析而回傳`{ error }`;未給token則原樣交給建構子).
- 既有查詢中之空片段(連續`&`)於附加token時不保留(刻意之正規化: 空片段不帶資訊,伺服端以`URLSearchParams`解析時不可見);其餘既有參數(字面`+`、`%20`、大小寫不同之鍵)原樣保留.
- 不支援`ws+unix:`網址(`ws`以`:`切分socket路徑與請求路徑,無`:`時附加之查詢併入socket路徑);舊版字串相接同樣不可靠,不列為退化.
- 測試必含: token含空白、`+`、`&`、`#`、`%`、`=`、`/`、`?`、中文、emoji; url含路徑、尾端斜線、既有查詢、既有token、IPv6; 以兩種伺服端解碼寫法(`test/tools/decodeToken.mjs`)各驗一次.

### R4 wsOptions白名單
- 內層讀取器給`nested: true`: `wsOptions`內之`debug`、`funLog`不讀取、不生效,同其他白名單外之鍵;警告只依外層之`opt.debug`與`opt.funLog`.
- 白名單外之鍵不轉交(`opt.debug`為true時`rd.warn`,不含鍵名與值);未給之鍵不傳給ws(ws以展開合併選項,傳`undefined`會覆蓋其預設).
- `maxPayload`、`handshakeTimeout`: 整數1~2147483647(0不收:ws視0為不限;超過2147483647不收:ws以`| 0`處理而溢位);`perMessageDeflate`: 只收布林.`wsOptions`本身非一般物件即拋錯.
- 注入瀏覽器規範之建構子(原型有`addEventListener`而無`on`,如Node內建之`WebSocket`)者整份不轉交(其第2參數為`protocols`),含可轉交之鍵時於`debug`警告(空物件或只含白名單外之鍵者沒有可轉交之鍵,無此警告;白名單外之鍵另依上述警告);無效值仍先拋錯.判不出者(工廠函數、原型讀取即拋錯)照常轉交.綁定函數沒有自有之`prototype`,讀到的是原建構子之父類別者:Node內建之`WebSocket`與繼承`EventTarget`者判得出;不繼承`EventTarget`者判不出;繼承前兩者而另加`on`者誤判為瀏覽器規範(選項不轉交,`debug`時警告),使用端給原建構子即可.
- 錯誤訊息固定詞彙,如`invalid opt.wsOptions.maxPayload: must be an integer from 1 to 2147483647`.

### R12 opt.error收到之錯誤(出處: 跨套件規格〈診斷輸出與遮罩〉D1、D3)
- 事件物件之`target`可取得含token之網址,`console.log(err)`即印出,故以屬性接者不交出事件物件,亦不附於另建之Error(`cause`等).
- 另建者只取事件之`message`(`genErrFromEvent`),以wsemi `maskDiagErr`配`getDiagSecrets(…, { queryValues: 'all' })`遮罩;遮罩不得自寫.事件沒有非空字串之`message`者為固定文字`WebSocket error`,不經遮罩(固定文字挖空會反推權杖).
- 主機保留供查連線位址(與`.on`分支之`connect ECONNREFUSED 主機:埠`相同):`getDiagSecrets`對沒有帳密之網址把主機亦列為秘密,故只給查詢部分(`getUrlSecrets`);網址含`@`者給整串(帳密須遮).
- 已知:權杖不足4字元者依wsemi之下限不單獨遮罩(整段查詢仍遮).

## 盤點指令
```
# R7/R11 原始碼不得有console呼叫與close呼叫(只允許出現在註解/JSDoc; 無輸出即合規)
git grep -nE "^[^*/]*(console\.|\.close\()" -- src
# R1 opt於程式碼中只出現於函數簽章與getOptReader之引數(只應見3行: 函數簽章、rds與rd之getOptReader呼叫)
git grep -nE "^[^*/]*\bopt\b" -- src/WWebsocketClient.mjs
# R1、R4 讀取器全集(只應見3行: rw與rds給nested, rd給keys與known)
git grep -nE "^[^*/]*getOptReader\(" -- src
# R12 交給error回呼之處(只應見2行: 以屬性接者經genErrFromEvent, 以.on接者原樣)
git grep -nE "^[^*/]*\bfError\((err|gen)" -- src
# R6 不以instanceof判型(無輸出即合規)
git grep -nE "^[^*/]*\binstanceof\b" -- src
# 以AST核對console與opt之取用(含盲點寫法: 別名、解構、括號內取用)
node node_modules/mocha/bin/mocha.js test/unit-source-scan.test.mjs --timeout 180000
```

## 測試
- 全套: `npm test`(`mocha --parallel "test/*.test.mjs" --timeout 180000`).單檔: `node node_modules/mocha/bin/mocha.js test/<檔> --timeout 180000`.
- 檔案分工: `unit-*`不起伺服器(以`test/tools/fakeWs.mjs`之替身建構子驗接線與傳參); `api-*`以真實`ws`伺服器綁`127.0.0.1`埠0(作業系統配發)驗連線行為;`test/tools/wsHelper.mjs`之`useGuard()`於每案後驗無殘留之連線與計時器(`TCPSocketWrap`/`TCPServerWrap`/`Timeout`).
- 瀏覽器路徑以注入之假建構子加`globalThis.window`模擬(`withBrowserEnv`);真瀏覽器之實測見`sgud/exp/experience.md`.
- **失敗路徑表**(R7)由`api-events.test.mjs`之`PATHS`陣列定義(裁示指定之7條: 連線被拒、401、非預期HTTP回應200、伺服端送遮罩框、超過maxPayload、無效UTF-8、握手逾時; 外審補充6條: HTTP 302未跟隨、Sec-WebSocket-Accept無效、保留opcode、未協商之RSV1、無效關閉碼、過長控制框),新增路徑時在該表加一列,測試自動涵蓋error次數、close次數、close碼與伺服端所見關閉碼;另有「連線建立後伺服端直接中斷socket」案(無error、close恰1次).
- 未涵蓋(留待另案): 壓縮解壓錯誤(需協商perMessageDeflate之伺服端)、重導向分支(本套件之白名單不轉交`followRedirects`)、`finishRequest`、送出端(sender)錯誤.

## 破壞性變更紀錄
- 晚於1.0.125(修正輪sh2053): R12生效,以屬性接者之`error`回呼由收到事件物件改為收到`Error`.對使用端之影響見`README.md`〈Breaking changes〉.
- 晚於1.0.123(修正輪wc1742): R2之`url`給了而無效由改用預設改為同步拋錯;R1之警告改於嚴格鍵皆有效後才輸出.對使用端之影響見`README.md`〈Breaking changes〉.
- 2026-12(修正輪wsc1022,依審計W5/W12/W16~W21): R1~R11一併生效;對使用端之影響逐條見`README.md`〈Breaking changes〉.
