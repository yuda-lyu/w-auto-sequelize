# 規則帳本

本檔為套件設計與開發階段之規則帳本(藍圖),為要求程式碼須長成什麼樣,或由規格產出之測試(項目/說明/流程)有哪些,包含軸、單一擁有者、已知限制、破壞性變更紀錄,以及對應是哪些測試檔案或指令等,由agent自行編列、擴充與維護.當前已做到哪些記於`sgud/state/state.md`.過長時依類型拆為`rulebook_<類型>.md`,本檔只留索引.

## 分冊索引

2026-12-30 起依類型分冊(只搬移,條號、節號、標題與內容不變).他處所引之「rulebook.md 之某條」依下表找到所在之檔.新增時編號續用、寫入所屬分冊,並更新本表.

| 檔 | 內容 | 條號或節 |
|---|---|---|
| `rulebook.md`(本檔) | 輸出資料夾與查詢失敗即拒絕、相依升版、連線關閉、建表清單、改動範圍與測試對照、變異驗證 | 〈索引〉、R9～R11、R14、R15、〈改動範圍 → 測試〉、〈測試依賴〉、〈變異驗證〉 |
| `rulebook_diag.md` | 診斷輸出單一出口、預設安全、logging、logDetail、funLog、遮罩、回傳契約、依dspec之對照 | R1～R8 |
| `rulebook_text.md` | 資料庫內之文字只是字串、單一出口js-str、SQL跳脫、參數檢核與檔名 | R12、R13 |
| `rulebook_result.md` | 主鍵與外鍵、寫檔、結果之次序 | R16～R18 |
| `rulebook_type.md` | 小數欄、多個schema、預設值之形狀判斷(mysql、mariadb) | R19～R21 |
| `rulebook_model.md` | 預設值原文、型別對照、生成欄、自動編號、相對路徑 | R22～R26 |

## 索引

| 規則 | 主題 | 對應測試 |
|---|---|---|
| R1 | 診斷輸出單一出口(wsemi之`getDiag`)、sequelize實例一律明給logging | `test/unit-diaglog.test.mjs`(R1)、`test/api-diaglog.test.mjs`(R1) |
| R2 | 預設安全:成功路徑無輸出,失敗只輸出標籤+摘要 | `test/api-diaglog.test.mjs`(R2)、`unit-diaglog`(getSqlStmt) |
| R3 | `opt.logging`與`opt.logDetail`:sql紀錄與細節輸出 | 同上(R3) |
| R4 | `opt.funLog(label, safe, detail)`與選項型別 | 同上(R4) |
| R5 | 診斷輸出不影響流程 | 同上(R5) |
| R6 | 帳號、密碼與sqlite路徑遮罩(依wsemi) | `api-diaglog`(R6)、`api-diaglog-wire`(R8c、R8d) |
| R7 | 成功路徑之回傳契約不變(失敗路徑自R10起reject) | `api-diaglog`(R2 R7)、`test/tools/golden-contract.json` |
| R8 | 依主控dspec〈診斷輸出與遮罩〉與wsemi R-DIAG-01:外來值經`diag.err`、固定詞彙reject不包、宣告、共用語料接線 | `test/api-diaglog-wire.test.mjs`、`unit-diaglog`(R8) |
| R9 | 輸出資料夾(`opt.directory`)建立失敗即reject、`null`與字串以外之值於連線前以固定字串reject;不懸置、無unhandledRejection | `test/api-reject.test.mjs`(R9)、`unit-diaglog`(R10) |
| R10 | 建表清單、描述表、外鍵查詢失敗即reject(記錄後以同一錯誤結束、關閉連線、不寫模型檔) | `test/api-reject.test.mjs`(R10)、`api-diaglog`(R2 R3 R4 R5 R10)、`api-diaglog-wire`(R8c R8d R10)、`unit-diaglog`(R8 R10) |
| R11 | 相依(`sequelize`、`mssql`/`tedious`、`lodash`)升版後,同一資料庫結構所產生之模型檔須逐位元組不變(前後對照);執行期依賴與`src/`實際載入者相同 | 前後對照(未入庫,取法見R11);`test/unit-deps.test.mjs`;`npm test`全套 |
| R12 | 資料庫內之文字一律只是字串:寫入模型檔經單一出口`src/js-str.js`轉字串字面值;程式碼與文字以旗標區分;寫入SQL之名稱依方言跳脫;`__proto__`等名稱保有 | `test/api-modelfile.test.mjs`、`unit-modelfile`、`unit-jsstr`(第1238項起為wsemi接線與寫法釘住)、`unit-wrapguard`(守門,含G3:`js-str.js`之wsemi匯入與薄包裝)、`api-dist`(第1238項新增:以`gDistRollup.mjs`之設定建出dist後實跑)、`unit-compare`(對拍) |
| R13 | 參數與檔名:`opt`以`getOptReader`讀一次不寫回、型別與範圍檢查以固定字串reject、表名不可作為檔名者整批reject、同步throw改reject | `test/api-params.test.mjs`、`api-modelfile`(T7) |
| R14 | `run`之callback(promise之了結)於連線關閉完成後才呼叫;sqlite開檔失敗者不呼叫`close()`(永不完成) | `test/api-close.test.mjs`、`unit-modelfile`(U8)、`unit-diaglog`(R10) |
| R15 | 建表清單之元素形狀:字串或`{ tableName, schema }`物件,一律經`tableNameOf`取表名字串;同名而分屬不同schema之表以固定訊息拒絕 | `test/api-mariadb.test.mjs`、`unit-modelfile`(U10、U13)、`api-result`(R15) |
| R16~R18 | 主鍵兼外鍵、省略目標欄之外鍵、空白欄名;寫檔之結算與同時數上限;`tables`、`foreignKeys`之次序 | 見分冊`rulebook_result.md` |
| R19~R21 | 小數欄之型別與精度;多個schema之資料庫(`opt.schema`、外鍵查詢);預設值之判讀 | 見分冊`rulebook_type.md` |
| R22~R26 | 預設值依資料庫之原文判讀;型別對照;sqlite生成欄;自動編號;相對路徑於呼叫當時定案 | 見分冊`rulebook_model.md`(`api-default`、`unit-types`、`api-generated`、`api-cwd`) |

## R9 輸出資料夾建立失敗即reject(排程第188項①,2026-10-31)

**規則**:①`opt.directory`為寫入目標,無效值不當成未給:未給(`undefined`)為預設`./models`,只有`null`與`''`表示不建立資料夾、不寫出模型檔而只回傳結果,其餘非字串(數字含`0`與`NaN`、`0n`、布林含`false`、物件、陣列、函數、Symbol、包裝字串、帶`toString`之物件)於連線前以固定字串`'invalid opt.directory: must be a string'`reject(`pm.reject`,不經`diag.err`;訊息不回顯該值,不執行任何sql).②`write()`內`fs.mkdirSync`置於try,失敗(既有檔案、父層為檔案、無權限等)以`return callback(err)`交出該fs錯誤,經`pm.reject(diag.err(err))`reject:`code`、`path`保留,訊息只含系統呼叫與路徑(`EEXIST: file already exists, mkdir '<path>'`),不含帳號、密碼等其他選項之值;不懸置、不產生`unhandledRejection`、無console輸出.③建立失敗時不寫出任何檔案,輸出夾位置之既有檔案內容不變.④`directory`為既有資料夾:照常寫出(不受try影響).

**why**:`write()`在`async`/promise之`then`回呼鏈內執行,同步拋出會成為`unhandledRejection`,呼叫端promise不再有人結算(依主控〈輸入參數之檢測機制〉§5.1:Promise入口reject不同步throw、V20不回顯輸入值).`path.resolve(非字串)`亦同步拋`TypeError`且訊息帶出該值(`The "paths[0]" argument must be of type string. Received …`),故型別錯誤於連線前以固定字串拒收,不留此第二條懸置路徑.只做本項範圍所需,未擴大為全套件參數檢測(其餘opt鍵之種類檢測屬依該dspec之另案).

**盤點指令**(可重跑):`Grep pattern: mkdirSync|writeFileSync|path\.resolve path: src`——`fs.mkdirSync`全檔恰1處且於try內;`fs.writeFileSync`僅typescript分支(本套件未轉傳該選項,不可達,見state已知缺口).

**測試**:`test/api-reject.test.mjs`〈R9〉(6案:既有檔案、父層為檔案、不回傳部分結果且檔案內容不變、非字串12種、`null`與`''`不寫檔、既有資料夾照常);修前紅:既有檔案、父層為檔案、不回傳部分結果、非字串共4案(以`outcome()`之逾時上限判`pending`);`unit-diaglog`〈R10〉鎖原始碼形態.

**變更紀錄**:2026-12-29(as1752):空值由「全部假值」縮為`null`與`''`(依跨套件規格〈輸入參數之檢測機制〉:寫入或刪除目標之路徑opt,無效值不得落為未給);修前`0`、`false`、`NaN`、`0n`不寫檔而resolve.

## R10 建表清單、描述表、外鍵查詢失敗即reject(排程第188項②,2026-10-31)

**規則**:`AutoSequelize.build`、`run`之三類查詢失敗(建表清單`showAllTables`/postgres指定schema之`SHOWTABLES`、外鍵`mapForeignKeys`、描述表`describeTable`),皆先`logErr`(標籤`tables catch`、`foreign keys catch`;診斷輸出不變),再以**該後端錯誤**呼叫`callback(err)`:①外鍵查詢先於描述表,外鍵失敗即停,不再描述表(只有一筆`foreign keys catch`);②`generateText`遇err即`sequelize.close()`並`callback(err)`,**不產生也不寫出任何模型檔**(含已描述成功之表;不建立輸出夾);③`WAutoSequelize`以`pm.reject(diag.err(err))`交出:不含憑證者為原物件(身分不變)、含憑證者為遮罩副本(同類、`code`保留、原物件不被改動);三個失敗站點一致;④診斷輸出之`funLog`拋錯、回傳reject之promise不影響reject值,無`unhandledRejection`(R5);⑤資料庫沒有表(清單為空)不是失敗,resolve`{ tables: {}, foreignKeys: {} }`;⑥失敗路徑關閉連線恰一次.

**判定依據(「只記錄」是否刻意設計)**:讀碼判定為**非刻意設計**——①`auto-sequelize.js`原`build`之失敗分支把`callback`直接當錯誤回呼(`.then(processTables, callback)`),`callback`即`generateText(err)`,原始設計(sequelize-auto)即以err傳遞失敗,`generateText`卻把err只轉成`logErr`後續行(舊版為`console.error(err)`);②`WAutoSequelize`之`run` callback已有`if (err) pm.reject(...)`分支,契約上本就預期失敗以err交出;③README與帳本之「只記錄」為修前現況之如實記載(mig-autoseq/autoseq-run01列為待裁示缺口),非設計意圖;④依主控〈輸入參數之檢測機制〉§5.1(Promise入口失敗一律reject)與專案原則14(不留舊行為);⑤實害:連不上資料庫resolve空結果使下游(w-orm-reladb `genModelsByDB`)誤以為成功,外鍵查詢失敗寫出缺`references`之模型檔而無人察覺.

**盤點指令**:`Grep pattern: logErr\( path: src`(期望3行,各接`callback(err)`);`Grep pattern: callback\( path: src/auto-sequelize.js`.

**測試**:`test/api-reject.test.mjs`〈R10〉(10案)、`api-diaglog`(R2 R3 R4 R5 R10:原「仍resolve空結果」之斷言全改為reject)、`api-diaglog-wire`(R8c R10:寫檔失敗與建表清單失敗兩路共用語料R01 R04;R8d真實mssql連線被拒改為reject)、`unit-diaglog`〈R8 R10〉;修前紅(最終版測試對修前`src/`副本):`api-reject`13案(R9 4、R10 9)、`api-diaglog` 13、`api-diaglog-wire` 4、`unit-diaglog` 3,共33案敗、61案過(見報告).

**postgres指定schema之清單失敗**未實連(不得動docker容器),以sqlite實例加覆寫`dialect.showTablesQuery`與`sequelize.query`模擬(`api-reject`〈R10 postgres指定schema〉).

## R11 相依升版之不變量:模型檔逐位元組不變(2026-11-09,ms116)

**規則**:升級`sequelize`、`mssql`(實為其相依`tedious`)、`lodash`等相依後,對**同一個資料庫**(同一結構)以升版前、升版後之碼各產生一次,所有模型檔須逐位元組相同,回傳值`{ tables, foreignKeys }`遞迴排序鍵後相同(`tables`、`foreignKeys`之鍵順序取決於各表非同步查詢之完成順序,同碼兩次亦不同,屬既有不定行為,不屬變更);不得改`src/`去遷就升版造成之差異,差異須先回報.升版相依下限寫於`package.json`(宣告下限提高至目標版).

**執行期依賴與原始碼相符**:`src/`載入之外部套件皆列於`dependencies`,`dependencies`所列者皆為`src/`所用;`src/`不載入`eslint`(只供開發檢查,由devDependencies之`w-package-tools`帶入).由`test/unit-deps.test.mjs`以AST守之(掃描器`test/tools/depScan.mjs`,載入之名稱無從得知者亦紅).

**why**:①模型檔內容為本套件對外之主要產出(R7),相依升版只應改變驅動與工具,不應改變產出;②單元測試以sqlite對golden(`test/tools/golden-contract.json`)只涵蓋sqlite方言,mssql方言之`describeTable`、外鍵查詢與型別字串轉換(`auto-sequelize.js`之mssql分支)無入庫測試,升版須以真實資料庫補上;③sequelize 6之mssql方言載入的是`tedious`而非`mssql`(`lib/dialects/mssql/connection-manager.js`:`_loadDialectModule("tedious")`),devDependencies之`mssql`只為取得`tedious`,故「mssql升版」之實質為tedious升版(10.0.2→12.7.x,tedious 16.7.1→20.3.x),須查證sequelize之mssql方言是否相容(升版前後該目錄逐位元組相同,且以真實MSSQL驗證).

**取法**(可重跑;腳本為一次性,存於主控任務資料夾證據夾,不入庫):
1. **升版前**(`npm install`之前)先以既有`node_modules`產生基準:以Docker既有之`mcr.microsoft.com/mssql/server:2022-latest`起臨時容器(自訂名稱與埠,用完`docker rm -f -v`),建一個含多種欄位型別(int identity、nvarchar、nvarchar(max)、bit、uniqueidentifier預設`newid()`、decimal、datetime2、text、varbinary、money、rowversion、計算欄位、sql_variant等)、預設值(含`(getdate())`、`N'…'`、含單引號者)、主鍵(單一、複合)、外鍵、唯一鍵、含空白表名之資料庫,對它與一個sqlite夾具各呼叫`WAutoSequelize`一次,存模型檔與回傳值.
2. 同碼再產生一次,確認模型檔位元組相同、回傳值僅鍵順序不同(確認比對基準可重現);比對腳本須以「改一個字之複本」做負向對照,確認會判不同.
3. `npm install`升版,對**同一個容器內之同一資料庫**再產生一次並比對;另以舊版相依(`npm install --prefix ./tmp/<夾>`於暫存夾裝舊版)對同一資料庫跑錯誤情境(密碼錯、資料庫不存在、埠關閉、主機不存在)與SQL敘述,比對`errType`/`errCode`/訊息.
4. 全套`npm test`、`eslint`(同組態對`src`、`test`、`toolg`、`g.mjs`)前後輸出須相同.

**盤點指令**(可重跑):`Grep pattern: _\.[A-Za-z]+ path: src`(列出本套件用到之lodash函數,升版時對照其發行說明是否涉及);`Grep pattern: require\(|import  path: src`(本套件載入之模組,確認未直接載入`mssql`).

**已知(ms116實測)**:lodash 4.17.21→4.18.1變動之模組為`unset`/`omit`(原型污染修補)、`template`、`random`、`fromPairs`、`compact`、`orderBy`(多為文件或語法),本套件皆未用;sequelize 6.37.1→6.37.8之`lib/dialects/mssql/`逐位元組相同,變動在`abstract/query-generator.js`(JSON cast白名單、mysql數值轉字串)、`sql-string.js`(oracle日期函數驗證)、`oracle/query-generator.js`、`postgres/query-interface.js`(外鍵查詢加schema),本套件之外鍵查詢使用自身`dialects.js`而非queryInterface之`getForeignKeyReferencesQuery`;tedious 16→20之預設值(`encrypt:true`、`trustServerCertificate:false`〔sequelize覆寫為`true`〕、TDS 7_4、連線逾時15秒、埠1433、`useUTC:true`)相同,破壞性變更為Node最低版本(17:去Node 16/19;18:內建型別宣告;19:Node>=18.17、`AbortSignal`處理重構;20:Node>=22),mssql 11:Node>=18與tedious更新、12:設定物件不再被複製、12.7:支援tedious 20.

## R14 callback於連線關閉完成後才呼叫(2026-12-19,as1379)

**規則**:
1. `AutoSequelize.run`之callback(公開介面`WAutoSequelize`之promise了結)一律在`sequelize.close()`結束(完成或失敗)之後才呼叫;適用全部結束分支:建表清單/描述表/外鍵查詢失敗、產生模型文字拋錯、只回傳結果、寫出模型檔(含表名檢查之`FixedMsg`、建立資料夾失敗).callback表示工作結束,此時資料庫檔已不被本套件持有(Windows上持有中之檔無法刪除或改名).
2. **順序為先關閉、後寫檔**:模型文字已在記憶體,寫檔不用連線,先後不影響寫出之內容;先關閉使`write()`之各分支(其callback有同步者,如沒有表、表名不合、建夾失敗)一律在關閉之後,不必逐一包裝.
3. `closeQuiet`回傳永不拒絕之promise;回傳之文字、錯誤物件與訊息、`tables`、`foreignKeys`、寫出之檔案與檔名不變,callback恰一次.
4. **唯一不呼叫`close()`之情形**:方言為sqlite且本次失敗為`Sequelize.ConnectionError`(開檔失敗).此時沒有已開啟之檔案;而sqlite3(6.0.1)對開檔失敗之`Database`呼叫`close()`,工作排入佇列而無人處理,回呼永不被呼叫(`Database::Schedule`於未開啟時一律排入佇列,`Work_AfterOpen`失敗時不`Process()`),`sequelize.close()`之promise永不完成——等待即懸置(違反R9、R10);呼叫而不等者,永不完成之promise持有該連線,每次開檔失敗留存約5.3~5.9 KB之heapUsed(500次與2000次,`--expose-gc`後量測),故不呼叫(改後2000次為每次330 B).非sqlite方言之連線錯誤照常等(池內其他連線可能仍開啟).

**已知限制**:`close()`於上列以外之情形若永不完成,callback亦不呼叫(不設逾時上限).已查之來源只有sqlite開檔失敗;sequelize-pool 7.1.0之`drain`以輪詢等池內物件歸還,進行中之查詢結束即完成.

**盤點指令**:`Grep pattern: \.close\(|closeQuiet\( path: src/auto-sequelize.js`(`close()`恰1處在`closeQuiet`內;`closeQuiet`呼叫3處,皆`return closeQuiet(…).then(…)`);`Grep pattern: callback\( path: src/auto-sequelize.js`(`run`內之呼叫皆在`closeQuiet(…).then`之內).

**測試**:`test/api-close.test.mjs`14案——C1:真實sqlite檔,`close()`被呼叫時以libuv執行緒池工作(`pbkdf2`,數目=`UV_THREADPOOL_SIZE`或4)佔滿各執行緒,使sqlite之關閉排在其後,callback內同步`unlinkSync`資料庫檔須成功且連線`open`為`false`(不以sleep);C2:可控之`close()`,斷言callback晚於其了結(含拒絕、寫檔分支、非sqlite之連線錯誤)與sqlite開檔失敗不呼叫;C3:真實驅動之開檔失敗(storage為資料夾)不懸置.另`unit-modelfile`〈U8〉(關閉失敗之三種形狀)、`unit-diaglog`〈R10〉(失敗分支之原始碼形態).修前紅(最終版測試對修前`src/`):`api-close`14案中10案紅;改前即綠4案為兩個寫檔案(寫出模型檔、typescript型別定義檔:寫檔工作本排在關閉工作之後,該分支之紅由C2寫檔案提供)與開檔失敗之2案(守衛,防止誤改為無條件等待).**變異**(mutcheck,`src/auto-sequelize.js`改動行34個):32殺死、M030(`write()`之`typescriptFiles`引數)補typescript寫檔案後轉殺、M002(`then`之onFulfilled)等價(取用者皆不讀值).

**變更紀錄**:2026-12-19(as1379):callback時機由「呼叫`close()`後立即」改為「`close()`結束後」(sqlite開檔失敗除外);修前於Windows上callback內刪除資料庫檔可能`EBUSY`/`EPERM`(推定即`api-modelfile`T1b偶發紅之成因:下一輪重建同一`a.sqlite`時前一輪之連線尚未關閉;機制經`api-close`實測,T1b本身未重現).2026-12-30(as1862):sqlite開檔失敗由「呼叫而不等待」改為不呼叫.

## R15 建表清單之元素形狀(2026-12-20,as1401)

**規則**:
1. `QueryInterface.showAllTables()`之元素形狀依方言而定(sequelize 6.37.8):mysql、postgres、sqlite回表名字串;mariadb(`lib/dialects/mariadb/query.js`)與mssql(`lib/dialects/mssql/query.js`)回`{ tableName, schema }`物件.本套件之表清單(含`options.tables`、`options.skipTables`之比對)一律為表名字串,由單一函數`tableNameOf`(`src/auto-sequelize.js`)於`processTablesCore`入口轉換:元素有自有鍵`tableName`者取之,其餘原樣(不依方言分支).
2. **`schema`不併入表名**(只用於該表之外鍵與精度查詢,見R20):mariadb之清單查詢以`TABLE_SCHEMA = <config.database>`限定於一個schema(`lib/dialects/mariadb/query-generator.js`之`showTablesQuery`),無同名表可區分;描述表以表名字串傳入,由sequelize取預設資料庫(即`config.database`).mssql之描述表亦以表名字串傳入,給了`options.schema`者另傳該schema,未給者sequelize只以表名比對(清單內無同名者,故唯一).給了`options.schema`之清單查詢為本套件自寫,postgres回字串、mssql回物件.
3. 不依此規則者(漏取`tableName`)之症狀:表名被轉為`[object Object]`,各表併成一個模型檔、外鍵查詢查不到而無外鍵,且回報成功.
4. **同名表**:選取到之表(`options.tables`、`options.skipTables`套用後)於清單內有兩個以上同名者,以固定訊息`invalid table list: the same table name is in more than one schema, no model file written`(`FixedMsg`,不含表名)結束:先於外鍵查詢、描述表、建立資料夾與寫檔,不論`directory`是否為空(結果以表名為鍵,無法並存).修前併為一張而回報成功.各方言清單之範圍(sequelize 6.37.8之`showTablesQuery`):mssql未給`options.schema`時為資料庫內全部schema,故會遇到;postgres只列一個schema(`public`或指定者)、mysql與mariadb只列`config.database`、sqlite為單一檔,正常不會有同名,檢查不分方言而為守衛.


**盤點指令**:`Grep pattern: tableNameOf  path: src`(3行:說明註解、定義、`processTablesCore`之唯一套用);`Grep pattern: showAllTables\(|\.showTablesQuery\(  path: src/auto-sequelize.js`(清單來源2處:postgres、mssql指定`schema`之查詢與`showAllTables`,皆以`processTables`接結果).

**測試**:`test/api-mariadb.test.mjs`2案(公開介面`WAutoSequelize`以mariadb方言走真實sequelize,只以`_loadDialectModule`換入假驅動,不連伺服器:前提案釘住`showAllTables`回物件;端到端案驗`t1`、`t2`兩模型檔、`tables`與`foreignKeys`之鍵、各表之外鍵查詢與描述查詢之表名、模型檔載入後之主鍵與`references`);`unit-modelfile`〈U10〉4案(五方言之元素形狀、postgres指定`schema`之字串清單、`tables`/`skipTables`對物件清單、表名不是字串);同名表:`unit-modelfile`〈U13〉(兩種元素形狀、`directory`是否為空、`tables`/`skipTables`未選取同名者照常)、`api-result`〈R15〉(公開介面之mssql假驅動).

**變更紀錄**:2026-12-20(as1401):取`tableName`由「僅mssql方言」改為不分方言依元素形狀;修前mariadb之清單未轉換(上列症狀).修前紅:`api-mariadb`端到端案、U10之五方言案與`tables`/`skipTables`案;U10之postgres指定`schema`案修前即綠(守衛).同輪型別判斷收斂:`auto-sequelize.js`之區域`isstr`改用wsemi`isstr`,`typeof … === 'function'`/`_.isFunction`改用wsemi`isfun`,`WAutoSequelize.mjs`之`getStoragePaths`改用`isestr`(行為不變).收斂之接線由`unit-modelfile`〈U11〉(方言之`isUnique`、`isPrimaryKey`、`isSerialKey`)、`api-diaglog-wire`〈R8d〉(`opt.storage`之路徑遮罩)、`api-mariadb`(連線參數到達驅動)釘住;變異(mutcheck,改動行59個):43殺死,餘16個中15個補案後轉殺、1個等價(`_.assign`之目標`{}`改`undefined`).2026-12-29(as1752):加第4點.2026-12-30(as1862):mssql可給`opt.schema`只列一個schema(R20),原〈已知限制〉移除.

## 改動範圍 → 測試

本套件無瀏覽器e2e.改建表清單之處理(`processTablesCore`、`tableNameOf`)者,另跑`api-mariadb`.改`src/WAutoSequelize.mjs`、`src/auto-sequelize.js`、`src/getSqlStmt.mjs`任一者,跑`unit-diaglog`、`api-diaglog`、`api-diaglog-wire`與`api-reject`四檔(皆為sqlite,另`api-diaglog-wire`含一案連`127.0.0.1:1`被拒之mssql真實驅動錯誤,無docker、不動使用者容器),改寫檔(`write`)者另跑`api-write`,改主鍵、外鍵、結果次序或表清單者另跑`api-result`;改型別與精度者另跑`unit-decimal`,改schema與外鍵查詢者另跑`unit-schema`,改預設值者另跑`api-default`,改型別對照、自動編號與外鍵者另跑`unit-types`,改sqlite之描述者另跑`api-generated`,改路徑者另跑`api-cwd`,改`src/`之匯入或`package.json`之`dependencies`者另跑`unit-deps`;以及R12、R13之`api-modelfile`、`unit-modelfile`、`unit-jsstr`、`api-params`、`unit-wrapguard`、`unit-compare`與R14之`api-close`;改寫入模型檔之任何外來文字站點須同步更新`unit-wrapguard`之`PINS`;改`src/dialects.js`、`default-value.js`、`ts-helper.js`(模型文字產生)另須比對`golden-contract.json`(R7).升版wsemi後三檔須重跑(`_diagCases`語料隨wsemi更新).升版`sequelize`、`mssql`(`tedious`)、`lodash`須另做R11之前後對照(升版前先取基準).全套:`npm test`.

## 測試依賴

`sqlite3`為devDependencies(2026-10-28加入,供`api-diaglog`以真sqlite實跑).npm 12之`allowScripts`會擋下其install腳本,繫結缺失時`require('sqlite3')`拋`Could not locate the bindings file`;補建方式:於`node_modules/sqlite3`下執行`node ../prebuild-install/bin.js -r napi`.

## 變異驗證

2026-10-28(autoseq-run01)對R1~R7共59個變異:58個殺死,1個等價存活;腳本與結果存於主控任務資料夾`agent-out/autoseq-run01-evidence/`.2026-10-29(mig-autoseq)對遷移後之`src/`共36個變異(reject/throw站點漏包或誤包固定詞彙、codes/nested/types/safeKeys/secrets/paths宣告缺漏、level錯置、logging恆開恆關、getDiag不讀opt、safe含錯誤訊息或sql、外鍵與建表站點、getSqlStmt白名單):35殺死(其中33個被`api-`行為測試殺死、1個被`unit-getSqlStmt`殺死、1個等價變異`M26`〔`diag.mask`取代`diag.err`,行為相同〕僅被原始碼盤點殺死),1個存活(`M19`非sqlite方言亦遮路徑,為多遮之fail-closed方向,不構成缺陷).結果見主控任務資料夾`agent-out/mig-autoseq-evidence/`之`mutation-result.json`與報告;腳本`mutate.mjs`為一次性(存於證據夾),重跑方式為對`src/`逐一套用變異後跑三個測試檔,離開碼非0即殺死.2026-10-31(autoseq)對R9、R10共23個變異(型別檢核移除/縮小/擴大/回顯值、reject不經`diag.err`、三個失敗站點不記錄/不呼叫callback/吞錯、外鍵失敗不即停、`generateText`不處理err、失敗不return、不關閉連線、建立輸出夾無try/吞錯/不return/重新拋出、postgres schema與一般清單站點不記錄、外鍵錯誤被丟棄):23殺死、0存活(首跑W4、W5因字串在註解中重複出現而NOAPPLY,以更精確之上下文重跑後殺死);變異對`./tmp/autoseq/mut`之副本套用,不動repo`src/`;腳本與結果存於主控任務資料夾`agent-out/autoseq-evidence/`.

2026-12-15(as1203)對R12、R13之改動:①自訂變異A組83個(裁示1之各站點逐站改回未跳脫串接、裁示2之形狀判斷還原、裁示4序號取最後者、裁示5讀兩次等):72殺死、11存活;存活者中S15(`sequelize.fn`之名)、S16(`sequelize.literal`之字)為等價(其內容受`isFnDefault`之識別字形狀與`DATE_LITERALS`固定關鍵字限制,字元皆不需跳脫,跳脫前後逐字相同),S18(bit之常數`'1'`、`'0'`)為等價,其餘8個(S11、S19、S21、S23、S24、R2d、F06、P09)補案後重跑8/8殺死;②守門組30個(`unit-wrapguard`之站點與盲點)30/30殺死;③NUL檢查組(storage、directory之NUL檢查移除、訊息改回顯)4/4殺死;④`closeQuiet`組7個(吞拒絕處理器移除、同步拋錯重拋、三個結束路徑改回直接呼叫、不呼叫`close`、不處理回傳之promise):首輪6殺死、1個(重拋同步拋錯)因測試懸置而逾時,縮短時限後7/7殺死;⑤一般變異(`mutcheck`預設運算子,抽樣300/945):231殺死、49存活、20逾時;逾時者皆為「promise永不結束」類(reject站點被刪、`callback`不被呼叫),因測試檔之describe時限(60~180秒)長於工具之單一變異時限而記逾時,故`api-params`、`unit-modelfile`、`api-modelfile`之describe時限縮為20秒(各案皆為毫秒至數百毫秒);補案15個(非字串之bit預設值與空型別、查詢之同步拋錯、同欄多列合併、主鍵與外鍵並存、無原型之描述結果、`DEFAULT NULL`、`tables`之屬性描述、無效檔名序號之首位、sqlite識別字之關鍵字首尾與非字串、反斜線與NUL在首位、代理字元範圍之首尾、`parseEnum`之跳脫與未閉合、host預設)後重跑54個(全部逾時者與非等價之存活者)54/54殺死;其餘15個存活者14個為等價(M003 `getStoragePaths`之空路徑守門:哨兵於218案全程0次;M056、M059 `closeQuiet`:15種關閉回傳形狀與原版逐項相同,負對照不同;M109 `PRAGMA table_info`之`raw: true`:`type: SELECT`無model時加不加列相同;M220~M222、M230、M236、M237、M273、M274、M278、M279 `js-str.js`之冗餘守門與位數:窮舉41萬字串×2種引號與13.7萬`ENUM(…)`字串與原版逐筆相同,對照變異有差異),1個(M137)為`typescript`選項分支(`WAutoSequelize`未轉傳,公開介面不可達).證據腳本與輸出存於該輪報告之附件資料夾,不入本庫.已知限制:工具逾時之計算隨機器負載而變,掛起型變異宜以較短之測試時限判殺.
