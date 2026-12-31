# 狀態:歷輪驗證紀錄

本檔自`state.md`之〈最近一次驗證〉逐字搬出(2026-12-29),為各輪當時之紀錄,只在需要某輪細節時查閱;現況以`state.md`為準.

- 2026-12-30 主控驗收:以真實postgres 17往返(產生模型後同步至空資料庫),小數精度與外鍵(含跨schema)相同;相依升至`wsemi` 1.9.132.
- 2026-12-30 as1862(小數精度R19、多個schema R20、預設值判讀R21、移除`eslint` R11、開檔失敗不呼叫`close()` R14):全套`npm test`(`quiet-run --lock`)323案全綠(0 failing、0 pending);新測試對修前`src/`38案紅.
- 逐項改回44項全部轉紅;通用變異297個候選全跑(快速6檔281殺死、16存活;補6項並以完整檔重跑後13個轉殺,餘3個經核為等價).
- 真實伺服器(臨時容器,未入庫):postgres 17、mssql 2022之改前改後對照,產生之模型載入後寫入並查回小數.mysql、mariadb未以真實伺服器驗證.
- `compareOut`以修前`src/`對現行`src/`對拍338檔:相同265,改變73皆屬R19~R21與外鍵查詢文字之有意變更.
- eslint:`src/dialects.js`6個、`src/sql-string.js`4個為既有,其餘0.`version`、`dist/`、`docs/`未動.
- 2026-12-29 as1752(外審發現之修正:R9、R13、R15~R18):全套`npm test`(`quiet-run --lock`)277案全綠(0 failing、0 pending);最終版測試對修前`src/`28案紅.
- 逐項改回16項全殺;通用變異217個(206殺死,補案後8個轉殺,餘3個等價).
- `compareOut`以修前`src/`對現行`src/`對拍338檔:相同246,改變92皆屬R16、R18之有意變更(鍵序32、少`references`字串列36、另多`primaryKey: true`12、typescript彙總檔之表次序12),其他0.
- eslint:`src/WAutoSequelize.mjs`、`src/auto-sequelize.js`、`src/ts-helper.js`與`test/`0;`src/dialects.js`6個、`src/sql-string.js`4個為既有.`version`、`dist/`未動,未發布.
- 2026-12-20 as1401(mariadb表清單取`tableName`,R15;型別判斷改用wsemi`isstr/isestr/isfun`):全套`npm test`(`quiet-run --lock`)連跑2次皆248案全綠(0 failing、0 pending);最終版測試對修前`src/`副本(`api-mariadb`、`unit-modelfile`、`api-diaglog-wire`三檔)3案紅(`api-mariadb`端到端案、U10之五方言案與`tables`/`skipTables`案);通用變異59個(43殺死、15存活、1逾時),補案後重跑15個全轉殺,餘1個等價;改動之src與test檔eslint 0;`compareOut`以修前`src/`對現行`src/`對拍338檔零差異;`version`、`dist/`未動,未發布.
- 2026-12-19 as1379(callback於連線關閉完成後才呼叫,R14):全套`npm test`(`quiet-run --lock`)連跑2次皆241案全綠(0 failing、0 pending),另以`--no-parallel`、`UV_THREADPOOL_SIZE=8`跑一次241案全綠;`api-close`單檔連跑20次0失敗;修前`src/`對`api-close`(14案)10案紅;通用變異34個(32殺死、補案後1個轉殺、1個等價);改動檔eslint 0(`src/auto-sequelize.js`原有3個錯誤以附理由之disable註解處理);`version`、`dist/`未動,未發布.
- 2026-12-15 js1238(`jsStr`、`jsKey`改為wsemi `cvJsStr`、`cvJsKey`之薄包裝;於鏡像施作後由主控套用至本庫,見規則帳本R12〈第1238項〉):全套`npm test`(`quiet-run --lock`)鏡像與本庫皆225案全綠(0 failing、0 pending;修前218案同為0 pending);修前`src/`對現行`src/`逐位元組對拍:函數層258,752案、四方言注入28案、sqlite實檔549案、既有`compareOut`338檔,唯一差異為`jsKey`對非字串先轉字串之1案(不可達路徑);UMD(重建之dist)與新舊`src`輸出逐位相同;植入3項差異皆被抓到;`rg -n "RE_ESC|NAMED" src/`為0;`version`、`dist/`、`docs/`不在本輪改動內(驗證用之dist另建於鏡像,不交付),未發布.
- 2026-12-15 as1203(資料庫文字一律只是字串):全套`npm test`(`quiet-run --lock`)連跑3次皆218案全綠(0 failing、0 pending);最終版測試對修前`src/`副本之紅:`api-modelfile`20/27、`unit-modelfile`36/46、`api-params`8/16、`unit-wrapguard`5/11,`unit-jsstr`(16案)因修前無`js-str.js`整檔無法載入,既有診斷測試改寫`api-diaglog-wire`1、`api-diaglog`2、`unit-diaglog`4案紅,`api-reject`16案全過;新舊輸出對拍(301檔/338檔):新增45檔、消失8個占位、17檔差異皆列於規則帳本R12之有意差異清單,修前對修前0差異,工具以三種變異自檢;通用變異300個(231殺死、49存活、20逾時),補案與縮短describe逾時後重跑54個全殺死,餘15個存活為14個等價(附可重跑證據)加1個不可達之`typescript`分支;自訂變異五組(83、守門30、NUL 4、`closeQuiet` 7)全數處置;下游w-orm-reladb鏡像之測試修前修後皆364案全綠;eslint於新檔0錯誤,`src/`既有13錯1警告與修前相同;`version`、`dist/`未動,未發布.
- 2026-11-09 ms116(外部依賴升版):`npm install`後實裝mssql 12.7.14、tedious 20.3.8、sequelize 6.37.8、lodash 4.18.1、eslint 8.57.1(wsemi 1.9.52未動).全套`npm test` 95案全綠(升版前後皆95案);對Docker之MSSQL 2022容器與sqlite夾具前後各產生一次,模型檔與回傳值(排序鍵後)逐位元組相同(MSSQL 6表含25欄型別表、sqlite 3表);真實連線之5情境(成功、密碼錯、資料庫不存在、埠關閉、主機不存在)之`errType`/`errCode`/訊息/SQL敘述前後相同,僅`DEP0123`棄用警告(tedious 16對IP設TLS ServerName)消失;eslint 8.37.0與8.57.1對src、test、toolg、g.mjs輸出相同(13錯1警告,皆既有於未改動之src).`version`、`dist/`、`script.txt`、`src/`未動,未發布.

- 2026-10-31 autoseq(排程第188項):`npm i wsemi@latest`(1.9.31→1.9.33);R9、R10修正.四檔(`unit-diaglog` 10案、`api-diaglog` 39案、`api-diaglog-wire` 29案、`api-reject` 16案)加`all.test.mjs` 1案共95案全綠(全套`npm test`,`quiet-run --lock`);最終版測試對修前`src/`副本33案敗、61案過;變異23個全殺死、0存活;`api-diaglog-wire`之語料新增3個wire案(A11、C14、U22,wsemi 1.9.33)已歸類為不適用.`package.json`之`version`未動(仍1.0.52),發布由主控處理.

- 2026-10-29 mig-autoseq:遷移至wsemi 1.9.31之共用診斷模組.三檔(`unit-diaglog` 9案、`api-diaglog` 39案、`api-diaglog-wire` 27案)共75案全綠、全套`npm test` 76案綠(含`all.test.mjs` 1案);新測試對修前`src/`紅27案(`api-diaglog-wire` 16案+`api-diaglog` 11案);變異驗證36個,35殺死、1個存活(多遮,非缺陷);UMD建置於`./tmp`驗證可載入並實跑sqlite.
- 發布:未發布(版本號與發布由主控處理).
