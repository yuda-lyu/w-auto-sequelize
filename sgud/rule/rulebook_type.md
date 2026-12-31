# 規則帳本:小數欄之型別、多個schema之資料庫、預設值之判讀

本檔為`rulebook.md`之分冊(R19~R21,2026-12-30,as1862).

## R19 小數欄之型別與精度

**規則**:
1. **帶精度之`decimal`、`dec`、`numeric`一律寫成`DataTypes.DECIMAL(p)`或`DataTypes.DECIMAL(p, s)`**(不分大小寫,括號與逗號旁可有空白),不寫成`DOUBLE`.`numeric`與`decimal`在本套件支援之資料庫為同一種定點數;模型沒有小數位時,依模型檢查值之下游會以0位小數判斷.精度與小數位由`jsDec`取出(只取數字,去除前導零,不經`Number`).
2. mysql、mariadb之`unsigned`、`zerofill`附為`.UNSIGNED`、`.ZEROFILL`,與整數共用`numFlags`;其餘方言不附加(R23).
3. **postgres、mssql之精度另以一次查詢取得**(`getPrecisionQuery`,`INFORMATION_SCHEMA.COLUMNS`):兩者之`describeTable`只給`NUMERIC`、`DECIMAL`.一張表至多查一次,只在該表有這種欄時才查;表名與schema經跳脫函數(R12).精度併入欄位描述之`type`(`NUMERIC(10,2)`),使回傳之`tables`於各方言形式相同,模型檔由同一個`renderType`寫出.
4. **精度不得靜默遺失**:查詢失敗依R10拒絕;查詢成功而沒有該欄之列者,以固定訊息`invalid precision list: no precision found for a decimal column, no model file written`拒絕(不含名稱).

**各方言之來源與邊界**:

| 情形 | 資料庫之描述 | 模型檔 | 依據 |
|---|---|---|---|
| mysql、mariadb、sqlite帶精度 | `describeTable`即為完整型別文字 | `DECIMAL(p)`、`DECIMAL(p, s)` | 注入與sqlite實檔 |
| postgres、mssql之`numeric(5)`、`decimal(5)` | 精度查詢回`5,0` | `DECIMAL(5, 0)` | 真實容器 |
| postgres不限精度之`numeric` | 精度與小數位皆為null | `DECIMAL`,回傳之`type`維持`NUMERIC` | 真實容器 |
| postgres 15起小數位為負 | 檢視表以11位元無號數表示(-3為2045),查詢內還原(大於1000者減2048) | `DECIMAL(2, -3)` | 真實容器(PostgreSQL 17):sequelize以此參數建表得`numeric(2,-3)`,寫入正確 |
| postgres 15起小數位大於精度 | 精度查詢回`3,5` | `DECIMAL(3, 5)` | 同上 |
| sqlite裸`decimal`、`dec` | 宣告之原文 | `DECIMAL` | sqlite實檔 |
| sqlite裸`numeric` | 宣告之原文 | **維持`DOUBLE`**(`isDecimal`之唯一例外) | 見下 |

**sqlite裸`numeric`維持`DOUBLE`之理由**(實測):已發布之下游中,有一個把沒有小數位之`DECIMAL`欄視為0位小數,查詢條件給文字`'0.05'`、`'123456.78'`、`'-0.01'`時以`value does not match column type [num] with scale [0]`拒絕;同一欄寫成`DOUBLE`者皆找得到.sqlite之裸`numeric`沒有限制小數位,寫成`DECIMAL`會使原本可用之條件失效.下游改為「未給小數位者不檢查」並發布後,此例外即可移除.

`money`、`smallmoney`、`float(M,D)`、`double(M,D)`見R23.

**盤點指令**:`Grep pattern: jsDec\( path: src`(4行:`js-str.js`之定義、`isDecimal`、`renderType`之浮點數與小數);`Grep pattern: getPrecisionQuery path: src`(3行:postgres與mssql之定義、`fillPrecision`之唯一呼叫);`Grep pattern: numFlags\( path: src/auto-sequelize.js`(4行:定義、整數、浮點數、小數).

**測試**:`unit-decimal`〈S1~S5〉、`unit-jsstr`(`jsDec`、`jsLen`)、`api-modelfile`〈T4〉.

## R20 多個schema之資料庫(postgres、mssql)

**規則**:
1. `src/dialects.js`中有`defaultSchema`之方言(postgres為`public`,mssql為`dbo`)為一個資料庫含多個schema者.外鍵查詢與精度查詢所用之schema由`schemaOf`單一決定,依序為:表清單所給者(mssql)、`options.schema`、`defaultSchema`;不得只以表名解析.其餘方言之該引數為資料庫名稱.
2. **`opt.schema`**:postgres、mssql給了者只列該schema之表(`showTablesQuery`)並以它描述;未給(含null)者postgres為`public`,mssql為列出全部schema(同名表依R15拒絕).給了而不是有內容之字串者,不論方言皆於連線前以`invalid opt.schema: must be a non-empty string`拒絕;其餘方言忽略其值(同`storage`對非sqlite),不傳給sequelize(sequelize於其他方言會把它當成表名之前綴).
3. **外鍵之目標表在另一schema**(`target_schema`與`source_schema`不同)者,`references.model`為`{ tableName, schema }`;同一schema者為表名字串.只寫表名會指到本schema之同名表.mysql、mariadb之跨資料庫外鍵維持表名字串.
4. **mssql之外鍵目標取自`sys.foreign_key_columns`**:多欄外鍵逐欄一一對應.以`UNIQUE_CONSTRAINT_NAME`連接`CONSTRAINT_COLUMN_USAGE`者,多欄會兩兩交叉.物件以`OBJECT_ID(QUOTENAME(schema) + '.' + QUOTENAME(名稱))`解析;只給名稱者只找得到登入者預設schema之物件,其他schema之表會失去全部約束.
5. **postgres之自動編號欄以`pg_get_expr(adbin, adrelid)`取預設值**:PostgreSQL 12起`pg_attrdef`沒有`adsrc`欄,用它者整個查詢失敗.
6. mysql、mariadb之外鍵查詢與`INFORMATION_SCHEMA.COLUMNS`之連接含`TABLE_SCHEMA`,否則他資料庫同名表之`extra`、`column_key`混入,使該欄誤為`autoIncrement`或失去`references`.

**已知限制**:模型檔之`define`不含schema,載入時由使用端以`define: { schema }`或`Model.schema()`指定(README〈Schemas〉).mysql、mariadb未以真實伺服器驗證(只驗查詢文字與注入之結果).

**盤點指令**:`Grep pattern: defaultSchema: path: src/dialects.js`(2處);`Grep pattern: schemaOf\( path: src/auto-sequelize.js`(4行:定義、精度查詢、原文查詢、外鍵查詢);`Grep pattern: target_schema !== path: src/auto-sequelize.js`(1處);`Grep pattern: OBJECT_ID\( path: src/dialects.js`(3處,皆含schema);`Grep pattern: adsrc path: src`(只在說明註解).

**測試**:`unit-schema`〈H1~H4〉、`unit-modelfile`〈U6〉(查詢文字)、`api-params`〈P7〉(只讀一次).真實之postgres、mssql以臨時容器對照,不入庫(取法同R11).

## R21 預設值之判讀

R12第2點之補充.2026-12-31起,sqlite、postgres、mssql依原文判讀(R22),本條第1、2、4點之形狀判斷(`renderDefault`)只用於mysql、mariadb:

1. **`bit(1)`之`b'1'`判讀只用於mysql、mariadb**;mssql之`bit`以數字0為`'0'`、其餘數字為`'1'`(R22),其餘方言之`bit(1)`逐字寫出資料庫所給之值.
2. **日期與時間之固定關鍵字**(`DATE_LITERALS`)寫成`sequelize.literal`之條件:型別以`date`、`time`(含`timestamp`)起首或為`smalldatetime`(`RE_DATE_TYPE`),且預設值恰為關鍵字或只多一層外括號(`isDateLiteral`).兩層以上之括號、轉型、帶精度者維持字串.
3. **sqlite之文字預設值**(`src/default-value.js`之`sqliteText`):原文為單引號、雙引號、反引號、方括號其中一種包住之單一文字者,為其內容;未加引號之單字(含`localtime`、`localtimestamp`)於sqlite作為預設值時亦為文字,`CURRENT_TIMESTAMP`、`CURRENT_DATE`、`CURRENT_TIME`、`TRUE`、`FALSE`、`NULL`除外.此判讀以sqlite建表並插入預設列所得之實際值為準.
4. 函數呼叫之名稱只認ASCII字母、數字、`_`、`$`(`RE_FN`):mysql、postgres、mssql之描述分不出文字`時間()`與函數呼叫,放寬後把文字誤判為函數之機會高於其用處.

**盤點指令**:`Grep pattern: RE_DATE_TYPE|isDateLiteral\( path: src/auto-sequelize.js`(4行:說明、兩者之定義、`renderDefault`之使用);`Grep pattern: sqliteText\( path: src/default-value.js`(2行:定義、`readSqlite`).

**測試**:`api-default`〈V1~V3〉(sqlite實檔:以產生之模型寫入一列,各欄之型別與值須與資料庫自己之預設列相同)、`unit-modelfile`〈U3〉.
