# 規則帳本

本檔為套件設計與開發階段之規則帳本(藍圖),為要求程式碼須長成什麼樣,或由規格產出之測試(項目/說明/流程)有哪些,包含軸、單一擁有者、已知限制、破壞性變更紀錄,以及對應是哪些測試檔案或指令等,由agent自行編列、擴充與維護.當前已做到哪些記於`sgud/state/state.md`.過長時依類型拆為`rulebook_<類型>.md`,本檔只留索引.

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
| R11 | 相依(`sequelize`、`mssql`/`tedious`、`lodash`、`eslint`)升版後,同一資料庫結構所產生之模型檔須逐位元組不變(前後對照) | 前後對照(未入庫,取法見R11);`npm test`全套 |
| R12 | 資料庫內之文字一律只是字串:寫入模型檔經單一出口`src/js-str.js`轉字串字面值;程式碼與文字以旗標區分;寫入SQL之名稱依方言跳脫;`__proto__`等名稱保有 | `test/api-modelfile.test.mjs`、`unit-modelfile`、`unit-jsstr`(第1238項起為wsemi接線與寫法釘住)、`unit-wrapguard`(守門,含G3:`js-str.js`之wsemi匯入與薄包裝)、`api-dist`(第1238項新增:以`gDistRollup.mjs`之設定建出dist後實跑)、`unit-compare`(對拍) |
| R13 | 參數與檔名:`opt`以`getOptReader`讀一次不寫回、型別與範圍檢查以固定字串reject、表名不可作為檔名者整批reject、同步throw改reject | `test/api-params.test.mjs`、`api-modelfile`(T7) |
| R14 | `run`之callback(promise之了結)於連線關閉完成後才呼叫;sqlite開檔失敗者不等(其`close()`永不完成) | `test/api-close.test.mjs`、`unit-modelfile`(U8)、`unit-diaglog`(R10) |
| R15 | 建表清單之元素形狀:字串或`{ tableName, schema }`物件,一律經`tableNameOf`取表名字串;同名而分屬不同schema之表以固定訊息拒絕 | `test/api-mariadb.test.mjs`、`unit-modelfile`(U10、U13)、`api-result`(R15) |
| R16~R18 | 主鍵兼外鍵、省略目標欄之外鍵、空白欄名;寫檔之結算與同時數上限;`tables`、`foreignKeys`之次序 | 見分冊`rulebook_result.md` |

## R1 診斷輸出單一出口

**規則**:`src/`內程式碼不得出現`console`;所有診斷輸出(傳給sequelize之`logging`函數、舊`console.error(err)`站點)皆經wsemi之`getDiag`(`wsemi/src/getDiag.mjs`)所回傳之`diag`,於`WAutoSequelize.mjs`建立;本套件**不得另寫**遮罩、摘要、出口或錯誤副本函數(`src/getDiag.mjs`於2026-10-29 mig-autoseq刪除;遮罩規則之單一擁有者為wsemi,見R8).`new Sequelize(...)`一律明給`logging`:只接受函數,其餘(未給、`true`等)一律`false`,不得落回sequelize預設logger(`console.log`),亦不引發`SEQUELIZE0002`.呼叫端自帶之`Sequelize`實例(`database`傳實例,未文件化)保有其自身logger,不屬本套件可控範圍(README〈Not covered〉).`WAutoSequelize.mjs`可`import`之模組須列於`toolg/gDistRollup.mjs`之external(sequelize、async、fs、path、eslint)或為相對路徑/wsemi(由rollup打包);wsemi之依賴閉包不靜態`import`Node內建模組(wsemi端保證),dist建置以`./tmp/<案名>/dist`驗證.

**盤點指令**(可重跑,期望`console`無任何命中):

```
Grep pattern: \bconsole\b   path: src   (排除註解後應為空)
Grep pattern: new Sequelize path: src   (只應出現在 src/auto-sequelize.js 之 AutoSequelize 建構函式)
```

**站點全集**(console出口與logging):

| 站點 | 處置 |
|---|---|
| `src/auto-sequelize.js` `new Sequelize(...)`(建構函式) | 已套:`_.assign({}, options, { logging: 函數或false })`;`WAutoSequelize`依`opt.logging`給函數或`false` |
| `src/auto-sequelize.js` `mapTables`(外鍵查詢失敗) | 已套:`self.logErr('foreign keys catch', err)` |
| `src/auto-sequelize.js` `generateText`(建表清單或描述表失敗) | 已套:`self.logErr('tables catch', err)` |
| `src/WAutoSequelize.mjs`、`dialects.js`、`sql-string.js`、`ts-helper.js`、`getSqlStmt.mjs` | 無console,可留 |

**注入方式**:診斷單一出口`diag`宣告於`WAutoSequelize.mjs`,故由它建立`logErr(label, err)`(內部呼叫`diag(label, diag.brief(err), () => err, 'error')`)以第5個建構參數傳入`auto-sequelize.js`(CommonJS;其載入wsemi之ESM函數見R12〈第1238項〉與R15);未給者為空函數(`AutoSequelize`非套件匯出,僅內部使用).

**測試**:`unit-diaglog`〈R1〉(掃`src/`程式碼無console、無自寫遮罩函數名、`getDiag.mjs`已刪、wsemi相依版本≥1.9.31)、`api-diaglog`〈R1〉(直接建構`AutoSequelize`驗`options.logging`只收函數、無`SEQUELIZE0002`警告;`WAutoSequelize`預設無任何輸出).

## R2 預設安全

**規則**:未給診斷選項時,成功路徑console完全無輸出;失敗路徑只輸出固定標籤與`safe`摘要(`{ errType, errCode }`),不含SQL全文、表名、錯誤訊息、堆疊、路徑、帳號、密碼;摘要由wsemi之`getDiagBriefErr`(經`diag.brief`)產生:`errType`為內建錯誤類別名或本套件宣告之`types`(sequelize連線與查詢類錯誤之`name`,如`SequelizeConnectionError`),其餘一律`Error`;`errCode`限系統錯誤名、Node代碼與本套件宣告之集合(`sqlite`、`mysql`、`mssql`、`sqlstate`,自身或`original`、`parent`之`code`),不用樣式、整數只收集合明列者;`safe`之鍵白名單為`stmt`、`errType`、`errCode`(`safeKeys`).舊版以`console.error`輸出者,預設摘要與細節仍走`console.error`(`level: 'error'`);SQL紀錄(舊走`console.log`)仍走`console.log`(預設level).

**標籤全集**:`sql`(SQL紀錄)、`foreign keys catch`(外鍵查詢失敗)、`tables catch`(建表清單或描述表失敗).新增站點須新增標籤並補測試與README.

## R3 opt.logging 與 opt.logDetail

**規則**:`opt.logging === true`才紀錄SQL(預設`false`);預設只輸出`sql { stmt: <白名單首字> }`,白名單見`getSqlStmt.mjs`之`STMTS`(其餘`OTHER`);傳給sequelize者為函數(從不為`true`,故無`SEQUELIZE0002`棄用警告).`opt.logDetail === true`時console輸出`(label, 遮罩後細節)`:SQL全文為`console.log('sql', sql全文)`(sql全文與修前逐條相同),錯誤為`console.error(label, 錯誤副本)`(副本由wsemi之`maskDiagCopy`產生,為`Error`,類別名保留於`name`);`logDetail`單獨(`logging`未開)不輸出SQL.**2026-10-29起不再有`bare`**(舊版光杆輸出格式不保留,README〈Breaking changes〉).

## R4 opt.funLog 與選項型別

**規則**:`opt.funLog(label, safe, detail)`為函數才生效;生效時診斷輸出只交給它(不寫console,`logDetail`亦不另寫);`detail`為遮罩後之副本(SQL字串或錯誤副本),無細節者只收兩個引數.型別錯誤之`logging`/`logDetail`/`funLog`、讀取選項時拋錯者,一律忽略並用預設,不使`WAutoSequelize`拋錯(`logDetail`/`funLog`由`getDiag`各自try讀取;`logging`由`WAutoSequelize`以try讀取;與本套件其他選項一致:`port`以`toInteger`轉換、`directory`/`host`未給即用預設).

## R5 診斷輸出不影響流程

**規則**:`funLog`拋錯、回傳reject之promise、`getDetail`拋錯、console拋錯,皆吞下(wsemi之`getDiag`保證);不得影響resolve/reject內容與時機,不得產生unhandledRejection.

## R6 遮罩

**規則**:遮罩規則之單一擁有者為wsemi(`getDiagSecrets`、`maskDiagText`、`maskDiagCopy`、`maskDiagErr`;wsemi `sgud/rule/rulebook_diag.md` R-DIAG-01),本套件只宣告秘密來源:`getDiagSecrets({ username, password, paths })`,其中`paths`為sqlite檔案路徑(`storage`未給時為`database`)之原樣、正規化與絕對路徑(`getStoragePaths`);非sqlite方言無路徑.診斷輸出(`logDetail`、`funLog`之細節)用`detail`清單:密碼(不設長度下限)、`帳號:密碼`、單獨帳號(≥3字元)、sqlite路徑,各取編碼形式;對外錯誤值(R8)用`reject`清單:只含憑證(密碼≥4字元、`帳號:密碼`、連線字串帳密),不含單獨帳號與儲存路徑.

**已知限制**:①帳號<3字元單獨出現不遮罩(`帳號:密碼`並列形式仍遮罩);②`host`、非sqlite之`database`名稱不是憑證,不遮罩(`logDetail`/`funLog`細節可含之);③`reject`清單之短密碼(<4字元)不遮(對外錯誤值);④其餘見dspec〈診斷輸出與遮罩〉§5與wsemi R-DIAG-01.

## R7 回傳契約不變

**規則**:成功路徑只有診斷輸出與外來值中的憑證可以改變.resolve值`{ tables, foreignKeys }`、模型檔內容、固定詞彙reject訊息(`need database`/`need username`/`need password`/`need dialect`/`need port`)、缺少驅動時同步拋出之Error(無憑證者為原物件)皆與修前相同.**失敗路徑自2026-10-31(autoseq,排程第188項)起改變**:建表清單、描述表與外鍵查詢失敗不再「只記錄」(修前:建表失敗resolve空結果、外鍵失敗照常建模),一律reject,見R10;`opt.directory`無法建立不再懸置,見R9.資料庫沒有表(清單為空)不是失敗,仍resolve`{ tables: {}, foreignKeys: {} }`(以`api-reject`〈R10 資料庫沒有表不是失敗〉鎖定).

**對照基準**:`test/tools/golden-contract.json`為2026-10-28於修前`src/`對`test/tools/diagFixture.mjs`之夾具(depts/users兩表)產生之回傳值與模型檔內容,及修前console輸出行(`oldLines`;2026-10-29起僅用其sql全文,輸出格式已變).重產須有授權且須證明修前行為(用修前碼產生).2026-12-29(as1752)依主控裁定刪去`users.js`之`references: "[object Object]",`一列(見R16),其餘內容未動.

## R8 診斷輸出與遮罩(依dspec〈診斷輸出與遮罩〉、wsemi R-DIAG-01)

依據:主控跨套件規格〈診斷輸出與遮罩〉(原則D1~D5、裁定Q1~Q3與P1~P9)、wsemi `sgud/rule/rulebook_diag.md` R-DIAG-01(共用模組之行為).本套件之規則:

1. **外來值經`diag.err`**(D3、設計§6.5):後端/驅動/fs回呼拋出或reject之值,於catch站點包`diag.err(v)`;**套件自身以固定詞彙組成之reject不包**(固定字串挖空可反推短密碼).含憑證者為保型副本、無憑證者為原物件(身分不變);只遮憑證,不遮單獨帳號與儲存路徑(Q3).
2. **逐筆`err`於建立時`diag.mask`**:本套件之回傳值無逐筆`err`(僅`{ tables, foreignKeys }`),不適用;`'error'`事件無.
3. **宣告**(`WAutoSequelize.mjs`):`secrets`(帳號、密碼、sqlite路徑)、`codes: ['sqlite', 'mysql', 'mssql', 'sqlstate']`、`nested: ['original', 'parent']`、`types`(12個Sequelize…Error之`name`)、`safeKeys: ['stmt']`;label只用固定識別字.設計表(§4.1)僅列`codes: ['sqlite','mysql','sqlstate']`與`nested`,本套件支援mssql方言(`ELOGIN`等為既有摘要、既有測試)故加`mssql`,並因wsemi以`name`判類別名而宣告`types`(否則`errType`由`ConnectionError`退為`Error`).
4. **`bare`/`method`/`isErr`換為`level`**:`logSql`用預設(`log`,stdout)、`logErr`用`'error'`(stderr),逐站由`api-diaglog`驗串流.
5. **共用語料接線**:`api-diaglog-wire`以`wsemi/src/_diagCases.mjs`之wire案(wsemi 1.9.116時24案)驅動:適用17案(T01 T07 K01 K09 V02 E01 E07 P01 S07 C01 R01 R04 R07 R11 R12 R28 O01)經本套件真實站點,不適用7案(R02 O15 A01 A07 A11 C14 U22,原因見該檔);R28(錯誤持有共用之連線資源:agent、socket、http2 Session、undici分派器,reject副本內為`[Object]`,不含憑證亦為副本)經寫檔與建表清單兩路reject斷言語料期望;語料新增wire案時分類斷言失敗而須歸類.

**站點 × 處置表**(盤點指令:`Grep pm\.reject|\bthrow\b|logErr|\bdiag\(|\bconsole\b path: src`;2026-10-29盤點):

| # | 站點 | 值來源 | 處置 | 測試 |
|---|---|---|---|---|
| 1~5 | `WAutoSequelize.mjs` `pm.reject('need database'/'need username'/'need password'/'need dialect'/'need port')` | 本套件固定詞彙 | 不包`diag.err` | `api-diaglog-wire` R07;`api-diaglog` R7;`unit-diaglog` R8(原始碼盤點) |
| 5b | `WAutoSequelize.mjs` `pm.reject('invalid opt.directory: must be a string')`(`directory`不是`null`亦非字串,連線前) | 本套件固定詞彙(不回顯值) | 不包`diag.err` | `api-reject` R9(12種非字串值)、`api-diaglog-wire` R8b(密碼為`invalid`時仍原字串);`unit-diaglog` R8 |
| 6 | `WAutoSequelize.mjs` `pm.reject(diag.err(err))`(`auto.run`之callback) | 建表清單、描述表、外鍵查詢(R10)、建立輸出資料夾(R9)與寫出模型檔之後端/fs錯誤(外來值;路徑中表名可含密碼) | `diag.err` | `api-diaglog-wire` R8a(EISDIR真實錯誤、含憑證副本、無憑證原物件)、R8c R01 R04 R28 R11 R12(寫檔與建表清單兩路);`api-reject` R9 R10 |
| 7 | `WAutoSequelize.mjs` `throw diag.err(err)`(建構`AutoSequelize`之catch) | sequelize同步拋出(缺少驅動等,外來值) | `diag.err` | `api-diaglog-wire` R8a同步拋出;`api-diaglog` R7(缺少驅動) |
| 8 | `WAutoSequelize.mjs` `logSql`→`diag('sql', { stmt }, () => sql)` | sql紀錄 | 診斷輸出;level預設log;safe僅`stmt`;細節由`getDiag`以detail清單遮罩 | `api-diaglog` R3 R4 R6 |
| 9 | `auto-sequelize.js` `logErr('foreign keys catch', err)`→`diag(label, diag.brief(err), () => err, 'error')` | 外鍵查詢失敗(外來值) | 診斷輸出;level error;其後`callback(err)`即停(R10,不再描述表),由站6reject | `api-diaglog` R2 R3 R4 R5 R10;`api-diaglog-wire` R8c(經語料);`api-reject` R10 |
| 10 | `auto-sequelize.js` `logErr('tables catch', err)`(三處:`failTables`〔`showAllTables`與postgres指定schema之清單查詢失敗〕、描述表失敗) | 建表清單/描述表失敗(外來值) | 診斷輸出;level error;其後`callback(err)`,`generateText`遇err關閉連線並結束(不產生模型檔),由站6reject | 同上;postgres指定schema一處以`api-reject`〈R10 postgres指定schema〉模擬 |
| 11 | 結果物件逐筆`err` | 無此欄位 | 不適用 | `api-diaglog-wire` R8a(回傳值鍵僅`tables`、`foreignKeys`) |
| 12 | `'error'`事件 | 無 | 不適用 | — |
| 13 | console出口 | `src/`無console | 不適用 | `unit-diaglog` R1 |
| 14 | `auto-sequelize.js` `write()`之`fs.mkdirSync`(及typescript選項才有之`fs.writeFileSync`,本套件未轉傳) | 原:同步throw於promise `then`內之回呼鏈(懸置);**2026-10-31起**:`mkdirSync`置於try內,失敗`return callback(err)`,由站6reject(R9) | 已修(R9) | `api-reject` R9;`unit-diaglog` R10(`mkdirSync`全檔恰一處且於try內) |
| 15 | `src/sql-string.js`三處`throw new Error(… + 值)` | `escape`僅於`auto-sequelize.js`以`_.isString`守門後呼叫;`format`、`formatNamedParameters`無呼叫點(不刪除,只提出) | 不可達,不適用 | `unit-diaglog` R8(原始碼盤點) |

站點盤點由`unit-diaglog`〈R8〉以原始碼逐行鎖定:`diag(`呼叫恰2行、`pm.reject(`恰7行(5固定+1`invalid opt.directory`固定+1`diag.err`)、`throw`恰1行、`logErr(`於`auto-sequelize.js`恰3行(`failTables`、外鍵、描述表)且各接`callback(err)`、宣告字面值、`sql-string.js`之throw恰3處且不可達.新增站點須同步更新該測試與此表.

**(已修,2026-10-31 autoseq)** 原〈範圍外之觀察〉:`directory`指向既有檔案時`write()`內同步`fs.mkdirSync`拋`EEXIST`,成為`unhandledRejection`且promise永遠pending(2026-10-29 mig-autoseq實測,修前即如此)——已依R9修正.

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

**規則**:升級`sequelize`、`mssql`(實為其相依`tedious`)、`lodash`、`eslint`等相依後,對**同一個資料庫**(同一結構)以升版前、升版後之碼各產生一次,所有模型檔須逐位元組相同,回傳值`{ tables, foreignKeys }`遞迴排序鍵後相同(`tables`、`foreignKeys`之鍵順序取決於各表非同步查詢之完成順序,同碼兩次亦不同,屬既有不定行為,不屬變更);不得改`src/`去遷就升版造成之差異,差異須先回報.升版相依下限寫於`package.json`(宣告下限提高至目標版).

**why**:①模型檔內容為本套件對外之主要產出(R7),相依升版只應改變驅動與工具,不應改變產出;②單元測試以sqlite對golden(`test/tools/golden-contract.json`)只涵蓋sqlite方言,mssql方言之`describeTable`、外鍵查詢與型別字串轉換(`auto-sequelize.js`之mssql分支)無入庫測試,升版須以真實資料庫補上;③sequelize 6之mssql方言載入的是`tedious`而非`mssql`(`lib/dialects/mssql/connection-manager.js`:`_loadDialectModule("tedious")`),devDependencies之`mssql`只為取得`tedious`,故「mssql升版」之實質為tedious升版(10.0.2→12.7.x,tedious 16.7.1→20.3.x),須查證sequelize之mssql方言是否相容(升版前後該目錄逐位元組相同,且以真實MSSQL驗證).

**取法**(可重跑;腳本為一次性,存於主控任務資料夾證據夾,不入庫):
1. **升版前**(`npm install`之前)先以既有`node_modules`產生基準:以Docker既有之`mcr.microsoft.com/mssql/server:2022-latest`起臨時容器(自訂名稱與埠,用完`docker rm -f -v`),建一個含多種欄位型別(int identity、nvarchar、nvarchar(max)、bit、uniqueidentifier預設`newid()`、decimal、datetime2、text、varbinary、money、rowversion、計算欄位、sql_variant等)、預設值(含`(getdate())`、`N'…'`、含單引號者)、主鍵(單一、複合)、外鍵、唯一鍵、含空白表名之資料庫,對它與一個sqlite夾具各呼叫`WAutoSequelize`一次,存模型檔與回傳值.
2. 同碼再產生一次,確認模型檔位元組相同、回傳值僅鍵順序不同(確認比對基準可重現);比對腳本須以「改一個字之複本」做負向對照,確認會判不同.
3. `npm install`升版,對**同一個容器內之同一資料庫**再產生一次並比對;另以舊版相依(`npm install --prefix ./tmp/<夾>`於暫存夾裝舊版)對同一資料庫跑錯誤情境(密碼錯、資料庫不存在、埠關閉、主機不存在)與SQL敘述,比對`errType`/`errCode`/訊息.
4. 全套`npm test`、`eslint`(同組態對`src`、`test`、`toolg`、`g.mjs`)前後輸出須相同.

**盤點指令**(可重跑):`Grep pattern: _\.[A-Za-z]+ path: src`(列出本套件用到之lodash函數,升版時對照其發行說明是否涉及);`Grep pattern: require\(|import  path: src`(本套件載入之模組,確認未直接載入`mssql`).

**已知(ms116實測)**:lodash 4.17.21→4.18.1變動之模組為`unset`/`omit`(原型污染修補)、`template`、`random`、`fromPairs`、`compact`、`orderBy`(多為文件或語法),本套件皆未用;sequelize 6.37.1→6.37.8之`lib/dialects/mssql/`逐位元組相同,變動在`abstract/query-generator.js`(JSON cast白名單、mysql數值轉字串)、`sql-string.js`(oracle日期函數驗證)、`oracle/query-generator.js`、`postgres/query-interface.js`(外鍵查詢加schema),本套件之外鍵查詢使用自身`dialects.js`而非queryInterface之`getForeignKeyReferencesQuery`;tedious 16→20之預設值(`encrypt:true`、`trustServerCertificate:false`〔sequelize覆寫為`true`〕、TDS 7_4、連線逾時15秒、埠1433、`useUTC:true`)相同,破壞性變更為Node最低版本(17:去Node 16/19;18:內建型別宣告;19:Node>=18.17、`AbortSignal`處理重構;20:Node>=22),mssql 11:Node>=18與tedious更新、12:設定物件不再被複製、12.7:支援tedious 20.

## R12 資料庫內之文字只是字串(2026-12-15,as1203)

**規則**:
1. **單一出口**:寫入模型檔之每一段外來文字(表名、欄名含camelCase、外鍵目標表與欄、列舉值、無法對應之型別字串、註解、預設值、`additional`之鍵與值、`tableName`、`singular`、`plural`)一律經`src/js-str.js`之函數(`jsStr`、`jsKey`、`jsProp`、`jsVal`、`jsEnum`、`jsPlain`、`jsLen`)轉為JS字串字面值,其內容永遠不會成為程式碼.跳脫:反斜線、所用之引號、控制字元(含換行、NUL)、U+2028、U+2029、雙向控制字元、單獨之代理字元;**不因名稱含引號而拒收**.**第1238項起**,`jsStr`、`jsKey`為wsemi之`cvJsStr`、`cvJsKey`(`wsemi/src/cvJsStr.mjs`、`wsemi/src/cvJsKey.mjs`,1.9.115起)之薄包裝,**跳脫規則之擁有者為wsemi**,本套件不再自備`RE_ESC`、`NAMED`、`hex`;`jsStr`先`typeof v === 'string' ? v : String(v)`再交`cvJsStr`(wsemi對非字串拋`invalid v: must be a string`,故轉字串留在本套件;`jsKey`同,先轉字串再交`cvJsKey`),`jsKey`之預設引號沿用wsemi之單引號(與修前相同).`String(v)`轉換失敗(無原型之物件、`toString`拋錯)者拋`TypeError`,由`generateText`之try轉為reject,不寫任何檔.
2. **程式碼與文字以旗標區分,不以字串形狀**:`sequelize.fn('<名>')`僅當預設值恰為識別字(可含點)加`()`(`isFnDefault`)且未被標為已知字串;日期型別(`date…`、`timestamp…`)之固定關鍵字(`DATE_LITERALS`)為`sequelize.literal('…')`;其餘一律字串.sqlite之`describeTable`只給去引號之文字,無法分辨`'x()'`與`x()`,故`fixSqliteDefaults`依`PRAGMA table_info`原文,為`'…'`字串字面值者還原其內容(`''`為單引號)並以`TEXT_DEFAULTS`(WeakSet)標為已知字串.mssql僅`N'…'`去N.已移除:`/^sequelize\.[^(]+\(.*\)$/`之形狀判斷、`_.trim(…,'"')`、`_.trimStart(…,'N')`、預設值經SQL跳脫.bit預設值為字串`'1'`、`'0'`(同修前).`comment`等非型別屬性不經型別對應表(`jsPlain`:空值原樣、`''`為`""`、其餘雙引號字串).
3. **`__proto__`、`constructor`**等表名與欄名於模型檔(計算鍵`['__proto__']`)與回傳之`tables`、`foreignKeys`皆保有(寫入用wsemi之`setOwnKey`、讀取用`getOwn`,一律只認自有屬性;`setOwnKey`之鍵只收字串,可能不是字串者先`String()`;`restoreProto`由原型取回mysql/postgres/mssql之`__proto__`欄).
4. **寫入SQL之外來文字**(外鍵查詢與表清單查詢之表名、資料庫名、schema)依方言跳脫(`src/dialects.js`):sqlite識別字`quoteSqlite`(只含文字、數字、組合記號、底線、`$`且首字非數字且非關鍵字者原樣,故普通名與非ASCII名之SQL同修前;其餘雙引號包住、內部雙引號加倍)、mysql與mariadb`escMysql`(反斜線跳脫)、postgres`escPg`(單引號加倍;含反斜線改`E'…'`)、mssql`escMssql`(單引號加倍,修前`addTicks`會刪去名稱內之引號;非ASCII加`N`前綴).名稱含空白、連字號、點、引號與保留字(`order`)者查詢須成功.
5. **普通名稱之輸出與修前位元組相同**,以對拍工具證明(見〈對拍〉),刻意差異逐項列於報告與README〈Breaking changes〉.

**站點全集**(`Grep pattern: jsStr\(|jsKey\(|jsProp\(|jsVal\(|jsEnum\(|jsPlain\(|jsLen\( path: src`可重跑;行號為2026-12-15之值):

| 站點(`src/auto-sequelize.js`) | 外來值來源 | 處理 | 測試 |
|---|---|---|---|
| :106 `sequelize.fn(…)`之名 | 預設值(資料庫) | `jsStr`;僅`isFnDefault`且非已知字串 | `unit-modelfile`U3、`api-modelfile`T5 |
| :109 `sequelize.literal(…)` | 預設值 | `jsStr`;僅日期型別之固定關鍵字 | 同上 |
| :112 bit預設值 | 套件常數`'1'`、`'0'` | `jsStr`(等價) | `unit-modelfile`U3 |
| :116 字串預設值 | 預設值 | `jsStr`;mssql先去`N'…'`之N | 同上 |
| :122、:536 非字串預設值、`allowNull` | 描述物件 | `jsVal` | `unit-modelfile`U3 |
| :129、:132 無法對應或空之型別字串 | 型別(資料庫) | `jsStr(…,'"')`、`jsPlain` | `unit-modelfile`U4、`api-modelfile`T4 |
| :138、:150、:161 長度括號 | 型別 | `jsLen`:只取`(數字)` | 同上 |
| :451 `sequelize.define(…)`之名 | 表名 | `jsStr` | `api-modelfile`T1、`unit-modelfile`U5 |
| :480 欄名 | 欄名 | `jsKey`(`__proto__`為計算鍵) | `api-modelfile`T2、`unit-modelfile`U5 |
| :488、:498 列舉值 | postgres `special`、mysql型別字串 | `jsEnum`、`parseEnum` | `unit-modelfile`U1 |
| :523、:524 `references.model`、`key` | 外鍵目標表與欄 | `jsStr` | `api-modelfile`T3、`unit-modelfile`U5 |
| :560、:561 其他屬性之鍵與值(comment等) | 描述物件 | `jsProp`、`jsPlain` | `unit-modelfile`U2 |
| :574 `field` | 原欄名(camelCase時) | `jsStr` | `api-modelfile`T2 |
| :597 `tableName`、:614、:615 `singular`、`plural` | 表名 | `jsStr` | `api-modelfile`T1(含`additional.name`) |
| :619、:620 `additional`之值與鍵 | 使用端選項(本套件未開放) | `jsStr`、`jsProp` | `api-modelfile`T6 |
| :257 `PRAGMA table_info(…)` | 表名 | `quoteIdent` | `unit-modelfile`U6、`api-modelfile`T1 |
| `src/dialects.js`:56 sqlite外鍵查詢、:94、:95 mysql、:164 postgres外鍵、:216 postgres表清單、:247 mssql | 表名、資料庫名、schema | `quoteSqlite`、`escMysql`、`escPg`、`escMssql` | `unit-modelfile`U6(五方言逐字比對SQL)、`api-modelfile`T3(sqlite實跑) |

範圍外(列為不可達,不改):`typescript`選項分支(`tableName`之`tsHelper.model.getModelFileStart`、`tsHelper.def.getMemberDefinition`、`getTableDefinition`;`WAutoSequelize`未轉傳該選項)、`tables`/`skipTables`選項分支(未轉傳);`src/ts-helper.js`含28處外來值串接,以`unit-wrapguard`之`knownTotal`釘住.

**守門**:`test/unit-wrapguard.test.mjs`以ESLint `Linter`加自訂規則掃`src/auto-sequelize.js`、`src/dialects.js`、`src/ts-helper.js`:含字串字面值之`+`串接、`+=`右側、模板字串、`.concat`之每一運算元,預設拒絕(須為包裝函數之呼叫、審查過之非外來值〔`allow`:縮排、屬性名常數、已包裝之運算式文字、筆數〕或範圍外〔`known`〕);`join`、`concat`、`replace`、`raw`、展開、`String()`等掃描盲點以筆數釘住(`counts`).新增或移動站點須同步更新該檔之`PINS`並逐項審查;自測含盲點與CRLF之樣本、`eval`/`vm`/`child_process`之禁用、變異鑑別(把任一包裝改回裸串接,守門須轉紅).指令:`npx mocha --no-parallel test/unit-wrapguard.test.mjs --timeout 180000`.

**對拍**:`test/tools/compareOut.mjs`(`node test/tools/compareOut.mjs --old <修前根> --new <現行根> --out <輸出夾>`;修前根須含`src/`及其`node_modules`解析)對語料(既有夾具、全部型別分支、預設值矩陣、四方言注入、11種選項變體)產出之整個輸出樹取雜湊逐檔比對,`unit-compare`證明該工具會抓到「多一檔」「少一檔」「改一個數字」及其他變異.輸出須相同或差異全為已列之刻意差異.

**測試與修前紅**:`api-modelfile`27案、`unit-modelfile`46案、`unit-jsstr`16案、`unit-wrapguard`11案、`unit-compare`7案、`api-params`16案(全套218案);最終版測試對修前`src/`副本之紅(逐檔以修前src為根跑,逾時60秒):`api-modelfile`20/27、`unit-modelfile`36/46、`api-params`8/16、`unit-wrapguard`5/11紅,`unit-jsstr`(16案)因修前無`js-str.js`整檔無法載入;既有測試之改寫:`api-diaglog-wire`1/29、`api-diaglog`2/39、`unit-diaglog`4/10紅(同步throw改reject、reject站點全集、`closeQuiet`),`api-reject`16案全過(行為不變).

**已知限制(第三方,fail-closed)**:①sqlite之`describeTable`以`result[name]=desc`組結果(sequelize 6.37.8),欄名為`__proto__`者改了原型,其後`for…in`拋`TypeError`,整批reject;表名含反引號者`PRAGMA TABLE_INFO(\`…\`)`失敗,亦reject.②mysql、postgres、mssql之`describeTable`同樣累積,`__proto__`欄由`restoreProto`取回(以注入式測試驗證,無真實連線).③sqlite空型別寫為`type: ""`(sequelize `define`可能拒收).④預設值為`x()`之文字,於非sqlite方言無法與函數呼叫分辨(描述資訊不含此分辨),依形狀視為函數.⑤mssql `describeTable`對Unicode預設值之處理為第三方行為.⑥pg之ENUM型別字串於回傳之`tables`中為引號跳脫後之形式;mysql、mariadb之列舉型別由sequelize之`describeTable`把開頭之`enum`轉為`ENUM`(不分大小寫),本套件只認大寫(`api-mariadb`〈R12〉以小寫之原始列守住).⑦sqlite新增一次`PRAGMA table_info`查詢(不計入`logging`紀錄).⑧兩表僅大小寫不同於Windows檔案系統同檔、`camelCaseForFileName`使兩名映成同檔:範圍外,可行作法為寫檔前以最終檔名(不分大小寫)去重並整批reject,本輪未做.⑨(外審,皆修前即有、範圍外,README〈Breaking changes〉已載)postgres、mssql之預設值於sequelize之`describeTable`即被改寫(去引號與型別轉換),文字預設值形如`task()`者寫為`sequelize.fn('task')`;sqlite之`table_info`不含生成欄(模型缺該欄),表名含`PRAGMA INDEX_LIST`等字樣者sequelize誤判結果形狀;postgres外鍵查詢只比對`relname`(他schema有同名表時可能配錯)、mssql外鍵查詢以`OBJECT_ID(ccu.table_name)`解析(名稱含`.`者被當多段名稱)、mysql跳脫於`NO_BACKSLASH_ESCAPES`模式下含單引號之名稱失效;表名加`.js`超過檔案系統上限(Windows 255字元)者`isFileName`(wsemi,無長度檢查)放行而寫檔時以fs錯誤reject(其餘表之檔照常寫出,見R17);`camelCase`選項於`WAutoSequelize`未轉傳(僅直接用`AutoSequelize`類別者可能遇欄名撞名).

**第1238項(2026-12-15,js1238):`jsStr`、`jsKey`改為wsemi `cvJsStr`、`cvJsKey`之薄包裝**:
- **做法與取捨**:`src/js-str.js`(CommonJS)以`let cvJsStr = require('wsemi/src/cvJsStr.mjs').default`、`let cvJsKey = require('wsemi/src/cvJsKey.mjs').default`取函數(Node之`require()`載入ESM回命名空間物件,函數在`.default`,先以`node`直接執行原始碼實測)。`jsStr(v, quote)`=`cvJsStr(typeof v === 'string' ? v : String(v), { quote })`;`jsKey(name)`=`cvJsKey(typeof name === 'string' ? name : String(name))`(預設單引號,同修前);`RE_ESC`、`NAMED`、`hex`移除(`rg -n "RE_ESC|NAMED" src/`為0);其餘7個函數(`jsProp`、`jsVal`、`jsEnum`、`jsPlain`、`jsLen`、`isFnDefault`、`parseEnum`)不動。**備選方案未採用**:改由`WAutoSequelize.mjs`(ESM)匯入wsemi後以參數交給`auto-sequelize.js`,或把`js-str.js`改為ESM並調整匯入端;因rollup(`@rollup/plugin-commonjs`預設選項)打包時保留命名空間形狀,UMD與原始碼用同一寫法即可,無須兩邊猜(不使用`x.default || x`之寫法)。以`test/api-dist.test.mjs`(以`toolg/gDistRollup.mjs`之設定由目前`src`建出dist至`test/_tmp/api-dist/`後實跑,含`__proto__`表名、孤立代理之案)與`unit-wrapguard`之G3(原始碼只准以上述兩行匯入、只准薄包裝、不得復現自備之跳脫常數)守之。
- **與修前之唯一函數層差異**:`jsKey`對非字串先轉字串(修前以嚴格比對`name === '__proto__'`判斷,`{toString(){return '__proto__'}}`之類非字串得字串形式`'__proto__'`,即以賦值設定原型之潛在錯誤);現與`jsProp`之先轉字串語意一致。正式路徑之鍵恆為字串(物件鍵或表清單),此差異不可達,以`unit-jsstr`之案釘住。
- **逐位元組對拍**(修前`src/`之複本對改後;腳本與輸出隨報告附,不入本庫):函數層258,752案(U+0000–U+FFFF全碼元、孤立與成對代理、引號、反斜線、NUL、DEL、C1、U+2028/2029、雙向控制字元、`__proto__`、空字串、6萬筆種子隨機)、四方言注入28案(js與ts輸出各型別與預設值)、sqlite實檔549案(112案兩版同樣被拒);既有`test/tools/compareOut.mjs --old <修前根> --new .`:修前338檔、現行338檔,新增、消失、改變皆0;唯一差異為上列`jsKey`非字串之1案。UMD(重建之dist)、新`src`與修前`src`對同一資料庫之輸出逐位相同,孤立代理之表名三者皆以固定訊息拒絕。鑑別力:植入3項差異(`jsStr`漏給`quote`;`jsKey`改交`cvJsStr`;`auto-sequelize.js`之`jsKey(fieldName)`改`jsStr(fieldName)`)皆被抓到,後兩項經UMD重建亦被抓到。
- **測試改動**:`unit-jsstr`刪去65536碼元往返與3000案種子隨機往返兩案(規則之擁有者改為wsemi,其`cvJsStr`測試含相同掃描與5000字串模糊測試;本套件之對拍另涵蓋),改為接線案(`jsStr`/`jsKey`等於`cvJsStr`/`cvJsKey`、引號之取值、非字串轉字串、`jsKey`之自有鍵)並保留「跳脫之固定寫法」「代理字元之邊界」為wsemi升版之寫法釘住;`unit-wrapguard`加G3;新增`api-dist`。案數:`unit-jsstr`16→18、`unit-wrapguard`11→13、`api-dist`新增3,全套218→225案(0 failing、0 pending,與修前同為0 pending)。

## R13 參數與檔名(2026-12-15,as1203)

**規則**:
1. `WAutoSequelize(opt)`以wsemi之`getOptReader('WAutoSequelize', opt)`一次讀取各鍵(每鍵恰讀一次、含存取器,只讀自有屬性、不讀原型鏈、不寫回`opt`);`opt`不可讀(陣列、函數、類別實例、已撤銷之Proxy、`Object.create(…)`)者reject固定字串`invalid opt: must be a readable object`;`null`、`undefined`視為`{}`(`need database`).讀取拋錯之存取器reject`invalid opt.<鍵>: must be a readable value`類固定字串.
2. `database`、`username`、`password`、`host`、`storage`給了而非字串者reject`invalid opt.<鍵>: must be a string`(不回顯值);未給、null、`''`之前三者維持`need <鍵>`.`dialect`限`mysql`、`mariadb`、`sqlite`、`postgres`、`mssql`,其餘reject並列出可選值;未給或`''`為`need dialect`.`port`以`rd.strictInt('port', null, { use: 'port' }, …)`:數字或數字字串(如`'3306'`,以數字傳給sequelize)、1~65535,未給或null為`need port`,給了而不合(含0、`''`、小數、超界)為`invalid opt.port: must be an integer from 1 to 65535`.`directory`見R9;`directory`、`storage`,以及作為sqlite資料庫檔路徑之`database`(`dialect`為`sqlite`而未給`storage`),含NUL字元者於連線前reject固定字串`invalid opt.<鍵>: must not contain a NUL character`(不回顯路徑;依跨套件規格〈輸入參數之檢測機制〉C12:無效路徑含NUL).判斷`database`是否為路徑之條件與`src/auto-sequelize.js`傳給sequelize之`storage`同式(`storage || database`),改其一須同改另一處.
3. **所有失敗皆reject**:`new Sequelize`同步拋出(缺資料庫驅動等)改為`pm.reject(diag.err(err))`(原為同步throw).固定訊息(`AutoSequelize.FixedMsg`)不經遮罩.
4. **檔名**:寫出模型檔時,以wsemi之`isFileName`檢查實際檔名(`camelCaseForFileName`時為轉換後之名),任一不可用者整批reject固定字串`invalid table name: not usable as a file name (m of n tables, first at index i), no model file written`(不回顯表名,只以筆數與序號定位),先於建立輸出資料夾,不寫任何檔;`directory`為空值時不檢查;未注入`isFileName`者一律拒絕(fail-closed).`isFileName`由`WAutoSequelize`以建構子第6參數注入(現行介面形狀,維持不改;`auto-sequelize.js`本身可用`require(…).default`取wsemi之ESM函數,見R15).

5. **連線關閉之失敗不改變結果**:`sequelize.close()`一律經`closeQuiet`(同步拋出與promise拒絕皆吞下):成功路徑仍回傳模型文字、失敗路徑之錯誤仍為先發生者,且不成為`unhandledRejection`(Node預設會使行程終止).`src/auto-sequelize.js`內`close()`呼叫恰一處(`closeQuiet`內),三個結束路徑(描述或外鍵失敗、產生模型文字拋錯、成功)皆經它並等其結束才呼叫callback(R14).

**盤點指令**:`Grep pattern: rd\.(strict|strictInt|strictEnum|read|status)\( path: src/WAutoSequelize.mjs`(各鍵恰一處);`Grep pattern: x00 path: src/WAutoSequelize.mjs`(3處:`storage`、`database`、`directory`);`Grep pattern: pm\.reject\( path: src/WAutoSequelize.mjs`;`Grep pattern: \.close\(|closeQuiet\( path: src/auto-sequelize.js`.

**測試**:`test/api-params.test.mjs`〈P0~P8〉、`api-modelfile`〈T7〉(檔名)、`unit-modelfile`〈U7〉(`write`之檔名檢查:序號為第一個無效者、先於建夾)、〈U8〉(`closeQuiet`三種關閉失敗形狀×三條路徑)、`api-diaglog-wire`〈R8〉(同步throw改reject)、`unit-diaglog`〈R8〉(reject站點全集、`closeQuiet`形態).

**變異驗證(as1203)**:自訂變異(`mutcheck --custom`)五組與一般變異一輪,數字與處置見下節〈變異驗證〉末段.

## R14 callback於連線關閉完成後才呼叫(2026-12-19,as1379)

**規則**:
1. `AutoSequelize.run`之callback(公開介面`WAutoSequelize`之promise了結)一律在`sequelize.close()`結束(完成或失敗)之後才呼叫;適用全部結束分支:建表清單/描述表/外鍵查詢失敗、產生模型文字拋錯、只回傳結果、寫出模型檔(含表名檢查之`FixedMsg`、建立資料夾失敗).callback表示工作結束,此時資料庫檔已不被本套件持有(Windows上持有中之檔無法刪除或改名).
2. **順序為先關閉、後寫檔**:模型文字已在記憶體,寫檔不用連線,先後不影響寫出之內容;先關閉使`write()`之各分支(其callback有同步者,如沒有表、表名不合、建夾失敗)一律在關閉之後,不必逐一包裝.
3. `closeQuiet`回傳永不拒絕之promise;回傳之文字、錯誤物件與訊息、`tables`、`foreignKeys`、寫出之檔案與檔名不變,callback恰一次.
4. **唯一不等待之情形**:方言為sqlite且本次失敗為`Sequelize.ConnectionError`(開檔失敗).此時沒有已開啟之檔案;而sqlite3(6.0.1)對開檔失敗之`Database`呼叫`close()`,工作排入佇列而無人處理,回呼永不被呼叫(`Database::Schedule`於未開啟時一律排入佇列,`Work_AfterOpen`失敗時不`Process()`),`sequelize.close()`之promise永不完成——等待即懸置(違反R9、R10).非sqlite方言之連線錯誤照常等(池內其他連線可能仍開啟).

**已知限制**:`close()`於上列以外之情形若永不完成,callback亦不呼叫(不設逾時上限).已查之來源只有sqlite開檔失敗;sequelize-pool 7.1.0之`drain`以輪詢等池內物件歸還,進行中之查詢結束即完成.

**盤點指令**:`Grep pattern: \.close\(|closeQuiet\( path: src/auto-sequelize.js`(`close()`恰1處在`closeQuiet`內;`closeQuiet`呼叫3處,皆`return closeQuiet(…).then(…)`);`Grep pattern: callback\( path: src/auto-sequelize.js`(`run`內之呼叫皆在`closeQuiet(…).then`之內).

**測試**:`test/api-close.test.mjs`14案——C1:真實sqlite檔,`close()`被呼叫時以libuv執行緒池工作(`pbkdf2`,數目=`UV_THREADPOOL_SIZE`或4)佔滿各執行緒,使sqlite之關閉排在其後,callback內同步`unlinkSync`資料庫檔須成功且連線`open`為`false`(不以sleep);C2:可控之`close()`,斷言callback晚於其了結(含拒絕、寫檔分支、非sqlite之連線錯誤)與sqlite開檔失敗不等待;C3:真實驅動之開檔失敗(storage為資料夾)不懸置.另`unit-modelfile`〈U8〉(關閉失敗之三種形狀)、`unit-diaglog`〈R10〉(失敗分支之原始碼形態).修前紅(最終版測試對修前`src/`):`api-close`14案中10案紅;改前即綠4案為兩個寫檔案(寫出模型檔、typescript型別定義檔:寫檔工作本排在關閉工作之後,該分支之紅由C2寫檔案提供)與開檔失敗之2案(守衛,防止誤改為無條件等待).**變異**(mutcheck,`src/auto-sequelize.js`改動行34個):32殺死、M030(`write()`之`typescriptFiles`引數)補typescript寫檔案後轉殺、M002(`then`之onFulfilled)等價(取用者皆不讀值).

**變更紀錄**:2026-12-19(as1379):callback時機由「呼叫`close()`後立即」改為「`close()`結束後」(sqlite開檔失敗除外);修前於Windows上callback內刪除資料庫檔可能`EBUSY`/`EPERM`(推定即`api-modelfile`T1b偶發紅之成因:下一輪重建同一`a.sqlite`時前一輪之連線尚未關閉;機制經`api-close`實測,T1b本身未重現).

## R15 建表清單之元素形狀(2026-12-20,as1401)

**規則**:
1. `QueryInterface.showAllTables()`之元素形狀依方言而定(sequelize 6.37.8):mysql、postgres、sqlite回表名字串;mariadb(`lib/dialects/mariadb/query.js`)與mssql(`lib/dialects/mssql/query.js`)回`{ tableName, schema }`物件.本套件之表清單(含`options.tables`、`options.skipTables`之比對)一律為表名字串,由單一函數`tableNameOf`(`src/auto-sequelize.js`)於`processTablesCore`入口轉換:元素有自有鍵`tableName`者取之,其餘原樣(不依方言分支).
2. **`schema`不保留**:mariadb之清單查詢以`TABLE_SCHEMA = <config.database>`限定於一個schema(`lib/dialects/mariadb/query-generator.js`之`showTablesQuery`),無同名表可區分;描述表以表名字串傳入,由sequelize取預設資料庫(即`config.database`).mssql之描述表亦以表名字串傳入,取預設schema.postgres指定`schema`之清單查詢本套件自寫,本即回字串.
3. 不依此規則者(漏取`tableName`)之症狀:表名被轉為`[object Object]`,各表併成一個模型檔、外鍵查詢查不到而無外鍵,且回報成功.
4. **同名表**:選取到之表(`options.tables`、`options.skipTables`套用後)於清單內有兩個以上同名者,以固定訊息`invalid table list: the same table name is in more than one schema, no model file written`(`FixedMsg`,不含表名)結束:先於外鍵查詢、描述表、建立資料夾與寫檔,不論`directory`是否為空(結果以表名為鍵,無法並存).修前併為一張而回報成功.各方言清單之範圍(sequelize 6.37.8之`showTablesQuery`):mssql為資料庫內全部schema,故會遇到;postgres只列一個schema(`public`或指定者)、mysql與mariadb只列`config.database`、sqlite為單一檔,正常不會有同名,檢查不分方言而為守衛.

**已知限制**:mssql之同名表只能拒絕,不能指定schema(`schema`選項未開放);非預設schema之表,其描述與外鍵查詢仍以表名解析.mssql清單查詢之結構無真實伺服器可驗,同R12〈範圍外〉.

**盤點指令**:`Grep pattern: tableNameOf  path: src`(3行:說明註解、定義、`processTablesCore`之唯一套用);`Grep pattern: showAllTables\(|\.showTablesQuery\(  path: src/auto-sequelize.js`(清單來源2處:postgres指定`schema`之查詢與`showAllTables`,皆以`processTables`接結果).

**測試**:`test/api-mariadb.test.mjs`2案(公開介面`WAutoSequelize`以mariadb方言走真實sequelize,只以`_loadDialectModule`換入假驅動,不連伺服器:前提案釘住`showAllTables`回物件;端到端案驗`t1`、`t2`兩模型檔、`tables`與`foreignKeys`之鍵、各表之外鍵查詢與描述查詢之表名、模型檔載入後之主鍵與`references`);`unit-modelfile`〈U10〉4案(五方言之元素形狀、postgres指定`schema`之字串清單、`tables`/`skipTables`對物件清單、表名不是字串);同名表:`unit-modelfile`〈U13〉(兩種元素形狀、`directory`是否為空、`tables`/`skipTables`未選取同名者照常)、`api-result`〈R15〉(公開介面之mssql假驅動).

**變更紀錄**:2026-12-20(as1401):取`tableName`由「僅mssql方言」改為不分方言依元素形狀;修前mariadb之清單未轉換(上列症狀).修前紅:`api-mariadb`端到端案、U10之五方言案與`tables`/`skipTables`案;U10之postgres指定`schema`案修前即綠(守衛).同輪型別判斷收斂:`auto-sequelize.js`之區域`isstr`改用wsemi`isstr`,`typeof … === 'function'`/`_.isFunction`改用wsemi`isfun`,`WAutoSequelize.mjs`之`getStoragePaths`改用`isestr`(行為不變).收斂之接線由`unit-modelfile`〈U11〉(方言之`isUnique`、`isPrimaryKey`、`isSerialKey`)、`api-diaglog-wire`〈R8d〉(`opt.storage`之路徑遮罩)、`api-mariadb`(連線參數到達驅動)釘住;變異(mutcheck,改動行59個):43殺死,餘16個中15個補案後轉殺、1個等價(`_.assign`之目標`{}`改`undefined`).2026-12-29(as1752):加第4點.

## 改動範圍 → 測試

本套件無瀏覽器e2e.改建表清單之處理(`processTablesCore`、`tableNameOf`)者,另跑`api-mariadb`.改`src/WAutoSequelize.mjs`、`src/auto-sequelize.js`、`src/getSqlStmt.mjs`任一者,跑`unit-diaglog`、`api-diaglog`、`api-diaglog-wire`與`api-reject`四檔(皆為sqlite,另`api-diaglog-wire`含一案連`127.0.0.1:1`被拒之mssql真實驅動錯誤,無docker、不動使用者容器),改寫檔(`write`)者另跑`api-write`,改主鍵、外鍵、結果次序或表清單者另跑`api-result`;以及R12、R13之`api-modelfile`、`unit-modelfile`、`unit-jsstr`、`api-params`、`unit-wrapguard`、`unit-compare`與R14之`api-close`;改寫入模型檔之任何外來文字站點須同步更新`unit-wrapguard`之`PINS`;改`src/dialects.js`、`sql-string.js`、`ts-helper.js`(模型文字產生)另須比對`golden-contract.json`(R7).升版wsemi後三檔須重跑(`_diagCases`語料隨wsemi更新).升版`sequelize`、`mssql`(`tedious`)、`lodash`、`eslint`須另做R11之前後對照(升版前先取基準).全套:`npm test`.

## 測試依賴

`sqlite3`為devDependencies(2026-10-28加入,供`api-diaglog`以真sqlite實跑).npm 12之`allowScripts`會擋下其install腳本,繫結缺失時`require('sqlite3')`拋`Could not locate the bindings file`;補建方式:於`node_modules/sqlite3`下執行`node ../prebuild-install/bin.js -r napi`.

## 變異驗證

2026-10-28(autoseq-run01)對R1~R7共59個變異:58個殺死,1個等價存活;腳本與結果存於主控任務資料夾`agent-out/autoseq-run01-evidence/`.2026-10-29(mig-autoseq)對遷移後之`src/`共36個變異(reject/throw站點漏包或誤包固定詞彙、codes/nested/types/safeKeys/secrets/paths宣告缺漏、level錯置、logging恆開恆關、getDiag不讀opt、safe含錯誤訊息或sql、外鍵與建表站點、getSqlStmt白名單):35殺死(其中33個被`api-`行為測試殺死、1個被`unit-getSqlStmt`殺死、1個等價變異`M26`〔`diag.mask`取代`diag.err`,行為相同〕僅被原始碼盤點殺死),1個存活(`M19`非sqlite方言亦遮路徑,為多遮之fail-closed方向,不構成缺陷).結果見主控任務資料夾`agent-out/mig-autoseq-evidence/`之`mutation-result.json`與報告;腳本`mutate.mjs`為一次性(存於證據夾),重跑方式為對`src/`逐一套用變異後跑三個測試檔,離開碼非0即殺死.2026-10-31(autoseq)對R9、R10共23個變異(型別檢核移除/縮小/擴大/回顯值、reject不經`diag.err`、三個失敗站點不記錄/不呼叫callback/吞錯、外鍵失敗不即停、`generateText`不處理err、失敗不return、不關閉連線、建立輸出夾無try/吞錯/不return/重新拋出、postgres schema與一般清單站點不記錄、外鍵錯誤被丟棄):23殺死、0存活(首跑W4、W5因字串在註解中重複出現而NOAPPLY,以更精確之上下文重跑後殺死);變異對`./tmp/autoseq/mut`之副本套用,不動repo`src/`;腳本與結果存於主控任務資料夾`agent-out/autoseq-evidence/`.

2026-12-15(as1203)對R12、R13之改動:①自訂變異A組83個(裁示1之各站點逐站改回未跳脫串接、裁示2之形狀判斷還原、裁示4序號取最後者、裁示5讀兩次等):72殺死、11存活;存活者中S15(`sequelize.fn`之名)、S16(`sequelize.literal`之字)為等價(其內容受`isFnDefault`之識別字形狀與`DATE_LITERALS`固定關鍵字限制,字元皆不需跳脫,跳脫前後逐字相同),S18(bit之常數`'1'`、`'0'`)為等價,其餘8個(S11、S19、S21、S23、S24、R2d、F06、P09)補案後重跑8/8殺死;②守門組30個(`unit-wrapguard`之站點與盲點)30/30殺死;③NUL檢查組(storage、directory之NUL檢查移除、訊息改回顯)4/4殺死;④`closeQuiet`組7個(吞拒絕處理器移除、同步拋錯重拋、三個結束路徑改回直接呼叫、不呼叫`close`、不處理回傳之promise):首輪6殺死、1個(重拋同步拋錯)因測試懸置而逾時,縮短時限後7/7殺死;⑤一般變異(`mutcheck`預設運算子,抽樣300/945):231殺死、49存活、20逾時;逾時者皆為「promise永不結束」類(reject站點被刪、`callback`不被呼叫),因測試檔之describe時限(60~180秒)長於工具之單一變異時限而記逾時,故`api-params`、`unit-modelfile`、`api-modelfile`之describe時限縮為20秒(各案皆為毫秒至數百毫秒);補案15個(非字串之bit預設值與空型別、查詢之同步拋錯、同欄多列合併、主鍵與外鍵並存、無原型之描述結果、`DEFAULT NULL`、`tables`之屬性描述、無效檔名序號之首位、sqlite識別字之關鍵字首尾與非字串、反斜線與NUL在首位、代理字元範圍之首尾、`parseEnum`之跳脫與未閉合、host預設)後重跑54個(全部逾時者與非等價之存活者)54/54殺死;其餘15個存活者14個為等價(M003 `getStoragePaths`之空路徑守門:哨兵於218案全程0次;M056、M059 `closeQuiet`:15種關閉回傳形狀與原版逐項相同,負對照不同;M109 `PRAGMA table_info`之`raw: true`:`type: SELECT`無model時加不加列相同;M220~M222、M230、M236、M237、M273、M274、M278、M279 `js-str.js`之冗餘守門與位數:窮舉41萬字串×2種引號與13.7萬`ENUM(…)`字串與原版逐筆相同,對照變異有差異),1個(M137)為`typescript`選項分支(`WAutoSequelize`未轉傳,公開介面不可達).證據腳本與輸出存於該輪報告之附件資料夾,不入本庫.已知限制:工具逾時之計算隨機器負載而變,掛起型變異宜以較短之測試時限判殺.
