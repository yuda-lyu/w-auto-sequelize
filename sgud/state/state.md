# 狀態

本檔記載當前已開發功能之最新狀態:各功能做到哪裡、對應之規則帳本條目與測試檔、已知缺口與待辦、最近一次驗證或發布之版本.只記現況、不寫過程(過程寫入`sgud/exp/experience.md`).規則帳本(`sgud/rule/rulebook.md`)為藍圖、本檔為現況,兩者比對即知尚未做到者.過長時依功能類型拆為`state_<類型>.md`,本檔只留索引.

本套件為依資料庫結構自動產生Sequelize模型檔之工具(`WAutoSequelize(opt)`),`package.json`版本1.0.131(版本號與發布由主控處理).相依宣告:`async ^3.2.6`、`lodash ^4.18.1`、`sequelize ^6.37.8`、`wsemi ^1.9.131`(dependencies,與`src/`實際載入者相同,見R11);`mssql ^12.8.9`、`sqlite3 ^6.0.1`、`w-package-tools ^1.1.49`(devDependencies,`mssql`只為取得其相依`tedious`).

## 功能現況

| 功能 | 狀態 | 規則帳本 | 測試 |
|---|---|---|---|
| 依資料庫結構(sqlite、mysql、mariadb、postgres、mssql)產生各表模型檔,回傳`{ tables, foreignKeys }`(成功路徑) | 已完成(結果之內容、次序與寫檔另見R15~R18各列,失敗路徑見R9、R10兩列) | R7 | `test/api-diaglog.test.mjs`〈R2 R7〉以sqlite對照`test/tools/golden-contract.json`;mariadb另有`api-mariadb`以假驅動走真實sequelize之端到端案(R15);其餘方言以注入之描述表與查詢結果(`unit-modelfile`);mssql另有`api-diaglog-wire`一案連`127.0.0.1:1`被拒之真實驅動錯誤;經`package.json`之`main`(dist)實跑一次於`api-dist` |
| mariadb、mssql之建表清單元素`{ tableName, schema }`取表名字串(`tableNameOf`);修前mariadb各表併成`[object Object]`、外鍵查不到且回報成功 | 已完成(as1401) | R15 | `api-mariadb`(3案)、`unit-modelfile`〈U10〉(4案) |
| 小數欄:帶精度之`decimal`、`dec`、`numeric`寫成`DataTypes.DECIMAL(p)`或`DECIMAL(p, s)`(mysql、mariadb另附`.UNSIGNED`、`.ZEROFILL`);postgres、mssql之精度另以一次查詢取得,回傳之`type`亦帶精度;sqlite裸`numeric`維持`DOUBLE` | 已完成(晚於1.0.131) | R19 | `unit-decimal`、`unit-jsstr`、`api-modelfile`〈T4〉 |
| `opt.schema`(postgres、mssql);外鍵與精度查詢以schema加表名解析;目標表在另一schema之外鍵寫成`{ tableName, schema }`;mssql多欄外鍵逐欄對應;PostgreSQL 12以上可用 | 已完成(晚於1.0.131) | R20 | `unit-schema`、`unit-modelfile`〈U6〉;真實之postgres 17與mssql 2022以臨時容器對照(未入庫) |
| 預設值之判讀:`bit(1)`、`time`類與`smalldatetime`之關鍵字、sqlite以四種引號寫成之文字 | 已完成(晚於1.0.131) | R21 | `api-default` |
| 執行期依賴與`src/`實際載入者相同;不載入`eslint` | 已完成(晚於1.0.131) | R11 | `unit-deps` |
| 同名而分屬不同schema之表(mssql未給`opt.schema`時之清單含全部schema):先於任何查詢與寫檔以固定訊息`invalid table list: …`reject | 已完成(晚於1.0.130) | R15 | `unit-modelfile`〈U13〉、`api-result`〈R15〉 |
| 主鍵兼外鍵之欄(含複合主鍵)同時寫出`primaryKey: true`與`references`;sqlite外鍵省略目標欄者補父表主鍵;名稱為空白字元之欄照常為外鍵欄 | 已完成(晚於1.0.130) | R16 | `api-result`〈R16〉、`unit-modelfile`〈U12〉 |
| 寫檔:全部結束後才了結,交出表名次序中之第一個錯誤;同時寫檔上限16 | 已完成(晚於1.0.130) | R17 | `api-write`(6案) |
| `tables`、`foreignKeys`依表名之字碼次序 | 已完成(晚於1.0.130) | R18 | `api-result`〈R18〉 |
| 診斷輸出單一出口(wsemi之`getDiag`,宣告於`WAutoSequelize.mjs`);sequelize實例一律明給`logging`;`src/getDiag.mjs`已刪 | 已完成(mig-autoseq) | R1 | `unit-diaglog`〈R1〉、`api-diaglog`〈R1〉 |
| `opt.logging`(SQL紀錄,預設`false`,預設只輸出敘述種類) | 已完成 | R3 | `api-diaglog`〈R3〉 |
| `opt.logDetail`(console輸出`(label, 遮罩後細節)`:`console.log('sql', 全文)`、`console.error(label, 錯誤副本)`;無`bare`) | 已完成(格式於mig-autoseq變更) | R3 | `api-diaglog`〈R3〉〈R2 R3 R4 R7 建表失敗〉 |
| `opt.funLog(label, safe, detail)`(取代console,收完整細節副本) | 已完成 | R4 | `api-diaglog`〈R4〉 |
| 選項型別錯誤/讀取拋錯一律忽略用預設 | 已完成 | R4 | `api-diaglog`〈R4〉 |
| 診斷輸出不影響流程(funLog/console拋錯、reject之promise) | 已完成(wsemi保證,本套件接線) | R5 | `api-diaglog`〈R5〉 |
| 診斷輸出遮罩:帳號、密碼、sqlite檔案路徑(`getDiagSecrets`),細節為副本 | 已完成(遮罩實作改由wsemi) | R6 | `api-diaglog`〈R6〉、`api-diaglog-wire`〈R8c〉〈R8d〉 |
| 外來值經`diag.err`:寫檔失敗之reject、建構sequelize失敗之同步throw;固定詞彙reject不包 | 已完成(mig-autoseq) | R8 | `api-diaglog-wire`〈R8a〉〈R8b〉〈R8c〉 |
| 摘要宣告:`codes`(sqlite/mysql/mssql/sqlstate)、`nested`(original/parent)、`types`(12個Sequelize…Error)、`safeKeys`(stmt) | 已完成 | R2 R8 | `api-diaglog-wire`〈R8d〉、`unit-diaglog`〈R8〉 |
| 共用語料(wsemi `_diagCases`)接線:wire案逐一歸為適用或不適用(名單見`api-diaglog-wire`) | 已完成 | R8 | `api-diaglog-wire`〈R8c〉 |
| 輸出資料夾(`opt.directory`)建立失敗即reject:既有檔案、父層為檔案、無權限→reject fs錯誤(`code`、`path`保留);`null`與字串以外之值(含0、false、NaN)→連線前reject固定字串`invalid opt.directory: must be a string`;只有`null`、`''`不寫檔;不再懸置、無unhandledRejection(autoseq,排程第188項①) | 已完成 | R9 | `api-reject`〈R9〉、`unit-diaglog`〈R10〉 |
| 建表清單、描述表、外鍵查詢失敗即reject(記錄後以同一錯誤結束;外鍵先於描述表,外鍵失敗即停;關閉連線;不寫任何模型檔);資料庫沒有表仍resolve空結果(autoseq,排程第188項②;判定「只記錄」非刻意設計,見規則帳本R10) | 已完成 | R10 | `api-reject`〈R10〉、`api-diaglog`、`api-diaglog-wire`〈R8c R8d R10〉、`unit-diaglog`〈R8 R10〉 |
| README〈Diagnostic output〉〈Rejections and thrown errors〉〈Breaking changes: failures reject the promise〉〈Breaking changes〉、`WAutoSequelize` JSDoc | 已完成 | R1~R10 | 人工逐句對照實測(見報告) |
| 相依升版(`mssql`10→12、`sequelize`6.37.1→6.37.8、`lodash`4.17.21→4.18.1)後,對真實MSSQL(Docker)與sqlite所產生之模型檔與升版前逐位元組相同;診斷摘要(`errType`/`errCode`)與SQL敘述於真實連線情境不變 | 已完成(ms116,2026-11-09) | R11 | 前後對照(無入庫測試,見R11之取法);`npm test`全套95案 |
| 資料庫內之文字(表名、欄名、外鍵之表與欄、ENUM值、未對應型別、預設值、註解、`additional`、`tableName/singular/plural`)寫入模型檔一律經單一出口`src/js-str.js`(`jsStr/jsKey/jsProp/jsVal/jsEnum/jsPlain/jsLen/jsDec`)成為JS字串字面值;`__proto__`、`constructor`等名稱保有(模型與回傳之`tables`皆保留) | 已完成(as1203,2026-12-15);站點全集與判準見R12站點表 | R12 | `api-modelfile`(27案,sqlite實跑,產出以vm載入逐字比對)、`unit-modelfile`(46案,其餘方言以描述表注入;含U9變異補案)、`unit-jsstr`(18案;第1238項起為wsemi接線)、`unit-wrapguard`(13案,AST守門:字串串接站點預設拒絕;含第1238項G3)、`api-dist`(3案,第1238項新增) |
| 程式碼與文字以內部旗標區分(`TEXT_DEFAULTS`):函數預設值僅限`識別字(.識別字)*()`、日期關鍵字走`sequelize.literal`,其餘一律為字串;不再依字串外形(移除`/^sequelize\.[^(]+\(.*\)$/`、`_.trim(…,'"')`、`_.trimStart(…,'N')`);預設值不做SQL跳脫;`N`前綴只在mssql之`N'…'`移除;sqlite`describeTable`吃單引號之問題改讀`PRAGMA table_info`還原 | 已完成(as1203) | R12 | `api-modelfile`、`unit-modelfile`(預設值案組)、`unit-compare`(新舊對拍工具之鑑別力) |
| 外鍵、精度與清單查詢之表名、資料庫名、schema依方言跳脫(`src/dialects.js`之`quoteSqlite/escMysql/escPg/escMssql`) | 已完成(as1203;精度查詢晚於1.0.131) | R12 | `unit-modelfile`、`api-modelfile`(sqlite外鍵案) |
| 表名不可作為檔名(wsemi `isFileName`)者整批reject固定訊息`invalid table name: not usable as a file name (…), no model file written`,不回顯名稱、先於建資料夾檢查、`directory`為空時略過 | 已完成(as1203) | R13 | `api-modelfile`(T7)、`unit-modelfile`(U7)、`unit-diaglog`(R8站點全集) |
| 參數以wsemi `getOptReader`讀一次、不寫回`opt`:`database/username/password/host/storage`須為字串、`dialect`限五種、`port`經`strictInt(..., { use: 'port' })`、`directory`型別、三種路徑(`directory`、`storage`、作為sqlite路徑之`database`)之NUL;不合者reject固定訊息(只含鍵名,不回顯值);同步throw(含sequelize建構)一律改reject | 已完成(as1203) | R13 | `api-params`、`api-reject`、`api-diaglog-wire` |
| 連線關閉(`closeQuiet`):`sequelize.close()`之同步拋出或promise拒絕不改變已確定之結果,亦不成為unhandledRejection | 已完成(as1203) | R13 | `unit-modelfile`〈U8〉(3案) |
| `run`之callback(公開介面之promise了結)於連線關閉完成後才呼叫(成功、查詢失敗、產生文字失敗、寫檔各分支);寫檔在關閉之後;sqlite開檔失敗不呼叫`close()`(永不完成) | 已完成(晚於1.0.123) | R14 | `api-close`(14案) |
| 新舊輸出對拍:同一組語料(既有夾具＋各型別分支＋各方言描述表注入＋選項變體)以修前副本與現行`src`各產一份,逐位元組比對;工具之鑑別力以三種變異自檢 | 已完成(as1203);有意差異清單見規則帳本R12 | R12 | `test/tools/compareOut.mjs`、`unit-compare`(7案) |

## 已知缺口與待辦

1. 非sqlite方言(mysql、mariadb、postgres)無實連測試(不得動docker容器;mariadb以假驅動走真實sequelize之清單、外鍵、描述流程,見`api-mariadb`,假驅動回之列不代表真實伺服器之欄位內容);mssql於`npm test`內僅有連`127.0.0.1:1`被拒之真實驅動錯誤案(R10起為reject),**成功路徑(產生模型檔)無入庫之真實MSSQL、PostgreSQL測試**(2026-11-09之mssql、2026-12-30之mssql與postgres以Docker臨時容器做前後對照,未入庫以免`npm test`依賴Docker);mysql、mariadb未曾以真實伺服器驗證;postgres指定`schema`之清單查詢失敗站點以sqlite實例加覆寫`dialect`與`query`模擬;診斷輸出與失敗路徑之邏輯與方言無關,已以sqlite實跑與以覆寫`QueryInterface`之方式驗證各失敗路徑.
2. 既有觀察未修(範圍外):`typescript`選項分支不可達(`WAutoSequelize`未轉傳);其`db.d.ts`之欄位型別取自最後寫出之屬性而非`type`,欄位描述於`type`後另有屬性者皆為`any`;產出模型檔含`unique: "true"`(字串)之既有內容,golden已凍結為「契約不變」之基準;`npx eslint src`之既有錯誤只在`dialects.js`與`sql-string.js`(共10個).
3. 遮罩之已知限制(reject清單之短密碼<4字元不遮、私有欄位等)依dspec§5,不在本套件保證內.
4. **`mssql`僅為載體**:sequelize 6之mssql方言載入的是`tedious`(`lib/dialects/mssql/connection-manager.js`),本套件與測試皆不直接載入`mssql`(執行期實測0個檔);devDependencies列`mssql`只為取得`tedious`.`tedious` 20要求Node>=22(本機24、CI 24.x符合);較舊Node僅開發環境受影響,對使用端無影響(驅動由使用端自裝).
5. (as1203)**R12/R13之範圍外與第三方限制**(詳見規則帳本R12〈範圍外〉、〈已知限制〉①~⑨,README〈Breaking changes〉與「Not changed」):①`typescript`選項、`tables/skipTables`選項分支為不可達(`WAutoSequelize`未轉傳),其外來值串接站點(`src/ts-helper.js`28處)僅以`unit-wrapguard`釘住筆數;②sequelize之`describeTable`行為(sqlite之`__proto__`欄、生成欄、pg/mssql預設值改寫)為第三方,fail-closed或照舊;③兩表僅大小寫不同於Windows同檔、表名加`.js`超過255字元(wsemi `isFileName`無長度檢查)皆為既有行為,未修;④sqlite仍要求`username`、`password`、`port`(舊行為,本輪明列不動);⑤mysql於`NO_BACKSLASH_ESCAPES`模式下含單引號之名稱失效,列後續待辦(須真實伺服器);postgres之多欄外鍵只有第一欄寫出`references`(R16、R20).
6. (as1203)**第8項裁示之殘餘`typeof … === 'string'`**:`src/dialects.js`(4處)、`src/js-str.js`(第1238項後仍有`typeof`判斷,其中`jsStr`、`jsKey`之非字串先轉字串為薄包裝之一部分)、`src/sql-string.js`(1處,未動之既有檔):語意與wsemi `isstr`相同(`typeof v === 'string'`).`WAutoSequelize.mjs`與`src/auto-sequelize.js`(as1401起,區域`isstr`已刪)已改用wsemi之`isestr/isstr/isfun`.**第1238項起**CJS之`src/js-str.js`以`require('wsemi/src/cvJsStr.mjs').default`取wsemi之函數(Node之`require()`載入ESM,本機Node v24.22.1實測回命名空間物件而函數在`.default`;經rollup打包之UMD亦可用,不依賴執行期之`require`;較舊之Node版本於直接載入`src/`時未測).
7. (as1379)`close()`於sqlite開檔失敗以外之情形若永不完成,callback亦不呼叫(不設逾時上限;見R14〈已知限制〉).
8. 型別對應表沒有之型別(`MONEY`、`SMALLMONEY`、`SMALLDATETIME`、postgres之`BIT(n)`〔n>1〕與陣列)寫成型別名稱之字串:sequelize仍可載入,數字與文字可寫入與查詢,但不轉換`Date`與陣列(sqlite實測:`Date`存成數字、陣列存成`[object Object]`);mssql之`DEFAULT CURRENT_TIMESTAMP`存成`(getdate())`,寫成字串預設值,以模型寫入時須自行給值.mssql表名含單引號者sequelize之描述步驟查無該表,整批reject.
9. 沒有主鍵而有名為`id`之欄之表:模型檔照資料庫之描述寫出,而sequelize載入時拒絕(README〈Known limitation〉);2026-12-29主控以隨機sqlite結構(4組種子共530局)載入全部模型檔核對,其餘結構皆相符.
10. sqlite之日期與時間以外之欄,預設值為關鍵字(`CURRENT_TIMESTAMP`等、`TRUE`、`FALSE`)、括號運算式或位元組字面值(`x'41'`)者,模型寫成字串,以模型新增一列時存入該文字(既有行為;2026-12-30主控以真實sqlite檔525組型別與預設值核對:其餘皆與資料庫自己之預設值相同,`date`類欄位給無法解析為日期之文字者除外).

## 最近一次驗證

- 2026-12-30 主控驗收:以真實postgres 17往返(產生模型後同步至空資料庫),小數精度與外鍵(含跨schema)相同;相依升至`wsemi` 1.9.132.
- 2026-12-30 as1862(小數精度R19、多個schema R20、預設值判讀R21、移除`eslint` R11、開檔失敗不呼叫`close()` R14):全套`npm test`(`quiet-run --lock`)323案全綠(0 failing、0 pending);新測試對修前`src/`38案紅.
- 逐項改回44項全部轉紅;通用變異297個候選全跑(快速6檔281殺死、16存活;補6項並以完整檔重跑後13個轉殺,餘3個經核為等價).
- 真實伺服器(臨時容器,未入庫):postgres 17、mssql 2022之改前改後對照,產生之模型載入後寫入並查回小數.mysql、mariadb未以真實伺服器驗證.
- `compareOut`以修前`src/`對現行`src/`對拍338檔:相同265,改變73皆屬R19~R21與外鍵查詢文字之有意變更.
- eslint:`src/dialects.js`6個、`src/sql-string.js`4個為既有,其餘0.`version`、`dist/`、`docs/`未動.

較早各輪之紀錄見`state_rounds_20261229.md`.
