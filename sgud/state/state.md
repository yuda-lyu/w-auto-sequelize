# 狀態

本檔記載當前已開發功能之最新狀態:各功能做到哪裡、對應之規則帳本條目與測試檔、已知缺口與待辦、最近一次驗證或發布之版本.只記現況、不寫過程(過程寫入`sgud/exp/experience.md`).規則帳本(`sgud/rule/rulebook.md`)為藍圖、本檔為現況,兩者比對即知尚未做到者.過長時依功能類型拆為`state_<類型>.md`,本檔只留索引.

本套件為依資料庫結構自動產生Sequelize模型檔之工具(`WAutoSequelize(opt)`),`package.json`版本1.0.125(版本號與發布由主控處理).相依宣告:`async ^3.2.6`、`sequelize ^6.37.8`、`lodash ^4.18.1`、`eslint ^8.57.1`、`wsemi ^1.9.119`(dependencies);`mssql ^12.8.4`、`sqlite3 ^6.0.1`、`w-package-tools ^1.1.41`(devDependencies,`mssql`只為取得其相依`tedious`).

## 功能現況

| 功能 | 狀態 | 規則帳本 | 測試 |
|---|---|---|---|
| 依資料庫結構(sqlite、mysql、mariadb、postgres、mssql)產生各表模型檔,回傳`{ tables, foreignKeys }`(成功路徑) | 已完成,成功路徑行為與修前一致(失敗路徑見下兩列) | R7 | `test/api-diaglog.test.mjs`〈R2 R7〉以sqlite對照`test/tools/golden-contract.json`;mariadb另有`api-mariadb`以假驅動走真實sequelize之端到端案(R15);其餘方言僅以既有的`test/all.test.mjs`冒煙(mssql另有`api-diaglog-wire`一案連`127.0.0.1:1`被拒之真實驅動錯誤) |
| mariadb、mssql之建表清單元素`{ tableName, schema }`取表名字串(`tableNameOf`);修前mariadb各表併成`[object Object]`、外鍵查不到且回報成功 | 已完成(as1401,晚於1.0.125) | R15 | `api-mariadb`(2案)、`unit-modelfile`〈U10〉(3案) |
| 診斷輸出單一出口(wsemi之`getDiag`,宣告於`WAutoSequelize.mjs`);sequelize實例一律明給`logging`;`src/getDiag.mjs`已刪 | 已完成(mig-autoseq) | R1 | `unit-diaglog`〈R1〉、`api-diaglog`〈R1〉 |
| `opt.logging`(SQL紀錄,預設`false`,預設只輸出敘述種類) | 已完成 | R3 | `api-diaglog`〈R3〉 |
| `opt.logDetail`(console輸出`(label, 遮罩後細節)`:`console.log('sql', 全文)`、`console.error(label, 錯誤副本)`;無`bare`) | 已完成(格式於mig-autoseq變更) | R3 | `api-diaglog`〈R3〉〈R2 R3 R4 R7 建表失敗〉 |
| `opt.funLog(label, safe, detail)`(取代console,收完整細節副本) | 已完成 | R4 | `api-diaglog`〈R4〉 |
| 選項型別錯誤/讀取拋錯一律忽略用預設 | 已完成 | R4 | `api-diaglog`〈R4〉 |
| 診斷輸出不影響流程(funLog/console拋錯、reject之promise) | 已完成(wsemi保證,本套件接線) | R5 | `api-diaglog`〈R5〉 |
| 診斷輸出遮罩:帳號、密碼、sqlite檔案路徑(`getDiagSecrets`),細節為副本 | 已完成(遮罩實作改由wsemi) | R6 | `api-diaglog`〈R6〉、`api-diaglog-wire`〈R8c〉〈R8d〉 |
| 外來值經`diag.err`:寫檔失敗之reject、建構sequelize失敗之同步throw;固定詞彙reject不包 | 已完成(mig-autoseq) | R8 | `api-diaglog-wire`〈R8a〉〈R8b〉〈R8c〉 |
| 摘要宣告:`codes`(sqlite/mysql/mssql/sqlstate)、`nested`(original/parent)、`types`(12個Sequelize…Error)、`safeKeys`(stmt) | 已完成 | R2 R8 | `api-diaglog-wire`〈R8d〉、`unit-diaglog`〈R8〉 |
| 共用語料(wsemi `_diagCases`)接線:wire案24案(wsemi 1.9.116),適用17、不適用7 | 已完成 | R8 | `api-diaglog-wire`〈R8c〉 |
| 輸出資料夾(`opt.directory`)建立失敗即reject:既有檔案、父層為檔案、無權限→reject fs錯誤(`code`、`path`保留);非字串且非空值→連線前reject固定字串`invalid opt.directory: must be a string`;空值(null、''、0、false)不寫檔;不再懸置、無unhandledRejection(autoseq,排程第188項①) | 已完成 | R9 | `api-reject`〈R9〉、`unit-diaglog`〈R10〉 |
| 建表清單、描述表、外鍵查詢失敗即reject(記錄後以同一錯誤結束;外鍵先於描述表,外鍵失敗即停;關閉連線;不寫任何模型檔);資料庫沒有表仍resolve空結果(autoseq,排程第188項②;判定「只記錄」非刻意設計,見規則帳本R10) | 已完成 | R10 | `api-reject`〈R10〉、`api-diaglog`、`api-diaglog-wire`〈R8c R8d R10〉、`unit-diaglog`〈R8 R10〉 |
| README〈Diagnostic output〉〈Rejections and thrown errors〉〈Breaking changes: failures reject the promise〉〈Breaking changes〉、`WAutoSequelize` JSDoc | 已完成 | R1~R10 | 人工逐句對照實測(見報告) |
| 相依升版(`mssql`10→12、`sequelize`6.37.1→6.37.8、`lodash`4.17.21→4.18.1、`eslint`8.37→8.57.1)後,對真實MSSQL(Docker)與sqlite所產生之模型檔與升版前逐位元組相同;診斷摘要(`errType`/`errCode`)與SQL敘述於真實連線情境不變 | 已完成(ms116,2026-11-09) | R11 | 前後對照(無入庫測試,見R11之取法);`npm test`全套95案 |
| 資料庫內之文字(表名、欄名、外鍵之表與欄、ENUM值、未對應型別、預設值、註解、`additional`、`tableName/singular/plural`)寫入模型檔一律經單一出口`src/js-str.js`(`jsStr/jsKey/jsProp/jsVal/jsEnum/jsPlain/jsLen`)成為JS字串字面值;`__proto__`、`constructor`等名稱保有(模型與回傳之`tables`皆保留) | 已完成(as1203,2026-12-15);站點全集與判準見R12站點表 | R12 | `api-modelfile`(27案,sqlite實跑,產出以vm載入逐字比對)、`unit-modelfile`(46案,其餘方言以描述表注入;含U9變異補案)、`unit-jsstr`(18案;第1238項起為wsemi接線)、`unit-wrapguard`(13案,AST守門:字串串接站點預設拒絕;含第1238項G3)、`api-dist`(3案,第1238項新增) |
| 程式碼與文字以內部旗標區分(`TEXT_DEFAULTS`):函數預設值僅限`識別字(.識別字)*()`、日期關鍵字走`sequelize.literal`,其餘一律為字串;不再依字串外形(移除`/^sequelize\.[^(]+\(.*\)$/`、`_.trim(…,'"')`、`_.trimStart(…,'N')`);預設值不做SQL跳脫;`N`前綴只在mssql之`N'…'`移除;sqlite`describeTable`吃單引號之問題改讀`PRAGMA table_info`還原 | 已完成(as1203) | R12 | `api-modelfile`、`unit-modelfile`(預設值案組)、`unit-compare`(新舊對拍工具之鑑別力) |
| 外鍵與清單查詢之表名、資料庫名、schema依方言跳脫(`src/dialects.js`之`quoteSqlite/escMysql/escPg/escMssql`) | 已完成(as1203);查詢結構本身(pg/mssql之`ccu`連結等)為第三方或既有行為,未動 | R12 | `unit-modelfile`、`api-modelfile`(sqlite外鍵案) |
| 表名不可作為檔名(wsemi `isFileName`)者整批reject固定訊息`invalid table name: not usable as a file name (…), no model file written`,不回顯名稱、先於建資料夾檢查、`directory`為空時略過 | 已完成(as1203) | R13 | `api-modelfile`(T7)、`unit-modelfile`(U7)、`unit-diaglog`(R8站點全集) |
| 參數以wsemi `getOptReader`讀一次、不寫回`opt`:`database/username/password/host/storage`須為字串、`dialect`限五種、`port`經`strictInt(..., { use: 'port' })`、`directory`型別與NUL;不合者reject固定訊息(只含鍵名,不回顯值);同步throw(含sequelize建構)一律改reject | 已完成(as1203) | R13 | `api-params`(16案)、`api-reject`(16案)、`api-diaglog-wire` |
| 連線關閉(`closeQuiet`):`sequelize.close()`之同步拋出或promise拒絕不改變已確定之結果,亦不成為unhandledRejection | 已完成(as1203) | R13 | `unit-modelfile`〈U8〉(3案) |
| `run`之callback(公開介面之promise了結)於連線關閉完成後才呼叫(成功、查詢失敗、產生文字失敗、寫檔各分支);寫檔在關閉之後;sqlite開檔失敗(其`close()`永不完成)不等 | 已完成(晚於1.0.123) | R14 | `api-close`(14案) |
| 新舊輸出對拍:同一組語料(既有夾具＋各型別分支＋各方言描述表注入＋選項變體)以修前副本與現行`src`各產一份,逐位元組比對;工具之鑑別力以三種變異自檢 | 已完成(as1203);有意差異清單見規則帳本R12 | R12 | `test/tools/compareOut.mjs`、`unit-compare`(7案) |

## 已知缺口與待辦

1. (已結,autoseq 2026-10-31)原「建表清單/外鍵查詢失敗只記錄、不reject」與「`directory`為既有檔案時promise懸置」兩項已依R9、R10修正,不再列待辦.
2. **下游w-orm-reladb之`genModelsByDB`**直接回傳本套件之promise(`WOrmReladb.mjs` `return WAutoSequelize({...})`),故失敗時改為reject(修前:連不上資料庫resolve空結果);其帳本R17-7f與README所載「只記錄不reject」須於reladb下次更新時修正(本輪未動他套件,列報告供主控派工).`logging`/`logDetail`/`funLog`之轉傳已由reladb完成.
3. **`package-lock.json`**由npm自動同步(wsemi 1.9.31→1.9.33);`package.json`僅`wsemi: ^1.9.33`一行(保持原相依排序與無結尾換行).
4. 非sqlite方言(mysql、mariadb、postgres)無實連測試(不得動docker容器;mariadb以假驅動走真實sequelize之清單、外鍵、描述流程,見`api-mariadb`,假驅動回之列不代表真實伺服器之欄位內容);mssql於`npm test`內僅有連`127.0.0.1:1`被拒之真實驅動錯誤案(R10起為reject),**成功路徑(產生模型檔)無入庫之真實MSSQL測試**(2026-11-09以Docker臨時容器做前後對照,見R11,未入庫以免`npm test`依賴Docker);postgres指定`schema`之清單查詢失敗站點以sqlite實例加覆寫`dialect`與`query`模擬;診斷輸出與失敗路徑之邏輯與方言無關,已以sqlite實跑與以覆寫`QueryInterface`之方式驗證各失敗路徑.
5. 既有觀察未修(範圍外):`auto-sequelize.js`的`write()`在`options.eslint`為真時`engine.lintFiles`回傳promise卻未await(ESLint 8),且`WAutoSequelize`未轉傳`eslint`選項,該分支實際不可達;`typescript`選項分支之`fs.writeFileSync`亦同(本套件未轉傳該選項,不可達);產出模型檔含`unique: "true"`(字串)與`references: "[object Object]"`的既有怪異內容,golden已凍結為「契約不變」之基準;`npx eslint src/auto-sequelize.js`有3個既有錯誤(`n/no-callback-literal`於`callback(false, text)`、`multiline-ternary`於`write()`之`async.each`,修前副本同樣存在,不屬本輪改動).
6. 遮罩之已知限制(reject清單之短密碼<4字元不遮、私有欄位等)依dspec§5,不在本套件保證內.

7. **`mssql`僅為載體**:sequelize 6之mssql方言載入的是`tedious`(`lib/dialects/mssql/connection-manager.js`),本套件與測試皆不直接載入`mssql`(執行期實測0個檔);devDependencies列`mssql`只為取得`tedious`.`tedious` 20要求Node>=22(本機24、CI 24.x符合);較舊Node僅開發環境受影響,對使用端無影響(驅動由使用端自裝).

8. 既有觀察未修(範圍外,ms116發現):回傳值`{ tables, foreignKeys }`之物件鍵順序取決於各表非同步查詢之完成順序(`auto-sequelize.js`之`async.each`),同一資料庫連跑兩次鍵順序即不同(模型檔內容不受影響,逐位元組穩定);與主控原則2(結果與順序無關)有出入,是否排序待主控裁示(排序會改變回傳值鍵順序,屬對外行為變更,本輪不動).

9. (as1203)**R12/R13之範圍外與第三方限制**(詳見規則帳本R12〈範圍外〉、〈已知限制〉①~⑨,README〈Breaking changes〉與「Not changed」):①`typescript`選項、`tables/skipTables`選項分支為不可達(`WAutoSequelize`未轉傳),其外來值串接站點(`src/ts-helper.js`28處)僅以`unit-wrapguard`釘住筆數;②sequelize之`describeTable`行為(sqlite之`__proto__`欄、生成欄、pg/mssql預設值改寫)為第三方,fail-closed或照舊;③sqlite外鍵省略目標欄之`references: "[object Object]"`、兩表僅大小寫不同於Windows同檔、表名加`.js`超過255字元(wsemi `isFileName`無長度檢查)皆為既有行為,未修;④sqlite仍要求`username`、`password`、`port`(舊行為,本輪明列不動);⑤pg/mssql/mysql之外鍵與清單查詢之**結構**(postgres只比對`relname`、mssql之`OBJECT_ID`解析、mysql於`NO_BACKSLASH_ESCAPES`模式)非本輪範圍,無真實伺服器可驗,列後續待辦(須真實伺服器).
10. (as1203)**第8項裁示之殘餘`typeof … === 'string'`**:`src/dialects.js`(4處)、`src/js-str.js`(第1238項後仍有`typeof`判斷,其中`jsStr`、`jsKey`之非字串先轉字串為薄包裝之一部分)、`src/sql-string.js`(1處,未動之既有檔):語意與wsemi `isstr`相同(`typeof v === 'string'`).`WAutoSequelize.mjs`與`src/auto-sequelize.js`(as1401起,區域`isstr`已刪)已改用wsemi之`isestr/isstr/isfun`.**第1238項起**CJS之`src/js-str.js`以`require('wsemi/src/cvJsStr.mjs').default`取wsemi之函數(Node之`require()`載入ESM,本機Node v24.22.1實測回命名空間物件而函數在`.default`;經rollup打包之UMD亦可用,不依賴執行期之`require`;較舊之Node版本於直接載入`src/`時未測).
11. (已結,as1379)`api-modelfile`T1b(反引號表名)偶發紅:推定成因為callback早於連線關閉,下一輪重建同一`a.sqlite`時刪檔得`EPERM`(機制經`api-close`實測,T1b本身未重現);依R14修正.
12. (as1379)`close()`於sqlite開檔失敗以外之情形若永不完成,callback亦不呼叫(不設逾時上限;見R14〈已知限制〉).
13. (as1401,既有行為未改)mssql之清單查詢不分schema,跨schema之同名表併為一張(見R15〈已知限制〉).

## 最近一次驗證

- 2026-12-20 as1401(mariadb表清單取`tableName`,R15;型別判斷改用wsemi`isstr/isestr/isfun`):全套`npm test`(`quiet-run --lock`)連跑2次皆248案全綠(0 failing、0 pending);最終版測試對修前`src/`副本(`api-mariadb`、`unit-modelfile`、`api-diaglog-wire`三檔)3案紅(`api-mariadb`端到端案、U10之五方言案與`tables`/`skipTables`案);通用變異59個(43殺死、15存活、1逾時),補案後重跑15個全轉殺,餘1個等價;改動之src與test檔eslint 0;`compareOut`以修前`src/`對現行`src/`對拍338檔零差異;`version`、`dist/`未動,未發布.
- 2026-12-19 as1379(callback於連線關閉完成後才呼叫,R14):全套`npm test`(`quiet-run --lock`)連跑2次皆241案全綠(0 failing、0 pending),另以`--no-parallel`、`UV_THREADPOOL_SIZE=8`跑一次241案全綠;`api-close`單檔連跑20次0失敗;修前`src/`對`api-close`(14案)10案紅;通用變異34個(32殺死、補案後1個轉殺、1個等價);改動檔eslint 0(`src/auto-sequelize.js`原有3個錯誤以附理由之disable註解處理);`version`、`dist/`未動,未發布.
- 2026-12-15 js1238(`jsStr`、`jsKey`改為wsemi `cvJsStr`、`cvJsKey`之薄包裝;於鏡像施作後由主控套用至本庫,見規則帳本R12〈第1238項〉):全套`npm test`(`quiet-run --lock`)鏡像與本庫皆225案全綠(0 failing、0 pending;修前218案同為0 pending);修前`src/`對現行`src/`逐位元組對拍:函數層258,752案、四方言注入28案、sqlite實檔549案、既有`compareOut`338檔,唯一差異為`jsKey`對非字串先轉字串之1案(不可達路徑);UMD(重建之dist)與新舊`src`輸出逐位相同;植入3項差異皆被抓到;`rg -n "RE_ESC|NAMED" src/`為0;`version`、`dist/`、`docs/`不在本輪改動內(驗證用之dist另建於鏡像,不交付),未發布.
- 2026-12-15 as1203(資料庫文字一律只是字串):全套`npm test`(`quiet-run --lock`)連跑3次皆218案全綠(0 failing、0 pending);最終版測試對修前`src/`副本之紅:`api-modelfile`20/27、`unit-modelfile`36/46、`api-params`8/16、`unit-wrapguard`5/11,`unit-jsstr`(16案)因修前無`js-str.js`整檔無法載入,既有診斷測試改寫`api-diaglog-wire`1、`api-diaglog`2、`unit-diaglog`4案紅,`api-reject`16案全過;新舊輸出對拍(301檔/338檔):新增45檔、消失8個占位、17檔差異皆列於規則帳本R12之有意差異清單,修前對修前0差異,工具以三種變異自檢;通用變異300個(231殺死、49存活、20逾時),補案與縮短describe逾時後重跑54個全殺死,餘15個存活為14個等價(附可重跑證據)加1個不可達之`typescript`分支;自訂變異五組(83、守門30、NUL 4、`closeQuiet` 7)全數處置;下游w-orm-reladb鏡像之測試修前修後皆364案全綠;eslint於新檔0錯誤,`src/`既有13錯1警告與修前相同;`version`、`dist/`未動,未發布.
- 2026-11-09 ms116(外部依賴升版):`npm install`後實裝mssql 12.7.14、tedious 20.3.8、sequelize 6.37.8、lodash 4.18.1、eslint 8.57.1(wsemi 1.9.52未動).全套`npm test` 95案全綠(升版前後皆95案);對Docker之MSSQL 2022容器與sqlite夾具前後各產生一次,模型檔與回傳值(排序鍵後)逐位元組相同(MSSQL 6表含25欄型別表、sqlite 3表);真實連線之5情境(成功、密碼錯、資料庫不存在、埠關閉、主機不存在)之`errType`/`errCode`/訊息/SQL敘述前後相同,僅`DEP0123`棄用警告(tedious 16對IP設TLS ServerName)消失;eslint 8.37.0與8.57.1對src、test、toolg、g.mjs輸出相同(13錯1警告,皆既有於未改動之src).`version`、`dist/`、`script.txt`、`src/`未動,未發布.

- 2026-10-31 autoseq(排程第188項):`npm i wsemi@latest`(1.9.31→1.9.33);R9、R10修正.四檔(`unit-diaglog` 10案、`api-diaglog` 39案、`api-diaglog-wire` 29案、`api-reject` 16案)加`all.test.mjs` 1案共95案全綠(全套`npm test`,`quiet-run --lock`);最終版測試對修前`src/`副本33案敗、61案過;變異23個全殺死、0存活;`api-diaglog-wire`之語料新增3個wire案(A11、C14、U22,wsemi 1.9.33)已歸類為不適用.`package.json`之`version`未動(仍1.0.52),發布由主控處理.

- 2026-10-29 mig-autoseq:遷移至wsemi 1.9.31之共用診斷模組.三檔(`unit-diaglog` 9案、`api-diaglog` 39案、`api-diaglog-wire` 27案)共75案全綠、全套`npm test` 76案綠(含`all.test.mjs` 1案);新測試對修前`src/`紅27案(`api-diaglog-wire` 16案+`api-diaglog` 11案);變異驗證36個,35殺死、1個存活(多遮,非缺陷);UMD建置於`./tmp`驗證可載入並實跑sqlite.
- 發布:未發布(版本號與發布由主控處理).
