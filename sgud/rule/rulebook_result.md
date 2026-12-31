# 規則帳本:模型檔之主鍵與外鍵、寫檔、結果次序

本檔為`rulebook.md`之分冊(R16~R18,2026-12-29,as1752).

## R16 主鍵與外鍵

**規則**:
1. **主鍵以欄位描述(`describeTable`)之`primaryKey`為準**.兼為外鍵之欄,模型檔同時寫出`primaryKey: true`與`references: { model, key }`;複合主鍵之各欄亦同.漏寫主鍵者,sequelize於載入模型時視該表沒有該主鍵,可能自行加上`id`欄.
2. **唯一例外**:外鍵查詢逐欄列出主鍵約束之方言(`src/dialects.js`之`listsPrimaryKey: true`:mysql〔mariadb同一物件〕、mssql),該欄有查詢結果而其中沒有主鍵約束之列者不寫`primaryKey`.此判斷要擋的是:沒有主鍵之表,mysql把第一個不可空之唯一鍵描述為主鍵.sqlite之查詢結果只有外鍵、postgres之查詢於外鍵以外只列各約束之第一欄,兩者查不到主鍵之列不代表不是主鍵,故不設此旗標.新增方言時依其外鍵查詢是否逐欄列出主鍵約束決定.
3. **sqlite外鍵省略目標欄**(`REFERENCES parent`,查詢結果之`to`為null)者,目標欄為父表之主鍵:以`PRAGMA table_xinfo(<父表>)`之`pk`次序逐欄補上(`fillSqliteTargets`),模型檔與回傳之`foreignKeys`和明寫目標欄者相同.父表不存在、沒有主鍵、或主鍵欄數與該外鍵之欄數不同者,sqlite亦視為無效之外鍵,不補,該欄不寫出`references`.只為省略者查父表,同一表內之同一父表只查一次;該查詢失敗即外鍵查詢失敗(R10).
4. **模型檔之`references`只由外鍵查詢之結果寫出**.sqlite之`describeTable`另於欄位描述放入`references`物件,不當成一般屬性(修前寫出`references: "[object Object]",`一列,其後真正之`references`覆蓋之).
5. **postgres之多欄外鍵逐欄列出**:以`unnest(conkey, confkey) WITH ORDINALITY`取各欄與其目標欄之對應,每欄皆寫出`references`.外鍵以外之約束只列第一欄(多欄之唯一約束若逐欄列出,各欄會被寫成單獨唯一).同一欄有數列結果者後者蓋前者,故排序為外鍵在後、其中各外鍵之第一欄在最後,使同屬數個外鍵之欄以自己為首欄者為準.
6. **欄名不以內容判斷有無**:查詢結果之來源欄、目標欄為字串即有值(`isstr`),名稱為空白字元者照常寫出`references`.

**既有輸出之變動**(以`compareOut`新舊對拍338檔):sqlite模型檔少第4點之一列;sqlite主鍵兼外鍵之欄多`primaryKey: true`;注入之mysql、mariadb、mssql、postgres模型檔0處差異.postgres於複合主鍵之第二欄以後兼為外鍵者多`primaryKey: true`(`unit-modelfile`〈U12〉以注入之查詢結果驗,語料內無此形).

**盤點指令**:`Grep pattern: listsPrimaryKey: true path: src`(2處);`Grep pattern: let isPrimaryKey path: src/auto-sequelize.js`(1處,為模型檔主鍵之唯一判斷);`Grep pattern: isstr\(ref\. path: src/auto-sequelize.js`(1處).

**測試**:`api-result`〈R16〉(sqlite實檔;模型檔另以真實之sequelize載入並以主鍵讀回)、`unit-modelfile`〈U12〉(各方言注入,含mysql、mariadb、mssql沒有主鍵之唯一鍵不誤寫)、`unit-types`〈T6〉(postgres之查詢文字與注入;真實之postgres 17以臨時容器對照,不入庫)、`api-diaglog`〈R2 R7〉(`golden-contract.json`).

## R17 寫出模型檔

**規則**:
1. 某檔寫不出來不影響其餘各檔:全部寫檔結束後才呼叫callback(公開介面之promise此時才了結),其後不再有寫檔;與R14相同,了結表示工作結束.
2. 有失敗者交出**表名次序**中之第一個錯誤(與完成之先後無關),為原錯誤物件.已寫出之檔保留,不回復.
3. 同時寫檔之數上限為16(`WRITE_LIMIT`,固定值,不設選項),表再多亦不會同時開啟大量檔案.
4. 檔名檢查(R13)與建立資料夾(R9)之失敗在寫檔之前,該兩者不寫任何檔.

**盤點指令**:`Grep pattern: fs\.writeFile\( path: src`(1處,於`createFile`);`Grep pattern: WRITE_LIMIT path: src`(3行:註解、定義、使用);`Grep pattern: async\.each path: src/auto-sequelize.js`(3處:外鍵查詢、描述表、寫檔;前兩者為資料庫查詢,不開檔,首個失敗即結束且不寫任何檔,見R10).

**測試**:`api-write`(6案:真實之fs二案;其餘以可控之`fs.writeFile`替身驗結算時機、錯誤之次序、同時數恰為16.替身案之等待迴圈須有時限並拋錯,使`finally`還原替身).

## R18 結果之次序

**規則**:回傳之`tables`與`foreignKeys`,其表名依字碼次序(`Array.prototype.sort`之預設比較,大寫在小寫之前),與資料庫、建表次序及各查詢完成之先後無關;整數形狀之表名(如`10`)由JavaScript引擎依數值排在最前.各表內欄位之次序為資料庫之次序,例外有二:欄名為整數形狀者同樣依數值排在最前;非sqlite之`__proto__`欄由`restoreProto`取回而排在最後(sqlite之此種表無法描述,整批reject).模型檔之寫出次序與`tables`相同,檔案內容不受次序影響.由`sortByName`於`build`結束時套用一次(失敗者不排,結果不交出).

**盤點指令**:`Grep pattern: sortByName path: src/auto-sequelize.js`(4行:註解、定義、`tables`、`foreignKeys`).

**測試**:`api-result`〈R18〉(建表次序相反、描述查詢完成次序相反、整數形狀之表名、欄位次序).

## 變異驗證

2026-12-29(as1752):逐項改回16個(各規則之修正逐一改回修前之寫法)全數有案轉紅;改動行之一般變異見`sgud/state/state.md`之最近一次驗證.
