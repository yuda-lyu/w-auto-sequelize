# 規則帳本:預設值原文、型別對照、生成欄、自動編號、相對路徑

本檔為`rulebook.md`之分冊(R22~R26,2026-12-31,aq2007).

**共同原則**:以產生之模型新增一列而不給某欄,所存之值須與資料庫自己之預設值相同;給了值者,讀回須為該型別之值.做不到者列為已知限制並使其明確失敗或以註解標明,不靜默存成他值.判準為真實資料庫之往返結果,不是文件或型別名稱.

## R22 預設值依資料庫所存之原文判讀(sqlite、postgres、mssql)

**規則**:
1. sequelize之`describeTable`會改寫預設值(sqlite刪去全部單引號;mssql刪去`('`、`')`與單引號;postgres刪去單引號並自`::`切斷),分不出文字與運算式.故三種方言一律另取原文,由`src/default-value.js`單一判讀為四種:文字、數字、其餘SQL、沒有值;另有「只能由資料庫自行填入」一種.
2. 原文之來源:sqlite為`PRAGMA table_xinfo`之`dflt_value`;postgres、mssql為`getColumnsQuery`(一張表至多查一次,只在該表有預設值、陣列或自訂型別時才查,見`fillCatalog`).
3. **文字與數字寫成字串,但以字串寫入會存成他值者改為`sequelize.literal`**,由兩個函數單一決定:`keepsText`(依模型之型別:`DATE`、`JSON`、`JSONB`、`ARRAY`會轉換字串,`DATEONLY`只保留日期,浮點數型別把不是數字者存成`NaN`)與`keepsString`(依資料庫之型別:sqlite之親和性、mssql之`money`、二進位與`sql_variant`、mssql與postgres整數欄之小數).
4. **其餘SQL寫成`sequelize.literal`**;postgres之識別字加`()`為`sequelize.fn`.sqlite之運算式須以括號包住(下游以模型建表時,不帶括號者為語法錯誤).
5. **只能由資料庫填入者不寫出預設值**(`DB_FILLS`):mssql之`newsequentialid()`(不能用於`INSERT`)、以`sp_bindefault`繫結者(沒有原文),以及SQL內含`$名稱`、`$$`者(sequelize會當成綁定參數而改寫或拋錯).模型檔加註解並寫成`allowNull: true`,否則sequelize於新增時即以缺值拒絕;回傳之`tables`維持資料庫之實值.
6. 回傳之`defaultValue`:文字為其內容,`NULL`為null,其餘為原文.
7. mysql、mariadb沒有另取原文,依`describeTable`所給之形狀判斷(`renderDefault`,見R21);`bit(n)`之`b'101'`為`sequelize.literal`.

**站點全集**:

| 站點 | 方言 | 狀態 |
|---|---|---|
| `describeSqlite`內之`setKnown` | sqlite | 已套;`TINYINT(1)`之0與1由`describeTable`轉為布林者維持 |
| `fillCatalog`內之`setKnown` | postgres、mssql | 已套;postgres之布林欄由`describeTable`轉為布林者維持 |
| `renderDefault` | mysql、mariadb | 刻意不套:描述內沒有原文,本機亦無伺服器可驗 |

**已知限制**:postgres之布林欄以運算式為預設值者(如`DEFAULT (1=1)`),`describeTable`給null,模型不寫出;不可空者新增時被sequelize明確拒絕.mysql、mariadb之運算式預設值仍為字串.

**盤點指令**:`Grep pattern: setKnown\( path: src/auto-sequelize.js`(3行:定義、sqlite、postgres與mssql);`Grep pattern: renderKnown\( path: src/auto-sequelize.js`(2行:定義、`genTable`);`Grep pattern: getColumnsQuery path: src`(3行:postgres與mssql之定義、唯一呼叫).

**測試**:`api-default`〈V2~V8〉(sqlite以實檔寫入並比對資料庫自己之預設列;postgres、mssql以注入之原文).

## R23 型別對照

| 資料庫之型別 | 模型檔 | 依據 |
|---|---|---|
| `money`(sqlite、mssql)、`smallmoney` | `DECIMAL(19, 4)`、`DECIMAL(10, 4)` | mssql 2022往返 |
| `money`(postgres) | 維持型別名稱 | 讀回為含貨幣符號之文字(`$7.50`),不是數字 |
| `smalldatetime` | `DATE` | 任務裁定;給`Date`時mssql拒收,見已知限制 |
| `bit`(mssql)、`bit(1)`(mysql、mariadb、sqlite) | `BOOLEAN` | mssql讀回布林;其餘維持 |
| `bit(1)`(postgres)、`bit(n)` | 維持型別名稱 | postgres收發皆為`0`與`1`組成之文字,不收布林;mysql之`bit(n)`讀回為位元組;sequelize 6沒有對應之型別 |
| postgres陣列 | `ARRAY(<元素型別>)`,多維逐維 | postgres 17往返.元素限`RE_PG_ELEMENT`與`PG_ELEMENTS`所列者 |
| postgres陣列,元素為列舉、位元、間隔、範圍、`bytea`、自訂型別 | 維持型別全名 | `ARRAY(BLOB)`會把內容存成他值;其餘沒有對應之`DataTypes` |
| postgres之自訂型別(`special`為空) | 維持型別名稱;`citext`、`geometry`有對應 | 沒有列舉值者不得寫成`ENUM()`(載入時拋錯) |
| `float(M,D)`、`double(M,D)`(mysql、mariadb) | `FLOAT(M, D)`、`DOUBLE(M, D)` | 字串單元測試 |

1. **`unsigned`、`zerofill`只於mysql、mariadb附加**,由`numFlags`單一決定:sqlite之型別文字可為任意文字,postgres、mssql沒有此修飾.站點:整數、小數、帶位數之浮點數,共3處.
2. **typescript之欄位型別由同一個型別運算式(`typeExpr`)得出**(`tsTypeOf`),不取自其他屬性;陣列每一維加一個`[]`.

**已知限制**:mssql之`datetime`、`smalldatetime`欄給`Date`者被伺服器拒收(sequelize 6送出帶時區偏移之文字),須以`sequelize.literal`給值;`datetime`為既有現象,`smalldatetime`於改為`DATE`後相同.列舉、位元、間隔之陣列以`create`可寫入,`bulkCreate`被postgres拒絕.既有而未改者見`sgud/feedback/feedback.md`(postgres之`interval`、`int4range`對照為`INTEGER`,`uuid`對照為`UUIDV4`等).

**盤點指令**:`Grep pattern: numFlags\( path: src/auto-sequelize.js`(4行:定義、整數、浮點數、小數);`Grep pattern: renderArray\( path: src/auto-sequelize.js`(4行);`Grep pattern: typeExpr path: src/auto-sequelize.js`.

**測試**:`unit-types`〈T1~T4〉、`unit-decimal`、`unit-modelfile`.

## R24 sqlite之生成欄

1. sqlite之欄位清單以`PRAGMA table_xinfo`取得(`table_info`不列生成欄):`hidden`為2、3者為生成欄;為1者為虛擬表之隱藏欄,虛擬表不能有生成欄,其描述由`describeTable`給出而不含隱藏欄,不必另行過濾.
2. 有生成欄之表不經sequelize之`describeTable`(它不列生成欄,而生成欄有索引或外鍵時拋錯),由`describeGenerated`以同形狀組成;沒有生成欄之表照舊由`describeTable`描述.
3. sequelize沒有生成欄之表示法:模型檔列出該欄、加註解並寫成`allowNull: true`.不給值時sequelize不寫入該欄,由資料庫計算;給了值者被sqlite拒絕.

**已知限制**:有運算式索引之表,sequelize之`showIndex`失敗而整批reject(有無生成欄皆同).其他方言之生成欄與postgres之identity欄,不可空者新增時被sequelize以缺值拒絕.

**盤點指令**:`Grep pattern: PRAGMA table_ path: src/auto-sequelize.js`(2行:說明、唯一之查詢);`Grep pattern: GENERATED path: src/auto-sequelize.js`.

**測試**:`api-generated`〈G1~G5〉.

## R25 自動編號欄

1. `autoIncrement`只寫一次,值為布林:描述已給`autoIncrement: true`者(mssql、mysql、mariadb)不再由外鍵查詢之結果另寫.
2. 自動編號欄之預設值(序列之`nextval`)不寫出.
3. 主鍵兼外鍵之自動編號欄同時寫出`autoIncrement: true`與`references`;同一欄有數列外鍵查詢結果者,任一列為自動編號即是.

**測試**:`unit-types`〈T5〉.

## R26 相對路徑於呼叫當時定案

**規則**:公開函數所收之路徑,於參數檢查之後、任何等待之前以`path.resolve`定案,其後只用該值.先檢查再轉(`path.resolve('')`為目前工作目錄).`:memory:`不是檔案,不轉.訊息與回傳值維持使用端所給之字串.

**站點全集**(`Grep pattern: path\.(resolve|join) path: src`):

| 站點 | 來源 | 處理 |
|---|---|---|
| `src/WAutoSequelize.mjs`之`dirOut` | `opt.directory`(含預設`./models`) | 已套 |
| `src/WAutoSequelize.mjs`之`dbFile`(`getDbFile`) | sqlite之`opt.storage`,未給者為`opt.database` | 已套;其餘方言不是路徑,原樣 |
| `src/WAutoSequelize.mjs`之`getStoragePaths` | 同上 | 只供遮罩,仍以使用端之原字串取三種形式 |
| `src/auto-sequelize.js`之`write`(建立資料夾、模型檔、`db.d.ts`、`db.tables.ts`) | `options.directory` | 內部類別,收到者已為絕對路徑 |

**測試**:`api-cwd`〈W1~W4〉:子行程於甲夾呼叫後立即切換到放有同名項目之乙夾;執行緒池只留一個並先占住,使sqlite之開檔必於切換之後.
