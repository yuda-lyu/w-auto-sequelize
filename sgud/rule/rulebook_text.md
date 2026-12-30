# 規則帳本:外來文字、參數與檔名

本檔為 `rulebook.md` 之分冊(2026-12-30 起,只搬移),總說明與索引見該檔.內文之「本檔」「上節」「下表」等為拆分前之說法,所引之條號與節依索引找到所在之檔.

## R12 資料庫內之文字只是字串(2026-12-15,as1203)

**規則**:
1. **單一出口**:寫入模型檔之每一段外來文字(表名、欄名含camelCase、外鍵目標表與欄、列舉值、無法對應之型別字串、註解、預設值、`additional`之鍵與值、`tableName`、`singular`、`plural`)一律經`src/js-str.js`之函數(`jsStr`、`jsKey`、`jsProp`、`jsVal`、`jsEnum`、`jsPlain`、`jsLen`、`jsDec`)轉為JS字串字面值,其內容永遠不會成為程式碼.跳脫:反斜線、所用之引號、控制字元(含換行、NUL)、U+2028、U+2029、雙向控制字元、單獨之代理字元;**不因名稱含引號而拒收**.**第1238項起**,`jsStr`、`jsKey`為wsemi之`cvJsStr`、`cvJsKey`(`wsemi/src/cvJsStr.mjs`、`wsemi/src/cvJsKey.mjs`,1.9.115起)之薄包裝,**跳脫規則之擁有者為wsemi**,本套件不再自備`RE_ESC`、`NAMED`、`hex`;`jsStr`先`typeof v === 'string' ? v : String(v)`再交`cvJsStr`(wsemi對非字串拋`invalid v: must be a string`,故轉字串留在本套件;`jsKey`同,先轉字串再交`cvJsKey`),`jsKey`之預設引號沿用wsemi之單引號(與修前相同).`String(v)`轉換失敗(無原型之物件、`toString`拋錯)者拋`TypeError`,由`generateText`之try轉為reject,不寫任何檔.
2. **程式碼與文字以旗標區分,不以字串形狀**:`sequelize.fn('<名>')`僅當預設值恰為識別字(可含點)加`()`(`isFnDefault`)且未被標為已知字串;日期與時間型別之固定關鍵字(`DATE_LITERALS`)為`sequelize.literal('…')`(條件見R21);其餘一律字串.sqlite之`describeTable`只給去引號之文字,無法分辨`'x()'`與`x()`,故`fixSqliteDefaults`依`PRAGMA table_info`原文,為引號包住之文字者還原其內容並以`TEXT_DEFAULTS`(WeakSet)標為已知字串(四種引號與判準見R21).mssql僅`N'…'`去N.已移除:`/^sequelize\.[^(]+\(.*\)$/`之形狀判斷、`_.trim(…,'"')`、`_.trimStart(…,'N')`、預設值經SQL跳脫.bit預設值為字串`'1'`、`'0'`(同修前).`comment`等非型別屬性不經型別對應表(`jsPlain`:空值原樣、`''`為`""`、其餘雙引號字串).
3. **`__proto__`、`constructor`**等表名與欄名於模型檔(計算鍵`['__proto__']`)與回傳之`tables`、`foreignKeys`皆保有(寫入用wsemi之`setOwnKey`、讀取用`getOwn`,一律只認自有屬性;`setOwnKey`之鍵只收字串,可能不是字串者先`String()`;`restoreProto`由原型取回mysql/postgres/mssql之`__proto__`欄).
4. **寫入SQL之外來文字**(外鍵查詢、精度查詢與表清單查詢之表名、資料庫名、schema)依方言跳脫(`src/dialects.js`):sqlite識別字`quoteSqlite`(只含文字、數字、組合記號、底線、`$`且首字非數字且非關鍵字者原樣,故普通名與非ASCII名之SQL同修前;其餘雙引號包住、內部雙引號加倍)、mysql與mariadb`escMysql`(反斜線跳脫)、postgres`escPg`(單引號加倍;含反斜線改`E'…'`)、mssql`escMssql`(單引號加倍,修前`addTicks`會刪去名稱內之引號;非ASCII加`N`前綴).名稱含空白、連字號、點、引號與保留字(`order`)者查詢須成功.
5. **普通名稱之輸出與修前位元組相同**,以對拍工具證明(見〈對拍〉),刻意差異逐項列於報告與README〈Breaking changes〉.

**站點全集**(`Grep pattern: jsStr\(|jsKey\(|jsProp\(|jsVal\(|jsEnum\(|jsPlain\(|jsLen\(|jsDec\( path: src`可重跑;行號為2026-12-15之值):

| 站點(`src/auto-sequelize.js`) | 外來值來源 | 處理 | 測試 |
|---|---|---|---|
| :106 `sequelize.fn(…)`之名 | 預設值(資料庫) | `jsStr`;僅`isFnDefault`且非已知字串 | `unit-modelfile`U3、`api-modelfile`T5 |
| :109 `sequelize.literal(…)` | 預設值 | `jsStr`;僅日期型別之固定關鍵字 | 同上 |
| :112 bit預設值 | 套件常數`'1'`、`'0'` | `jsStr`(等價) | `unit-modelfile`U3 |
| :116 字串預設值 | 預設值 | `jsStr`;mssql先去`N'…'`之N | 同上 |
| :122、:536 非字串預設值、`allowNull` | 描述物件 | `jsVal` | `unit-modelfile`U3 |
| :129、:132 無法對應或空之型別字串 | 型別(資料庫) | `jsStr(…,'"')`、`jsPlain` | `unit-modelfile`U4、`api-modelfile`T4 |
| :138、:150、:161 長度括號 | 型別 | `jsLen`:只取`(數字)` | 同上 |
| `renderType`小數分支之精度與小數位(R19) | 型別、精度查詢 | `jsDec`:只取`(數字)`與`(數字,數字)` | `unit-decimal`〈S1〉、`unit-jsstr` |
| `references.model`之`tableName`、`schema`(R20) | 外鍵目標 | `jsStr` | `unit-schema`〈H2〉 |
| :451 `sequelize.define(…)`之名 | 表名 | `jsStr` | `api-modelfile`T1、`unit-modelfile`U5 |
| :480 欄名 | 欄名 | `jsKey`(`__proto__`為計算鍵) | `api-modelfile`T2、`unit-modelfile`U5 |
| :488、:498 列舉值 | postgres `special`、mysql型別字串 | `jsEnum`、`parseEnum` | `unit-modelfile`U1 |
| :523、:524 `references.model`、`key` | 外鍵目標表與欄 | `jsStr` | `api-modelfile`T3、`unit-modelfile`U5 |
| :560、:561 其他屬性之鍵與值(comment等) | 描述物件 | `jsProp`、`jsPlain` | `unit-modelfile`U2 |
| :574 `field` | 原欄名(camelCase時) | `jsStr` | `api-modelfile`T2 |
| :597 `tableName`、:614、:615 `singular`、`plural` | 表名 | `jsStr` | `api-modelfile`T1(含`additional.name`) |
| :619、:620 `additional`之值與鍵 | 使用端選項(本套件未開放) | `jsStr`、`jsProp` | `api-modelfile`T6 |
| :257 `PRAGMA table_info(…)` | 表名 | `quoteIdent` | `unit-modelfile`U6、`api-modelfile`T1 |
| `src/dialects.js`各查詢:sqlite外鍵、mysql外鍵、postgres與mssql之外鍵、精度(`getPrecisionQuery`)、表清單(`showTablesQuery`) | 表名、資料庫名、schema | `quoteSqlite`、`escMysql`、`escPg`、`escMssql` | `unit-modelfile`U6(五方言逐字比對SQL)、`unit-decimal`〈S3〉、`unit-schema`〈H1〉、`api-modelfile`T3(sqlite實跑) |

範圍外(列為不可達,不改):`typescript`選項分支(`tableName`之`tsHelper.model.getModelFileStart`、`tsHelper.def.getMemberDefinition`、`getTableDefinition`;`WAutoSequelize`未轉傳該選項)、`tables`/`skipTables`選項分支(未轉傳);`src/ts-helper.js`含28處外來值串接,以`unit-wrapguard`之`knownTotal`釘住.

**守門**:`test/unit-wrapguard.test.mjs`以ESLint `Linter`加自訂規則掃`src/auto-sequelize.js`、`src/dialects.js`、`src/ts-helper.js`:含字串字面值之`+`串接、`+=`右側、模板字串、`.concat`之每一運算元,預設拒絕(須為包裝函數之呼叫、審查過之非外來值〔`allow`:縮排、屬性名常數、已包裝之運算式文字、筆數〕或範圍外〔`known`〕);`join`、`concat`、`replace`、`raw`、展開、`String()`等掃描盲點以筆數釘住(`counts`).新增或移動站點須同步更新該檔之`PINS`並逐項審查;自測含盲點與CRLF之樣本、`eval`/`vm`/`child_process`之禁用、變異鑑別(把任一包裝改回裸串接,守門須轉紅).指令:`npx mocha --no-parallel test/unit-wrapguard.test.mjs --timeout 180000`.

**對拍**:`test/tools/compareOut.mjs`(`node test/tools/compareOut.mjs --old <修前根> --new <現行根> --out <輸出夾>`;修前根須含`src/`及其`node_modules`解析)對語料(既有夾具、全部型別分支、預設值矩陣、四方言注入、11種選項變體)產出之整個輸出樹取雜湊逐檔比對,`unit-compare`證明該工具會抓到「多一檔」「少一檔」「改一個數字」及其他變異.輸出須相同或差異全為已列之刻意差異.

**測試與修前紅**:`api-modelfile`27案、`unit-modelfile`46案、`unit-jsstr`16案、`unit-wrapguard`11案、`unit-compare`7案、`api-params`16案(全套218案);最終版測試對修前`src/`副本之紅(逐檔以修前src為根跑,逾時60秒):`api-modelfile`20/27、`unit-modelfile`36/46、`api-params`8/16、`unit-wrapguard`5/11紅,`unit-jsstr`(16案)因修前無`js-str.js`整檔無法載入;既有測試之改寫:`api-diaglog-wire`1/29、`api-diaglog`2/39、`unit-diaglog`4/10紅(同步throw改reject、reject站點全集、`closeQuiet`),`api-reject`16案全過(行為不變).

**已知限制(第三方,fail-closed)**:①sqlite之`describeTable`以`result[name]=desc`組結果(sequelize 6.37.8),欄名為`__proto__`者改了原型,其後`for…in`拋`TypeError`,整批reject;表名含反引號者`PRAGMA TABLE_INFO(\`…\`)`失敗,亦reject.②mysql、postgres、mssql之`describeTable`同樣累積,`__proto__`欄由`restoreProto`取回(以注入式測試驗證,無真實連線).③sqlite空型別寫為`type: ""`(sequelize `define`可能拒收).④預設值為`x()`之文字,於非sqlite方言無法與函數呼叫分辨(描述資訊不含此分辨),依形狀視為函數.⑤mssql `describeTable`對Unicode預設值之處理為第三方行為.⑥pg之ENUM型別字串於回傳之`tables`中為引號跳脫後之形式;mysql、mariadb之列舉型別由sequelize之`describeTable`把開頭之`enum`轉為`ENUM`(不分大小寫),本套件只認大寫(`api-mariadb`〈R12〉以小寫之原始列守住).⑦sqlite新增一次`PRAGMA table_info`查詢(不計入`logging`紀錄).⑧兩表僅大小寫不同於Windows檔案系統同檔、`camelCaseForFileName`使兩名映成同檔:範圍外,可行作法為寫檔前以最終檔名(不分大小寫)去重並整批reject,本輪未做.⑨(外審,皆修前即有、範圍外,README〈Breaking changes〉已載)postgres、mssql之預設值於sequelize之`describeTable`即被改寫(去引號與型別轉換),文字預設值形如`task()`者寫為`sequelize.fn('task')`;sqlite之`table_info`不含生成欄(模型缺該欄),表名含`PRAGMA INDEX_LIST`等字樣者sequelize誤判結果形狀;(postgres與mssql之外鍵查詢已改為以schema加表名解析,見R20)、mysql跳脫於`NO_BACKSLASH_ESCAPES`模式下含單引號之名稱失效;表名加`.js`超過檔案系統上限(Windows 255字元)者`isFileName`(wsemi,無長度檢查)放行而寫檔時以fs錯誤reject(其餘表之檔照常寫出,見R17);`camelCase`選項於`WAutoSequelize`未轉傳(僅直接用`AutoSequelize`類別者可能遇欄名撞名).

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
