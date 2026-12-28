# 回饋

本檔記任務結束時對自有套件、全域技能、全域設定之調整與抽提提案(一條一列,只增不改;處置結果另記一列,寫明承接哪一列).回饋是紀錄與提案,實際修改走全域設定§5.2、§13之通報管道.

| 日期 | 類別 | 對象 | 內容 | 依據 |
|---|---|---|---|---|
| 2026-12-15 | 自有套件 | wsemi `getOptReader` | 讀取巢狀之子物件選項(如`opt.wsOptions`內之`maxPayload`)時,無法讓錯誤訊息帶路徑前綴(`invalid opt.wsOptions.maxPayload`),本套件須再建一個以子物件為opt之reader,並以字串置換把訊息前綴改寫;建議提供子讀取器(如`rd.sub('wsOptions')`或`getOptReader`之`prefix`選項),由套件統一處理前綴、`known`鍵與警告去重 | `src/WWebsocketClient.mjs`之`readWsOptions`(`withPrefix`) |
| 2026-12-15 | 全域技能 | role-coder-for-test(殘留計時器/連線守門) | 以`process.getActiveResourcesInfo()`於`afterEach`驗無殘留`Timeout`/`TCPSocketWrap`時,mocha對**非同步**之`beforeEach`會在其回傳後才建立自己之`Timeout`,基準若在hook同步段取得,每案都誤報多一個`Timeout`;須在hook內`await null`之後取基準.建議收入該技能之「殘留資源守門」寫法 | `test/tools/wsHelper.mjs`之`useGuard` |
| 2026-12-15 | 全域技能 | role-coder-for-test(下游預跑) | 「以掛鉤把下游套件對本庫之匯入導向修改版,不改下游」之作法(`NODE_OPTIONS=--import`加`module.registerHooks`之`resolve`掛鉤,以結尾為`/node_modules/<套件>/src/<檔>`之解析結果比對;命中以附加寫入之紀錄檔計數,因`mocha --parallel`之worker各自為行程;先以舊檔URL正例與無掛鉤對照驗證掛鉤生效)可抽為通用配方,供各自有套件改動後預跑其下游 | 本輪下游預跑(w-conver-ws 259案、w-runq-ws 155案全過) |
| 2026-12-15 | 全域技能 | role-coder-for-test(§10 變異判讀)與主控mutcheck之派工說明 | 測試為`mocha --parallel`且被測碼之變異會使測試懸置(等不到`open`)時,不加`--bail`則逐項逾時(本輪首輪各約33秒,約20項後即停手),加`--bail --test-timeout 12000`後240餘項約4分鐘收斂;建議於派工說明與§10明寫「機械變異跑法:`--bail`加較短之`--test-timeout`,先以`--dry`估變異數」 | 本輪首輪機械變異之逾時列與第二輪之耗時 |
| 2026-12-15 | 全域技能 | role-coder-for-test(§10 等價之證據) | 等價存活之哨兵證據用`mutcheck --custom`加`expect: survived`與`sentinel`;哨兵若以`console.error`輸出,會被「src不含console」之守門測試與測試內之console偵測先殺,宜寫`process.stderr.write`並以`--test-files`排除原始碼掃描檔;建議收入§10第1點之等價證據作法 | 本輪等價規格(8項皆survived、哨兵次數大於0) |
| 2026-12-28 | 自有套件 | wsemi `getOptReader` | #6 給了`known`時,未宣告鍵之提示於建立讀取器當下即輸出,早於其後`rd.strict`之拋錯;只加`keys`不能改變此順序,故有嚴格鍵之函數用一個讀取器做不到「嚴格鍵先判、警告後出」(V11、V17).本套件改用兩個讀取器(先`nested: true`讀嚴格鍵).建議提供延後提示之方式(如選項使提示延至首次寬鬆讀取,或由呼叫端呼叫`rd.hintUnknown()`).同形者另見於w-pubsub(用戶端、伺服端)、w-comor-websocket與w-comor-mqtt(用戶端)、w-restapi | `node_modules/wsemi/src/getOptReader.mjs`(1.9.129)規則13與其實作;`src/WWebsocketClient.mjs`之`rds`與`rd` |
| 2026-12-28 | 自有套件 | wsemi `getOptReader` | #7 承接2026-12-15「錯誤訊息帶路徑前綴」一列:已由wsemi提供`ropt.name`(如`{ name: 'opt.wsOptions' }`,訊息即`invalid opt.wsOptions.maxPayload: …`).本套件之`withPrefix`改寫訊息之作法可改用它而刪去,屬不改行為之整理,留待下次改動該函數時處理 | `node_modules/wsemi/src/getOptReader.mjs`(1.9.129)規則19;`src/WWebsocketClient.mjs`之`readWsOptions` |
