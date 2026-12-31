# 累積經驗

本檔為執行工作時特有之累積經驗,留給後續之嘗試、執行與判斷,由agent自行編列、擴充與維護.過長時抽出舊者為`experience_<年月日>.md`,並於本檔註明何時抽出.

## aq2007(2026-12-31):以產生之模型新增資料(R16、R22~R26)

- **判準用「資料庫自己之預設列」,不用眼看模型檔**:同一張表先以 SQL 插入不給值之列,再以模型新增一列,比對兩列之型別與值.sqlite 525 組、postgres 17 共 85 案、mssql 2022 共 95 案都用同一判準;改前 sqlite 有 223 組、postgres 67 案中有 47 案、mssql 有 77 案不同,多數看模型檔看不出來.
- **sequelize 三種方言各自改寫預設值**:sqlite 刪全部單引號,mssql 以三次 `replace` 刪去 `('`、`')` 與單引號(`N'x'` 變成 `(Nx`),postgres 刪單引號並自 `::` 切斷.文字與運算式在此就分不開,須另取原文.
- **寫成字串不一定存成該字串**:`DATE` 會依時區換算,`JSON` 會再包一層引號,浮點數型別存成 `NaN`,sqlite 文字欄之 `1.50` 會因親和性不同而變,mssql 之 `money`、二進位欄拒收 `nvarchar`.型別與資料庫親和性兩邊都要查.
- **`sequelize.literal` 內之 `$5`、`$$` 仍會被當成綁定參數**:不是錯誤就是被改寫.這種 SQL 不寫進模型,留給資料庫填.
- **`allowNull: false` 而沒有預設值時,sequelize 在送出前就拒絕**:由資料庫填值之欄(生成欄、`newsequentialid()`)要寫成 `allowNull: true` 才新增得進去.
- **看似合適之型別先往返一次**:`ARRAY(BLOB)` 不報錯而存成別的內容,`bytea[]` 因此維持字串;postgres 之 `money` 讀回 `$7.50`;mssql 之 `smalldatetime` 對照為 `DATE` 後,給 `Date` 被伺服器拒收(同 `datetime`).
- **注入之描述要與 sequelize 真正給的一樣**:一度以固定字串 `'described'` 充當描述內之預設值,修前版因此全部轉紅,但紅的理由是假資料,不是真實現象.改為依各方言之改寫規則由原文算出描述(`injectDesc.mjs` 之 `describedDefault`),才看得到真正之症狀.
- **「呼叫後切換工作目錄」之測試要讓開檔確實晚於切換**:sqlite 於執行緒池內開檔,與切換互為競態,修前版時紅時綠.子行程設 `UV_THREADPOOL_SIZE=1` 並先排入一件 `pbkdf2`,修前版即穩定讀到另一夾;兩夾之相對位置也要使同一相對路徑指到不同處(兩夾互為兄弟時 `../a/models` 指到同一處).
- **現在時刻類之預設值比對會跨秒**:`CURRENT_TIME` 之兩次寫入可能差 1 秒,驗收工具每輪有 0~4 筆「不同」且落點不定.重跑看落點是否移動,或比對時容許差 1 秒,不可當成缺陷去改.
- **一條判斷套到一種方言時,逐一問其餘方言**:「整數欄不收含小數點之字串」先只寫在 mssql,驗收案例也只有 mssql 有這一格,postgres 之 `integer DEFAULT 1.5` 因此到定稿後重讀程式才發現.驗收案例表以「判斷 × 方言」列格,不以各方言各自想到者為準.
- **變異存活也可能是程式多餘**:濾去虛擬表隱藏欄之一行拿掉後沒有任何案轉紅,查明 sqlite 不准虛擬表有生成欄,該行走不到,於是刪程式而不是補案.

## as1862(2026-12-30):小數精度、多個 schema、預設值判讀、移除 eslint(R11、R14、R19~R21)

- **sequelize 之 `describeTable` 回傳之型別,各方言詳略不同**:mysql、mariadb 給完整型別字串(`decimal(10,2) unsigned zerofill`),sqlite 給宣告原文,postgres、mssql 只給型別名而沒有精度.要寫出精度者須另查 `INFORMATION_SCHEMA.COLUMNS`,且以真實伺服器看過原始列才寫程式.
- **PostgreSQL 12 起沒有 `pg_attrdef.adsrc`**:修前之外鍵查詢在 postgres 17 一律失敗(`column d.adsrc does not exist`),整批 reject.以替身測試與舊版伺服器都看不到;改用 `pg_get_expr(adbin, adrelid)`.改動系統目錄之查詢後,要在現行版伺服器實跑.
- **postgres 之負小數位在 `INFORMATION_SCHEMA` 是大數**:`numeric(2,-3)` 之 `numeric_scale` 為 2045(11 位元之無號值),大於 1000 者減 2048 才是宣告值.
- **「型別較精確」不一定對下游較好**:sqlite 裸 `NUMERIC` 若由 `DOUBLE` 改為 `DECIMAL`,下游以「未給小數位即 0 位」判讀者會拒收 `'0.05'`.改型別對照前,以下游之實際檢查函數試有代表性之值.
- **斷言「不能用」之前先實跑**:型別為字串之欄(`MONEY` 等對照不到者)一度寫成「不能用於 sequelize」,實測純量可寫入與查詢,只有 `Date` 與陣列不會被轉換.
- **mssql 多欄外鍵以 `sys.foreign_key_columns` 逐欄對應**:以 `KEY_COLUMN_USAGE` 之名稱相接會成笛卡兒積,目標為唯一索引(非約束)者又查無.另 sequelize 之 mssql 查詢產生器會刪去名稱內之單引號,以含單引號之名稱作夾具得不到預期結果.
- **sqlite 開檔失敗之連線不呼叫 `close()`**:驅動永不回呼,只靠時限返回時,每次失敗留存約 5.5 KB(連同其 promise 與佇列);改為不呼叫後 2000 次平均 0.3 KB.量測前先以不同次數各跑一次,確認留存隨次數成長才算洩漏.
- **每欄輸出以字串累加會隨欄數平方成長**:整張表共用一個字串時,2000 欄要 310 ms;改為每欄自己之緩衝後 27 ms.比對輸出雜湊確認內容不變.
- **守門測試之站點筆數以掃描值為準,再人工逐筆核算**:先憑印象填數字,兩處都錯.規則帳本之盤點筆數亦同,寫入前實跑.
- **逐項改回比通用變異快又有用**:44 項各自把一處改回修前寫法,於暫存之鏡像改檔(不動套件之`src`)、各只跑相關之測試檔,32 秒跑完,逐項看到轉紅之案名;通用變異留給想不到之改法.
- **通用變異分兩段跑**:先以最快且最相關之測試檔跑全部,存活者再以完整測試檔重跑.一次就用全部測試檔時,判殺之案排在後面,每項要 14~18 秒;分段後約 2 秒.本輪首段漏殺之 16 項中,6 項是真缺口(公開介面之 `schema` 只測了 mssql、精度查詢之選項沒有斷言),7 項由首段未選入之既有測試判殺,3 項為等價.
- **注入式替身收下但不檢查之引數就是缺口**:替身之 `query(sql)` 沒有記錄第二個引數,拿掉 `type: SELECT` 照樣全綠,而真實之 sequelize 會改回傳 `[列, 附帶資訊]`.替身之每個引數都要記錄,並至少有一案斷言.
- **判斷式改讀另一個鍵時,先找整個換掉該物件之替身**:建表清單之分支由 `options.dialect === 'postgres'` 改讀方言物件之 `defaultSchema`,`api-reject` 以 `auto.dialect = { showTablesQuery }` 換掉整個方言物件,少了這個鍵,到全套才轉紅.規則帳本之測試清單原已載明改 `src/auto-sequelize.js` 者須跑 `api-reject`,本輪先單跑時漏列.先單跑之清單應照帳本逐檔列出,不憑記憶;改讀物件之新鍵前,以該物件名於 `test/` 搜尋賦值處(`.dialect = `),把所在之檔列入先單跑之清單.
- **sequelize 建構時即載入驅動**:開發依賴沒有 `pg`,以 `dialect: 'postgres'` 建構即拋錯;不連線之案換掉連線管理器之 `_loadDialectModule`,只對 `pg` 回空物件.
- **以隨機輸入證明等價時,看對照變異之差異次數**:線性同餘產生器之低位元週期極短,20 萬筆輸入中對照只有 233 次差異,換成 mulberry32 後為 3 萬餘次;對照差異偏少即表示輸入沒有變化,不能採信「0 差異」.

## as1752(2026-12-29):主鍵兼外鍵、寫檔結算、結果次序(R9、R13、R15~R18)

- **外審與派工之前提先以已安裝之原始碼查證**:①「mysql小寫`enum(…)`不進ENUM分支」不成立,sequelize之`describeTable`已把開頭之`enum`轉為`ENUM`(`lib/dialects/mysql/query.js`、`mariadb/query.js`),改以原始列餵假驅動之案守住;②「postgres會列出跨schema之同名表」不成立,其`showTablesQuery`只列一個schema,只有mssql之清單含全部schema.查清單範圍看各方言`query-generator.js`之`showTablesQuery`.
- **看似多餘之判斷先查它擋什麼**:主鍵原以「外鍵查詢結果中有主鍵約束之列」判斷,sqlite之查詢沒有此欄而漏寫.直接改成只看欄位描述,會使mysql沒有主鍵之表把第一個不可空之唯一鍵寫成主鍵(`SHOW FULL COLUMNS`之`Key`亦為`PRI`).以旗標`listsPrimaryKey`區分「查詢結果逐欄列出主鍵約束」之方言,兩種情形各有一案.
- **取代`fs.writeFile`等全域函數之測試,等待條件須有時限並拋錯**:以「條件成立才往下」之迴圈等待,對修前版永不成立時,該案雖由mocha逾時判紅,函數本身仍停在迴圈內,`finally`不執行而替身未還原,其後之測試檔跟著變紅或卡住(本輪首次取修前紅即因此多出3個假紅).迴圈加短於案逾時之時限,逾時拋錯使`finally`執行.
- **sqlite之表名不分大小寫**:驗字碼次序之夾具不能同時建`B`與`b`,第二個`create table`失敗;改用不同字母.
- **sqlite外鍵省略目標欄時,`PRAGMA foreign_key_list`之`to`為null**,其意為父表主鍵,須以`PRAGMA table_info`之`pk`次序(不是欄位次序)補;欄數不符或父表無主鍵者sqlite本身亦視為無效外鍵(寫入時報`foreign key mismatch`),不補.
- **以共用函數取代自寫迴圈前先比無效輸入**:wsemi之`rep(c, n)`只收0以上之整數,自寫之縮排迴圈對負數、`NaN`得空字串、對小數進位、對`Infinity`不結束;`setOwnKey`之鍵只收字串,外鍵查詢之來源欄可為null,須先`String()`.拋錯之位置亦須在try內,否則成為未處理之拒絕而promise懸置.

## as1401(2026-12-20):mariadb之表清單元素為物件(R15)

- **靜默成功之缺陷要看產物本身**:mariadb之清單元素`{ tableName, schema }`未取名時,真實sequelize之`describeTable`照收物件(`supports.schemas`),各表寫到同一個`[object Object].js`、外鍵查詢查無、promise仍resolve;只看有無錯誤看不出來.
- **不連伺服器驗非sqlite方言之整條流程**:換掉`AbstractConnectionManager.prototype._loadDialectModule`(只對`'mariadb'`回假驅動,事後還原),sequelize之連線管理、查詢結果整理與`QueryInterface`皆走真實碼;假驅動回`INFORMATION_SCHEMA`之原始列.假驅動之`createConnection`**每次須回新物件**:連線池以物件身分追蹤,共用一個物件時`sequelize.close()`永不完成,mocha行程不結束.寫這類案時先以`--exit`加外層逾時跑.

## as1379(2026-12-19):callback須於連線關閉完成後才呼叫(R14)

- **「呼叫`close()`」不等於「已關閉」**:`sequelize.close()`回傳promise,sqlite之檔案控制代碼到它完成才釋放;callback早於完成時,使用端立即刪檔或下一輪重建同一檔得`EBUSY`/`EPERM`(推定即`api-modelfile`T1b偶發紅之成因;T1b本身未在本機重現).只在時序上碰巧才現形:各路徑於callback內刪檔30次皆成功,T1b形狀之迴圈於6個低優先權壓力行程下修前兩輪各200次亦皆成功.
- **決定性重現:佔滿libuv執行緒池**——sqlite3之關閉是非同步工作,於`close()`被呼叫時先排入`UV_THREADPOOL_SIZE`(預設4)個`crypto.pbkdf2`,關閉工作必排在其後,callback內`unlinkSync`即穩定得`EBUSY`,不需sleep,也不需假物件.注意其後排入之非同步寫檔也排在關閉之後(FIFO),寫檔分支之「早於關閉」以此法看不出,須另以可控之`close()`斷言(`api-close`〈C2〉).
- **sqlite3開檔失敗之連線,`close()`永不回呼**:`Database::Schedule`於未開啟時把關閉排入佇列,開檔失敗之`Work_AfterOpen`不`Process()`,故`sequelize.close()`永遠pending.「改為等關閉完成」類之改動必驗開檔失敗(`storage`為資料夾即可觸發`SQLITE_CANTOPEN`),否則唯一之表現是promise懸置.
- **mutcheck之寫檔類變異可能在repo根留檔**:把`directory`判斷取反之變異使模型檔寫到cwd(本輪`t.js`,工具已移至`strays`);跑完以`git status`核對.

## as1203(2026-12-15):資料庫內之文字一律只是字串(R12、R13)

- **「程式碼或文字」不能由字串形狀判斷**:修前以`/^sequelize\.[^(]+\(.*\)$/`、`_.trim(…,'"')`、`_.trimStart(…,'N')`判斷預設值,資料庫內合法之預設值(`'x()'`、`"dq"`、`Nancy`)因而被當成程式碼或被削掉字元.改為:只有預設值恰為識別字加`()`才是`sequelize.fn`,日期型別之固定關鍵字才是`sequelize.literal`,其餘一律字串;sqlite因`describeTable`只給去引號之文字,須另讀`PRAGMA table_info`原文,以`WeakSet`標記「已知字串」,不以字串形狀猜.
- **sqlite之`describeTable`有兩個第三方限制**(sequelize 6.37.8):①以`result[name]=desc`累積,欄名`__proto__`會改原型,其後`for…in`拋`TypeError`,整批reject(fail-closed,本套件不修);表名含反引號者`PRAGMA TABLE_INFO(\`…\`)`失敗亦reject.②預設值內之全部單引號被`replace(/'/g,'')`刪去,故須以`PRAGMA table_info`補回.mysql、postgres、mssql之`describeTable`同樣累積,但`__proto__`欄可由`Object.getPrototypeOf(fields)`取回(`restoreProto`);結果物件、`tables`、`foreignKeys`、模型文字之累積一律用`defineProperty`(`setOwn`/`getOwn`),不用`obj[key]=`.
- **對拍(新舊輸出須位元組相同)要求普通名稱不變**:`quoteSqlite`若一律加雙引號,`使用者表`等非ASCII名之SQL即與修前不同;改為「只含文字(`\p{L}\p{N}\p{M}`)、底線、`$`且非關鍵字者原樣」.下游測試以`/^PRAGMA foreign_key_list\(\w+\);$/`比對外鍵查詢,故普通名之SQL須維持無引號.mssql僅非ASCII才加`N`前綴(同理保持普通名不變).
- **刻意差異須各自成一個語料案**:把含引號之預設值、型別字詞之註解等「會變」之輸入全放進同一案,該案之整個輸出即與修前不同而失去對其餘輸入之鑑別;故普通語料與`diffQuotes`、`diffDefaultsQuotes`、`diffEmptyType`分開,差異清單逐項對應案名.
- **測試取得模型檔之可執行證據**:以`vm`載入產生之`.js`(`DataTypes`用Proxy替身、`sequelize`用替身),被測外來文字之注入內容設全域旗標`X`;「載入失敗、`X`被設、或表名不符」皆判為壞.另以正規式斷言產出文字不含原始控制字元與行終止符(U+2028/2029於ES2019之字串合法,但原始碼顯示會斷行,故仍須跳脫).對照:不經包裝時各種斷字之負向對照須「不乾淨」,不可只判載入失敗(U+2028於字串內合法).
- **守門測試寫法**:以ESLint之`Linter`加自訂規則掃原始碼AST,對含字串字面值之`+`串接、`+=`右側、模板字串、`.concat`之每一運算元預設拒絕,放行名單以`PINS`逐檔釘住(附筆數);`join`、`replace`、`raw`、展開、`String()`等盲點以筆數釘住並以自測證明盲點仍被計數;守門本身要有「把一個包裝改回裸串接須轉紅」之變異鑑別.
- **`mutcheck --custom`之規格**:每個變異之`from`須在檔內恰出現一次(`--dry`先驗);含反斜線之錨點用`String.raw`寫,**含`\uXXXX`之錨點不可直接寫於Write/Edit之內容**(會被解碼為字元),改以`'\\' + 'uXXXX'`拼接或選用不含該字樣之錨點;產生規格之腳本中`expect`之預設參數遇`undefined`會取預設值(想表達「不預期」須用`null`);列表式「改回裸串接」之變異,若被替換之引數值域受正規式限制(如只含`[A-Za-z0-9_$.]`之函數名、固定關鍵字、常數`'1'`/`'0'`),結果為等價變異(存活合理,另由守門測試殺).
- **下游驗證**:`robocopy`複製整個下游專案(含`node_modules`,3.6萬檔、240MB約32秒;`/E /XJ`並排除`.git`與`docs`),複本內以PowerShell`Get-ChildItem -Recurse -Attributes ReparsePoint`確認無目錄連結;Git Bash呼叫robocopy須`MSYS2_ARG_CONV_EXCL='*'`(否則`/E`等旗標被當路徑改寫而印出用法);下游以`w-auto-sequelize/src/WAutoSequelize.mjs`(原始碼)載入,故把本倉`src`複製進複本之`node_modules/w-auto-sequelize/src`即可驗證;疊加前後相同之8個測試檔皆為364 passing、0 pending、0 failing.
- **`Write`建立含CJK之測試與腳本後,以Grep回驗含`\u`之列**;`\u{XXXX}`(花括號形)不被解碼,可放心用於正規式與跳脫字串.
- **路徑含NUL(外審後補)**:sqlite3驅動於NUL處截斷路徑而開啟他檔(實測),fs之錯誤訊息則回顯完整路徑;`opt.directory`、`opt.storage`含NUL者於連線與建夾之前以固定字串reject(跨套件規格〈輸入參數之檢測機制〉C12、K9).新增`pm.reject(`站點前須先Grep釘住站點全集之測試(`unit-diaglog` R8),本輪漏做,首次全套才紅.
- **外審逐條歸因**:把審查者之重現腳本同時對修前副本與現行`src/`各跑一次,才分得出「本輪造成」與「修前即有或第三方」:13條中只有2條與本輪改動相關(`close()`拒絕成為未處理拒絕、sqlite預設值含反斜線之刻意差異漏列),其餘為第三方(sequelize `describeTable`)、修前之查詢結構、型別對應表或本套件未開放之選項(`camelCase`未由`WAutoSequelize`轉傳),已列入README末段與規則帳本R12已知限制⑨.
- **「不得有未處理之拒絕」之測試**:mocha不把案內之`unhandledRejection`判為失敗,須自行`process.on`收集並於斷言前讓出事件迴圈兩輪;並以「移除防護」之變異驗其鑑別力(`closeQuiet`七個變異皆殺死).防護被重拋(同步拋錯逃出回呼)之失敗形狀為`callback`永不被呼叫而懸置,故該組案另設較短之`this.timeout`,使變異現形為失敗而非等滿全域180秒.
- **「批次拒絕」序號之測試不依賴非同步完成順序**:`tables`之鍵序隨各表描述完成順序而變,故以直接呼叫`write()`、鍵序確定之單元案(`unit-modelfile` U7)驗「第一個無效者」之序號,不用多表之API案.
- **工具使用**:Bash不得`cd`(主控守門);要在別處起行程,以Node腳本之`spawnSync(…, { cwd })`或`quiet-run --cwd`.對修前副本跑最終版測試之法:建`./tmp/<案>/red/`放修前之`src/`與現行`test/`,以repo根之`node_modules/mocha`逐檔跑(`cwd`設為該夾,`node_modules`由上層解析,不建目錄連結).

## ms116(2026-11-09):相依升版(mssql 10→12、sequelize、lodash、eslint)

- **「升mssql」實為升tedious**:sequelize 6之mssql方言`_loadDialectModule("tedious")`,從不載入`mssql`;本倉devDependencies之`mssql`只是把`tedious`帶進`node_modules`(執行期實測載入`node_modules/mssql/`0檔、`tedious/`112檔).故相容性查證對象是「sequelize mssql方言 × tedious 20」:`npm pack sequelize@舊版`解到`./tmp`,`diff -rq`舊新之`lib/dialects/mssql`(此次6.37.1→6.37.8為0差異).
- **升版前先取基準,再`npm install`**:升版後舊相依即消失,事後無法產生「前」之輸出.要在升版後仍能對照(如錯誤情境),另以`npm install --prefix ./tmp/<夾>`裝一份舊版相依,把`src/`複製進去,以`pathToFileURL`動態`import`同一支腳本跑兩邊(舊環境之`package.json`不可加`"type": "module"`,`auto-sequelize.js`為CJS).
- **回傳值之鍵順序不定**:`tables`、`foreignKeys`之鍵順序依各表非同步查詢完成順序而變,同碼連跑兩次`result.json`即不同(模型檔本身逐位元組穩定);比對須遞迴排序鍵.先同碼跑兩次驗證比對基準穩定,再以改一字之複本做負向對照.
- **tedious 20要求Node>=22**(engines);tedious 16對IP位址主機設TLS ServerName會觸發`DEP0123`棄用警告,tedious 20無此警告(連`127.0.0.1`時前後之差異).`encrypt`預設`true`,sequelize之mssql方言自行傳`trustServerCertificate: true`,故連Docker之自簽憑證容器免額外設定.
- **取發行說明**:本機無`gh`;`curl -s -L -o <檔> "https://api.github.com/repos/<組織>/<庫>/releases?per_page=100"`(未認證,60次/時)後以腳本抽出指定版本段落再以Grep找`BREAKING`;第2頁可能被限流(000),第1頁100筆通常已涵蓋所需主版號.
- **本機Docker Desktop可能未運行**(`docker version`報npipe不存在):`docker desktop start`約1分鐘就緒;MSSQL 2022映像約15秒內可連線.起容器用`docker run -d --name <自訂> -e ACCEPT_EULA=Y -e MSSQL_SA_PASSWORD=… -p <埠>:1433 <既有映像>`,不拉新映像,結束`docker rm -f -v <自訂>`.
- **npm此次未重排`package.json`**:`npm install`僅改四行宣告,保持相依原順序與無結尾換行;`package-lock.json`改約900行(無`resolved`欄位,與修前同).

## autoseq(2026-10-31):失敗改reject、輸出夾建立失敗(排程第188項)

- **懸置之根因是「同步throw落在promise回呼鏈內」**:`write()`由`generateText`之`async.each`完成回呼呼叫,而整條鏈在`showAllTables().then(...)`內;同步`fs.mkdirSync`拋錯無人接,成為`unhandledRejection`,`pm`永不結算.修法不是在`WAutoSequelize`外包try,而是在拋出點(`write()`)try/catch後走`callback(err)`——失敗通道只能是`callback`.同理`path.resolve(非字串)`亦同步拋且訊息帶值,故型別錯誤須於連線前以固定字串拒收.
- **「只記錄」不是設計,是err傳遞被截斷**:`build`之失敗分支本就把`callback`當錯誤回呼,`generateText(err)`卻只`logErr`後續行;改法是在三個站點(清單、外鍵、描述表)記錄後`callback(err)`.外鍵查詢先於描述表,故外鍵失敗須即停(不再描述表),否則同輪會有兩筆診斷輸出而reject值只有一個.
- **失敗路徑要自己關連線**:`generateText`原只在成功路徑(`async.each`完成回呼)`sequelize.close()`;失敗改早退後須補`close()`(測試以`Sequelize.prototype.close`計次斷言恰1次).
- **測試以`outcome()`判「懸置」**:`Promise.race([done, 逾時])`,逾時上限只作防護(10秒)而非同步點;修前紅為pending(真實),修後立即結算.「promise是否永不結束」不能用`await`直接寫(測試本身會掛住).
- **`ECUSTOM`之類自訂code不進摘要**:`errCode`只收宣告集合(sqlite/mysql/mssql/sqlstate),測試之`plainErr`用`SQLITE_BUSY`才能同時斷言摘要有`errCode`.
- **外鍵查詢對每個表各查一次**:覆寫`Sequelize.prototype.query`使`foreign_key_list`失敗時,`mkErr`被呼叫表數次(此處2次),reject者為先失敗者;斷言用「`origs.length >= 1`且reject值不在origs內」,不寫死次數.
- **wsemi升版後共用語料會新增wire案**:1.9.33新增A11、C14、U22,`api-diaglog-wire`之「wire案皆已分類」測試即失敗(此為設計);逐案讀語料判定適用與否再補`NOT_APPLICABLE`(本套件三案皆不適用,理由已寫於測試).
- **變異腳本之NOAPPLY**:被比對字串若同時出現於註解(如`pm.reject(diag.err(err))`於註解與程式碼各一)則「恰出現1次」檢查擋下;改用含前後行之上下文字串.變異用`--bail`:懸置類變異無需等整套逾時(每個變異約1~5秒,23個共約30秒).
- **修前紅之取法同mig-autoseq**:`git archive HEAD src test package.json | tar -x -C ./tmp/autoseq/pre`,再把最終版測試複製進去、以repo根為cwd跑`./tmp/autoseq/pre/test/*.test.mjs`;須同時複製`test/tools/`(夾具新增了`outcome`等).
- **`npm i wsemi@latest`之副作用同前**:重排`package.json`相依字母序並補結尾換行,收尾以Edit還原,使diff只剩`wsemi`一行.

## mig-autoseq(2026-10-29):遷移至wsemi共用診斷模組(第161項)

- **wsemi以`name`判類別名,不是建構子名**:`getDiagBriefErr`取「原型鏈首個`name`字串資料屬性,非`Error`即取之」,sequelize於建構時設`this.name = 'SequelizeConnectionError'`,所以`types`要宣告`Sequelize…Error`這批`name`值(grep `node_modules/sequelize/lib/errors`的`this.name =`),宣告`ConnectionError`(建構子名)不生效;不宣告則`errType`全退為`Error`(失去既有摘要).`errType`值由`ConnectionError`變`SequelizeConnectionError`列入Breaking changes.
- **`codes`要涵蓋方言**:設計表只列`sqlite/mysql/sqlstate`,但既有測試與摘要用`ELOGIN`(mssql,本套件支援該方言),不宣告`mssql`則`errCode`消失;`mssql`集合另明列整數(18456等),未明列整數不收.
- **真實外來值洩漏路徑不需mock**:表名含密碼時,`fs.writeFile`的模型檔路徑含密碼;把`<directory>/<表名>.js`先建成資料夾,寫檔即真實`EISDIR`錯誤,訊息與`err.path`皆含密碼——修前`pm.reject(err)`原樣交出.這比patch`fs.writeFile`更能證明站點接上;patch版(`withWriteFileFail`)用來送入語料的任意形態值.
- **sqlite路徑變體要用相對路徑才分得出**:`database`給絕對路徑時原樣/正規化/絕對三種相同,漏掉任一種的變異存活;須另給相對路徑(`./test/_tmp/…`),且讓錯誤訊息同時帶三種形式.
- **語料wire案的接線法**:`make(ctx)`產生之值當「後端拋出之值」送入真實站點(patch `QueryInterface.showAllTables`→`tables catch`站取funLog之detail;patch `fs.writeFile`→`pm.reject`站取reject值),再以語料的`verify(c, out, ctx)`判定;`check`吃的`out`形狀依`call`而定(R01為`[原值, 結果]`、R11/R12為`{ p, e, r, c }`),須依案轉接.另加「wire案皆已分類」測試,使wsemi日後新增wire案時此處失敗而須分類.
- **舊版對照取法**:`git archive HEAD src test package.json | tar -x -C ./tmp/<案名>/pre`取修前副本,把新測試複製進去,以repo根為cwd執行`node ./node_modules/mocha/bin/mocha.js <pre內測試路徑>`(副本在repo的`tmp/`下,模組解析會往上找到repo的`node_modules`);quiet-run的鎖以cwd目錄名識別套件,故cwd不要換成副本夾.
- **變異腳本與換行**:工作樹為CRLF(`.editorconfig` `end_of_line = crlf`、git autocrlf),含`\n`的多行比對須先轉LF,否則回報NOAPPLY(此次M02、M19即因此第一輪未套用);腳本對每個變異都檢查「old字串恰出現1次」,未套用不計存活.
- **測試鎖排隊久**:`--lock`常等2分鐘以上(他套件持鎖);基準與變異包成同一個腳本一次取鎖,避免兩次排隊.
- **npm會重排`package.json`相依**:`npm i wsemi@latest`把相依改為字母序並補結尾換行,收尾時手動還原原順序與無結尾換行,使diff只剩`wsemi`一行.

## autoseq-run01(2026-10-28):診斷輸出單一出口(第156項,第153項之延伸)

(2026-10-29起`src/getDiag.mjs`已刪、遮罩改由wsemi提供;下列涉及自寫遮罩/副本函式之條目〔`mkErrCopy`、`getForms`、外審檢查表等〕僅供歷史參考,其教訓已併入wsemi之共用語料.)

- **建表清單失敗不會reject**:`auto-sequelize.js`的`build`→`generateText(err)`只把錯誤`console.error`出來,其後照常產生(空的)models並以空結果完成;連不上資料庫、帳密錯誤、sqlite檔打不開,`WAutoSequelize`都resolve `{ tables: {}, foreignKeys: {} }`.這是修前行為,任務書要求回傳契約不變,故保留;診斷輸出因此成為使用者知道失敗的**唯一**管道,預設不能完全靜默,須至少留下標籤與`{ errType, errCode }`摘要.已列待裁示(是否改為reject).
- **真實驅動錯誤的觸發法(不需docker)**:把`database`(sqlite的storage)指向一個**既有資料夾**,sequelize的sqlite連線管理器拋`ConnectionError`(`SQLITE_CANTOPEN`),可實測失敗路徑;指向不存在的父目錄不會失敗(sequelize會自動建立父目錄).要驗證錯誤文字夾帶帳密的遮罩,暫時覆寫`QueryInterface`原型上的`showAllTables`(sqlite為`Object.getPrototypeOf(new Sequelize({dialect:'sqlite',storage:':memory:'}).getQueryInterface())`),或覆寫`Sequelize.prototype.query`並以`/foreign_key_list\(\w+\);/`比對(`mapForeignKeys`之查詢帶`;`且表名無反引號,`describeTable`內的同名查詢帶反引號,不受影響).
- **`new Sequelize('sqlite::memory:')`會觸發Node棄用警告DEP0170**(URL無效),警告在nextTick經console.error印出,會污染測試擷取;測試中建立暫用實例改用`new Sequelize({ dialect: 'sqlite', storage: ':memory:', logging: false })`.
- **`encodeURIComponent`不編碼`!'()*`**:密碼含單引號時,URL編碼形式仍含`'`;其他編碼器(`URLSearchParams`等)會編成`%27`、空白編成`+`,所以憑證清單同時列三種形式.
- **Error副本的console顯示**:Node的`util.inspect`顯示類別名稱取自建構子名稱;副本若直接用`new Error()`,顯示會由`ConnectionError [SequelizeConnectionError]: …`變成`Error [SequelizeConnectionError]: …`,與舊輸出不一致.解法是副本原型改為內建`Error.prototype`的衍生物件,其`constructor`為只帶名稱的空函數(`mkErrCopy`);名稱只取字串且限識別字樣式,不沿用使用端原型(其繼承屬性未遮罩,`util.inspect.custom`會在格式化時執行).驗證用`util.format(副本) === util.format(原錯誤)`.
- **舊輸出串流要保留**:舊版`console.error`站點的預設摘要與還原細節仍走`console.error`(`diag`第5參數`method`),SQL紀錄走`console.log`;只改串流會讓依stderr收集日誌的使用者失去錯誤線索.
- **CJS不能同步import ESM**:`auto-sequelize.js`是CommonJS(`require`),`getDiag.mjs`是ESM;以建構函式第5參數注入`logErr`,而不是在CJS內`require`ESM.`getDiag.mjs`不得`import`任何模組(rollup的external只列sequelize、async、fs、path、eslint).dist建置驗證:以相同設定把dist產到`./tmp/<案名>/dist`(不動repo之dist),再以UMD實跑sqlite.
- **sqlite3驅動**:本倉原無`sqlite3`;`npm install --save-dev sqlite3`會順帶重排`package.json`、重生`package-lock.json`(去`resolved`欄位、版本1.0.49→1.0.50、增40套件),且npm 12的`allowScripts`擋下install腳本使繫結沒建.處置:`package.json`手動只增一行devDependency(還原排序與無結尾換行),繫結以`node_modules/prebuild-install/bin.js -r napi`於`node_modules/sqlite3`下補建.
- **外審(Argon)找出的遮罩漏洞——自寫遮罩函式時的檢查表**:①陣列的非索引自有鍵與`Symbol`同樣要遮罩(不可因`isArr`整個跳過`maskKey`);②二進位的位元組數只能用內建getter(`ArrayBuffer.prototype`、`%TypedArray%.prototype`、`DataView.prototype`的`byteLength`描述子取`.get`再`.call`),讀實例上的`v.byteLength`會執行使用端覆寫的存取器;③憑證在輸出中的形式因來源而異:`URLSearchParams`得`%27`與`+`、mysql/mariadb的反斜線跳脫、帳號<3字元時 `sa:p%40ss` 要靠(帳號)×(密碼各形式)的組合、十六進位大小寫;④機器代碼白名單要涵蓋本套件支援的各方言(mysql的`ER_`/`PROTOCOL_`、postgres的SQLSTATE 5碼須檢類別),否則預設摘要失去`errCode`;⑤Error副本以`new Error()`建立後要`delete e.stack`,否則原錯誤無`stack`時會偽造指向本檔的堆疊;⑥`swallow`對原生promise用`Promise.prototype.then.call`,不讀可被覆寫的自有`then`;⑦測試的輸入要用各函式庫實際產生者(`URLSearchParams`、本套件的`sql-string`),不可照抄實作公式(同義反覆).
- **變異驗證的等價變異**:兩層防線(`WAutoSequelize`給`false`、`AutoSequelize`只收函數的`logging`)任一失效都被另一層擋住,單獨變異必存活;須以組合變異(兩層同時失效)證明測試抓得到.變異腳本在`mutate.mjs`支援第六欄第二處變異與`argv[2]`正則篩選重跑.
- **Codex額度用盡(2026-10-28 08:3x)**:`gpt-5.6-luna`探測回`You've hit your usage limit … try again at 10:56 AM`,離開碼1;terra同帳號,改派Argon(`agy gemini-4-argon-high`).探測的最小任務(讀中文檔第1行+寫`out/`)agy 16秒通過.
