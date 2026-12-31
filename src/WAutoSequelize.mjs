import path from 'path'
import genPm from 'wsemi/src/genPm.mjs'
import isstr from 'wsemi/src/isstr.mjs'
import isestr from 'wsemi/src/isestr.mjs'
import isFileName from 'wsemi/src/isFileName.mjs'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import getDiag from 'wsemi/src/getDiag.mjs'
import getDiagSecrets from 'wsemi/src/getDiagSecrets.mjs'
import AutoSequelize from './auto-sequelize.js'
import getSqlStmt from './getSqlStmt.mjs'


//診斷輸出與遮罩由wsemi之getDiag提供(規則見wsemi之R-DIAG-01), 本套件只宣告秘密來源、代碼集合、錯誤類別名、巢狀錯誤鍵與safe欄位

//sequelize之錯誤類別名(程式識別字, 非資料): 連線類與查詢類, 使safe摘要的errType保有SequelizeConnectionError等類別名, 其餘一律Error;
//wsemi之getDiagBriefErr取原型鏈首個name字串資料屬性(sequelize於建構時設this.name='Sequelize…'), 故宣告name值而非建構子名稱
const ERR_TYPES = ['SequelizeConnectionError', 'SequelizeAccessDeniedError', 'SequelizeConnectionAcquireTimeoutError', 'SequelizeConnectionRefusedError', 'SequelizeConnectionTimedOutError', 'SequelizeHostNotFoundError', 'SequelizeHostNotReachableError', 'SequelizeInvalidConnectionError', 'SequelizeDatabaseError', 'SequelizeTimeoutError', 'SequelizeQueryError', 'SequelizeBaseError']

//代碼集合: sqlite、mysql與mariadb、mssql、postgres(SQLSTATE)各方言之機器代碼; sequelize包裝驅動程式之錯誤, 代碼在original與parent
const ERR_CODES = ['sqlite', 'mysql', 'mssql', 'sqlstate']
const ERR_NESTED = ['original', 'parent']

//safe摘要會用到之鍵(errType與errCode由wsemi恆含)
const SAFE_KEYS = ['stmt']

//支援之資料庫種類(sequelize之方言名, 程式識別字)
const DIALECTS = ['mysql', 'mariadb', 'sqlite', 'postgres', 'mssql']

//適用opt.schema之資料庫種類(一個資料庫含多個schema者), 其餘種類忽略該設定
const DIALECTS_SCHEMA = ['postgres', 'mssql']


//getDbFile, sqlite之資料庫檔案於呼叫當時定案為絕對路徑(rulebook R26); ':memory:'為記憶體資料庫, 不是檔案
function getDbFile(p) {
    return p === ':memory:' ? p : path.resolve(p)
}


function getStoragePaths(dialect, storage, database) {
    //sqlite之資料庫檔案路徑(儲存路徑, 診斷輸出之細節須遮罩): storage未給時sqlite以database為檔案; 取原樣、正規化與絕對路徑, 其餘方言無檔案路徑
    if (dialect !== 'sqlite') {
        return []
    }
    let p = isestr(storage) ? storage : database
    if (!isestr(p)) {
        return []
    }
    return [p, path.normalize(p), path.resolve(p)]
}


/**
 * 由指定資料庫生成各表的models資料
 *
 * 任一步失敗(參數無效、缺少資料庫驅動、建表清單、描述表或外鍵查詢失敗、表名不可作為檔名、建立輸出資料夾失敗、寫出模型檔失敗)皆reject(不同步拋出)，不以空結果或部分結果resolve，失敗時不寫出任何模型檔(某個模型檔寫不出來者，其餘各檔仍寫完，全部結束後才reject，值為表名次序中之第一個錯誤，已寫出之檔不回復)；資料庫沒有表不是失敗，resolve空結果
 *
 * 回傳之tables與foreignKeys，表名依字碼次序排列(整數形狀之表名，如'10'，依JavaScript物件之規則排在最前)，各表之欄位維持資料庫內之次序；欄位為主鍵又為外鍵者，模型檔同時寫出primaryKey與references；sqlite之外鍵省略目標欄(REFERENCES 父表)者以父表之主鍵為目標欄
 *
 * 資料庫內之文字(表名、欄名、型別、預設值、註解、列舉值、外鍵之表名與欄名)一律只是資料：寫入模型檔時皆轉為字串字面值(跳脫反斜線、引號、控制字元、換行、U+2028、U+2029與單獨代理字元)，不會成為程式碼，名稱含引號等字元者照常產生；欄名或表名為__proto__、constructor等者於模型檔與回傳之tables皆保有。外鍵查詢與表清單查詢中之表名、資料庫名與schema依方言跳脫
 *
 * 模型檔之預設值，以「用模型新增一列而不給該欄時，所存之值與資料庫自己之預設值相同」為準。sqlite、postgres與mssql依資料庫所存之預設值原文判斷：文字與數字為字串，其餘(函數、關鍵字、運算式)為sequelize.literal(postgres之識別字加()，如now()，為sequelize.fn)，寫成字串會存成他值者(如日期時間欄之文字、JSON欄之文字)亦為sequelize.literal，NULL不寫出；sqlite未加引號之單字(含localtime、localtimestamp)依sqlite之規則為文字。只能由資料庫填入者(mssql之newsequentialid()、以sp_bindefault繫結者，以及含$名稱而會被sequelize當成綁定參數之SQL)不寫出預設值而加註解，該欄寫成allowNull: true，新增時不給值即由資料庫填入。mysql與mariadb依欄位描述之形狀判斷：識別字加()為sequelize.fn，日期時間型別之固定關鍵字(current_timestamp、current_date、current_time、localtime、localtimestamp)與bit(n)之b'101'為sequelize.literal，其餘為字串
 *
 * 模型檔之型別：MONEY為DataTypes.DECIMAL(19, 4)(postgres之money讀回為含貨幣符號之文字，維持字串)、SMALLMONEY為DataTypes.DECIMAL(10, 4)、SMALLDATETIME為DataTypes.DATE；postgres之陣列為DataTypes.ARRAY(元素型別)，元素為列舉、位元、間隔、範圍、bytea與自訂型別者以型別名稱之字串寫出；mysql與mariadb之float(M,D)、double(M,D)帶位數，UNSIGNED與ZEROFILL只於此兩者寫出；無法對應之型別為型別名稱之字串。sqlite之生成欄列於模型檔並加註解，寫成allowNull: true，不可給值
 *
 * 寫出模型檔時，任一表名不可作為檔名(wsemi之isFileName判定：含路徑分隔字元、為.或..、含NUL，Windows另含<>:"|?*與控制字元，或為空)者，整批reject固定字串'invalid table name: not usable as a file name (m of n tables, first at index i), no model file written'(不含該表名，只以筆數與序號定位)，先於建立輸出資料夾，不寫任何檔；directory為null或''(只回傳結果)時不檢查。建表清單內有兩個以上同名而分屬不同schema之表(mssql之清單含全部schema，其餘方言只列一個)者，reject固定字串'invalid table list: the same table name is in more than one schema, no model file written'(不含該表名)，不論directory為何
 *
 * 診斷輸出(sql紀錄與錯誤)皆經wsemi之getDiag單一出口：預設只輸出固定標籤與不含個資之摘要(不含sql全文、資料值、錯誤原文、路徑)，sql紀錄預設關閉；資料庫帳號、密碼與sqlite檔案路徑於opt.logDetail與opt.funLog之細節皆以***遮罩；reject與同步拋出之後端錯誤，其中的憑證(密碼、帳號:密碼、連線字串帳密)亦以***遮罩(單獨帳號與儲存路徑不遮)
 *
 * @class
 * @param {Object} [opt={}] 輸入設定物件，預設{}。以wsemi之getOptReader一次讀取其自有屬性(不讀原型鏈、不寫回opt)；須為一般物件(未給、null視為{})，陣列、函數、類別實例或不可讀(已撤銷之Proxy)者reject固定字串'invalid opt: must be a readable object'
 * @param {String} [opt.database=null] 輸入資料庫名稱字串，預設null。未給、null或''者reject'need database'；給了而非字串者reject'invalid opt.database: must be a string'(不回顯該值)。dialect為'sqlite'而未給storage者以此為資料庫檔案位置，此時含NUL字元者reject'invalid opt.database: must not contain a NUL character'
 * @param {String} [opt.username=null] 輸入使用者名稱字串，預設null。未給、null或''者reject'need username'；非字串者reject'invalid opt.username: must be a string'
 * @param {String} [opt.password=null] 輸入密碼字串，預設null。未給、null或''者reject'need password'；非字串者reject'invalid opt.password: must be a string'
 * @param {String} [opt.dialect=null] 輸入資料庫種類字串，預設null，可選'mysql', 'mariadb', 'sqlite', 'postgres', 'mssql'。未給、null或''者reject'need dialect'；其餘值reject'invalid opt.dialect: must be one of 'mysql', 'mariadb', 'sqlite', 'postgres', 'mssql''
 * @param {String} [opt.directory='./models'] 輸入models儲存的資料夾名稱字串，預設'./models'。null或''者不建立資料夾、不寫出模型檔，只回傳結果；相對路徑於呼叫當時依工作目錄定案，其後切換工作目錄不影響寫出位置；其餘非字串(含0、false、NaN)者reject固定字串'invalid opt.directory: must be a string'、含NUL字元者reject'invalid opt.directory: must not contain a NUL character'(皆不回顯該值)；資料夾無法建立(如為既有檔案、父層為既有檔案、無權限)者reject fs之錯誤(訊息只帶系統呼叫與路徑，有code與path)
 * @param {String} [opt.host='localhost'] 輸入連線主機host位址字串，預設'localhost'。給了而非字串者reject'invalid opt.host: must be a string'
 * @param {Integer} [opt.port=null] 輸入連線主機port整數，預設null。數字或數字字串(如'3306')皆可，範圍1~65535，以數字傳給sequelize；未給或null者reject'need port'；給了而不是範圍內之整數(含0、''、小數、超出範圍)者reject'invalid opt.port: must be an integer from 1 to 65535'
 * @param {String} [opt.storage=''] 輸入sqlite檔案位置字串，預設''。相對路徑(含未給storage而以database為檔案者)於呼叫當時依工作目錄定案；':memory:'為記憶體資料庫。給了而非字串者reject'invalid opt.storage: must be a string'，含NUL字元者reject'invalid opt.storage: must not contain a NUL character'
 * @param {String} [opt.schema=null] 輸入schema名稱字串，預設null，適用於dialect為'postgres'與'mssql'：只列出該schema之表並以它描述，外鍵亦於該schema內查詢。未給或null者，'postgres'為'public'，'mssql'為列出全部schema之表(同一表名在兩個以上schema者reject)。給了而不是有內容之字串(含'')者，不論dialect皆reject'invalid opt.schema: must be a non-empty string'；其餘dialect忽略所給之值。該schema不存在或沒有表者resolve空結果
 * @param {Boolean} [opt.logging=false] 輸入是否紀錄sequelize實際執行的sql指令布林值，預設false，型別錯誤者視同false。為true時預設只輸出敘述種類(如console.log('sql', { stmt: 'SELECT' }))，不輸出sql全文；需搭配opt.logDetail或opt.funLog才取得sql全文(含表名)
 * @param {Boolean} [opt.logDetail=false] 輸入是否於console輸出遮罩後之細節布林值，預設false，型別錯誤者視同false。診斷輸出(console)預設只含固定標籤與不含個資之摘要(不含sql全文、錯誤原文、路徑)；為true時console輸出(label, 細節)：sql全文以console.log('sql', sql全文)，建表或外鍵查詢失敗之錯誤物件副本以console.error(label, 錯誤)，有洩漏個資之風險，僅供除錯使用。帳號、密碼與sqlite檔案路徑於任何情形皆以***遮罩
 * @param {Function} [opt.funLog=null] 輸入診斷輸出函數(label, safe, detail)，預設null，非函數者視同null。給予時診斷輸出只交給此函數(不寫console)：label為固定標籤('sql'、'foreign keys catch'、'tables catch')，safe為不含個資之摘要物件(如{ stmt: 'SELECT' }、{ errType: 'SequelizeConnectionError', errCode: 'SQLITE_CANTOPEN' })，detail為完整細節(sql全文字串、錯誤物件之副本；帳號、密碼與sqlite檔案路徑已遮罩為***)。此函數拋錯或回傳reject之promise皆不影響產生models之流程。遮罩規則與選項語意同wsemi之getDiag
 * @returns {Promise} 回傳Promise，resolve回傳產生的models資料{ tables, foreignKeys }，reject回傳錯誤(本套件自身之檢查訊息如need database、invalid opt.directory: must be a string為固定字串；建表清單、描述表、外鍵查詢、建立資料夾與寫檔失敗為後端或fs之錯誤，其中的憑證已遮罩，無憑證者為原物件)
 */
function WAutoSequelize(opt = {}) {
    let pm = genPm()

    //params, 以wsemi之getOptReader一次讀取(只讀自有屬性, 每鍵只取一次, 不寫回opt); opt不可讀(陣列、函數、類別實例、已撤銷之Proxy等)或參數型別、範圍不符者,
    //以固定字串reject(訊息只含鍵名, 不含傳入之值); 未給(含null)與空字串之database、username、password、dialect為need xxx
    let rd = getOptReader('WAutoSequelize', opt)
    let database = ''
    let username = ''
    let password = ''
    let dialect = ''
    let port = null
    let host = 'localhost'
    let storage = ''
    let schema = null
    let directory = './models'
    let dirOut = null
    let dbFile = ''
    let logDetail = null
    let funLog = null
    let logging = false
    try {
        database = rd.strict('database', '', isstr, 'a string')
        if (!database) {
            pm.reject('need database')
            return pm
        }
        username = rd.strict('username', '', isstr, 'a string')
        if (!username) {
            pm.reject('need username')
            return pm
        }
        password = rd.strict('password', '', isstr, 'a string')
        if (!password) {
            pm.reject('need password')
            return pm
        }
        //dialect, 空字串視為未給; 其餘須為支援之種類, 訊息列出可選值
        dialect = rd.status('dialect') === 'given' && rd.read('dialect') === '' ? '' : rd.strictEnum('dialect', '', DIALECTS)
        if (!dialect) {
            pm.reject('need dialect')
            return pm
        }
        port = rd.strictInt('port', null, { use: 'port' }, 'an integer from 1 to 65535')
        if (!port) {
            pm.reject('need port')
            return pm
        }
        host = rd.strict('host', 'localhost', isstr, 'a string')
        storage = rd.strict('storage', '', isstr, 'a string')
        //路徑含NUL者無效, 固定字串不回顯值
        if (storage.indexOf('\x00') >= 0) {
            pm.reject('invalid opt.storage: must not contain a NUL character')
            return pm
        }
        //sqlite未給storage者以database為資料庫檔路徑, 同上
        if (dialect === 'sqlite' && !storage && database.indexOf('\x00') >= 0) {
            pm.reject('invalid opt.database: must not contain a NUL character')
            return pm
        }

        //schema, 未給(含null)者postgres為'public', mssql為列出全部schema; 任何資料庫種類給了無效值皆拒絕
        schema = rd.strict('schema', null, isestr, 'a non-empty string')

        //directory, 未給(undefined)為'./models'; null與''者不寫出模型檔; 其餘須為字串(為寫入目標, 無效值不當成未給; 於連線前以固定字串拒收, 不回顯該值)
        if (rd.status('directory') === 'unreadable') {
            pm.reject('invalid opt.directory: must be a string')
            return pm
        }
        let dv = rd.read('directory')
        if (dv !== undefined) {
            directory = dv
        }
        if (directory !== null && !isstr(directory)) {
            pm.reject('invalid opt.directory: must be a string')
            return pm
        }
        //路徑含NUL者無效(fs之錯誤訊息會回顯完整路徑), 固定字串不回顯值
        if (directory && directory.indexOf('\x00') >= 0) {
            pm.reject('invalid opt.directory: must not contain a NUL character')
            return pm
        }

        //logging, 須恰為true才生效(型別錯誤、讀取拋錯者視同false); 診斷輸出之opt.logDetail與opt.funLog同由此快照取得, 其後不再讀取使用端的opt
        logging = rd.read('logging') === true
        logDetail = rd.read('logDetail')
        funLog = rd.read('funLog')

        //相對路徑於呼叫當時定案(rulebook R26): 開啟資料庫檔與寫出模型檔皆在等待之後, 呼叫端其間切換工作目錄者不得讀寫另一處之檔
        dirOut = directory ? path.resolve(directory) : directory
        dbFile = dialect === 'sqlite' ? getDbFile(storage || database) : storage
    }
    catch (err) {
        //getOptReader之固定訊息(invalid opt: must be a readable object、invalid opt.<鍵>: must be …), 不含傳入之值
        pm.reject(err.message)
        return pm
    }
    let options = {
        dialect,
        directory: dirOut,
        host,
        port,
        storage: dbFile,
        // additional: {
        //     timestamps: false
        // },
        // lang: 'esm' //使用sequelize-auto最新版可使用lang="es5" | "es6" | "esm" | "ts", 待測試, 但其對nvarchar(MAX)無法轉回TEXT
    }

    //schema, 只交給適用之資料庫種類: sequelize於其他種類會把它當成表名之前綴
    if (schema !== null && DIALECTS_SCHEMA.indexOf(dialect) >= 0) {
        options.schema = schema
    }

    //diag, 診斷輸出之單一出口(R1): src內所有console輸出與傳給sequelize之sql紀錄函數皆經此(wsemi之getDiag), src不得直接呼叫console;
    //預設只輸出固定標籤與不含個資之摘要, opt.logDetail輸出遮罩後細節, opt.funLog取代console; 帳號、密碼與sqlite檔案路徑於診斷輸出皆遮罩;
    //getDiag取上方之快照(logDetail與funLog), 其後各路徑共用
    let diag = getDiag({ logDetail, funLog }, {
        secrets: getDiagSecrets({ username, password, paths: getStoragePaths(dialect, storage, database) }),
        codes: ERR_CODES,
        types: ERR_TYPES,
        nested: ERR_NESTED,
        safeKeys: SAFE_KEYS,
    })

    //logging為傳給sequelize之logging函數, 未開啟時為false(sequelize不再以預設logger console.log輸出);
    //開啟時sequelize以(sql全文, 計時)呼叫, 只取第一個引數; 預設只輸出敘述種類, sql全文為細節; 為函數故亦無logging:true之棄用警告
    let logSql = (sql) => {
        diag('sql', { stmt: getSqlStmt(sql) }, () => sql)
    }
    options.logging = logging ? logSql : false

    //logErr, 舊版以console.error(err)輸出之站點(建表清單、描述表與外鍵查詢失敗; 輸出後auto.run即以同一錯誤呼叫callback, 由下方pm.reject(diag.err(err))交出):
    //預設只輸出標籤與{ errType, errCode }(走console.error), 錯誤物件為細節
    let logErr = (label, err) => {
        diag(label, diag.brief(err), () => err, 'error')
    }

    //auto, 缺少資料庫驅動等情形由sequelize同步拋出(後端之外來值), 以reject交出(不同步拋出), 經diag.err
    //isFileName為wsemi之檔名判斷, 由此注入AutoSequelize, 寫出模型檔前以之檢查全部表名
    let auto = null
    try {
        auto = new AutoSequelize(database, username, password, options, logErr, (name) => isFileName(name))
    }
    catch (err) {
        pm.reject(diag.err(err))
        return pm
    }

    //run, err為建表清單、描述表、外鍵查詢、建立輸出資料夾與寫檔等後端之外來值(如fs錯誤訊息含路徑, 路徑中的表名可含密碼), 經diag.err; 上方need xxx、invalid opt…之reject與表名不可作為檔名(AutoSequelize.FixedMsg)為本套件固定字串, 不經遮罩
    try {
        auto.run(function (err) {
            if (err) {
                pm.reject(err instanceof AutoSequelize.FixedMsg ? err.message : diag.err(err))
            }
            else {
                pm.resolve({
                    tables: auto.tables,
                    foreignKeys: auto.foreignKeys,
                })
            }
        })
    }
    catch (err) {
        pm.reject(diag.err(err))
    }

    return pm
}


export default WAutoSequelize
