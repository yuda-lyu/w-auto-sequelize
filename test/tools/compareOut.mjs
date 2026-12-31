import fs from 'fs'
import path from 'path'
import crypto from 'crypto'
import Sequelize from 'sequelize'
import isFileName from 'wsemi/src/isFileName.mjs'
import { createRequire } from 'module'
import { pathToFileURL } from 'url'
import { exec } from './modelVm.mjs'


//rulebook R12 之新舊輸出對拍工具: 對同一組語料(既有測試夾具 + 每個型別分支 + 各方言之描述表注入 + 選項變體)分別以兩份原始碼(舊: 修前副本, 新: 現行src)產出,
//雜湊整個輸出樹(檔名清單與每檔內容), 逐檔比對; 用法: node test/tools/compareOut.mjs --old <修前根> --new <現行根> --out <輸出夾>
//輸出樹含: 各sqlite案之模型檔、回傳之tables與foreignKeys(保留鍵序)、sqlite之SQL紀錄; 各選項變體之模型檔(含typescript); 各方言注入案之文字、tables、foreignKeys與送出之SQL; 各方言對一般表名之SQL
//不含: 資料庫檔本身(放於work夾, 不入雜湊)
//鑑別力(skill role-coder-for-validate Step 3 第6點): test/unit-compare.test.mjs以「多一個檔、少一個檔、改一個數字」三種變異驗此工具, 並驗同一份原始碼跑兩次之輸出樹逐位相同(無非決定性)


//ORDINARY_TYPES, 各方言describeTable會回傳之型別字串(涵蓋renderType之每個分支)
const TYPES = {
    mysql: ['INT(11)', 'INT(11) UNSIGNED', 'INT(5) UNSIGNED ZEROFILL', 'SMALLINT(6)', 'MEDIUMINT(9)', 'TINYINT(1)', 'BIGINT(20)', 'VARCHAR(255)', 'CHAR(10)', 'TEXT', 'MEDIUMTEXT', 'LONGTEXT', 'DATE', 'DATETIME', 'TIMESTAMP', 'TIME', 'FLOAT', 'DOUBLE', 'DECIMAL(10,2)', 'BIT(1)', 'JSON', 'ENUM(\'A\',\'B\',\'C\')', 'BLOB', 'GEOMETRY', 'YEAR(4)', 'BOOLEAN'],
    mariadb: ['INT(11)', 'INT(11) UNSIGNED', 'VARCHAR(255)', 'TEXT', 'DATETIME', 'TIMESTAMP', 'DECIMAL(10,2)', 'BIT(1)', 'ENUM(\'X\',\'Y\')', 'JSON', 'BIGINT(20)', 'TINYINT(1)'],
    postgres: ['INTEGER', 'SMALLINT', 'BIGINT', 'CHARACTER VARYING(255)', 'CHARACTER VARYING', 'CHARACTER(10)', 'TEXT', 'DATE', 'TIMESTAMP WITH TIME ZONE', 'TIMESTAMP WITHOUT TIME ZONE', 'TIME WITHOUT TIME ZONE', 'DOUBLE PRECISION', 'NUMERIC', 'REAL', 'BOOLEAN', 'UUID', 'JSON', 'JSONB', 'BYTEA', 'GEOMETRY', 'USER-DEFINED', 'ARRAY'],
    mssql: ['INT', 'SMALLINT', 'BIGINT', 'NVARCHAR(50)', 'NVARCHAR(MAX)', 'VARCHAR(255)', 'CHAR(10)', 'NCHAR(10)', 'TEXT', 'NTEXT', 'DATE', 'DATETIME', 'DATETIME2', 'TIME', 'FLOAT', 'REAL', 'DECIMAL(18,2)', 'NUMERIC(18,0)', 'BIT', 'UNIQUEIDENTIFIER', 'VARBINARY(MAX)', 'MONEY'],
}

//DEFAULTS, 各方言之預設值變體(一般文字、數字、函數、日期關鍵字、bit寫法、空字串、null; 不含單引號之文字, 含單引號者另列QUOTE_DEFAULTS為有意差異);
//mssql之describeTable只給字串或null(非字串者於修前即拋錯, 非實際輸入)
const DEF_COMMON = ['abc', 'a b', 'Hello World', '', '0', 'x_y-z', 'CURRENT_TIMESTAMP', 'current_timestamp', 'CURRENT_DATE', 'now()', 'uuid()', 'public.now()']
const DEFAULTS = {
    mysql: [undefined, null, 0, 1, -3, 1.5, true, false, ...DEF_COMMON, 'b\'1\'', 'b\'0\''],
    mariadb: [undefined, null, 0, 1, -3, 1.5, true, false, ...DEF_COMMON, 'b\'1\'', 'b\'0\''],
    postgres: [undefined, null, 0, 1, -3, 1.5, true, false, ...DEF_COMMON],
    mssql: [undefined, null, ...DEF_COMMON, '(newid())', '((1))', '((0))', '(getdate())'],
}

//QUOTE_DEFAULTS與QUOTE_COMMENTS, 含單引號、雙引號、反斜線、換行之預設值與含型別字樣之註解(有意差異之案, 見intentionalDiffs)
const QUOTE_DEFAULTS = ['it\'s', 'b\'1\'', 'N\'abc\'', 'say "hi"', 'a\\b', 'line1\nline2', 'x()y', 'a b()']
const QUOTE_COMMENTS = ['json settings', 'context', 'integer id', 'varchar(10)', 'plain', '']


//描述表之共同形狀
function col(type, extra = {}) {
    return { type, allowNull: true, defaultValue: null, primaryKey: false, ...extra }
}


//dialectTable, 單一方言之注入描述: 型別 × 預設值之欄位矩陣, 加屬性變體(PK、autoIncrement、unique、comment、special列舉)
function dialectTables(dialect, kind = 'matrix') {
    let desc = {}
    let cols = []
    if (kind === 'quotes') {
        //有意差異之案: 含引號等之預設值與含型別字樣之註解
        cols.push(['id', col(dialect === 'postgres' ? 'INTEGER' : (dialect === 'mssql' ? 'INT' : 'INT(11)'), { allowNull: false, primaryKey: true })])
        QUOTE_DEFAULTS.forEach((d, i) => cols.push(['d' + i, col('VARCHAR(50)', { defaultValue: d })]))
        QUOTE_COMMENTS.forEach((c, i) => cols.push(['m' + i, col('VARCHAR(50)', { comment: c })]))
        desc.users = Object.fromEntries(cols)
        desc.orders = Object.fromEntries([['id', cols[0][1]]])
        desc.items = Object.fromEntries([['id', cols[0][1]]])
        return desc
    }
    cols.push(['id', col(dialect === 'postgres' ? 'INTEGER' : (dialect === 'mssql' ? 'INT' : 'INT(11)'), { allowNull: false, primaryKey: true, autoIncrement: dialect !== 'postgres' })])
    let n = 0
    for (let t of TYPES[dialect]) {
        for (let d of DEFAULTS[dialect]) {
            let extra = { allowNull: n % 2 === 0 }
            if (d !== undefined) {
                extra.defaultValue = d
            }
            if (t === 'USER-DEFINED') {
                extra.special = ['draft', 'published', 'archived']
            }
            if (n % 7 === 0) {
                extra.comment = 'plain comment ' + n
            }
            if (n % 11 === 0) {
                extra.unique = true
            }
            cols.push(['c' + n, col(t, extra)])
            n++
        }
    }
    cols.push(['name', col(dialect === 'postgres' ? 'CHARACTER VARYING(50)' : 'VARCHAR(50)', { comment: '使用者名稱' })])
    cols.push(['userId', col(dialect === 'postgres' ? 'INTEGER' : 'INT(11)')])
    desc.users = Object.fromEntries(cols)
    desc.orders = Object.fromEntries([['id', cols[0][1]], ['userId', col('INT(11)', { allowNull: false })], ['total', col('DECIMAL(10,2)', { defaultValue: 0 })], ['note', col('TEXT', { comment: '備註' })]])
    desc.items = Object.fromEntries([['id', cols[0][1]], ['orderId', col('INT(11)')], ['sku', col('VARCHAR(20)', { defaultValue: 'none' })]])
    return desc
}


//rawRows, 型別全名與預設值原文之查詢(postgres、mssql, 見dialects之getColumnsQuery)之回傳: 由欄位描述desc組成, 預設值為函數、數字、關鍵字與已含括號者原樣, 其餘為字串字面值
function rawRows(dialect, desc, sql) {
    let t = Object.keys(desc).find((k) => sql.includes(`'${k}'`))
    return Object.entries(desc[t]).filter(([, c]) => typeof c.defaultValue === 'string' || /^(ARRAY|USER-DEFINED)$/.test(c.type)).map(([k, c]) => {
        let s = typeof c.defaultValue === 'string' ? c.defaultValue : null
        if (s !== null && !/^(\(.*\)|-?\d+|[\w.]+\(\)|current_\w+)$/i.test(s)) {
            s = `'${s.replace(/'/g, '\'\'')}'${dialect === 'postgres' ? '::character varying' : ''}`
        }
        if (s !== null && dialect === 'mssql' && s[0] !== '(') {
            s = `(${s})`
        }
        return { column_name: k, column_type: { 'ARRAY': 'integer[]', 'USER-DEFINED': 'addr' }[c.type] || c.type.toLowerCase(), column_default: s }
    })
}


//dialectFks, 單一方言之外鍵查詢回傳(依方言之欄位形狀; 以sql內之表名分派)
function dialectFks(dialect, sql) {
    let which = ['users', 'orders', 'items'].find((t) => sql.indexOf('\'' + t + '\'') >= 0) || null
    let rows = []
    if (which === 'orders') {
        rows = [{ source_column: 'userId', target_table: 'users', target_column: 'id' }, { source_column: 'id', target_table: null, target_column: null }]
    }
    else if (which === 'items') {
        rows = [{ source_column: 'orderId', target_table: 'orders', target_column: 'id' }]
    }
    else if (which === 'users') {
        rows = [{ source_column: 'id', target_table: null, target_column: null }]
    }
    return rows.map((r, i) => {
        let isPk = r.target_table === null
        if (dialect === 'mysql' || dialect === 'mariadb') {
            return { constraint_name: isPk ? 'PRIMARY' : 'fk_' + which, source_schema: 'db1', source_table: 'db1', ...r, target_schema: 'db1', extra: isPk ? 'auto_increment' : '', column_key: isPk ? 'PRI' : (i === 0 ? 'MUL' : 'UNI') }
        }
        if (dialect === 'postgres') {
            return { constraint_name: isPk ? which + '_pkey' : 'fk_' + which, source_schema: 'public', source_table: which, ...r, target_schema: 'public', contype: isPk ? 'p' : 'f', extra: isPk ? 'nextval(\'' + which + '_id_seq\'::regclass)' : null }
        }
        return { source_table: which, constraint_name: isPk ? 'PK_' + which : 'FK_' + which, ...r, constraint_type: isPk ? 'PRIMARY KEY' : 'FOREIGN KEY', is_identity: isPk }
    })
}


//SQLITE_CASES, sqlite實檔之案(皆為一般名稱; 預設值之引號差異另列defaultsQuotes, 見intentionalDiffs)
function sqliteCases() {
    let typeCols = ['c_int INTEGER', 'c_smallint SMALLINT', 'c_mediumint MEDIUMINT', 'c_tinyint TINYINT', 'c_int11u "INT(11) UNSIGNED"', 'c_intzf "INT(5) UNSIGNED ZEROFILL"', 'c_bigint BIGINT', 'c_varchar VARCHAR(255)', 'c_varchar0 VARCHAR', 'c_string STRING', 'c_varying "CHARACTER VARYING"', 'c_nvarchar NVARCHAR(50)', 'c_nvarmax "NVARCHAR(MAX)"', 'c_char CHAR(10)', 'c_real REAL', 'c_text TEXT', 'c_ntext NTEXT', 'c_date DATE', 'c_datetime DATETIME', 'c_timestamp TIMESTAMP', 'c_time TIME', 'c_float FLOAT', 'c_float4 FLOAT4', 'c_decimal DECIMAL(10,2)', 'c_float8 FLOAT8', 'c_double "DOUBLE PRECISION"', 'c_numeric NUMERIC', 'c_uuid UUID', 'c_uniq UNIQUEIDENTIFIER', 'c_jsonb JSONB', 'c_json JSON', 'c_geometry GEOMETRY', 'c_bool BOOLEAN', 'c_bit BIT', 'c_bit1 "BIT(1)"', 'c_blob BLOB', 'c_xyz XYZ', 'c_dt2 DATETIME2', 'c_money MONEY']
    return [
        { name: 'fixture', sqls: ['CREATE TABLE depts (id VARCHAR(50) PRIMARY KEY NOT NULL, title NVARCHAR(50))', 'CREATE TABLE users (id VARCHAR(50) PRIMARY KEY NOT NULL, name NVARCHAR(50), score FLOAT DEFAULT 1.5, note TEXT, deptId VARCHAR(50) REFERENCES depts(id))'] },
        { name: 'types', sqls: [`CREATE TABLE ty (id INTEGER PRIMARY KEY, ${typeCols.join(', ')})`] },
        { name: 'typesNotNull', sqls: [`CREATE TABLE tn (${typeCols.map((c) => c + ' NOT NULL').join(', ')})`] },
        { name: 'defaults', sqls: ['CREATE TABLE df (id INTEGER PRIMARY KEY, a INTEGER DEFAULT 0, b INTEGER DEFAULT 5, c INTEGER DEFAULT -3, d FLOAT DEFAULT 1.5, e TEXT DEFAULT \'abc\', f TEXT DEFAULT \'a b\', g TEXT DEFAULT \'\', h DATETIME DEFAULT CURRENT_TIMESTAMP, i DATE DEFAULT CURRENT_DATE, j TIME DEFAULT CURRENT_TIME, k TEXT DEFAULT (abc()), l INTEGER DEFAULT NULL, m TEXT DEFAULT \'x_y-z\', n VARCHAR(20) DEFAULT \'Hello World\', o TIMESTAMP DEFAULT CURRENT_TIMESTAMP, p BOOLEAN DEFAULT 0, q BOOLEAN DEFAULT 1, r TEXT DEFAULT \'0\', s REAL DEFAULT 1e3)'] },
        { name: 'keys', sqls: ['CREATE TABLE a (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE)', 'CREATE TABLE b (aId INTEGER NOT NULL REFERENCES a(id), cId INTEGER, note TEXT, PRIMARY KEY (aId, cId))', 'CREATE TABLE c (id INTEGER PRIMARY KEY, parentId INTEGER REFERENCES c(id), aId INTEGER REFERENCES a(id), bAId INTEGER, bCId INTEGER, FOREIGN KEY (bAId, bCId) REFERENCES b(aId, cId))', 'CREATE TABLE d (k TEXT PRIMARY KEY, v TEXT) WITHOUT ROWID', 'CREATE UNIQUE INDEX uq_c_a ON c(aId, parentId)', 'CREATE INDEX ix_a_name ON a(name)'] },
        { name: 'names', sqls: ['CREATE TABLE users (id INTEGER PRIMARY KEY, userName TEXT)', 'CREATE TABLE user_orders (id INTEGER PRIMARY KEY, user_id INTEGER REFERENCES users(id), orderItems TEXT)', 'CREATE TABLE Table1 (Id INTEGER PRIMARY KEY, Col_2 TEXT)', 'CREATE TABLE t_2 (a1 INTEGER PRIMARY KEY)', 'CREATE TABLE "使用者表" ("編號" INTEGER PRIMARY KEY, "名稱" TEXT DEFAULT \'無\')'] },
        { name: 'empty', sqls: [] },
        //以下為已知之有意差異(見intentionalDiffs), 單獨成案以便逐項說明
        { name: 'diffDefaultsQuotes', sqls: ['CREATE TABLE dq (id INTEGER PRIMARY KEY, a TEXT DEFAULT \'it\'\'s\', b TEXT DEFAULT (datetime(\'now\')), c TEXT DEFAULT \'x()\', d DATETIME DEFAULT \'CURRENT_TIMESTAMP\', e TEXT DEFAULT "dq")'] },
        { name: 'diffDefaultsBackslash', sqls: ['CREATE TABLE bs (id INTEGER PRIMARY KEY, p TEXT DEFAULT \'C:\\temp\')'] },
        { name: 'diffEmptyType', sqls: ['CREATE TABLE et (id INTEGER PRIMARY KEY, nt)'] },
    ]
}


//OPTION_VARIANTS, AutoSequelize直接呼叫之選項變體(各以files寫出至該變體之資料夾)
const OPTION_VARIANTS = [
    ['default', {}],
    ['camelCase', { camelCase: true }],
    ['spaces2', { spaces: true, indentation: 2 }],
    ['tabs2', { indentation: 2 }],
    ['addNoTimestamps', { additional: { timestamps: false } }],
    ['addFreeze', { additional: { timestamps: false, freezeTableName: true } }],
    ['addName', { additional: { name: true } }],
    ['addCreatedAt', { additional: { timestamps: true, createdAt: 'created_at', updatedAt: false } }],
    ['camelCaseForFileName', { camelCaseForFileName: true }],
    ['typescript', { typescript: true }],
    ['typescriptCamel', { typescript: true, camelCase: true }],
]


//guarded, 執行一個以callback結束之動作, 同時監看未捕捉例外與未處理之拒絕(修前版於typescript分支等處會於非同步回呼內拋錯而使行程崩潰)與逾時:
//三者之一先發生即結束, 結果為callback之值, 或{ crashed: true, err: 訊息 }
function guarded(startFn, ms = 20000) {
    return new Promise((resolve) => {
        let done = false
        let t = null
        let onErr = (e) => finish({ crashed: true, err: String(e && e.message) })
        function finish(v) {
            if (done) {
                return
            }
            done = true
            clearTimeout(t)
            process.off('uncaughtException', onErr)
            process.off('unhandledRejection', onErr)
            resolve(v)
        }
        process.on('uncaughtException', onErr)
        process.on('unhandledRejection', onErr)
        t = setTimeout(() => finish({ crashed: true, err: 'timeout' }), ms)
        try {
            startFn(finish)
        }
        catch (e) {
            onErr(e)
        }
    })
}


//ser, 保留鍵序之JSON(2空白縮排); undefined以字串標記, 避免被省略而漏比
function ser(v) {
    return JSON.stringify(v, (k, x) => (x === undefined ? '__undefined__' : (typeof x === 'number' && !isFinite(x) ? String(x) : x)), 1)
}


//write, 寫入輸出樹之一個檔(UTF-8, 不轉換換行)
function put(root, rel, content) {
    let f = path.join(root, 'art', rel)
    fs.mkdirSync(path.dirname(f), { recursive: true })
    fs.writeFileSync(f, content, 'utf8')
}


//copyDir, 把資料夾內之檔(含子夾)複製進輸出樹
function copyDir(src, root, relBase) {
    if (!fs.existsSync(src)) {
        put(root, path.posix.join(relBase, '__missing__'), '')
        return
    }
    for (let ent of fs.readdirSync(src, { withFileTypes: true })) {
        let rel = path.posix.join(relBase, ent.name)
        if (ent.isDirectory()) {
            copyDir(path.join(src, ent.name), root, rel)
        }
        else {
            put(root, rel, fs.readFileSync(path.join(src, ent.name)))
        }
    }
}


//runCorpus, 以srcRoot下之src跑全部語料, 輸出樹寫於root/art(資料庫檔於root/work)
async function runCorpus(srcRoot, root) {
    fs.rmSync(root, { recursive: true, force: true })
    fs.mkdirSync(path.join(root, 'work'), { recursive: true })
    let req = createRequire(pathToFileURL(path.join(srcRoot, 'package.json')))
    let Auto = req('./src/auto-sequelize.js')
    let dialects = req('./src/dialects.js')
    let was = (await import(pathToFileURL(path.join(srcRoot, 'src/WAutoSequelize.mjs')).href)).default
    let nowFile = (n) => isFileName(n)

    //A) sqlite實檔 × WAutoSequelize(寫檔、回傳值、SQL紀錄)
    for (let c of sqliteCases()) {
        let wd = path.join(root, 'work', c.name)
        fs.mkdirSync(wd, { recursive: true })
        let db = path.join(wd, 'a.sqlite')
        if (c.sqls.length > 0) {
            await exec(db, c.sqls)
        }
        let logs = []
        let md = path.join(wd, 'models')
        let out
        try {
            let r = await was({
                database: db,
                username: 'u',
                password: 'p',
                dialect: 'sqlite',
                port: 1,
                storage: db,
                directory: md,
                logging: true,
                funLog: (label, safe, detail) => {
                    logs.push(label + ' ' + (typeof detail === 'string' ? detail : ser(safe)))
                },
            })
            out = { state: 'resolved', tables: r.tables, foreignKeys: r.foreignKeys, dirExists: fs.existsSync(md) }
        }
        catch (e) {
            out = { state: 'rejected', err: typeof e === 'string' ? e : String(e && e.message) }
        }
        put(root, `sqlite/${c.name}/result.json`, ser(out))
        //SQL紀錄之順序取決於非同步完成, 以排序後比對(各句內容逐字); 計次另記
        put(root, `sqlite/${c.name}/sql.txt`, [...logs].sort().join('\n---\n') + '\ncount=' + logs.length + '\n')
        copyDir(md, root, `sqlite/${c.name}/models`)
    }

    //B) sqlite實檔 × AutoSequelize直接呼叫之選項變體
    for (let cn of ['fixture', 'types', 'keys', 'names']) {
        let c = sqliteCases().find((x) => x.name === cn)
        for (let [vn, vopt] of OPTION_VARIANTS) {
            let wd = path.join(root, 'work', 'v_' + cn + '_' + vn)
            fs.mkdirSync(wd, { recursive: true })
            let db = path.join(wd, 'a.sqlite')
            await exec(db, c.sqls)
            let md = path.join(wd, 'models')
            let auto = null
            let res = await guarded((done) => {
                auto = new Auto(db, 'u', 'p', { dialect: 'sqlite', storage: db, directory: md, logging: false, ...vopt }, () => {}, nowFile)
                auto.run((err) => done({ err: err ? String(err && err.message) : null, tables: auto.tables, foreignKeys: auto.foreignKeys }))
            })
            put(root, `variants/${cn}/${vn}/result.json`, ser(res))
            copyDir(md, root, `variants/${cn}/${vn}/models`)
        }
    }

    //C) 其餘方言之描述表注入(型別 × 預設值矩陣、FK列、PK列、列舉)
    for (let dialect of ['mysql', 'mariadb', 'postgres', 'mssql']) {
        for (let [vn, vopt] of [['default', {}], ['camelCase', { camelCase: true }], ['additional', { additional: { timestamps: false, name: true } }], ['typescript', { typescript: true }], ['diffQuotes', {}]]) {
            let seq = new Sequelize({ dialect: 'sqlite', storage: ':memory:', logging: false })
            seq.options.dialect = dialect
            seq.config.database = 'db1'
            let td = path.join(root, 'work', `inj_${dialect}_${vn}`)
            fs.mkdirSync(td, { recursive: true })
            let auto = new Auto(seq, null, null, { dialect, directory: vn === 'typescript' ? td : '', ...vopt }, () => {}, nowFile)
            let sqls = []
            let desc = dialectTables(dialect, vn === 'diffQuotes' ? 'quotes' : 'matrix')
            let names = ['users', 'orders', 'items']
            auto.queryInterface.showAllTables = () => Promise.resolve(dialect === 'mssql' ? names.map((tableName) => ({ tableName })) : names)
            auto.queryInterface.describeTable = (t) => Promise.resolve(JSON.parse(JSON.stringify(desc[t])))
            seq.query = (sql) => {
                sqls.push(sql)
                if (sql.includes(' AS column_default ')) {
                    return Promise.resolve(rawRows(dialect, desc, sql))
                }
                //小數欄之精度查詢(postgres、mssql): 只有名稱之小數型別皆為(10,2)
                if (/numeric_precision/.test(sql)) {
                    return Promise.resolve(Object.values(desc).flatMap((t) => Object.keys(t)).map((k) => ({ column_name: k, numeric_precision: 10, numeric_scale: 2 })))
                }
                return Promise.resolve(dialectFks(dialect, sql))
            }
            let res = await guarded((done) => {
                auto.run((err, text) => done({ err: err ? String(err && err.message) : null, text }))
            })
            put(root, `inject/${dialect}/${vn}/result.json`, ser({ err: res.err, crashed: res.crashed === true, tables: auto.tables, foreignKeys: auto.foreignKeys }))
            put(root, `inject/${dialect}/${vn}/sql.txt`, [...sqls].sort().join('\n---\n') + '\ncount=' + sqls.length + '\n')
            if (res.text) {
                for (let t of Object.keys(res.text)) {
                    put(root, `inject/${dialect}/${vn}/text/${t}.js`, res.text[t])
                }
            }
            if (vn === 'typescript') {
                copyDir(td, root, `inject/${dialect}/${vn}/files`)
            }
        }
    }

    //D) 各方言對一般表名之SQL(逐字)
    let sq = []
    for (let d of ['sqlite', 'mysql', 'mariadb', 'postgres', 'mssql']) {
        for (let t of ['users', 'user_orders', 'Table1', 't_2']) {
            sq.push(`${d} ${t}: ${dialects[d].getForeignKeysQuery(t, 'db1')}`)
        }
    }
    sq.push('postgres showTables: ' + dialects.postgres.showTablesQuery('public'))
    put(root, 'dialectSql.txt', sq.join('\n---\n') + '\n')
}


//hashTree, 輸出樹之雜湊: Map(相對路徑 → sha256); 含空檔與子夾內之檔, 路徑以/分隔
function hashTree(dir) {
    let m = new Map()
    let walk = (d, rel) => {
        for (let ent of fs.readdirSync(d, { withFileTypes: true })) {
            let r = rel === '' ? ent.name : rel + '/' + ent.name
            if (ent.isDirectory()) {
                walk(path.join(d, ent.name), r)
            }
            else {
                m.set(r, crypto.createHash('sha256').update(fs.readFileSync(path.join(d, ent.name))).digest('hex'))
            }
        }
    }
    walk(dir, '')
    return m
}


//diffTrees, 兩個雜湊表之差異: { added(只在b), removed(只在a), changed(兩邊皆有而內容不同) }
function diffTrees(a, b) {
    let added = []
    let removed = []
    let changed = []
    for (let [k, v] of a) {
        if (!b.has(k)) {
            removed.push(k)
        }
        else if (b.get(k) !== v) {
            changed.push(k)
        }
    }
    for (let k of b.keys()) {
        if (!a.has(k)) {
            added.push(k)
        }
    }
    return { added: added.sort(), removed: removed.sort(), changed: changed.sort() }
}


export { runCorpus, hashTree, diffTrees, sqliteCases, OPTION_VARIANTS, dialectTables }


//CLI
if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
    let arg = (k) => {
        let i = process.argv.indexOf(k)
        return i >= 0 ? process.argv[i + 1] : null
    }
    let o = arg('--old')
    let n = arg('--new')
    let out = arg('--out')
    if (!o || !n || !out) {
        console.log('usage: node test/tools/compareOut.mjs --old <修前根> --new <現行根> --out <輸出夾>')
        process.exit(2)
    }
    let ro = path.join(path.resolve(out), 'old')
    let rn = path.join(path.resolve(out), 'new')
    await runCorpus(path.resolve(o), ro)
    await runCorpus(path.resolve(n), rn)
    let ho = hashTree(path.join(ro, 'art'))
    let hn = hashTree(path.join(rn, 'art'))
    let d = diffTrees(ho, hn)
    console.log(`old files=${ho.size} new files=${hn.size} added=${d.added.length} removed=${d.removed.length} changed=${d.changed.length}`)
    for (let k of ['added', 'removed', 'changed']) {
        for (let f of d[k]) {
            console.log(`${k}: ${f}`)
        }
    }
    process.exit(0)
}
