# 狀態(現況)

本檔記錄當前已開發功能之最新狀態(只記現況,過程寫入`sgud/exp/experience.md`),與`sgud/rule/rulebook.md`(藍圖)比對即知尚未做到者.接續工作先讀本檔.

## 功能現況(對應規則帳本R1~R12)
| 功能 | 狀態 | 規則 | 測試檔 |
|---|---|---|---|
| opt讀取(每鍵一次、不寫回、凍結opt可用、回呼以isfun讀;嚴格鍵先判、警告後出,`debug`與`funLog`最後讀) | 已做 | R1 | `test/unit-opt.test.mjs`, `test/unit-source-scan.test.mjs` |
| url(嚴格讀取:未給用預設,給了而無效即同步拋錯) | 已做 | R2 | `test/unit-opt.test.mjs`, `test/api-url-token.test.mjs` |
| token(嚴格讀取、URL解析組裝、保留路徑與既有查詢、取代既有token、特殊字元) | 已做 | R3 | `test/unit-opt.test.mjs`, `test/api-url-token.test.mjs` |
| wsOptions白名單(Node端) | 已做 | R4 | `test/unit-opt.test.mjs`, `test/api-wsoptions.test.mjs` |
| `message(data, isBinary)`、`close(code, reason)`(reason含他realm之`ArrayBuffer`) | 已做 | R5,R6 | `test/unit-events.test.mjs`, `test/api-events.test.mjs` |
| error之後不強制close(13條失敗路徑皆error一次、close恰一次;連線建立後伺服端中斷socket為無error、close一次) | 已做 | R7 | `test/api-events.test.mjs` |
| `opt.error`一律收到`Error`(以屬性接者由事件之`message`另建並遮罩,不交出事件物件) | 已做 | R12 | `test/unit-events.test.mjs`, `test/api-events.test.mjs` |
| binaryType、注入建構子、事件接線規則 | 已做 | R8,R9 | `test/unit-opt.test.mjs`, `test/unit-events.test.mjs` |
| 回傳值(同步實例或`{ error }`)、無console輸出 | 已做 | R10,R11 | `test/unit-opt.test.mjs`, `test/unit-source-scan.test.mjs` |

## 已知缺口與限制(不修,留待另案)
- 伺服器靜默(收到框錯誤後不回覆也不關連線)時,`close`要等ws之closeTimeout(30秒)才觸發;本套件不介入.
- 使用者之回呼拋錯時,例外會自事件發射器傳出,可能使後續事件(如`close`)未被發射;本套件不包覆回呼.
- Node端框錯誤(超過maxPayload、無效UTF-8、遮罩框)之`close`事件碼為1006(伺服端所見為1009/1007/1002),非框內之關閉碼.
- IE11無`URL`建構子時,給了token之網址組裝會失敗並回傳`{ error: 'can not new MixWS' }`;給了token時相對網址(如`/ws`)同樣回傳`{ error }`(舊版交由瀏覽器解析);若使用端需要相對網址,須另案(以`location`為基底解析並將http映射為ws).
- `ws+unix:`網址不支援(見`rulebook.md`R3).
- 下列外審發現經核對後不處理: 注入之建構子於接線時拋錯(如唯讀之`binaryType`)時,已建構之實例不由本套件清理(僅注入情境,真`ws`與原生`WebSocket`不會);以對同鍵兩次回傳不同描述子之`Proxy`為`wsOptions`時可觀察到重讀(對抗性輸入,一般物件與getter皆只讀一次).
- `dist/`、`docs/`由發布流程產出,本輪未更新(使用`dist`者須待發布).

## 驗證
- 現行版本1.0.125(`ws` 8.23.4、`wsemi` 1.9.133);晚於1.0.125之改動見下列sh2053.
- 測試: 6檔119案,`npm test`全綠;eslint 0錯誤.
- wsc1022(2026-12修正輪)之驗證,wc1742未重做者:
  - 機械變異(主控之mutcheck,測試指向6檔、`--bail`): 240項被殺232、存活8、無效1;8項存活皆等價(見`experience.md`〈機械變異〉);另自訂變異30項全殺.
  - 真瀏覽器(無頭)35項檢查全過.
  - 下游預跑見下〈下游預跑(wsc1022)〉.

### sh2053(2026-12-31)
- 以屬性接事件者(瀏覽器,或`opt.WebSocket`沒有`on`者)之`error`回呼改收`Error`(R12);`wsOptions`整份不轉交之警告只在含可轉交之鍵時輸出,行為不變,文件補明.
- 連線被拒與握手401,各以三種建立方式(以`.on`接、瀏覽器環境以屬性接、Node內建之`WebSocket`)實連本機伺服器: 印出、序列化、訊息與堆疊皆不含權杖.
- 改前之`src`下`unit-events`3案與`api-events`以屬性接之4案轉紅,以`.on`接之2案為釘住之現行行為;改動行之機械變異32項,首輪存活2項(以查詢起首之相對網址),補案後皆轉紅;逐條改回舊寫法4/4轉紅.
- 下游: w-comor-websocket以改後之本套件`src`跑其既有測試,836案全綠.
- 未做: 真瀏覽器(瀏覽器之`error`事件沒有`message`,走固定文字之分支,以替身驗).

### ws1501(2026-12-29)
- 注入瀏覽器規範之建構子並給`wsOptions`者照常連線(改前回傳`{ error }`);白名單外之鍵之警告寫明「不轉交」;`isEncodable`改用wsemi `chkOrmStr`(孤立代理碼元之判定不再自寫);README與JSDoc補`'`編為`%27`、警告每個行程只輸出一次.
- 真伺服器: Node內建之`WebSocket`加`wsOptions`連線收發正常(`api-wsoptions.test.mjs`).
- 逐項還原5項皆轉紅.

### wc1742(2026-12-28)
- `url`改為嚴格鍵;嚴格鍵先判、警告後出;`wsOptions`內之`debug`、`funLog`不讀;他realm之`ArrayBuffer`關閉原因轉為字串;README之`binaryType`與字串型數字依實際行為改寫.
- 對舊版src: 新測試101綠、8紅;舊測試對新版src僅「url無效改用預設」一案紅(刻意變更).
- 新舊對拍: 有效輸入19,850筆0處不同;舊版即拋錯者12,906筆訊息皆同.
- 機械變異(只含改動行): 57項被殺52、存活5皆等價(哨兵).
- 未做: 真瀏覽器與下游預跑(下游四套件以讀碼確認不會把無效之`url`交給本套件).

### 下游預跑(wsc1022)
- 以掛鉤把下游之匯入導向本庫新檔後跑其全套,不改下游: w-conver-ws 259案全過; w-runq-ws 155案全過; w-comor-websocket 359案中19案紅,全為其用戶端自行`encodeURIComponent(token)`後,本套件再編碼成雙重編碼(特殊字元之token);於臨時副本去掉該處之編碼後359案全過(w-comor-websocket 1.1.79之用戶端已改傳原值).下游測試若替換`ws`之原型(如攔截`send`),須讓本庫新檔與測試載入同一份`ws`(掛鉤以`HOOK_SAME_WS=1`處理),否則替換不生效而誤判紅.
