let Sequelize = require('sequelize')
let async = require('async')
//let fs = require('graceful-fs-extra');
let fs = require('fs')
let path = require('path')
//let mkdirp = require('mkdirp')
let dialects = require('./dialects')
//let _ = Sequelize.Utils._;
let _ = require('lodash')
let tsHelper = require('./ts-helper')
//寫入模型檔之外來文字之單一出口(rulebook R12): 資料庫內之名稱、型別、預設值、註解、列舉值只是資料, 寫入模型檔之每一段外來文字一律經js-str之函數
let { jsStr, jsKey, jsProp, jsVal, jsEnum, jsPlain, jsLen, jsDec, isFnDefault, parseEnum } = require('./js-str')
//wsemi之函數(ESM之default匯出, 取法同js-str.js)
let isstr = require('wsemi/src/isstr.mjs').default
let isfun = require('wsemi/src/isfun.mjs').default
let rep = require('wsemi/src/rep.mjs').default
let strdelright = require('wsemi/src/strdelright.mjs').default
let setOwnKey = require('wsemi/src/setOwnKey.mjs').default


//WRITE_LIMIT, 同時寫出之模型檔數上限
const WRITE_LIMIT = 16


//getOwn(讀)與wsemi之setOwnKey(寫), 以資料庫內之名稱(表名、欄名)為鍵存取物件之唯一方式: 一律只認自有屬性;
//'__proto__'、'constructor'、'toString'等名稱不會落到原型鏈(讀取會取到Object.prototype、賦值會改原型而使該項遺失或汙染), 其結果於回傳之tables、foreignKeys與模型檔皆保有該名稱
//setOwnKey之鍵只收字串, 可能不是字串者(外鍵查詢結果之來源欄可為null)先以String()轉換
let hasOwn = Object.prototype.hasOwnProperty

function getOwn(obj, key) {
    return hasOwn.call(obj, key) ? obj[key] : undefined
}


//sortByName, 鍵(表名)依字碼次序排列之新物件: 各表之查詢為非同步, 完成次序不定; 整數形狀之鍵(如'10')由JS引擎依數值排在最前
function sortByName(obj) {
    let out = {}
    _.each(_.keys(obj).sort(), function(k) {
        setOwnKey(out, k, getOwn(obj, k))
    })
    return out
}


//closeQuiet, 關閉連線, 回傳於關閉結束後才完成且永不拒絕之promise: 呼叫端等它完成才callback, 使callback時sqlite之資料庫檔已不被本套件持有;
//關閉之失敗(同步拋出或其promise被拒絕)不改變已確定之結果(成功之模型文字或先發生之錯誤), 亦不得成為未處理之拒絕而使行程終止.
//err為本次執行之失敗(若有): sqlite開檔失敗(Sequelize.ConnectionError)者沒有已開啟之檔案, 而sqlite3對開檔失敗之連線呼叫close()永不回呼(其promise永不完成, 所持有之物件亦不釋放), 故不呼叫
function closeQuiet(sequelize, err) {
    if (sequelize.options.dialect === 'sqlite' && err instanceof Sequelize.ConnectionError) {
        return Promise.resolve()
    }
    try {
        return Promise.resolve(sequelize.close()).then(_.noop, _.noop)
    }
    catch (e) {
        //關閉失敗不影響結果
        return Promise.resolve()
    }
}


//FixedMsg, 本套件自身檢查之固定訊息(如表名不能作為檔名): 標記此類別者, 呼叫端原樣取其message, 不經診斷遮罩函數; 訊息不含資料庫內之任何文字
function FixedMsg(message) {
    this.message = message
}


//restoreProto, 資料庫之欄位名為'__proto__'時, sequelize以result[name]=描述 組結果物件而改了其原型(該欄不在自有屬性), 此處由原型取回並補為自有屬性, 結果為不帶原型汙染之新物件
function restoreProto(fields) {
    let out = {}
    _.each(_.keys(fields), function(k) {
        setOwnKey(out, k, fields[k])
    })
    let proto = Object.getPrototypeOf(fields)
    if (proto !== null && proto !== Object.prototype && _.isObject(proto) && isstr(proto.type)) {
        setOwnKey(out, '__proto__', proto)
    }
    return out
}


//tableNameOf, 建表清單之元素: mariadb與mssql之showAllTables回{ tableName, schema }物件(其餘方言回表名字串), 物件取其tableName, 其餘原樣;
//schema只用於該表之外鍵與精度查詢(見schemaOf), 不併入表名: mariadb之清單查詢限定於config.database一個schema, 無同名表可區分; mssql未給opt.schema時之清單不分schema, 有同名表者由processTablesCore拒絕(見規則帳本R15)
function tableNameOf(t) {
    return _.has(t, 'tableName') ? t.tableName : t
}


//DATE_LITERALS, 日期與時間型別下以sequelize.literal寫出之預設值(不分大小寫)
let DATE_LITERALS = ['current_timestamp', 'current_date', 'current_time', 'localtime', 'localtimestamp']

//RE_DATE_TYPE, 日期與時間型別(date、datetime、time、timetz、timestamp等, 以及smalldatetime)
let RE_DATE_TYPE = /^(date|time|smalldatetime)/


//isDateLiteral, 預設值是否為日期與時間之固定關鍵字: 外層至多一層括號, 其餘形狀(轉型、函數、精度)為否
function isDateLiteral(s) {
    let m = /^\((.*)\)$/.exec(s)
    return _.includes(DATE_LITERALS, (m === null ? s : m[1]).toLowerCase())
}


//RE_MSSQL_N, mssql之N'...'字串字面值(單引號以''表示)
let RE_MSSQL_N = /^N'((?:[^']|'')*)'$/

//RE_SQLITE_QUOTED, sqlite之預設值原文中實際值為其內容者: '...'、"..."、`...`(引號加倍表示一個)與[...]; 後三者於sqlite為識別字之寫法, 作為預設值時亦為文字
let RE_SQLITE_QUOTED = /^(?:'((?:[^']|'')*)'|"((?:[^"]|"")*)"|`((?:[^`]|``)*)`|\[([^\]]*)\])$/

//RE_SQLITE_LOCAL, sqlite沒有localtime、localtimestamp這兩個關鍵字, 作為預設值時為文字
let RE_SQLITE_LOCAL = /^(localtime|localtimestamp)$/i


//sqliteText, sqlite之預設值原文為文字者回傳其內容, 不是文字(數字、關鍵字、運算式)者回傳null
function sqliteText(o) {
    let m = RE_SQLITE_QUOTED.exec(o)
    if (m === null) {
        return RE_SQLITE_LOCAL.test(o) ? o : null
    }
    if (m[1] !== undefined) {
        return m[1].replace(/''/g, '\'')
    }
    if (m[2] !== undefined) {
        return m[2].replace(/""/g, '"')
    }
    return m[3] !== undefined ? m[3].replace(/``/g, '`') : m[4]
}


//TEXT_DEFAULTS, 已確知為字串(而非函數呼叫或關鍵字)之預設值所屬欄位描述物件: sqlite之describeTable只給去除單引號後之文字, 無法分辨預設值'x()'(字串)與x()(函數呼叫),
//由fixSqliteDefaults依PRAGMA table_info之原文(見sqliteText)標記; 其餘方言之描述資訊本身不含此分辨, 依形狀判斷(識別字加()為函數呼叫)
let TEXT_DEFAULTS = new WeakSet()


//renderDefault, 預設值之寫法: 回傳寫入模型檔之運算式文字, 回傳null者不寫出該屬性;
//呼叫式(sequelize.fn)與日期關鍵字(sequelize.literal)由本函數依預設值之形狀決定(識別字加()、日期與時間型別之固定關鍵字), 其餘一律為字串字面值(jsStr), 預設值之內容永遠不會成為程式碼; isText為true者(已確知為字串)一律為字串
function renderDefault(defaultVal, typeLower, dialect, isText) {
    if (defaultVal === null || defaultVal === undefined) {
        return null
    }

    //bit, mysql(含mariadb)之bit(1)與mssql之bit以1或0(寫成字串'1'、'0')表示; 其餘方言之bit(1)同其他型別, 為資料庫所給之值
    let bitVal = null
    if ((dialect === 'mysql' || dialect === 'mariadb') && typeLower === 'bit(1)') {
        bitVal = defaultVal === 'b\'1\'' ? '1' : '0'
    }
    else if (dialect === 'mssql' && typeLower === 'bit') {
        bitVal = defaultVal === '((1))' ? '1' : '0'
    }

    if (isstr(defaultVal)) {
        if (!isText && isFnDefault(defaultVal)) {
            return 'sequelize.fn(' + jsStr(defaultVal.replace(/\(\)$/, '')) + ')'
        }
        if (!isText && RE_DATE_TYPE.test(typeLower) && isDateLiteral(defaultVal)) {
            return 'sequelize.literal(' + jsStr(defaultVal) + ')'
        }
        if (bitVal !== null) {
            return jsStr(bitVal)
        }
        //mssql之N'...'僅取其內容(N為mssql之Unicode字串前綴, 非內容), 其餘原樣為字串
        let m = dialect === 'mssql' ? RE_MSSQL_N.exec(defaultVal) : null
        return jsStr(m !== null ? m[1].replace(/''/g, '\'') : defaultVal)
    }

    if (bitVal !== null) {
        return bitVal
    }
    return jsVal(defaultVal)
}


//RE_DEC, 小數型別: decimal(含其起首者)、dec與numeric(其後為空白、括號或結尾)
let RE_DEC = /^(decimal|(dec|numeric)(?=[\s(]|$))/

//RE_NUMERIC, 小數型別中以numeric書寫者
let RE_NUMERIC = /^numeric/

//RE_DEC_BARE, 只有名稱而不含精度之小數型別(postgres與mssql之describeTable所給者)
let RE_DEC_BARE = /^(decimal|numeric)$/i


//numFlags, 數值型別之unsigned與zerofill(mysql、mariadb)
function numFlags(attr) {
    return (/unsigned/.test(attr) ? '.UNSIGNED' : '') + (/zerofill/.test(attr) ? '.ZEROFILL' : '')
}


//isDecimal, 型別是否寫成DataTypes.DECIMAL: 小數型別一律為是, 唯一例外為不含精度之numeric, 只有postgres(不限精度)為是, 其餘(sqlite)維持DataTypes.DOUBLE:
//已發布之下游對未指定精度之DECIMAL欄以小數位為0判斷查詢條件, 會拒絕含小數之文字條件
function isDecimal(attr, dialect) {
    return RE_DEC.test(attr) && (!RE_NUMERIC.test(attr) || dialect === 'postgres' || jsDec(attr) !== '')
}


//renderType, 型別字串轉為模型檔之型別運算式: 為可對應之型別者為DataTypes之固定寫法(長度只取(數字), 小數之精度與小數位只取(數字)與(數字,數字)), 無法對應者為字串字面值(jsPlain)
function renderType(_val, dialect) {
    let _attr = _.toString((_val || '')).toLowerCase()
    let val = jsStr(_val, '"')

    if (_attr === '') {
        val = jsPlain(_val)
    }
    else if (_attr === 'boolean' || _attr === 'bit(1)' || _attr === 'bit') {
        val = 'DataTypes.BOOLEAN'
    }
    else if (_attr.match(/^(smallint|mediumint|tinyint|int)/)) {
        val = 'DataTypes.INTEGER' + jsLen(_attr) + numFlags(_attr)
    }
    else if (_attr.match(/^bigint/)) {
        val = 'DataTypes.BIGINT'
    }
    else if (_attr.match(/^varchar/)) {
        val = 'DataTypes.STRING' + jsLen(_attr)
    }
    else if (_attr.match(/^string|varying|nvarchar/)) {
        if (_attr.match(/^nvarchar\(max\)/)) { //實際上MSSql將TEXT轉為nvarchar(MAX), 此處暴力修復
            val = 'DataTypes.TEXT'
        }
        else {
            val = 'DataTypes.STRING'
        }
    }
    else if (_attr.match(/^char/)) {
        val = 'DataTypes.CHAR' + jsLen(_attr)
    }
    else if (_attr.match(/^real/)) {
        val = 'DataTypes.REAL'
    }
    else if (_attr.match(/text|ntext$/)) {
        val = 'DataTypes.TEXT'
    }
    else if (_attr === 'date') {
        val = 'DataTypes.DATEONLY'
    }
    else if (_attr.match(/^(date|timestamp)/)) {
        val = 'DataTypes.DATE'
    }
    else if (_attr.match(/^(time)/)) {
        val = 'DataTypes.TIME'
    }
    else if (_attr.match(/^(float|float4)/)) {
        val = 'DataTypes.FLOAT'
    }
    else if (isDecimal(_attr, dialect)) {
        val = 'DataTypes.DECIMAL' + jsDec(_attr) + numFlags(_attr)
    }
    else if (_attr.match(/^(float8|double precision|numeric)/)) {
        val = 'DataTypes.DOUBLE'
    }
    else if (_attr.match(/^uuid|uniqueidentifier/)) {
        val = 'DataTypes.UUIDV4'
    }
    else if (_attr.match(/^jsonb/)) {
        val = 'DataTypes.JSONB'
    }
    else if (_attr.match(/^json/)) {
        val = 'DataTypes.JSON'
    }
    else if (_attr.match(/^geometry/)) {
        val = 'DataTypes.GEOMETRY'
    }
    return val
}


//AutoSequelize(database, username, password, options, logErr, isFileName)
//logErr(label, err)為診斷輸出, 由WAutoSequelize提供(經wsemi之getDiag, 本檔不直接呼叫console); 未給者不輸出
//isFileName(name)為檔名判斷函數(wsemi之isFileName, 由WAutoSequelize注入); 寫出模型檔時未給者一律拒絕(不寫任何檔)
function AutoSequelize(database, username, password, options, logErr, isFileName) {
    if (options && options.dialect === 'sqlite' && !options.storage) {
        options = _.assign({}, options, { storage: database })
    }

    this.logErr = isfun(logErr) ? logErr : function() {}

    this.isFileName = isfun(isFileName) ? isFileName : null

    if (database instanceof Sequelize) {
        this.sequelize = database
    }
    else {
        //logging只接受函數, 其餘(未給、true等)一律false, 不落回sequelize預設的console.log
        this.sequelize = new Sequelize(database, username, password, _.assign({}, options, { logging: options && isfun(options.logging) ? options.logging : false }))
    }

    this.queryInterface = this.sequelize.getQueryInterface()
    this.tables = {}
    this.foreignKeys = {}
    this.dialect = dialects[this.sequelize.options.dialect]

    this.options = _.extend({
        global: 'Sequelize',
        local: 'sequelize',
        spaces: false,
        indentation: 1,
        directory: './models',
        additional: {},
        freezeTableName: true,
        typescript: false,
        camelCaseForFileName: false
    }, options || {})
}

AutoSequelize.FixedMsg = FixedMsg

//build(callback): 建表清單、描述表或外鍵查詢任一步失敗時, 記錄(logErr)後以該後端錯誤呼叫callback(err)並即停(不再往下查詢); 全部成功時callback無err; callback只呼叫一次
AutoSequelize.prototype.build = function(cb) {
    let self = this

    let finished = false
    function callback(err) {
        if (finished) return
        finished = true
        if (!err) {
            self.tables = sortByName(self.tables)
            self.foreignKeys = sortByName(self.foreignKeys)
        }
        cb(err)
    }

    //sqliteTableInfo, sqlite之PRAGMA table_info(各欄之名稱、原始預設值、主鍵次序pk); 不經sequelize之紀錄(logging:false)
    function sqliteTableInfo(table) {
        return self.sequelize.query('PRAGMA table_info(' + dialects.sqlite.quoteIdent(table) + ');', {
            type: self.sequelize.QueryTypes.SELECT,
            raw: true,
            logging: false
        })
    }

    //fillSqliteTargets, sqlite之外鍵省略目標欄(REFERENCES parent)者, 查詢結果之to為null, 其意為父表之主鍵: 依父表主鍵之次序補上欄名;
    //父表不存在、無主鍵或主鍵欄數與該外鍵(同id之列)之欄數不同者, sqlite亦視為無效之外鍵, 不補(該欄不寫出references)
    function fillSqliteTargets(rows) {
        let parents = _.uniq(_.map(_.reject(rows, function(r) {
            return isstr(r.to)
        }), 'table'))
        return Promise.all(_.map(parents, sqliteTableInfo)).then(function(infos) {
            let pks = new Map()
            _.each(parents, function(parent, i) {
                pks.set(parent, _.map(_.sortBy(_.filter(infos[i], function(c) {
                    return c.pk > 0
                }), 'pk'), 'name'))
            })
            let sizes = _.countBy(rows, 'id')
            return _.map(rows, function(r) {
                if (isstr(r.to) || pks.get(r.table).length !== sizes[r.id]) return r
                return _.assign({}, r, { to: pks.get(r.table)[r.seq] })
            })
        })
    }

    //fixSqliteDefaults, sqlite之describeTable以replace(/'/g, '')去除預設值內所有單引號(sequelize sqlite/query.js), 預設值之單引號因而遺失;
    //另以PRAGMA table_info取原始之預設值: 為文字者還原其內容(見sqliteText), 其餘(如(datetime('now')))取原文; 其餘方言不受影響
    function fixSqliteDefaults(table, fields) {
        return sqliteTableInfo(table).then(function(rows) {
            let orig = new Map()
            _.each(rows, function(r) {
                orig.set(r.name, r.dflt_value)
            })
            _.each(_.keys(fields), function(f) {
                let fd = getOwn(fields, f)
                let o = orig.get(f)
                if (!isstr(fd.defaultValue) || !isstr(o)) return
                let text = sqliteText(o)
                fd.defaultValue = text !== null ? text : o
                if (text !== null) {
                    TEXT_DEFAULTS.add(fd)
                }
            })
        })
    }

    //defaultSchema, 一個資料庫含多個schema之方言(postgres、mssql)才有值, 見dialects
    let defaultSchema = _.get(self.dialect, 'defaultSchema')

    //schemas, 建表清單所給各表之schema(只有mssql與mariadb之清單有)
    let schemas = new Map()

    //schemaOf, 外鍵與精度查詢所用之schema: postgres、mssql依序為清單所給者、options.schema、defaultSchema, 其餘方言為資料庫名稱
    function schemaOf(table) {
        if (!defaultSchema) {
            return self.sequelize.config.database
        }
        return schemas.get(table) || self.options.schema || defaultSchema
    }

    //fillPrecision, postgres與mssql之describeTable只給型別名稱(NUMERIC、DECIMAL)而不含精度: 有此種欄之表另以一次查詢取得, 併入型別文字(如NUMERIC(10,2)), 與其餘方言之形式相同;
    //postgres之numeric未限精度者(精度為null)維持原文; 查無該欄者不得當成沒有精度, 以固定訊息拒絕(不含名稱)
    function fillPrecision(table, fields) {
        let names = _.filter(_.keys(fields), function(f) {
            return RE_DEC_BARE.test(getOwn(fields, f).type)
        })
        if (!defaultSchema || names.length === 0) return fields
        return self.sequelize.query(self.dialect.getPrecisionQuery(table, schemaOf(table)), {
            type: self.sequelize.QueryTypes.SELECT,
            raw: true
        }).then(function(rows) {
            let found = new Map()
            _.each(rows, function(r) {
                found.set(r.column_name, r)
            })
            _.each(names, function(f) {
                let r = found.get(f)
                if (r === undefined) {
                    throw new FixedMsg('invalid precision list: no precision found for a decimal column, no model file written')
                }
                if (r.numeric_precision !== null) {
                    let fd = getOwn(fields, f)
                    fd.type = fd.type + '(' + r.numeric_precision + ',' + r.numeric_scale + ')'
                }
            })
            return fields
        })
    }

    function mapTable(table, _callback) {
        self.queryInterface.describeTable(table, self.options.schema).then(function(fields) {
            fields = restoreProto(fields)
            if (self.sequelize.options.dialect === 'sqlite') {
                return fixSqliteDefaults(table, fields).then(function() {
                    return fields
                })
            }
            return fillPrecision(table, fields)
        }).then(function(fields) {
            setOwnKey(self.tables, String(table), fields)
            _callback()
        }, _callback)
    }

    //failTables, 建表清單查詢失敗
    function failTables(err) {
        self.logErr('tables catch', err)
        callback(err)
    }

    if (defaultSchema && self.options.schema) {
        let showTablesSql = this.dialect.showTablesQuery(self.options.schema)
        self.sequelize.query(showTablesSql, {
            raw: true,
            type: self.sequelize.QueryTypes.SHOWTABLES
        }).then(function(tableNames) {
            processTables(_.flatten(tableNames))
        }, failTables)
    }
    else {
        this.queryInterface.showAllTables().then(processTables, failTables)
    }

    //processTables, 建表清單查詢成功後之處理: 同步拋錯(如清單形狀不符)亦以建表清單失敗處理, 不成為promise鏈內之未處理拒絕而使流程懸置
    function processTables(__tables) {
        try {
            processTablesCore(__tables)
        }
        catch (err) {
            failTables(err)
        }
    }

    function processTablesCore(__tables) {
        _.each(__tables, function(t) {
            if (_.has(t, 'schema')) {
                schemas.set(t.tableName, t.schema)
            }
        })
        __tables = _.map(__tables, tableNameOf)

        let tables

        if (self.options.tables) tables = _.intersection(__tables, self.options.tables)
        else if (self.options.skipTables) tables = _.difference(__tables, self.options.skipTables)
        else tables = __tables

        //同名而分屬不同schema之表: 結果以表名為鍵, 無法並存, 以固定訊息拒絕(不含表名), 不併為一張而回報成功
        let names = new Set(tables)
        let picked = _.filter(__tables, function(t) {
            return names.has(t)
        })
        if (picked.length > names.size) {
            return callback(new FixedMsg('invalid table list: the same table name is in more than one schema, no model file written'))
        }

        async.each(tables, mapForeignKeys, mapTables)

        function mapTables(err) {
            //外鍵查詢失敗即停: 外鍵不全會使模型缺references, 故不再描述表
            if (err) {
                self.logErr('foreign keys catch', err)
                return callback(err)
            }

            async.each(tables, mapTable, function(err) {
                if (err) self.logErr('tables catch', err)
                callback(err)
            })
        }
    }

    function mapForeignKeys(table, fn) {
        if (!self.dialect) return fn()

        let sql
        try {
            sql = self.dialect.getForeignKeysQuery(table, schemaOf(table))
        }
        catch (err) {
            return fn(err)
        }

        self.sequelize.query(sql, {
            type: self.sequelize.QueryTypes.SELECT,
            raw: true
        }).then(function (res) {
            return self.sequelize.options.dialect === 'sqlite' ? fillSqliteTargets(res) : res
        }).then(function (res) {
            _.each(res, assignColumnDetails)
        }).then(function () {
            fn()
        }, fn)

        function assignColumnDetails(ref) {
            // map sqlite's PRAGMA results
            ref = _.mapKeys(ref, function (value, key) {
                switch (key) {
                case 'from':
                    return 'source_column'
                case 'to':
                    return 'target_column'
                case 'table':
                    return 'target_table'
                default:
                    return key
                }
            })

            ref = _.assign({
                source_table: table,
                source_schema: self.sequelize.options.database,
                target_schema: self.sequelize.options.database
            }, ref)

            //沒有值者為null; 欄名可為空白字元, 不以內容判斷
            if (isstr(ref.source_column) && isstr(ref.target_column)) {
                ref.isForeignKey = true
                ref.foreignSources = _.pick(ref, ['source_table', 'source_schema', 'target_schema', 'target_table', 'source_column', 'target_column'])
            }

            if (isfun(self.dialect.isUnique) && self.dialect.isUnique(ref)) {
                ref.isUnique = true
            }

            if (isfun(self.dialect.isPrimaryKey) && self.dialect.isPrimaryKey(ref)) {
                ref.isPrimaryKey = true
            }

            if (isfun(self.dialect.isSerialKey) && self.dialect.isSerialKey(ref)) {
                ref.isSerialKey = true
            }

            let fks = getOwn(self.foreignKeys, table)
            if (fks === undefined) {
                fks = {}
                setOwnKey(self.foreignKeys, String(table), fks)
            }
            setOwnKey(fks, String(ref.source_column), _.assign({}, getOwn(fks, ref.source_column), ref))
        }
    }
}

AutoSequelize.prototype.run = function(callback) {
    let self = this
    let text = {}
    //let tables = []
    let typescriptFiles = [self.options.typescript ? tsHelper.def.getDefinitionFileStart() : '', '']

    this.build(generateText)

    function generateText(err) {
        let quoteWrapper = '"'

        //建表清單、描述表或外鍵查詢失敗(已於build記錄): 關閉連線後以該錯誤結束, 不產生也不寫出模型檔
        if (err) {
            return closeQuiet(self.sequelize, err).then(function() {
                callback(err)
            })
        }

        let spaces = ''

        //genTable, 一張表之模型檔文字: 資料庫內之名稱、型別、預設值、註解、列舉值一律經js-str之函數成為字串字面值
        function genTable(table) {
            let fieldsOfTable = getOwn(self.tables, table)
            let fields = _.keys(fieldsOfTable)
            let out = ''

            let tableName = self.options.camelCase ? _.camelCase(table) : table
            let tsTableDef = self.options.typescript ? 'export interface ' + tableName + 'Attribute {' : ''

            if (!self.options.typescript) {
                out = '/* jshint indent: ' + self.options.indentation + ' */\n\n'
                out += 'module.exports = function(sequelize, DataTypes) {\n'
                out += spaces + 'return sequelize.define(' + jsStr(tableName) + ', {\n'
            }
            else {
                out = tsHelper.model.getModelFileStart(self.options.indentation, spaces, tableName)
            }

            _.each(fields, function(field, i) {
                let additional = self.options.additional
                if (additional && additional.timestamps !== undefined && additional.timestamps) {
                    if (((additional.createdAt && field === 'createdAt') || additional.createdAt === field) ||
              ((additional.updatedAt && field === 'updatedAt') || additional.updatedAt === field) ||
              ((additional.deletedAt && field === 'deletedAt') || additional.deletedAt === field)) {
                        return true
                    }
                }

                let fd = getOwn(fieldsOfTable, field)

                // Find foreign key
                let fksOfTable = getOwn(self.foreignKeys, table)
                let foreignKey = fksOfTable && getOwn(fksOfTable, field) ? getOwn(fksOfTable, field) : null

                if (_.isObject(foreignKey)) {
                    fd.foreignKey = foreignKey
                }

                // column's attributes
                let fieldAttr = _.keys(fd)
                let fieldName = self.options.camelCase ? _.camelCase(field) : field
                //buf, 本欄之文字: 去除最後之逗號只處理本欄, 不對已產生之全部文字重做(欄數多時耗時以平方成長)
                let buf = spaces + spaces + jsKey(fieldName) + ': {\n'

                // Serial key for postgres...
                let defaultVal = fd.defaultValue

                // ENUMs: postgres(USER-DEFINED加special)與mysql(型別字串ENUM('a','b'))之列舉值皆重新組成字串字面值, enumLit為null者非列舉型別
                let enumLit = null
                if (fd.type === 'USER-DEFINED' && !!fd.special && _.isArray(fd.special)) {
                    enumLit = jsEnum(fd.special, quoteWrapper)
                    fd.type = enumLit
                }
                else if (isstr(fd.type) && fd.type.indexOf('ENUM') === 0) {
                    if (fd.type === 'ENUM') {
                        enumLit = 'ENUM'
                    }
                    else {
                        let vals = parseEnum(fd.type)
                        if (vals !== null) {
                            enumLit = jsEnum(vals, '\'')
                        }
                    }
                }

                // typescript
                let tsAllowNull = ''
                let tsVal = ''

                let isUnique = fd.foreignKey && fd.foreignKey.isUnique

                //isPrimaryKey, 以欄位描述之primaryKey為準(兼為外鍵者亦同); 外鍵查詢逐欄列出主鍵約束之方言(listsPrimaryKey), 該欄有查詢結果而無主鍵之列者不是主鍵
                let isPrimaryKey = fd.primaryKey === true && (!fd.foreignKey || !self.dialect.listsPrimaryKey || !!fd.foreignKey.isPrimaryKey)

                _.each(fieldAttr, function(attr, x) {
                    let isSerialKey = fd.foreignKey && isfun(self.dialect.isSerialKey) && self.dialect.isSerialKey(fd.foreignKey)

                    // We don't need the special attribute from postgresql describe table..
                    //sqlite之描述另含references物件, 外鍵由下方之foreignKey寫出
                    if (attr === 'special' || attr === 'references') {
                        return true
                    }

                    if (attr === 'foreignKey') {
                        if (isSerialKey) {
                            buf += spaces + spaces + spaces + 'autoIncrement: true'
                        }
                        else if (foreignKey.isForeignKey) {
                            let link = fd[attr].foreignSources
                            buf += spaces + spaces + spaces + 'references: {\n'
                            if (self.dialect.defaultSchema && link.target_schema !== link.source_schema) {
                                //目標表在另一schema(postgres、mssql): 只寫表名會指到本schema之同名表, 故連同schema寫出(sequelize之表名物件)
                                buf += spaces + spaces + spaces + spaces + 'model: {\n'
                                buf += spaces + spaces + spaces + spaces + spaces + 'tableName: ' + jsStr(link.target_table) + ',\n'
                                buf += spaces + spaces + spaces + spaces + spaces + 'schema: ' + jsStr(link.target_schema) + '\n'
                                buf += spaces + spaces + spaces + spaces + '},\n'
                            }
                            else {
                                buf += spaces + spaces + spaces + spaces + 'model: ' + jsStr(link.target_table) + ',\n'
                            }
                            buf += spaces + spaces + spaces + spaces + 'key: ' + jsStr(link.target_column) + '\n'
                            buf += spaces + spaces + spaces + '}'
                        }
                        else return true
                    }
                    else if (attr === 'primaryKey') {
                        if (isPrimaryKey) {
                            buf += spaces + spaces + spaces + 'primaryKey: true'
                        }
                        else return true
                    }
                    else if (attr === 'allowNull') {
                        buf += spaces + spaces + spaces + attr + ': ' + jsVal(fd[attr])
                        if (self.options.typescript) tsAllowNull = fd[attr]
                    }
                    else if (attr === 'defaultValue') {
                        if (self.sequelize.options.dialect === 'mssql' && isstr(defaultVal) && defaultVal.toLowerCase() === '(newid())') {
                            defaultVal = null // disable adding "default value" attribute for UUID fields if generating for MS SQL
                        }

                        if (isSerialKey) return true

                        let val_text = renderDefault(defaultVal, _.toString(fd.type).toLowerCase(), self.sequelize.options.dialect, TEXT_DEFAULTS.has(fd))

                        if (val_text === null) {
                            return true
                        }
                        else {
                            buf += spaces + spaces + spaces + attr + ': ' + val_text
                        }
                    }
                    else if (attr === 'type' && enumLit !== null) {
                        buf += spaces + spaces + spaces + attr + ': DataTypes.' + enumLit
                    }
                    else {
                        //型別字串依型別對應表轉為DataTypes, 其餘屬性(comment、autoIncrement、unique等)之值不是型別, 不經型別對應表
                        let val = attr === 'type' ? renderType(fd[attr], self.sequelize.options.dialect) : jsPlain(fd[attr])
                        buf += spaces + spaces + spaces + jsProp(attr) + ': ' + val
                        if (self.options.typescript) tsVal = val
                    }

                    buf += ','
                    buf += '\n'
                })

                if (isUnique) {
                    buf += spaces + spaces + spaces + 'unique: true,\n'
                }

                if (self.options.camelCase) {
                    buf += spaces + spaces + spaces + 'field: ' + jsStr(field) + ',\n'
                }

                // removes the last `,` within the attribute options
                out += buf.trimEnd().replace(/,+$/, '') + '\n'

                out += spaces + spaces + '}'
                if ((i + 1) < fields.length) {
                    out += ','
                }
                out += '\n'

                // typescript, get definition for this field
                if (self.options.typescript) tsTableDef += tsHelper.def.getMemberDefinition(spaces, fieldName, tsVal, tsAllowNull)
            })

            out += spaces + '}'

            //conditionally add additional options to tag on to orm objects
            let hasadditional = _.isObject(self.options.additional) && _.keys(self.options.additional).length > 0

            out += ', {\n'

            out += spaces + spaces + 'tableName: ' + jsStr(table) + ',\n'

            if (hasadditional) {
                _.each(self.options.additional, addAdditionalOption)
            }

            out = strdelright(out.trim(), 1)
            out += '\n' + spaces + '}'

            // typescript end table in definitions file
            if (self.options.typescript) typescriptFiles[0] += tsHelper.def.getTableDefinition(tsTableDef, tableName)

            function addAdditionalOption(value, key) {
                if (key === 'name') {
                    // name: true - preserve table name always
                    out += spaces + spaces + 'name: {\n'
                    out += spaces + spaces + spaces + 'singular: ' + jsStr(table) + ',\n'
                    out += spaces + spaces + spaces + 'plural: ' + jsStr(table) + '\n'
                    out += spaces + spaces + '},\n'
                }
                else {
                    value = _.isBoolean(value) ? String(value) : jsStr(value)
                    out += spaces + spaces + jsProp(key) + ': ' + value + ',\n'
                }
            }

            //resume normal output
            out += ');\n};\n'
            return out
        }

        //產生各表之模型檔文字, 任一步拋錯(如外來文字無法轉為字串)皆以callback(err)結束, 不寫出模型檔
        try {
            spaces = rep(self.options.spaces === true ? ' ' : '\t', self.options.indentation)

            _.each(_.keys(self.tables), function(table) {
                setOwnKey(text, table, genTable(table))
            })

            // typescript generate tables
            if (self.options.typescript) typescriptFiles[1] = tsHelper.model.generateTableModels(_.keys(text), self.options.spaces, self.options.indentation, self.options.camelCase, self.options.camelCaseForFileName)
        }
        catch (e) {
            return closeQuiet(self.sequelize).then(function() {
                callback(e)
            })
        }

        //寫檔與回傳皆於連線關閉之後: 模型文字已在記憶體, 寫檔不用連線, 先後不影響寫出之內容; 先關閉則callback(含寫檔各分支)之時資料庫檔一律已不被持有
        return closeQuiet(self.sequelize).then(function() {
            if (self.options.directory) {
                return self.write(text, typescriptFiles, callback)
            }
            //回呼之第一引數以false表示無錯誤(既有介面)
            // eslint-disable-next-line n/no-callback-literal
            return callback(false, text)
        })
    }
}

//write(attributes, typescriptFiles, callback): 寫出模型檔; 先檢查全部檔名(表名須可作為檔名), 有不可用者整批拒絕(callback一個FixedMsg, 不建資料夾、不寫任何檔);
//某檔寫出失敗不影響其餘各檔, 全部結束後才callback(其後不再有寫檔), 交出者為tables次序中之第一個錯誤
AutoSequelize.prototype.write = function(attributes, typescriptFiles, callback) {
    let tables = _.keys(attributes)
    let self = this

    //fileNameOf, 該表之檔名(不含副檔名)
    function fileNameOf(table) {
        return self.options.camelCaseForFileName ? _.camelCase(table) : table
    }

    //檔名檢查, 先於建立輸出資料夾; 訊息為固定字串, 不含表名, 只以序號(於tables鍵序中之位置, 自0起)與筆數定位
    let bad = 0
    let first = -1
    _.each(tables, function(table, i) {
        if (self.isFileName === null || !self.isFileName(fileNameOf(table))) {
            bad++
            if (first < 0) first = i
        }
    })
    if (bad > 0) {
        return callback(new FixedMsg('invalid table name: not usable as a file name (' + bad + ' of ' + tables.length + ' tables, first at index ' + first + '), no model file written'))
    }

    //建立輸出資料夾, 失敗(如directory為既有檔案、無權限)以該fs錯誤呼叫callback: 本函數在promise之then回呼鏈內執行, 同步拋出會成為unhandledRejection, 使回傳之promise永不結束
    try {
        //mkdirp.sync(path.resolve(self.options.directory))
        fs.mkdirSync(path.resolve(self.options.directory), { recursive: true })
    }
    catch (err) {
        return callback(err)
    }

    let errs = []
    async.eachOfLimit(tables, WRITE_LIMIT, createFile, function() {
        callback(_.find(errs, Boolean) || null)
    })

    if (self.options.typescript) {
        if (typescriptFiles !== null && typescriptFiles.length > 1) {
            fs.writeFileSync(path.join(self.options.directory, 'db.d.ts'), typescriptFiles[0], 'utf8')
            fs.writeFileSync(path.join(self.options.directory, 'db.tables.ts'), typescriptFiles[1], 'utf8')
        }
    }

    function createFile(table, i, _callback) {
        let fileName = fileNameOf(table)
        fs.writeFile(path.resolve(path.join(self.options.directory, fileName + (self.options.typescript ? '.ts' : '.js'))), getOwn(attributes, table), function(err) {
            errs[i] = err
            _callback()
        })
    }
}

module.exports = AutoSequelize
